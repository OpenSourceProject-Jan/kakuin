#!/usr/bin/env node
/**
 * Generate Kakuin (角印) studio-grade brand SVGs (zero dependencies).
 * Run: node scripts/make_assets.mjs
 */
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "assets");
const SITE_ICON = join(ROOT, "site", "app", "icon.svg");

// Brand color tokens
const C = {
  sealTop: "#F15A42",
  sealMid: "#D8412F",
  sealBot: "#A82417",
  paper: "#FBF7F2",
  ink: "#121B26",
  inkMuted: "#516072",
  darkBg: "#0D1117",
  darkCard: "#131822",
  darkInk: "#F4F0E7",
  darkMuted: "#8F9AAB",
  teal: "#0E9F8E",
  amber: "#F2B705",
  veto: "#D946EF",
  blue: "#3B82F6",
};

function wrapSvg(w, h, body, label = "Kakuin") {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${label}">\n${body}\n</svg>\n`;
}

function markDefs(prefix, dark = false) {
  const rimTop = dark ? "rgba(255,255,255,0.42)" : "rgba(255,255,255,0.32)";
  const rimBot = dark ? "rgba(0,0,0,0.28)" : "rgba(0,0,0,0.20)";
  return `<linearGradient id="${prefix}-seal" x1="12" y1="0" x2="52" y2="64" gradientUnits="userSpaceOnUse">
  <stop offset="0%" stop-color="${C.sealTop}"/>
  <stop offset="52%" stop-color="${C.sealMid}"/>
  <stop offset="100%" stop-color="${C.sealBot}"/>
</linearGradient>
<linearGradient id="${prefix}-rim" x1="32" y1="2" x2="32" y2="62" gradientUnits="userSpaceOnUse">
  <stop offset="0%" stop-color="${rimTop}"/>
  <stop offset="35%" stop-color="rgba(255,255,255,0)"/>
  <stop offset="100%" stop-color="${rimBot}"/>
</linearGradient>
<radialGradient id="${prefix}-glow" cx="50%" cy="18%" r="70%">
  <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.22"/>
  <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>
</radialGradient>
<linearGradient id="${prefix}-seal-dot" x1="0" y1="0" x2="1" y2="1">
  <stop offset="0%" stop-color="#FF684F"/>
  <stop offset="100%" stop-color="#D8412F"/>
</linearGradient>`;
}

/**
 * Dimensional squircle seal (角印) carved with an architectural room,
 * open swinging gate door with clean swing arc, and verification checkmark.
 */
function markBody(prefix, dark = false) {
  return `<rect x="2" y="2" width="60" height="60" rx="14" fill="url(#${prefix}-seal)"/>
<rect x="2" y="2" width="60" height="60" rx="14" fill="url(#${prefix}-glow)"/>
<rect x="2.75" y="2.75" width="58.5" height="58.5" rx="13.25" fill="none" stroke="url(#${prefix}-rim)" stroke-width="1.5"/>
<rect x="7" y="7" width="50" height="50" rx="9.5" fill="none" stroke="${C.paper}" stroke-opacity="${dark ? "0.26" : "0.22"}" stroke-width="1.25"/>
<g transform="translate(13.5,13.5) scale(0.578)" fill="none" stroke-linecap="round" stroke-linejoin="round">
  <!-- Subtle recessed carved shadow for crisp depth -->
  <path d="M22,56 H8 V8 H56 V56 H42" stroke="#7A180F" stroke-opacity="0.38" stroke-width="8.6" transform="translate(0,1.6)"/>
  <!-- Architectural room walls with open bottom gate threshold -->
  <path d="M22,56 H8 V8 H56 V56 H42" stroke="${C.paper}" stroke-width="8"/>
  <!-- Door swing wedge (clean solid translucent arc, sharp at 16px) -->
  <path d="M42,56 L42,36 A20,20 0 0 0 22,56 Z" fill="${C.paper}" fill-opacity="0.22" stroke="none"/>
  <path d="M22,56 A20,20 0 0 1 42,36" stroke="${C.paper}" stroke-opacity="0.62" stroke-width="3.2"/>
  <!-- Open hinged door leaf -->
  <path d="M42,56 V36" stroke="${C.paper}" stroke-width="5.2"/>
  <!-- Confident evidence checkmark carved inside room (clear gap above door arc) -->
  <path d="M20.5,25.5 L27.8,32.8 L43.2,17" stroke="#7A180F" stroke-opacity="0.4" stroke-width="7.6" transform="translate(0,1.6)"/>
  <path d="M20.5,25.5 L27.8,32.8 L43.2,17" stroke="#FFFFFF" stroke-width="7.0"/>
</g>`;
}

