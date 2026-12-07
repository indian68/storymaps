#!/usr/bin/env python3
"""
Zerlegt ein sehr großes Kartenbild in Kacheln für den Interaktiven Atlas.

Gleiches Ergebnis wie „In Kacheln zerlegen“ im Editor, aber ohne Speichergrenze des Browsers
(z. B. für Verlagskarten mit 20 000 Pixel Kantenlänge).

    python3 tools/make_tiles.py karte.png assets/maps/tiles/ooe-verlag

Benötigt Python 3 und Pillow (pip install Pillow). Erzeugt im Zielordner:
    preview.jpg            kleines Vorschaubild (höchstens 2048 Pixel)
    <stufe>/<x>/<y>.jpg    Kacheln 512 x 512; Stufe <levels> = Originalgröße, jede Stufe darunter halb so groß
    <stufe>/<x>/<y>.png    Kacheln am rechten/unteren Rand (außerhalb des Bildes durchsichtig)
und gibt den Eintrag für das Kartenblatt in config/atlas-config.js aus.
"""
import argparse
import json
import math
import os
import sys

try:
    from PIL import Image
except ImportError:
    sys.exit("Pillow fehlt: pip install Pillow")

TILE = 512


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("bild", help="Kartenbild (JPG, PNG, TIFF …)")
    ap.add_argument("ziel", help="Zielordner im Atlas, z. B. assets/maps/tiles/meine-karte")
    ap.add_argument("--qualitaet", type=int, default=86, help="JPG-Qualität (Standard 86)")
    a = ap.parse_args()

    Image.MAX_IMAGE_PIXELS = None
    img = Image.open(a.bild)
    img = img.convert("RGBA") if img.mode in ("RGBA", "LA", "P") else img.convert("RGB")
    W, H = img.size
    K = max(0, math.ceil(math.log2(max(W, H) / TILE)))
    os.makedirs(a.ziel, exist_ok=True)

    def flat(im):
        if im.mode == "RGB":
            return im
        bg = Image.new("RGB", im.size, "white")
        bg.paste(im, mask=im.getchannel("A"))
        return bg

    level, preview, count = img, None, 0
    for k in range(K, -1, -1):
        sc = 2 ** (k - K)
        w, h = math.ceil(W * sc), math.ceil(H * sc)
        if k < K:   # jede Stufe halb so groß wie die vorige
            level = level.resize((w, h), Image.LANCZOS)
        if preview is None and max(w, h) <= 2048:
            preview = level
        for x in range(math.ceil(w / TILE)):
            for y in range(math.ceil(h / TILE)):
                box = (x * TILE, y * TILE, min(w, (x + 1) * TILE), min(h, (y + 1) * TILE))
                d = os.path.join(a.ziel, str(k), str(x))
                os.makedirs(d, exist_ok=True)
                part = level.crop(box)
                if part.size == (TILE, TILE):
                    flat(part).save(os.path.join(d, f"{y}.jpg"), quality=a.qualitaet)
                else:
                    t = Image.new("RGBA", (TILE, TILE), (0, 0, 0, 0))
                    t.paste(part.convert("RGBA"), (0, 0))
                    t.save(os.path.join(d, f"{y}.png"), optimize=True)
                count += 1
        print(f"Stufe {k}: {w} x {h} Pixel")
    flat(preview).save(os.path.join(a.ziel, "preview.jpg"), quality=a.qualitaet)

    path = a.ziel.replace(os.sep, "/").rstrip("/")
    sheet = {"id": "meine-karte", "label": "Meine Karte", "type": "image", "src": path + "/preview.jpg",
             "width": W, "height": H, "tiles": {"path": path, "levels": K, "size": TILE}}
    print(f"\n{count} Kacheln erzeugt. Eintrag für das Kartenblatt (id und label anpassen):\n")
    print(json.dumps(sheet, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
