"""
Generate the static geography for the Telvara map.

Inputs:  web/public/locations.json   (1,329 geohash6 cells with stored centers)
Outputs: web/public/telvara-cells.geojson    exact geohash6 cell polygons (traffic overlay)
         web/public/telvara-basemap.geojson  island, shallows, streets, parks, buildings, labels

Design notes
- Cell polygons are decoded from each geohash, so they tile the grid exactly.
  Each cell is drawn at its exact footprint, so neighbouring cells tile without overlap.
- The island outline is traced from the union of cell footprints, holes filled,
  then smoothed. Telvara is a fictional country, so streets, parks and buildings
  are generated deterministically inside the island. Nothing here is real-world data.
- Stdlib only. Re-run with:  python3 scripts/generate_basemap.py   (from web/)
"""

import json
import math
import os
import random
from collections import defaultdict, deque

HERE = os.path.dirname(os.path.abspath(__file__))
PUBLIC = os.path.join(HERE, "..", "public")
LOCATIONS_PATH = os.path.join(PUBLIC, "locations.json")
CELLS_OUT = os.path.join(PUBLIC, "telvara-cells.geojson")
BASEMAP_OUT = os.path.join(PUBLIC, "telvara-basemap.geojson")

BASE32 = "0123456789bcdefghjkmnpqrstuvwxyz"
# geohash6 = 30 bits: 15 for longitude, 15 for latitude
DLAT = 180.0 / 2 ** 15   # 0.0054931640625
DLNG = 360.0 / 2 ** 15   # 0.010986328125
PRIMARY_EVERY = 4        # every Nth lattice line is an arterial road
PARK_PROB = 0.12


def decode_bbox(gh: str):
    """Return (lat_min, lat_max, lng_min, lng_max) for a geohash."""
    lat = [-90.0, 90.0]
    lng = [-180.0, 180.0]
    even = True
    for ch in gh:
        v = BASE32.index(ch)
        for b in range(4, -1, -1):
            bit = (v >> b) & 1
            rng = lng if even else lat
            mid = (rng[0] + rng[1]) / 2
            if bit:
                rng[0] = mid
            else:
                rng[1] = mid
            even = not even
    return lat[0], lat[1], lng[0], lng[1]


def r6(x: float) -> float:
    return round(x, 5)


# ---------------------------------------------------------------------------
# Load + build cell grid
# ---------------------------------------------------------------------------
def load_cells():
    with open(LOCATIONS_PATH) as f:
        locs = json.load(f)

    cells = []
    worst = 0.0
    for loc in locs:
        lat0, lat1, lng0, lng1 = decode_bbox(loc["geohash6"])
        worst = max(worst, abs((lat0 + lat1) / 2 - loc["lat"]), abs((lng0 + lng1) / 2 - loc["lng"]))
        # Integer lattice indices for the cell (exact because geohash cells tile the grid)
        i = round((lat0 + 90.0) / DLAT)
        j = round((lng0 + 180.0) / DLNG)
        cells.append({"idx": loc["idx"], "geohash6": loc["geohash6"], "i": i, "j": j,
                      "lat0": lat0, "lat1": lat1, "lng0": lng0, "lng1": lng1,
                      "region": loc["region"], "name": loc["name"]})
    assert worst < 1e-5, f"stored coordinates are not geohash centers (max err {worst})"
    return locs, cells, worst


# ---------------------------------------------------------------------------
# Mask utilities
# ---------------------------------------------------------------------------
def fill_holes(filled: set) -> set:
    """Fill unfilled cells that are not reachable from outside the footprint."""
    i_min = min(i for i, _ in filled) - 1
    i_max = max(i for i, _ in filled) + 1
    j_min = min(j for _, j in filled) - 1
    j_max = max(j for _, j in filled) + 1
    outside = set()
    q = deque([(i_min, j_min)])
    outside.add((i_min, j_min))
    while q:
        i, j = q.popleft()
        for di, dj in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ni, nj = i + di, j + dj
            if not (i_min <= ni <= i_max and j_min <= nj <= j_max):
                continue
            if (ni, nj) in filled or (ni, nj) in outside:
                continue
            outside.add((ni, nj))
            q.append((ni, nj))
    full = set(filled)
    for i in range(i_min, i_max + 1):
        for j in range(j_min, j_max + 1):
            if (i, j) not in outside:
                full.add((i, j))
    return full


def dilate(mask: set) -> set:
    out = set(mask)
    for i, j in mask:
        for di in (-1, 0, 1):
            for dj in (-1, 0, 1):
                out.add((i + di, j + dj))
    return out


