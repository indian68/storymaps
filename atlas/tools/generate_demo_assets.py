#!/usr/bin/env python3
"""Erzeugt das Demo-Bildmaterial für den Interaktiven Atlas (fiktive Region "Musterland").

Alle Karten und Illustrationen sind frei erfunden und dienen nur als Platzhalter.
Für ein echtes Projekt werden sie durch eigene Karten (PNG/JPG/SVG) und Fotos ersetzt.

Aufruf:  python3 atlas/tools/generate_demo_assets.py
Benötigt nur Python 3 und numpy.
"""
import base64
import math
import os
import struct
import zlib

import numpy as np

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
MAPS = os.path.join(ROOT, "assets", "maps")
IMGS = os.path.join(ROOT, "assets", "images")

W, H = 2000, 1400          # Pixelmaß der Musterland-Karten (muss zur Konfiguration passen)
FONT = "Segoe UI, Helvetica, Arial, sans-serif"


# --------------------------------------------------------------------------- Hilfsfunktionen
def png_bytes(rgb):
    """numpy uint8 (h, w, 3) -> PNG-Bytes, ohne externe Bibliotheken."""
    h, w, _ = rgb.shape
    raw = b"".join(b"\x00" + rgb[y].tobytes() for y in range(h))

    def chunk(tag, data):
        c = struct.pack(">I", len(data)) + tag + data
        return c + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def smooth_path(pts, closed=True):
    """Catmull-Rom -> kubische Bézier-Kurven als SVG-Pfad."""
    n = len(pts)
    if n < 3:
        return "M" + " L".join(f"{x:.1f},{y:.1f}" for x, y in pts)
    d = f"M{pts[0][0]:.1f},{pts[0][1]:.1f}"
    rng = range(n) if closed else range(n - 1)
    for i in rng:
        p0 = pts[(i - 1) % n] if closed or i > 0 else pts[0]
        p1 = pts[i]
        p2 = pts[(i + 1) % n]
        p3 = pts[(i + 2) % n] if closed or i + 2 < n else pts[-1]
        c1 = (p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6)
        c2 = (p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6)
        d += f" C{c1[0]:.1f},{c1[1]:.1f} {c2[0]:.1f},{c2[1]:.1f} {p2[0]:.1f},{p2[1]:.1f}"
    return d + (" Z" if closed else "")


def wiggle(a, b, seed, amp=22, steps=9):
    """Leicht gewellte Linie von a nach b (deterministisch)."""
    pts = []
    dx, dy = b[0] - a[0], b[1] - a[1]
    ln = math.hypot(dx, dy) or 1
    nx, ny = -dy / ln, dx / ln
    for i in range(steps + 1):
        t = i / steps
        off = amp * math.sin(t * math.pi) * (math.sin(seed * 3.1 + t * 7.3) * 0.7 + math.sin(seed + t * 13.1) * 0.3)
        pts.append((a[0] + dx * t + nx * off, a[1] + dy * t + ny * off))
    return pts


def border_points(n=96):
    pts = []
    for i in range(n):
        a = 2 * math.pi * i / n
        r = 1 + 0.07 * math.sin(3 * a + 0.4) + 0.05 * math.sin(5 * a + 1.3) + 0.03 * math.sin(11 * a + 2.0)
        pts.append((1000 + 900 * r * math.cos(a), 690 + 610 * r * math.sin(a)))
    return pts


BORDER = border_points()

TOWNS = [  # name, x, y, rang (3 = Landeshauptstadt, 2 = Bezirkshauptort, 1 = Ort)
    ("Lindenburg", 1050, 452, 3), ("Seebrück", 640, 905, 2), ("Mühlfeld", 1490, 330, 2),
    ("Talheim", 1460, 735, 2), ("Rabenstein", 1290, 1010, 2), ("Kaltenbach", 470, 520, 2),
    ("Westerau", 250, 760, 1), ("Birkenhof", 820, 250, 1), ("Steinach", 1720, 600, 1),
    ("Hochdorf", 1010, 1110, 1), ("Auwiesen", 1230, 560, 1), ("Fischerdorf", 760, 470, 1),
]
PEAKS = [("Hoher Kamm", 820, 1215, 2412), ("Steinwand", 1170, 1215, 2187),
         ("Rabenkogel", 1560, 1130, 1960), ("Waldhöhe", 1400, 185, 1032)]
