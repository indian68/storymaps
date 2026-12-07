#!/usr/bin/env python3
"""Baut die Kartendaten (Vektorkarte) für ein österreichisches Bundesland.

Ergebnis:  data/<key>.js, assets/maps/<key>-relief.jpg, assets/maps/<key>-thumb-politisch.svg / -stumm.svg
Alles Gebietsspezifische steht in einer Einstellungsdatei:  tools/regions/<key>.json

Aufruf:
  python3 atlas/tools/build_region_data.py --region atlas/tools/regions/salzburg.json --cache /pfad/zum/cache

Quellen (werden beim ersten Lauf heruntergeladen und im Cache-Ordner abgelegt):
  - Verwaltungsgrenzen 2021: Statistik Austria (CC BY 4.0), aufbereitet von Flooh Perlot
    https://github.com/ginseng666/GeoJSON-TopoJSON-Austria
  - große Flüsse und Seen: Natural Earth (gemeinfrei)
  - Höhenmodell: AWS Terrain Tiles / Mapzen (u. a. SRTM, EU-DEM © Copernicus)
  - weitere Flüsse: aus dem Höhenmodell berechnet (Abflussanalyse), benannt über einen Punkt am Fluss
  - weitere Seen: im Höhenmodell als ebene Flächen auf der amtlichen Seehöhe erkannt
Benötigt: Python 3, numpy, ImageMagick (convert), curl.

Aufbau der Einstellungsdatei (Beispiele: regions/noe.json, regions/salzburg.json):
  key, name, state_iso (Ziffer des Bundeslandes bei Statistik Austria)
  hypso:          Farbskala [[Höhe, [r, g, b]], …]
  seats:          {"Gemeindename": ["Anzeigename", Rang]}  Rang 3 = Landeshauptstadt, 2 = Bezirkshauptort, 1 = Stadt
  extra_places:   weitere Orte außerhalb, z. B. [{"land_iso": "9", "name": "Wien", "rank": 4}]
  bezirk_names:   Umbenennungen der Bezirke
  peaks:          [[Name, lat, lon, amtliche Höhe, (Suchradius px)]]  – Lage wird am Höhenmodell geprüft
  peak_tolerance: erlaubte Abweichung Höhenmodell ↔ amtliche Höhe in m
  rivers:         [[Name, lat, lon, Mindest-Einzugsgebiet km², (Rang)]]  – Punkt liegt am Fluss; Reihenfolge:
                  Hauptflüsse zuerst, Nebenflüsse enden an der Mündung in einen schon gezeichneten Fluss
  big_rivers:     Natural-Earth-Flüsse {"NE-Name": "Anzeigename"} + big_labels {"Anzeigename": [[lat, lon], …]}
  ne_lakes:       Natural-Earth-Seen {"NE-Name": "Anzeigename"}
  dem_lakes:      [[Name, lat, lon, Seehöhe m]]  – Punkt ungefähr im See
  regions:        Landschaftsnamen [[Name, lat, lon]]
  context_labels: [[Text, lat, lon, "out" oder Bundesland-Ziffer]]  – Lage wird geprüft
  neighbor_states: Ziffern der Nachbar-Bundesländer, deren Fläche zur Orientierung gezeigt wird
"""
import argparse
import heapq
import json
import math
import os
import struct
import subprocess
import zlib
from collections import deque

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ATLAS = os.path.normpath(os.path.join(HERE, ".."))
GH = "https://raw.githubusercontent.com/ginseng666/GeoJSON-TopoJSON-Austria/master/2021/simplified-99.5/"
NE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/"
DEM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
Z = 10  # Zoomstufe des Höhenmodells (~100 m pro Pixel)
ATTRIBUTION = ("Grenzen: Statistik Austria (CC BY 4.0) · Gewässer: Natural Earth / Höhenmodell · "
               "Relief: AWS Terrain Tiles (SRTM, EU-DEM © Copernicus)")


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


