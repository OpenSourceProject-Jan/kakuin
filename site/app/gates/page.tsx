"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import BackendOfflineCard from "@/components/ui/BackendOfflineCard";
import {
  KakuinSelect,
  KakuinSwitch,
  type SelectOption,
} from "@/components/ui/KakuinControls";
import { useSite } from "@/components/layout/SiteProvider";
import SubpageFooter from "@/components/layout/SubpageFooter";
import SubpageHeader from "@/components/layout/SubpageHeader";
import {
  kakuinApi,
  type CheckKey,
  type EvidenceType,
  type GateCheckResult,
  type GateRunRecord,
  type RunDetail,
  type RunSummary,
  type Tier,
  type TraceResult,
  type VerdictStatus,
} from "@/lib/kakuinApi";
import { GATES_COPY } from "@/lib/content/subpages";

const ALL_CHECKS: CheckKey[] = [
  "build",
  "lint",
  "test",
  "coverage",
  "sast",
  "sca",
];
const STATUS_OPTIONS: SelectOption[] = [
  {
    value: "pass",
    label: "pass",
    dotColor: "#5a9f4a",
    badge: "ok",
    badgeTone: "ok",
  },
  {
    value: "fail",
    label: "fail",
    dotColor: "#d8412f",
    badge: "exit 1",
    badgeTone: "veto",
  },
  {
    value: "veto",
    label: "veto",
    dotColor: "#c026d3",
    badge: "exit 2",
    badgeTone: "veto",
  },
  {
    value: "needs_info",
    label: "needs_info",
    dotColor: "#d99b00",
    badge: "hold",
    badgeTone: "warn",
  },
];
const EVIDENCE_OPTIONS: SelectOption[] = [
  {
    value: "test",
    label: "test",
    hint: "Automated test assertion",
    dotColor: "#5a9f4a",
    badge: "valid",
    badgeTone: "ok",
  },
  {
    value: "log",
    label: "log",
    hint: "Deterministic check log",
    dotColor: "#1d70d9",
    badge: "valid",
    badgeTone: "ok",
  },
  {
    value: "note",
    label: "note",
    hint: "Non-qualifying note",
    dotColor: "#d8412f",
    badge: "ignored",
    badgeTone: "veto",
  },
];
const ROLE_OPTIONS: SelectOption[] = [
  { value: "verifier", label: "verifier" },
  { value: "test-engineer", label: "test-engineer" },
  { value: "implementer", label: "implementer" },
  { value: "reviewer", label: "reviewer", badge: "VETO", badgeTone: "veto" },
  { value: "security", label: "security", badge: "VETO", badgeTone: "veto" },
  {
    value: "sre-release",
    label: "sre-release",
    badge: "VETO",
    badgeTone: "veto",
  },
];

