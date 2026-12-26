"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { SiteContent } from "@/lib/content/landing";

interface NightBandSectionProps {
  t: SiteContent;
  tornDarkUri: string;
}

export default function NightBandSection({ t, tornDarkUri }: NightBandSectionProps) {
  const [activeTab, setActiveTab] = useState(0);
  const [paused, setPaused] = useState(false);
  const [decisions, setDecisions] = useState<Record<number, "approved" | "vetoed">>({});

  useEffect(() => {
    if (paused) return;
    const id = setInterval(() => {
      setActiveTab((cur) => (cur + 1) % 3);
    }, 5600);
    return () => clearInterval(id);
  }, [paused]);

  const marqueeItems = [...t.night.marquee, ...t.night.marquee];

  return (
    <section
      id="tools"
      className="night-band"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className="night-edge-top" aria-hidden="true" />
      <div className="night-stars" aria-hidden="true" />
      <div className="night-moon" aria-hidden="true" />

      <div className="wrap" style={{ position: "relative", zIndex: 2 }}>
        <div className="section-head-center" data-pxr="">
          <div className="eyebrow" style={{ color: "rgba(255,255,255,0.62)" }}>
            <span className="hanko sm solid" aria-hidden="true">{t.night.kanji}</span>
            {t.night.eyebrow}
          </div>
          <h2 className="h2" style={{ color: "#fff" }}>
            {t.night.h2}
          </h2>
        </div>

        <div className="night-grid" data-pxr="">
          {/* 3 Auto-Cycling Tabs */}
          <div className="night-tabs">
            {t.night.tabs.map((tab, idx) => (
              <button
                key={tab.title}
                type="button"
                className={`night-tab${activeTab === idx ? " active" : ""}`}
                onClick={() => {
                  setActiveTab(idx);
                  setPaused(true);
                }}
              >
                <span className="night-tab-bar" key={`${activeTab}-${idx}`} />
                <div className="night-tab-title">{tab.title}</div>
                <div className="night-tab-body">{tab.body}</div>
              </button>
            ))}
          </div>

          {/* Right Dynamic Dark OS Window */}
          <div
            className={`night-window paper-dark${tornDarkUri ? "" : " fallback"}`}
            style={tornDarkUri ? { backgroundImage: `url("${tornDarkUri}")` } : undefined}
          >
            <div className="nw-head">
              <span>{t.night.tabs[activeTab].windowTitle}</span>
              <span className="badge-dark ok">offline · 127.0.0.1</span>
            </div>

            {activeTab === 0 && (
              <div>
                {t.night.approvals.map((row, i) => {
                  const st = decisions[i];
                  return (
                    <div key={row.title} className="approval-row">
                      <div style={{ minWidth: 0 }}>
                        <div className="approval-title">{row.title}</div>
                        <div className="approval-meta">{row.meta}</div>
                      </div>
                      <div className="approval-actions">
                        {st === "approved" ? (
                          <span className="badge-dark ok">✓ {row.approved}</span>
                        ) : st === "vetoed" ? (
                          <span className="badge-dark veto">✕ {row.vetoed}</span>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="chip-btn"
                              onClick={() => setDecisions((d) => ({ ...d, [i]: "approved" }))}
                            >
                              {row.action}
                            </button>
                            <button
                              type="button"
                              className="chip-btn"
                              style={{ color: "#ff9c8f" }}
                              onClick={() => setDecisions((d) => ({ ...d, [i]: "vetoed" }))}
                            >
                              {row.veto}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {activeTab === 1 && (
              <div>
                {t.night.waveTasks.map((w) => (
                  <div key={w.role} className="wave-row">
                    <div className="wave-top">
                      <div>
                        <span className="feed-role" style={{ marginRight: 8 }}>{w.role}</span>
                        <span style={{ fontSize: 12.5, color: "#e9ecf1" }}>{w.task}</span>
                      </div>
                      <span className={`badge-dark${w.exit === "exit 0" ? " ok" : ""}`}>
                        {w.exit}
                      </span>
                    </div>
                    <div className="wave-bar">
                      <div className="wave-fill" style={{ width: `${w.pct}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {activeTab === 2 && (
              <div className="gen-graph">
                <div className="gen-top-row">
                  <div className="gen-box">
                    <div style={{ fontFamily: "var(--mono)", fontSize: 12, color: "#9ec5ff" }}>
                      {t.night.generatorNodes.trigger}
                    </div>
                    <div style={{ fontSize: 11.5, color: "var(--dm)" }}>
                      {t.night.generatorNodes.triggerSub}
                    </div>
                  </div>
                  <div style={{ fontFamily: "var(--mono)", color: "var(--dm)" }}>→</div>
                  <div className="gen-box" style={{ borderColor: "rgba(216,65,47,0.55)" }}>
                    <div style={{ fontFamily: "var(--mono)", fontSize: 12, color: "#fff" }}>
                      {t.night.generatorNodes.core}
                    </div>
                    <div style={{ fontSize: 11.5, color: "var(--dm)" }}>
                      {t.night.generatorNodes.coreSub}
                    </div>
                  </div>
                </div>

                <div className="gen-outputs">
                  {t.night.generatorNodes.outputs.map((out) => (
                    <div key={out.title} className="gen-box">
                      <div style={{ fontFamily: "var(--mono)", fontSize: 11, color: "#96e086", marginBottom: 4 }}>
                        {out.title}
                      </div>
                      <div style={{ fontSize: 11, color: "var(--dm)" }}>{out.note}</div>
                    </div>
                  ))}
                </div>

                <div className="gen-pills">
                  {t.night.generatorNodes.pills.map((p) => (
                    <span key={p} className="badge-dark">{p}</span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Infinite Horizontal Marquee */}
      <div className="marquee-wrap" aria-label="Supported tools and checks">
        <div className="marquee-track">
          {marqueeItems.map((item, i) => (
            <span key={`${item}-${i}`} className="marquee-pill">
              <span style={{ color: "var(--seal)" }}>▪</span>
              {item}
            </span>
          ))}
        </div>
      </div>

      <div style={{ position: "relative", zIndex: 2, textAlign: "center", marginTop: 28 }}>
        <Link href="/setup" className="btn btn-light">
          IDE Configurator &amp; Safe Generator →
        </Link>
      </div>

      <div className="night-edge-bot" aria-hidden="true" />
    </section>
  );
}
