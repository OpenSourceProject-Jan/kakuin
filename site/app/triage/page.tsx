"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import AgentSprite from "@/components/ui/AgentSprite";
import BackendOfflineCard from "@/components/ui/BackendOfflineCard";
import { useSite } from "@/components/layout/SiteProvider";
import SubpageFooter from "@/components/layout/SubpageFooter";
import SubpageHeader from "@/components/layout/SubpageHeader";
import { kakuinApi, type JevResponse } from "@/lib/kakuinApi";
import { TRIAGE_COPY } from "@/lib/content/subpages";

export default function TriagePage() {
  const router = useRouter();
  const { locale, textures } = useSite();
  const c = TRIAGE_COPY[locale];
  const isVi = locale === "vi";

  const [task, setTask] = useState("");
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<"jev" | "plan">("jev");
  const [dagView, setDagView] = useState<"waves" | "table">("waves");
  const [copied, setCopied] = useState(false);

  const [online, setOnline] = useState<boolean | null>(null);
  const [offlineErr, setOfflineErr] = useState<string | null>(null);
  const [jev, setJev] = useState<JevResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [actionErr, setActionErr] = useState<string | null>(null);

  const checkHealth = useCallback(async () => {
    const res = await kakuinApi.health();
    setOnline(res.ok);
    setOfflineErr(res.ok ? null : (res.error ?? null));
  }, []);

  useEffect(() => {
    checkHealth();
  }, [checkHealth]);

  const runTriage = useCallback(
    async (text: string, ov: Record<string, string>) => {
      const cleaned = text.trim();
      if (!cleaned) {
        setJev(null);
        return;
      }
      setBusy(true);
      setActionErr(null);
      const res = await kakuinApi.jev(cleaned, ov);
      setBusy(false);
      if (!res.ok) {
        if (res.status === 0) {
          setOnline(false);
          setOfflineErr(res.error ?? null);
        } else {
          setActionErr(res.error ?? "JEV error");
        }
        return;
      }
      setOnline(true);
      setJev(res.data ?? null);
    },
    []
  );

  useEffect(() => {
    if (online !== true || !task.trim()) return;
    const t = window.setTimeout(() => {
      runTriage(task, answers);
    }, 220);
    return () => window.clearTimeout(t);
  }, [task, answers, online, runTriage]);

  const handleCreateRun = async () => {
    const cleaned = task.trim();
    if (!cleaned) return;
    setCreating(true);
    setActionErr(null);
    const res = await kakuinApi.createRun({
      task: cleaned,
      tier: jev?.tier ?? undefined,
      answers,
    });
    setCreating(false);
    if (!res.ok || !res.data) {
      setActionErr(res.error ?? "Failed to create run");
      return;
    }
    router.push(`/office?run=${encodeURIComponent(res.data.run)}`);
  };

  const activeTier = jev?.active_tier ?? "standard";
  const cliCmd = `kakuin jev --task "${task.replace(/"/g, '\\"')}"\nkakuin plan --tier ${activeTier} --json`;

  const outputJson = jev
    ? tab === "jev"
      ? JSON.stringify(
          {
            decisions: jev.decisions,
            handoff: jev.handoff,
            ambiguous: jev.ambiguous,
            tier: jev.tier,
          },
          null,
          2
        )
      : JSON.stringify(
          {
            tier: activeTier,
            checks: jev.checks,
            waves: jev.waves,
            veto_roles: jev.veto_roles,
            plan: jev.plan,
          },
          null,
          2
        )
    : "{}";

  const handleCopy = () => {
    navigator.clipboard?.writeText(cliCmd).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const waveTaskMap = (jev?.plan ?? []).reduce<
    Record<
      string,
      typeof jev extends null ? never : NonNullable<typeof jev>["plan"][number]
    >
  >((acc, t) => {
    acc[t.id] = t;
    return acc;
  }, {});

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
              onRetry={checkHealth}
            />
          ) : (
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
                    }}
                  >
                    <label
                      htmlFor="jev-task-input"
                      className="wb-label"
                      style={{ margin: 0 }}
                    >
                      {c.inputLabel}
                    </label>
                    <span
                      className="k-status-pill"
                      style={{
                        background: "rgba(14,159,142,0.14)",
                        color: "#09665b",
                      }}
                    >
                      <span
                        className="k-dot"
                        style={{ backgroundColor: "#0e9f8e" }}
                      />
                      {busy
                        ? isVi
                          ? "Đang gọi API..."
                          : "Calling API..."
                        : "LIVE API"}
                    </span>
                  </div>

                  <textarea
                    id="jev-task-input"
                    className="wb-textarea"
                    style={{ marginTop: 8 }}
                    placeholder={
                      isVi
                        ? "Nhập yêu cầu kỹ thuật thật (vd: Thêm xác thực HMAC cho webhook <= 20ms)..."
                        : "Enter a real engineering task (e.g. Add webhook HMAC verification <= 20ms)..."
                    }
                    value={task}
                    onChange={(e) => {
                      setTask(e.target.value);
                      setAnswers({});
                    }}
                  />

                  <div className="preset-row">
                    <span
                      style={{
                        fontFamily: "var(--mono)",
                        fontSize: 10.5,
                        color: "var(--ink-mute)",
                        alignSelf: "center",
                      }}
                    >
                      {c.presetsLabel}
                    </span>
                    {c.presets.map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        className={`preset-chip${task === p.text ? " active" : ""}`}
                        onClick={() => {
                          setTask(p.text);
                          setAnswers({});
                        }}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>

                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginTop: 20,
                    }}
                  >
                    <span className="wb-label" style={{ margin: 0 }}>
                      {c.handoffTitle}
                    </span>
                    {Object.keys(answers).length > 0 && (
                      <button
                        type="button"
                        className="preset-chip"
                        onClick={() => setAnswers({})}
                      >
                        {c.resetAnswers}
                      </button>
                    )}
                  </div>

                  {!task.trim() ? (
                    <div className="handoff-card" style={{ marginTop: 10 }}>
                      <span
                        style={{
                          fontFamily: "var(--mono)",
                          fontSize: 12,
                          color: "var(--ink-mute)",
                        }}
                      >
                        {isVi
                          ? "Nhập mô tả yêu cầu để phân loại bằng POST /api/jev."
                          : "Enter a task above to classify via POST /api/jev."}
                      </span>
                    </div>
                  ) : jev && jev.handoff.length === 0 ? (
                    <div
                      className="handoff-card"
                      style={{
                        marginTop: 10,
                        borderColor: "rgba(90,159,74,0.45)",
                        background: "#f3faf1",
                      }}
                    >
                      <span
                        style={{
                          fontFamily: "var(--mono)",
                          fontSize: 12,
                          color: "#2d6a22",
                        }}
                      >
                        ✓ {c.handoffEmpty}
                      </span>
                    </div>
                  ) : (
                    <div className="handoff-list">
                      {(jev?.handoff ?? []).slice(0, 3).map((q) => (
                        <div key={q.id} className="handoff-card">
                          <div
                            style={{
                              fontFamily: "var(--mono)",
                              fontSize: 10,
                              color: "var(--seal)",
                              marginBottom: 3,
                            }}
                          >
                            {q.id}
                          </div>
                          <div style={{ fontSize: 13.5, marginBottom: 8 }}>
                            {q.question}
                          </div>
                          <div className="preset-row" style={{ marginTop: 0 }}>
                            {q.options.map((opt) => (
                              <button
                                key={opt}
                                type="button"
                                className="preset-chip"
                                onClick={() =>
                                  setAnswers((o) => ({ ...o, [q.id]: opt }))
                                }
                              >
                                {opt}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {actionErr && (
                    <div
                      style={{
                        marginTop: 12,
                        fontFamily: "var(--mono)",
                        fontSize: 11.5,
                        color: "var(--seal)",
                      }}
                    >
                      {actionErr}
                    </div>
                  )}

                  <div
                    style={{
                      marginTop: 18,
                      display: "flex",
                      gap: 10,
                      flexWrap: "wrap",
                    }}
                  >
                    <button
                      type="button"
                      className="btn btn-seal"
                      disabled={!task.trim() || creating}
                      onClick={handleCreateRun}
                    >
                      {creating
                        ? isVi
                          ? "Đang tạo Run..."
                          : "Creating Run..."
                        : isVi
                          ? "Tạo Run thật & Mở Office →"
                          : "Create Real Run & Open Office →"}
                    </button>
                    <Link href="/office" className="btn btn-light">
                      {isVi ? "Xem các Run hiện có" : "View Existing Runs"}
                    </Link>
                  </div>
                </div>

                {/* Right: Live JSON Response from Rust API */}
                <div
                  className={`wb-card paper-dark${textures.tornDark ? "" : " fallback"}`}
                  style={
                    textures.tornDark
                      ? { backgroundImage: `url("${textures.tornDark}")` }
                      : undefined
                  }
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
                    <span
                      className={`badge-dark${activeTier === "high" ? " veto" : " ok"}`}
                    >
                      tier: {activeTier}
                    </span>
                  </div>

                  {jev && !jev.tier && (
                    <div
                      style={{
                        fontFamily: "var(--mono)",
                        fontSize: 11,
                        color: "#f2c230",
                        marginBottom: 10,
                      }}
                    >
                      ! risk.tier {c.tierUnassigned}
                    </div>
                  )}

                  <pre className="json-pre">{outputJson}</pre>

                  <div
                    style={{
                      marginTop: 14,
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8,
                      flexWrap: "wrap",
                    }}
                  >
                    <span
                      style={{
                        fontFamily: "var(--mono)",
                        fontSize: 10.5,
                        color: "var(--dm)",
                      }}
                    >
                      POST /api/jev → POST /api/runs
                    </span>
                    <button
                      type="button"
                      className="btn sm btn-light"
                      onClick={handleCopy}
                      disabled={!task.trim()}
                    >
                      {copied ? c.copied : c.copyCmd}
                    </button>
                  </div>
                </div>
              </div>

              {jev && jev.waves.length > 0 && (
                <div style={{ marginTop: 36 }} data-pxr="">
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: 12,
                      marginBottom: 10,
                    }}
                  >
                    <h2 className="h3" style={{ fontSize: 24 }}>
                      {c.dagTitle}
                    </h2>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        flexWrap: "wrap",
                      }}
                    >
                      <span
                        style={{
                          fontFamily: "var(--mono)",
                          fontSize: 11,
                          color: "var(--ink-mute)",
                        }}
                      >
                        {c.checksTitle}:
                      </span>
                      {jev.checks.map((ck) => (
                        <span
                          key={ck}
                          className="badge-dark"
                          style={{ background: "#181a1f", color: "#96e086" }}
                        >
                          {ck}
                        </span>
                      ))}
                      <div className="k-seg">
                        <button
                          type="button"
                          className={`k-seg-btn${dagView === "waves" ? " active-fail" : ""}`}
                          style={
                            dagView === "waves"
                              ? { background: "#181a1f" }
                              : undefined
                          }
                          onClick={() => setDagView("waves")}
                        >
                          Waves
                        </button>
                        <button
                          type="button"
                          className={`k-seg-btn${dagView === "table" ? " active-fail" : ""}`}
                          style={
                            dagView === "table"
                              ? { background: "#181a1f" }
                              : undefined
                          }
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
                          {jev.waves.flatMap((wave, wi) =>
                            wave.map((tid) => {
                              const item = waveTaskMap[tid];
                              if (!item) return null;
                              const isVeto = jev.veto_roles.includes(item.role);
                              return (
                                <tr
                                  key={item.id}
                                  className={isVeto ? "veto-row" : undefined}
                                >
                                  <td
                                    style={{
                                      fontFamily: "var(--mono)",
                                      color: "var(--ink-mute)",
                                    }}
                                  >
                                    W{wi + 1}
                                    {wave.length > 1 ? " ‖" : ""}
                                  </td>
                                  <td
                                    style={{
                                      fontFamily: "var(--pixel)",
                                      fontSize: 10.5,
                                      color: "var(--seal)",
                                    }}
                                  >
                                    {item.id}
                                  </td>
                                  <td
                                    style={{
                                      fontFamily: "var(--mono)",
                                      fontWeight: 500,
                                    }}
                                  >
                                    <div
                                      style={{
                                        display: "flex",
                                        alignItems: "center",
                                        gap: 8,
                                      }}
                                    >
                                      <span
                                        className={`agent-avatar-frame sm${isVeto ? " veto" : ""}`}
                                      >
                                        <AgentSprite
                                          roleId={item.role}
                                          alt={item.role}
                                          size="sm"
                                          speed="calm"
                                        />
                                      </span>
                                      <span>{item.role}</span>
                                    </div>
                                  </td>
                                  <td
                                    style={{
                                      fontFamily: "var(--mono)",
                                      fontSize: 11.5,
                                      color: "var(--ink-soft)",
                                    }}
                                  >
                                    {item.mode}
                                  </td>
                                  <td
                                    style={{
                                      fontFamily: "var(--mono)",
                                      fontSize: 11.5,
                                      color: "var(--ink-mute)",
                                    }}
                                  >
                                    {item.depends_on.length
                                      ? item.depends_on.join(", ")
                                      : "root"}
                                  </td>
                                  <td className="num">
                                    {isVeto ? (
                                      <span className="k-status-pill veto">
                                        VETO
                                      </span>
                                    ) : (
                                      <span className="k-status-pill">
                                        standard
                                      </span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="dag-lanes">
                      {jev.waves.map((wave, wi) => (
                        <div key={wi} className="wave-lane">
                          <div className="wave-lane-head">
                            <span>
                              Wave {wi + 1}{" "}
                              {wave.length > 1 ? "· PARALLEL" : "· SEQUENTIAL"}
                            </span>
                            <span>
                              {wave.length} task{wave.length > 1 ? "s" : ""}
                            </span>
                          </div>
                          <div className="dag-row">
                            {wave.map((tid) => {
                              const item = waveTaskMap[tid];
                              if (!item) return null;
                              const isVeto = jev.veto_roles.includes(item.role);
                              return (
                                <div
                                  key={item.id}
                                  className={`dag-card${isVeto ? " veto" : ""}`}
                                >
                                  <div
                                    style={{
                                      display: "flex",
                                      justifyContent: "space-between",
                                      alignItems: "center",
                                      gap: 8,
                                      marginBottom: 4,
                                    }}
                                  >
                                    <span
                                      style={{
                                        fontFamily: "var(--pixel)",
                                        fontSize: 11,
                                        color: "var(--seal)",
                                      }}
                                    >
                                      {item.id}
                                    </span>
                                    {isVeto && (
                                      <span
                                        className="badge-dark veto"
                                        style={{ fontSize: 9 }}
                                      >
                                        {c.vetoHint}
                                      </span>
                                    )}
                                  </div>
                                  <div
                                    style={{
                                      display: "flex",
                                      alignItems: "center",
                                      gap: 8,
                                      marginTop: 4,
                                    }}
                                  >
                                    <span
                                      className={`agent-avatar-frame sm${isVeto ? " veto" : ""}`}
                                    >
                                      <AgentSprite
                                        roleId={item.role}
                                        alt={item.role}
                                        size="sm"
                                        speed="calm"
                                      />
                                    </span>
                                    <div style={{ minWidth: 0 }}>
                                      <div
                                        style={{
                                          fontFamily: "var(--mono)",
                                          fontSize: 12.5,
                                          fontWeight: 500,
                                        }}
                                      >
                                        {item.role}
                                      </div>
                                      <div
                                        style={{
                                          fontFamily: "var(--mono)",
                                          fontSize: 10.5,
                                          color: "var(--ink-mute)",
                                          marginTop: 2,
                                        }}
                                      >
                                        mode: {item.mode} · ←{" "}
                                        {item.depends_on.length
                                          ? item.depends_on.join(", ")
                                          : "root"}
                                      </div>
                                    </div>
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
              )}
            </>
          )}
        </div>
      </section>

      <SubpageFooter />
    </main>
  );
}
