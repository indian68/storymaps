#!/usr/bin/env python3
"""Erzeugt Platzhalter-Illustrationen für die Pin-Popups und die Vorschaubilder der Online-Karten.

Die Illustrationen sind einfache, frei erfundene Zeichnungen. Für ein echtes Projekt werden
sie durch eigene Fotos ersetzt (z. B. über den Editor).

Aufruf:  python3 atlas/tools/generate_demo_assets.py
"""
import os

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
MAPS = os.path.join(ROOT, "assets", "maps")
IMGS = os.path.join(ROOT, "assets", "images")
FONT = "Segoe UI, Helvetica, Arial, sans-serif"


def svg_doc(w, h, body, defs=""):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}">'
            f'<defs>{defs}</defs>{body}</svg>')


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
