"use client";

import { useEffect, useMemo, useState } from "react";
import { KakuinSelect, KakuinSwitch } from "@/components/ui/KakuinControls";
import { useSite } from "@/components/layout/SiteProvider";
import { CORE_ROLES, evalJev, type Tier } from "@/lib/engine/kakuin";
import { probeLiveServer, sendLiveDirective } from "@/lib/liveApi";
import { OFFICE_COPY } from "@/lib/content/subpages";
import {
  buildDynamicWorkflow,
  foldWorkflowState,
  type DirectiveRecord,
  type WorkflowStep,
} from "@/lib/engine/workflowSim";

// Normalized viewBox="0 0 100 100" anchors matching the 4x2 floor plan grid + center Main Hub
const ROLE_COORDS: Record<string, [number, number]> = {
  main: [22, 50],
  requirements: [12.5, 22],
  architect: [37.5, 22],
  implementer: [62.5, 22],
  "test-engineer": [87.5, 22],
  verifier: [12.5, 78],
  reviewer: [37.5, 78],
  security: [62.5, 78],
  "sre-release": [87.5, 78],
};

const OPT_LABELS_EN: Record<string, string> = {
  "đủ": "clear",
  "thiếu": "missing",
  "mâu thuẫn": "conflicting",
};

export default function OfficeCommandCenter() {
  const { locale, textures } = useSite();
  const c = OFFICE_COPY[locale];

  const [taskInput, setTaskInput] = useState(c.scenarios[0].text);
  const [activeTask, setActiveTask] = useState(c.scenarios[0].text);
  const [activeTier, setActiveTier] = useState<Tier>("high");
  const [injectVeto, setInjectVeto] = useState(true);

  const [stage, setStage] = useState<"clarify" | "running">("running");
  const [jevAnswers, setJevAnswers] = useState<Record<string, string>>({});

  const [workflow, setWorkflow] = useState(() =>
    buildDynamicWorkflow("Add webhook HMAC auth verification and constant-time check must respond <= 20ms", "high", {}, true),
  );
  const [stepIdx, setStepIdx] = useState(9); // Start mid-wave showing live Main <-> Sub-agent activity
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 2>(1);

  const [selectedRole, setSelectedRole] = useState<string>("main");
  const [inspectorTab, setInspectorTab] = useState<"agent" | "handoffs" | "spec">("agent");
  const [logFilter, setLogFilter] = useState<"all" | "dispatch" | "tools" | "gate" | "user">("all");

  const [directiveText, setDirectiveText] = useState("");
  const [directives, setDirectives] = useState<DirectiveRecord[]>([]);
  const [liveConnected, setLiveConnected] = useState(false);

  // Optional non-blocking probe for local Rust `kakuin ui` server
  useEffect(() => {
    probeLiveServer().then((p) => setLiveConnected(p.connected));
  }, []);

  const jevPreview = useMemo(
    () => evalJev(taskInput, jevAnswers),
    [taskInput, jevAnswers],
  );

  const state = useMemo(
    () =>
      foldWorkflowState(
        workflow.steps,
        stepIdx,
        activeTier,
        workflow.specLines,
        directives,
      ),
    [workflow.steps, stepIdx, activeTier, workflow.specLines, directives],
  );

  // Playback timer — automatically pauses at the interactive VETO decision checkpoint!
  useEffect(() => {
    if (!playing || stage !== "running") return;
    if (state.waitingForVetoDecision) {
      setPlaying(false);
      return;
    }
    const id = window.setInterval(() => {
      setStepIdx((cur) => {
        if (cur >= workflow.steps.length - 1) {
          setPlaying(false);
          return cur;
        }
        const next = cur + 1;
        if (workflow.steps[next]?.requiresUserAction === "veto-rework") {
          setPlaying(false);
          setSelectedRole(workflow.steps[next].fromRole);
        }
        return next;
      });
    }, speed === 2 ? 480 : 920);
    return () => window.clearInterval(id);
  }, [playing, stage, speed, workflow.steps, state.waitingForVetoDecision]);

  const handleStartIntake = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = taskInput.trim();
    if (!cleaned) return;
    setPlaying(false);
    setDirectives([]);
    setJevAnswers({});
    const ev = evalJev(cleaned, {});
    if (ev.handoff.length > 0) {
      setStage("clarify");
    } else {
      const nextTier: Tier = ev.tier ?? "standard";
      launchWorkflow(cleaned, nextTier, {});
    }
  };

  const launchWorkflow = (
    text: string,
    tier: Tier,
    answers: Record<string, string>,
  ) => {
    const built = buildDynamicWorkflow(text, tier, answers, injectVeto);
    setActiveTask(text);
    setActiveTier(tier);
    setWorkflow(built);
    setStepIdx(0);
    setStage("running");
    setSelectedRole("main");
    setPlaying(true);
  };

  const handleLockAndDispatch = () => {
    const nextTier: Tier = jevPreview.tier ?? "standard";
    launchWorkflow(taskInput.trim() || c.scenarios[0].text, nextTier, jevAnswers);
  };

  const handleApproveRework = () => {
    const next = Math.min(workflow.steps.length - 1, stepIdx + 1);
    setStepIdx(next);
    setSelectedRole("implementer");
    setPlaying(true);
  };

  const handleSendDirective = async (e: React.FormEvent) => {
    e.preventDefault();
    const txt = directiveText.trim();
    if (!txt) return;
    setDirectiveText("");

    if (liveConnected) {
      sendLiveDirective(selectedRole, txt).catch(() => {});
    }

    const now = new Date();
    const ts = `${String(now.getMinutes()).padStart(2, "0")}:${String(now.getSeconds()).padStart(2, "0")}`;
    const reply = {
      en: `@${selectedRole}: Received "${txt.slice(0, 48)}${txt.length > 48 ? "…" : ""}" — logged to INBOX.md`,
      vi: `@${selectedRole}: Đã nhận "${txt.slice(0, 48)}${txt.length > 48 ? "…" : ""}" — đã ghi vào INBOX.md`,
    };
    setDirectives((prev) => [
      ...prev,
      { id: `${Date.now()}`, ts, toRole: selectedRole, text: txt, reply },
    ]);
  };

  const currentStep: WorkflowStep = workflow.steps[Math.min(stepIdx, workflow.steps.length - 1)];

  const filteredHandoffs = useMemo(() => {
    const items: {
      id: string;
      ts: string;
      tag: string;
      kind: "dispatch" | "tools" | "gate" | "user";
      text: string;
      bad?: boolean;
    }[] = [];

    for (const s of workflow.steps.slice(0, stepIdx + 1)) {
      const kind: "dispatch" | "tools" | "gate" | "user" =
        s.phase === "dispatch" || s.phase === "rework" || s.phase === "intake"
          ? "dispatch"
          : s.phase === "gate" || s.phase === "veto" || s.phase === "trace" || s.phase === "seal"
            ? "gate"
            : "tools";
      items.push({
        id: `s-${s.id}`,
        ts: s.ts,
        tag: s.fromRole === "main" ? `main→${s.toRole}` : s.fromRole,
        kind,
        text: s.summary[locale],
        bad: s.phase === "veto",
      });
    }

    for (const d of directives) {
      items.push({
        id: `d-${d.id}`,
        ts: d.ts,
        tag: `you→@${d.toRole}`,
        kind: "user",
        text: d.text,
      });
    }

    return items
      .filter((it) => logFilter === "all" || it.kind === logFilter)
      .reverse();
  }, [workflow.steps, stepIdx, directives, logFilter, locale]);

  const selectedRoleDef = CORE_ROLES.find((r) => r.id === selectedRole);
  const selectedRoomState = selectedRole !== "main" ? state.roomStates[selectedRole] : null;

  return (
    <section className="workbench-section">
      <div className="wrap">
        {/* Top Dispatch Bar: User -> Main Agent */}
        <div
          className={`dispatch-bar paper-washi${textures.tornLight ? "" : " fallback"}`}
          style={textures.tornLight ? { backgroundImage: `url("${textures.tornLight}")` } : undefined}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
            <label htmlFor="office-task-input" className="wb-label" style={{ margin: 0 }}>
              {c.dispatchLabel}
            </label>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <KakuinSwitch
                size="sm"
                checked={injectVeto}
                onChange={setInjectVeto}
                label={c.injectVetoLabel}
              />
              <span
                className="k-status-pill"
                style={{
                  background: liveConnected ? "rgba(14,159,142,0.16)" : "#181a1f",
                  color: liveConnected ? "#09665b" : "#f4f0e7",
                }}
              >
                <span className="k-dot" style={{ backgroundColor: liveConnected ? "#0e9f8e" : "#67c258" }} />
                {liveConnected ? c.liveBadge : c.simBadge}
              </span>
            </div>
          </div>

          <form onSubmit={handleStartIntake} className="dispatch-form">
            <input
              id="office-task-input"
              className="dispatch-input"
              value={taskInput}
              placeholder={c.dispatchPlaceholder}
              onChange={(e) => setTaskInput(e.target.value)}
            />
            <button type="submit" className="btn btn-dark">
              {c.dispatchBtn}
            </button>
          </form>

          <div className="preset-row">
            {c.scenarios.map((sc) => (
              <button
                key={sc.label}
                type="button"
                className={`preset-chip${activeTask === sc.text && stage === "running" ? " active" : ""}`}
                onClick={() => {
                  setTaskInput(sc.text);
                  setJevAnswers({});
                  setDirectives([]);
                  launchWorkflow(sc.text, sc.tier, {});
                }}
              >
                {sc.label}
              </button>
            ))}
          </div>
        </div>

        {/* Interactive Clarifying Q&A Step (Main Agent -> User, <= 3 questions) */}
        {stage === "clarify" && (
          <div className="clarify-banner">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <div style={{ fontFamily: "var(--mono)", fontSize: 12, fontWeight: 500, color: "#704d00" }}>
                ● {c.clarifyTitle}
              </div>
              <span className="badge-dark" style={{ background: "#181a1f", color: "#f2c230" }}>
                tier: {jevPreview.tier ?? "standard"}
              </span>
            </div>

            <div className="clarify-grid">
              {jevPreview.handoff.slice(0, 3).map((q) => (
                <div key={q.id} className="clarify-q">
                  <div style={{ fontFamily: "var(--mono)", fontSize: 10, color: "var(--seal)", marginBottom: 4 }}>
                    {q.id}
                  </div>
                  <div style={{ fontSize: 12.5, marginBottom: 8 }}>{q.question[locale]}</div>
                  <div className="preset-row" style={{ marginTop: 0 }}>
                    {q.options.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        className="preset-chip"
                        onClick={() => setJevAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                      >
                        {locale === "en" ? OPT_LABELS_EN[opt] ?? opt : opt}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <button type="button" className="btn sm btn-seal" onClick={handleLockAndDispatch}>
              {c.clarifyLockBtn}
            </button>
          </div>
        )}

        {/* Interactive VETO Decision Checkpoint */}
        {state.waitingForVetoDecision && state.vetoDetail && (
          <div className="veto-checkpoint">
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontFamily: "var(--mono)", fontSize: 11, fontWeight: 600, marginBottom: 4 }}>
                ⚠ {c.vetoLockLabel} · @{state.vetoRole}
              </div>
              <div style={{ fontSize: 13.5 }}>{state.vetoDetail[locale]}</div>
            </div>
            <button type="button" className="btn sm btn-seal" onClick={handleApproveRework}>
              {c.vetoReworkBtn}
            </button>
          </div>
        )}

        {state.runSealed && (
          <div className="sealed-banner" style={{ color: "#215a18", background: "#f1fbf0" }}>
            ✓ {c.sealedBanner} · {activeTier.toUpperCase()}
          </div>
        )}

        {/* Main Command Center Grid: 8-Room Floor Plan + Dark OS Sub-Agent Inspector */}
        <div className="office-cmd-grid">
          <div>
            <div className={`office-floor floor-stage${state.vetoActive ? " veto-locked" : ""}`}>
              {/* Animated SVG Dispatch Beams (Main Agent Hub <-> Active Sub-Agent Rooms) */}
              <svg className="beam-overlay" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                {state.activeBeams.map((b, i) => {
                  const p1 = ROLE_COORDS[b.from];
                  const p2 = ROLE_COORDS[b.to];
                  if (!p1 || !p2) return null;
                  const stroke =
                    b.kind === "veto"
                      ? "#c026d3"
                      : b.kind === "rework"
                        ? "#d8412f"
                        : b.kind === "return"
                          ? "#0e9f8e"
                          : "#2f5d8a";
                  return (
                    <line
                      key={`${b.from}-${b.to}-${i}`}
                      x1={p1[0]}
                      y1={p1[1]}
                      x2={p2[0]}
                      y2={p2[1]}
                      stroke={stroke}
                      className="beam-line"
                    />
                  );
                })}
              </svg>

              <div className="office-rooms-grid" style={{ position: "relative", zIndex: 2 }}>
                {/* Top Row: 4 Discovery & Build Rooms */}
                {CORE_ROLES.slice(0, 4).map((role) => {
                  const rs = state.roomStates[role.id];
                  const doorOpen = !state.vetoActive && (rs.status === "pass" || rs.status === "working" || rs.status === "assigned");
                  return (
                    <button
                      key={role.id}
                      type="button"
                      className={`office-room st-${rs.status}${selectedRole === role.id ? " selected" : ""}`}
                      onClick={() => {
                        setSelectedRole(role.id);
                        setInspectorTab("agent");
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 4 }}>
                        <span className="hanko sm">{role.short[0]}</span>
                        <span style={{ fontFamily: "var(--mono)", fontSize: 9.5, textTransform: "uppercase", color: "var(--ink-mute)" }}>
                          {rs.taskId ? `${rs.taskId} · ` : ""}{rs.status}
                        </span>
                      </div>
                      <div style={{ fontFamily: "var(--mono)", fontSize: 11.5, fontWeight: 500, marginTop: 6 }}>
                        {role.name[locale]}
                      </div>
                      {rs.activeTool && (
                        <div className={`room-tool-ticker${rs.activeTool.rc !== 0 ? " err" : ""}`}>
                          $ {rs.activeTool.name}
                        </div>
                      )}
                      {rs.lastSummary && (
                        <div className="speech-bubble">{rs.lastSummary[locale]}</div>
                      )}
                      <span className={`door-hinge${state.vetoActive ? " veto" : doorOpen ? " open" : ""}`} />
                    </button>
                  );
                })}

                {/* Center Hallway: Main Agent Command Hub + Evidence Board */}
                <div className="office-hallway">
                  <button
                    type="button"
                    className={`main-hub-card${selectedRole === "main" ? " selected" : ""}${state.vetoActive ? " veto" : ""}`}
                    onClick={() => {
                      setSelectedRole("main");
                      setInspectorTab("agent");
                    }}
                  >
                    <span className="hanko sm solid" aria-hidden="true">印</span>
                    <div style={{ textAlign: "left", minWidth: 0 }}>
                      <div style={{ fontFamily: "var(--mono)", fontSize: 11, fontWeight: 600 }}>
                        {c.mainHubTitle} · {state.mainStatus.toUpperCase()}
                      </div>
                      <div style={{ fontSize: 11.5, color: "#c8d2e0", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 320 }}>
                        {state.mainBubble[locale]}
                      </div>
                    </div>
                  </button>

                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <span style={{ fontFamily: "var(--mono)", fontSize: 10.5, color: "var(--ink-soft)" }}>
                      {c.waveLabel}: {state.activeWave} · rework: {state.reworkCount}/2
                    </span>
                    {workflow.specLines.map((ac) => (
                      <span
                        key={ac.ac}
                        className="badge-dark"
                        style={{
                          background: state.sealedAcs.has(ac.ac) ? "var(--seal)" : "#2f333d",
                          color: "#fff",
                        }}
                      >
                        {ac.ac} {state.sealedAcs.has(ac.ac) ? "印" : "·"}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Bottom Row: 4 Verification & Veto Guardian Rooms */}
                {CORE_ROLES.slice(4, 8).map((role) => {
                  const rs = state.roomStates[role.id];
                  const doorOpen = !state.vetoActive && (rs.status === "pass" || rs.status === "working" || rs.status === "assigned");
                  return (
                    <button
                      key={role.id}
                      type="button"
                      className={`office-room st-${rs.status}${selectedRole === role.id ? " selected" : ""}`}
                      onClick={() => {
                        setSelectedRole(role.id);
                        setInspectorTab("agent");
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 4 }}>
                        <span className={`hanko sm${role.veto ? " solid" : ""}`}>{role.short[0]}</span>
                        <span style={{ fontFamily: "var(--mono)", fontSize: 9.5, textTransform: "uppercase", color: rs.status === "veto" ? "var(--veto)" : "var(--ink-mute)" }}>
                          {rs.status === "veto" ? "VETO!" : `${rs.taskId ? `${rs.taskId} · ` : ""}${rs.status}`}
                        </span>
                      </div>
                      <div style={{ fontFamily: "var(--mono)", fontSize: 11.5, fontWeight: 500, marginTop: 6 }}>
                        {role.name[locale]}
                      </div>
                      {rs.activeTool && (
                        <div className={`room-tool-ticker${rs.activeTool.rc !== 0 ? " err" : ""}`}>
                          $ {rs.activeTool.name}
                        </div>
                      )}
                      {rs.lastSummary && (
                        <div className="speech-bubble">{rs.lastSummary[locale]}</div>
                      )}
                      <span className={`door-hinge${state.vetoActive ? " veto" : doorOpen ? " open" : ""}`} />
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Event Time Machine Scrubber */}
            <div
              className={`timeline-bar paper-dark${textures.tornDark ? "" : " fallback"}`}
              style={textures.tornDark ? { backgroundImage: `url("${textures.tornDark}")` } : undefined}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn sm btn-seal"
                    onClick={() => {
                      if (state.waitingForVetoDecision) {
                        handleApproveRework();
                      } else if (stepIdx >= workflow.steps.length - 1) {
                        setStepIdx(0);
                        setPlaying(true);
                      } else {
                        setPlaying((p) => !p);
                      }
                    }}
                  >
                    {playing ? c.pause : stepIdx >= workflow.steps.length - 1 ? c.restart : c.play}
                  </button>
                  <button type="button" className="btn sm btn-glass" onClick={() => { setPlaying(false); setStepIdx((i) => Math.max(0, i - 1)); }}>
                    {c.prev}
                  </button>
                  <button type="button" className="btn sm btn-glass" onClick={() => { setPlaying(false); setStepIdx((i) => Math.min(workflow.steps.length - 1, i + 1)); }}>
                    {c.next}
                  </button>
                  <button
                    type="button"
                    className="chip-btn"
                    onClick={() => setSpeed((s) => (s === 1 ? 2 : 1))}
                  >
                    {c.speed}: {speed}×
                  </button>
                </div>
                <span style={{ fontFamily: "var(--mono)", fontSize: 11, color: "var(--dm)" }}>
                  {stepIdx + 1}/{workflow.steps.length} · {currentStep.ts} · {currentStep.phase}
                </span>
              </div>

              <input
                type="range"
                className="timeline-range"
                min={0}
                max={Math.max(0, workflow.steps.length - 1)}
                value={Math.min(stepIdx, workflow.steps.length - 1)}
                onChange={(e) => {
                  setPlaying(false);
                  setStepIdx(Number(e.target.value));
                }}
              />
            </div>
          </div>

          {/* Right Dark OS 3-Tab Inspector */}
          <div
            className={`wb-card paper-dark${textures.tornDark ? "" : " fallback"}`}
            style={textures.tornDark ? { backgroundImage: `url("${textures.tornDark}")` } : undefined}
          >
            <div className="inspector-tabs" role="tablist">
              {(["agent", "handoffs", "spec"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={inspectorTab === tab}
                  className={`inspector-tab-btn${inspectorTab === tab ? " active" : ""}`}
                  onClick={() => setInspectorTab(tab)}
                >
                  {c.tabs[tab]}
                </button>
              ))}
            </div>

            {inspectorTab === "agent" && (
              <div>
                <div className="nw-head">
                  <span>
                    {selectedRole === "main"
                      ? "@main · Orchestrator"
                      : `@${selectedRole} · ${selectedRoleDef?.name[locale]}`}
                  </span>
                  <span
                    className={`badge-dark${
                      selectedRole === "main"
                        ? state.vetoActive
                          ? " veto"
                          : " ok"
                        : selectedRoomState?.status === "veto"
                          ? " veto"
                          : selectedRoomState?.status === "pass"
                            ? " ok"
                            : ""
                    }`}
                  >
                    {selectedRole === "main" ? state.mainStatus : selectedRoomState?.status}
                  </span>
                </div>

                <p style={{ fontSize: 12.5, color: "#c4cedb", lineHeight: 1.5, marginTop: 0 }}>
                  {selectedRole === "main"
                    ? state.mainBubble[locale]
                    : selectedRoleDef?.mission[locale]}
                </p>

                {selectedRole === "main" ? (
                  <div style={{ marginBottom: 14 }}>
                    <div className="dossier-k" style={{ marginBottom: 6 }}>Gate Checks ({activeTier})</div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      {state.gateChecks.map((gc) => (
                        <span
                          key={gc.key}
                          className={`badge-dark${gc.status === "pass" ? " ok" : ""}`}
                        >
                          {gc.key}: {gc.status}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="dossier-k" style={{ marginBottom: 6 }}>{c.toolsHeading}</div>
                    {selectedRoomState && selectedRoomState.tools.length > 0 ? (
                      <div className="k-table-wrap dark" style={{ maxHeight: 190, overflowY: "auto", marginBottom: 12 }}>
                        <table className="k-table dark compact">
                          <thead>
                            <tr>
                              <th>Tool</th>
                              <th>Detail</th>
                              <th className="num">ms</th>
                              <th className="num">RC</th>
                            </tr>
                          </thead>
                          <tbody>
                            {selectedRoomState.tools.map((tl, i) => (
                              <tr key={i} className={tl.rc !== 0 ? "veto-row" : undefined}>
                                <td style={{ color: "#9ec5ff", fontFamily: "var(--mono)", whiteSpace: "nowrap" }}>{tl.name}</td>
                                <td style={{ color: "#c4cedb", fontFamily: "var(--mono)", maxWidth: 130, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                  {tl.detail}
                                </td>
                                <td className="num" style={{ fontFamily: "var(--mono)", color: "#8f9aab" }}>{tl.ms}</td>
                                <td className="num">
                                  <span className={`k-status-pill ${tl.rc === 0 ? "dark-ok" : "dark-veto"}`}>
                                    {tl.rc}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div style={{ fontFamily: "var(--mono)", fontSize: 11, color: "var(--dm)", marginBottom: 12 }}>
                        {c.noWorkYet}
                      </div>
                    )}

                    {selectedRoomState && selectedRoomState.artifacts.length > 0 && (
                      <div style={{ marginBottom: 14 }}>
                        <div className="dossier-k" style={{ marginBottom: 6 }}>{c.artifactsHeading}</div>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                          {selectedRoomState.artifacts.map((art) => (
                            <span key={art} className="badge-dark ok">{art}</span>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}

                <form onSubmit={handleSendDirective} style={{ display: "flex", gap: 6, marginTop: 8 }}>
                  <input
                    id="office-directive-input"
                    name="directive"
                    className="wb-input"
                    style={{ background: "#0b0d10", color: "#fff", borderColor: "var(--dl)" }}
                    placeholder={c.directivePlaceholder}
                    value={directiveText}
                    onChange={(e) => setDirectiveText(e.target.value)}
                  />
                  <button type="submit" className="btn sm btn-seal">
                    {c.directiveSend}
                  </button>
                </form>
              </div>
            )}

            {inspectorTab === "handoffs" && (
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 10 }}>
                  <span className="dossier-k" style={{ margin: 0 }}>{c.tabs.handoffs} ({filteredHandoffs.length})</span>
                  <KakuinSelect
                    variant="dark"
                    size="sm"
                    value={logFilter}
                    ariaLabel="Filter handoff log"
                    options={[
                      { value: "all", label: c.filters.all, dotColor: "#8f9aab" },
                      { value: "dispatch", label: c.filters.dispatch, dotColor: "#5aa8ff" },
                      { value: "tools", label: c.filters.tools, dotColor: "#67c258" },
                      { value: "gate", label: c.filters.gate, dotColor: "#c026d3" },
                      { value: "user", label: c.filters.user, dotColor: "#d8412f" },
                    ]}
                    onChange={(v) => setLogFilter(v as typeof logFilter)}
                  />
                </div>
                <div className="k-table-wrap dark" style={{ maxHeight: 300, overflowY: "auto" }}>
                  <table className="k-table dark compact">
                    <thead>
                      <tr>
                        <th style={{ width: 78 }}>From</th>
                        <th>Summary</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredHandoffs.map((h) => (
                        <tr key={h.id} className={h.bad ? "veto-row" : undefined}>
                          <td>
                            <span className={`k-status-pill ${h.bad ? "dark-veto" : h.kind === "user" ? "dark-warn" : "dark-info"}`}>
                              {h.tag}
                            </span>
                          </td>
                          <td style={{ fontSize: 11, color: "#d5dde8", lineHeight: 1.4 }}>{h.text}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {inspectorTab === "spec" && (
              <div>
                <div className="eyebrow" style={{ color: "var(--dm)", marginBottom: 10 }}>
                  SPEC.md · {workflow.targetFile}
                </div>
                <div className="k-table-wrap dark">
                  <table className="k-table dark compact">
                    <thead>
                      <tr>
                        <th style={{ width: 58 }}>AC</th>
                        <th>Criterion &amp; Proof</th>
                        <th style={{ width: 64 }} className="num">Seal</th>
                      </tr>
                    </thead>
                    <tbody>
                      {workflow.specLines.map((ac) => {
                        const sealed = state.sealedAcs.has(ac.ac);
                        return (
                          <tr key={ac.ac}>
                            <td style={{ fontFamily: "var(--pixel)", fontSize: 10, color: "#fff" }}>{ac.ac}</td>
                            <td>
                              <div style={{ fontSize: 11, color: "#d5dde8", lineHeight: 1.38 }}>{ac.text[locale]}</div>
                              {state.evidenceMap[ac.ac] && (
                                <div style={{ fontFamily: "var(--mono)", fontSize: 9.5, color: "#96e086", marginTop: 2 }}>
                                  → {state.evidenceMap[ac.ac]}
                                </div>
                              )}
                            </td>
                            <td className="num">
                              {sealed ? (
                                <span className="hanko sm solid">印</span>
                              ) : (
                                <span className="k-status-pill dark-open">OPEN</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div style={{ marginTop: 14, paddingTop: 10, borderTop: "1px solid var(--dl)", fontFamily: "var(--mono)", fontSize: 10.5, color: "var(--dm)" }}>
              {c.localNote}
              <div style={{ marginTop: 4, color: "#96e086" }}>$ kakuin ui --port 8765</div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
