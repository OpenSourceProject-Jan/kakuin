"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { SiteContent, TimeOfDay } from "@/lib/content/landing";
import HeroScene from "./HeroScene";

interface HeroSectionProps {
  t: SiteContent;
  onOpenInstall: () => void;
}

const TIMES: TimeOfDay[] = ["morning", "day", "sunset", "night"];

function TimeIcon({ mode }: { mode: TimeOfDay }) {
  if (mode === "morning") {
    return (
      <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <path d="M2 11h12M4 11a4 4 0 0 1 8 0M8 3v2M3.8 6.2l1.4 1.4M12.2 6.2l-1.4 1.4" strokeLinecap="round" />
      </svg>
    );
  }
  if (mode === "day") {
    return (
      <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <circle cx="8" cy="8" r="3" />
        <path d="M8 1.8v2M8 12.2v2M1.8 8h2M12.2 8h2M3.6 3.6l1.4 1.4M11 11l1.4 1.4M12.4 3.6 11 5M5 11l-1.4 1.4" strokeLinecap="round" />
      </svg>
    );
  }
  if (mode === "sunset") {
    return (
      <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <path d="M2 10.5h12M4 10.5a4 4 0 0 1 8 0M5.5 13h5M8 4v2" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <path d="M12.5 10.2A5 5 0 0 1 5.8 3.5a5 5 0 1 0 6.7 6.7Z" strokeLinejoin="round" />
    </svg>
  );
}

export default function HeroSection({ t, onOpenInstall }: HeroSectionProps) {
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>("sunset");
  const [toastOffset, setToastOffset] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      setToastOffset((n) => (n + 1) % t.hero.toasts.length);
    }, 2900);
    return () => clearInterval(id);
  }, [t.hero.toasts.length]);

  const visibleToasts = [0, 1, 2].map((i) => {
    const idx = (toastOffset + i) % t.hero.toasts.length;
    return { ...t.hero.toasts[idx], key: `${idx}-${toastOffset}`, stagger: i };
  });

  const isBright = timeOfDay === "morning" || timeOfDay === "day";

  return (
    <section id="top" className="hero">
      <HeroScene timeOfDay={timeOfDay} />
      <div className={`hero-scrim${isBright ? " bright" : ""}`} />

      <div className="hero-body">
        <div className="wrap hero-grid">
          <div className="hero-copy">
            <h1 className="h1">{t.hero.h1}</h1>
            <p className="hero-sub">{t.hero.sub}</p>
            <div className="hero-actions">
              <button type="button" className="btn btn-light" onClick={onOpenInstall}>
                {t.hero.primaryCta}
              </button>
              <Link href="/office" className="btn btn-glass">
                {t.hero.secondaryCta}
              </Link>
            </div>
          </div>

          {/* Positioned directly above the open laptop screen matching ThreeUI composition */}
          <div className="hero-toasts" aria-live="off">
            {visibleToasts.map((item) => (
              <div
                key={item.key}
                className={`hero-toast stagger-${item.stagger}`}
              >
                <span className={`toast-dot${item.ok ? " ok" : ""}`} />
                <div className="toast-meta">
                  <div className="toast-role">{item.role}</div>
                  <div className="toast-task">{item.task}</div>
                </div>
                <span className={`toast-state${item.ok ? " ok" : ""}`}>{item.state}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="hero-bottom">
        <div className="wrap">
          <div className="tod-pill" role="radiogroup" aria-label="Time of day">
            {TIMES.map((key) => (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={timeOfDay === key}
                className={`tod-btn${timeOfDay === key ? " active" : ""}`}
                onClick={() => setTimeOfDay(key)}
              >
                <TimeIcon mode={key} />
                <span>{t.hero.timeLabels[key]}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="hero-dither-edge" aria-hidden="true" />
    </section>
  );
}
