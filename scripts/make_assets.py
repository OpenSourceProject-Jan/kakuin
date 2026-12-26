#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Sinh logo/banner của Kakuin (SVG thuần; wordmark vẽ bằng path nên không phụ thuộc font). Chạy: python scripts/make_assets.py"""
import pathlib
import xml.etree.ElementTree as ET

OUT = pathlib.Path(__file__).resolve().parent.parent / "assets"
SEAL, INK, TEAL, VETO, MARK, BLUE, VELLUM, HALL, PAPER = "#D8412F", "#16293D", "#0E9F8E", "#D946EF", "#F2C230", "#2F5D8A", "#F3F6F8", "#E4EDF4", "#FBF7F2"
MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace"
SANS = "Inter,'Segoe UI',system-ui,-apple-system,Helvetica,Arial,sans-serif"

# Chữ nét đơn kiểu bản vẽ kiến trúc. Đường cơ sở y=40, x-height y=14, cao nhất y=0. (path, độ rộng tiến)
LET = {
    "k": (["M0,0V40", "M21,14L1,29", "M7,24L22,40"], 22),
    "a": (["M26,27A13,13 0 1 0 0,27A13,13 0 1 0 26,27", "M26,14V40"], 26),
    "u": (["M0,14V28A11,12 0 0 0 22,28", "M22,14V40"], 22),
    "i": (["M0,14V40"], 0),
    "n": (["M0,14V40", "M0,28A11,14 0 0 1 22,28V40"], 22),
}


def wordmark(ink, dot, text="kakuin", sw=5):
    x, parts = 2, []
    for ch in text:
        paths, adv = LET[ch]
        d = "".join('<path d="%s"/>' % p for p in paths)
        if ch == "i":  # chấm của chữ i là một con dấu vuông nhỏ
            d += '<rect x="-3.6" y="-0.6" width="7.2" height="7.2" rx="1.3" fill="%s" stroke="none"/>' % dot
        parts.append('<g transform="translate(%g,0)">%s</g>' % (x, d))
        x += adv + 12
    return '<g fill="none" stroke="%s" stroke-width="%s" stroke-linecap="round" stroke-linejoin="round">%s</g>' % (ink, sw, "".join(parts)), x


def mark():
    """Con dấu vuông (角印) khắc ký hiệu mặt bằng: phòng = role, cửa = cổng, dấu tích = bằng chứng."""
    glyph = ('<g transform="translate(13.5,12.5) scale(.62)" fill="none" stroke-linecap="round" stroke-linejoin="round">'
             '<path d="M24,56H8V8H56V56H40" stroke="%s" stroke-width="7"/><path d="M40,56V40" stroke="%s" stroke-width="4"/>'
             '<path d="M24,56A16,16 0 0 1 40,40" stroke="%s" stroke-width="3.2" stroke-dasharray="1 5"/>'
             '<circle cx="27" cy="26" r="9.5" fill="%s" stroke="none"/><path d="M22.4,26.2L25.8,29.6L31.8,22.6" stroke="%s" stroke-width="3.2"/></g>'
             % (PAPER, PAPER, PAPER, PAPER, SEAL))
    return ('<rect x="2" y="2" width="60" height="60" rx="7" fill="%s"/>'
            '<rect x="6.5" y="6.5" width="51" height="51" rx="4" fill="none" stroke="%s" stroke-width="1.4" opacity=".55"/>%s') % (SEAL, PAPER, glyph)


def svg(w, h, body):
    return '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %d %d" width="%d" height="%d" role="img" aria-label="Kakuin">%s</svg>\n' % (w, h, w, h, body)


def write(name, s):
    ET.fromstring(s.encode("utf-8"))  # kiểm tra XML hợp lệ
    (OUT / name).write_text(s, encoding="utf-8")


def lockup(ink):
    wm, _ = wordmark(ink, SEAL)
    return '<g transform="translate(10,13) scale(1.15)">%s</g><g transform="translate(108,21) scale(1.45)">%s</g>' % (mark(), wm)


def seal_sq(x, y, sealed):
    if sealed:
        return ('<rect x="%d" y="%d" width="26" height="26" rx="4" fill="%s"/><path d="M%d,%dL%d,%dL%d,%d" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'
                % (x, y, SEAL, x + 7, y + 13, x + 11.5, y + 18, x + 19.5, y + 8))
    return ('<rect x="%d" y="%d" width="26" height="26" rx="4" fill="none" stroke="%s" stroke-width="2.5" stroke-dasharray="4 3"><animate attributeName="opacity" values="1;.25;1" dur="1.3s" repeatCount="indefinite"/></rect>'
            % (x, y, VETO))