def simplify_ring(ring, tol):
    """Douglas-Peucker für geschlossene Ringe: am weitesten entfernten Punkt teilen."""
    if len(ring) < 5:
        return ring
    p0 = np.array(ring[0])
    k = int(np.argmax([np.hypot(*(np.array(q) - p0)) for q in ring]))
    return simplify(ring[:k + 1], tol)[:-1] + simplify(ring[k:], tol)


def r4(v):
    return round(v, 4)


def mask_outlines(mask):
    """Umrisse einer Rastermaske als geschlossene Ringe (Pixel-Eckkoordinaten), größter zuerst."""
    h, w = mask.shape
    nxt = {}
    for r, c in zip(*np.nonzero(mask)):
        if r == 0 or not mask[r - 1, c]:
            nxt[(c, r)] = (c + 1, r)            # oben, nach rechts
        if c == w - 1 or not mask[r, c + 1]:
            nxt[(c + 1, r)] = (c + 1, r + 1)    # rechts, nach unten
        if r == h - 1 or not mask[r + 1, c]:
            nxt[(c + 1, r + 1)] = (c, r + 1)    # unten, nach links
        if c == 0 or not mask[r, c - 1]:
            nxt[(c, r + 1)] = (c, r)            # links, nach oben
    rings = []
    while nxt:
        start, cur = next(iter(nxt.items()))
        ring = [start]
        del nxt[start]
        while cur != start and cur in nxt:
            ring.append(cur)
            cur = nxt.pop(cur)
        ring.append(start)
        rings.append(ring)
    rings.sort(key=len, reverse=True)
    return rings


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


def label_point(geom):
    """Punkt im Inneren einer Fläche, möglichst weit vom Rand (für Beschriftungen)."""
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


def fc(feats):
    return {"type": "FeatureCollection", "features": feats}


