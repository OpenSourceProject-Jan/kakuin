"use client";

import { useState } from "react";
import Link from "next/link";
import AgentSprite from "@/components/ui/AgentSprite";
import type { SiteContent } from "@/lib/content/landing";

interface PlatformSectionProps {
  t: SiteContent;
  tornLightUri: string;
  tornDarkUri: string;
  ensoUri: string;
  bambooUri: string;
  onOpenInstall: () => void;
}

export default function PlatformSection({
  t,
  tornLightUri,
  tornDarkUri,
  ensoUri,
  bambooUri,
  onOpenInstall,
}: PlatformSectionProps) {
  const [selectedId, setSelectedId] = useState<string>("implementer");
  const [activeLog, setActiveLog] = useState<{ cmd: string; output: string[] }>(
    t.platform.sampleChips[0]
  );

  const role =
    t.platform.roles.find((r) => r.id === selectedId) ?? t.platform.roles[0];

  const getPos = (angleDeg: number, radiusPct: number) => {
    const rad = (angleDeg * Math.PI) / 180;
    return {
      x: 50 + Math.cos(rad) * radiusPct,
      y: 50 + Math.sin(rad) * radiusPct,
    };
  };

  return (
    <section id="platform" className="platform">
      <div className="wrap">
        <div className="section-head-center" data-pxr="">
          <div className="eyebrow">
            <span className="hanko sm" aria-hidden="true">
              印
            </span>
            {t.platform.eyebrow}
          </div>
          <h2 className="h2">
            {t.platform.h2Lead}{" "}
            <span className="muted">
              {t.platform.h2Muted}
              <span className="brushed">{t.platform.h2Brush}</span>
            </span>
          </h2>
        </div>

        <div
          className="os-grid"
          data-pxr=""
          style={{ ["--pd" as string]: "60ms" }}
        >
          {/* Left: Interactive 8-Role Radial Organigram */}
          <div
            className={`org-window paper-washi${tornLightUri ? "" : " fallback"}`}
            style={
              tornLightUri
                ? { backgroundImage: `url("${tornLightUri}")` }
                : undefined
            }
          >
            <div className="org-chrome">
              <span className="org-chrome-left">
                <span className="hanko sm solid" aria-hidden="true">
                  印
                </span>
                {t.platform.workspace}
              </span>
              <span>⌕ 100%</span>
            </div>

            <div className="org-canvas">
              <svg
                className="org-links"
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
              >
                {t.platform.roles.map((r) => {
                  const p = getPos(r.angleDeg, r.radiusPct);
                  const isActive = r.id === selectedId;
                  return (
                    <line
                      key={r.id}
                      x1="50"
                      y1="50"
                      x2={p.x}
                      y2={p.y}
                      stroke={
                        isActive
                          ? r.veto
                            ? "#d8412f"
                            : "#181a1f"
                          : "rgba(38,35,35,0.2)"
                      }
                      strokeWidth={isActive ? "0.65" : "0.35"}
                      strokeDasharray={r.veto ? "1.6 1.2" : undefined}
                    />
                  );
                })}
              </svg>

              <div className="org-hub">
                {ensoUri && (
                  <div
                    className="org-hub-enso"
                    style={{ backgroundImage: `url("${ensoUri}")` }}
                    aria-hidden="true"
                  />
                )}
                <span className="hanko sm solid" aria-hidden="true">
                  印
                </span>
                <span className="org-hub-name">{t.platform.hubLabel}</span>
              </div>

              {t.platform.roles.map((r) => {
                const p = getPos(r.angleDeg, r.radiusPct);
                return (
                  <button
                    key={r.id}
                    type="button"
                    className={`org-node${r.id === selectedId ? " active" : ""}${r.veto ? " veto" : ""}`}
                    style={{ left: `${p.x}%`, top: `${p.y}%` }}
                    onClick={() => setSelectedId(r.id)}
                  >
                    <span>{r.label}</span>
                    {r.veto ? (
                      <span className="org-node-veto">
                        {t.platform.vetoBadge}
                      </span>
                    ) : (
                      <span className="org-node-count">{r.count}</span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="org-footer">
              <span>⌥ {t.platform.branch}</span>
              <span>tier: {role.tier}</span>
            </div>
          </div>

          {/* Right: Dark Torn-Washi Deterministic Inbox */}
          <div
            className={`chat-window paper-dark${tornDarkUri ? "" : " fallback"}`}
            style={
              tornDarkUri
                ? { backgroundImage: `url("${tornDarkUri}")` }
                : undefined
            }
          >
            <div className="chat-head">
              <div>
                <div className="chat-title">{t.platform.chatTitle}</div>
                <div className="chat-sub">{t.platform.chatSubtitle}</div>
              </div>
              <span className="badge-dark ok">exit 0</span>
            </div>

            <div className="chat-body">
              <div className="chat-role-card">
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <span
                    className={`agent-avatar-frame dark md${role.veto ? " veto" : ""}`}
                  >
                    <AgentSprite
                      roleId={role.id}
                      alt={role.label}
                      size="md"
                      speed="normal"
                    />
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="chat-role-head">
                      <span className="chat-role-name">@{role.id}</span>
                      <span
                        className={`badge-dark${role.veto ? " veto" : " ok"}`}
                      >
                        {role.status}
                      </span>
                    </div>
                    <p className="chat-role-desc" style={{ marginBottom: 4 }}>
                      {role.desc}
                    </p>
                    <div className="chat-role-out">→ {role.output}</div>
                  </div>
                </div>
              </div>

              <div className="chat-log">
                <div className="chat-log-cmd">$ {activeLog.cmd}</div>
                {activeLog.output.map((line, i) => (
                  <div key={i}>{line}</div>
                ))}
              </div>
            </div>

            <div className="chat-chips">
              {t.platform.sampleChips.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  className="chip-btn"
                  onClick={() =>
                    setActiveLog({ cmd: chip.cmd, output: chip.output })
                  }
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 3-Column Value Prop Row */}
        <div
          className="props-row"
          data-pxr=""
          style={{ ["--pd" as string]: "100ms" }}
        >
          {t.platform.props.map((prop) => (
            <div key={prop.title} className="prop-item">
              <strong>{prop.title}</strong> {prop.body}
            </div>
          ))}
        </div>

        {/* Bamboo Ornament + Offset CTA */}
        <div className="offset-cta" data-pxr="">
          <div className="offset-cta-left">
            <span style={{ color: "var(--ink-soft)" }}>
              {t.platform.offsetPrompt}
            </span>
            <Link href="/roles" className="btn btn-dark">
              {t.platform.offsetCta}
            </Link>
            <Link href="/triage" className="btn btn-light">
              JEV Triage →
            </Link>
          </div>
          {bambooUri && (
            <img
              src={bambooUri}
              alt=""
              className="ornament-bamboo px-art"
              aria-hidden="true"
            />
          )}
        </div>
      </div>
    </section>
  );
}