RIVER_MAIN = [(70, 400), (300, 430), (520, 380), (760, 445), (1050, 470), (1300, 420),
              (1560, 470), (1780, 430), (1960, 470)]
RIVER_ACHE = [(600, 1140), (630, 1000), (700, 880), (760, 700), (870, 560), (930, 452)]
RIVER_ENZ = [(1520, 1210), (1480, 1000), (1440, 820), (1430, 640), (1380, 520), (1330, 432)]
LAKES = [("Spiegelsee", 600, 985, 70, 115, -20), ("Grünsee", 820, 1045, 55, 32, 10),
         ("Hochsee", 1290, 1165, 30, 20, 0)]
ROADS = [["Lindenburg", "Fischerdorf", "Kaltenbach", "Westerau"], ["Lindenburg", "Auwiesen", "Talheim", "Rabenstein", "Hochdorf"],
         ["Lindenburg", "Mühlfeld"], ["Fischerdorf", "Seebrück"], ["Talheim", "Steinach"], ["Lindenburg", "Birkenhof"]]
RAIL = ["Kaltenbach", "Lindenburg", "Auwiesen", "Talheim", "Steinach"]
TOWN = {t[0]: t for t in TOWNS}


def town_xy(name):
    return TOWN[name][1], TOWN[name][2]


def elevation(xs, ys):
    """Analytisches Geländemodell in Metern."""
    e = 260 + 60 * np.sin(xs / 97) * np.cos(ys / 83) + 40 * np.sin(xs / 41 + ys / 57)
    south = 1 / (1 + np.exp(-(ys - 950) / 85))
    e += 1500 * south * (0.75 + 0.25 * np.sin(xs / 160) * np.cos(ys / 70))
    for _, px, py, ph in PEAKS[:3]:
        e += (ph - 1500) * np.exp(-((xs - px) ** 2 + (ys - py) ** 2) / (2 * 90 ** 2))
    e += 620 * np.exp(-(((xs - 1400) / 330) ** 2 + ((ys - 190) / 170) ** 2))
    e += 260 * np.exp(-(((xs - 380) / 260) ** 2 + ((ys - 240) / 160) ** 2))
    valley = ys - (440 + 0.02 * (xs - 1000))
    e -= 120 * np.exp(-(valley / 90) ** 2)
    e += 70 * (np.sin(xs / 37 + np.sin(ys / 53) * 2) * np.cos(ys / 31 + np.sin(xs / 71) * 2)) * south
    return np.clip(e, 180, None)


HYPSO = [(150, (168, 206, 140)), (350, (196, 224, 156)), (550, (232, 232, 172)), (800, (238, 214, 150)),
         (1100, (222, 186, 128)), (1500, (196, 150, 110)), (1900, (176, 136, 112)), (2200, (214, 206, 200)),
         (2600, (250, 250, 250))]


def terrain_png(scale=2):
    w, h = W // scale, H // scale
    ys, xs = np.mgrid[0:h, 0:w].astype(float) * scale
    e = elevation(xs, ys)
    stops = np.array([s[0] for s in HYPSO], float)
    cols = np.array([s[1] for s in HYPSO], float)
    rgb = np.stack([np.interp(e, stops, cols[:, i]) for i in range(3)], -1)
    gy, gx = np.gradient(e, scale)
    slope = np.arctan(np.hypot(gx, gy) * 0.7)
    aspect = np.arctan2(-gy, gx)
    az, alt = math.radians(315), math.radians(45)
    shade = np.sin(alt) * np.cos(slope) + np.cos(alt) * np.sin(slope) * np.cos(az - aspect)
    shade = np.clip(shade, 0, 1)
    rgb = rgb * (0.72 + 0.4 * shade[..., None])
    return np.clip(rgb, 0, 255).astype(np.uint8)