# --------------------------------------------------------------------------- Hauptprogramm
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--region", required=True, help="Einstellungsdatei, z. B. atlas/tools/regions/salzburg.json")
    ap.add_argument("--cache", required=True, help="Ordner für heruntergeladene Quelldaten")
    args = ap.parse_args()
    R = json.load(open(args.region, encoding="utf-8"))
    C = args.cache
    KEY, ISO = R["key"], R["state_iso"]
    os.makedirs(os.path.join(C, "dem"), exist_ok=True)
    print(f"== {R['name']} ({KEY})")

    laender = json.load(open(fetch(GH + "laender_995_geo.json", os.path.join(C, "laender_995_geo.json")), encoding="utf-8"))
    bezirke = json.load(open(fetch(GH + "bezirke_995_geo.json", os.path.join(C, "bezirke_995_geo.json")), encoding="utf-8"))
    gemeinden = json.load(open(fetch(GH + "gemeinden_995_geo.json", os.path.join(C, "gemeinden_995_geo.json")), encoding="utf-8"))
    ne_rivers = json.load(open(fetch(NE + "ne_10m_rivers_lake_centerlines.geojson", os.path.join(C, "ne_rivers.geojson")), encoding="utf-8"))
    ne_lakes = json.load(open(fetch(NE + "ne_10m_lakes_europe.geojson", os.path.join(C, "ne_lakes_eu.geojson")), encoding="utf-8"))

    land = {f["properties"]["iso"]: f for f in laender["features"]}
    state = land[ISO]
    state_rings = rings_of(state["geometry"])
    lons = [p[0] for r in state_rings for p in r]
    lats = [p[1] for r in state_rings for p in r]
    mx, my = R.get("margin", [0.16, 0.09])
    W_, E_, S_, N_ = min(lons) - mx, max(lons) + mx, min(lats) - my, max(lats) + my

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

    # ---------------------------------------------------------------- Seen aus dem Höhenmodell (ebene Flächen)
    lake_mask = np.zeros((h, w), bool)
    lake_feats = []
    if R.get("dem_lakes"):
        pad = np.pad(dem, 1, mode="edge")
        win = np.stack([pad[1 + dr:1 + dr + h, 1 + dc:1 + dc + w] for dr in (-1, 0, 1) for dc in (-1, 0, 1)])
        local_range = win.max(0) - win.min(0)
    for name, la, lo, level, *lopt in R.get("dem_lakes", []):
        ltol = lopt[0] if lopt else 0.6   # Toleranz in m: Seen sind im Höhenmodell nicht immer ganz eben
        px, py = to_px(lo, la)
        r0, c0 = int(py), int(px)
        rad = R.get("lake_search_radius", 20)   # Suchradius in Pixeln (~100 m) um den ungefähren Punkt
        rs, cs = slice(max(0, r0 - rad), r0 + rad + 1), slice(max(0, c0 - rad), c0 + rad + 1)
        cand = (local_range[rs, cs] < max(0.35, ltol)) & (np.abs(dem[rs, cs] - level) < 12)
        if not cand.any():
            print(f"See    {name:16s} NICHT GEFUNDEN"); continue
        cr, cc = np.nonzero(cand)
        dists = (cr + rs.start - r0) ** 2 + (cc + cs.start - c0) ** 2
        sr, sc_ = cr[np.argmin(dists)] + rs.start, cc[np.argmin(dists)] + cs.start
        e0 = dem[sr, sc_]
        reg = np.zeros((h, w), bool)
        q = deque([(sr, sc_)]); reg[sr, sc_] = True
        while q and reg.sum() < 40000:
            r, c = q.popleft()
            for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                rr, cc2 = r + dr, c + dc
                if 0 <= rr < h and 0 <= cc2 < w and not reg[rr, cc2] and abs(dem[rr, cc2] - e0) < ltol:
                    reg[rr, cc2] = True; q.append((rr, cc2))
        # Ufersaum: Randpixel mischen bei ~100 m Auflösung Wasser und Land – ein Pixel nahe der Seehöhe dazunehmen
        grown = reg.copy()
        grown[1:, :] |= reg[:-1, :]; grown[:-1, :] |= reg[1:, :]; grown[:, 1:] |= reg[:, :-1]; grown[:, :-1] |= reg[:, 1:]
        reg = reg | (grown & (np.abs(dem - e0) < 4 + ltol))
        area = reg.sum() * (156543.03392 * math.cos(math.radians(la)) / 2 ** Z / 1000) ** 2
        if reg.sum() < 6 or area > 60:
            print(f"See    {name:16s} verworfen (Fläche {area:.1f} km²)"); continue
        lake_mask |= reg
        rings = []
        for ring in mask_outlines(reg):
            pts = simplify_ring([(float(x), float(y)) for x, y in ring], 0.6)
            if len(pts) >= 4:
                rings.append([[r4(to_ll(x, y)[1]), r4(to_ll(x, y)[0])] for x, y in pts])
        if not rings:
            continue
        ys_, xs_ = np.nonzero(reg)
        mid = (xs_.mean() + 0.5, ys_.mean() + 0.5)
        lp = to_ll(*mid)
        lake_feats.append({"type": "Feature", "properties": {"name": name, "lp": [r4(lp[0]), r4(lp[1])]},
                           "geometry": {"type": "Polygon", "coordinates": rings}})
        print(f"See    {name:16s} Modell {e0:.0f} m (amtlich {level}), Fläche {area:5.1f} km², Abstand zum Startpunkt {math.sqrt(dists.min()) * 0.1:.1f} km")
    for ft in ne_lakes["features"]:
        nm = ft["properties"].get("name")
        if nm in R.get("ne_lakes", {}):
            lake_feats.append({"type": "Feature", "properties": {"name": R["ne_lakes"][nm]}, "geometry": round_geom(ft["geometry"])})

    # ---------------------------------------------------------------- Relief-Bild
    stops = R["hypso"]
    sv = np.array([s[0] for s in stops], float)
    sc = np.array([s[1] for s in stops], float)
    rgb = np.stack([np.interp(dem, sv, sc[:, i]) for i in range(3)], -1)
    cell = 156543.03392 * math.cos(math.radians((N_ + S_) / 2)) / 2 ** Z
    gy, gx = np.gradient(dem.astype(float), cell)
    slope = np.arctan(np.hypot(gx, gy) * R.get("relief_exaggeration", 1.8))
    aspect = np.arctan2(-gy, gx)
    az, alt = math.radians(315), math.radians(45)
    shade = np.clip(np.sin(alt) * np.cos(slope) + np.cos(alt) * np.sin(slope) * np.cos(az - aspect), 0, 1)
    rgb = rgb * (0.70 + 0.42 * shade[..., None])
    rgb[lake_mask] = (156, 201, 234)
    mask = rasterize([[to_px(*p[:2]) for p in r] for r in state_rings], w, h)
    grey = np.array([236, 234, 228], float)
    lum = rgb.mean(-1, keepdims=True)
    faded = 0.30 * (0.5 * rgb + 0.5 * lum) + 0.70 * grey
    rgb = np.where(mask[..., None], rgb, faded)
    rgb = np.clip(rgb, 0, 255).astype(np.uint8)
    tmp = os.path.join(C, f"relief-{KEY}.png")
    open(tmp, "wb").write(png_bytes(rgb))
    relief_name = f"{KEY}-relief.jpg"
    out_jpg = os.path.join(ATLAS, "assets", "maps", relief_name)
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

    # große Flüsse aus Natural Earth (optional) als Stopp-Maske
    big = []
    for feat in ne_rivers["features"]:
        nm = feat["properties"].get("name")
        if nm in R.get("big_rivers", {}) and feat["geometry"]:
            for ln in lines_of(feat["geometry"]):
                seg = [(p[0], p[1]) for p in ln if W_ - 0.3 <= p[0] <= E_ + 0.3 and S_ - 0.3 <= p[1] <= N_ + 0.3]
                if len(seg) >= 2:
                    big.append((R["big_rivers"][nm], seg))
    stop = np.zeros((H2, W2), bool)
    sb = max(1, int(round(R.get("big_river_buffer_km", 2.0) * 1000 / (cell * f))))   # Stoppbereich um große Flüsse
    for _, seg in big:
        for (lo1, la1), (lo2, la2) in zip(seg, seg[1:]):
            for t in np.linspace(0, 1, 30):
                r, c = ll2cell(la1 + (la2 - la1) * t, lo1 + (lo2 - lo1) * t)
                if 0 <= r < H2 and 0 <= c < W2:   # Punkte außerhalb überspringen (negative Indizes!)
                    stop[max(0, r - sb):r + sb + 1, max(0, c - sb):c + sb + 1] = True

    river_feats = []
    used = set()  # Zellen bereits gezeichneter Flüsse: Nebenflüsse enden an der Mündung
    for name, la, lo, minkm2, *opt in R.get("rivers", []):
        rank = opt[0] if len(opt) > 0 else 2
        rad = opt[1] if len(opt) > 1 else 7
        r, c = ll2cell(la, lo)
        win_ = acc.reshape(H2, W2)[max(0, r - rad):r + rad + 1, max(0, c - rad):c + rad + 1].copy()
        for i in used:   # Zellen bereits gezeichneter Flüsse ausschließen (z. B. Mündung in den Hauptfluss)
            ir, ic = divmod(i, W2)
            if max(0, r - rad) <= ir <= r + rad and max(0, c - rad) <= ic <= c + rad:
                win_[ir - max(0, r - rad), ic - max(0, c - rad)] = 0
        rr, cc = np.unravel_index(np.argmax(win_), win_.shape)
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
        end = "Kartenrand"
        for _ in range(5000):
            d = downf[cur]
            if d < 0:
                break
            cur = d
            downstream.append(cur)
            if stop.ravel()[cur]:
                end = "großer Fluss"; break
            if cur in used:
                end = "Mündung"; break
        path = list(reversed(upstream)) + downstream
        used.update(path)
        pts = [((i % W2 + 0.5) * f, (i // W2 + 0.5) * f) for i in path]
        arr = np.array(pts)
        if len(arr) > 5:   # glätten (gleitender Mittelwert)
            k = 2
            sm = arr.copy()
            for j in range(k, len(arr) - k):
                sm[j] = arr[j - k:j + k + 1].mean(0)
            arr = sm
        pts = simplify([tuple(p) for p in arr], 0.8)
        coords = [[r4(to_ll(*p)[1]), r4(to_ll(*p)[0])] for p in pts]
        area = acc[start] * cell_km2
        # Beschriftung: an der Stelle des Flusses, die dem Ankerpunkt (oder river_labels) am nächsten liegt
        tla, tlo = R.get("river_labels", {}).get(name, [la, lo])
        lp = min(coords, key=lambda q: km_dist(tla, tlo, q[1], q[0]))
        river_feats.append({"type": "Feature", "properties": {"name": name, "rank": rank, "lp": [lp[1], lp[0]] if R.get("label_at_anchor") else [coords[len(coords) // 2][1], coords[len(coords) // 2][0]]},
                            "geometry": {"type": "LineString", "coordinates": coords}})
        ela, elo = to_ll(((path[-1] % W2) + 0.5) * f, ((path[-1] // W2) + 0.5) * f)
        print(f"Fluss  {name:16s} Punkte {len(coords):4d}  Einzugsgebiet am Ankerpunkt ~{area:6.0f} km², "
              f"flussab {len(downstream)} Schritte bis {end} ({ela:.3f}, {elo:.3f})")

    def nearest_on(seg, la, lo):
        best_, bd = None, 1e9
        for (lo1, la1), (lo2, la2) in zip(seg, seg[1:]):
            for t in np.linspace(0, 1, 20):
                p = (la1 + (la2 - la1) * t, lo1 + (lo2 - lo1) * t)
                d = km_dist(la, lo, *p)
                if d < bd:
                    bd, best_ = d, p
        return [r4(best_[0]), r4(best_[1])]

    for name, seg in big:
        coords = [[r4(lo), r4(la)] for lo, la in seg]
        lps = [nearest_on(seg, *g) for g in R.get("big_labels", {}).get(name, [])]
        river_feats.append({"type": "Feature", "properties": {"name": name, "rank": 3 if name in R.get("big_rank3", []) else 2,
                                                              "lp": lps[0] if lps else None, "lps": lps},
                            "geometry": {"type": "LineString", "coordinates": coords}})
    merged = {}   # gleichnamige Teilstücke zusammenfassen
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
    tol = R.get("peak_tolerance", 150)
    for name, la, lo, ele, *opt in R.get("peaks", []):
        px, py = to_px(lo, la)
        r, c = int(py), int(px)
        rad = opt[0] if opt else R.get("peak_radius", 25)
        win_ = dem[max(0, r - rad):r + rad + 1, max(0, c - rad):c + rad + 1]
        rr, cc = np.unravel_index(np.argmax(win_), win_.shape)
        pla, plo = to_ll(max(0, c - rad) + cc + 0.5, max(0, r - rad) + rr + 0.5)
        dem_e = float(win_.max())
        ok = abs(dem_e - ele) < tol
        print(f"Gipfel {name:16s} amtlich {ele} m, Modell {dem_e:.0f} m, verschoben {km_dist(la, lo, pla, plo):.1f} km {'OK' if ok else 'ABWEICHUNG – weggelassen'}")
        if ok:
            peak_feats.append({"type": "Feature", "properties": {"name": name, "ele": ele},
                               "geometry": {"type": "Point", "coordinates": [r4(plo), r4(pla)]}})

    # ---------------------------------------------------------------- Orte (Schwerpunkt der Gemeindefläche)
    place_feats = []
    gem = {ft["properties"]["name"]: ft for ft in gemeinden["features"] if str(ft["properties"]["iso"]).startswith(ISO)}
    for gname, (label, rank) in R["seats"].items():
        if gname not in gem:
            print(f"Ort    {gname} NICHT GEFUNDEN"); continue
        la, lo = centroid(gem[gname]["geometry"])
        place_feats.append({"type": "Feature", "properties": {"name": label, "rank": rank},
                            "geometry": {"type": "Point", "coordinates": [r4(lo), r4(la)]}})
    for ex in R.get("extra_places", []):
        la, lo = centroid(land[ex["land_iso"]]["geometry"])
        place_feats.append({"type": "Feature", "properties": {"name": ex["name"], "rank": ex["rank"]},
                            "geometry": {"type": "Point", "coordinates": [r4(lo), r4(la)]}})

    # ---------------------------------------------------------------- Bezirke (Farben + Beschriftungspunkt)
    bz = [ft for ft in bezirke["features"] if ft["properties"]["iso"].startswith(ISO)]
    keys = [{(round(p[0], 5), round(p[1], 5)) for r in rings_of(ft["geometry"]) for p in r} for ft in bz]
    colors = []
    for i, ft in enumerate(bz):
        taken = {colors[j] for j in range(i) if len(keys[i] & keys[j]) > 1}
        if R.get("vary_colors"):   # wenige Bezirke: möglichst jede Farbe nur einmal
            colors.append(min((k for k in range(8) if k not in taken), key=lambda k: (colors.count(k), k)))
        else:
            colors.append(next(k for k in range(8) if k not in taken))
    bezirk_feats = []
    for ft, col in zip(bz, colors):
        raw_name = ft["properties"]["name"]
        bezirk_feats.append({"type": "Feature", "properties": {
            "name": R.get("bezirk_names", {}).get(raw_name, raw_name),
            "city": raw_name.endswith("(Stadt)") or raw_name.startswith("Stadt "),   # Statutarstadt (beide Schreibweisen)
            "c": col, "lp": label_point(ft["geometry"])}, "geometry": round_geom(ft["geometry"])})
    print("Bezirke:", len(bezirk_feats), "Farben:", max(colors) + 1)

    # ---------------------------------------------------------------- Kontext: Nachbar-Bundesländer, Beschriftungen
    nachbar_feats = [{"type": "Feature", "properties": {"name": ft["properties"]["name"]}, "geometry": round_geom(ft["geometry"])}
                     for iso, ft in land.items() if iso in R.get("neighbor_states", [])]
    all_rings = [r for ft in land.values() for r in rings_of(ft["geometry"])]
    label_feats = []
    for name, la, lo, where in R.get("context_labels", []):
        rings = all_rings if where == "out" else rings_of(land[where]["geometry"])
        ok = (not point_in_rings(lo, la, rings)) if where == "out" else point_in_rings(lo, la, rings)
        print(f"Beschriftung {name:15s} {'OK' if ok else 'FALSCHE LAGE – weggelassen'}")
        if ok:
            label_feats.append({"type": "Feature", "properties": {"name": name}, "geometry": {"type": "Point", "coordinates": [lo, la]}})
    region_feats = [{"type": "Feature", "properties": {"name": n}, "geometry": {"type": "Point", "coordinates": [lo, la]}}
                    for n, la, lo in R.get("regions", [])]
    land_feat = {"type": "Feature", "properties": {"name": R["name"]}, "geometry": round_geom(state["geometry"])}

    data = {
        "name": R["name"],
        "attribution": ATTRIBUTION,
        "bounds": [[bounds[0][0], bounds[0][1]], [bounds[1][0], bounds[1][1]]],
        "focus": [[r4(min(lats)), r4(min(lons))], [r4(max(lats)), r4(max(lons))]],
        "background": {"src": "assets/maps/" + relief_name, "bounds": bounds, "label": "Relief"},
        "hypso": [[s[0], "#%02x%02x%02x" % tuple(s[1])] for s in stops],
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
    out = os.path.join(ATLAS, "data", KEY + ".js")
    with open(out, "w", encoding="utf-8") as fh:
        fh.write(f"/* Kartendaten {R['name']} – erzeugt mit tools/build_region_data.py und tools/regions/{KEY}.json. Quellen siehe dort. */\n")
        fh.write(f"window.ATLAS_DATA = window.ATLAS_DATA || {{}};\nwindow.ATLAS_DATA[{json.dumps(KEY)}] = ")
        json.dump(data, fh, ensure_ascii=False, separators=(",", ":"))
        fh.write(";\n")
    print("Daten:", os.path.getsize(out) // 1024, "KB")
    write_thumbs(data, KEY)
    register_dataset(KEY, R["name"])


def register_dataset(key, name):
    """Trägt den Datensatz in data/index.js ein (Liste für den Editor)."""
    path = os.path.join(ATLAS, "data", "index.js")
    items = []
    if os.path.exists(path):
        txt = open(path, encoding="utf-8").read()
        items = json.loads(txt.split("=", 1)[1].strip().rstrip(";"))
    items = [i for i in items if i["key"] != key] + [{"key": key, "name": name}]
    items.sort(key=lambda i: i["name"])
    with open(path, "w", encoding="utf-8") as fh:
        fh.write("/* Mitgelieferte Kartendaten (data/<key>.js) – wird von tools/build_region_data.py gepflegt. */\n")
        fh.write("window.ATLAS_DATASETS = " + json.dumps(items, ensure_ascii=False, indent=2) + ";\n")


def write_thumbs(data, key):
    """Kleine Vorschaubilder (SVG) für die politische und die stumme Karte."""
    (s, w), (n, e) = data["focus"]
    k = math.cos(math.radians((s + n) / 2))
    W, H = 300, 200
    sc = min((W - 16) / ((e - w) * k), (H - 16) / (n - s))
    ox = (W - (e - w) * k * sc) / 2
    oy = (H - (n - s) * sc) / 2

    def P(c):
        return f"{ox + (c[0] - w) * k * sc:.1f},{oy + (n - c[1]) * sc:.1f}"

    pal = ["#f3d9a4", "#cfe5b4", "#f2c4c0", "#cbd8f0", "#e7d2ee", "#f6e7a2", "#bfe3e0", "#f0cfb0"]
    L_ = data["layers"]
    for kind in ("politisch", "stumm"):
        out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}"><rect width="{W}" height="{H}" fill="#eceae4"/>']
        for f in L_["bezirke"]["data"]["features"]:
            fill = ("#ffffff" if f["properties"]["city"] else pal[f["properties"]["c"] % len(pal)]) if kind == "politisch" else "#f7f5ef"
            d = " ".join("M" + " L".join(P(c) for c in r) + "Z" for r in rings_of(f["geometry"]))
            out.append(f'<path d="{d}" fill="{fill}" stroke="#8a8f96" stroke-width="{0.6 if kind == "politisch" else 0}"/>')
        for f in L_["seen"]["data"]["features"]:
            d = " ".join("M" + " L".join(P(c) for c in r) + "Z" for r in rings_of(f["geometry"]))
            out.append(f'<path d="{d}" fill="#9cc9ea"/>')
        for f in L_["fluesse"]["data"]["features"]:
            for ln in lines_of(f["geometry"]):
                out.append(f'<polyline points="{" ".join(P(c) for c in ln)}" fill="none" stroke="#2f74b5" stroke-width="{1.4 if f["properties"]["rank"] >= 3 else 0.8}"/>')
        for f in L_["land"]["data"]["features"]:
            d = " ".join("M" + " L".join(P(c) for c in r) + "Z" for r in rings_of(f["geometry"]))
            out.append(f'<path d="{d}" fill="none" stroke="#7d1f24" stroke-width="1.6"/>')
        for f in L_["orte"]["data"]["features"]:
            if f["properties"]["rank"] >= 2:
                x, y = P(f["geometry"]["coordinates"]).split(",")
                out.append(f'<circle cx="{x}" cy="{y}" r="{2.6 if f["properties"]["rank"] >= 3 else 1.7}" fill="#222"/>')
        out.append("</svg>")
        with open(os.path.join(ATLAS, "assets", "maps", f"{key}-thumb-{kind}.svg"), "w", encoding="utf-8") as fh:
            fh.write("".join(out))


if __name__ == "__main__":
    main()
