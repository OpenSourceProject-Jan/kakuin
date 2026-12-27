"use client";

import { useCallback, useEffect, useState } from "react";
import BackendOfflineCard from "@/components/ui/BackendOfflineCard";
import { KakuinSwitch } from "@/components/ui/KakuinControls";
import { useSite } from "@/components/layout/SiteProvider";
import SubpageFooter from "@/components/layout/SubpageFooter";
import SubpageHeader from "@/components/layout/SubpageHeader";
import {
  kakuinApi,
  type DoctorReport,
  type DownloadArtifact,
  type IdeConnectorItem,
} from "@/lib/kakuinApi";
import { SETUP_COPY } from "@/lib/content/subpages";

const IDE_LIST = [
  { id: "claude", label: "Claude Code" },
  { id: "codex", label: "Codex CLI" },
  { id: "antigravity", label: "Antigravity" },
  { id: "generic", label: "Generic" },
];

export default function SetupPage() {
  const { locale, textures } = useSite();
  const c = SETUP_COPY[locale];
  const isVi = locale === "vi";

  const [online, setOnline] = useState<boolean | null>(null);
  const [offlineErr, setOfflineErr] = useState<string | null>(null);
  const [doctor, setDoctor] = useState<DoctorReport | null>(null);
  const [downloads, setDownloads] = useState<DownloadArtifact[]>([]);
  const [cloudUrl, setCloudUrl] = useState<string>(
    "https://kakuin.nguyentnhuy2k5.workers.dev"
  );
  const [connectors, setConnectors] = useState<IdeConnectorItem[]>([]);
  const [connectorMode, setConnectorMode] = useState<
    "local" | "desktop-required"
  >("desktop-required");
  const [connBusyId, setConnBusyId] = useState<string | null>(null);
  const [connMsg, setConnMsg] = useState<string | null>(null);

  const [targets, setTargets] = useState<string[]>(["claude", "antigravity"]);
  const [dryRun, setDryRun] = useState(true);
  const [force, setForce] = useState(false);
  const [shared, setShared] = useState(false);

  const [initItems, setInitItems] = useState<
    { path: string; action: string }[]
  >([]);
  const [initCounts, setInitCounts] = useState<Record<string, number>>({});
  const [hooksOut, setHooksOut] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadDoctor = useCallback(async () => {
    const [docRes, dlRes, connRes] = await Promise.all([
      kakuinApi.doctor(),
      kakuinApi.downloads(),
      kakuinApi.ideConnectors(),
    ]);
    if (dlRes.ok && dlRes.data) {
      setDownloads(dlRes.data.artifacts);
      if (dlRes.data.cloud_url) setCloudUrl(dlRes.data.cloud_url);
    }
    if (connRes.ok && connRes.data) {
      setConnectors(connRes.data.connectors);
      setConnectorMode(
        connRes.data.mode === "desktop-required" ? "desktop-required" : "local"
      );
    }
    if (!docRes.ok || !docRes.data) {
      setOnline(false);
      setOfflineErr(docRes.error ?? null);
      return;
    }
    setOnline(true);
    setOfflineErr(null);
    setDoctor(docRes.data);
  }, []);

  const handleToggleIde = async (item: IdeConnectorItem) => {
    setConnBusyId(item.id);
    setConnMsg(null);
    const res = await kakuinApi.connectIde({
      ide: item.id,
      disconnect: item.connected,
      dry_run: false,
      with_hooks: item.supports_hooks && !item.connected,
    });
    setConnBusyId(null);
    if (!res.ok || !res.data) {
      setConnMsg(res.error ?? "Connect failed");
      return;
    }
    setConnMsg(`${item.label}: ${res.data.action} → ${res.data.config_path}`);
    loadDoctor();
  };

  const copyCloudUrl = async () => {
    try {
      await navigator.clipboard.writeText(cloudUrl);
      setConnMsg(
        isVi
          ? `Đã copy Cloud Sync URL: ${cloudUrl}`
          : `Copied Cloud Sync URL: ${cloudUrl}`
      );
    } catch {
      setConnMsg(cloudUrl);
    }
  };

  useEffect(() => {
    loadDoctor();
  }, [loadDoctor]);

  const toggleTarget = (id: string) => {
    setTargets((prev) =>
      prev.includes(id)
        ? prev.length > 1
          ? prev.filter((x) => x !== id)
          : prev
        : [...prev, id]
    );
  };

  const handleRunInit = async (useDryRun: boolean) => {
    setBusy(true);
    setStatusMsg(null);
    const res = await kakuinApi.initProject({
      ai: targets.join(","),
      force,
      dry_run: useDryRun,
    });
    setBusy(false);
    if (!res.ok || !res.data) {
      setStatusMsg(res.error ?? "Init failed");
      return;
    }
    setInitItems(res.data.items);
    setInitCounts(res.data.counts);
    setStatusMsg(
      useDryRun
        ? isVi
          ? "Đã xem trước kế hoạch ghi file (dry-run)."
          : "Dry-run preview generated."
        : isVi
          ? "Đã cài đặt thật vào workspace."
          : "Applied files to workspace."
    );
    if (!useDryRun) loadDoctor();
  };

  const handleHooks = async (action: "status" | "install" | "uninstall") => {
    setBusy(true);
    setStatusMsg(null);
    const res = await kakuinApi.hooksAction({
      action,
      ai: "all",
      shared,
      dry_run: dryRun,
    });
    setBusy(false);
    if (!res.ok || !res.data) {
      setStatusMsg(res.error ?? "Hooks error");
      return;
    }
    setHooksOut(res.data.results);
    setStatusMsg(`hooks ${action}${dryRun ? " (dry-run)" : ""} OK`);
    if (!dryRun) loadDoctor();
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
          {/* Download Kakuin Desktop App + 1-Click IDE Connectors */}
          <div
            className={`wb-card paper-dark${textures.tornDark ? "" : " fallback"}`}
            style={{
              marginBottom: 24,
              ...(textures.tornDark
                ? { backgroundImage: `url("${textures.tornDark}")` }
                : {}),
            }}
          >
            <div className="nw-head" style={{ marginBottom: 14 }}>
              <span>
                {isVi
                  ? "Kakuin Desktop App & 1-Click IDE Connectors"
                  : "Kakuin Desktop App & 1-Click IDE Connectors"}
              </span>
              <span
                className={`badge-dark ${connectorMode === "local" ? "ok" : ""}`}
              >
                {connectorMode === "local"
                  ? isVi
                    ? "LOCAL BRIDGE ACTIVE"
                    : "LOCAL BRIDGE ACTIVE"
                  : isVi
                    ? "WEB PORTAL · DOWNLOAD APP"
                    : "WEB PORTAL · DOWNLOAD APP"}
              </span>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                gap: 10,
                marginBottom: 16,
              }}
            >
              {(downloads.length > 0
                ? downloads
                : [
                    {
                      id: "desktop-win-x64",
                      label: "Kakuin Desktop (Windows)",
                      format: ".exe portable",
                      url: "#win",
                      notes:
                        "Bundled Rust backend + IDE Connect Hub + Cloudflare D1 Sync",
                    },
                    {
                      id: "desktop-mac-arm64",
                      label: "Kakuin Desktop (macOS)",
                      format: ".dmg",
                      url: "#mac",
                      notes: "CI release-desktop workflow",
                    },
                    {
                      id: "desktop-linux-x64",
                      label: "Kakuin Desktop (Linux)",
                      format: ".AppImage",
                      url: "#linux",
                      notes: "CI release-desktop workflow",
                    },
                    {
                      id: "ext-vscode-vsix",
                      label: "Kakuin IDE Bridge",
                      format: ".vsix",
                      url: "#vsix",
                      notes: "VS Code, Cursor, Antigravity, Windsurf",
                    },
                  ]
              ).map((dl) => (
                <a
                  key={dl.id}
                  href={dl.url}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 4,
                    padding: "12px 14px",
                    borderRadius: 10,
                    background: "rgba(255,255,255,0.05)",
                    border: "1px solid var(--dl)",
                    textDecoration: "none",
                    color: "#fff",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <span style={{ fontWeight: 600, fontSize: 13 }}>
                      {dl.label}
                    </span>
                    <span className="k-status-pill dark-ok">{dl.format}</span>
                  </div>
                  <span style={{ fontSize: 11.5, color: "#b6c0cf" }}>
                    {dl.notes}
                  </span>
                </a>
              ))}
            </div>

            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: 10,
                alignItems: "center",
                justifyContent: "space-between",
                padding: "10px 12px",
                borderRadius: 8,
                background: "rgba(255,255,255,0.04)",
                border: "1px solid var(--dl)",
                marginBottom: 16,
              }}
            >
              <div style={{ fontSize: 12, color: "#d5dde8" }}>
                <strong style={{ color: "#fff" }}>Cloudflare Sync URL:</strong>{" "}
                <code style={{ fontFamily: "var(--mono)", fontSize: 11.5 }}>
                  {cloudUrl}
                </code>
              </div>
              <button type="button" className="chip-btn" onClick={copyCloudUrl}>
                {isVi ? "Copy URL" : "Copy URL"}
              </button>
            </div>

            <div className="dossier-k" style={{ marginBottom: 8 }}>
              {isVi
                ? "6 IDE hỗ trợ kết nối MCP 1-click"
                : "6 Supported 1-Click MCP IDE Connectors"}
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
                gap: 8,
              }}
            >
              {connectors.map((item) => (
                <div
                  key={item.id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                    padding: "9px 11px",
                    borderRadius: 8,
                    background: "rgba(255,255,255,0.04)",
                    border: "1px solid var(--dl)",
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{ fontSize: 12.5, fontWeight: 600, color: "#fff" }}
                    >
                      {item.label}{" "}
                      <span
                        style={{
                          fontSize: 10.5,
                          fontWeight: 400,
                          color: "#93a3b8",
                        }}
                      >
                        ({item.scope})
                      </span>
                    </div>
                    <div
                      style={{
                        fontFamily: "var(--mono)",
                        fontSize: 10.5,
                        color: "#b6c0cf",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.config_path}
                    </div>
                  </div>
                  {connectorMode === "local" ? (
                    <button
                      type="button"
                      className="chip-btn"
                      disabled={connBusyId === item.id}
                      onClick={() => handleToggleIde(item)}
                      style={{
                        background: item.connected
                          ? "rgba(14,159,142,0.22)"
                          : undefined,
                        borderColor: item.connected ? "#0e9f8e" : undefined,
                        color: item.connected ? "#5ef2de" : undefined,
                      }}
                    >
                      {connBusyId === item.id
                        ? "..."
                        : item.connected
                          ? isVi
                            ? "Ngắt"
                            : "Disconnect"
                          : isVi
                            ? "Kết nối"
                            : "Connect"}
                    </button>
                  ) : (
                    <span className="k-status-pill">{item.format}</span>
                  )}
                </div>
              ))}
            </div>

            {connMsg && (
              <div
                style={{
                  marginTop: 10,
                  fontFamily: "var(--mono)",
                  fontSize: 11.5,
                  color: "#5ef2de",
                }}
              >
                ✓ {connMsg}
              </div>
            )}
          </div>

          {online === false ? (
            <BackendOfflineCard
              locale={locale}
              error={offlineErr}
              onRetry={loadDoctor}
            />
          ) : (
            <div className="workbench-grid" data-pxr="">
              {/* Left: Real Init & Hooks Controls */}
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
                    {c.idesLabel}
                  </span>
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
                    POST /api/init · /api/hooks
                  </span>
                </div>

                <div
                  className="preset-row"
                  style={{ marginTop: 0, marginBottom: 16 }}
                >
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

                <div style={{ display: "grid", gap: 10, marginBottom: 16 }}>
                  <KakuinSwitch
                    size="sm"
                    checked={dryRun}
                    onChange={setDryRun}
                    label="--dry-run (safe preview)"
                  />
                  <KakuinSwitch
                    size="sm"
                    checked={force}
                    onChange={setForce}
                    label="--force (overwrite conflicts)"
                  />
                  <KakuinSwitch
                    size="sm"
                    checked={shared}
                    onChange={setShared}
                    label="--shared (Claude settings.json)"
                  />
                </div>

                <div
                  style={{
                    display: "flex",
                    gap: 8,
                    flexWrap: "wrap",
                    marginBottom: 16,
                  }}
                >
                  <button
                    type="button"
                    className="btn sm btn-dark"
                    disabled={busy}
                    onClick={() => handleRunInit(true)}
                  >
                    {isVi ? "Xem trước init" : "Preview init"}
                  </button>
                  <button
                    type="button"
                    className="btn sm btn-seal"
                    disabled={busy}
                    onClick={() => handleRunInit(dryRun)}
                  >
                    {dryRun
                      ? isVi
                        ? "Chạy dry-run"
                        : "Run dry-run"
                      : isVi
                        ? "Áp dụng init thật"
                        : "Apply init"}
                  </button>
                </div>

                <div
                  style={{
                    borderTop: "1px dashed var(--line)",
                    paddingTop: 14,
                  }}
                >
                  <div className="wb-label">
                    Hooks (Claude Code / Antigravity)
                  </div>
                  <div
                    style={{
                      display: "flex",
                      gap: 8,
                      flexWrap: "wrap",
                      marginBottom: 10,
                    }}
                  >
                    <button
                      type="button"
                      className="preset-chip"
                      disabled={busy}
                      onClick={() => handleHooks("status")}
                    >
                      status
                    </button>
                    <button
                      type="button"
                      className="preset-chip"
                      disabled={busy}
                      onClick={() => handleHooks("install")}
                    >
                      install
                    </button>
                    <button
                      type="button"
                      className="preset-chip"
                      disabled={busy}
                      onClick={() => handleHooks("uninstall")}
                    >
                      uninstall
                    </button>
                  </div>
                  {Object.keys(hooksOut).length > 0 && (
                    <pre className="json-pre" style={{ fontSize: 11 }}>
                      {JSON.stringify(hooksOut, null, 2)}
                    </pre>
                  )}
                </div>

                {statusMsg && (
                  <div
                    style={{
                      marginTop: 12,
                      fontFamily: "var(--mono)",
                      fontSize: 11.5,
                      color: "#09665b",
                    }}
                  >
                    ✓ {statusMsg}
                  </div>
                )}

                {initItems.length > 0 && (
                  <div style={{ marginTop: 16 }}>
                    <div className="wb-label">
                      Plan (
                      {Object.entries(initCounts)
                        .map(([k, v]) => `${k}=${v}`)
                        .join(", ")}
                      )
                    </div>
                    <div
                      style={{
                        maxHeight: 260,
                        overflowY: "auto",
                        border: "1px solid var(--line)",
                        borderRadius: 8,
                      }}
                    >
                      {initItems.map((it, idx) => (
                        <div key={`${it.path}-${idx}`} className="tree-item">
                          <span
                            style={{
                              fontFamily: "var(--mono)",
                              fontSize: 11.5,
                            }}
                          >
                            {it.path}
                          </span>
                          <span className={`act-badge act-${it.action}`}>
                            {it.action}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Right: Live Doctor Diagnostics from GET /api/doctor */}
              <div
                className={`wb-card paper-dark${textures.tornDark ? "" : " fallback"}`}
                style={
                  textures.tornDark
                    ? { backgroundImage: `url("${textures.tornDark}")` }
                    : undefined
                }
              >
                <div className="nw-head">
                  <span>kakuin doctor</span>
                  <div
                    style={{ display: "flex", gap: 6, alignItems: "center" }}
                  >
                    {doctor && (
                      <span
                        className={`badge-dark ${doctor.ok ? "ok" : "veto"}`}
                      >
                        {doctor.fails} FAIL · {doctor.warns} WARN
                      </span>
                    )}
                    <button
                      type="button"
                      className="chip-btn"
                      onClick={loadDoctor}
                    >
                      Refresh
                    </button>
                  </div>
                </div>

                <div style={{ display: "grid", gap: 8, marginBottom: 14 }}>
                  {(doctor?.checks ?? []).map((ck) => (
                    <div
                      key={ck.id}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                        padding: "9px 11px",
                        borderRadius: 8,
                        background: "rgba(255,255,255,0.04)",
                        border: "1px solid var(--dl)",
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            fontFamily: "var(--mono)",
                            fontSize: 11.5,
                            color: "#fff",
                          }}
                        >
                          {ck.label}
                        </div>
                        <div
                          style={{
                            fontSize: 11.5,
                            color: "#b6c0cf",
                            marginTop: 2,
                          }}
                        >
                          {ck.detail}
                        </div>
                      </div>
                      <span
                        className={`k-status-pill ${
                          ck.status === "OK"
                            ? "dark-ok"
                            : ck.status === "FAIL"
                              ? "dark-veto"
                              : ""
                        }`}
                      >
                        {ck.status}
                      </span>
                    </div>
                  ))}
                </div>

                {doctor?.hooks && (
                  <div>
                    <div className="dossier-k" style={{ marginBottom: 6 }}>
                      Installed Hooks
                    </div>
                    <pre className="json-pre" style={{ fontSize: 11 }}>
                      {JSON.stringify(doctor.hooks, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </section>

      <SubpageFooter />
    </main>
  );
}