def data_uri_png(arr):
    return "data:image/png;base64," + base64.b64encode(png_bytes(arr)).decode()


def lake_svg(fill="#7fb6e0", stroke="#3f7fb3"):
    out = []
    for name, x, y, rx, ry, rot in LAKES:
        out.append(f'<ellipse cx="{x}" cy="{y}" rx="{rx}" ry="{ry}" transform="rotate({rot} {x} {y})" '
                   f'fill="{fill}" stroke="{stroke}" stroke-width="2"/>')
    return "".join(out)


def rivers_svg(width=7, color="#3f7fb3"):
    return "".join(
        f'<path d="{smooth_path(r, False)}" fill="none" stroke="{color}" stroke-width="{w}" stroke-linecap="round"/>'
        for r, w in [(RIVER_MAIN, width), (RIVER_ACHE, width * 0.6), (RIVER_ENZ, width * 0.6)])


def label(x, y, text, size=24, weight=600, fill="#222", halo="#fff", anchor="middle", italic=False, spacing=0):
    style = ' font-style="italic"' if italic else ""
    ls = f' letter-spacing="{spacing}"' if spacing else ""
    return (f'<text x="{x}" y="{y}" font-family="{FONT}" font-size="{size}" font-weight="{weight}" '
            f'text-anchor="{anchor}"{style}{ls} fill="{fill}" stroke="{halo}" stroke-width="{size / 5:.1f}" '
            f'paint-order="stroke" stroke-linejoin="round">{text}</text>')


def towns_svg(political=False):
    out = []
    for name, x, y, rank in TOWNS:
        if rank == 3:
            out.append(f'<rect x="{x - 13}" y="{y - 13}" width="26" height="26" fill="#c0272d" stroke="#fff" stroke-width="4"/>'
                       f'<rect x="{x - 5}" y="{y - 5}" width="10" height="10" fill="#fff"/>')
            out.append(label(x, y - 24, name, 34, 800))
        elif rank == 2:
            out.append(f'<circle cx="{x}" cy="{y}" r="11" fill="#222" stroke="#fff" stroke-width="4"/>'
                       f'<circle cx="{x}" cy="{y}" r="4" fill="#fff"/>')
            out.append(label(x, y - 18, name, 26, 700 if political else 650))
        else:
            out.append(f'<circle cx="{x}" cy="{y}" r="7" fill="#222" stroke="#fff" stroke-width="3"/>')
            out.append(label(x, y - 14, name, 21, 500))
    return "".join(out)


def roads_svg():
    out = []
    for route in ROADS:
        pts = [town_xy(t) for t in route]
        d = smooth_path(pts, False)
        out.append(f'<path d="{d}" fill="none" stroke="#7a2e14" stroke-width="7" stroke-linecap="round"/>'
                   f'<path d="{d}" fill="none" stroke="#f2c14e" stroke-width="4" stroke-linecap="round"/>')
    pts = [(x + 6, y + 12) for x, y in (town_xy(t) for t in RAIL)]
    d = smooth_path(pts, False)
    out.append(f'<path d="{d}" fill="none" stroke="#222" stroke-width="6"/>'
               f'<path d="{d}" fill="none" stroke="#fff" stroke-width="3" stroke-dasharray="14 14"/>')
    return "".join(out)


