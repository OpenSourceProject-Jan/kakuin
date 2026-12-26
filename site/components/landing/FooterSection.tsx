"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import type { SiteContent } from "@/lib/content/landing";
import { drawMejiroFooterPainting } from "@/lib/pixelArt";

interface FooterSectionProps {
  t: SiteContent;
  onOpenInstall: () => void;
}

export default function FooterSection({ t, onOpenInstall }: FooterSectionProps) {
  const birdRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (birdRef.current) drawMejiroFooterPainting(birdRef.current);
  }, []);

  return (
    <footer id="footer" className="footer">
      <div className="wrap footer-grid" data-pxr="">
        <div>
          <div style={{ marginBottom: 16 }}>
            <span className="hanko" aria-hidden="true">{t.footer.kanji}</span>
          </div>
          <h2 className="h2" style={{ maxWidth: 460 }}>
            {t.footer.h2.replace(t.footer.h2Brush, "")}
            <span className="brushed">{t.footer.h2Brush}</span>
          </h2>

          <div className="footer-flow">
            <Link href="/triage">{t.footer.colWorkflow[0]}</Link>
            <span>·</span>
            <Link href="/gates">{t.footer.colWorkflow[1]}</Link>
            <span>·</span>
            <Link href="/roles">Roles</Link>
            <span>·</span>
            <Link href="/setup">Setup</Link>
            <span>·</span>
            <Link href="/office">Office</Link>
          </div>

          <div className="footer-links">
            <div className="footer-col">
              {t.footer.colLinksA.map((l) => (
                <a key={l.label} href={l.href}>
                  {l.label}
                </a>
              ))}
            </div>
            <div className="footer-col">
              {t.footer.colLinksB.map((l) => (
                <a key={l.label} href={l.href}>
                  {l.label}
                </a>
              ))}
            </div>
          </div>

          <div style={{ display: "flex", gap: 8, marginBottom: 20 }}>
            <button type="button" className="btn sm btn-dark" onClick={onOpenInstall}>
              CLI
            </button>
            <a href="#guide" className="btn sm btn-light">
              DOCS
            </a>
          </div>

          <div className="footer-badge-line">
            <span>{t.footer.badgePrefix}</span>
            <span className="footer-seal-chip">
              <span aria-hidden="true">🔒</span> {t.footer.badgeLabel}
            </span>
            <span>{t.footer.badgeSuffix}</span>
          </div>
          <div style={{ fontSize: 12.5, color: "var(--ink-mute)" }}>{t.footer.copyright}</div>
        </div>

        <div>
          <div className="footer-art-card">
            <canvas ref={birdRef} />
            <div className="footer-art-overlay">
              <p>{t.footer.cardBody}</p>
              <button type="button" className="btn sm btn-light" onClick={onOpenInstall}>
                {t.footer.cardCta}
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="grass-bar">
        <span className="grass-note">{t.footer.grassNote}</span>
      </div>
    </footer>
  );
}
