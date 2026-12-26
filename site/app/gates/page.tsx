"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { KakuinSelect, KakuinSwitch, type SelectOption } from "@/components/ui/KakuinControls";
import { useSite } from "@/components/layout/SiteProvider";
import SubpageFooter from "@/components/layout/SubpageFooter";
import SubpageHeader from "@/components/layout/SubpageHeader";
import {
  evalGate,
  evalTrace,
  STACK_COMMANDS,
  TIER_CHECKS,
  type CheckKey,
  type EvidenceType,
  type SimCheckOutcome,
  type StackPreset,
  type Tier,
  type VerdictRecord,
  type VerdictStatus,
} from "@/lib/engine/kakuin";
import { GATES_COPY } from "@/lib/content/subpages";

const DEFAULT_SPEC = `# Webhook HMAC Verification
- AC-1: Reject invalid signatures with HTTP 401 in <= 5ms
- AC-2: Use constant-time comparison to prevent timing leaks
- AC-3: Preserve idempotency across retried webhook deliveries`;

const SEALED_VERDICTS: VerdictRecord[] = [
  {
    task_id: "T4",
    role: "test-engineer",
    status: "pass",
    summary: "Integration tests cover AC-1 and AC-3",
    evidence: [
      { ac: "AC-1", type: "test", ref: "tests/webhook.rs::reject_bad_sig" },
      { ac: "AC-3", type: "test", ref: "tests/webhook.rs::idempotent_retry" },
    ],
  },
  {
    task_id: "T5",
    role: "security",
    status: "pass",
    summary: "Constant-time compare verified by SAST",
    evidence: [{ ac: "AC-2", type: "log", ref: "logs/sast-hmac.json" }],
  },
];

const VETO_VERDICTS: VerdictRecord[] = [
  {
    task_id: "T4",
    role: "implementer",
    status: "pass",
    summary: "Looks good manually",
    evidence: [
      { ac: "AC-1", type: "note", ref: "checked visually" },
      { ac: "AC-3", type: "test", ref: "tests/webhook.rs::idempotent_retry" },
    ],
  },
  {
    task_id: "T5",
    role: "security",
    status: "veto",
    summary: "Plain == comparison leaks timing bytes",
    evidence: [{ ac: "AC-2", type: "log", ref: "logs/sast-finding-01.json" }],
  },
];

const STATUS_OPTIONS: SelectOption[] = [
  { value: "pass", label: "pass", dotColor: "#5a9f4a", badge: "ok", badgeTone: "ok" },
  { value: "fail", label: "fail", dotColor: "#d8412f", badge: "exit 1", badgeTone: "veto" },
  { value: "veto", label: "veto", dotColor: "#c026d3", badge: "exit 2", badgeTone: "veto" },
  { value: "needs_info", label: "needs_info", dotColor: "#d99b00", badge: "hold", badgeTone: "warn" },
];

const EVIDENCE_OPTIONS: SelectOption[] = [
  { value: "test", label: "test", hint: "Automated test assertion", dotColor: "#5a9f4a", badge: "valid", badgeTone: "ok" },
  { value: "log", label: "log", hint: "Deterministic check log", dotColor: "#1d70d9", badge: "valid", badgeTone: "ok" },
  { value: "note", label: "note", hint: "Manual claim only", dotColor: "#d8412f", badge: "invalid", badgeTone: "veto" },
];

