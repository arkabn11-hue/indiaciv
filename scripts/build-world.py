#!/usr/bin/env python3
"""Build data/world.json (and optional simplified state boundaries):
India Albers equal-area hex grid covering all 28 States and 8 Union Territories.

Uses Natural Earth 10m Admin-1 (states/UTs), 50m Admin-0 (neighboring countries),
10m Rivers, and 50m Lakes when present under data/geo/ (or downloads them if missing).

Usage:
  python3 scripts/build-world.py
  python3 scripts/build-world.py --geo data/geo --no-fetch
"""

from __future__ import annotations

import argparse
import json
import math
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "world.json"
STATES_JSON = ROOT / "data" / "states.json"
CITIES_JSON = ROOT / "data" / "cities.json"
GEO = ROOT / "data" / "geo"

R_EARTH_KM = 6371.0088
HEX_RADIUS_KM = 18.0
MARGIN_KM = 180.0
WATER, FOREIGN = -1, -2
LAND, OCEAN, COAST, LAKE = 0, 1, 2, 3
FLAT, HILLS, MOUNTAINS, PEAKS = 0, 1, 2, 3

# India Albers equal-area conic parameters (centered on IST 82.5°E)
LAT1, LAT2, LAT0, LON0 = 12.5, 30.5, 22.0, 82.5

# ISO 3166-2:IN order used as owner indices 0..35 (28 States + 8 UTs)
STATES = [
    ("IN-AP", "AP", "Andhra Pradesh", "state", "south"),
    ("IN-AR", "AR", "Arunachal Pradesh", "state", "northeast"),
    ("IN-AS", "AS", "Assam", "state", "northeast"),
    ("IN-BR", "BR", "Bihar", "state", "east"),
    ("IN-CT", "CT", "Chhattisgarh", "state", "central"),
    ("IN-GA", "GA", "Goa", "state", "south"),
    ("IN-GJ", "GJ", "Gujarat", "state", "west"),
    ("IN-HR", "HR", "Haryana", "state", "north"),
    ("IN-HP", "HP", "Himachal Pradesh", "state", "north"),
    ("IN-JH", "JH", "Jharkhand", "state", "east"),
    ("IN-KA", "KA", "Karnataka", "state", "south"),
    ("IN-KL", "KL", "Kerala", "state", "south"),
    ("IN-MP", "MP", "Madhya Pradesh", "state", "central"),
    ("IN-MH", "MH", "Maharashtra", "state", "west"),
    ("IN-MN", "MN", "Manipur", "state", "northeast"),
    ("IN-ML", "ML", "Meghalaya", "state", "northeast"),
    ("IN-MZ", "MZ", "Mizoram", "state", "northeast"),
    ("IN-NL", "NL", "Nagaland", "state", "northeast"),
    ("IN-OR", "OR", "Odisha", "state", "east"),
    ("IN-PB", "PB", "Punjab", "state", "north"),
    ("IN-RJ", "RJ", "Rajasthan", "state", "west"),
    ("IN-SK", "SK", "Sikkim", "state", "northeast"),
    ("IN-TN", "TN", "Tamil Nadu", "state", "south"),
    ("IN-TG", "TG", "Telangana", "state", "south"),
    ("IN-TR", "TR", "Tripura", "state", "northeast"),
    ("IN-UP", "UP", "Uttar Pradesh", "state", "north"),
    ("IN-UT", "UT", "Uttarakhand", "state", "north"),
    ("IN-WB", "WB", "West Bengal", "state", "east"),
    ("IN-AN", "AN", "Andaman and Nicobar Islands", "ut", "islands"),
    ("IN-CH", "CH", "Chandigarh", "ut", "north"),
    ("IN-DN", "DN", "Dadra and Nagar Haveli and Daman and Diu", "ut", "west"),
    ("IN-DL", "DL", "Delhi", "ut", "north"),
    ("IN-JK", "JK", "Jammu and Kashmir", "ut", "north"),
    ("IN-LA", "LA", "Ladakh", "ut", "north"),
    ("IN-LD", "LD", "Lakshadweep", "ut", "islands"),
    ("IN-PY", "PY", "Puducherry", "ut", "south"),
]
CODE_TO_IDX = {s[0]: i for i, s in enumerate(STATES)}

NE_NAME_MAP = {
    "Andhra Pradesh": "IN-AP", "Arunachal Pradesh": "IN-AR", "Assam": "IN-AS", "Bihar": "IN-BR",
    "Chhattisgarh": "IN-CT", "Goa": "IN-GA", "Gujarat": "IN-GJ", "Haryana": "IN-HR",
    "Himachal Pradesh": "IN-HP", "Jharkhand": "IN-JH", "Karnataka": "IN-KA", "Kerala": "IN-KL",
    "Madhya Pradesh": "IN-MP", "Maharashtra": "IN-MH", "Manipur": "IN-MN", "Meghalaya": "IN-ML",
    "Mizoram": "IN-MZ", "Nagaland": "IN-NL", "Odisha": "IN-OR", "Orissa": "IN-OR", "Punjab": "IN-PB",
    "Rajasthan": "IN-RJ", "Sikkim": "IN-SK", "Tamil Nadu": "IN-TN", "Telangana": "IN-TG",
    "Tripura": "IN-TR", "Uttar Pradesh": "IN-UP", "Uttarakhand": "IN-UT", "West Bengal": "IN-WB",
    "Andaman and Nicobar": "IN-AN", "Andaman & Nicobar Islands": "IN-AN",
    "Chandigarh": "IN-CH", "Dadra and Nagar Haveli": "IN-DN", "Daman and Diu": "IN-DN",
    "Dadra and Nagar Haveli and Daman and Diu": "IN-DN",
    "NCT of Delhi": "IN-DL", "Delhi": "IN-DL", "Jammu and Kashmir": "IN-JK",
    "Ladakh": "IN-LA", "Lakshadweep": "IN-LD", "Puducherry": "IN-PY", "Pondicherry": "IN-PY",
}

