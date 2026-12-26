"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { AccordionItem, SiteContent } from "@/lib/content/landing";

interface PillarsSectionProps {
  t: SiteContent;
  tornLightUri: string;
  tornDarkUri: string;
  splatterUri: string;
  cloudUri: string;
}

function AccordionList({
  items,
  tornLightUri,
}: {
  items: AccordionItem[];
  tornLightUri: string;
}) {
  const [openIdx, setOpenIdx] = useState<number>(0);

  return (
    <div className="acc-list">
      {items.map((item, idx) => {
        const isOpen = openIdx === idx;
        return (
          <button
            key={item.num}
            type="button"
            className="acc-item"
            onClick={() => setOpenIdx(isOpen ? -1 : idx)}
            aria-expanded={isOpen}
          >
            <div
              className={`acc-inner paper-washi${tornLightUri ? "" : " fallback"}`}
              style={tornLightUri ? { backgroundImage: `url("${tornLightUri}")` } : undefined}
            >
              <div className="acc-head">
                <div className="acc-title-wrap">
                  <span className="acc-num">{item.num}</span>
                  <span className="acc-title">{item.title}</span>
                </div>
                <span className="acc-sign">{isOpen ? "−" : "+"}</span>
              </div>
              {isOpen && (
                <div className="acc-body">
                  <div>{item.body}</div>
                  {item.cmd && <code className="acc-cmd">{item.cmd}</code>}
                </div>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
}

function renderHeading(heading: string, accentWord: string) {
  const i = heading.toLowerCase().indexOf(accentWord.toLowerCase());
  if (i < 0) return heading;
  return (
    <>
      {heading.slice(0, i)}
      <span className="brushed">{heading.slice(i, i + accentWord.length)}</span>
      {heading.slice(i + accentWord.length)}
    </>
  );
}

export default function PillarsSection({
  t,
  tornLightUri,
  tornDarkUri,
  splatterUri,
  cloudUri,
}: PillarsSectionProps) {
  const [gateRunning, setGateRunning] = useState(false);
  const [gatePct, setGatePct] = useState(100);
  const [gateRuns, setGateRuns] = useState(1);

  const [feedCount, setFeedCount] = useState(214);
  const [feedOffset, setFeedOffset] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      setFeedOffset((n) => (n + 1) % t.pillars.trace.feedEvents.length);
      setFeedCount((c) => c + 1);
    }, 2800);
    return () => clearInterval(id);
  }, [t.pillars.trace.feedEvents.length]);

  const handleRerunGate = () => {
    if (gateRunning) return;
    setGateRunning(true);
    setGatePct(18);
    setTimeout(() => setGatePct(54), 320);
    setTimeout(() => setGatePct(88), 680);
    setTimeout(() => {
      setGatePct(100);
      setGateRunning(false);
      setGateRuns((n) => n + 1);
    }, 1050);
  };

  const visibleFeed = [0, 1, 2, 3].map((i) => {
    const idx = (feedOffset + i) % t.pillars.trace.feedEvents.length;
    return { ...t.pillars.trace.feedEvents[idx], key: `${idx}-${feedCount}` };
  });

  const projectJsonSample = `{
  "build": "cargo build --locked",
  "lint": "cargo clippy -- -D warnings",
  "test": "cargo test --all-targets",
  "fmt": "cargo fmt --check",
  "sast": "" // -> unverified
}`;

  return (
    <section className="pillars">
      <div className="wrap">
        <div className="section-head-center" data-pxr="">
          <div className="eyebrow">
            <span className="hanko sm" aria-hidden="true">{t.pillars.kanji}</span>
            {t.pillars.eyebrow}
          </div>
          <h2 className="h2">
            {t.pillars.h2Lead}
            <span className="muted">{t.pillars.h2Muted}</span>
          </h2>
        </div>

        {/* 1.0 — TRIAGE & SPEC */}
        <div id="triage" className="pillar-block" data-pxr="">
          <div className="pillar-copy">
            <div className="pillar-eyebrow">
              <span className="hanko" aria-hidden="true">{t.pillars.triage.kanji}</span>
              <span className="eyebrow">{t.pillars.triage.eyebrow}</span>
            </div>
            <h3 className="h3">
              {renderHeading(t.pillars.triage.heading, t.pillars.triage.accentWord)}
            </h3>
            <p className="pillar-lead">{t.pillars.triage.lead}</p>
            <AccordionList items={t.pillars.triage.items} tornLightUri={tornLightUri} />
            <div style={{ marginTop: 14 }}>
              <Link href="/triage" className="btn sm btn-dark">
                {t.pillars.triage.eyebrow.split("—")[1]?.trim() || "Triage"} →
              </Link>
            </div>
          </div>

          <div className="pillar-visual">
            {splatterUri && (
              <img src={splatterUri} alt="" className="ornament-splatter px-art" aria-hidden="true" />
            )}
            <div className="roadmap-board">
              {t.pillars.triage.columns.map((col) => (
                <div
                  key={col.title}
                  className={`rm-col paper-washi${tornLightUri ? "" : " fallback"}`}
                  style={tornLightUri ? { backgroundImage: `url("${tornLightUri}")` } : undefined}
                >
                  <div className="rm-head">
                    <span className="rm-title">{col.title}</span>
                    <span className="rm-count">
                      {col.count}/{col.total}
                    </span>
                  </div>
                  {col.items.map((item) => (
                    <div key={item.label} className={`rm-card${item.done ? " done" : ""}`}>
                      <span className="rm-icon">{item.icon}</span>
                      <span>{item.label}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* 2.0 — BUILD & GATE (Reversed Z-pattern) */}
        <div id="gate" className="pillar-block reverse" data-pxr="">
          <div className="pillar-copy">
            <div className="pillar-eyebrow">
              <span className="hanko" aria-hidden="true">{t.pillars.gate.kanji}</span>
              <span className="eyebrow">{t.pillars.gate.eyebrow}</span>
            </div>
            <h3 className="h3">
              {renderHeading(t.pillars.gate.heading, t.pillars.gate.accentWord)}
            </h3>
            <p className="pillar-lead">{t.pillars.gate.lead}</p>
            <AccordionList items={t.pillars.gate.items} tornLightUri={tornLightUri} />
            <div style={{ marginTop: 14 }}>
              <Link href="/gates" className="btn sm btn-dark">
                {t.pillars.gate.eyebrow.split("—")[1]?.trim() || "Gates"} →
              </Link>
            </div>
          </div>

          <div className="pillar-visual gate-stack">
            <div
              className={`draft-card paper-washi${tornLightUri ? "" : " fallback"}`}
              style={tornLightUri ? { backgroundImage: `url("${tornLightUri}")` } : undefined}
            >
              <div className="draft-title">{t.pillars.gate.draftTitle}</div>
              <pre className="draft-code">{projectJsonSample}</pre>
            </div>

            <div
              className={`report-overlay paper-dark${tornDarkUri ? "" : " fallback"}`}
              style={tornDarkUri ? { backgroundImage: `url("${tornDarkUri}")` } : undefined}
            >
              <div className="report-top">
                <div>
                  <div style={{ fontFamily: "var(--mono)", fontSize: 10.5, color: "var(--dm)" }}>
                    {t.pillars.gate.reportTitle} · #{gateRuns}
                  </div>
                  <div className="report-rate">{gatePct}%</div>
                </div>
                <button
                  type="button"
                  className="btn sm btn-light"
                  onClick={handleRerunGate}
                  disabled={gateRunning}
                >
                  {gateRunning ? t.pillars.gate.runningBtn : t.pillars.gate.rerunBtn}
                </button>
              </div>
              <div className="report-bar">
                <div className="report-bar-fill" style={{ width: `${gatePct}%` }} />
              </div>
              <div className="k-table-wrap dark" style={{ marginBottom: 4 }}>
                <table className="k-table dark compact">
                  <thead>
                    <tr>
                      <th>Check</th>
                      <th className="num">Time</th>
                      <th className="num">Exit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {t.pillars.gate.checks.map((c) => (
                      <tr key={c.key}>
                        <td style={{ fontFamily: "var(--mono)", color: "#fff" }}>{c.key}</td>
                        <td className="num" style={{ fontFamily: "var(--mono)", color: "#8f9aab" }}>{c.ms}</td>
                        <td className="num">
                          <span className={`k-status-pill ${gateRunning ? "dark-warn" : "dark-ok"}`}>
                            {gateRunning ? "running…" : c.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="report-metrics">
                {t.pillars.gate.metrics.map((m) => (
                  <div key={m.label}>
                    <div className="rm-val">{m.value}</div>
                    <div className="rm-lbl">{m.label}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* 3.0 — TRACE & SEAL */}
        <div id="trace" className="pillar-block" data-pxr="">
          <div className="pillar-copy">
            <div className="pillar-eyebrow">
              <span className="hanko" aria-hidden="true">{t.pillars.trace.kanji}</span>
              <span className="eyebrow">{t.pillars.trace.eyebrow}</span>
            </div>
            <h3 className="h3">
              {renderHeading(t.pillars.trace.heading, t.pillars.trace.accentWord)}
            </h3>
            <p className="pillar-lead">{t.pillars.trace.lead}</p>
            <AccordionList items={t.pillars.trace.items} tornLightUri={tornLightUri} />
            <div style={{ marginTop: 14 }}>
              <Link href="/office" className="btn sm btn-dark">
                {t.pillars.trace.eyebrow.split("—")[1]?.trim() || "Office"} →
              </Link>
            </div>
          </div>

          <div className="pillar-visual trace-stack">
            {cloudUri && (
              <img src={cloudUri} alt="" className="ornament-cloud px-art" aria-hidden="true" />
            )}
            <div
              className={`analytics-card paper-washi${tornLightUri ? "" : " fallback"}`}
              style={tornLightUri ? { backgroundImage: `url("${tornLightUri}")` } : undefined}
            >
              <div className="eyebrow">{t.pillars.trace.analyticsTitle}</div>
              <div className="kpi-row">
                {t.pillars.trace.kpis.map((k) => (
                  <div key={k.label}>
                    <div className="kpi-val">{k.value}</div>
                    <div className="kpi-lbl">{k.label}</div>
                  </div>
                ))}
              </div>

              <div className="latency-chart">
                <div style={{ fontFamily: "var(--mono)", fontSize: 10.5, color: "var(--ink-mute)", marginBottom: 8 }}>
                  {t.pillars.trace.chartLabel}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                  <span style={{ fontFamily: "var(--mono)", fontSize: 10.5, width: 88, color: "var(--seal)" }}>
                    {t.pillars.trace.rustLabel}
                  </span>
                  <div style={{ flex: 1, background: "rgba(38,35,35,0.08)", height: 10 }}>
                    <div style={{ width: "6.8%", background: "var(--seal)", height: "100%" }} />
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontFamily: "var(--mono)", fontSize: 10.5, width: 88, color: "var(--ink-mute)" }}>
                    {t.pillars.trace.pythonLabel}
                  </span>
                  <div style={{ flex: 1, background: "rgba(38,35,35,0.08)", height: 10 }}>
                    <div style={{ width: "100%", background: "rgba(38,35,35,0.34)", height: "100%" }} />
                  </div>
                </div>
              </div>
            </div>

            <div
              className={`feed-overlay paper-dark${tornDarkUri ? "" : " fallback"}`}
              style={tornDarkUri ? { backgroundImage: `url("${tornDarkUri}")` } : undefined}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontFamily: "var(--mono)", fontSize: 11, color: "#fff" }}>
                  {t.pillars.trace.feedTitle}
                </span>
                <span className="badge-dark ok">LIVE</span>
              </div>
              <div className="feed-count">
                {t.pillars.trace.feedCountPrefix}
                <strong className="pixel-num">{feedCount}</strong>
                {t.pillars.trace.feedCountSuffix}
              </div>
              {visibleFeed.map((ev) => (
                <div key={ev.key} className="feed-row">
                  <span className={`feed-role${ev.kind === "seal" ? " seal" : ""}`}>{ev.role}</span>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {ev.detail}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