def scalebar_svg(mpp=50):
    km10 = 10000 / mpp
    x0, y0 = 70, H - 60
    return (f'<g font-family="{FONT}" font-size="20" fill="#222">'
            f'<rect x="{x0 - 15}" y="{y0 - 45}" width="{2 * km10 + 90}" height="80" rx="8" fill="#fff" fill-opacity=".85"/>'
            f'<rect x="{x0}" y="{y0}" width="{km10}" height="10" fill="#222"/>'
            f'<rect x="{x0 + km10}" y="{y0}" width="{km10}" height="10" fill="#fff" stroke="#222" stroke-width="2"/>'
            f'<text x="{x0}" y="{y0 - 10}" text-anchor="middle">0</text>'
            f'<text x="{x0 + km10}" y="{y0 - 10}" text-anchor="middle">10</text>'
            f'<text x="{x0 + 2 * km10}" y="{y0 - 10}" text-anchor="middle">20 km</text></g>')


def north_svg():
    x, y = W - 90, H - 120
    return (f'<g><circle cx="{x}" cy="{y}" r="44" fill="#fff" fill-opacity=".85" stroke="#222" stroke-width="2"/>'
            f'<path d="M{x},{y - 34} L{x + 14},{y + 18} L{x},{y + 8} L{x - 14},{y + 18} Z" fill="#222"/>'
            f'<text x="{x}" y="{y - 52}" text-anchor="middle" font-family="{FONT}" font-size="24" font-weight="700">N</text></g>')


def svg_doc(w, h, body, defs=""):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}">'
            f'<defs>{defs}</defs>{body}</svg>')


# --------------------------------------------------------------------------- Karten
def physical_map():
    bpath = smooth_path(BORDER)
    defs = f'<clipPath id="land"><path d="{bpath}"/></clipPath>'
    body = [f'<rect width="{W}" height="{H}" fill="#e9e7df"/>',
            label(140, 90, "NACHBARLAND", 26, 600, "#9a978c", "#e9e7df", spacing=6),
            label(W - 230, H - 30, "NACHBARLAND", 26, 600, "#9a978c", "#e9e7df", spacing=6),
            f'<g clip-path="url(#land)"><image href="{data_uri_png(terrain_png())}" x="0" y="0" width="{W}" height="{H}" '
            f'preserveAspectRatio="none"/></g>',
            f'<path d="{bpath}" fill="none" stroke="#c0272d" stroke-width="10" stroke-opacity=".35"/>',
            f'<path d="{bpath}" fill="none" stroke="#7d1f24" stroke-width="3" stroke-dasharray="18 8 4 8"/>',
            rivers_svg(), lake_svg(), roads_svg()]
    for name, x, y, h in PEAKS:
        body.append(f'<path d="M{x},{y - 14} L{x + 12},{y + 8} L{x - 12},{y + 8} Z" fill="#5a3b22"/>')
        body.append(label(x, y + 34, f"{name}", 22, 700, "#3d2a18"))
        body.append(label(x, y + 58, f"{h} m", 19, 500, "#3d2a18"))
    body.append(towns_svg())
    body.append(label(1000, 690, "M U S T E R L A N D", 64, 800, "#7d1f24", "#fff", spacing=10).replace(
        "<text", '<text opacity=".55"'))
    for name, x, y, *_ in LAKES:
        body.append(label(x + (130 if name == "Spiegelsee" else 0), y + (0 if name == "Spiegelsee" else 60), name, 22, 600, "#1d5f99", italic=True))
    body.append(label(300, 405, "Silber", 30, 700, "#1d5f99", italic=True, spacing=3))
    body.append(label(1690, 420, "Silber", 30, 700, "#1d5f99", italic=True, spacing=3))
    body.append(label(780, 760, "Ache", 24, 600, "#1d5f99", italic=True))
    body.append(label(1475, 900, "Enz", 24, 600, "#1d5f99", italic=True))
    body.append(label(1400, 125, "Nordwald", 30, 700, "#2f5d24", italic=True, spacing=4))
    body.append(label(1000, 1300, "Kammgebirge", 34, 700, "#5a3b22", italic=True, spacing=6))
    body.append(scalebar_svg())
    body.append(north_svg())
    return svg_doc(W, H, "".join(body), defs)