/**
 * True filled geometric grotesque vector wordmark "kakuin" (no stick strokes!).
 * Metrics: ascender y=0, x-height y=14, baseline y=46, stem weight ~7.6u.
 */
function wordmarkBody(ink, dotFillId) {
  // Hand-tuned geometric paths for tight optical kerning and sharp modern silhouettes
  return `<g fill="${ink}">
  <!-- k -->
  <path d="M0 0H7.8V26.2L19.4 14H28.8L16.3 26.8L29.6 46H20.3L10.8 31.8L7.8 34.9V46H0V0Z"/>
  <!-- a (geometric single-story bowl + stem, evenodd counter) -->
  <path fill-rule="evenodd" d="M62.8 14H55.2V17.4C52.9 14.9 49.4 13.3 45.2 13.3C36.6 13.3 30.2 20.1 30.2 30C30.2 39.9 36.6 46.7 45.2 46.7C49.5 46.7 53 45.1 55.2 42.6V46H62.8V14ZM46.6 20.2C51.8 20.2 55.4 24.1 55.4 30C55.4 35.9 51.8 39.8 46.6 39.8C41.4 39.8 38.0 35.9 38.0 30C38.0 24.1 41.4 20.2 46.6 20.2Z"/>
  <!-- k -->
  <path d="M70.6 0H78.4V26.2L90.0 14H99.4L86.9 26.8L100.2 46H90.9L81.4 31.8L78.4 34.9V46H70.6V0Z"/>
  <!-- u -->
  <path d="M103.6 14H111.4V31.6C111.4 36.8 114.2 39.8 119.0 39.8C123.7 39.8 126.9 36.5 126.9 31.2V14H134.7V46H127.1V41.9C124.8 45.0 121.3 46.7 116.7 46.7C108.9 46.7 103.6 41.5 103.6 32.8V14Z"/>
  <!-- i stem -->
  <rect x="142.8" y="14" width="7.8" height="32" rx="1"/>
  <!-- n -->
  <path d="M158.8 14H166.4V18.1C168.7 15.0 172.2 13.3 176.8 13.3C184.6 13.3 189.9 18.5 189.9 27.2V46H182.1V28.4C182.1 23.2 179.3 20.2 174.5 20.2C169.8 20.2 166.6 23.5 166.6 28.8V46H158.8V14Z"/>
</g>
<!-- Cinnabar chamfered square seal dot above i (crisp bright vermilion) -->
<rect x="142.3" y="0.6" width="8.8" height="8.8" rx="2.4" fill="url(#${dotFillId}-dot)"/>`;
}

function buildLogo(dark = false) {
  const prefix = dark ? "ld" : "ll";
  const ink = dark ? C.darkInk : C.ink;
  const defs = `<defs>\n${markDefs(prefix, dark)}\n</defs>`;
  const body = `${defs}
<g transform="translate(10,13) scale(1.22)">
  ${markBody(prefix, dark)}
</g>
<g transform="translate(106,21) scale(1.21)">
  ${wordmarkBody(ink, `${prefix}-seal`)}
</g>`;
  return wrapSvg(352, 104, body, "Kakuin");
}

