#!/usr/bin/env python3
"""Baut die Kartendaten für Niederösterreich (data/noe.js + assets/maps/noe-relief.jpg).

Quellen (werden beim ersten Lauf heruntergeladen und im Cache-Ordner abgelegt):
  - Verwaltungsgrenzen 2021: Statistik Austria (CC BY 4.0), aufbereitet von Flooh Perlot
    https://github.com/ginseng666/GeoJSON-TopoJSON-Austria
  - Donau, March, Enns, Neusiedler See: Natural Earth (gemeinfrei)
  - Höhenmodell: AWS Terrain Tiles / Mapzen (u. a. SRTM, EU-DEM © Copernicus)
  - Kleinere Flüsse: aus dem Höhenmodell berechnet (Abflussanalyse) und benannt

Aufruf:  python3 atlas/tools/build_noe_data.py --cache /pfad/zum/cache
Benötigt: Python 3, numpy, ImageMagick (convert), curl.
"""
import argparse
import heapq
import json
import math
import os
import struct
import subprocess
import zlib

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ATLAS = os.path.normpath(os.path.join(HERE, ".."))
GH = "https://raw.githubusercontent.com/ginseng666/GeoJSON-TopoJSON-Austria/master/2021/simplified-99.5/"
NE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/"
DEM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
Z = 10  # Zoomstufe des Höhenmodells (~100 m pro Pixel)

# --------------------------------------------------------------------------- Inhalte
SEATS = {  # Gemeindename -> (Anzeigename, Rang)  3 = Landeshauptstadt, 2 = Bezirkshauptort/Statutarstadt, 1 = Stadt
    "St. Pölten": ("St. Pölten", 3), "Amstetten": ("Amstetten", 2), "Baden": ("Baden", 2),
    "Bruck an der Leitha": ("Bruck an der Leitha", 2), "Gänserndorf": ("Gänserndorf", 2), "Gmünd": ("Gmünd", 2),
    "Hollabrunn": ("Hollabrunn", 2), "Horn": ("Horn", 2), "Korneuburg": ("Korneuburg", 2),
    "Krems an der Donau": ("Krems", 2), "Lilienfeld": ("Lilienfeld", 2), "Melk": ("Melk", 2),
    "Mistelbach": ("Mistelbach", 2), "Mödling": ("Mödling", 2), "Neunkirchen": ("Neunkirchen", 2),
    "Scheibbs": ("Scheibbs", 2), "Tulln an der Donau": ("Tulln", 2), "Waidhofen an der Thaya": ("Waidhofen/Thaya", 2),
    "Waidhofen an der Ybbs": ("Waidhofen/Ybbs", 2), "Wiener Neustadt": ("Wiener Neustadt", 2),
    "Zwettl-Niederösterreich": ("Zwettl", 2), "Klosterneuburg": ("Klosterneuburg", 1), "Schwechat": ("Schwechat", 1),
    "Stockerau": ("Stockerau", 1), "Laa an der Thaya": ("Laa/Thaya", 1), "Ybbs an der Donau": ("Ybbs", 1),
    "Gloggnitz": ("Gloggnitz", 1),
}
BEZIRK_NAMES = {"Krems(Land)": "Krems-Land", "Sankt Pölten(Land)": "St. Pölten-Land",
                "Wiener Neustadt(Land)": "Wiener Neustadt-Land", "Krems an der Donau(Stadt)": "Krems an der Donau",
                "Sankt Pölten(Stadt)": "St. Pölten", "Waidhofen an der Ybbs(Stadt)": "Waidhofen an der Ybbs",
                "Wiener Neustadt(Stadt)": "Wiener Neustadt"}
