"use client";

import { useMemo, useState } from "react";
import { KakuinSwitch } from "@/components/ui/KakuinControls";
import { useSite } from "@/components/layout/SiteProvider";
import SubpageFooter from "@/components/layout/SubpageFooter";
import SubpageHeader from "@/components/layout/SubpageHeader";
import {
  planInitFiles,
  type IdeTarget,
  type StackPreset,
} from "@/lib/engine/kakuin";
import { SETUP_COPY } from "@/lib/content/subpages";

const IDE_LIST: { id: IdeTarget; label: string }[] = [
  { id: "claude", label: "Claude Code" },
  { id: "codex", label: "Codex CLI" },
  { id: "antigravity", label: "Antigravity" },
  { id: "generic", label: "Generic" },
];

export default function SetupPage() {
  const { locale, textures } = useSite();
  const c = SETUP_COPY[locale];

  const [targets, setTargets] = useState<IdeTarget[]>(["claude", "antigravity"]);
  const [stack, setStack] = useState<StackPreset>("rust");
  const [dryRun, setDryRun] = useState(false);
  const [force, setForce] = useState(false);
  const [hooks, setHooks] = useState(true);
  const [shared, setShared] = useState(false);
  const [userEdited, setUserEdited] = useState<Record<string, boolean>>({
    ".team/project.json": true,
  });
  const [selectedPath, setSelectedPath] = useState(".team/project.json");
  const [doctorOk, setDoctorOk] = useState<Record<string, boolean>>({ bin: true, proj: true });
  const [copied, setCopied] = useState(false);

  const toggleTarget = (id: IdeTarget) => {
    setTargets((prev) =>
      prev.includes(id)
        ? prev.length > 1
          ? prev.filter((x) => x !== id)
          : prev
        : [...prev, id],
    );
  };

  const files = useMemo(
    () => planInitFiles(targets, stack, { dryRun, force, hooks, shared, userEdited }),
    [targets, stack, dryRun, force, hooks, shared, userEdited],
  );

  const activeFile = files.find((f) => f.path === selectedPath) ?? files[0];

  const cliLines = [
    `kakuin init --ai ${targets.join(",")}${dryRun ? " --dry-run" : ""}${force ? " --force" : ""}`,
    "kakuin doctor",
    ...(hooks
      ? [
          `kakuin hooks install --ai ${targets.filter((x) => x === "claude" || x === "antigravity").join(",") || "claude"}${shared ? " --shared" : ""}`,
        ]
      : []),
    "kakuin ui --port 8765",
  ].join("\n");

  const copyCli = () => {
    navigator.clipboard?.writeText(cliLines).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  const doctorPassCount = c.doctorChecks.filter((d) => doctorOk[d.id]).length;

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
          {/* Top Config Bar */}
          <div
            className={`wb-card paper-washi${textures.tornLight ? "" : " fallback"}`}
            style={{
              marginBottom: 22,
              ...(textures.tornLight ? { backgroundImage: `url("${textures.tornLight}")` } : {}),
            }}
            data-pxr=""
          >
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.35fr) minmax(0, 0.9fr) minmax(0, 1.1fr)", gap: 18 }}>
              <div>
                <div className="wb-label">{c.idesLabel}</div>
                <div className="preset-row" style={{ marginTop: 0 }}>
                  {IDE_LIST.map((ide) => (
                    <button
                      key={ide.id}
                      type="button"
                      className={`preset-chip${targets.includes(ide.id) ? " active" : ""}`}
                      onClick={() => toggleTarget(ide.id)}
                    >
                      {ide.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="wb-label">{c.stackLabel}</div>
                <div className="preset-row" style={{ marginTop: 0 }}>
                  {(["rust", "nextjs", "python", "go"] as StackPreset[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      className={`preset-chip${stack === st ? " active" : ""}`}
                      onClick={() => setStack(st)}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="wb-label">{c.flagsLabel}</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
                  <KakuinSwitch size="sm" checked={dryRun} onChange={setDryRun} label="--dry-run" />
                  <KakuinSwitch size="sm" checked={force} onChange={setForce} label="--force" />
                  <KakuinSwitch size="sm" checked={hooks} onChange={setHooks} label="hooks" tone="green" />
                  <KakuinSwitch size="sm" checked={shared} onChange={setShared} label="--shared" />
                </div>
              </div>
            </div>
          </div>

          <div className="workbench-grid" data-pxr="">
            {/* Left: Structured Generated File Plan Table */}
            <div
              className={`wb-card paper-washi${textures.tornLight ? "" : " fallback"}`}
              style={textures.tornLight ? { backgroundImage: `url("${textures.tornLight}")` } : undefined}
            >
              <div className="wb-label">{c.treeTitle} ({files.length})</div>
              <div className="k-table-wrap">
                <table className="k-table clickable compact">
                  <thead>
                    <tr>
                      <th>File Path</th>
                      <th style={{ width: 128 }}>Action</th>
                      <th style={{ width: 92 }} className="num">{c.editedToggle}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {files.map((f) => {
                      const isSelected = activeFile?.path === f.path;
                      return (
                        <tr
                          key={f.path}
                          className={isSelected ? "selected" : undefined}
                          onClick={() => setSelectedPath(f.path)}
                        >
                          <td style={{ fontFamily: "var(--mono)", fontSize: 11.5, color: "var(--ink-head)" }}>
                            {f.path}
                          </td>
                          <td>
                            <span className={`act-badge act-${f.action}`}>{f.action}</span>
                          </td>
                          <td className="num">
                            {f.editableByUser && (
                              <KakuinSwitch
                                size="sm"
                                checked={Boolean(userEdited[f.path])}
                                onChange={(checked) =>
                                  setUserEdited((prev) => ({ ...prev, [f.path]: checked }))
                                }
                              />
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Right: Dark OS File & CLI Preview */}
            <div
              className={`wb-card paper-dark${textures.tornDark ? "" : " fallback"}`}
              style={textures.tornDark ? { backgroundImage: `url("${textures.tornDark}")` } : undefined}
            >
              <div className="nw-head">
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {activeFile?.path}
                </span>
                <span className="k-status-pill dark-ok">{dryRun ? "DRY RUN" : activeFile?.action}</span>
              </div>

              <pre className="json-pre" style={{ maxHeight: 240, marginBottom: 16 }}>
                {activeFile?.preview}
              </pre>

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                <span style={{ fontFamily: "var(--mono)", fontSize: 10.5, color: "var(--dm)" }}>
                  {c.previewTitle}
                </span>
                <button type="button" className="btn sm btn-seal" onClick={copyCli}>
                  {copied ? c.copied : c.copyCmds}
                </button>
              </div>
              <pre className="json-pre">{cliLines}</pre>
            </div>
          </div>

          {/* Interactive kakuin doctor Table */}
          <div
            className={`wb-card paper-washi${textures.tornLight ? "" : " fallback"}`}
            style={{
              marginTop: 28,
              ...(textures.tornLight ? { backgroundImage: `url("${textures.tornLight}")` } : {}),
            }}
            data-pxr=""
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, flexWrap: "wrap", gap: 8 }}>
              <h2 className="h3" style={{ fontSize: 21 }}>{c.doctorTitle}</h2>
              <span className={`k-status-pill ${doctorPassCount === c.doctorChecks.length ? "ok" : "warn"}`}>
                <span className="k-dot" style={{ backgroundColor: doctorPassCount === c.doctorChecks.length ? "#5a9f4a" : "#d99b00" }} />
                {doctorPassCount}/{c.doctorChecks.length} OK
              </span>
            </div>

            <div className="k-table-wrap">
              <table className="k-table">
                <thead>
                  <tr>
                    <th style={{ width: 92 }}>ID</th>
                    <th>Diagnostic Check</th>
                    <th style={{ width: 120 }} className="num">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {c.doctorChecks.map((dc) => {
                    const ok = Boolean(doctorOk[dc.id]);
                    return (
                      <tr key={dc.id}>
                        <td style={{ fontFamily: "var(--mono)", fontSize: 11.5, color: "var(--ink-mute)" }}>
                          {dc.id}
                        </td>
                        <td>
                          <div style={{ fontSize: 13.5, fontWeight: 500, color: "var(--ink-head)" }}>{dc.label}</div>
                          <div style={{ fontFamily: "var(--mono)", fontSize: 11, color: "var(--ink-mute)" }}>{dc.hint}</div>
                        </td>
                        <td className="num">
                          <KakuinSwitch
                            size="sm"
                            tone="green"
                            checked={ok}
                            label={ok ? "OK" : "OFF"}
                            onChange={(next) => setDoctorOk((p) => ({ ...p, [dc.id]: next }))}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      <SubpageFooter />
    </main>
  );
}
