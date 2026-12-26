"use client";

import { useMemo, useState } from "react";
import { KakuinSelect, type SelectOption } from "@/components/ui/KakuinControls";
import { useSite } from "@/components/layout/SiteProvider";
import SubpageFooter from "@/components/layout/SubpageFooter";
import SubpageHeader from "@/components/layout/SubpageHeader";
import {
  ALL_ROLES,
  CORE_ROLES,
  MAX_REWORK,
  VETO_ROLES,
} from "@/lib/engine/kakuin";
import { ROLES_COPY } from "@/lib/content/subpages";

export default function RolesPage() {
  const { locale, textures } = useSite();
  const c = ROLES_COPY[locale];

  const [filter, setFilter] = useState("all");
  const [viewMode, setViewMode] = useState<"cards" | "table">("table");
  const [selectedId, setSelectedId] = useState("reviewer");
  const [maker, setMaker] = useState("implementer");
  const [checker, setChecker] = useState("reviewer");

  const filtered = useMemo(() => {
    return ALL_ROLES.filter((r) => {
      if (filter === "all") return true;
      if (filter === "core") return !r.experimental;
      if (filter === "experimental") return r.experimental;
      if (filter === "veto") return r.veto;
      if (filter === "low" || filter === "standard" || filter === "high") {
        return r.tiers.includes(filter);
      }
      return true;
    });
  }, [filter]);

  const role = ALL_ROLES.find((r) => r.id === selectedId) ?? ALL_ROLES[0];

  const roleOptions: SelectOption[] = useMemo(
    () =>
      CORE_ROLES.map((r) => ({
        value: r.id,
        label: r.id,
        hint: r.name[locale],
        dotColor: r.veto ? "#d8412f" : "#5a9f4a",
        badge: r.veto ? "VETO" : r.model,
        badgeTone: r.veto ? "veto" : "neutral",
      })),
    [locale],
  );

  const pairStatus = (() => {
    if (maker === checker) return { ok: false, tone: "veto", msg: c.selfBlock };
    if (VETO_ROLES.has(checker)) return { ok: true, tone: "ok", msg: c.vetoOk };
    return { ok: true, tone: "warn", msg: c.noVetoNote };
  })();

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
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 20 }}>
            <div className="preset-row" style={{ marginTop: 0 }}>
              {c.filters.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`preset-chip${filter === f.id ? " active" : ""}`}
                  onClick={() => setFilter(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="k-seg">
              <button
                type="button"
                className={`k-seg-btn${viewMode === "table" ? " active-fail" : ""}`}
                style={viewMode === "table" ? { background: "#181a1f" } : undefined}
                onClick={() => setViewMode("table")}
              >
                Table
              </button>
              <button
                type="button"
                className={`k-seg-btn${viewMode === "cards" ? " active-fail" : ""}`}
                style={viewMode === "cards" ? { background: "#181a1f" } : undefined}
                onClick={() => setViewMode("cards")}
              >
                Cards
              </button>
            </div>
          </div>

          <div className="workbench-grid" style={{ gridTemplateColumns: "minmax(0, 1.32fr) minmax(0, 0.88fr)" }} data-pxr="">
            {viewMode === "table" ? (
              <div className="k-table-wrap">
                <table className="k-table clickable">
                  <thead>
                    <tr>
                      <th>Role</th>
                      <th>Model</th>
                      <th>Tiers</th>
                      <th className="num">Authority</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((r) => (
                      <tr
                        key={r.id}
                        className={r.id === selectedId ? "selected" : undefined}
                        onClick={() => setSelectedId(r.id)}
                      >
                        <td>
                          <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                            <span className={`hanko sm${r.veto ? " solid" : ""}`}>{r.short[0]}</span>
                            <div>
                              <div style={{ fontWeight: 500, color: "var(--ink-head)" }}>{r.name[locale]}</div>
                              <div style={{ fontFamily: "var(--mono)", fontSize: 10.5, color: "var(--ink-mute)" }}>
                                @{r.id}{r.experimental ? " · exp" : ""}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className="k-status-pill info">{r.model}</span>
                        </td>
                        <td style={{ fontFamily: "var(--mono)", fontSize: 11, color: "var(--ink-soft)" }}>
                          {r.tiers.join(", ")}
                        </td>
                        <td className="num">
                          {r.veto ? (
                            <span className="k-status-pill veto">
                              <span className="k-dot" style={{ backgroundColor: "#c026d3" }} />
                              VETO
                            </span>
                          ) : (
                            <span className="k-status-pill">standard</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="role-grid">
                {filtered.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    className={`role-card${r.id === selectedId ? " active" : ""}${r.veto ? " veto" : ""}`}
                    onClick={() => setSelectedId(r.id)}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, marginBottom: 8 }}>
                      <span className={`hanko sm${r.veto ? " solid" : ""}`}>{r.short[0]}</span>
                      <div style={{ display: "flex", gap: 4 }}>
                        {r.veto && <span className="badge-dark veto">VETO</span>}
                        <span className="badge-dark">{r.model}</span>
                      </div>
                    </div>
                    <div style={{ fontFamily: "var(--mono)", fontSize: 12.5, fontWeight: 500 }}>
                      {r.name[locale]}
                    </div>
                    <div style={{ fontFamily: "var(--mono)", fontSize: 10.5, opacity: 0.65, marginTop: 2 }}>
                      @{r.id} {r.experimental ? "· exp" : ""}
                    </div>
                  </button>
                ))}
              </div>
            )}

            {/* Right: Sticky Dark OS Role Dossier */}
            <div
              className={`dossier-panel paper-dark${textures.tornDark ? "" : " fallback"}`}
              style={textures.tornDark ? { backgroundImage: `url("${textures.tornDark}")` } : undefined}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, marginBottom: 12 }}>
                <div>
                  <div className="eyebrow" style={{ color: "var(--dm)" }}>@{role.id}</div>
                  <h2 style={{ margin: "4px 0 0", fontFamily: "var(--sans)", fontSize: 22, fontWeight: 500, color: "#fff" }}>
                    {role.name[locale]}
                  </h2>
                </div>
                <span className={`k-status-pill ${role.veto ? "dark-veto" : "dark-ok"}`}>
                  {role.veto ? c.dossier.vetoYes : c.dossier.vetoNo}
                </span>
              </div>

              <div className="dossier-row">
                <div className="dossier-k">{c.dossier.mission}</div>
                <div className="dossier-v">{role.mission[locale]}</div>
              </div>
              <div className="dossier-row">
                <div className="dossier-k">{c.dossier.inputs}</div>
                <div className="dossier-v" style={{ fontFamily: "var(--mono)", fontSize: 12 }}>{role.inputs[locale]}</div>
              </div>
              <div className="dossier-row">
                <div className="dossier-k">{c.dossier.outputs}</div>
                <div className="dossier-v" style={{ fontFamily: "var(--mono)", fontSize: 12, color: "#82b8ff" }}>{role.outputs[locale]}</div>
              </div>
              <div className="dossier-row">
                <div className="dossier-k">{c.dossier.boundary}</div>
                <div className="dossier-v" style={{ color: "#ffb0a6" }}>{role.boundary[locale]}</div>
              </div>
              <div className="dossier-row" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
                <div>
                  <div className="dossier-k">{c.dossier.model}</div>
                  <div className="dossier-v" style={{ fontFamily: "var(--mono)", fontSize: 12 }}>{role.model}</div>
                </div>
                <div>
                  <div className="dossier-k">{c.dossier.rework}</div>
                  <div className="dossier-v" style={{ fontFamily: "var(--mono)", fontSize: 12 }}>{MAX_REWORK}</div>
                </div>
                <div>
                  <div className="dossier-k">Tiers</div>
                  <div className="dossier-v" style={{ fontFamily: "var(--mono)", fontSize: 11 }}>{role.tiers.join(", ")}</div>
                </div>
              </div>
              <div className="dossier-row">
                <div className="dossier-k">{c.dossier.prompt}</div>
                <code style={{ fontFamily: "var(--mono)", fontSize: 11.5, color: "#96e086" }}>
                  {role.promptPath}
                </code>
              </div>
            </div>
          </div>

          {/* Maker != Checker Conflict Simulator with custom frosted dropdowns */}
          <div
            className={`wb-card paper-washi${textures.tornLight ? "" : " fallback"}`}
            style={{
              marginTop: 32,
              ...(textures.tornLight ? { backgroundImage: `url("${textures.tornLight}")` } : {}),
            }}
            data-pxr=""
          >
            <h2 className="h3" style={{ fontSize: 22 }}>{c.simTitle}</h2>
            <p className="pillar-lead" style={{ marginTop: 6, marginBottom: 16 }}>{c.simSub}</p>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 14, alignItems: "end" }}>
              <div>
                <label htmlFor="maker-sel" className="wb-label">{c.makerLabel}</label>
                <KakuinSelect
                  id="maker-sel"
                  value={maker}
                  options={roleOptions}
                  fullWidth
                  onChange={setMaker}
                />
              </div>
              <div>
                <label htmlFor="checker-sel" className="wb-label">{c.checkerLabel}</label>
                <KakuinSelect
                  id="checker-sel"
                  value={checker}
                  options={roleOptions}
                  fullWidth
                  onChange={setChecker}
                />
              </div>
              <div
                style={{
                  padding: "10px 14px",
                  background: pairStatus.tone === "veto" ? "#fdf4ff" : pairStatus.tone === "ok" ? "#f0fbf9" : "#fffbeb",
                  border: `1.5px solid ${pairStatus.tone === "veto" ? "var(--veto)" : pairStatus.tone === "ok" ? "#0e9f8e" : "#d99b00"}`,
                  borderRadius: 9,
                  fontFamily: "var(--mono)",
                  fontSize: 12,
                }}
              >
                {pairStatus.msg}
              </div>
            </div>
          </div>
        </div>
      </section>

      <SubpageFooter />
    </main>
  );
}