PEAKS = [  # Name, ungefähre Lage (lat, lon), amtliche Höhe – die Lage wird am Höhenmodell eingerastet
    ("Schneeberg", 47.767, 15.806, 2076), ("Rax", 47.690, 15.705, 2007), ("Ötscher", 47.862, 15.200, 1893),
    ("Dürrenstein", 47.795, 15.030, 1878, 60), ("Hochkar", 47.717, 14.927, 1808), ("Hochwechsel", 47.534, 15.913, 1743),
    ("Jauerling", 48.335, 15.338, 960),
]
RIVERS = [  # Name, Punkt am Fluss (lat, lon), Mindest-Einzugsgebiet in km² für den Oberlauf
    ("Kamp", 48.592, 15.656, 60), ("Krems", 48.425, 15.565, 60), ("Traisen", 48.204, 15.618, 60),
    ("Pielach", 48.155, 15.540, 60), ("Erlauf", 48.130, 15.140, 60), ("Ybbs", 48.118, 14.875, 80),
    ("Schwechat", 48.007, 16.215, 40), ("Triesting", 47.945, 16.100, 40),
    # Leitha vor Schwarza: die Leitha endet flussaufwärts am Zusammenfluss (Einzugsgebiet < 900 km²)
    ("Leitha", 48.020, 16.780, 900), ("Schwarza", 47.676, 15.940, 60), ("Thaya", 48.810, 15.285, 80), ("Lainsitz", 48.770, 14.985, 60),
    ("Zaya", 48.567, 16.575, 40),
]
REGIONS = [("Waldviertel", 48.62, 15.18), ("Weinviertel", 48.60, 16.30), ("Mostviertel", 48.02, 14.98),
           ("Industrieviertel", 47.86, 16.12), ("Wachau", 48.38, 15.47), ("Wienerwald", 48.13, 15.98),
           ("Marchfeld", 48.24, 16.68), ("Tullner Feld", 48.31, 15.93), ("Bucklige Welt", 47.60, 16.22)]
CONTEXT_LABELS = [("TSCHECHIEN", 49.03, 15.30, "out"), ("SLOWAKEI", 48.45, 17.12, "out"), ("UNGARN", 47.50, 17.05, "out"),
                  ("OBERÖSTERREICH", 48.20, 14.42, "4"), ("STEIERMARK", 47.48, 15.35, "6"), ("BURGENLAND", 47.62, 16.48, "1")]


# --------------------------------------------------------------------------- Hilfen
def fetch(url, path):
    if not os.path.exists(path):
        subprocess.run(["curl", "-sSfL", "-o", path, url], check=True)
    return path


def lon2x(lon, z=Z):
    return (lon + 180) / 360 * 256 * 2 ** z


def lat2y(lat, z=Z):
    r = math.radians(lat)
    return (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * 256 * 2 ** z


def x2lon(x, z=Z):
    return x / (256 * 2 ** z) * 360 - 180


def y2lat(y, z=Z):
    return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / (256 * 2 ** z)))))


def rings_of(geom):
    if geom["type"] == "Polygon":
        return [r for r in geom["coordinates"]]
    if geom["type"] == "MultiPolygon":
        return [r for p in geom["coordinates"] for r in p]
    return []


def lines_of(geom):
    if geom["type"] == "LineString":
        return [geom["coordinates"]]
    if geom["type"] == "MultiLineString":
        return geom["coordinates"]
    return []


def point_in_rings(lon, lat, rings):
    inside = False
    for ring in rings:
        n = len(ring)
        for i in range(n - 1):
            x1, y1 = ring[i][:2]
            x2, y2 = ring[i + 1][:2]
            if (y1 > lat) != (y2 > lat) and lon < (x2 - x1) * (lat - y1) / (y2 - y1 + 1e-15) + x1:
                inside = not inside
    return inside


def rasterize(rings_px, w, h):
    """Even-odd-Füllung von Ringen (Pixelkoordinaten) auf ein Raster h x w."""
    edges = []
    for ring in rings_px:
        for i in range(len(ring) - 1):
            edges.append((ring[i][0], ring[i][1], ring[i + 1][0], ring[i + 1][1]))
    e = np.array(edges)
    x1, y1, x2, y2 = e.T
    mask = np.zeros((h, w), bool)
    for r in range(h):
        yc = r + 0.5
        sel = ((y1 <= yc) & (y2 > yc)) | ((y2 <= yc) & (y1 > yc))
        if not sel.any():
            continue
        xs = np.sort(x1[sel] + (yc - y1[sel]) * (x2[sel] - x1[sel]) / (y2[sel] - y1[sel]))
        for a, b in zip(xs[0::2], xs[1::2]):
            c0, c1 = max(0, int(math.ceil(a - 0.5))), min(w, int(math.floor(b - 0.5)) + 1)
            if c1 > c0:
                mask[r, c0:c1] = True
    return mask