def banner():
    wm, _ = wordmark(INK, SEAL, sw=4.6)
    g = ['<defs><pattern id="g" width="32" height="32" patternUnits="userSpaceOnUse"><path d="M32,0H0V32" fill="none" stroke="#D8E4ED" stroke-width="1"/></pattern></defs>',
         '<rect width="1280" height="640" fill="%s"/><rect width="1280" height="640" fill="url(#g)"/>' % VELLUM,
         '<g transform="translate(80,92) scale(1.5)">%s</g><g transform="translate(200,102) scale(1.9)">%s</g>' % (mark(), wm),
         '<text x="80" y="282" font-family="%s" font-size="35" font-weight="650" fill="%s">An AI engineering team that</text>' % (SANS, INK),
         '<text x="80" y="328" font-family="%s" font-size="35" font-weight="650" fill="%s">signs off only with evidence.</text>' % (SANS, INK),
         '<rect x="80" y="372" width="520" height="150" rx="6" fill="#FFFFFF" stroke="%s" stroke-width="3"/>' % INK]
    for i, (a, t, ok) in enumerate((("AC-1", "tests/test_login.py", True), ("AC-2", "gate: build, lint, test", True), ("AC-3", "reviewer: VETO → rework 1/2", False))):
        y = 424 + i * 44
        g.append(seal_sq(100, y - 20, ok) + '<text x="140" y="%d" font-family="%s" font-size="17" font-weight="700" fill="%s">%s</text><text x="206" y="%d" font-family="%s" font-size="17" fill="%s">%s</text>'
                 % (y, MONO, INK, a, y, MONO, INK, t))
    x = 80
    for label, w in (("Claude Code", 132), ("Codex", 84), ("Antigravity", 122)):
        g.append('<rect x="%d" y="556" width="%d" height="34" rx="17" fill="none" stroke="%s" stroke-width="2"/><text x="%d" y="578" text-anchor="middle" font-family="%s" font-size="15" fill="%s">%s</text>'
                 % (x, w, INK, x + w / 2, SANS, INK, label))
        x += w + 12
    g.append('<rect x="690" y="252" width="472" height="80" fill="%s"/>' % HALL)
    for row, names in ((0, ["requirements", "architect", "implementer", "test-engineer"]), (1, ["security", "verifier", "reviewer", "sre-release"])):
        ry = 122 if row == 0 else 332
        for i, n in enumerate(names):
            rx, veto = 690 + i * 120, n == "reviewer"
            wy, gx, gw, sg = (ry + 130 if row == 0 else ry), 690 + i * 120 + 40, 30, (-1 if row == 0 else 1)
            g.append('<rect x="%d" y="%d" width="112" height="130" fill="#FFFFFF" stroke="%s" stroke-width="5"/><line x1="%d" y1="%d" x2="%d" y2="%d" stroke="%s" stroke-width="9"/>' % (rx, ry, INK, gx, wy, gx + gw, wy, HALL))
            if veto:
                g.append('<line x1="%d" y1="%d" x2="%d" y2="%d" stroke="%s" stroke-width="5"/>' % (gx, wy, gx + gw, wy, VETO))
            else:
                g.append('<line x1="%d" y1="%d" x2="%d" y2="%d" stroke="%s" stroke-width="3.5"/><path d="M%d,%d A%d,%d 0 0 %d %d,%d" fill="none" stroke="%s" stroke-width="2.4" stroke-dasharray="1 5" stroke-linecap="round"/>'
                         % (gx + gw, wy, gx + gw, wy + sg * gw, INK, gx, wy, gw, gw, 1 if row == 0 else 0, gx + gw, wy + sg * gw, TEAL))
            lamp = VETO if veto else (MARK if n == "implementer" else SEAL)
            g.append('<circle cx="%d" cy="%d" r="9" fill="%s">%s</circle><text x="%d" y="%d" text-anchor="middle" font-family="%s" font-size="12.5" fill="%s">%s</text>'
                     % (rx + 56, ry + 62, lamp, '<animate attributeName="opacity" values="1;.3;1" dur="1.3s" repeatCount="indefinite"/>' if veto else "", rx + 56, ry + (30 if row == 0 else 106), MONO, INK, n))
    for k in range(3):
        g.append('<circle r="7" fill="%s" stroke="%s" stroke-width="2"><animateMotion dur="7s" begin="%ss" repeatCount="indefinite" path="M690,292 H1162"/></circle>' % (MARK, INK, k * 2.3))
    g.append('<text x="690" y="106" font-family="%s" font-size="14" fill="%s">floor plan: every door is a gate</text>' % (MONO, BLUE))
    return svg(1280, 640, "".join(g))


OUT.mkdir(exist_ok=True)
write("mark.svg", svg(64, 64, mark()))
write("mark-dark.svg", svg(64, 64, mark()))
write("logo.svg", svg(400, 100, lockup(INK)))
write("logo-dark.svg", svg(400, 100, lockup("#E8EEF3")))
write("banner.svg", banner())
print("assets:", sorted(p.name for p in OUT.iterdir() if p.suffix == ".svg"))