# Tight single-cell seed points for micro-UTs / enclaves / tiny atolls so every state/UT owns >= 1 hex
# without artificially expanding mainland coastlines into the ocean.
SEED_POINTS = {
    "IN-DL": [(28.6139, 77.2090)],
    "IN-CH": [(30.7333, 76.7794)],
    "IN-DN": [(20.2600, 73.0100), (20.4100, 72.8500)],  # Silvassa & Daman
    "IN-PY": [(11.9416, 79.8083)],  # Puducherry main enclave
    "IN-LD": [(10.5667, 72.6417), (8.2800, 73.0500), (11.1200, 72.7300)],  # Kavaratti, Minicoy, Amini
    "IN-AN": [(11.6234, 92.7265), (13.2500, 92.9500), (9.1700, 92.8200), (7.0200, 93.8000)],
    "IN-GA": [(15.4909, 73.8278)],
    "IN-SK": [(27.3389, 88.6065)],
}


class Albers:
    def __init__(self, lat1=LAT1, lat2=LAT2, lat0=LAT0, lon0=LON0):
        p1, p2, p0 = map(math.radians, (lat1, lat2, lat0))
        self.lon0 = math.radians(lon0)
        self.n = (math.sin(p1) + math.sin(p2)) / 2
        self.c = math.cos(p1) ** 2 + 2 * self.n * math.sin(p1)
        self.rho0 = R_EARTH_KM * math.sqrt(self.c - 2 * self.n * math.sin(p0)) / self.n

    def __call__(self, lon: float, lat: float) -> tuple[float, float]:
        rho = R_EARTH_KM * math.sqrt(self.c - 2 * self.n * math.sin(math.radians(lat))) / self.n
        theta = self.n * (math.radians(lon) - self.lon0)
        return rho * math.sin(theta), self.rho0 - rho * MathCos(theta) if False else (rho * math.sin(theta), self.rho0 - rho * math.cos(theta))[1]


class AlbersFixed:
    def __init__(self, lat1=LAT1, lat2=LAT2, lat0=LAT0, lon0=LON0):
        p1, p2, p0 = map(math.radians, (lat1, lat2, lat0))
        self.lon0 = math.radians(lon0)
        self.n = (math.sin(p1) + math.sin(p2)) / 2
        self.c = math.cos(p1) ** 2 + 2 * self.n * math.sin(p1)
        self.rho0 = R_EARTH_KM * math.sqrt(self.c - 2 * self.n * math.sin(p0)) / self.n

    def __call__(self, lon: float, lat: float) -> tuple[float, float]:
        rho = R_EARTH_KM * math.sqrt(self.c - 2 * self.n * math.sin(math.radians(lat))) / self.n
        theta = self.n * (math.radians(lon) - self.lon0)
        return rho * math.sin(theta), self.rho0 - rho * math.cos(theta)

    def inverse(self, x: float, y: float) -> tuple[float, float]:
        dy = self.rho0 - y
        rho = math.hypot(x, dy)
        theta = math.atan2(x, dy)
        s = (self.c - (rho * self.n / R_EARTH_KM) ** 2) / (2 * self.n)
        return math.degrees(self.lon0 + theta / self.n), math.degrees(math.asin(max(-1.0, min(1.0, s))))


class MapProjection:
    def __init__(self, min_x, max_y, margin=MARGIN_KM, albers=None):
        self.min_x = min_x
        self.max_y = max_y
        self.margin = margin
        self._albers = albers or AlbersFixed()

    def __call__(self, lon: float, lat: float) -> tuple[float, float]:
        x, y = self._albers(lon, lat)
        return x - self.min_x + self.margin, self.max_y - y + self.margin

    def inverse(self, x: float, y: float) -> tuple[float, float]:
        return self._albers.inverse(x + self.min_x - self.margin, self.max_y + self.margin - y)

    def to_dict(self) -> dict:
        a = self._albers
        return {
            "type": "albers",
            "lat1": LAT1, "lat2": LAT2, "lat0": LAT0, "lon0": LON0,
            "min_x": self.min_x, "max_y": self.max_y, "margin": self.margin,
            "n": a.n, "c": a.c, "rho0": a.rho0,
        }


SQRT3 = math.sqrt(3)


class HexGrid:
    def __init__(self, radius: float, cols: int, rows: int):
        self.radius = radius
        self.cols = cols
        self.rows = rows

    @classmethod
    def covering(cls, width: float, height: float, radius: float) -> "HexGrid":
        return cls(radius, math.ceil(width / (SQRT3 * radius)) + 1, math.ceil(height / (1.5 * radius)) + 1)

    @property
    def size(self) -> int:
        return self.cols * self.rows

    def center(self, col: int, row: int) -> tuple[float, float]:
        return SQRT3 * self.radius * (col + 0.5 * (row & 1)), 1.5 * self.radius * row

    def cell_at(self, x: float, y: float) -> int:
        q = (SQRT3 / 3 * x - y / 3) / self.radius
        r = (2 / 3 * y) / self.radius
        cx, cz = q, r
        cy = -cx - cz
        rx, ry, rz = math.floor(cx + 0.5), math.floor(cy + 0.5), math.floor(cz + 0.5)
        dx, dy, dz = abs(rx - cx), abs(ry - cy), abs(rz - cz)
        if dx > dy and dx > dz:
            rx = -ry - rz
        elif dy <= dz:
            rz = -rx - ry
        row = rz
        col = rx + (row - (row & 1)) // 2
        if 0 <= col < self.cols and 0 <= row < self.rows:
            return row * self.cols + col
        return -1

    def neighbours(self, index: int) -> list[int]:
        col, row = index % self.cols, index // self.cols
        offs = (
            ((1, 0), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1)),
            ((1, 0), (1, 1), (0, 1), (-1, 0), (0, -1), (1, -1)),
        )[row & 1]
        out = []
        for dc, dr in offs:
            c, r = col + dc, row + dr
            if 0 <= c < self.cols and 0 <= r < self.rows:
                out.append(r * self.cols + c)
        return out

    def to_dict(self) -> dict:
        return {"radius": self.radius, "cols": self.cols, "rows": self.rows}