export default function GatesPage() {
  const { locale, textures } = useSite();
  const c = GATES_COPY[locale];
  const isVi = locale === "vi";

  const [online, setOnline] = useState<boolean | null>(null);
  const [offlineErr, setOfflineErr] = useState<string | null>(null);
  const [mode, setMode] = useState<"gate" | "trace">("gate");
  const [tier, setTier] = useState<Tier>("standard");
  const [allowUnverified, setAllowUnverified] = useState(false);

  const [commands, setCommands] = useState<Partial<Record<CheckKey, string>>>(
    {}
  );
  const [savingCmds, setSavingCmds] = useState(false);
  const [cmdMsg, setCmdMsg] = useState<string | null>(null);

  const [runningGate, setRunningGate] = useState(false);
  const [gateResult, setGateResult] = useState<{
    ok: boolean;
    exit_code: number;
    gate_run_id: number;
    results: Record<string, GateCheckResult>;
  } | null>(null);
  const [history, setHistory] = useState<GateRunRecord[]>([]);

  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string>("");
  const [runDetail, setRunDetail] = useState<RunDetail | null>(null);
  const [specDraft, setSpecDraft] = useState("");
  const [traceResult, setTraceResult] = useState<TraceResult | null>(null);
  const [traceMsg, setTraceMsg] = useState<string | null>(null);

  const [vTaskId, setVTaskId] = useState("T4");
  const [vRole, setVRole] = useState("verifier");
  const [vStatus, setVStatus] = useState<VerdictStatus>("pass");
  const [vSummary, setVSummary] = useState("");
  const [vAc, setVAc] = useState("AC-1");
  const [vEvType, setVEvType] = useState<EvidenceType>("test");
  const [vEvRef, setVEvRef] = useState("");

  const loadAll = useCallback(async () => {
    const [chkRes, histRes, runsRes] = await Promise.all([
      kakuinApi.getProjectChecks(),
      kakuinApi.gateHistory(20),
      kakuinApi.listRuns(),
    ]);
    if (!chkRes.ok || !chkRes.data) {
      setOnline(false);
      setOfflineErr(chkRes.error ?? null);
      return;
    }
    setOnline(true);
    setOfflineErr(null);
    setCommands(chkRes.data.commands ?? {});
    if (histRes.ok && histRes.data) setHistory(histRes.data.history);
    if (runsRes.ok && runsRes.data) {
      setRuns(runsRes.data.runs);
      if (!selectedRunId && runsRes.data.runs[0]) {
        setSelectedRunId(runsRes.data.runs[0].id);
      }
    }
  }, [selectedRunId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const loadRunDetail = useCallback(async (id: string) => {
    if (!id) {
      setRunDetail(null);
      return;
    }
    const res = await kakuinApi.getRun(id);
    if (res.ok && res.data) {
      setRunDetail(res.data);
      setSpecDraft(res.data.run.spec_md);
      setTraceResult(res.data.trace);
      if (res.data.acs[0]) setVAc(res.data.acs[0]);
      if (res.data.tasks[0]) {
        setVTaskId(res.data.tasks[0].id);
        setVRole(res.data.tasks[0].role);
      }
    }
  }, []);

  useEffect(() => {
    if (online === true && selectedRunId) {
      loadRunDetail(selectedRunId);
    }
  }, [online, selectedRunId, loadRunDetail]);

  const handleSaveChecks = async () => {
    setSavingCmds(true);
    setCmdMsg(null);
    const res = await kakuinApi.saveProjectChecks(commands);
    setSavingCmds(false);
    setCmdMsg(
      res.ok
        ? isVi
          ? "Đã lưu .team/project.json"
          : "Saved .team/project.json"
        : (res.error ?? "Save failed")
    );
  };

  const handleRunGate = async () => {
    setRunningGate(true);
    setCmdMsg(null);
    const res = await kakuinApi.runGate({
      tier,
      allow_unverified: allowUnverified,
      run_id: selectedRunId || undefined,
    });
    setRunningGate(false);
    if (!res.ok || !res.data) {
      setCmdMsg(res.error ?? "Gate execution failed");
      return;
    }
    setGateResult(res.data);
    const hist = await kakuinApi.gateHistory(20);
    if (hist.ok && hist.data) setHistory(hist.data.history);
  };

  const handleSaveSpecAndTrace = async () => {
    if (!selectedRunId) return;
    setTraceMsg(null);
    const res = await kakuinApi.updateSpec(selectedRunId, specDraft);
    if (!res.ok || !res.data) {
      setTraceMsg(res.error ?? "Failed to update SPEC");
      return;
    }
    setTraceResult(res.data.trace);
    setTraceMsg(
      isVi ? "Đã lưu SPEC.md & chạy trace." : "Saved SPEC.md & updated trace."
    );
    loadRunDetail(selectedRunId);
  };

  const handleSubmitVerdict = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRunId) return;
    setTraceMsg(null);
    const res = await kakuinApi.submitVerdict(selectedRunId, {
      task_id: vTaskId,
      role: vRole,
      status: vStatus,
      summary: vSummary || `${vRole} -> ${vStatus}`,
      evidence: vEvRef.trim()
        ? [{ ac: vAc, type: vEvType, ref: vEvRef.trim() }]
        : [],
    });
    if (!res.ok || !res.data) {
      setTraceMsg(res.error ?? "Failed to submit verdict");
      return;
    }
    setTraceResult(res.data.trace);
    setVSummary("");
    setVEvRef("");
    setTraceMsg(
      isVi
        ? `Đã lưu verdict (${res.data.run_status}).`
        : `Verdict saved (run: ${res.data.run_status}).`
    );
    loadRunDetail(selectedRunId);
  };

  const handleRunTrace = async () => {
    if (!selectedRunId) return;
    const res = await kakuinApi.runTrace(selectedRunId);
    if (res.ok && res.data) {
      setTraceResult(res.data);
    }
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
          {online === false ? (
            <BackendOfflineCard
              locale={locale}
              error={offlineErr}
              onRetry={loadAll}
            />
          ) : (
            <>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 12,
                  marginBottom: 20,
                }}
              >
                <div className="preset-row" style={{ marginTop: 0 }}>
                  <button
                    type="button"
                    className={`preset-chip${mode === "gate" ? " active" : ""}`}
                    onClick={() => setMode("gate")}
                  >
                    {c.modeGate}
                  </button>
                  <button
                    type="button"
                    className={`preset-chip${mode === "trace" ? " active" : ""}`}
                    onClick={() => setMode("trace")}
                  >
                    {c.modeTrace}
                  </button>
                </div>

                <Link href="/office" className="btn sm btn-dark">
                  {c.openOffice}
                </Link>
              </div>

              {mode === "gate" ? (
                <>
                  <div className="workbench-grid" data-pxr="">
                    <div
                      className={`wb-card paper-washi${textures.tornLight ? "" : " fallback"}`}
                      style={
                        textures.tornLight
                          ? { backgroundImage: `url("${textures.tornLight}")` }
                          : undefined
                      }
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 8,
                          marginBottom: 12,
                        }}
                      >
                        <span className="wb-label" style={{ margin: 0 }}>
                          {c.configLabel}
                        </span>
                        <div className="preset-row" style={{ marginTop: 0 }}>
                          {(["low", "standard", "high"] as Tier[]).map((t) => (
                            <button
                              key={t}
                              type="button"
                              className={`preset-chip${tier === t ? " active" : ""}`}
                              onClick={() => setTier(t)}
                            >
                              {t}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div
                        style={{ display: "grid", gap: 10, marginBottom: 14 }}
                      >
                        {ALL_CHECKS.map((ck) => (
                          <div
                            key={ck}
                            style={{
                              display: "grid",
                              gridTemplateColumns: "92px 1fr",
                              gap: 8,
                              alignItems: "center",
                            }}
                          >
                            <label
                              htmlFor={`chk-${ck}`}
                              style={{
                                fontFamily: "var(--mono)",
                                fontSize: 12,
                                fontWeight: 500,
                              }}
                            >
                              {ck}
                            </label>
                            <input
                              id={`chk-${ck}`}
                              className="wb-input"
                              placeholder={
                                isVi
                                  ? "(chưa cấu hình → unverified)"
                                  : "(unconfigured → unverified)"
                              }
                              value={commands[ck] ?? ""}
                              onChange={(e) =>
                                setCommands((prev) => ({
                                  ...prev,
                                  [ck]: e.target.value,
                                }))
                              }
                            />
                          </div>
                        ))}
                      </div>

                      <KakuinSwitch
                        size="sm"
                        checked={allowUnverified}
                        onChange={setAllowUnverified}
                        label={c.allowUnverified}
                      />

                      <div
                        style={{
                          display: "flex",
                          gap: 8,
                          marginTop: 14,
                          flexWrap: "wrap",
                        }}
                      >
                        <button
                          type="button"
                          className="btn sm btn-dark"
                          disabled={savingCmds}
                          onClick={handleSaveChecks}
                        >
                          {savingCmds
                            ? "Saving..."
                            : isVi
                              ? "Lưu cấu hình"
                              : "Save project.json"}
                        </button>
                        <button
                          type="button"
                          className="btn sm btn-seal"
                          disabled={runningGate}
                          onClick={handleRunGate}
                        >
                          {runningGate ? c.running : c.runGate}
                        </button>
                      </div>

                      {cmdMsg && (
                        <div
                          style={{
                            marginTop: 10,
                            fontFamily: "var(--mono)",
                            fontSize: 11.5,
                            color: "#09665b",
                          }}
                        >
                          {cmdMsg}
                        </div>
                      )}
                    </div>

                    {/* Right: Real Gate Execution Output */}
                    <div
                      className={`wb-card paper-dark${textures.tornDark ? "" : " fallback"}`}
                      style={
                        textures.tornDark
                          ? { backgroundImage: `url("${textures.tornDark}")` }
                          : undefined
                      }
                    >
                      <div className="nw-head">
                        <span>{c.resultLabel}</span>
                        {gateResult && (
                          <span
                            className={`badge-dark ${gateResult.ok ? "ok" : "veto"}`}
                          >
                            exit {gateResult.exit_code} · #
                            {gateResult.gate_run_id}
                          </span>
                        )}
                      </div>
                      <pre className="json-pre">
                        {gateResult
                          ? JSON.stringify(gateResult, null, 2)
                          : isVi
                            ? "// Bấm Run Gate để chạy lệnh thật trong .team/project.json"
                            : "// Click Run Gate to execute real commands from .team/project.json"}
                      </pre>
                    </div>
                  </div>

                  {/* Real SQLite-style DB Gate History */}
                  <div style={{ marginTop: 32 }} data-pxr="">
                    <h2
                      className="h3"
                      style={{ fontSize: 22, marginBottom: 12 }}
                    >
                      {isVi
                        ? "Lịch sử chạy Gate (lưu trong DB)"
                        : "Gate Execution History (persisted in DB)"}
                    </h2>
                    <div className="k-table-wrap">
                      <table className="k-table">
                        <thead>
                          <tr>
                            <th>#</th>
                            <th>Tier</th>
                            <th>Run</th>
                            <th>Checks</th>
                            <th className="num">Exit</th>
                          </tr>
                        </thead>
                        <tbody>
                          {history.length === 0 ? (
                            <tr>
                              <td
                                colSpan={5}
                                style={{
                                  fontFamily: "var(--mono)",
                                  fontSize: 12,
                                  color: "var(--ink-mute)",
                                }}
                              >
                                {isVi
                                  ? "Chưa có lịch sử chạy gate nào."
                                  : "No gate runs recorded yet."}
                              </td>
                            </tr>
                          ) : (
                            history.map((h) => (
                              <tr key={h.id}>
                                <td style={{ fontFamily: "var(--mono)" }}>
                                  #{h.id}
                                </td>
                                <td>
                                  <span className="k-status-pill info">
                                    {h.tier}
                                  </span>
                                </td>
                                <td
                                  style={{
                                    fontFamily: "var(--mono)",
                                    fontSize: 11,
                                  }}
                                >
                                  {h.run_id ?? "—"}
                                </td>
                                <td
                                  style={{
                                    fontFamily: "var(--mono)",
                                    fontSize: 11,
                                  }}
                                >
                                  {Object.entries(h.results ?? {})
                                    .map(([k, v]) => `${k}:${v?.status ?? "?"}`)
                                    .join(" · ")}
                                </td>
                                <td className="num">
                                  <span
                                    className={`k-status-pill ${h.ok ? "ok" : "veto"}`}
                                  >
                                    exit {h.exit_code}
                                  </span>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              ) : (
                <div className="workbench-grid" data-pxr="">
                  <div
                    className={`wb-card paper-washi${textures.tornLight ? "" : " fallback"}`}
                    style={
                      textures.tornLight
                        ? { backgroundImage: `url("${textures.tornLight}")` }
                        : undefined
                    }
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                        marginBottom: 12,
                      }}
                    >
                      <label
                        htmlFor="trace-run-sel"
                        className="wb-label"
                        style={{ margin: 0 }}
                      >
                        Run
                      </label>
                      {runs.length > 0 && (
                        <select
                          id="trace-run-sel"
                          className="wb-input"
                          style={{ width: "auto", minWidth: 220 }}
                          value={selectedRunId}
                          onChange={(e) => setSelectedRunId(e.target.value)}
                        >
                          {runs.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.id} ({r.tier} · {r.status})
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    {runs.length === 0 ? (
                      <div className="handoff-card">
                        {isVi
                          ? "Chưa có Run nào trong DB. Hãy tạo Run ở trang "
                          : "No runs in DB yet. Create one on "}
                        <Link
                          href="/triage"
                          style={{ textDecoration: "underline" }}
                        >
                          /triage
                        </Link>
                        .
                      </div>
                    ) : (
                      <>
                        <label htmlFor="trace-spec-input" className="wb-label">
                          {c.specLabel}
                        </label>
                        <textarea
                          id="trace-spec-input"
                          className="wb-textarea"
                          style={{
                            minHeight: 110,
                            fontFamily: "var(--mono)",
                            fontSize: 12,
                          }}
                          value={specDraft}
                          onChange={(e) => setSpecDraft(e.target.value)}
                        />
                        <div
                          style={{
                            display: "flex",
                            gap: 8,
                            marginTop: 8,
                            marginBottom: 18,
                          }}
                        >
                          <button
                            type="button"
                            className="btn sm btn-dark"
                            onClick={handleSaveSpecAndTrace}
                          >
                            {isVi ? "Lưu SPEC & Trace" : "Save SPEC & Trace"}
                          </button>
                          <button
                            type="button"
                            className="btn sm btn-light"
                            onClick={handleRunTrace}
                          >
                            Run Trace
                          </button>
                        </div>

                        <form
                          onSubmit={handleSubmitVerdict}
                          style={{
                            borderTop: "1px dashed var(--line)",
                            paddingTop: 14,
                            display: "grid",
                            gap: 10,
                          }}
                        >
                          <div className="wb-label" style={{ margin: 0 }}>
                            {isVi
                              ? "Ghi Verdict thật vào DB"
                              : "Submit Real Verdict to DB"}
                          </div>
                          <div
                            style={{
                              display: "grid",
                              gridTemplateColumns: "1fr 1fr",
                              gap: 8,
                            }}
                          >
                            <input
                              className="wb-input"
                              placeholder="Task ID (e.g. T4)"
                              value={vTaskId}
                              onChange={(e) => setVTaskId(e.target.value)}
                            />
                            <KakuinSelect
                              value={vRole}
                              options={ROLE_OPTIONS}
                              fullWidth
                              onChange={setVRole}
                            />
                          </div>
                          <div
                            style={{
                              display: "grid",
                              gridTemplateColumns: "1fr 1fr",
                              gap: 8,
                            }}
                          >
                            <KakuinSelect
                              value={vStatus}
                              options={STATUS_OPTIONS}
                              fullWidth
                              onChange={(v) => setVStatus(v as VerdictStatus)}
                            />
                            <KakuinSelect
                              value={vEvType}
                              options={EVIDENCE_OPTIONS}
                              fullWidth
                              onChange={(v) => setVEvType(v as EvidenceType)}
                            />
                          </div>
                          <div
                            style={{
                              display: "grid",
                              gridTemplateColumns: "120px 1fr",
                              gap: 8,
                            }}
                          >
                            <input
                              className="wb-input"
                              placeholder="AC-1"
                              value={vAc}
                              onChange={(e) => setVAc(e.target.value)}
                            />
                            <input
                              className="wb-input"
                              placeholder="Evidence ref (e.g. tests/auth.rs)"
                              value={vEvRef}
                              onChange={(e) => setVEvRef(e.target.value)}
                            />
                          </div>
                          <input
                            className="wb-input"
                            placeholder="Summary"
                            value={vSummary}
                            onChange={(e) => setVSummary(e.target.value)}
                          />
                          <button type="submit" className="btn sm btn-seal">
                            {isVi ? "Gửi Verdict" : "Submit Verdict"}
                          </button>
                        </form>

                        {traceMsg && (
                          <div
                            style={{
                              marginTop: 10,
                              fontFamily: "var(--mono)",
                              fontSize: 11.5,
                              color: "#09665b",
                            }}
                          >
                            {traceMsg}
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {/* Right: Live Trace Output + Existing Verdicts */}
                  <div
                    className={`wb-card paper-dark${textures.tornDark ? "" : " fallback"}`}
                    style={
                      textures.tornDark
                        ? { backgroundImage: `url("${textures.tornDark}")` }
                        : undefined
                    }
                  >
                    <div className="nw-head">
                      <span>{c.traceResultTitle}</span>
                      {traceResult && (
                        <span
                          className={`badge-dark ${traceResult.ok ? "ok" : "veto"}`}
                        >
                          {traceResult.ok
                            ? "SEALED"
                            : traceResult.vetoed?.length
                              ? "VETO"
                              : "MISSING"}
                        </span>
                      )}
                    </div>
                    <pre className="json-pre">
                      {traceResult
                        ? JSON.stringify(traceResult, null, 2)
                        : "{}"}
                    </pre>
                    {runDetail && runDetail.verdicts.length > 0 && (
                      <div style={{ marginTop: 14 }}>
                        <div className="dossier-k" style={{ marginBottom: 6 }}>
                          DB Verdicts ({runDetail.verdicts.length})
                        </div>
                        <div style={{ display: "grid", gap: 6 }}>
                          {runDetail.verdicts.map((v) => (
                            <div
                              key={v.task_id}
                              style={{
                                padding: "8px 10px",
                                borderRadius: 7,
                                background: "rgba(255,255,255,0.04)",
                                border: "1px solid var(--dl)",
                                fontFamily: "var(--mono)",
                                fontSize: 11,
                              }}
                            >
                              <span style={{ color: "#9ec5ff" }}>
                                {v.task_id}
                              </span>{" "}
                              · @{v.role} →{" "}
                              <strong
                                style={{
                                  color:
                                    v.status === "pass" ? "#96e086" : "#ff9080",
                                }}
                              >
                                {v.status}
                              </strong>{" "}
                              <span style={{ color: "#a8b3c2" }}>
                                {v.summary}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      <SubpageFooter />
    </main>
  );
}
