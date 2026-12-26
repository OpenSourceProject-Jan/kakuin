import type { Metadata } from "next";
import SiteProvider from "@/components/layout/SiteProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "Kakuin (角印) — An AI engineering team that signs off only with evidence",
  description:
    "Role-based sub-agents, deterministic gates, and AC evidence tracing for Claude Code, Codex CLI, and Antigravity — packaged in a single 1.8 MB Rust binary.",
};

const GOOGLE_FONTS_URL =
  "https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600&family=DotGothic16&family=IBM+Plex+Mono:wght@400;500&family=Instrument+Serif:ital@0;1&family=Onest:wght@400;500;600&family=Silkscreen:wght@400;700&display=swap";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="stylesheet" href={GOOGLE_FONTS_URL} />
      </head>
      <body>
        <SiteProvider>{children}</SiteProvider>
      </body>
    </html>
  );
}