def png_bytes(rgb):
    h, w, _ = rgb.shape
    raw = b"".join(b"\x00" + rgb[y].tobytes() for y in range(h))

    def chunk(tag, data):
        c = struct.pack(">I", len(data)) + tag + data
        return c + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b""))


def km_dist(lat1, lon1, lat2, lon2):
    k = math.cos(math.radians((lat1 + lat2) / 2))
    return math.hypot((lon2 - lon1) * 111.32 * k, (lat2 - lat1) * 110.57)


def simplify(pts, tol):
    """Douglas-Peucker in Pixelkoordinaten."""
    if len(pts) < 3:
        return pts
    a, b = np.array(pts[0]), np.array(pts[-1])
    ab = b - a
    n = np.hypot(*ab) or 1e-9
    d = [abs(ab[0] * (p[1] - a[1]) - ab[1] * (p[0] - a[0])) / n for p in pts[1:-1]]
    i = int(np.argmax(d)) + 1
    if d[i - 1] > tol:
        return simplify(pts[:i + 1], tol)[:-1] + simplify(pts[i:], tol)
    return [pts[0], pts[-1]]


def r4(v):
    return round(v, 4)


# --------------------------------------------------------------------------- Hauptprogramm
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", required=True)
    args = ap.parse_args()
    C = args.cache
    os.makedirs(os.path.join(C, "dem"), exist_ok=True)

    laender = json.load(open(fetch(GH + "laender_995_geo.json", os.path.join(C, "laender_995_geo.json")), encoding="utf-8"))
    bezirke = json.load(open(fetch(GH + "bezirke_995_geo.json", os.path.join(C, "bezirke_995_geo.json")), encoding="utf-8"))
    gemeinden = json.load(open(fetch(GH + "gemeinden_995_geo.json", os.path.join(C, "gemeinden_995_geo.json")), encoding="utf-8"))
    ne_rivers = json.load(open(fetch(NE + "ne_10m_rivers_lake_centerlines.geojson", os.path.join(C, "ne_rivers.geojson")), encoding="utf-8"))
    ne_lakes = json.load(open(fetch(NE + "ne_10m_lakes_europe.geojson", os.path.join(C, "ne_lakes_eu.geojson")), encoding="utf-8"))

    land = {f["properties"]["iso"]: f for f in laender["features"]}
    noe = land["3"]
    noe_rings = rings_of(noe["geometry"])
    lons = [p[0] for r in noe_rings for p in r]
    lats = [p[1] for r in noe_rings for p in r]
    W_, E_, S_, N_ = min(lons) - 0.16, max(lons) + 0.16, min(lats) - 0.09, max(lats) + 0.09

    # ---------------------------------------------------------------- Höhenmodell
    x0, x1 = int(lon2x(W_)), int(math.ceil(lon2x(E_)))
    y0, y1 = int(lat2y(N_)), int(math.ceil(lat2y(S_)))
    tx0, tx1, ty0, ty1 = x0 // 256, x1 // 256, y0 // 256, y1 // 256
    mosaic = np.zeros(((ty1 - ty0 + 1) * 256, (tx1 - tx0 + 1) * 256), np.float32)
    for tx in range(tx0, tx1 + 1):
        for ty in range(ty0, ty1 + 1):
            p = fetch(DEM.format(z=Z, x=tx, y=ty), os.path.join(C, "dem", f"{Z}_{tx}_{ty}.png"))
            raw = subprocess.run(["convert", p, "-depth", "8", "rgb:-"], check=True, capture_output=True).stdout
            a = np.frombuffer(raw, np.uint8).reshape(256, 256, 3).astype(np.float32)
            mosaic[(ty - ty0) * 256:(ty - ty0 + 1) * 256, (tx - tx0) * 256:(tx - tx0 + 1) * 256] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
    dem = mosaic[y0 - ty0 * 256:y1 - ty0 * 256, x0 - tx0 * 256:x1 - tx0 * 256]
    h, w = dem.shape
    bounds = [[r4(y2lat(y1)), r4(x2lon(x0))], [r4(y2lat(y0)), r4(x2lon(x1))]]
    print(f"DEM {w}x{h}, {dem.min():.0f}–{dem.max():.0f} m, bounds {bounds}")

    def to_px(lon, lat):
        return lon2x(lon) - x0, lat2y(lat) - y0

    def to_ll(px, py):
        return y2lat(py + y0), x2lon(px + x0)

    # ---------------------------------------------------------------- Relief-Bild
    stops = [(140, (169, 207, 143)), (250, (195, 222, 160)), (400, (227, 231, 173)), (600, (239, 220, 160)),
             (900, (226, 191, 134)), (1300, (201, 154, 108)), (1700, (176, 134, 103)), (1950, (216, 208, 200)),
             (2100, (244, 242, 239))]
    sv = np.array([s[0] for s in stops], float)
    sc = np.array([s[1] for s in stops], float)
    rgb = np.stack([np.interp(dem, sv, sc[:, i]) for i in range(3)], -1)
    cell = 156543.03392 * math.cos(math.radians((N_ + S_) / 2)) / 2 ** Z
    gy, gx = np.gradient(dem.astype(float), cell)
    slope = np.arctan(np.hypot(gx, gy) * 1.8)
    aspect = np.arctan2(-gy, gx)
    az, alt = math.radians(315), math.radians(45)
    shade = np.clip(np.sin(alt) * np.cos(slope) + np.cos(alt) * np.sin(slope) * np.cos(az - aspect), 0, 1)
    rgb = rgb * (0.70 + 0.42 * shade[..., None])
    mask = rasterize([[to_px(*p[:2]) for p in r] for r in noe_rings], w, h)
    grey = np.array([236, 234, 228], float)
    lum = rgb.mean(-1, keepdims=True)
    faded = 0.30 * (0.5 * rgb + 0.5 * lum) + 0.70 * grey
    rgb = np.where(mask[..., None], rgb, faded)
    rgb = np.clip(rgb, 0, 255).astype(np.uint8)
    tmp = os.path.join(C, "relief.png")
    open(tmp, "wb").write(png_bytes(rgb))
    out_jpg = os.path.join(ATLAS, "assets", "maps", "noe-relief.jpg")
    subprocess.run(["convert", tmp, "-quality", "80", "-interlace", "Plane", "-strip", out_jpg], check=True)
    print("Relief:", os.path.getsize(out_jpg) // 1024, "KB")

    # ---------------------------------------------------------------- Abflussanalyse (halbe Auflösung)
    f = 2
    d2 = dem[: h // f * f, : w // f * f].reshape(h // f, f, w // f, f).mean(axis=(1, 3))
    H2, W2 = d2.shape
    filled = d2.astype(np.float64).copy()
    closed = np.zeros((H2, W2), bool)
    heap = []
    for r in range(H2):
        for c in (0, W2 - 1):
            heapq.heappush(heap, (filled[r, c], r, c)); closed[r, c] = True
    for c in range(1, W2 - 1):
        for r in (0, H2 - 1):
            heapq.heappush(heap, (filled[r, c], r, c)); closed[r, c] = True
    nb = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]
    while heap:
        e, r, c = heapq.heappop(heap)
        for dr, dc in nb:
            rr, cc = r + dr, c + dc
            if 0 <= rr < H2 and 0 <= cc < W2 and not closed[rr, cc]:
                closed[rr, cc] = True
                if filled[rr, cc] <= e:
                    filled[rr, cc] = e + 1e-3
                heapq.heappush(heap, (filled[rr, cc], rr, cc))
    best = np.zeros((H2, W2)); down = -np.ones((H2, W2), np.int64)
    idx = np.arange(H2 * W2).reshape(H2, W2)
    fpad = np.pad(filled, 1, constant_values=np.inf)
    ipad = np.pad(idx, 1, constant_values=-1)
    for dr, dc in nb:
        dist = math.hypot(dr, dc)
        sh = fpad[1 + dr:1 + dr + H2, 1 + dc:1 + dc + W2]   # Höhe des Nachbarn (r+dr, c+dc)
        si = ipad[1 + dr:1 + dr + H2, 1 + dc:1 + dc + W2]
        drop = (filled - sh) / dist
        upd = drop > best
        best[upd] = drop[upd]; down[upd] = si[upd]
    downf = down.ravel()
    order = np.argsort(-filled.ravel(), kind="stable")
    acc = np.ones(H2 * W2)
    for i in order:
        d = downf[i]
        if d >= 0:
            acc[d] += acc[i]
    cell_km2 = (cell * f / 1000) ** 2
    up = [[] for _ in range(H2 * W2)]
    for i, d in enumerate(downf):
        if d >= 0:
            up[d].append(i)

    def ll2cell(lat, lon):
        px, py = to_px(lon, lat)
        return int(py / f), int(px / f)

    def cell2ll(i):
        r, c = divmod(i, W2)
        return to_ll((c + 0.5) * f, (r + 0.5) * f)

    # große Flüsse aus Natural Earth als Stopp-Maske
    big = []
    for feat in ne_rivers["features"]:
        nm = feat["properties"].get("name")
        if nm in ("Donau", "Morava", "Enns") and feat["geometry"]:
            for ln in lines_of(feat["geometry"]):
                seg = [(p[0], p[1]) for p in ln if W_ - 0.3 <= p[0] <= E_ + 0.3 and S_ - 0.3 <= p[1] <= N_ + 0.3]
                if len(seg) >= 2:
                    big.append(({"Morava": "March"}.get(nm, nm), seg))
    stop = np.zeros((H2, W2), bool)
    for _, seg in big:
        for (lo1, la1), (lo2, la2) in zip(seg, seg[1:]):
            n = 30
            for t in np.linspace(0, 1, n):
                r, c = ll2cell(la1 + (la2 - la1) * t, lo1 + (lo2 - lo1) * t)
                stop[max(0, r - 4):r + 5, max(0, c - 4):c + 5] = True

    river_feats = []
    used = set()  # Zellen bereits gezeichneter Flüsse: Nebenflüsse enden an der Mündung
    for name, la, lo, minkm2 in RIVERS:
        r, c = ll2cell(la, lo)
        rad = 7
        win = acc.reshape(H2, W2)[max(0, r - rad):r + rad + 1, max(0, c - rad):c + rad + 1]
        rr, cc = np.unravel_index(np.argmax(win), win.shape)
        start = (max(0, r - rad) + rr) * W2 + (max(0, c - rad) + cc)
        upstream = [start]
        cur = start
        while True:
            cands = [u for u in up[cur] if acc[u] * cell_km2 >= minkm2]
            if not cands:
                break
            nxt = max(cands, key=lambda u: acc[u])
            if nxt in used:
                break
            cur = nxt; upstream.append(cur)
        downstream = []
        cur = start
        for _ in range(5000):
            d = downf[cur]
            if d < 0:
                break
            cur = d
            downstream.append(cur)
            if stop.ravel()[cur] or cur in used:
                break
        path = list(reversed(upstream)) + downstream
        used.update(path)
        pts = [((i % W2 + 0.5) * f, (i // W2 + 0.5) * f) for i in path]
        # glätten (gleitender Mittelwert) und vereinfachen
        arr = np.array(pts)
        if len(arr) > 5:
            k = 2
            sm = arr.copy()
            for j in range(k, len(arr) - k):
                sm[j] = arr[j - k:j + k + 1].mean(0)
            arr = sm
        pts = simplify([tuple(p) for p in arr], 0.8)
        coords = [[r4(to_ll(*p)[1]), r4(to_ll(*p)[0])] for p in pts]
        area = acc[start] * cell_km2
        mid = coords[len(coords) // 2]
        river_feats.append({"type": "Feature", "properties": {"name": name, "rank": 2, "lp": [mid[1], mid[0]]},
                            "geometry": {"type": "LineString", "coordinates": coords}})
        print(f"Fluss {name:10s} Punkte {len(coords):4d}  Einzugsgebiet am Ankerpunkt ~{area:6.0f} km²")

    def nearest_on(seg, la, lo):
        best_, bd = None, 1e9
        for (lo1, la1), (lo2, la2) in zip(seg, seg[1:]):
            for t in np.linspace(0, 1, 20):
                p = (la1 + (la2 - la1) * t, lo1 + (lo2 - lo1) * t)
                d = km_dist(la, lo, *p)
                if d < bd:
                    bd, best_ = d, p
        return [r4(best_[0]), r4(best_[1])]

    big_labels = {"Donau": [(48.215, 15.05), (48.16, 16.70)], "March": [(48.45, 16.93)], "Enns": [(48.15, 14.50)]}
    for name, seg in big:
        coords = [[r4(lo), r4(la)] for lo, la in seg]
        lps = [nearest_on(seg, *g) for g in big_labels.get(name, [])]
        river_feats.append({"type": "Feature", "properties": {"name": name, "rank": 3 if name == "Donau" else 2,
                                                              "lp": lps[0] if lps else None, "lps": lps},
                            "geometry": {"type": "LineString", "coordinates": coords}})
    # gleichnamige Teilstücke (Natural Earth) zusammenfassen
    merged = {}
    for ft in river_feats:
        nm = ft["properties"]["name"]
        if nm in merged:
            g = merged[nm]["geometry"]
            if g["type"] == "LineString":
                g["type"], g["coordinates"] = "MultiLineString", [g["coordinates"]]
            g["coordinates"].append(ft["geometry"]["coordinates"])
            merged[nm]["properties"]["lps"] = (merged[nm]["properties"].get("lps") or []) + (ft["properties"].get("lps") or [])
            merged[nm]["properties"]["lp"] = merged[nm]["properties"]["lp"] or ft["properties"]["lp"]
        else:
            merged[nm] = ft
    river_feats = list(merged.values())

    # ---------------------------------------------------------------- Gipfel
    peak_feats = []
    for name, la, lo, ele, *opt in PEAKS:
        px, py = to_px(lo, la)
        r, c = int(py), int(px)
        rad = opt[0] if opt else 25
        win = dem[max(0, r - rad):r + rad + 1, max(0, c - rad):c + rad + 1]
        rr, cc = np.unravel_index(np.argmax(win), win.shape)
        pla, plo = to_ll(max(0, c - rad) + cc + 0.5, max(0, r - rad) + rr + 0.5)
        dem_e = float(win.max())
        ok = abs(dem_e - ele) < 150
        print(f"Gipfel {name:12s} amtlich {ele} m, Modell {dem_e:.0f} m, verschoben {km_dist(la, lo, pla, plo):.1f} km {'OK' if ok else 'ABWEICHUNG'}")
        if ok:
            peak_feats.append({"type": "Feature", "properties": {"name": name, "ele": ele},
                               "geometry": {"type": "Point", "coordinates": [r4(plo), r4(pla)]}})

    # ---------------------------------------------------------------- Orte (Schwerpunkt der Gemeindefläche)
    def centroid(geom):
        best_ring, best_a = None, 0
        for ring in rings_of(geom):
            a = 0
            for (x1_, y1_), (x2_, y2_) in zip([p[:2] for p in ring], [p[:2] for p in ring[1:]]):
                a += x1_ * y2_ - x2_ * y1_
            if abs(a) > best_a:
                best_a, best_ring = abs(a), ring
        cx = cy = A = 0
        for (x1_, y1_), (x2_, y2_) in zip([p[:2] for p in best_ring], [p[:2] for p in best_ring[1:]]):
            cr = x1_ * y2_ - x2_ * y1_
            A += cr; cx += (x1_ + x2_) * cr; cy += (y1_ + y2_) * cr
        return cy / (3 * A), cx / (3 * A)

    place_feats = []
    gem = {ft["properties"]["name"]: ft for ft in gemeinden["features"] if str(ft["properties"]["iso"]).startswith("3")}
    for gname, (label, rank) in SEATS.items():
        la, lo = centroid(gem[gname]["geometry"])
        place_feats.append({"type": "Feature", "properties": {"name": label, "rank": rank},
                            "geometry": {"type": "Point", "coordinates": [r4(lo), r4(la)]}})
    la, lo = centroid(land["9"]["geometry"])
    place_feats.append({"type": "Feature", "properties": {"name": "Wien", "rank": 4},
                        "geometry": {"type": "Point", "coordinates": [r4(lo), r4(la)]}})

    # ---------------------------------------------------------------- Bezirke (Farben + Beschriftungspunkt)
    bz = [ft for ft in bezirke["features"] if ft["properties"]["iso"].startswith("3")]
    keys = []
    for ft in bz:
        keys.append({(round(p[0], 5), round(p[1], 5)) for r in rings_of(ft["geometry"]) for p in r})
    colors = []
    for i, ft in enumerate(bz):
        used = {colors[j] for j in range(i) if len(keys[i] & keys[j]) > 1}
        colors.append(next(k for k in range(8) if k not in used))

    def label_point(geom):
        rings = rings_of(geom)
        xs = [p[0] for r in rings for p in r]; ys = [p[1] for r in rings for p in r]
        bestp, bd = None, -1
        segs = [(r[i][:2], r[i + 1][:2]) for r in rings for i in range(len(r) - 1)]
        sa = np.array([[a[0], a[1], b[0], b[1]] for a, b in segs])
        k = math.cos(math.radians(sum(ys) / len(ys)))
        for gx_ in np.linspace(min(xs), max(xs), 28):
            for gy_ in np.linspace(min(ys), max(ys), 28):
                if not point_in_rings(gx_, gy_, rings):
                    continue
                ax, ay, bx, by = sa.T
                dx, dy = (bx - ax) * k, by - ay
                t = np.clip(((gx_ - ax) * k * dx + (gy_ - ay) * dy) / (dx * dx + dy * dy + 1e-15), 0, 1)
                d = np.hypot((ax - gx_) * k + t * dx, ay - gy_ + t * dy).min()
                if d > bd:
                    bd, bestp = d, (gy_, gx_)
        return [r4(bestp[0]), r4(bestp[1])]

    def round_geom(geom):
        if geom["type"] == "Polygon":
            return {"type": "Polygon", "coordinates": [[[r4(p[0]), r4(p[1])] for p in r] for r in geom["coordinates"]]}
        return {"type": "MultiPolygon", "coordinates": [[[[r4(p[0]), r4(p[1])] for p in r] for r in poly] for poly in geom["coordinates"]]}

    bezirk_feats = []
    for ft, col in zip(bz, colors):
        raw_name = ft["properties"]["name"]
        bezirk_feats.append({"type": "Feature", "properties": {
            "name": BEZIRK_NAMES.get(raw_name, raw_name), "city": raw_name.endswith("(Stadt)"),
            "c": col, "lp": label_point(ft["geometry"])}, "geometry": round_geom(ft["geometry"])})
    print("Bezirke:", len(bezirk_feats), "Farben:", max(colors) + 1)

    # ---------------------------------------------------------------- Kontext: andere Bundesländer, Seen, Beschriftungen
    nachbar_feats = [{"type": "Feature", "properties": {"name": ft["properties"]["name"]}, "geometry": round_geom(ft["geometry"])}
                     for iso, ft in land.items() if iso in ("4", "6", "1", "9")]
    lake_feats = []
    for ft in ne_lakes["features"]:
        if ft["properties"].get("name") == "Neusiedlersee":
            lake_feats.append({"type": "Feature", "properties": {"name": "Neusiedler See"}, "geometry": round_geom(ft["geometry"])})
    all_rings = [r for ft in land.values() for r in rings_of(ft["geometry"])]
    label_feats = []
    for name, la, lo, where in CONTEXT_LABELS:
        rings = all_rings if where == "out" else rings_of(land[where]["geometry"])
        ok = (not point_in_rings(lo, la, rings)) if where == "out" else point_in_rings(lo, la, rings)
        print(f"Beschriftung {name:15s} {'OK' if ok else 'FALSCHE LAGE'}")
        if ok:
            label_feats.append({"type": "Feature", "properties": {"name": name}, "geometry": {"type": "Point", "coordinates": [lo, la]}})
    region_feats = [{"type": "Feature", "properties": {"name": n}, "geometry": {"type": "Point", "coordinates": [lo, la]}}
                    for n, la, lo in REGIONS]
    land_feat = {"type": "Feature", "properties": {"name": "Niederösterreich"}, "geometry": round_geom(noe["geometry"])}

    def fc(feats):
        return {"type": "FeatureCollection", "features": feats}

    data = {
        "name": "Niederösterreich",
        "attribution": "Grenzen: Statistik Austria (CC BY 4.0) · Gewässer: Natural Earth / Höhenmodell · Relief: AWS Terrain Tiles (SRTM, EU-DEM © Copernicus)",
        "bounds": [[bounds[0][0], bounds[0][1]], [bounds[1][0], bounds[1][1]]],
        "focus": [[r4(min(lats)), r4(min(lons))], [r4(max(lats)), r4(max(lons))]],
        "background": {"src": "assets/maps/noe-relief.jpg", "bounds": bounds, "label": "Relief"},
        "layers": {
            "nachbarn": {"kind": "context", "label": "Nachbar-Bundesländer", "data": fc(nachbar_feats)},
            "bezirke": {"kind": "districts", "label": "Bezirke", "data": fc(bezirk_feats)},
            "seen": {"kind": "lakes", "label": "Seen", "data": fc(lake_feats)},
            "fluesse": {"kind": "rivers", "label": "Flüsse", "data": fc(river_feats)},
            "land": {"kind": "border", "label": "Landesgrenze", "data": fc([land_feat])},
            "gipfel": {"kind": "peaks", "label": "Berge", "data": fc(peak_feats)},
            "landschaften": {"kind": "regions", "label": "Landschaften", "data": fc(region_feats)},
            "orte": {"kind": "places", "label": "Städte", "data": fc(place_feats)},
            "nachbarnamen": {"kind": "labels", "label": "Nachbarnamen", "data": fc(label_feats)},
        },
    }
    os.makedirs(os.path.join(ATLAS, "data"), exist_ok=True)
    out = os.path.join(ATLAS, "data", "noe.js")
    with open(out, "w", encoding="utf-8") as fh:
        fh.write("/* Kartendaten Niederösterreich – erzeugt mit tools/build_noe_data.py. Quellen siehe dort. */\n")
        fh.write("window.ATLAS_DATA = window.ATLAS_DATA || {};\nwindow.ATLAS_DATA.noe = ")
        json.dump(data, fh, ensure_ascii=False, separators=(",", ":"))
        fh.write(";\n")
    print("Daten:", os.path.getsize(out) // 1024, "KB")
    write_thumbs(data)


def write_thumbs(data):
    """Kleine Vorschaubilder (SVG) für die politische und die stumme Karte."""
    (s, w), (n, e) = data["focus"]
    k = math.cos(math.radians((s + n) / 2))
    W, H = 300, 200
    sc = min((W - 16) / ((e - w) * k), (H - 16) / (n - s))
    ox = (W - (e - w) * k * sc) / 2
    oy = (H - (n - s) * sc) / 2

    def P(c):
        return f"{ox + (c[0] - w) * k * sc:.1f},{oy + (n - c[1]) * sc:.1f}"

    def rings(g):
        return g["coordinates"] if g["type"] == "Polygon" else [r for p in g["coordinates"] for r in p]

    def lines(g):
        return [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]

    pal = ["#f3d9a4", "#cfe5b4", "#f2c4c0", "#cbd8f0", "#e7d2ee", "#f6e7a2", "#bfe3e0", "#f0cfb0"]
    L_ = data["layers"]
    for kind in ("politisch", "stumm"):
        out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}"><rect width="{W}" height="{H}" fill="#eceae4"/>']
        for f in L_["bezirke"]["data"]["features"]:
            fill = ("#ffffff" if f["properties"]["city"] else pal[f["properties"]["c"] % len(pal)]) if kind == "politisch" else "#f7f5ef"
            d = " ".join("M" + " L".join(P(c) for c in r) + "Z" for r in rings(f["geometry"]))
            out.append(f'<path d="{d}" fill="{fill}" stroke="#8a8f96" stroke-width="{0.6 if kind == "politisch" else 0}"/>')
        for f in L_["fluesse"]["data"]["features"]:
            for ln in lines(f["geometry"]):
                out.append(f'<polyline points="{" ".join(P(c) for c in ln)}" fill="none" stroke="#2f74b5" stroke-width="{1.4 if f["properties"]["rank"] >= 3 else 0.8}"/>')
        for f in L_["land"]["data"]["features"]:
            d = " ".join("M" + " L".join(P(c) for c in r) + "Z" for r in rings(f["geometry"]))
            out.append(f'<path d="{d}" fill="none" stroke="#7d1f24" stroke-width="1.6"/>')
        for f in L_["orte"]["data"]["features"]:
            if f["properties"]["rank"] >= 2:
                x, y = P(f["geometry"]["coordinates"]).split(",")
                out.append(f'<circle cx="{x}" cy="{y}" r="{2.6 if f["properties"]["rank"] >= 3 else 1.7}" fill="#222"/>')
        out.append("</svg>")
        with open(os.path.join(ATLAS, "assets", "maps", f"noe-thumb-{kind}.svg"), "w", encoding="utf-8") as fh:
            fh.write("".join(out))


if __name__ == "__main__":
    main()
