"""
Generate Telvara location names and metadata for all 1329 geohash6 cells.
Run standalone to regenerate locations.json, or import build_locations().
"""
import hashlib
import json
import os
import sys

import pandas as pd
import pygeohash as pgh

# ---------------------------------------------------------------------------
# Region assignment
# ---------------------------------------------------------------------------
LAT_MID = -5.3613
LNG_MID = 90.7800


def assign_region(lat: float, lng: float) -> str:
    dist_from_center = ((lat - LAT_MID) ** 2 + ((lng - LNG_MID) * 2.5) ** 2) ** 0.5
    if dist_from_center < 0.04:
        return "Veramid"
    if lat > LAT_MID and lng < LNG_MID:
        return "Norvel"
    if lat > LAT_MID and lng >= LNG_MID:
        return "Santhara"
    if lat <= LAT_MID and lng < LNG_MID:
        return "Pruvan"
    return "Mirenkov"


# ---------------------------------------------------------------------------
# Name generation
# ---------------------------------------------------------------------------
PREFIXES = [
    "Ara", "Bel", "Cal", "Dar", "Era", "Fel", "Gor", "Hav", "Iru", "Jal",
    "Kel", "Lor", "Mir", "Nov", "Osa", "Pru", "Riv", "Sol", "Tal", "Ura",
    "Vel", "Wha", "Xal", "Yor", "Zan", "Cha", "Dra", "Eth", "Fir", "Gle",
    "Hol", "Ivy", "Jun", "Kar", "Lun",
]  # 35 items

SUFFIXES = [
    "ia", "ova", "eth", "ara", "ide", "oma", "uri", "ela", "ane",
    "iko", "uma", "ath", "ern", "est", "iri", "enu", "ala", "ore",
    "ven", "sar", "mor", "kel", "dim", "pur", "wyn",
]  # 25 items


def stable_hash(s: str) -> int:
    return int(hashlib.md5(s.encode()).hexdigest()[:8], 16)


def raw_name(gh: str) -> str:
    h = stable_hash(gh)
    return PREFIXES[h % 35] + SUFFIXES[(h >> 8) % 25]


def build_locations(geohashes) -> list[dict]:
    """Returns ordered list of location dicts; order is the canonical index used everywhere."""
    used: dict[str, int] = {}
    locations = []
    for idx, gh in enumerate(sorted(geohashes)):
        lat, lng = pgh.decode(gh)
        rn = raw_name(gh)
        if rn not in used:
            used[rn] = 1
            name = rn
        else:
            used[rn] += 1
            name = f"{rn} {used[rn]}"
        slug = name.lower().replace(" ", "-")
        locations.append({
            "idx": idx,
            "geohash6": gh,
            "name": name,
            "slug": slug,
            "region": assign_region(lat, lng),
            "lat": round(lat, 6),
            "lng": round(lng, 6),
        })
    return locations


# ---------------------------------------------------------------------------
# Standalone execution
# ---------------------------------------------------------------------------
if __name__ == "__main__":
    data_path = os.path.join(os.path.dirname(__file__), "data", "training.csv")
    if not os.path.exists(data_path):
        print(f"ERROR: training.csv not found at {data_path}", file=sys.stderr)
        sys.exit(1)

    print("Loading geohashes from training.csv …")
    df = pd.read_csv(data_path, usecols=["geohash6"])
    geohashes = df["geohash6"].unique().tolist()
    print(f"  Found {len(geohashes)} unique geohash6 values")

    locations = build_locations(geohashes)
    print(f"  Built {len(locations)} location entries")

    out_path = os.path.join(os.path.dirname(__file__), "artifacts", "locations.json")
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "w") as f:
        json.dump(locations, f, indent=2)
    print(f"  Saved → {out_path}")

    # Copy to web/public/
    web_path = os.path.join(os.path.dirname(__file__), "..", "web", "public", "locations.json")
    os.makedirs(os.path.dirname(web_path), exist_ok=True)
    with open(web_path, "w") as f:
        json.dump(locations, f, indent=2)
    print(f"  Copied → {web_path}")

    # Quick sanity checks
    names = [loc["name"] for loc in locations]
    slugs = [loc["slug"] for loc in locations]
    assert len(set(names)) == len(names), "Duplicate names detected!"
    assert len(set(slugs)) == len(slugs), "Duplicate slugs detected!"
    print(f"\nSample: {locations[0]}")
    regions = {}
    for loc in locations:
        regions[loc["region"]] = regions.get(loc["region"], 0) + 1
    print("Region distribution:", regions)