def trace_outline(mask: set):
    """
    Trace boundary loops of a cell mask. Returns list of rings as lists of
    (lng, lat). Edges are oriented so the interior is on the left (CCW outer rings).
    """
    nxt = defaultdict(list)  # vertex -> outgoing vertices
    for (i, j) in mask:
        # lattice vertex coords: x = j (lng index), y = i (lat index)
        if (i - 1, j) not in mask:  # bottom edge, interior above
            nxt[(j, i)].append((j + 1, i))
        if (i, j + 1) not in mask:  # right edge, interior left (-x)
            nxt[(j + 1, i)].append((j + 1, i + 1))
        if (i + 1, j) not in mask:  # top edge, interior below
            nxt[(j + 1, i + 1)].append((j, i + 1))
        if (i, j - 1) not in mask:  # left edge, interior right
            nxt[(j, i + 1)].append((j, i))

    rings = []
    while nxt:
        start = next(iter(nxt))
        ring = [start]
        cur = start
        while True:
            outs = nxt.get(cur)
            if not outs:
                break
            nb = outs.pop()
            if not outs:
                del nxt[cur]
            cur = nb
            if cur == start:
                break
            ring.append(cur)
        if len(ring) >= 3:
            rings.append(ring)
    coords = []
    for ring in rings:
        pts = [(-180.0 + x * DLNG, -90.0 + y * DLAT) for (x, y) in ring]
        pts.append(pts[0])
        coords.append(pts)
    return coords


def chaikin(ring, iterations=3):
    pts = ring[:-1]  # drop closing point
    for _ in range(iterations):
        new = []
        n = len(pts)
        for k in range(n):
            p = pts[k]
            q = pts[(k + 1) % n]
            new.append((0.75 * p[0] + 0.25 * q[0], 0.75 * p[1] + 0.25 * q[1]))
            new.append((0.25 * p[0] + 0.75 * q[0], 0.25 * p[1] + 0.75 * q[1]))
        pts = new
    pts.append(pts[0])
    return pts