def ring_contains(ring, x: float, y: float) -> bool:
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i]
        xj, yj = ring[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi + 1e-15) + xi:
            inside = not inside
        j = i
    return inside


class Shape:
    def __init__(self, rings):
        self.rings = [r for r in rings if len(r) >= 3]
        xs = [p[0] for r in self.rings for p in r] or [0]
        ys = [p[1] for r in self.rings for p in r] or [0]
        self.bbox = (min(xs), min(ys), max(xs), max(ys))

    def contains(self, x: float, y: float) -> bool:
        x0, y0, x1, y1 = self.bbox
        if x < x0 or x > x1 or y < y0 or y > y1:
            return False
        inside = False
        for r in self.rings:
            if ring_contains(r, x, y):
                inside = not inside
        return inside


class ShapeIndex:
    def __init__(self, shapes, cell_km: float = 80.0):
        self.shapes = shapes
        self.cell = cell_km
        self.buckets = defaultdict(list)
        for k, s in enumerate(shapes):
            x0, y0, x1, y1 = s.bbox
            for gx in range(int(x0 // cell_km), int(x1 // cell_km) + 1):
                for gy in range(int(y0 // cell_km), int(y1 // cell_km) + 1):
                    self.buckets[(gx, gy)].append(k)

    def locate(self, x: float, y: float) -> int:
        for k in self.buckets.get((int(x // self.cell), int(y // self.cell)), ()):
            if self.shapes[k].contains(x, y):
                return k
        return -1


def geojson_rings(geom):
    t, c = geom["type"], geom["coordinates"]
    polys = [c] if t == "Polygon" else c if t == "MultiPolygon" else []
    return [[(float(x), float(y)) for x, y, *_ in ring] for poly in polys for ring in poly]


def geojson_lines(geom):
    t, c = geom["type"], geom["coordinates"]
    lines = [c] if t == "LineString" else c if t == "MultiLineString" else []
    return [[(float(x), float(y)) for x, y, *_ in line] for line in lines]


def download(url: str, dest: Path, allow_fetch: bool = True) -> Path | None:
    if dest.exists() and dest.stat().st_size > 1000:
        return dest
    if not allow_fetch:
        return None
    dest.parent.mkdir(parents=True, exist_ok=True)
    print(f"Downloading {url}")
    req = urllib.request.Request(url, headers={"User-Agent": "IndiaCiv-build-world/1.0"})
    with urllib.request.urlopen(req, timeout=120) as r, open(dest, "wb") as f:
        f.write(r.read())
    return dest


def simplify_ring_deg(ring: list[tuple[float, float]], min_deg: float = 0.08) -> list[list[float]]:
    if len(ring) < 4:
        return [[round(x, 3), round(y, 3)] for x, y in ring]
    out = [ring[0]]
    for x, y in ring[1:-1]:
        if math.hypot(x - out[-1][0], y - out[-1][1]) >= min_deg:
            out.append((x, y))
    out.append(ring[-1])
    if len(out) < 4:
        return []
    return [[round(x, 3), round(y, 3)] for x, y in out]


def load_ne_states(geo_dir: Path, allow_fetch: bool = True):
    path = geo_dir / "ne_10m_admin_1_states_provinces.geojson"
    url = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_1_states_provinces.geojson"
    try:
        if not download(url, path, allow_fetch):
            return None
    except Exception as e:
        print(f"Natural Earth admin-1 download failed: {e}")
        return None
    features = json.loads(path.read_text(encoding="utf-8"))["features"]
    by_code: dict[str, list[list[tuple[float, float]]]] = defaultdict(list)
    for feat in features:
        props = feat.get("properties") or {}
        if (props.get("admin") or "") != "India" and props.get("adm0_a3") != "IND":
            continue
        name = props.get("name") or props.get("name_en") or ""
        code = NE_NAME_MAP.get(name)
        if not code:
            iso = (props.get("iso_3166_2") or "").upper()
            if iso == "IN-DH":
                code = "IN-DN"
            elif iso in CODE_TO_IDX:
                code = iso
            else:
                continue
        by_code[code].extend(geojson_rings(feat["geometry"]))
    return dict(by_code) or None


def load_ne_neighbours(geo_dir: Path, allow_fetch: bool = True):
    path = geo_dir / "ne_50m_admin_0_countries.geojson"
    url = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson"
    if not path.exists():
        alt = geo_dir / "ne_110m_admin_0_countries.geojson"
        if alt.exists():
            path = alt
        else:
            try:
                download(url, path, allow_fetch)
            except Exception as e:
                print(f"Natural Earth countries download failed: {e}")
                return []
    features = json.loads(path.read_text(encoding="utf-8"))["features"]
    out = []
    for feat in features:
        props = feat.get("properties") or {}
        adm = props.get("ADMIN") or props.get("NAME") or props.get("name") or ""
        iso = props.get("ADM0_A3") or props.get("adm0_a3") or ""
        if adm == "India" or iso == "IND":
            continue
        rings = geojson_rings(feat["geometry"])
        # Filter to map region roughly [60..108, 0..44]
        if any(60 <= x <= 108 and 0 <= y <= 44 for r in rings for x, y in r):
            out.append(rings)
    return out


def load_ne_lakes(geo_dir: Path, allow_fetch: bool = True):
    path = geo_dir / "ne_50m_lakes.geojson"
    url = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_lakes.geojson"
    try:
        if not download(url, path, allow_fetch):
            return []
    except Exception:
        return []
    features = json.loads(path.read_text(encoding="utf-8"))["features"]
    out = []
    for feat in features:
        rings = geojson_rings(feat["geometry"])
        if any(66 <= x <= 99 and 5 <= y <= 38 for r in rings for x, y in r):
            out.append(rings)
    return out


def clip_segment(p, q, w, h):
    (x0, y0), (x1, y1) = p, q
    dx, dy = x1 - x0, y1 - y0
    t0, t1 = 0.0, 1.0
    for pk, qk in ((-dx, x0), (dx, w - x0), (-dy, y0), (dy, h - y0)):
        if pk == 0:
            if qk < 0:
                return None
            continue
        t = qk / pk
        if pk < 0:
            t0 = max(t0, t)
        else:
            t1 = min(t1, t)
        if t0 > t1:
            return None
    return (x0 + t0 * dx, y0 + t0 * dy), (x0 + t1 * dx, y0 + t1 * dy)


def clip_polyline(pts, w, h):
    pieces, cur = [], []
    for p, q in zip(pts, pts[1:]):
        seg = clip_segment(p, q, w, h)
        if seg is None:
            if len(cur) >= 2:
                pieces.append(cur)
            cur = []
            continue
        a, b = seg
        if cur and math.dist(cur[-1], a) < 1e-6:
            cur.append(b)
        else:
            if len(cur) >= 2:
                pieces.append(cur)
            cur = [a, b]
        if b != q:
            pieces.append(cur)
            cur = []
    if len(cur) >= 2:
        pieces.append(cur)
    return pieces


def simplify_km(points: list[tuple[float, float]], min_km: float = 6.0) -> list[tuple[float, float]]:
    if len(points) < 3:
        return points
    out = [points[0]]
    for p in points[1:-1]:
        if math.dist(p, out[-1]) >= min_km:
            out.append(p)
    out.append(points[-1])
    return out


def build_rivers(geo_dir: Path, proj: MapProjection, w: float, h: float, allow_fetch: bool = True):
    path = geo_dir / "ne_10m_rivers_lake_centerlines.geojson"
    if not path.exists():
        path50 = geo_dir / "ne_50m_rivers_lake_centerlines.geojson"
        if path50.exists():
            path = path50
        else:
            url = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_rivers_lake_centerlines.geojson"
            try:
                download(url, path, allow_fetch)
            except Exception:
                path = None
    RIVER_RENAME = {
        "Ganges": "Ganga", "Godävari": "Godavari", "Mahäna Nadï": "Mahanadi",
        "Cauvery": "Kaveri", "Ghäghara": "Ghaghara", "Dihang": "Brahmaputra (Siang)",
    }
    KEEP_RANK = 7.5
    rivers = []
    if path and path.exists():
        features = json.loads(path.read_text(encoding="utf-8"))["features"]
        for feat in features:
            p = feat.get("properties") or {}
            sr = p.get("scalerank")
            sr = float(sr) if sr is not None else 7.0
            if sr > KEEP_RANK:
                continue
            raw_name = (p.get("name") or p.get("name_en") or "").strip()
            if not raw_name:
                continue
            name = RIVER_RENAME.get(raw_name, raw_name)
            for line in geojson_lines(feat["geometry"]):
                if not any(67 <= x <= 98 and 6 <= y <= 37.5 for x, y in line):
                    continue
                pts = [proj(lon, lat) for lon, lat in line]
                for piece in clip_polyline(pts, w, h):
                    s = simplify_km(piece, 5.0)
                    if len(s) >= 2:
                        flat = []
                        for x, y in s:
                            flat.extend([round(x, 1), round(y, 1)])
                        rank = 1 if name in ("Ganga", "Brahmaputra", "Indus") else 2 if sr <= 6 else 4
                        rivers.append({"name": name, "rank": rank, "pts": flat})
    # Ensure Tapi & Periyar exist if NE omitted them
    present = {r["name"] for r in rivers}
    supplements = {
        "Tapi": (3, [(78.0, 21.75), (76.3, 21.15), (74.3, 21.25), (72.7, 21.15)]),
        "Periyar": (4, [(77.2, 9.6), (76.8, 10.0), (76.3, 10.15), (76.2, 10.0)]),
    }
    for name, (rk, coords) in supplements.items():
        if name not in present:
            flat = []
            for lon, lat in coords:
                x, y = proj(lon, lat)
                flat.extend([round(x, 1), round(y, 1)])
            rivers.append({"name": name, "rank": rk, "pts": flat})
    return rivers


def hash01(i: int, salt: int = 0) -> float:
    h = (i * 374761393 + salt * 668265263) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((h ^ (h >> 16)) & 0xFFFFFFFF) / 4294967296


def himalaya_lat(lon: float) -> float:
    """Approximate southern front of the High Himalaya across longitude."""
    if lon < 78:
        return 33.4 - (lon - 74.0) * 0.5
    if lon < 89:
        return 31.4 - (lon - 78.0) * 0.36
    return 27.4 + (lon - 89.0) * 0.18


def elev_for(lon: float, lat: float, i: int) -> tuple[int, int]:
    """Return (mean_elev_m, max_elev_m) using detailed Indian physiographic bands."""
    noise = hash01(i, 11)
    noise2 = hash01(i, 29)
    # Kashmir Valley floor around Srinagar
    if 74.2 <= lon <= 75.4 and 33.6 <= lat <= 34.5:
        e = 1580 + int(noise * 240)
        return e, e + 280
    # High Himalaya & Karakoram / Ladakh
    hf = himalaya_lat(lon)
    if lat >= hf - 0.6 and 72.0 <= lon <= 97.5:
        dist = lat - (hf - 0.6)
        base = 1200 + dist * 1350 + (450 if lon > 89 or lon < 78 else 0)
        e = min(6400, int(base + noise * 950))
        emax = min(7800, e + int(450 + noise2 * 950))
        return e, emax
    # Shillong / Meghalaya plateau
    if 89.8 <= lon <= 92.8 and 25.1 <= lat <= 26.0:
        e = 950 + int(noise * 650)
        return e, e + 300
    # Northeast hills (Naga, Patkai, Lushai/Mizo)
    if 92.2 <= lon <= 97.2 and 22.0 <= lat <= 27.5 and not (90.0 <= lon <= 95.5 and 25.8 <= lat <= 27.3):
        e = 750 + int(noise * 1100)
        return e, e + 420
    # Western Ghats ridge
    if 72.8 <= lon <= 77.5 and 8.2 <= lat <= 20.8:
        coast_lon = 72.85 + max(0, (19.0 - lat)) * 0.25 if lat > 12 else 74.8 + (12.0 - lat) * 0.65
        d_ridge = abs(lon - (coast_lon + 0.55))
        if d_ridge < 0.75:
            ridge = 950 + math.sin((lat - 8.2) / 12.6 * math.pi) * 650
            if 10.0 <= lat <= 11.8:
                ridge += 500  # Nilgiris / Anaimalai
            e = int(ridge + noise * 320)
            return e, e + 380
    # Aravalli Range
    if 72.5 <= lon <= 76.8 and 24.0 <= lat <= 27.5:
        line_lon = 72.6 + (lat - 24.0) * 1.1
        if abs(lon - line_lon) < 0.5:
            e = 520 + int(noise * 420)
            return e, e + 260
    # Vindhya / Satpura / Chota Nagpur highlands
    if 74.5 <= lon <= 86.5 and 21.0 <= lat <= 24.5:
        e = 420 + int(noise * 460)
        return e, e + 200
    # Eastern Ghats
    if 77.5 <= lon <= 85.0 and 11.5 <= lat <= 21.0:
        if abs((lon - 78.5) - (lat - 11.5) * 0.65) < 0.9:
            e = 520 + int(noise * 480)
            return e, e + 250
    # Deccan Plateau interior
    if 73.8 <= lon <= 81.5 and 12.0 <= lat <= 21.5:
        e = 440 + int(noise * 240)
        return e, e + 120
    # Thar Desert & Kutch
    if 68.5 <= lon <= 74.5 and 23.2 <= lat <= 29.8:
        e = 110 + int(noise * 180)
        return e, e + 60
    # Indo-Gangetic & Brahmaputra plains
    if 74.0 <= lon <= 95.5 and 22.0 <= lat <= 31.5:
        e = 35 + int(max(0, 88 - lon) * 12) + int(noise * 55)
        return min(340, e), min(400, e + 40)
    # Islands & coastal lowlands
    e = 18 + int(noise * 140)
    return e, e + 80


def classify_relief(elev: int, emax: int, lon: float, lat: float) -> int:
    if elev >= 3800 or emax >= 4800:
        return PEAKS
    if elev >= 1900 or emax >= 2800:
        return MOUNTAINS
    if elev >= 680 or (emax - elev >= 300):
        return HILLS
    return FLAT


def cover_and_pct(lon: float, lat: float, elev: int, relief: int, urban: bool, i: int):
    h1 = hash01(i, 51)
    pct = {"forest": 0, "crop": 0, "pasture": 0, "grass": 0, "shrub": 0, "wetland": 0, "developed": 0}
    if urban:
        pct["developed"] = 60 + int(h1 * 25)
        pct["crop"] = 100 - pct["developed"]
        return 9, pct
    if elev >= 4500:
        pct["shrub"] = 10
        return 11, pct  # ice & snow
    if elev >= 3200:
        pct["grass"] = 15
        pct["shrub"] = 15
        return 10, pct  # barren alpine rock / Ladakh cold desert
    # Rann of Kutch salt marsh / barren
    if 68.5 <= lon <= 71.5 and 23.1 <= lat <= 24.4:
        pct["wetland"] = 35
        pct["shrub"] = 25
        return 10 if h1 > 0.45 else 8, pct
    # Sundarbans & coastal river deltas
    if (88.0 <= lon <= 89.8 and 21.4 <= lat <= 22.6) or (86.2 <= lon <= 87.2 and 20.0 <= lat <= 21.0) or (76.1 <= lon <= 76.7 and 9.3 <= lat <= 10.2):
        pct["wetland"] = 65
        pct["forest"] = 20
        pct["crop"] = 15
        return 8, pct
    # Thar Desert
    if 69.2 <= lon <= 74.6 and 24.4 <= lat <= 29.8 and elev < 450:
        pct["shrub"] = 72
        pct["grass"] = 18
        pct["crop"] = 10
        return 4, pct
    # Western Ghats & Northeast & Himalayan conifer/evergreen forests
    if (8.2 <= lat <= 20.5 and 73.0 <= lon <= 77.3 and elev >= 450) or (lon >= 91.5 and lat >= 22.0 and elev >= 350) or (lat >= 27.0 and 1500 <= elev < 3400):
        pct["forest"] = 68 + int(h1 * 22)
        pct["grass"] = 12
        pct["crop"] = 100 - pct["forest"] - pct["grass"]
        return 2 if elev > 1200 or lon < 77.5 else 3, pct
    # Central Indian / Eastern Ghats deciduous forests
    if (77.5 <= lon <= 85.5 and 17.5 <= lat <= 24.2 and (relief >= 1 or h1 > 0.52)) or (lon > 90 and lat < 14):
        pct["forest"] = 58 + int(h1 * 22)
        pct["crop"] = 22
        pct["grass"] = 100 - pct["forest"] - pct["crop"]
        return 1, pct
    # Indo-Gangetic Plain & rich agricultural belts (Punjab, Haryana, UP, Bihar, WB, Assam valley, coastal TN/AP/KL)
    if (22.0 <= lat <= 31.8 and 73.8 <= lon <= 90.0 and elev < 360) or (89.8 <= lon <= 95.5 and 25.8 <= lat <= 27.3) or (lat <= 17.5 and (lon >= 79.0 or lon <= 76.6) and elev < 250):
        pct["crop"] = 72 + int(h1 * 18)
        pct["pasture"] = 10
        pct["developed"] = 8
        pct["forest"] = 100 - pct["crop"] - pct["pasture"] - pct["developed"]
        return 7, pct
    # Deccan & semi-arid interior mix (crop / grassland / scrub)
    if h1 > 0.42:
        pct["crop"] = 52
        pct["shrub"] = 22
        pct["grass"] = 18
        pct["developed"] = 8
        return 7, pct
    pct["grass"] = 42
    pct["shrub"] = 32
    pct["crop"] = 26
    return 5 if h1 > 0.2 else 4, pct


def load_urban_points() -> list[tuple[float, float, float]]:
    """Return [(lon, lat, radius_km)] of major cities so their hexes get urban land cover."""
    if not CITIES_JSON.exists():
        return []
    cities = json.loads(CITIES_JSON.read_text(encoding="utf-8"))
    out = []
    for c in cities:
        pop = c.get("population", 0)
        if pop >= 1_000_000:
            r_km = 38.0 if pop >= 10_000_000 else 24.0 if pop >= 4_000_000 else 16.0
            out.append((float(c["lon"]), float(c["lat"]), r_km))
    return out


def build(geo_dir: Path, allow_fetch: bool = True):
    albers = AlbersFixed()
    state_rings = load_ne_states(geo_dir, allow_fetch)
    if not state_rings:
        raise RuntimeError("Missing Natural Earth Admin-1 GeoJSON in data/geo/. Re-run without --no-fetch.")
    foreign_rings = load_ne_neighbours(geo_dir, allow_fetch)
    lake_rings = load_ne_lakes(geo_dir, allow_fetch)

    # Fit tight projection around India's 36 States & UTs
    land_pts = [albers(lon, lat) for rings in state_rings.values() for r in rings for lon, lat in r]
    min_x = min(p[0] for p in land_pts) - 60.0
    max_x = max(p[0] for p in land_pts) + 60.0
    min_y = min(p[1] for p in land_pts) - 60.0
    max_y = max(p[1] for p in land_pts) + 60.0
    proj = MapProjection(min_x, max_y, MARGIN_KM, albers)

    width = (max_x - min_x) + 2 * MARGIN_KM
    height = (max_y - min_y) + 2 * MARGIN_KM
    grid = HexGrid.covering(width, height, HEX_RADIUS_KM)
    n = grid.size
    print(f"Grid {grid.cols}x{grid.rows} = {n} cells ({HEX_RADIUS_KM:g} km hex radius), map {width:.0f}x{height:.0f} km")

    # Build projected shape indexes
    state_shapes, state_owners = [], []
    for code, rings_ll in state_rings.items():
        idx = CODE_TO_IDX[code]
        state_shapes.append(Shape([[proj(lon, lat) for lon, lat in r] for r in rings_ll]))
        state_owners.append(idx)
    state_index = ShapeIndex(state_shapes, cell_km=60.0)
    foreign_index = ShapeIndex([Shape([[proj(lon, lat) for lon, lat in r] for r in rings_ll]) for rings_ll in foreign_rings], cell_km=120.0)
    lake_index = ShapeIndex([Shape([[proj(lon, lat) for lon, lat in r] for r in rings_ll]) for rings_ll in lake_rings], cell_km=80.0)

    # 7-point hex sampling (center + 6 points 60% toward corners)
    offsets = [(0.0, 0.0)] + [
        (0.6 * HEX_RADIUS_KM * math.cos(math.radians(60 * k - 30)), 0.6 * HEX_RADIUS_KM * math.sin(math.radians(60 * k - 30)))
        for k in range(6)
    ]

    owner = [WATER] * n
    water = [OCEAN] * n

    an_idx, ld_idx = CODE_TO_IDX["IN-AN"], CODE_TO_IDX["IN-LD"]
    # Extra sub-hex ring for narrow island chains (Andaman & Nicobar, Lakshadweep)
    island_offsets = offsets + [
        (0.35 * HEX_RADIUS_KM * math.cos(math.radians(60 * k)), 0.35 * HEX_RADIUS_KM * math.sin(math.radians(60 * k)))
        for k in range(6)
    ]

    for i in range(n):
        cx, cy = grid.center(i % grid.cols, i // grid.cols)
        kinds = []
        for dx, dy in offsets:
            x, y = cx + dx, cy + dy
            if lake_index.locate(x, y) >= 0:
                kinds.append("lake")
            elif (si := state_index.locate(x, y)) >= 0:
                kinds.append(state_owners[si])
            elif foreign_index.locate(x, y) >= 0:
                kinds.append(FOREIGN)
            else:
                kinds.append("sea")
        land = [k for k in kinds if not isinstance(k, str)]
        if len(land) * 2 > len(kinds):
            ind = [k for k in land if k >= 0]
            n_for = len(land) - len(ind)
            if len(ind) > n_for or (len(ind) == n_for and isinstance(kinds[0], int) and kinds[0] >= 0):
                counts = Counter(ind)
                top = max(counts.values())
                tied = [v for v, c in counts.items() if c == top]
                owner[i] = kinds[0] if kinds[0] in tied else tied[0]
            else:
                owner[i] = FOREIGN
            water[i] = LAND
        else:
            # Narrow island strips (Andaman & Nicobar, Lakshadweep) are <20 km wide; capture if >=2 of 13 samples hit
            if any(k in (an_idx, ld_idx) for k in land):
                hits = []
                for dx, dy in island_offsets:
                    si = state_index.locate(cx + dx, cy + dy)
                    if si >= 0 and state_owners[si] in (an_idx, ld_idx):
                        hits.append(state_owners[si])
                if len(hits) >= 2:
                    owner[i] = Counter(hits).most_common(1)[0][0]
                    water[i] = LAND
                    continue
            wet = [k for k in kinds if isinstance(k, str)]
            lake_votes = wet.count("lake")
            water[i] = LAKE if lake_votes * 2 >= len(wet) else OCEAN

    # Sliver fill: interior water hexes surrounded by >=4 land hexes (border gaps between 10m & 50m)
    slivers = []
    for i in range(n):
        if water[i] != OCEAN:
            continue
        land_nb = [owner[j] for j in grid.neighbours(i) if water[j] == LAND]
        border = FOREIGN in land_nb and any(o >= 0 for o in land_nb)
        if len(land_nb) >= 4 or (border and len(land_nb) >= 3):
            # Prefer Indian state if any border touch and majority, else overall majority
            ind_nb = [o for o in land_nb if o >= 0]
            pick = Counter(ind_nb).most_common(1)[0][0] if ind_nb and len(ind_nb) >= len(land_nb) / 2 else Counter(land_nb).most_common(1)[0][0]
            slivers.append((i, pick))
    for i, o in slivers:
        owner[i] = o
        water[i] = LAND
    print(f"Filled {len(slivers)} border sliver hexes")

    # Tight single-cell seeds so micro-UTs & islands never disappear (no ocean bleed)
    for code, pts in SEED_POINTS.items():
        idx = CODE_TO_IDX[code]
        have = sum(1 for o in owner if o == idx)
        if have > 0 and code not in ("IN-DL", "IN-CH", "IN-DN", "IN-LD"):
            continue
        for lat, lon in pts:
            cell = grid.cell_at(*proj(lon, lat))
            if cell < 0:
                continue
            # Only override if this state isn't already present or the cell isn't a tiny state's sole cell
            if owner[cell] != idx:
                owner[cell] = idx
                water[cell] = LAND

    # Urban centers
    urban_km = [(proj(lon, lat), r_km) for lon, lat, r_km in load_urban_points()]
    urban_cells = set()
    for (ux, uy), r_km in urban_km:
        c0 = grid.cell_at(ux, uy)
        if c0 >= 0 and owner[c0] >= 0:
            urban_cells.add(c0)
        if r_km >= 24.0:
            for j in grid.neighbours(c0):
                if j >= 0 and owner[j] >= 0:
                    cx, cy = grid.center(j % grid.cols, j // grid.cols)
                    if math.hypot(cx - ux, cy - uy) <= r_km:
                        urban_cells.add(j)

    # Elevation, coast, relief, cover, pct
    elev = [0] * n
    elev_max = [0] * n
    relief = [FLAT] * n
    cover = [0] * n
    pct_keys = ["forest", "crop", "pasture", "grass", "shrub", "wetland", "developed"]
    pct = {k: [0] * n for k in pct_keys}

    for i in range(n):
        cx, cy = grid.center(i % grid.cols, i // grid.cols)
        lon, lat = proj.inverse(cx, cy)
        if water[i] == LAND:
            e, em = elev_for(lon, lat, i)
            if owner[i] == FOREIGN:
                e = max(20, int(e * 0.9))
                em = max(e, int(em * 0.9))
            elev[i] = e
            elev_max[i] = em
            rel = classify_relief(e, em, lon, lat)
            relief[i] = rel
            if owner[i] >= 0:
                cv, p = cover_and_pct(lon, lat, e, rel, i in urban_cells, i)
                cover[i] = cv
                for k in pct_keys:
                    pct[k][i] = p[k]
        elif water[i] == LAKE:
            elev[i] = 0
            elev_max[i] = 0
        else:
            # Shelf & abyssal depth
            near_land = any(water[j] == LAND for j in grid.neighbours(i))
            near2 = near_land or any(water[k] == LAND for j in grid.neighbours(i) for k in grid.neighbours(j))
            depth = -45 - int(hash01(i, 9) * 110) if near_land else -140 - int(hash01(i, 9) * 320) if near2 else -1400 - int(hash01(i, 9) * 2600)
            elev[i] = depth
            elev_max[i] = depth
            water[i] = COAST if near_land or depth > -200 else OCEAN

    # Verify all 36 states/UTs own >= 1 hex
    counts = Counter(o for o in owner if o >= 0)
    missing = [STATES[i][0] for i in range(len(STATES)) if counts[i] == 0]
    if missing:
        raise RuntimeError(f"Missing owner hexes for: {missing}")
    print(f"Verified all {len(STATES)} States & UTs own >= 1 hex (min={min(counts.values())}, max={max(counts.values())})")

    # Save simplified boundaries into states.json if present
    if STATES_JSON.exists():
        st_data = json.loads(STATES_JSON.read_text(encoding="utf-8"))
        for row in st_data:
            code = row.get("code")
            rings = state_rings.get(code, [])
            if rings:
                # Keep rings with at least 4 simplified points (or largest ring)
                simp = [simplify_ring_deg(r, 0.08) for r in rings]
                simp = [r for r in simp if len(r) >= 4]
                if not simp:
                    r0 = max(rings, key=len)
                    simp = [[[round(x, 3), round(y, 3)] for x, y in r0]]
                row["boundary"] = {"type": "Polygon" if len(simp) == 1 else "MultiPolygon", "coordinates": simp if len(simp) == 1 else [[r] for r in simp]}
        STATES_JSON.write_text(json.dumps(st_data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"Updated simplified boundaries in {STATES_JSON}")

    insets = [
        {
            "id": "andaman",
            "label": "Andaman & Nicobar Islands (UT)",
            "stateCodes": ["IN-AN"],
            "bbox_ll": {"lon0": 91.6, "lat0": 6.4, "lon1": 94.5, "lat1": 14.0},
            "style": "sea-frame",
        },
        {
            "id": "lakshadweep",
            "label": "Lakshadweep (UT)",
            "stateCodes": ["IN-LD"],
            "bbox_ll": {"lon0": 71.4, "lat0": 7.9, "lon1": 74.0, "lat1": 12.6},
            "style": "sea-frame",
        },
    ]

    tables = {
        "water": [
            {"id": 0, "name": "Land"},
            {"id": 1, "name": "Ocean", "color": "#1b4266", "rule": "Arabian Sea, Bay of Bengal & Indian Ocean deeper than 200 m."},
            {"id": 2, "name": "Coast", "color": "#2d6d97", "rule": "Continental shelf & coastal waters adjacent to land."},
            {"id": 3, "name": "Lake", "color": "#3a80b0", "rule": "Major inland water bodies (Natural Earth 1:50m)."},
        ],
        "relief": [
            {"id": 0, "name": "Flat", "rule": "Alluvial plains, deltas and gentle terrain."},
            {"id": 1, "name": "Hills", "rule": "Western & Eastern Ghats, Aravallis, Satpuras, plateaus."},
            {"id": 2, "name": "Mountains", "rule": "Himalayan ranges & high northeastern ridges."},
            {"id": 3, "name": "Peaks", "rule": "High Himalaya, Karakoram & alpine glaciers (> 3,800 m)."},
        ],
        "cover": [
            {"id": 0, "key": "none", "name": "Unknown"},
            {"id": 1, "key": "forest_deciduous", "name": "Deciduous forest", "color": "#4f7a35", "rule": "Sal, teak & monsoon deciduous belts (Central India, Eastern Ghats)."},
            {"id": 2, "key": "forest_evergreen", "name": "Evergreen & montane forest", "color": "#2f5f3a", "rule": "Western Ghats rainforests & Himalayan conifer slopes."},
            {"id": 3, "key": "forest_mixed", "name": "Mixed forest", "color": "#436d36", "rule": "Subtropical & northeastern hill forests."},
            {"id": 4, "key": "scrub", "name": "Scrub & desert", "color": "#c9b07a", "rule": "Thar Desert & semi-arid scrubland."},
            {"id": 5, "key": "grassland", "name": "Grassland & savanna", "color": "#a9b35a", "rule": "Deccan savanna & dry grassland."},
            {"id": 6, "key": "pasture", "name": "Pasture", "color": "#8fb04e", "rule": "Grazing & mixed rural land."},
            {"id": 7, "key": "cropland", "name": "Cropland", "color": "#c2b84e", "rule": "Indo-Gangetic & coastal agricultural plains."},
            {"id": 8, "key": "wetland", "name": "Wetland & mangrove", "color": "#4f8a6e", "rule": "Sundarbans, river deltas & coastal backwaters."},
            {"id": 9, "key": "urban", "name": "Urban", "color": "#8a8378", "rule": "Major metropolitan cores."},
            {"id": 10, "key": "barren", "name": "Barren & salt flat", "color": "#bfae95", "rule": "Rann of Kutch salt flats & trans-Himalayan rock."},
            {"id": 11, "key": "ice", "name": "Ice & snow", "color": "#e8eef2", "rule": "High Himalayan glaciers & permanent snow."},
        ],
        "notes": {
            "projection": "Albers equal-area conic for India (std parallels 12.5°N / 30.5°N, origin 22.0°N 82.5°E).",
            "elevation": "Physiographic elevation model calibrated to Himalayan, Ghat, plateau and plain relief.",
            "boundaries": "Natural Earth 1:10m Admin-1 (28 States + 8 UTs) & 1:50m Admin-0.",
        },
    }

    world = {
        "version": 2,
        "projection": proj.to_dict(),
        "grid": grid.to_dict(),
        "width": round(width, 1),
        "height": round(height, 1),
        "margin": MARGIN_KM,
        "insets": insets,
        "states": [
            {"code": c, "abbr": a, "name": nm, "type": t, "zone": z, "fips": a}
            for c, a, nm, t, z in STATES
        ],
        "owner": owner,
        "elev": elev,
        "elev_max": elev_max,
        "water": water,
        "relief": relief,
        "cover": cover,
        "pct": pct,
        "rivers": build_rivers(geo_dir, proj, width, height, allow_fetch),
        "tables": tables,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(world, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {OUT} ({OUT.stat().st_size / 1e6:.2f} MB) with {len(world['rivers'])} river segments")
    return world


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--geo", type=Path, default=GEO, help="Directory for Natural Earth GeoJSON caches")
    ap.add_argument("--no-fetch", action="store_true", help="Do not download missing GeoJSONs")
    args = ap.parse_args()
    build(args.geo, allow_fetch=not args.no_fetch)


if __name__ == "__main__":
    main()
