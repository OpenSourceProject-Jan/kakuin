"use client";

import { useEffect, useRef, useState } from "react";
import type { ChapterContent, SiteContent } from "@/lib/content/landing";
import { drawChapterPainting } from "@/lib/pixelArt";

interface FieldGuideSectionProps {
  t: SiteContent;
  ensoUri: string;
  tornDarkUri: string;
  onOpenInstall: () => void;
}

function ChapterCard({
  chapter,
  index,
  onOpen,
}: {
  chapter: ChapterContent;
  index: 0 | 1 | 2 | 3;
  onOpen: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (canvasRef.current) drawChapterPainting(canvasRef.current, index);
  }, [index]);

  return (
    <button type="button" className="book-slot" onClick={onOpen}>
      <div className="book-cover">
        <canvas ref={canvasRef} />
        <div className="book-spine" aria-hidden="true" />
        <div className="book-title-overlay">
          <div className="book-roman">Chapter {chapter.roman}</div>
          <div className="book-name">{chapter.title}</div>
        </div>
      </div>
      <div className="book-pocket">
        <span className="book-pocket-sub">{chapter.subtitle}</span>
        <span className="book-pocket-read">{chapter.readLabel} →</span>
      </div>
    </button>
  );
}

export default function FieldGuideSection({
  t,
  ensoUri,
  tornDarkUri,
  onOpenInstall,
}: FieldGuideSectionProps) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (activeIdx === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setActiveIdx(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeIdx]);

  const chapter = activeIdx !== null ? t.guide.chapters[activeIdx] : null;

  const copySnippet = (text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <section id="guide" className="guide">
      <div className="wrap">
        <div className="guide-head" data-pxr="">
          {ensoUri && (
            <div
              className="guide-enso"
              style={{ backgroundImage: `url("${ensoUri}")` }}
              aria-hidden="true"
            />
          )}
          <div style={{ display: "inline-flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
            <span className="hanko" aria-hidden="true">{t.guide.kanji}</span>
            <span className="eyebrow">{t.guide.eyebrow}</span>
          </div>
          <h2 className="h2">
            {t.guide.h2.replace(t.guide.h2Brush, "")}
            <span className="brushed">{t.guide.h2Brush}</span>
          </h2>
          <p className="pillar-lead" style={{ maxWidth: 520, margin: "14px auto 22px" }}>
            {t.guide.sub}
          </p>
          <button type="button" className="btn btn-dark" onClick={onOpenInstall}>
            {t.guide.cta}
          </button>
        </div>
      </div>

      {/* 2x2 Hardcover Shelf over Seigaiha Wave Pattern */}
      <div className="shelf-bg">
        <div className="shelf-grid" data-pxr="">
          {t.guide.chapters.map((ch, idx) => (
            <ChapterCard
              key={ch.roman}
              chapter={ch}
              index={idx as 0 | 1 | 2 | 3}
              onOpen={() => {
                setCopied(false);
                setActiveIdx(idx);
              }}
            />
          ))}
        </div>

        <div className="shelf-cta-wrap">
          <button
            type="button"
            className="btn btn-dark"
            onClick={onOpenInstall}
          >
            {t.guide.shelfCta} ↓
          </button>
        </div>
      </div>

      {/* Chapter Reader Modal */}
      {chapter && (
        <div className="modal-backdrop" onClick={() => setActiveIdx(null)}>
          <div
            className={`modal-box paper-dark${tornDarkUri ? "" : " fallback"}`}
            style={tornDarkUri ? { backgroundImage: `url("${tornDarkUri}")` } : undefined}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div className="modal-head">
              <div>
                <div className="eyebrow" style={{ color: "var(--seal-soft)", marginBottom: 4 }}>
                  Chapter {chapter.roman} · {chapter.sourceRef}
                </div>
                <h3 className="modal-title">{chapter.title}</h3>
                <p className="modal-sub">{chapter.subtitle}</p>
              </div>
              <button type="button" className="btn sm btn-glass" onClick={() => setActiveIdx(null)}>
                {t.guide.close}
              </button>
            </div>

            <p style={{ color: "#d4dce7", lineHeight: 1.6, marginTop: 0 }}>{chapter.summary}</p>

            <ul style={{ paddingLeft: 18, color: "#b7c2d2", lineHeight: 1.6, fontSize: 13.5 }}>
              {chapter.rules.map((r) => (
                <li key={r} style={{ marginBottom: 6 }}>
                  {r}
                </li>
              ))}
            </ul>

            <div style={{ marginTop: 18 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                <span style={{ fontFamily: "var(--mono)", fontSize: 11, color: "var(--dm)" }}>
                  {chapter.snippetTitle}
                </span>
                <button
                  type="button"
                  className="btn sm btn-seal"
                  onClick={() => copySnippet(chapter.snippet)}
                >
                  {copied ? t.guide.copied : t.guide.copy}
                </button>
              </div>
              <pre
                style={{
                  margin: 0,
                  padding: 12,
                  background: "#0b0d10",
                  border: "1px solid var(--dl)",
                  fontFamily: "var(--mono)",
                  fontSize: 12,
                  color: "#9ec5ff",
                  overflowX: "auto",
                }}
              >
                {chapter.snippet}
              </pre>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
