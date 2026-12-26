"use client";

import { useEffect, useMemo, useState } from "react";
import type { SiteContent } from "@/lib/content/landing";

interface SolverSectionProps {
  t: SiteContent;
  tornLightUri: string;
  tornDarkUri: string;
}

// Valid completed 9x9 matrix (represents 9 stacks x 9 deterministic gates)
const SOLUTION: number[] = [
  5, 3, 4, 6, 7, 8, 9, 1, 2,
  6, 7, 2, 1, 9, 5, 3, 4, 8,
  1, 9, 8, 3, 4, 2, 5, 6, 7,
  8, 5, 9, 7, 6, 1, 4, 2, 3,
  4, 2, 6, 8, 5, 3, 7, 9, 1,
  7, 1, 3, 9, 2, 4, 8, 5, 6,
  9, 6, 1, 5, 3, 7, 2, 8, 4,
  2, 8, 7, 4, 1, 9, 6, 3, 5,
  3, 4, 5, 2, 8, 6, 1, 7, 9,
];

// Preset "given" cells (0 = blank for solver agent to fill)
const GIVEN_INDICES = new Set([
  0, 1, 4, 9, 12, 13, 14, 19, 20, 25,
  27, 31, 35, 36, 39, 41, 44, 45, 49, 53,
  55, 60, 61, 66, 67, 68, 71, 76, 79, 80,
]);

export default function SolverSection({ t, tornLightUri, tornDarkUri }: SolverSectionProps) {
  const emptyOrder = useMemo(() => {
    const arr: number[] = [];
    for (let i = 0; i < 81; i++) {
      if (!GIVEN_INDICES.has(i)) arr.push(i);
    }
    return arr;
  }, []);

  const [step, setStep] = useState(14);
  const [running, setRunning] = useState(true);

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      setStep((cur) => (cur >= emptyOrder.length ? 0 : cur + 1));
    }, 340);
    return () => clearInterval(id);
  }, [running, emptyOrder.length]);

  const filledSet = useMemo(() => {
    const s = new Set<number>(GIVEN_INDICES);
    for (let i = 0; i < step; i++) s.add(emptyOrder[i]);
    return s;
  }, [step, emptyOrder]);

  const activeCell = step < emptyOrder.length ? emptyOrder[step] : -1;
  const activeBox =
    activeCell >= 0
      ? Math.floor(Math.floor(activeCell / 9) / 3) * 3 + Math.floor((activeCell % 9) / 3)
      : -1;

  const boxDone = useMemo(() => {
    const done: boolean[] = Array(9).fill(true);
    for (let i = 0; i < 81; i++) {
      if (!filledSet.has(i)) {
        const b = Math.floor(Math.floor(i / 9) / 3) * 3 + Math.floor((i % 9) / 3);
        done[b] = false;
      }
    }
    return done;
  }, [filledSet]);

  const sealedCount = filledSet.size;
  const pct = Math.round((sealedCount / 81) * 100);

  return (
    <section id="matrix" className="solver">
      <div className="wrap">
        <div className="section-head-center" data-pxr="">
          <div className="eyebrow">
            <span className="hanko sm" aria-hidden="true">{t.solver.kanji}</span>
            {t.solver.eyebrow}
          </div>
          <h2 className="h2">
            {t.solver.h2.replace(t.solver.h2Brush, "")}
            <span className="brushed">{t.solver.h2Brush}</span>
          </h2>
          <p className="pillar-lead" style={{ maxWidth: 580, margin: "14px auto 0" }}>
            {t.solver.sub}
          </p>
        </div>

        <div className="solver-grid" data-pxr="">
          {/* Left: 9x9 Torn-Washi Matrix */}
          <div
            className={`sudoku-wrap paper-washi${tornLightUri ? "" : " fallback"}`}
            style={tornLightUri ? { backgroundImage: `url("${tornLightUri}")` } : undefined}
          >
            <div className="sudoku-board" role="grid" aria-label="9x9 Gate Verification Matrix">
              {SOLUTION.map((val, idx) => {
                const row = Math.floor(idx / 9);
                const col = idx % 9;
                const box = Math.floor(row / 3) * 3 + Math.floor(col / 3);
                const isGiven = GIVEN_INDICES.has(idx);
                const isFilled = filledSet.has(idx);
                const isActive = idx === activeCell;
                const classes = [
                  "s-cell",
                  col === 2 || col === 5 ? "b-right" : "",
                  row === 2 || row === 5 ? "b-bottom" : "",
                  isFilled && !isGiven ? "solved" : "",
                  isActive ? "active" : "",
                  boxDone[box] ? "box-done" : "",
                ]
                  .filter(Boolean)
                  .join(" ");

                return (
                  <div key={idx} className={classes}>
                    {isFilled ? val : ""}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right: Dark Telemetry Panel + 3x3 Stack Legend (no clipped labels!) */}
          <div
            className={`solver-panel paper-dark${tornDarkUri ? "" : " fallback"}`}
            style={tornDarkUri ? { backgroundImage: `url("${tornDarkUri}")` } : undefined}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontFamily: "var(--mono)", fontSize: 12, color: "#fff" }}>
                {t.solver.agentTitle}
              </span>
              <span className={`badge-dark${sealedCount === 81 ? " ok" : ""}`}>
                {sealedCount === 81 ? "SEALED 角印" : "RUNNING"}
              </span>
            </div>

            <div className="solver-stat">
              <span className="solver-counter">{sealedCount}/81</span>
              <span style={{ fontFamily: "var(--mono)", fontSize: 11.5, color: "var(--dm)" }}>
                {activeBox >= 0
                  ? `${t.solver.workingPrefix} ${t.solver.stacks[activeBox]}`
                  : t.solver.completeLabel}
              </span>
            </div>

            <div className="solver-bar">
              <div className="solver-bar-fill" style={{ width: `${pct}%` }} />
            </div>

            <div className="eyebrow" style={{ color: "var(--dm)", marginBottom: 10 }}>
              {t.solver.legendTitle}
            </div>
            <div className="legend-grid">
              {t.solver.stacks.map((name, idx) => (
                <div
                  key={name}
                  className={`legend-item${boxDone[idx] ? " done" : activeBox === idx ? " active" : ""}`}
                >
                  {name}
                </div>
              ))}
            </div>

            <div className="solver-controls">
              <button type="button" className="btn sm btn-light" onClick={() => setRunning((r) => !r)}>
                {running ? t.solver.pause : t.solver.play}
              </button>
              <button type="button" className="btn sm btn-glass" onClick={() => setStep(0)}>
                {t.solver.reset}
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