export default function GatesPage() {
  const { locale, textures } = useSite();
  const c = GATES_COPY[locale];

  const [mode, setMode] = useState<"gate" | "trace">("gate");
  const [tier, setTier] = useState<Tier>("standard");
  const [commands, setCommands] = useState<Partial<Record<CheckKey, string>>>({
    ...STACK_COMMANDS.rust,
  });
  const [outcomes, setOutcomes] = useState<Partial<Record<CheckKey, SimCheckOutcome>>>({});
  const [allowUnverified, setAllowUnverified] = useState(false);
  const [running, setRunning] = useState(false);
  const [copied, setCopied] = useState(false);

  const [specText, setSpecText] = useState(DEFAULT_SPEC);
  const [verdicts, setVerdicts] = useState<VerdictRecord[]>(SEALED_VERDICTS);
  const [tracePreset, setTracePreset] = useState<"sealed" | "veto" | null>("sealed");

  const gateResult = useMemo(
    () => evalGate(tier, commands, outcomes, allowUnverified),
    [tier, commands, outcomes, allowUnverified],
  );

  const traceResult = useMemo(
    () => evalTrace(specText, verdicts),
    [specText, verdicts],
  );

  const loadStack = (stack: StackPreset) => {
    setCommands({ ...STACK_COMMANDS[stack] });
    setOutcomes({});
  };

  const handleRunGate = () => {
    setRunning(true);
    setTimeout(() => setRunning(false), 620);
  };

  const updateVerdictStatus = (idx: number, status: VerdictStatus) => {
    setVerdicts((prev) => prev.map((v, i) => (i === idx ? { ...v, status } : v)));
    setTracePreset(null);
  };

  const updateEvidenceType = (vIdx: number, eIdx: number, type: EvidenceType) => {
    setVerdicts((prev) =>
      prev.map((v, i) =>
        i === vIdx
          ? {
              ...v,
              evidence: v.evidence.map((e, j) => (j === eIdx ? { ...e, type } : e)),
            }
          : v,
      ),
    );
    setTracePreset(null);
  };

  const copyPayload = (txt: string) => {
    navigator.clipboard?.writeText(txt).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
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
          <div className="mode-switch" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "gate"}
              className={`btn sm ${mode === "gate" ? "btn-dark" : "btn-light"}`}
              onClick={() => setMode("gate")}
            >
              {c.modeGate}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "trace"}
              className={`btn sm ${mode === "trace" ? "btn-dark" : "btn-light"}`}
              onClick={() => setMode("trace")}
            >
              {c.modeTrace}
            </button>
          </div>

          {mode === "gate" ? (
            <div className="workbench-grid" data-pxr="">
              {/* Left: .team/project.json config Table */}
              <div
                className={`wb-card paper-washi${textures.tornLight ? "" : " fallback"}`}
                style={textures.tornLight ? { backgroundImage: `url("${textures.tornLight}")` } : undefined}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
                  <span className="wb-label" style={{ margin: 0 }}>{c.configLabel}</span>
                  <div className="k-seg">
                    {(["low", "standard", "high"] as Tier[]).map((tk) => (
                      <button
                        key={tk}
                        type="button"
                        className={`k-seg-btn${tier === tk ? " active-fail" : ""}`}
                        onClick={() => setTier(tk)}
                        style={tier === tk ? { background: "#181a1f" } : undefined}
                      >
                        {tk}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="preset-row" style={{ marginBottom: 14, marginTop: 0 }}>
                  <span style={{ fontFamily: "var(--mono)", fontSize: 10.5, color: "var(--ink-mute)", alignSelf: "center" }}>
                    {c.presetsLabel}
                  </span>
                  {(["rust", "nextjs", "python", "go"] as StackPreset[]).map((st) => (
                    <button key={st} type="button" className="preset-chip" onClick={() => loadStack(st)}>
                      {st}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="preset-chip"
                    onClick={() => {
                      setTier("high");
                      setCommands({ ...STACK_COMMANDS.rust, sast: "", sca: "" });
                      setOutcomes({});
                    }}
                  >
                    Missing SAST (high)
                  </button>
                </div>

                <div className="k-table-wrap">
                  <table className="k-table">
                    <thead>
                      <tr>
                        <th style={{ width: 92 }}>Check</th>
                        <th>Shell Command</th>
                        <th style={{ width: 132 }} className="num">Outcome</th>
                      </tr>
                    </thead>
                    <tbody>
                      {TIER_CHECKS[tier].map((key) => {
                        const cmd = commands[key] ?? "";
                        const sim = outcomes[key] ?? "pass";
                        return (
                          <tr key={key}>
                            <td>
                              <span style={{ fontFamily: "var(--mono)", fontSize: 12, fontWeight: 500 }}>
                                {key}
                              </span>
                            </td>
                            <td>
                              <input
                                className="k-table-input"
                                value={cmd}
                                placeholder="(empty → unverified)"
                                aria-label={`${key} command`}
                                onChange={(e) => setCommands((prev) => ({ ...prev, [key]: e.target.value }))}
                              />
                            </td>
                            <td className="num">
                              <div className="k-seg">
                                <button
                                  type="button"
                                  className={`k-seg-btn${cmd && sim === "pass" ? " active-pass" : ""}`}
                                  onClick={() => setOutcomes((prev) => ({ ...prev, [key]: "pass" }))}
                                >
                                  {c.passBtn}
                                </button>
                                <button
                                  type="button"
                                  className={`k-seg-btn${cmd && sim === "fail" ? " active-fail" : ""}`}
                                  onClick={() => setOutcomes((prev) => ({ ...prev, [key]: "fail" }))}
                                >
                                  {c.failBtn}
                                </button>
                                <button
                                  type="button"
                                  className="k-seg-btn"
                                  onClick={() => setCommands((prev) => ({ ...prev, [key]: "" }))}
                                  title={c.clearBtn}
                                >
                                  ×
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginTop: 16 }}>
                  <KakuinSwitch
                    checked={allowUnverified}
                    onChange={setAllowUnverified}
                    label={c.allowUnverified}
                  />
                  <button type="button" className="btn btn-dark" onClick={handleRunGate} disabled={running}>
                    {running ? c.running : c.runGate}
                  </button>
                </div>
              </div>

              {/* Right: Dark OS Gate Results Table */}
              <div
                className={`wb-card paper-dark${textures.tornDark ? "" : " fallback"}`}
                style={textures.tornDark ? { backgroundImage: `url("${textures.tornDark}")` } : undefined}
              >
                <div className="nw-head">
                  <span>{c.resultLabel} · tier: {tier}</span>
                  <span className={`k-status-pill ${gateResult.ok ? "dark-ok" : "dark-veto"}`}>
                    <span className="k-dot" style={{ backgroundColor: gateResult.ok ? "#67c258" : "#e879f9" }} />
                    EXIT {gateResult.code}
                  </span>
                </div>

                <div className="k-table-wrap dark">
                  <table className="k-table dark compact">
                    <thead>
                      <tr>
                        <th>Check</th>
                        <th>Detail</th>
                        <th className="num">Exit</th>
                        <th className="num">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {TIER_CHECKS[tier].map((key) => {
                        const r = gateResult.results[key];
                        const pillCls =
                          r.status === "pass"
                            ? "dark-ok"
                            : r.status === "unverified"
                              ? "dark-warn"
                              : "dark-veto";
                        const dotCol =
                          r.status === "pass"
                            ? "#67c258"
                            : r.status === "unverified"
                              ? "#f2c230"
                              : "#ff7868";
                        return (
                          <tr key={key}>
                            <td style={{ fontFamily: "var(--mono)", color: "#fff" }}>{key}</td>
                            <td style={{ fontFamily: "var(--mono)", color: "#9aa5b5", maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {r.detail}
                            </td>
                            <td className="num" style={{ fontFamily: "var(--mono)", color: "#c4cedb" }}>
                              {r.rc ?? "—"}
                            </td>
                            <td className="num">
                              <span className={`k-status-pill ${pillCls}`}>
                                <span className="k-dot" style={{ backgroundColor: dotCol }} />
                                {running ? "…" : r.status.toUpperCase()}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div style={{ marginTop: 14, display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                  <span style={{ fontFamily: "var(--mono)", fontSize: 10.5, color: "var(--dm)" }}>
                    .team/last-gate.json
                  </span>
                  <button
                    type="button"
                    className="chip-btn"
                    onClick={() => copyPayload(JSON.stringify(gateResult, null, 2))}
                  >
                    {copied ? c.copied : c.copyJson}
                  </button>
                </div>
                <pre className="json-pre" style={{ maxHeight: 200 }}>
                  {JSON.stringify(
                    {
                      ok: gateResult.ok,
                      code: gateResult.code,
                      tier: gateResult.tier,
                      failed: gateResult.failed,
                      unverified: gateResult.unverified,
                    },
                    null,
                    2,
                  )}
                </pre>
              </div>
            </div>
          ) : (
            <div className="workbench-grid" data-pxr="">
              {/* Left: Editable SPEC + Custom Frosted-Glass Verdict Dropdowns */}
              <div
                className={`wb-card paper-washi${textures.tornLight ? "" : " fallback"}`}
                style={textures.tornLight ? { backgroundImage: `url("${textures.tornLight}")` } : undefined}
              >
                <div className="preset-row" style={{ marginBottom: 12, marginTop: 0 }}>
                  <button
                    type="button"
                    className={`preset-chip${tracePreset === "sealed" ? " active" : ""}`}
                    onClick={() => {
                      setSpecText(DEFAULT_SPEC);
                      setVerdicts(SEALED_VERDICTS);
                      setTracePreset("sealed");
                    }}
                  >
                    {c.tracePresets.sealed}
                  </button>
                  <button
                    type="button"
                    className={`preset-chip${tracePreset === "veto" ? " active" : ""}`}
                    onClick={() => {
                      setSpecText(DEFAULT_SPEC);
                      setVerdicts(VETO_VERDICTS);
                      setTracePreset("veto");
                    }}
                  >
                    {c.tracePresets.veto}
                  </button>
                </div>

                <label htmlFor="spec-editor" className="wb-label">{c.specLabel}</label>
                <textarea
                  id="spec-editor"
                  className="wb-textarea"
                  value={specText}
                  onChange={(e) => setSpecText(e.target.value)}
                />

                <div className="wb-label" style={{ marginTop: 18 }}>{c.verdictsLabel}</div>
                {verdicts.map((v, vIdx) => (
                  <div key={v.task_id} className={`verdict-card${v.status === "veto" ? " is-veto" : ""}`}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 10, flexWrap: "wrap" }}>
                      <span style={{ fontFamily: "var(--mono)", fontSize: 12.5, fontWeight: 500 }}>
                        {v.task_id} · @{v.role}
                      </span>
                      <KakuinSelect
                        value={v.status}
                        options={STATUS_OPTIONS}
                        size="sm"
                        ariaLabel={`${v.task_id} status`}
                        onChange={(val) => updateVerdictStatus(vIdx, val as VerdictStatus)}
                      />
                    </div>

                    <div className="k-table-wrap">
                      <table className="k-table compact">
                        <thead>
                          <tr>
                            <th style={{ width: 64 }}>AC</th>
                            <th style={{ width: 136 }}>Type</th>
                            <th>Reference</th>
                          </tr>
                        </thead>
                        <tbody>
                          {v.evidence.map((ev, eIdx) => (
                            <tr key={eIdx}>
                              <td>
                                <span style={{ fontFamily: "var(--pixel)", fontSize: 10, color: "var(--seal)" }}>
                                  {ev.ac}
                                </span>
                              </td>
                              <td>
                                <KakuinSelect
                                  value={ev.type}
                                  options={EVIDENCE_OPTIONS}
                                  size="sm"
                                  ariaLabel={`${ev.ac} evidence type`}
                                  onChange={(val) => updateEvidenceType(vIdx, eIdx, val as EvidenceType)}
                                />
                              </td>
                              <td style={{ fontFamily: "var(--mono)", fontSize: 11, color: "var(--ink-soft)" }}>
                                {ev.ref}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>

              {/* Right: Live Trace Board Table */}
              <div
                className={`wb-card paper-dark${textures.tornDark ? "" : " fallback"}`}
                style={textures.tornDark ? { backgroundImage: `url("${textures.tornDark}")` } : undefined}
              >
                <div className="nw-head">
                  <span>{c.traceResultTitle}</span>
                  <span className={`k-status-pill ${traceResult.code === 0 ? "dark-ok" : "dark-veto"}`}>
                    <span className="k-dot" style={{ backgroundColor: traceResult.code === 0 ? "#67c258" : "#e879f9" }} />
                    EXIT {traceResult.code}
                  </span>
                </div>

                {traceResult.code === 2 && (
                  <div className="veto-banner">
                    {c.vetoBanner}: {traceResult.vetoed.join(", ")}
                  </div>
                )}

                {traceResult.code === 0 && (
                  <div className="sealed-banner">
                    角印 TRACE SEALED ({traceResult.acs.length}/{traceResult.acs.length} AC covered)
                  </div>
                )}

                <div className="k-table-wrap dark">
                  <table className="k-table dark compact">
                    <thead>
                      <tr>
                        <th style={{ width: 64 }}>AC</th>
                        <th>Evidence Proof</th>
                        <th style={{ width: 78 }} className="num">Seal</th>
                      </tr>
                    </thead>
                    <tbody>
                      {traceResult.acs.map((ac) => {
                        const refs = traceResult.covered[ac] ?? [];
                        const ok = refs.length > 0 && traceResult.code !== 2;
                        return (
                          <tr key={ac} className={traceResult.code === 2 ? "veto-row" : undefined}>
                            <td style={{ fontFamily: "var(--pixel)", fontSize: 10.5, color: "#fff" }}>{ac}</td>
                            <td style={{ fontFamily: "var(--mono)", color: refs.length ? "#c4cedb" : "#ff9c8f" }}>
                              {refs.length ? refs.join("; ") : "MISSING EVIDENCE"}
                            </td>
                            <td className="num">
                              {ok ? (
                                <span className="hanko sm solid" title="Sealed">印</span>
                              ) : (
                                <span className="k-status-pill dark-veto">OPEN</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {traceResult.nonQualifyingNotes.length > 0 && (
                  <div style={{ marginTop: 12, fontFamily: "var(--mono)", fontSize: 11, color: "#f2c230" }}>
                    ! {c.nonQualifying} {traceResult.nonQualifyingNotes.join(", ")}
                  </div>
                )}

                <div style={{ marginTop: 16 }}>
                  <Link href="/office" className="btn sm btn-light">
                    {c.openOffice}
                  </Link>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      <SubpageFooter />
    </main>
  );
}