def inside_ring(point, ring):
    """Ray casting for a closed ring of (lng, lat) points. Used to test island holes."""
    x, y = point
    c = False
    for k in range(len(ring) - 1):
        x1, y1 = ring[k]
        x2, y2 = ring[k + 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c


def ring_area(ring):
    a = 0.0
    for k in range(len(ring) - 1):
        a += ring[k][0] * ring[k + 1][1] - ring[k + 1][0] * ring[k][1]
    return a / 2


# ---------------------------------------------------------------------------
# Geometry builders
# ---------------------------------------------------------------------------
def rect(lng0, lat0, lng1, lat1):
    return [[r6(lng0), r6(lat0)], [r6(lng1), r6(lat0)], [r6(lng1), r6(lat1)],
            [r6(lng0), r6(lat1)], [r6(lng0), r6(lat0)]]


def build_cells_fc(cells):
    feats = []
    for c in cells:
        ring = rect(c["lng0"], c["lat0"], c["lng1"], c["lat1"])
        feats.append({
            "type": "Feature",
            "properties": {"idx": c["idx"]},
            "geometry": {"type": "Polygon", "coordinates": [ring]},
        })
    return {"type": "FeatureCollection", "features": feats}


def build_basemap(cells, filled):
    feats = []

    # --- island outline + shallows -----------------------------------------
    def to_multipolygon(rings):
        polys = []
        for ring in rings:
            smooth = chaikin(ring, 3)
            polys.append([[[r6(x), r6(y)] for x, y in smooth]])
        return polys

    island_rings = [r for r in trace_outline(filled) if ring_area(r) > 0]
    feats.append({"type": "Feature", "properties": {"kind": "island"},
                  "geometry": {"type": "MultiPolygon", "coordinates": to_multipolygon(island_rings)}})

    # Shallows = a one-cell margin around the island, with the island as a hole, so the
    # shallows never sit underneath land.
    shallow_outer = [r for r in trace_outline(dilate(filled)) if ring_area(r) > 0]
    shallow_polys = []
    for outer in shallow_outer:
        # GeoJSON Polygon = [outer_ring, hole_ring, ...]
        polygon = [[[r6(x), r6(y)] for x, y in chaikin(outer, 3)]]
        for inner in island_rings:
            if inside_ring(inner[0], outer):
                polygon.append([[r6(x), r6(y)] for x, y in chaikin(inner, 3)])
        shallow_polys.append(polygon)
    feats.append({"type": "Feature", "properties": {"kind": "shallows"},
                  "geometry": {"type": "MultiPolygon", "coordinates": shallow_polys}})

    # --- streets ------------------------------------------------------------
    local_segs, primary_segs, secondary_segs = [], [], []
    land = set(filled)

    for (i, j) in land:
        lat0 = -90.0 + i * DLAT
        lat1 = lat0 + DLAT
        lng0 = -180.0 + j * DLNG
        lng1 = lng0 + DLNG
        rng = random.Random(f"street-{i}-{j}")
        latm = (lat0 + lat1) / 2
        lngm = (lng0 + lng1) / 2

        # Local streets: mid-lines per block, a few randomly omitted for an organic grid
        if rng.random() > 0.2:
            local_segs.append([[lng0, latm], [lng1, latm]])
        if rng.random() > 0.2:
            local_segs.append([[lngm, lat0], [lngm, lat1]])

        # Secondary streets: shared cell edges between two land cells (emit bottom/left once)
        if (i - 1, j) in land and rng.random() > 0.1:
            secondary_segs.append([[lng0, lat0], [lng1, lat0]])
        if (i, j - 1) in land and rng.random() > 0.1:
            secondary_segs.append([[lng0, lat0], [lng0, lat1]])

        # Primary arterials on every PRIMARY_EVERY-th lattice line
        if i % PRIMARY_EVERY == 0:
            primary_segs.append([[lng0, lat0], [lng1, lat0]])
        if j % PRIMARY_EVERY == 0:
            primary_segs.append([[lng0, lat0], [lng0, lat1]])

    for cls, segs in (("local", local_segs), ("secondary", secondary_segs), ("primary", primary_segs)):
        if not segs:
            continue
        feats.append({"type": "Feature", "properties": {"kind": "road", "class": cls},
                      "geometry": {"type": "MultiLineString",
                                   "coordinates": [[[r6(x), r6(y)] for x, y in s] for s in segs]}})

    # --- parks & buildings (per block quadrant) --------------------------------
    park_polys, building_polys = [], []
    region_of = {(c["i"], c["j"]): c["region"] for c in cells}

    for (i, j) in sorted(land):
        lat0 = -90.0 + i * DLAT
        lng0 = -180.0 + j * DLNG
        rng = random.Random(f"block-{i}-{j}")
        region = region_of.get((i, j), "Veramid")
        is_centre = region == "Veramid"

        if not is_centre and rng.random() < PARK_PROB:
            # green space: an inset block
            park_polys.append(rect(lng0 + DLNG * 0.14, lat0 + DLAT * 0.14,
                                   lng0 + DLNG * 0.86, lat0 + DLAT * 0.86))
            continue

        p_build = 0.85 if is_centre else 0.55
        quads = [(0.10, 0.10), (0.56, 0.10), (0.10, 0.56), (0.56, 0.56)]
        for qx, qy in quads:
            if rng.random() > p_build:
                continue
            n = 2 if is_centre and rng.random() < 0.5 else 1
            for _ in range(n):
                w = DLNG * rng.uniform(0.14, 0.30)
                h = DLAT * rng.uniform(0.18, 0.34)
                x0 = lng0 + DLNG * (qx + rng.uniform(0.0, 0.12))
                y0 = lat0 + DLAT * (qy + rng.uniform(0.0, 0.10))
                building_polys.append(rect(x0, y0, x0 + w, y0 + h))

    if park_polys:
        feats.append({"type": "Feature", "properties": {"kind": "park"},
                      "geometry": {"type": "MultiPolygon",
                                   "coordinates": [[p] for p in park_polys]}})
    if building_polys:
        feats.append({"type": "Feature", "properties": {"kind": "building"},
                      "geometry": {"type": "MultiPolygon",
                                   "coordinates": [[p] for p in building_polys]}})

    # --- labels -------------------------------------------------------------
    by_region = defaultdict(list)
    for c in cells:
        by_region[c["region"]].append(((c["lat0"] + c["lat1"]) / 2, (c["lng0"] + c["lng1"]) / 2))
    for region, pts in by_region.items():
        lat = sum(p[0] for p in pts) / len(pts)
        lng = sum(p[1] for p in pts) / len(pts)
        feats.append({"type": "Feature",
                      "properties": {"kind": "label", "name": region.upper() if region != "Veramid" else "VERAMID",
                                     "role": "capital" if region == "Veramid" else "region"},
                      "geometry": {"type": "Point", "coordinates": [r6(lng), r6(lat)]}})

    all_pts = [p for pts in by_region.values() for p in pts]
    clat = sum(p[0] for p in all_pts) / len(all_pts)
    clng = sum(p[1] for p in all_pts) / len(all_pts)
    feats.append({"type": "Feature",
                  "properties": {"kind": "label", "name": "REPUBLIC OF TELVARA", "role": "country"},
                  "geometry": {"type": "Point", "coordinates": [r6(clng), r6(clat)]}})

    return {"type": "FeatureCollection", "features": feats,
            "metadata": {"generator": "web/scripts/generate_basemap.py",
                         "note": "Fictional geography. Not real-world data."}}


def main():
    locs, cells, worst = load_cells()
    filled_raw = {(c["i"], c["j"]) for c in cells}
    filled = fill_holes(filled_raw)

    cells_fc = build_cells_fc(cells)
    basemap_fc = build_basemap(cells, filled)

    with open(CELLS_OUT, "w") as f:
        json.dump(cells_fc, f, separators=(",", ":"))
    with open(BASEMAP_OUT, "w") as f:
        json.dump(basemap_fc, f, separators=(",", ":"))

    kinds = defaultdict(int)
    for ft in basemap_fc["features"]:
        kinds[ft["properties"]["kind"]] += 1
    print(f"cells: {len(cells_fc['features'])}  (max centre error vs locations.json: {worst:.2e})")
    print(f"island cells: {len(filled_raw)} traffic + {len(filled) - len(filled_raw)} filled gap cells")
    print("basemap features:", dict(kinds))
    print("wrote", os.path.relpath(CELLS_OUT), os.path.getsize(CELLS_OUT) // 1024, "KB")
    print("wrote", os.path.relpath(BASEMAP_OUT), os.path.getsize(BASEMAP_OUT) // 1024, "KB")


if __name__ == "__main__":
    main()
