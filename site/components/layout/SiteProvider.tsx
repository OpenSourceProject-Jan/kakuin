"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { CONTENT, type Locale, type SiteContent } from "@/lib/content/landing";
import {
  createGrassStripDataUri,
  createHeroDissolveDataUri,
  createNavDashRuleDataUri,
  createSeigaihaDataUri,
  createSumieOrnamentDataUri,
  createTornCardDataUri,
  createWashiDataUri,
} from "@/lib/pixelArt";
import Navbar from "./Navbar";
import QuickstartModal from "./QuickstartModal";

export interface SiteTextures {
  tornLight: string;
  tornDark: string;
  enso: string;
  bamboo: string;
  splatter: string;
  cloud: string;
}

interface SiteContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  t: SiteContent;
  textures: SiteTextures;
  openInstall: () => void;
}

const EMPTY_TEXTURES: SiteTextures = {
  tornLight: "",
  tornDark: "",
  enso: "",
  bamboo: "",
  splatter: "",
  cloud: "",
};

const SiteContext = createContext<SiteContextValue>({
  locale: "en",
  setLocale: () => {},
  t: CONTENT.en,
  textures: EMPTY_TEXTURES,
  openInstall: () => {},
});

export function useSite() {
  return useContext(SiteContext);
}

const STORAGE_KEY = "kakuin-site-locale";

export default function SiteProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [locale, setLocaleState] = useState<Locale>("en");
  const [installOpen, setInstallOpen] = useState(false);
  const [textures, setTextures] = useState<SiteTextures>(EMPTY_TEXTURES);

  // Hydrate persisted language preference safely on client
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === "vi" || saved === "en") setLocaleState(saved);
    } catch {
      // ignore storage errors
    }
  }, []);

  const setLocale = (next: Locale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    document.documentElement.dataset.lang = locale;
    document.documentElement.lang = locale;
  }, [locale]);

  // Generate procedural pixel-art textures once on mount
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--washi", `url("${createWashiDataUri()}")`);
    root.style.setProperty("--seigaiha", `url("${createSeigaihaDataUri()}")`);
    root.style.setProperty("--nav-dash", `url("${createNavDashRuleDataUri()}")`);
    root.style.setProperty("--grass", `url("${createGrassStripDataUri()}")`);
    root.style.setProperty("--hero-dissolve", `url("${createHeroDissolveDataUri()}")`);

    setTextures({
      tornLight: createTornCardDataUri(84, 48, "#fbfbf9", "#e4dfd2", 42),
      tornDark: createTornCardDataUri(76, 54, "#111317", "#23262e", 99),
      enso: createSumieOrnamentDataUri("enso"),
      bamboo: createSumieOrnamentDataUri("bamboo"),
      splatter: createSumieOrnamentDataUri("splatter"),
      cloud: createSumieOrnamentDataUri("cloud"),
    });
  }, []);

  // Re-run Bayer pixel dither scroll reveals on every route change (with safety fallback)
  useEffect(() => {
    const revealVisible = () => {
      const nodes = Array.from(document.querySelectorAll<HTMLElement>("[data-pxr]:not(.in)"));
      for (const el of nodes) {
        const rect = el.getBoundingClientRect();
        if (rect.top < window.innerHeight + 120 && rect.bottom > -80) {
          el.classList.add("in");
        }
      }
    };

    const nodes = Array.from(document.querySelectorAll<HTMLElement>("[data-pxr]"));
    if (nodes.length === 0) return;

    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (reduced || typeof IntersectionObserver === "undefined") {
      nodes.forEach((n) => n.classList.add("in"));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("in");
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.01, rootMargin: "120px 0px 120px 0px" },
    );

    for (const el of nodes) observer.observe(el);

    // Guarantee above-the-fold cards reveal immediately even after client route transitions
    const raf1 = requestAnimationFrame(revealVisible);
    const t1 = window.setTimeout(revealVisible, 180);
    const t2 = window.setTimeout(() => {
      // Never leave any card permanently invisible on sub-pages
      if (pathname !== "/") {
        document.querySelectorAll<HTMLElement>("[data-pxr]").forEach((n) => n.classList.add("in"));
      }
    }, 450);

    return () => {
      cancelAnimationFrame(raf1);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      observer.disconnect();
    };
  }, [pathname]);

  const t = CONTENT[locale];

  return (
    <SiteContext.Provider
      value={{
        locale,
        setLocale,
        t,
        textures,
        openInstall: () => setInstallOpen(true),
      }}
    >
      <Navbar
        t={t}
        locale={locale}
        onLocale={setLocale}
        onOpenInstall={() => setInstallOpen(true)}
      />
      {children}
      <QuickstartModal
        open={installOpen}
        t={t}
        tornDarkUri={textures.tornDark}
        onClose={() => setInstallOpen(false)}
      />
    </SiteContext.Provider>
  );
}