DISTRICTS = [("Hügelland", "#f3e7a6"), ("Bergland", "#d8cdea"), ("Seenland", "#bfe0ea"),
             ("Westgau", "#f6d6a8"), ("Silbertal", "#f4c7c3"), ("Nordwald", "#cfe6b8")]


LABEL_DY = {"Silbertal": -150, "Nordwald": 40, "Bergland": -20, "Seenland": 60, "Westgau": 10, "Hügelland": 40}


def political_map():
    hub = (1010, 690)
    n = len(BORDER)
    anchors = [int(n * f) for f in (0.0, 0.17, 0.36, 0.55, 0.68, 0.84)]
    lines = [wiggle(BORDER[a], hub, seed=i + 1) for i, a in enumerate(anchors)]
    body = [f'<rect width="{W}" height="{H}" fill="#eef0f2"/>',
            label(140, 90, "NACHBARLAND", 26, 600, "#a7abb0", "#eef0f2", spacing=6),
            label(W - 230, H - 30, "NACHBARLAND", 26, 600, "#a7abb0", "#eef0f2", spacing=6)]
    centers = []
    for i, (name, col) in enumerate(DISTRICTS):
        a, b = anchors[i], anchors[(i + 1) % len(anchors)]
        seg = [BORDER[k % n] for k in range(a, b + (n if b <= a else 0) + 1)]
        poly = seg + lines[(i + 1) % len(lines)][1:] + list(reversed(lines[i]))[1:-1]
        pts = " ".join(f"{x:.1f},{y:.1f}" for x, y in poly)
        body.append(f'<polygon points="{pts}" fill="{col}" stroke="none"/>')
        mid = seg[len(seg) // 2]
        centers.append((name, hub[0] + (mid[0] - hub[0]) * 0.6, hub[1] + (mid[1] - hub[1]) * 0.6))
    for ln in lines:
        body.append(f'<path d="M' + " L".join(f"{x:.1f},{y:.1f}" for x, y in ln) +
                    '" fill="none" stroke="#6b6f76" stroke-width="3" stroke-dasharray="12 6"/>')
    body.append(rivers_svg(5, "#5b9bd1") + lake_svg("#a9d0ee", "#5b9bd1"))
    body.append(f'<path d="{smooth_path(BORDER)}" fill="none" stroke="#c0272d" stroke-width="8"/>')
    body.append(roads_svg())
    for name, x, y in centers:
        body.append(label(x, y + LABEL_DY.get(name, 0), name.upper(), 30, 800, "#4a4e55", "#ffffffcc", spacing=4))
    body.append(towns_svg(political=True))
    body.append(scalebar_svg())
    body.append(north_svg())
    return svg_doc(W, H, "".join(body))


def city_plan():
    cw, ch = 1600, 1100
    body = [f'<rect width="{cw}" height="{ch}" fill="#f4f1ea"/>']
    river = [(-20, 300), (300, 360), (600, 330), (900, 420), (1200, 400), (1620, 470)]
    body.append(f'<path d="{smooth_path(river, False)}" fill="none" stroke="#9cc9ea" stroke-width="90"/>')
    # Baublöcke
    import random
    rnd = random.Random(7)
    for gx in range(0, cw, 110):
        for gy in range(480, ch, 100):
            if 560 <= gx <= 780 and 560 <= gy <= 700:
                continue  # Hauptplatz
            if gx >= 1100 and gy >= 760:
                continue  # Park
            shade = rnd.choice(["#e2cdb5", "#dcc3a6", "#e6d5c0"])
            body.append(f'<rect x="{gx + 14}" y="{gy + 14}" width="82" height="72" rx="3" fill="{shade}" stroke="#b89c7e"/>')
        for gy in range(30, 230, 100):
            shade = rnd.choice(["#e2cdb5", "#dcc3a6", "#e6d5c0"])
            body.append(f'<rect x="{gx + 14}" y="{gy + 14}" width="82" height="72" rx="3" fill="{shade}" stroke="#b89c7e"/>')
    body.append('<rect x="1114" y="774" width="486" height="326" fill="#bfe0a8" stroke="#8fbf76"/>')
    for i in range(22):
        x, y = 1140 + rnd.random() * 430, 800 + rnd.random() * 280
        body.append(f'<circle cx="{x:.0f}" cy="{y:.0f}" r="{10 + rnd.random() * 8:.0f}" fill="#7fb069"/>')
    body.append('<rect x="574" y="574" width="196" height="122" fill="#efe6d2" stroke="#b89c7e"/>')
    body.append('<path d="M0,1040 L1600,1040" stroke="#c9bfae" stroke-width="10"/>'
                '<path d="M0,1040 L1600,1040" stroke="#fff" stroke-width="4" stroke-dasharray="20 20"/>')
    for x in (520, 840):
        body.append(f'<rect x="{x - 18}" y="250" width="36" height="200" fill="#d9d3c7" stroke="#8a8172" stroke-width="3"/>')
    streets = [(700, 760, "Hauptplatz"), (830, 465, "Uferstraße"), (330, 955, "Lindengasse"), (1350, 1000, "Stadtpark")]
    for x, y, t in streets:
        body.append(label(x, y, t, 22, 600, "#5b4a36"))
    body.append(label(1150, 395, "Silber", 30, 700, "#1d5f99", italic=True, spacing=3))
    sights = [(672, 635, "1"), (520, 345, "2"), (230, 150, "3"), (1350, 900, "4"), (980, 560, "5"), (1450, 160, "6")]
    for x, y, t in sights:
        body.append(f'<circle cx="{x}" cy="{y}" r="22" fill="#c0272d" stroke="#fff" stroke-width="4"/>')
        body.append(f'<text x="{x}" y="{y + 8}" text-anchor="middle" font-family="{FONT}" font-size="24" font-weight="800" fill="#fff">{t}</text>')
    legend = ["1 Rathaus", "2 Alte Brücke", "3 Burgberg", "4 Stadtpark", "5 Bahnhof", "6 Museum"]
    body.append(f'<rect x="20" y="{ch - 300}" width="240" height="270" rx="10" fill="#fff" fill-opacity=".92" stroke="#b89c7e"/>')
    body.append(label(140, ch - 262, "Lindenburg", 28, 800))
    for i, t in enumerate(legend):
        body.append(f'<text x="44" y="{ch - 220 + i * 34}" font-family="{FONT}" font-size="22" fill="#333">{t}</text>')
    return svg_doc(cw, ch, "".join(body))


# --------------------------------------------------------------------------- Illustrationen
def scene(kind):
    w, h = 600, 400
    sky = {"night": ("#1c2a4a", "#3d5a8a")}.get(kind, ("#8ec9f0", "#e3f3fb"))
    defs = (f'<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{sky[0]}"/>'
            f'<stop offset="1" stop-color="{sky[1]}"/></linearGradient>')
    b = [f'<rect width="{w}" height="{h}" fill="url(#sky)"/>', '<circle cx="500" cy="80" r="38" fill="#ffd95a"/>']
    if kind == "berge":
        b += ['<path d="M-10,330 L140,120 L230,230 L330,70 L470,260 L540,180 L620,330 Z" fill="#8a7a6a"/>',
              '<path d="M300,110 L330,70 L360,112 L345,104 L330,118 L314,104 Z" fill="#fff"/>',
              '<path d="M120,150 L140,120 L162,152 L140,142 Z" fill="#fff"/>',
              '<rect y="300" width="600" height="100" fill="#7fb069"/>']
    elif kind == "see":
        b += ['<path d="M-10,250 L120,140 L260,240 L380,150 L610,260 Z" fill="#6f8f6a"/>',
              '<rect y="240" width="600" height="160" fill="#4f95cf"/>',
              *[f'<path d="M{x},{y} q20,-8 40,0" stroke="#bfe0f5" stroke-width="3" fill="none"/>' for x, y in
                [(60, 300), (220, 340), (400, 290), (480, 360), (140, 375)]],
              '<path d="M300,300 L380,300 L365,322 L315,322 Z" fill="#8a4b2a"/><path d="M340,300 L340,235 L372,295 Z" fill="#fff"/>']
    elif kind == "burg":
        b += ['<path d="M0,330 Q300,180 600,330 L600,400 L0,400 Z" fill="#7fb069"/>',
              '<rect x="220" y="160" width="160" height="120" fill="#a39a8f"/>',
              '<rect x="190" y="110" width="60" height="170" fill="#8f877d"/><rect x="350" y="120" width="60" height="160" fill="#8f877d"/>',
              *[f'<rect x="{x}" y="{y}" width="14" height="14" fill="#8f877d"/>' for x, y in
                [(190, 96), (213, 96), (236, 96), (350, 106), (373, 106), (396, 106)]],
              '<path d="M280,280 L280,230 Q300,205 320,230 L320,280 Z" fill="#4a3b2e"/>',
              '<rect x="212" y="150" width="14" height="22" fill="#4a3b2e"/><rect x="372" y="160" width="14" height="22" fill="#4a3b2e"/>']
    elif kind == "fluss":
        b += ['<rect y="230" width="600" height="170" fill="#7fb069"/>',
              '<path d="M0,300 Q150,260 300,300 T600,290 L600,360 Q450,330 300,370 T0,370 Z" fill="#4f95cf"/>',
              '<path d="M180,330 Q300,240 420,330" fill="none" stroke="#9b8a76" stroke-width="18"/>',
              *[f'<rect x="{x}" y="300" width="12" height="60" fill="#9b8a76"/>' for x in (230, 294, 358)]]
    elif kind == "wald":
        b += ['<rect y="280" width="600" height="120" fill="#5f8f4e"/>']
        for i in range(14):
            x = 20 + i * 42
            hgt = 120 + (i * 37) % 60
            b.append(f'<path d="M{x},{300} L{x + 25},{300 - hgt} L{x + 50},300 Z" fill="#2f6b3a"/>'
                     f'<rect x="{x + 21}" y="300" width="8" height="20" fill="#6b4a2e"/>')
    elif kind == "stadt":
        b += ['<rect y="320" width="600" height="80" fill="#b9b2a6"/>']
        for i, (x, hh, c) in enumerate([(20, 140, "#e8c9a0"), (110, 190, "#f0dcc0"), (200, 160, "#d9a98a"),
                                        (290, 230, "#f3e3c8"), (380, 150, "#e0b892"), (470, 180, "#efd2b0")]):
            b.append(f'<rect x="{x}" y="{320 - hh}" width="85" height="{hh}" fill="{c}" stroke="#8a6f55" stroke-width="2"/>')
            b.append(f'<path d="M{x - 5},{320 - hh} L{x + 42},{280 - hh} L{x + 90},{320 - hh} Z" fill="#b5523b"/>')
            for r in range(2):
                for cidx in range(2):
                    b.append(f'<rect x="{x + 15 + cidx * 35}" y="{340 - hh + r * 50}" width="20" height="26" fill="#6c8db0"/>')
        b.append('<rect x="315" y="20" width="35" height="70" fill="#b5523b"/><circle cx="332" cy="60" r="12" fill="#fff"/>')
    elif kind == "salz":
        b += ['<path d="M-10,320 L200,90 L420,320 Z" fill="#8a7a6a"/><rect y="300" width="600" height="100" fill="#7fb069"/>',
              '<path d="M160,320 L160,250 Q200,210 240,250 L240,320 Z" fill="#3a2f26"/>',
              '<path d="M150,250 L250,250" stroke="#6b4a2e" stroke-width="14"/>',
              '<path d="M200,330 L560,330" stroke="#555" stroke-width="5"/>',
              '<rect x="380" y="290" width="80" height="36" fill="#7a5a3a"/><path d="M385,290 Q420,255 455,290 Z" fill="#fff"/>',
              '<circle cx="395" cy="332" r="9" fill="#333"/><circle cx="445" cy="332" r="9" fill="#333"/>']
    elif kind == "felder":
        cols = ["#e9d36b", "#9cc36b", "#d7b45a", "#7fb069", "#e6c25f"]
        b += [f'<path d="M0,{200 + i * 45} L600,{180 + i * 48} L600,{228 + i * 48} L0,{245 + i * 45} Z" fill="{cols[i]}"/>' for i in range(5)]
        b += ['<rect x="420" y="150" width="90" height="60" fill="#c0272d"/><path d="M410,150 L465,110 L520,150 Z" fill="#7a2e14"/>',
              '<rect x="520" y="120" width="26" height="90" fill="#bbb"/><circle cx="533" cy="118" r="13" fill="#bbb"/>']
    return svg_doc(w, h, "".join(b), defs)


def thumb_online(kind):
    w, h = 300, 200
    if kind == "karte":
        body = ['<rect width="300" height="200" fill="#f2efe9"/>',
                '<path d="M0,120 Q80,90 150,120 T300,110" fill="none" stroke="#9cc9ea" stroke-width="14"/>',
                '<path d="M20,0 L120,200 M0,60 L300,40 M180,0 L230,200" stroke="#f2c14e" stroke-width="7"/>',
                '<path d="M20,0 L120,200 M0,60 L300,40 M180,0 L230,200" stroke="#fff" stroke-width="2"/>',
                '<rect x="200" y="140" width="80" height="45" fill="#cde6b8"/>']
    else:
        body = ['<rect width="300" height="200" fill="#5d6b4a"/>',
                '<path d="M0,120 Q80,90 150,120 T300,110" fill="none" stroke="#3d5a6a" stroke-width="16"/>',
                *[f'<rect x="{x}" y="{y}" width="40" height="30" fill="#{c}"/>' for x, y, c in
                  [(20, 20, "8a8f5a"), (80, 30, "a7a46b"), (210, 20, "6f7d4c"), (40, 150, "8d955f"), (180, 150, "b0a774")]],
                '<path d="M0,60 L300,40" stroke="#c9c2b4" stroke-width="4"/>']
    body.append(f'<rect x="8" y="8" width="58" height="22" rx="4" fill="#fff" fill-opacity=".9"/>'
                f'<text x="37" y="24" text-anchor="middle" font-family="{FONT}" font-size="13" font-weight="700" fill="#333">online</text>')
    return svg_doc(w, h, "".join(body))


def main():
    os.makedirs(MAPS, exist_ok=True)
    os.makedirs(IMGS, exist_ok=True)
    files = {
        os.path.join(MAPS, "musterland-physisch.svg"): physical_map(),
        os.path.join(MAPS, "musterland-politisch.svg"): political_map(),
        os.path.join(MAPS, "lindenburg-stadtplan.svg"): city_plan(),
        os.path.join(MAPS, "thumb-online-karte.svg"): thumb_online("karte"),
        os.path.join(MAPS, "thumb-online-orthofoto.svg"): thumb_online("ortho"),
    }
    for k in ["berge", "see", "burg", "fluss", "wald", "stadt", "salz", "felder"]:
        files[os.path.join(IMGS, f"{k}.svg")] = scene(k)
    for path, content in files.items():
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(content)
        print(f"{os.path.relpath(path, ROOT):45s} {len(content) / 1024:8.1f} KB")


if __name__ == "__main__":
    main()
