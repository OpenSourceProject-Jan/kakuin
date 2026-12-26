"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Locale, SiteContent } from "@/lib/content/landing";

interface NavbarProps {
  t: SiteContent;
  locale: Locale;
  onLocale: (next: Locale) => void;
  onOpenInstall: () => void;
}

const WORKFLOW_ROUTES = [
  { href: "/", en: "Workflow", vi: "Quy trình" },
  { href: "/triage", en: "Triage", vi: "Phân loại" },
  { href: "/gates", en: "Gates", vi: "Cổng kiểm" },
  { href: "/roles", en: "Roles", vi: "Vai trò" },
] as const;

const SOLO_ROUTES = [
  { href: "/setup", en: "Setup", vi: "Cài đặt" },
  { href: "/office", en: "Office", vi: "Văn phòng" },
] as const;

const ALL_ROUTES = [...WORKFLOW_ROUTES, ...SOLO_ROUTES];

export default function Navbar({ t, locale, onLocale, onOpenInstall }: NavbarProps) {
  const pathname = usePathname() || "/";
  const isHome = pathname === "/" || pathname === "";
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    if (!isHome) {
      setScrolled(true);
      return;
    }
    const onScroll = () => {
      const threshold = Math.max(260, window.innerHeight * 0.72);
      setScrolled(window.scrollY > threshold);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [isHome]);

  const light = !isHome || scrolled;

  const isActive = (href: string) =>
    href === "/"
      ? pathname === "/"
      : pathname === href || pathname === `${href}/`;

  return (
    <header className={`nav${light ? " light" : ""}`}>
      <div className="nav-inner">
        <Link href="/" className="nav-brand">
          <span className="hanko sm solid" aria-hidden="true">印</span>
          <span className="wordmark">{t.meta.brand}</span>
        </Link>

        <div className="nav-right">
          <nav className="nav-capsules" aria-label="Primary">
            {/* Capsule 1: Grouped Workflow liquid-glass pill */}
            <div className="nav-pill">
              {WORKFLOW_ROUTES.map((r, idx) => (
                <span key={r.href} className="nav-item-wrap">
                  {idx > 0 && <span className="nav-pipe" aria-hidden="true" />}
                  <Link
                    href={r.href}
                    className={`nav-link${isActive(r.href) ? " active" : ""}`}
                  >
                    {locale === "vi" ? r.vi : r.en}
                  </Link>
                </span>
              ))}
            </div>

            {/* Capsules 2 & 3: Standalone liquid-glass pills */}
            {SOLO_ROUTES.map((r) => (
              <Link
                key={r.href}
                href={r.href}
                className={`nav-solo${isActive(r.href) ? " active" : ""}`}
              >
                {locale === "vi" ? r.vi : r.en}
              </Link>
            ))}
          </nav>

          {/* Capsule 4: Concentric rounded glass language switcher */}
          <div className="lang-toggle" role="group" aria-label="Language">
            <button
              type="button"
              className={`lang-btn${locale === "en" ? " active" : ""}`}
              onClick={() => onLocale("en")}
            >
              EN
            </button>
            <button
              type="button"
              className={`lang-btn${locale === "vi" ? " active" : ""}`}
              onClick={() => onLocale("vi")}
            >
              VI
            </button>
          </div>

          {/* Pixel-chamfered primary CTA (deliberate contrast with liquid glass) */}
          <button
            type="button"
            className={`btn nav-cta ${light ? "btn-dark" : "btn-light"}`}
            onClick={onOpenInstall}
          >
            {t.nav.cta}
          </button>
        </div>
      </div>

      {/* Smooth frosted-glass scrollable sub-nav for mobile viewports */}
      <nav className="mobile-subnav" aria-label="Subpages">
        {ALL_ROUTES.map((r) => (
          <Link
            key={r.href}
            href={r.href}
            className={`mobile-subnav-link${isActive(r.href) ? " active" : ""}`}
          >
            {locale === "vi" ? r.vi : r.en}
          </Link>
        ))}
      </nav>
    </header>
  );
}
