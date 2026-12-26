"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useSite } from "@/components/layout/SiteProvider";
import SubpageFooter from "@/components/layout/SubpageFooter";
import SubpageHeader from "@/components/layout/SubpageHeader";
import {
  computeWaves,
  evalJev,
  TIER_CHECKS,
  TIER_PLANS,
  VETO_ROLES,
  type Tier,
} from "@/lib/engine/kakuin";
import { TRIAGE_COPY } from "@/lib/content/subpages";

export default function TriagePage() {
  const { locale, textures } = useSite();
  const c = TRIAGE_COPY[locale];

  const [task, setTask] = useState(c.presets[2].text);
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<"jev" | "plan">("jev");
  const [dagView, setDagView] = useState<"waves" | "table">("waves");
  const [copied, setCopied] = useState(false);

  const jev = useMemo(() => evalJev(task, overrides), [task, overrides]);
  const activeTier: Tier = jev.tier ?? "standard";
  const plan = TIER_PLANS[activeTier];
  const waves = useMemo(() => computeWaves(plan), [plan]);
  const checks = TIER_CHECKS[activeTier];

  const cliCmd = `kakuin jev --task "${task.replace(/"/g, '\\"')}"\nkakuin plan --tier ${activeTier} --json`;

  const outputJson =
    tab === "jev"
      ? JSON.stringify(
          {
            decisions: jev.decisions,
            handoff: jev.handoff.map((h) => ({ id: h.id, options: h.options })),
            ambiguous: jev.ambiguous,
            tier: jev.tier,
          },
          null,
          2,
        )
      : JSON.stringify(
          {
            tier: activeTier,
            checks,
            waves: waves.map((w) => w.map((t) => t.id)),
            plan,
          },
          null,
          2,
        );

  const handleCopy = () => {
    navigator.clipboard?.writeText(cliCmd).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <main className="subpage-main">
      <SubpageHeader
        kanji={c.kanji}
        eyebrow={c.eyebrow}
        title={c.title}
        brush={c.brush}
        subtitle={c.sub}
      />

      <section className="workbench-section">
        <div className="wrap">
          <div className="workbench-grid" data-pxr="">
            {/* Left: Prompt Input + Handoff Clarifying Questions */}
            <div
              className={`wb-card paper-washi${textures.tornLight ? "" : " fallback"}`}
              style={textures.tornLight ? { backgroundImage: `url("${textures.tornLight}")` } : undefined}
            >
              <label htmlFor="jev-task-input" className="wb-label">
                {c.inputLabel}
              </label>
              <textarea
                id="jev-task-input"
                className="wb-textarea"
                value={task}
                onChange={(e) => {
                  setTask(e.target.value);
                  setOverrides({});
                }}
              />

              <div className="preset-row">
                <span style={{ fontFamily: "var(--mono)", fontSize: 10.5, color: "var(--ink-mute)", alignSelf: "center" }}>
                  {c.presetsLabel}
                </span>
                {c.presets.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    className={`preset-chip${task === p.text ? " active" : ""}`}
                    onClick={() => {
                      setTask(p.text);
                      setOverrides({});
                    }}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 20 }}>
                <span className="wb-label" style={{ margin: 0 }}>{c.handoffTitle}</span>
                {Object.keys(overrides).length > 0 && (
                  <button type="button" className="preset-chip" onClick={() => setOverrides({})}>
                    {c.resetAnswers}
                  </button>
                )}
              </div>

              {jev.handoff.length === 0 ? (
                <div className="handoff-card" style={{ marginTop: 10, borderColor: "rgba(90,159,74,0.45)", background: "#f3faf1" }}>
                  <span style={{ fontFamily: "var(--mono)", fontSize: 12, color: "#2d6a22" }}>
                    ✓ {c.handoffEmpty}
                  </span>
                </div>
              ) : (
                <div className="handoff-list">
                  {jev.handoff.slice(0, 3).map((q) => (
                    <div key={q.id} className="handoff-card">
                      <div style={{ fontFamily: "var(--mono)", fontSize: 10, color: "var(--seal)", marginBottom: 3 }}>
                        {q.id}
                      </div>
                      <div style={{ fontSize: 13.5, marginBottom: 8 }}>{q.question[locale]}</div>
                      <div className="preset-row" style={{ marginTop: 0 }}>
                        {q.options.map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            className="preset-chip"
                            onClick={() => setOverrides((o) => ({ ...o, [q.id]: opt }))}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Right: Dark OS Output Window */}
            <div
              className={`wb-card paper-dark${textures.tornDark ? "" : " fallback"}`}
              style={textures.tornDark ? { backgroundImage: `url("${textures.tornDark}")` } : undefined}
            >
              <div className="nw-head">
                <div style={{ display: "flex", gap: 6 }}>
                  <button
                    type="button"
                    className={`chip-btn${tab === "jev" ? " btn-seal" : ""}`}
                    onClick={() => setTab("jev")}
                  >
                    {c.tabJev}
                  </button>
                  <button
                    type="button"
                    className={`chip-btn${tab === "plan" ? " btn-seal" : ""}`}
                    onClick={() => setTab("plan")}
                  >
                    {c.tabPlan}
                  </button>
                </div>
                <span className={`badge-dark${activeTier === "high" ? " veto" : " ok"}`}>
                  tier: {activeTier}
                </span>
              </div>

              {!jev.tier && (
                <div style={{ fontFamily: "var(--mono)", fontSize: 11, color: "#f2c230", marginBottom: 10 }}>
                  ! risk.tier {c.tierUnassigned}
                </div>
              )}

              <pre className="json-pre">{outputJson}</pre>

              <div style={{ marginTop: 14, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span style={{ fontFamily: "var(--mono)", fontSize: 10.5, color: "var(--dm)" }}>
                  $ kakuin plan --tier {activeTier}
                </span>
                <button type="button" className="btn sm btn-light" onClick={handleCopy}>
                  {copied ? c.copied : c.copyCmd}
                </button>
              </div>
            </div>
          </div>

          {/* Full-width Parallel DAG Wave Visualizer */}
          <div style={{ marginTop: 36 }} data-pxr="">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 10 }}>
              <h2 className="h3" style={{ fontSize: 24 }}>{c.dagTitle}</h2>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span style={{ fontFamily: "var(--mono)", fontSize: 11, color: "var(--ink-mute)" }}>
                  {c.checksTitle}:
                </span>
                {checks.map((ck) => (
                  <span key={ck} className="badge-dark" style={{ background: "#181a1f", color: "#96e086" }}>
                    {ck}
                  </span>
                ))}
                <div className="k-seg">
                  <button
                    type="button"
                    className={`k-seg-btn${dagView === "waves" ? " active-fail" : ""}`}
                    style={dagView === "waves" ? { background: "#181a1f" } : undefined}
                    onClick={() => setDagView("waves")}
                  >
                    Waves
                  </button>
                  <button
                    type="button"
                    className={`k-seg-btn${dagView === "table" ? " active-fail" : ""}`}
                    style={dagView === "table" ? { background: "#181a1f" } : undefined}
                    onClick={() => setDagView("table")}
                  >
                    Table
                  </button>
                </div>
                <Link href="/gates" className="btn sm btn-dark">
                  {c.openGates}
                </Link>
              </div>
            </div>

            {dagView === "table" ? (
              <div className="k-table-wrap">
                <table className="k-table">
                  <thead>
                    <tr>
                      <th style={{ width: 88 }}>Wave</th>
                      <th style={{ width: 72 }}>Task</th>
                      <th>Role</th>
                      <th>Mode</th>
                      <th>Depends On</th>
                      <th className="num">Authority</th>
                    </tr>
                  </thead>
                  <tbody>
                    {waves.flatMap((wave, wi) =>
                      wave.map((item) => {
                        const isVeto = VETO_ROLES.has(item.role);
                        return (
                          <tr key={item.id} className={isVeto ? "veto-row" : undefined}>
                            <td style={{ fontFamily: "var(--mono)", color: "var(--ink-mute)" }}>
                              W{wi + 1}{wave.length > 1 ? " ‖" : ""}
                            </td>
                            <td style={{ fontFamily: "var(--pixel)", fontSize: 10.5, color: "var(--seal)" }}>
                              {item.id}
                            </td>
                            <td style={{ fontFamily: "var(--mono)", fontWeight: 500 }}>{item.role}</td>
                            <td style={{ fontFamily: "var(--mono)", fontSize: 11.5, color: "var(--ink-soft)" }}>
                              {item.mode}
                            </td>
                            <td style={{ fontFamily: "var(--mono)", fontSize: 11.5, color: "var(--ink-mute)" }}>
                              {item.depends_on.length ? item.depends_on.join(", ") : "root"}
                            </td>
                            <td className="num">
                              {isVeto ? (
                                <span className="k-status-pill veto">VETO</span>
                              ) : (
                                <span className="k-status-pill">standard</span>
                              )}
                            </td>
                          </tr>
                        );
                      }),
                    )}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="dag-lanes">
              {waves.map((wave, wi) => (
                <div key={wi} className="wave-lane">
                  <div className="wave-lane-head">
                    <span>
                      Wave {wi + 1} {wave.length > 1 ? "· PARALLEL" : "· SEQUENTIAL"}
                    </span>
                    <span>{wave.length} task{wave.length > 1 ? "s" : ""}</span>
                  </div>
                  <div className="dag-row">
                    {wave.map((item) => {
                      const isVeto = VETO_ROLES.has(item.role);
                      return (
                        <div key={item.id} className={`dag-card${isVeto ? " veto" : ""}`}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 4 }}>
                            <span style={{ fontFamily: "var(--pixel)", fontSize: 11, color: "var(--seal)" }}>
                              {item.id}
                            </span>
                            {isVeto && (
                              <span className="badge-dark veto" style={{ fontSize: 9 }}>
                                {c.vetoHint}
                              </span>
                            )}
                          </div>
                          <div style={{ fontFamily: "var(--mono)", fontSize: 12.5, fontWeight: 500 }}>
                            {item.role}
                          </div>
                          <div style={{ fontFamily: "var(--mono)", fontSize: 10.5, color: "var(--ink-mute)", marginTop: 2 }}>
                            mode: {item.mode} · ← {item.depends_on.length ? item.depends_on.join(", ") : "root"}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
              </div>
            )}
          </div>
        </div>
      </section>

      <SubpageFooter />
    </main>
  );
}
