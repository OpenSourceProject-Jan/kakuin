"use client";

import Link from "next/link";
import { useSite } from "./SiteProvider";
import { SUBPAGE_NAV } from "@/lib/content/subpages";

export default function SubpageFooter() {
  const { locale, openInstall } = useSite();
  const items = SUBPAGE_NAV[locale];

  return (
    <footer className="subpage-footer">
      <div className="wrap subpage-footer-inner">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span className="hanko sm solid" aria-hidden="true">印</span>
          <span className="wordmark" style={{ fontSize: 22 }}>Kakuin</span>
          <span style={{ fontFamily: "var(--mono)", fontSize: 11, color: "var(--ink-mute)" }}>
            · 1.8 MB · MIT
          </span>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
          {items.map((item) => (
            <Link key={item.href} href={item.href} className="subfooter-link">
              {item.label}
            </Link>
          ))}
          <button type="button" className="btn sm btn-dark" onClick={openInstall}>
            {locale === "vi" ? "Cài Kakuin" : "Install"}
          </button>
        </div>
      </div>
      <div className="grass-bar">
        <span className="grass-note">
          {locale === "vi"
            ? "Đóng dấu bởi 角印 · Kakuin Engineering Kit"
            : "Sealed with 角印 · Kakuin Engineering Kit"}
        </span>
      </div>
    </footer>
  );
}
