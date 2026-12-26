# Brand

**Name:** Kakuin (角印, pronounced ka-ku-in). A kakuin is the square company seal used to make business documents official. Here, a role's work is official only when it is sealed with evidence. PyPI distribution `kakuin-ai`, repo `kakuin`, CLI `kakuin` (alias `team-dev`).
**Tagline:** An AI engineering team that signs off only with evidence.

## Mark

A bespoke **32×32 neo-pixel beveled Japanese Torii × Hanko** emblem (`shape-rendering="crispEdges"`, pure vector SVG) housed inside a dark obsidian squircle (`rx="14"`) with specular rim lighting, a pixel-chamfered cinnabar seal frame, an upturned Washi ivory `kasagi` ridge, a gold-framed `gakuzuka` tablet, obsidian stone plinths, and a glowing emerald-teal/gold open gate portal. Paired with a filled geometric grotesque `kakuin` wordmark (`<path fill="...">`), a bright chamfered vermilion seal dot above `i`, and a compact `角印` chop badge. Sharp from `16×16` favicon to `512×512` avatar across light and dark GitHub themes.

| Token          | Hex       | Use                                                  |
| -------------- | --------- | ---------------------------------------------------- |
| Seal cinnabar  | `#D8412F` | the brand seal, sealed items                         |
| Plan ink       | `#16293D` | walls, text                                          |
| Cleared teal   | `#0E9F8E` | open door, pass                                      |
| Veto magenta   | `#D946EF` | veto, closed door (kept distinct from the brand red) |
| Marker yellow  | `#F2C230` | in progress                                          |
| Blueprint blue | `#2F5D8A` | annotations                                          |
| Vellum         | `#F3F6F8` | background with a 32px drafting grid                 |

## Usage

Clear space around the mark equals the width of the door gap; minimum 24px. Use `logo.svg` / `banner.svg` on light and `logo-dark.svg` / `banner-dark.svg` on dark backgrounds. Do not recolor, rotate or add effects. Do not decorate with pseudo-kanji or other imitation of Japanese script; the name is the only reference. Regenerate all SVGs (and sync `site/app/icon.svg`) with `node scripts/make_assets.mjs` (zero dependencies). Render `assets/mark-512.png` (512×512) and `assets/social-preview.png` (1280×640) via headless Chromium/Edge. GitHub social preview (1280x640): upload `assets/social-preview.png` under Settings > Social preview.

## Voice

Plain, specific, evidence-first. Say what was sealed and what is still open. No hype.

## Naming notes

Checked on the day of writing: `kakuin` and `kakuin-ai` were free on PyPI and npm and no AI project of that name was found on GitHub. A similarly named project `inkan` exists in the AI-agent space, which is why the more common word for "seal" was avoided. Availability was **not** re-verified for GitHub organizations or domains, and **no trademark search** has been done; do both before a public launch.