function buildBanner(dark = false) {
  const prefix = dark ? "bd" : "bl";
  const bg = dark ? C.darkBg : "#F4F0E7";
  const gridCol = dark ? "rgba(255,255,255,0.045)" : "rgba(22,41,61,0.065)";
  const outerBorder = dark ? "rgba(255,255,255,0.10)" : "rgba(22,41,61,0.12)";
  const ink = dark ? C.darkInk : C.ink;
  const muted = dark ? C.darkMuted : C.inkMuted;
  const cardBg = dark ? "rgba(19,24,34,0.92)" : "rgba(255,255,255,0.92)";
  const cardBorder = dark ? "rgba(255,255,255,0.10)" : "rgba(22,41,61,0.12)";
  const pillBg = dark ? "rgba(255,255,255,0.06)" : "rgba(255,255,255,0.78)";
  const pillBorder = dark ? "rgba(255,255,255,0.12)" : "rgba(22,41,61,0.16)";
  const rowDiv = dark ? "rgba(255,255,255,0.07)" : "rgba(22,41,61,0.09)";

  const SANS =
    "Inter,'Segoe UI',system-ui,-apple-system,Helvetica,Arial,sans-serif";
  const MONO =
    "'IBM Plex Mono',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace";

  // 8 Orbiting role nodes inside the right Agentic OS showcase card (card origin 668, 76, size 538x488)
  // Hub center inside canvas = (269, 258)
  const hubX = 269;
  const hubY = 262;
  const nodes = [
    {
      id: "requirements",
      x: 102,
      y: 120,
      cx: 185,
      cy: 170,
      dot: "#0E9F8E",
      st: "DONE",
      veto: false,
    },
    {
      id: "architect",
      x: 269,
      y: 92,
      cx: 269,
      cy: 175,
      dot: "#0E9F8E",
      st: "DONE",
      veto: false,
    },
    {
      id: "test-engineer",
      x: 436,
      y: 120,
      cx: 353,
      cy: 170,
      dot: "#F2B705",
      st: "RUN",
      veto: false,
    },
    {
      id: "implementer",
      x: 446,
      y: 262,
      cx: 358,
      cy: 262,
      dot: "#F2B705",
      st: "RUN",
      veto: false,
    },
    {
      id: "sre-release",
      x: 436,
      y: 404,
      cx: 353,
      cy: 354,
      dot: "#5B6577",
      st: "QUEUE",
      veto: true,
    },
    {
      id: "verifier",
      x: 269,
      y: 430,
      cx: 269,
      cy: 345,
      dot: "#0E9F8E",
      st: "PASS",
      veto: false,
    },
    {
      id: "reviewer",
      x: 102,
      y: 404,
      cx: 185,
      cy: 354,
      dot: "#D946EF",
      st: "VETO",
      veto: true,
    },
    {
      id: "security",
      x: 92,
      y: 262,
      cx: 180,
      cy: 262,
      dot: "#0E9F8E",
      st: "PASS",
      veto: true,
    },
  ];

  const linksSvg = nodes
    .map((n) => {
      const col =
        n.st === "VETO"
          ? C.veto
          : n.st === "RUN"
            ? C.amber
            : n.st === "PASS" || n.st === "DONE"
              ? C.teal
              : "rgba(148,163,184,0.28)";
      const dash =
        n.st === "RUN"
          ? ' stroke-dasharray="6 5"'
          : n.st === "VETO"
            ? ' stroke-dasharray="4 4"'
            : "";
      const opacity = n.st === "QUEUE" ? "0.45" : "0.82";
      const pathD = `M ${hubX} ${hubY} Q ${n.cx} ${n.cy} ${n.x} ${n.y}`;
      const pulse =
        n.st === "RUN" || n.st === "VETO"
          ? `<circle r="3.4" fill="${col}"><animateMotion dur="${n.st === "VETO" ? "1.6s" : "2.1s"}" repeatCount="indefinite" path="${pathD}"/></circle>`
          : "";
      return `<path d="${pathD}" fill="none" stroke="${col}" stroke-opacity="${opacity}" stroke-width="${n.st === "RUN" || n.st === "VETO" ? 2.1 : 1.4}"${dash}/>${pulse}`;
    })
    .join("\n    ");

  const nodesSvg = nodes
    .map((n) => {
      const w = 132;
      const h = 44;
      const isVeto = n.st === "VETO";
      const isRun = n.st === "RUN";
      const stroke = isVeto
        ? C.veto
        : isRun
          ? C.amber
          : "rgba(255,255,255,0.12)";
      const badgeCol = isVeto
        ? "#F5B6FF"
        : isRun
          ? "#FCD34D"
          : n.st === "PASS" || n.st === "DONE"
            ? "#6EE7B7"
            : "#8F9AAB";
      const badgeBg = isVeto
        ? "rgba(217,70,239,0.22)"
        : isRun
          ? "rgba(242,183,5,0.16)"
          : n.st === "PASS" || n.st === "DONE"
            ? "rgba(14,159,142,0.18)"
            : "rgba(255,255,255,0.06)";
      const badgeText = isVeto
        ? "LOCK · EXIT 2"
        : n.veto
          ? `${n.st} · VETO`
          : n.st;
      const badgeW = isVeto ? 78 : n.veto ? 74 : 42;
      return `<g transform="translate(${n.x - w / 2}, ${n.y - h / 2})">
      <rect width="${w}" height="${h}" rx="10" fill="${isVeto ? "#201326" : "#0D121B"}" stroke="${stroke}" stroke-width="${isVeto || isRun ? 1.5 : 1}"/>
      <circle cx="15" cy="17" r="4" fill="${n.dot}"/>
      <text x="25" y="21" font-family="${MONO}" font-size="11" font-weight="600" fill="#F4F0E7">${n.id}</text>
      <rect x="25" y="27" width="${badgeW}" height="12" rx="4" fill="${badgeBg}"/>
      <text x="30" y="36" font-family="${MONO}" font-size="8.2" font-weight="600" fill="${badgeCol}">${badgeText}</text>
    </g>`;
    })
    .join("\n    ");

  const body = `<defs>
${markDefs(prefix, dark)}
<pattern id="${prefix}-grid" width="32" height="32" patternUnits="userSpaceOnUse">
  <path d="M32 0H0V32" fill="none" stroke="${gridCol}" stroke-width="1"/>
</pattern>
<radialGradient id="${prefix}-amb-red" cx="18%" cy="22%" r="48%">
  <stop offset="0%" stop-color="${C.sealMid}" stop-opacity="${dark ? "0.22" : "0.10"}"/>
  <stop offset="100%" stop-color="${C.sealMid}" stop-opacity="0"/>
</radialGradient>
<radialGradient id="${prefix}-amb-teal" cx="84%" cy="74%" r="46%">
  <stop offset="0%" stop-color="${C.teal}" stop-opacity="${dark ? "0.16" : "0.09"}"/>
  <stop offset="100%" stop-color="${C.teal}" stop-opacity="0"/>
</radialGradient>
<filter id="${prefix}-shadow" x="-10%" y="-10%" width="120%" height="130%">
  <feDropShadow dx="0" dy="18" stdDeviation="20" flood-color="${dark ? "#000000" : "#16293D"}" flood-opacity="${dark ? "0.5" : "0.14"}"/>
</filter>
</defs>

<!-- Background canvas -->
<rect width="1280" height="640" fill="${bg}"/>
<rect width="1280" height="640" fill="url(#${prefix}-grid)"/>
<rect width="1280" height="640" fill="url(#${prefix}-amb-red)"/>
<rect width="1280" height="640" fill="url(#${prefix}-amb-teal)"/>
<rect x="0.75" y="0.75" width="1278.5" height="638.5" fill="none" stroke="${outerBorder}" stroke-width="1.5"/>

<!-- Left Column: Brand Lockup + Tagline + Evidence Card + Pills -->
<g transform="translate(70,84)">
  <g transform="scale(1.22)">
    ${markBody(prefix, dark)}
  </g>
  <g transform="translate(96,10) scale(1.26)">
    ${wordmarkBody(ink, `${prefix}-seal`)}
  </g>
</g>

<text x="72" y="246" font-family="${SANS}" font-size="38" font-weight="700" letter-spacing="-0.8" fill="${ink}">An AI engineering team</text>
<text x="72" y="294" font-family="${SANS}" font-size="38" font-weight="700" letter-spacing="-0.8" fill="${ink}">that signs off only with</text>
<text x="72" y="342" font-family="${SANS}" font-size="38" font-weight="700" letter-spacing="-0.8" fill="${C.sealMid}">evidence.</text>

<!-- Evidence Gate Card -->
<g transform="translate(72,378)" filter="url(#${prefix}-shadow)">
  <rect width="536" height="162" rx="14" fill="${cardBg}" stroke="${cardBorder}" stroke-width="1.25"/>
  <path d="M14 0H522A14 14 0 0 1 536 14V34H0V14A14 14 0 0 1 14 0Z" fill="${dark ? "rgba(255,255,255,0.035)" : "rgba(22,41,61,0.04)"}"/>
  <line x1="0" y1="34" x2="536" y2="34" stroke="${rowDiv}" stroke-width="1"/>
  <text x="16" y="21" font-family="${MONO}" font-size="11" font-weight="600" fill="${muted}">$ kakuin trace --spec SPEC.md --verdicts v/</text>
  <rect x="466" y="9" width="56" height="17" rx="5" fill="rgba(217,70,239,0.18)"/>
  <text x="494" y="21" text-anchor="middle" font-family="${MONO}" font-size="9.5" font-weight="700" fill="${dark ? "#F5B6FF" : "#86198F"}">exit 2</text>

  <!-- Row 1 -->
  <rect x="16" y="48" width="22" height="22" rx="6" fill="url(#${prefix}-seal-dot)"/>
  <path d="M22,59 L25.5,62.5 L32,55" fill="none" stroke="#FFFFFF" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
  <text x="48" y="63" font-family="${MONO}" font-size="13" font-weight="700" fill="${ink}">AC-1</text>
  <text x="98" y="63" font-family="${MONO}" font-size="13" fill="${muted}">tests/auth_guard.rs · constant-time</text>
  <text x="520" y="63" text-anchor="end" font-family="${MONO}" font-size="11" font-weight="600" fill="${C.teal}">SEALED</text>

  <line x1="16" y1="80" x2="520" y2="80" stroke="${rowDiv}" stroke-width="1"/>
  <!-- Row 2 -->
  <rect x="16" y="90" width="22" height="22" rx="6" fill="url(#${prefix}-seal-dot)"/>
  <path d="M22,101 L25.5,104.5 L32,97" fill="none" stroke="#FFFFFF" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
  <text x="48" y="105" font-family="${MONO}" font-size="13" font-weight="700" fill="${ink}">AC-2</text>
  <text x="98" y="105" font-family="${MONO}" font-size="13" fill="${muted}">gate: build, lint, test, sast</text>
  <text x="520" y="105" text-anchor="end" font-family="${MONO}" font-size="11" font-weight="600" fill="${C.teal}">exit 0</text>

  <line x1="16" y1="122" x2="520" y2="122" stroke="${rowDiv}" stroke-width="1"/>
  <!-- Row 3 -->
  <rect x="16" y="131" width="22" height="20" rx="5" fill="rgba(217,70,239,0.14)" stroke="${C.veto}" stroke-width="1.6" stroke-dasharray="3 2.5"/>
  <text x="48" y="145" font-family="${MONO}" font-size="13" font-weight="700" fill="${ink}">AC-3</text>
  <text x="98" y="145" font-family="${MONO}" font-size="13" fill="${dark ? "#F5B6FF" : "#86198F"}">reviewer: VETO → rework 1/2</text>
  <text x="520" y="145" text-anchor="end" font-family="${MONO}" font-size="11" font-weight="700" fill="${C.veto}">LOCKED</text>
</g>

<!-- Integration Pills -->
<g transform="translate(72,562)">
  ${[
    ["Claude Code", 118, 0],
    ["Codex CLI", 104, 128],
    ["Antigravity", 114, 242],
    ["Rust · 1.8 MB", 132, 366],
  ]
    .map(
      ([lbl, w, x]) =>
        `<rect x="${x}" y="0" width="${w}" height="32" rx="16" fill="${pillBg}" stroke="${pillBorder}" stroke-width="1.15"/>
<text x="${x + w / 2}" y="20" text-anchor="middle" font-family="${MONO}" font-size="12" font-weight="500" fill="${ink}">${lbl}</text>`
    )
    .join("\n  ")}
</g>

<!-- Right Column: Dark Agentic OS Radial Organigram Card -->
<g transform="translate(668,72)" filter="url(#${prefix}-shadow)">
  <rect width="540" height="496" rx="18" fill="${C.darkCard}" stroke="rgba(255,255,255,0.11)" stroke-width="1.25"/>
  <!-- Window chrome -->
  <rect x="0" y="0" width="540" height="40" rx="18" fill="rgba(255,255,255,0.035)"/>
  <rect x="0" y="22" width="540" height="18" fill="rgba(255,255,255,0.035)"/>
  <line x1="0" y1="40" x2="540" y2="40" stroke="rgba(255,255,255,0.08)" stroke-width="1"/>
  <circle cx="20" cy="20" r="5" fill="#FF5F56" fill-opacity="0.85"/>
  <circle cx="36" cy="20" r="5" fill="#FFBD2E" fill-opacity="0.85"/>
  <circle cx="52" cy="20" r="5" fill="#27C93F" fill-opacity="0.85"/>
  <text x="270" y="24" text-anchor="middle" font-family="${MONO}" font-size="11.5" fill="#9BA6B7">kakuin://office · tier: high · maker ≠ checker</text>

  <!-- Subtle dot grid inside OS window -->
  <rect x="1" y="41" width="538" height="415" fill="none" stroke="none"/>

  <!-- Soft radial glow behind hub -->
  <circle cx="${hubX}" cy="${hubY}" r="96" fill="${C.sealMid}" fill-opacity="0.14"/>
  <!-- Enso brush orbit ring -->
  <circle cx="${hubX}" cy="${hubY}" r="74" fill="none" stroke="${C.paper}" stroke-opacity="0.16" stroke-width="2.2" stroke-dasharray="190 22 90 18"/>

  <!-- Bezier links + animated signal dots -->
  ${linksSvg}

  <!-- Central Main Agent Hub -->
  <g transform="translate(${hubX - 48}, ${hubY - 48})">
    <circle cx="48" cy="48" r="46" fill="#0B0F17" stroke="${C.sealMid}" stroke-width="2.2"/>
    <rect x="33" y="18" width="30" height="30" rx="7" fill="url(#${prefix}-seal-dot)"/>
    <text x="48" y="39" text-anchor="middle" font-family="sans-serif" font-size="17" font-weight="700" fill="#FFFFFF">印</text>
    <text x="48" y="64" text-anchor="middle" font-family="${MONO}" font-size="9.5" font-weight="700" fill="#F4F0E7">MAIN</text>
    <text x="48" y="77" text-anchor="middle" font-family="${MONO}" font-size="8" fill="#9BA6B7">wave 2 · 1/2</text>
  </g>

  <!-- 8 Orbiting Sub-Agent Nodes -->
  ${nodesSvg}

  <!-- OS Card Footer -->
  <line x1="0" y1="458" x2="540" y2="458" stroke="rgba(255,255,255,0.08)" stroke-width="1"/>
  <text x="20" y="481" font-family="${MONO}" font-size="10.5" fill="#8F9AAB">⌥ .team/runs/live · hooks ≈1.5 ms</text>
  <text x="520" y="481" text-anchor="end" font-family="${MONO}" font-size="10.5" fill="#6EE7B7">● evidence over claims</text>
</g>`;

  return wrapSvg(
    1280,
    640,
    body,
    "Kakuin — An AI engineering team that signs off only with evidence"
  );
}

mkdirSync(OUT, { recursive: true });
writeFileSync(
  join(OUT, "mark.svg"),
  wrapSvg(
    64,
    64,
    `<defs>\n${markDefs("mk", false)}\n</defs>\n${markBody("mk", false)}`
  ),
  "utf8"
);
writeFileSync(
  join(OUT, "mark-dark.svg"),
  wrapSvg(
    64,
    64,
    `<defs>\n${markDefs("mkd", true)}\n</defs>\n${markBody("mkd", true)}`
  ),
  "utf8"
);
writeFileSync(join(OUT, "logo.svg"), buildLogo(false), "utf8");
writeFileSync(join(OUT, "logo-dark.svg"), buildLogo(true), "utf8");
writeFileSync(join(OUT, "banner.svg"), buildBanner(false), "utf8");
writeFileSync(join(OUT, "banner-dark.svg"), buildBanner(true), "utf8");
copyFileSync(join(OUT, "mark.svg"), SITE_ICON);

console.log("Generated SVGs:", [
  "mark.svg",
  "mark-dark.svg",
  "logo.svg",
  "logo-dark.svg",
  "banner.svg",
  "banner-dark.svg",
  "site/app/icon.svg",
]);
