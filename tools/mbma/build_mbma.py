#!/usr/bin/env python3
"""
Profil site MBMA (hauling saprolite, data asli klien 1 sampai 20 Des 2026) dari Excel Daily Report STM.

    python3 tools/mbma/build_mbma.py --peta      # cuma peta, rute, fleet (dari JSON yang sudah ada, tanpa Excel)
    python3 tools/mbma/build_mbma.py data/source/mbma/<Daily_Report_STM_Site_MBMA_...>.xlsx [data/source/mbma/Timesheet_dan_P2H_DTS.xlsx]

Isi (keputusan Abel 21 Des 2026):
- Cuma hauling saprolite: internal EXC 209 + EXC 213 (pit ke TSP 15K), eksternal EXC 212 + EXC 215 (TSP 15K ke
  IMIP). Unit = semua DTS/DTSA yang pernah dimuat 4 excavator itu (excavator bukan unit: fleet dikunci front).
- Operator dummy (nama karangan, deterministik), satu per DT per crew.
- Peta kerangka di koordinat asli: posisi area dari screenshot Google Earth Abel (Pit BR1, Pit DS, Pit BR 23,
  TSP 15K, IMIP), diikat ke dua titik pasti: KMZ ortofoto `PIT_BR23_180126.kmz` (tengah BR 23) dan PLTU Labota
  IMIP. Jalan disederhanakan dari jalan yang kelihatan di screenshot, nanti diganti garis survey di Site Editor.
- Basemap raster gaya sama dengan peta bka (hillshade + kanopi, tema gelap dan terang), medan dikarang.

Output: data/profiles/mbma/ (format sama dengan data/profiles/wbn, lihat README di sana).
Butuh: numpy scipy shapely contourpy networkx pillow openpyxl.
"""
from __future__ import annotations

import collections
import datetime as dt
import hashlib
import json
import math
import re
import sys
from pathlib import Path

import contourpy
import networkx as nx
import numpy as np
import openpyxl
from PIL import Image, ImageDraw
from scipy import ndimage
from shapely.geometry import LineString, Point, Polygon, mapping
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "data" / "profiles" / "mbma"
SITE = OUT / "site"

INTERNAL = {"EXC 209": "BR1", "EXC 213": "DS"}  # excavator internal -> pit asal
EXTERNAL = {"EXC 212": "TSP15", "EXC 215": "TSP15"}  # excavator eksternal muat di TSP 15K
LOADERS = {**INTERNAL, **EXTERNAL}
# Jarak angkut plan klien (kolom Plan Distance Des 2026, keputusan Abel 25 Des). Garis dari screenshot terlalu halus
# (belokan asli hilang), jadi jalan utama diliuk sampai rata-rata jarak per ritase kelompok = angka ini.
TARGET_KM = {"internal": 28.0, "external": 33.0}

# --------------------------------------------------------------------------- projeksi screenshot -> WGS84
# Dua titik ikat: tengah KMZ Pit BR 23 (piksel 325,985) dan PLTU Labota IMIP (piksel 1830,430, label "Labota").
# Skala dua sumbu cocok (sekitar 26,8 m per piksel), utara di atas.
A_PX, A_LL = (325.0, 985.0), (121.81627, -3.003135)
B_PX, B_LL = (1830.0, 430.0), (122.17709, -2.86791)
LON_PER_PX = (B_LL[0] - A_LL[0]) / (B_PX[0] - A_PX[0])
LAT_PER_PX = (B_LL[1] - A_LL[1]) / (B_PX[1] - A_PX[1])


def px_ll(px, py):
    return (A_LL[0] + (px - A_PX[0]) * LON_PER_PX, A_LL[1] + (py - A_PX[1]) * LAT_PER_PX)


# bingkai peta (piksel screenshot) -> lokal meter (x timur, y utara) dari pojok kiri bawah
FRAME_PX = (230.0, 140.0, 2010.0, 1200.0)  # kiri, atas, kanan, bawah
LON0, LAT0 = px_ll(FRAME_PX[0], FRAME_PX[3])
LON1, LAT1 = px_ll(FRAME_PX[2], FRAME_PX[1])
M_LAT = 110574.0
M_LON = 111320.0 * math.cos(math.radians((LAT0 + LAT1) / 2))
W = (LON1 - LON0) * M_LON
H = (LAT1 - LAT0) * M_LAT


def px_xy(px, py):
    lon, lat = px_ll(px, py)
    return ((lon - LON0) * M_LON, (lat - LAT0) * M_LAT)


def ll(x, y):
    return (round(LON0 + x / M_LON, 6), round(LAT0 + y / M_LAT, 6))


def to_wgs(geom):
    import shapely
    return shapely.transform(geom, lambda c: c / np.array([M_LON, M_LAT]) + np.array([LON0, LAT0]))


def rnd(c):
    if isinstance(c, (list, tuple)) and c and isinstance(c[0], (int, float)):
        return [round(float(c[0]), 6), round(float(c[1]), 6)]
    return [rnd(v) for v in c]


def feature(geom, **props):
    g = mapping(to_wgs(geom))
    return {"type": "Feature", "properties": props, "geometry": {"type": g["type"], "coordinates": rnd(g["coordinates"])}}


def write_json(path: Path, obj, compact=False):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        if compact:
            json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
        else:
            json.dump(obj, f, ensure_ascii=False, indent=2)
        f.write("\n")


def fc(features):
    return {"type": "FeatureCollection", "features": features}


def h(text, n=10):
    return int(hashlib.sha1(text.encode()).hexdigest(), 16) % (10 ** n)


def catmull(points, step=25.0):
    """Kurva halus lewat titik-titik (meter)."""
    pts = [np.array(p, float) for p in points]
    if len(pts) < 3:
        return [tuple(p) for p in pts]
    out = []
    ext = [pts[0] * 2 - pts[1]] + pts + [pts[-1] * 2 - pts[-2]]
    for i in range(1, len(ext) - 2):
        p0, p1, p2, p3 = ext[i - 1], ext[i], ext[i + 1], ext[i + 2]
        n = max(2, int(np.linalg.norm(p2 - p1) / step))
        for k in range(n):
            t = k / n
            t2, t3 = t * t, t * t * t
            q = 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
            out.append((float(q[0]), float(q[1])))
    out.append(tuple(pts[-1]))
    return out


def _wiggle(line, amp, seed, hold):
    """Garis diliuk tegak lurus arahnya. `hold` meter di (awal, akhir) tidak disentuh, jadi simpul tetap di tempat."""
    n = max(8, int(line.length / 20))
    pts = np.array([line.interpolate(i / n, normalized=True).coords[0] for i in range(n + 1)])
    s = np.linspace(0, line.length, n + 1)
    # arah dirata-rata 300 m supaya tikungan asli tidak melipat
    tan = ndimage.gaussian_filter1d(np.gradient(pts, axis=0), 8, axis=0, mode="nearest")
    tan /= np.linalg.norm(tan, axis=1)[:, None]
    rng = np.random.default_rng(seed)
    off = np.zeros(n + 1)
    for wave, weight in [(3400, 1.0), (1900, 0.5), (1100, 0.22)]:
        # panjang gelombang berubah pelan di sepanjang jalan, jadi belokannya tidak seragam
        drift = ndimage.gaussian_filter1d(rng.standard_normal(n + 1), 60, mode="nearest")
        drift = drift / (np.abs(drift).max() + 1e-9) * 0.3
        off += weight * np.sin(2 * math.pi * np.cumsum((1 + drift) / wave) * (s[1] - s[0]) + rng.uniform(0, 2 * math.pi))
    fade = min(900.0, line.length / 4)
    ease = np.clip(np.minimum(s - hold[0], line.length - hold[1] - s) / fade, 0, 1)
    off *= ease * ease * (3 - 2 * ease)
    normal = np.stack([-tan[:, 1], tan[:, 0]], axis=1)
    out = pts + normal * (off * amp)[:, None]
    out[0], out[-1] = pts[0], pts[-1]
    return LineString(out)


def wind_to(line, target_m, seed, hold=(0.0, 0.0)):
    """Tambah liukan jalan sampai panjangnya `target_m` (toleransi 1 m)."""
    if target_m <= line.length:
        raise ValueError(f"target {target_m:.0f} m lebih pendek dari jalan {line.length:.0f} m")
    lo, hi = 0.0, 1500.0
    for _ in range(50):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if _wiggle(line, mid, seed, hold).length < target_m else (lo, mid)
    out = _wiggle(line, hi, seed, hold)
    if not out.is_simple or abs(out.length - target_m) > 1:
        raise ValueError(f"liukan jalan gagal: {out.length:.0f} m, simpel {out.is_simple}")
    return out


def blob(cx, cy, rx, ry, rot, seed, n=120, amp=0.08):
    rng = np.random.default_rng(seed)
    ph = rng.uniform(0, 2 * np.pi, 3)
    pts = []
    for i in range(n):
        a = 2 * math.pi * i / n
        r = 1 + amp * (math.sin(2 * a + ph[0]) * 0.6 + math.sin(3 * a + ph[1]) * 0.3 + math.sin(5 * a + ph[2]) * 0.1)
        x, y = rx * r * math.cos(a), ry * r * math.sin(a)
        c, s = math.cos(rot), math.sin(rot)
        pts.append((cx + x * c - y * s, cy + x * s + y * c))
    return Polygon(pts).buffer(0)


# jenjang pit (diperbesar dari ukuran asli supaya terbaca di peta 40 km; peta bka: 28 m)
BENCH_H, BENCH_S, BENCH_F = 10.0, 110.0, 25.0
PIT_BENCHES = 7


def rings_at(poly, d):
    g = poly.buffer(-d, resolution=32)
    if g.is_empty:
        return []
    polys = g.geoms if g.geom_type == "MultiPolygon" else [g]
    return [LineString(p.exterior.coords) for p in polys if p.area > 20000]


def circle(x, y, r, n=48):
    return Point(x, y).buffer(r, resolution=n // 4)


# =========================================================================== DATA EXCEL
def ymd(v):
    return v.strftime("%Y-%m-%d")


def shift_code(v):
    s = str(v).replace("/", "").strip().upper()
    return "DS" if s.startswith("D") else "NS"


def unit_id(v):
    return " ".join(str(v).upper().split()) if v else None


def read_excel(path: Path):
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)

    def rows(name):
        it = wb[name].iter_rows(values_only=True)
        next(it)
        for n, r in enumerate(it, 2):
            if isinstance(r[0], dt.datetime):
                yield r
            elif r[0] is not None:
                # tanggal di atas 12 di sheet yang bulan dan harinya tertukar tersimpan sebagai teks, mis. "12/13/26"
                try:
                    yield (dt.datetime.strptime(str(r[0]).strip(), "%m/%d/%y"), *r[1:])
                except ValueError:
                    raise ValueError(f"sheet {name} baris {n}: tanggal {r[0]!r} tidak dikenal") from None

    prod = []
    swapped = 0
    for r in rows("Prod Hauling Int"):
        d = r[0]
        # tanggal di sheet ini terbaca bulan dan hari tertukar (12 Jan sampai 12 Des = 1 sampai 12 Des)
        if d.month != 12 or d.day <= 12:
            if d.day != 12:
                raise ValueError(f"tanggal internal {d:%Y-%m-%d} di luar Desember")
            d = dt.datetime(d.year, 12, d.month)
            swapped += 1
        prod.append(("INTERNAL", d, r))
    for r in rows("Prod Hauling Eksternal"):
        prod.append(("EXTERNAL", r[0], r))
    hm = [r for r in rows("HM Hauling")]
    fuel = [r for r in rows("Fuel Hauling")]
    return prod, hm, fuel, swapped


# =========================================================================== PETA
def build_map(trips):
    """Simpul dan ruas, koordinat lokal meter. `trips` = ritase per excavator, bobot rata-rata jarak kelompok."""
    P = px_xy
    nodes = {}

    def node(nid, xy, kind, name, **extra):
        nodes[nid] = dict(id=nid, kind=kind, name=name, xy=xy, elev=extra.pop("elev", 40.0), **extra)

    # jalan utama dari mulut Pit BR1 ke IMIP (piksel screenshot), dihaluskan
    main_px = [(552, 852), (565, 800), (595, 720), (610, 670), (650, 645), (720, 630), (800, 622), (900, 635),
               (960, 645), (1030, 647), (1100, 645), (1180, 638), (1260, 625), (1290, 580), (1320, 540),
               (1380, 490), (1460, 450), (1520, 410), (1580, 395), (1660, 410), (1705, 432)]
    main = catmull([P(*p) for p in main_px])
    main_line = LineString(main)
    j_tsp = main_line.interpolate(main_line.project(Point(P(960, 645))))
    i_tsp = main_line.project(j_tsp)

    node("J_BR1", main[0], "junction", "Simpang Pit BR1", elev=60.0)
    node("J_TSP", (j_tsp.x, j_tsp.y), "junction", "Simpang TSP 15K", elev=45.0)
    node("J_IMIP", main[-1], "checkpoint", "Gerbang IMIP", elev=8.0)

    def cut(line, a, b):
        pts = [line.interpolate(d) for d in np.linspace(a, b, max(2, int(abs(b - a) / 25) + 1))]
        return [(p.x, p.y) for p in pts]

    L = main_line.length
    seg_int = cut(main_line, 0, i_tsp)
    seg_ext = cut(main_line, i_tsp, L)

    # fasilitas dan titik kerja (piksel)
    node("LP209", P(503, 918), "loading_point", "Front EXC 209 (Pit BR1)", material="SAP", elev=70.0)
    node("LP213", P(700, 1098), "loading_point", "Front EXC 213 (Pit DS)", material="SAP", elev=65.0)
    node("DP_TSP", P(944, 684), "dump_point", "Dumping TSP 15K", material="SAP", elev=44.0)
    node("LP212", P(972, 692), "loading_point", "Front EXC 212 (TSP 15K)", material="SAP", elev=44.0)
    node("LP215", P(990, 676), "loading_point", "Front EXC 215 (TSP 15K)", material="SAP", elev=44.0)
    node("DP_IMIP", P(1745, 455), "dump_point", "Dumping IMIP", material="SAP", elev=6.0)
    node("J_FAC", P(935, 628), "junction", "Simpang Mess & Workshop", elev=46.0)
    node("WS", P(915, 612), "facility", "Workshop", facility="workshop", elev=46.0)
    node("FS", P(938, 606), "facility", "Fuel Station", facility="fuel_station", elev=46.0)
    node("PARK", P(905, 630), "facility", "Parkir Unit", facility="parking", elev=46.0)
    node("OFF", P(925, 598), "facility", "Mess STM & Control Room", facility="office", elev=47.0)
    node("PIT_BR23", P(372, 975), "pit_exit", "Mulut Pit BR 23", elev=75.0)

    edges = {}

    def edge(eid, a, b, pts, road, road_name, kind, kmh, width):
        line = LineString(pts)
        edges[eid] = dict(id=eid, a=a, b=b, line=line, road=road, road_name=road_name, kind=kind, kmh=kmh, width=width)

    edge("E01", "J_BR1", "J_TSP", seg_int, "HR-01", "Hauling Internal BR1 - TSP 15K", "haul", 40, 18)
    edge("E02", "J_TSP", "J_IMIP", seg_ext, "HR-02", "Hauling Eksternal TSP 15K - IMIP", "haul", 40, 18)
    xy = lambda n: nodes[n]["xy"]
    edge("E03", "J_BR1", "LP209", catmull([xy("J_BR1"), P(530, 885), xy("LP209")]), "AC-BR1", "Akses Front BR1", "access", 20, 14)
    edge("E04", "J_BR1", "LP213", catmull([xy("J_BR1"), P(578, 905), P(603, 962), P(632, 1015), P(662, 1058), xy("LP213")]),
         "HR-03", "Hauling Pit DS", "haul", 30, 16)
    edge("E05", "LP209", "PIT_BR23", catmull([xy("LP209"), P(470, 942), P(420, 965), xy("PIT_BR23")]),
         "AC-BR23", "Akses Pit BR 23", "access", 20, 12)
    edge("E06", "J_TSP", "DP_TSP", catmull([xy("J_TSP"), P(952, 665), xy("DP_TSP")]), "AC-TSP", "Akses TSP 15K", "access", 15, 16)
    edge("E07", "J_TSP", "LP212", catmull([xy("J_TSP"), P(966, 668), xy("LP212")]), "AC-TSP", "Akses TSP 15K", "access", 15, 16)
    edge("E08", "J_TSP", "LP215", catmull([xy("J_TSP"), P(978, 660), xy("LP215")]), "AC-TSP", "Akses TSP 15K", "access", 15, 16)
    edge("E09", "J_IMIP", "DP_IMIP", catmull([xy("J_IMIP"), P(1725, 445), xy("DP_IMIP")]), "AC-IMIP", "Akses Dumping IMIP", "access", 15, 18)
    # fasilitas: simpang di jalan utama dekat TSP
    jf = main_line.interpolate(main_line.project(Point(xy("J_FAC"))))
    nodes["J_FAC"]["xy"] = (jf.x, jf.y)
    i_fac = main_line.project(jf)
    # pecah E01 di simpang fasilitas
    edges["E01"]["line"] = LineString(cut(main_line, 0, i_fac))
    edges["E01"]["b"] = "J_FAC"
    edge("E10", "J_FAC", "J_TSP", cut(main_line, i_fac, i_tsp), "HR-01", "Hauling Internal BR1 - TSP 15K", "haul", 40, 18)
    for eid, n, via in [("E11", "PARK", P(918, 626)), ("E12", "WS", P(924, 618)), ("E13", "FS", P(938, 616)), ("E14", "OFF", P(930, 610))]:
        edge(eid, "J_FAC", n, catmull([xy("J_FAC"), via, xy(n)]), "AC-FAC", "Akses Mess & Workshop", "access", 15, 10)

    # panjang jalan disamakan dengan jarak plan klien: cuma jalan utama yang diliuk, akses pendek tetap
    length = lambda *ids: sum(edges[i]["line"].length for i in ids)
    avg = lambda a, b: (trips[a[0]] * a[1] + trips[b[0]] * b[1]) / (trips[a[0]] + trips[b[0]])
    share_ds = trips["EXC 213"] / (trips["EXC 209"] + trips["EXC 213"])
    fixed_int = length("E10", "E06") + (1 - share_ds) * length("E03")
    k_int = (TARGET_KM["internal"] * 1000 - fixed_int) / (length("E01") + share_ds * length("E04"))
    fixed_ext = length("E09") + avg(("EXC 212", length("E07")), ("EXC 215", length("E08")))
    # dekat simpang fasilitas dan TSP jalan dibiarkan lurus: liukan yang mepet jalan akses (batas 15 km/jam) membuat
    # truk di jalan utama terbaca lewat jalan akses dan dianggap overspeed
    for eid, target, seed, hold in [("E01", length("E01") * k_int, 101, (0, 1400)), ("E04", length("E04") * k_int, 104, (300, 0)),
                                    ("E02", TARGET_KM["external"] * 1000 - fixed_ext, 102, (1400, 0))]:
        edges[eid]["line"] = wind_to(edges[eid]["line"], target, seed, hold)
    ends = lambda e: (e["a"], e["b"])
    for eid in ("E01", "E04", "E02"):
        for o in edges.values():
            shared = [Point(nodes[n]["xy"]).buffer(1500) for n in ends(edges[eid]) if n in ends(o)]
            line = edges[eid]["line"].difference(unary_union(shared)) if shared else edges[eid]["line"]
            if o["id"] != eid and line.distance(o["line"]) < 80:
                raise ValueError(f"{eid} terlalu dekat dengan {o['id']}")
    main_line = LineString([*edges["E01"]["line"].coords, *list(edges["E10"]["line"].coords)[1:], *list(edges["E02"]["line"].coords)[1:]])
    return nodes, edges, main_line


def build_site(nodes, edges, main_line, fleets_cal):
    feats_nodes = []
    for n in nodes.values():
        props = {k: v for k, v in n.items() if k not in ("xy",)}
        feats_nodes.append(feature(Point(*n["xy"]), **props))
    feats_edges = []
    for e in edges.values():
        ea, eb = nodes[e["a"]]["elev"], nodes[e["b"]]["elev"]
        length = e["line"].length
        feats_edges.append(feature(e["line"], id=e["id"], road=e["road"], road_name=e["road_name"], from_node=e["a"], to_node=e["b"],
                                   kind=e["kind"], length_m=round(length, 1), speed_limit_kmh=e["kmh"], width_m=e["width"],
                                   grade_pct=round(abs(eb - ea) / max(length, 1) * 100, 2), two_way=True,
                                   from_elev_rl=ea, to_elev_rl=eb))

    # geofence
    gfs = []
    xy = lambda n: nodes[n]["xy"]
    for loader, lp in [("EXC 209", "LP209"), ("EXC 213", "LP213"), ("EXC 212", "LP212"), ("EXC 215", "LP215")]:
        gid = f"GF-LZ-EXC{loader.split()[1]}"
        gfs.append(feature(circle(*xy(lp), 70), id=gid, type="loading", name=f"Area Front {loader}", node=lp, material="SAP",
                           speed_limit_kmh=10, radius_m=70, load_min=fleets_cal[loader]["load_min"]))
    gfs.append(feature(circle(*xy("DP_TSP"), 110), id="GF-DZ-TSP15", type="dumping", name="Dumping TSP 15K", node="DP_TSP",
                       material="SAP", speed_limit_kmh=10, radius_m=110))
    gfs.append(feature(circle(*xy("DP_IMIP"), 140), id="GF-DZ-IMIP", type="dumping", name="Dumping IMIP", node="DP_IMIP",
                       material="SAP", speed_limit_kmh=10, radius_m=140))
    for nid, gid, nm, fac, r in [("WS", "GF-FC-WS", "Workshop", "workshop", 70), ("FS", "GF-FC-FS", "Fuel Station", "fuel_station", 45),
                                 ("PARK", "GF-FC-PARK", "Parkir Unit", "parking", 70), ("OFF", "GF-FC-OFF", "Mess STM & Control Room", "office", 60)]:
        props = dict(id=gid, type="facility", name=nm, facility=fac, node=nid)
        if fac == "fuel_station":
            props["speed_limit_kmh"] = 10
        gfs.append(feature(circle(*xy(nid), r), **props))
    gfs.append(feature(circle(*xy("J_IMIP"), 60), id="GF-CP-IMIP", type="checkpoint", name="Checkpoint Gerbang IMIP", node="J_IMIP", road="HR-02"))
    gfs.append(feature(circle(*xy("J_TSP"), 50), id="GF-CP-TSP", type="checkpoint", name="Checkpoint Simpang TSP 15K", node="J_TSP", road="HR-01"))

    # layout: pit berjenjang, TSP, IMIP, kolam, bangunan, label (lapisan sama dengan peta bka)
    P = px_xy
    pits = {
        "PIT-BR1": dict(name="Pit BR1", poly=blob(*P(495, 925), 1450, 2050, math.radians(20), 11), rim=95.0),
        "PIT-DS": dict(name="Pit DS", poly=blob(*P(712, 1110), 2050, 1550, math.radians(-10), 12), rim=88.0),
        "PIT-BR23": dict(name="Pit BR 23", poly=blob(*P(325, 985), 1500, 1900, math.radians(30), 13, amp=0.14), rim=105.0),
    }
    for p in pits.values():
        p["n"] = PIT_BENCHES
        p["floor"] = p["rim"] - BENCH_H * p["n"]
    tsp_poly = blob(*P(966, 680), 650, 420, math.radians(10), 14, amp=0.05)
    imip_poly = blob(*P(1752, 370), 3300, 4300, math.radians(-15), 15, amp=0.06)
    mess_poly = blob(*P(924, 614), 380, 300, math.radians(10), 16, amp=0.05)
    c = tsp_poly.centroid
    piles = [blob(c.x - 140 + 140 * i, c.y + 60 - 70 * i, 260, 55, math.radians(10), 51 + i, amp=0.03) for i in range(3)]
    ponds = {}
    for k, (pid, ang) in enumerate([("PIT-BR1", 200), ("PIT-DS", 40), ("PIT-BR23", 250)]):
        pc = pits[pid]["poly"].centroid
        floor = pits[pid]["poly"].buffer(-BENCH_S * (PIT_BENCHES - 1) - BENCH_F)
        a = math.radians(ang)
        sp = (pc.x + 0.35 * math.sqrt(floor.area / math.pi) * math.cos(a), pc.y + 0.35 * math.sqrt(floor.area / math.pi) * math.sin(a))
        ponds[f"SMP-{k + 1}"] = dict(name=f"Sump {pits[pid]['name']}", poly=blob(*sp, 150, 85, a, 44 + k, amp=0.1).intersection(floor))
    for k, xyk in enumerate([P(430, 1060), P(790, 1180), P(640, 860)], 1):
        ponds[f"KP{k}"] = dict(name=f"Kolam Pengendapan {k}", poly=blob(*xyk, 420, 250, math.radians(20 * k), 41 + k, amp=0.1))
    pads = {"TSP-15": tsp_poly, "IMIP": imip_poly, "MESS": mess_poly}
    buildings = []
    for nm, nid, w_, h_ in [("Workshop", "WS", 140, 60), ("Kantor & Control Room", "OFF", 110, 45), ("Kanopi Fuel Station", "FS", 60, 30)]:
        bx, by = xy(nid)
        buildings.append((nm, Polygon([(bx - w_ / 2, by - h_ / 2), (bx + w_ / 2, by - h_ / 2), (bx + w_ / 2, by + h_ / 2), (bx - w_ / 2, by + h_ / 2)])))
    rng = np.random.default_rng(77)
    bx0, by0, bx1, by1 = imip_poly.bounds
    while sum(1 for nm, _ in buildings if nm.startswith("Pabrik")) < 40:
        cx, cy = rng.uniform(bx0, bx1), rng.uniform(by0, by1)
        w_, h_ = rng.uniform(180, 420), rng.uniform(90, 220)
        g = Polygon([(cx - w_ / 2, cy - h_ / 2), (cx + w_ / 2, cy - h_ / 2), (cx + w_ / 2, cy + h_ / 2), (cx - w_ / 2, cy + h_ / 2)])
        if imip_poly.buffer(-200).contains(g) and not any(g.distance(b) < 120 for _, b in buildings) and main_line.distance(g) > 150:
            buildings.append((f"Pabrik IMIP {sum(1 for nm, _ in buildings if nm.startswith('Pabrik')) + 1}", g))

    layout = [feature(LineString(list(main_line.buffer(6000).simplify(400).exterior.coords)), layer="boundary", name="Area kerja MBMA (perkiraan)")]
    for pid, p in pits.items():
        layout.append(feature(p["poly"], layer="pit", id=pid, name=p["name"], rim_rl=p["rim"], floor_rl=p["floor"]))
        for k in range(p["n"]):
            top = p["rim"] - BENCH_H * k
            for r in rings_at(p["poly"], k * BENCH_S):
                layout.append(feature(r, layer="bench_crest", pit=pid, rl=top))
            for r in rings_at(p["poly"], k * BENCH_S + BENCH_F):
                layout.append(feature(r, layer="bench_toe", pit=pid, rl=top - BENCH_H))
        fl = p["poly"].buffer(-(p["n"] - 1) * BENCH_S - BENCH_F)
        fl = max(fl.geoms, key=lambda g: g.area) if fl.geom_type == "MultiPolygon" else fl
        layout.append(feature(fl, layer="pit_floor", pit=pid, rl=p["floor"]))
    for pid, g in pads.items():
        layout.append(feature(g, layer="pad", id=f"PAD-{pid}", name={"TSP-15": "TSP 15K", "IMIP": "Kawasan IMIP", "MESS": "Mess STM"}[pid]))
    for i, pl in enumerate(piles, 1):
        layout.append(feature(pl, layer="stockpile", id=f"SP-{i}", name=f"Stockpile Saprolit {i}", material="SAP"))
    for nm, g in buildings:
        layout.append(feature(g, layer="building", name=nm))
    for k, p in ponds.items():
        layout.append(feature(p["poly"], layer="pond", id=k, name=p["name"]))
    labels = [("Pit BR1", P(495, 905), "major"), ("Pit DS", P(712, 1130), "major"), ("Pit BR 23", P(325, 1000), "major"),
              ("TSP 15K", P(966, 712), "major"), ("Kawasan IMIP", P(1752, 330), "major"), ("Workshop", P(905, 600), "minor"),
              ("Kantor & Control Room", P(940, 585), "minor"), ("Fuel Station", P(952, 606), "minor"), ("Parkir Unit", P(893, 640), "minor")]
    for k, p in ponds.items():
        cc = p["poly"].centroid
        labels.append((p["name"], (cc.x, cc.y - (180 if k.startswith("SMP") else 400)), "minor"))
    for nm, (lx, ly), rank in labels:
        layout.append(feature(Point(lx, ly), layer="place_label", name=nm, rank=rank))
    site_geo = dict(pits=pits, pads=pads, piles=piles, ponds=ponds, buildings=buildings)

    # KM sepanjang jalan utama (dari Simpang Pit BR1)
    kms = []
    total = main_line.length
    k = 0.0
    while k <= total / 1000 + 1e-6:
        p = main_line.interpolate(k * 1000)
        lab = f"KM {int(k)}" if k == int(k) else f"KM {str(k).replace('.', ',')}"
        kms.append(feature(p, id=f"KM-HR-{int(k * 10):04d}", road="HR-01" if k * 1000 <= main_line.project(Point(*xy("J_TSP"))) else "HR-02",
                           km=k, label=lab, major=(k % 5 == 0)))
        k = round(k + 1.0, 1)

    return feats_nodes, feats_edges, gfs, layout, kms, site_geo


# =========================================================================== RUTE
def build_routes(nodes, edges, fleets):
    G = nx.Graph()
    for e in edges.values():
        G.add_edge(e["a"], e["b"], eid=e["id"], w=e["line"].length)
    routes = []
    for f in fleets:
        for kind, a, b in [("haul", f["load_node"], f["dump_node"]), ("return", f["dump_node"], f["load_node"])]:
            path = nx.shortest_path(G, a, b, weight="w")
            es, length = [], 0.0
            for u, v in zip(path, path[1:]):
                ed = edges[G[u][v]["eid"]]
                es.append({"edge": ed["id"], "dir": "forward" if ed["a"] == u else "reverse"})
                length += ed["line"].length
            rid = f"R-{f['id']}-{'HAUL' if kind == 'haul' else 'RETURN'}"
            nm = f"{nodes[a]['name']} ke {nodes[b]['name']}"
            routes.append(dict(id=rid, fleet=f["id"], kind=kind, name=nm, from_node=a, to_node=b, nodes=path, edges=es, length_m=round(length, 1)))
            f["haul_route" if kind == "haul" else "return_route"] = rid
            if kind == "haul":
                f["_haul_m"] = length
    return routes


# =========================================================================== BASEMAP
def render_basemap(edges, geo, main_line):
    """
    Basemap sama gaya dan warna dengan tools/site/generate_site.py (bka). Peta MBMA 7x lebih luas dari bka di gambar
    4096 px, jadi tekstur, bayangan, dan jenjang dihitung di skala piksel bka (VPX = 1,5625 m per piksel "semu"):
    di layar, hutan, lereng, dan pit terlihat sama dengan peta bka, bukan versi buram yang diperkecil.
    """
    NX = 4096
    PX = W / NX
    NY = int(round(H / PX))
    VPX = 6400.0 / 4096  # ukuran piksel peta bka
    RNG = np.random.default_rng(20261221)
    xs = ((np.arange(NX) + 0.5) * PX).astype(np.float32)
    ys = (H - (np.arange(NY) + 0.5) * PX).astype(np.float32)

    def mask_of(geom):
        img = Image.new("L", (NX, NY), 0)
        dr = ImageDraw.Draw(img)
        polys = geom.geoms if geom.geom_type in ("MultiPolygon", "GeometryCollection") else [geom]
        for p in polys:
            if p.geom_type != "Polygon" or p.is_empty:
                continue
            dr.polygon([(x / PX, (H - y) / PX) for x, y in p.exterior.coords], fill=255)
            for hole in p.interiors:
                dr.polygon([(x / PX, (H - y) / PX) for x, y in hole.coords], fill=0)
        return np.asarray(img) > 127

    def edt_in(m):  # jarak ke dalam, meter asli
        return (ndimage.distance_transform_edt(m) * PX).astype(np.float32)

    def edt_out_px(m):  # jarak ke luar, piksel
        return ndimage.distance_transform_edt(~m).astype(np.float32)

    def noise(sigma):
        a = ndimage.gaussian_filter(RNG.standard_normal((NY, NX)).astype(np.float32), sigma)
        return a / (a.std() + 1e-6)

    # medan (RL semu, skala bka): bukit lebar + noise, turun ke pantai timur laut
    jx, jy = np.meshgrid(np.arange(NX, dtype=np.float32), np.arange(NY, dtype=np.float32))
    z = np.full((NY, NX), 62.0, np.float32)
    for _ in range(26):
        cx, cy = RNG.uniform(0, NX), RNG.uniform(0, NY)
        sg, a = RNG.uniform(250, 650), RNG.uniform(-18, 40)
        z += a * np.exp(-((jx - cx) ** 2 + (jy - cy) ** 2) / (2 * sg * sg))
    coast = (jx / NX) * 0.75 + (1 - jy / NY) * 0.6
    z -= 35 * np.clip((coast - 0.85) / 0.3, 0, 1)
    del jx, jy, coast
    z += 10.0 * noise(70) + 4.0 * noise(34) + 1.4 * noise(14)
    # laut di timur laut, di luar kawasan IMIP
    sea = (xs[None, :] - (W - 2600)) + (ys[:, None] - (H - 2600)) * 0.9 > 2600
    sea = ndimage.binary_opening(sea, iterations=2) & ~mask_of(geo["pads"]["IMIP"].buffer(300))

    pit_mask = np.zeros((NY, NX), bool)
    for p in geo["pits"].values():
        m = mask_of(p["poly"])
        pit_mask |= m
        d = edt_in(m)
        k = np.floor(d / BENCH_S)
        r = d - k * BENCH_S
        zp = p["rim"] - BENCH_H * k - BENCH_H * np.clip(r / BENCH_F, 0, 1)
        zp = np.where(k >= p["n"], p["floor"], zp)
        zp = np.minimum(zp, p["rim"])
        w = np.exp(-edt_out_px(m) * VPX / 45.0)
        z = np.where(m, zp, z * (1 - w) + p["rim"] * w).astype(np.float32)

    pad_mask = np.zeros((NY, NX), bool)
    for g in geo["pads"].values():
        m = mask_of(g.buffer(40))
        pad_mask |= m
        w = np.where(m, 1.0, np.exp(-edt_out_px(m) * VPX / 30.0))
        z = (z * (1 - w) + 48.0 * w).astype(np.float32)
    pile_mask = np.zeros((NY, NX), bool)
    for pl in geo["piles"]:
        m = mask_of(pl)
        pile_mask |= m
        z += np.where(m, np.minimum(edt_in(m) / PX * VPX * 0.38, 14.0), 0).astype(np.float32)
    pond_mask = np.zeros((NY, NX), bool)
    for pd in geo["ponds"].values():
        m = mask_of(pd["poly"])
        pond_mask |= m
        z = np.where(m, np.minimum(z, 40.0), z)
    z = np.where(sea, np.minimum(z, 0.0), z).astype(np.float32)

    zf = ndimage.gaussian_filter(z, 0.7)
    dzdx = np.gradient(zf, VPX, axis=1)
    dzdy = -np.gradient(zf, VPX, axis=0)
    EXAG = 2.8
    nxv, nyv = -EXAG * dzdx, -EXAG * dzdy
    nlen = np.sqrt(nxv ** 2 + nyv ** 2 + 1)
    az, alt = math.radians(315), math.radians(42)
    Lx, Ly, Lz = math.cos(alt) * math.sin(az), math.cos(alt) * math.cos(az), math.sin(alt)
    hs = np.clip((nxv * Lx + nyv * Ly + Lz) / nlen, 0, 1).astype(np.float32)
    hs_flat = Lz
    del dzdx, dzdy, nxv, nyv, nlen

    # tutupan lahan: bukaan tambang bertepi acak, koridor jalan
    road_union = unary_union([e["line"] for e in edges.values()])
    core = unary_union([p["poly"] for p in geo["pits"].values()])
    core_mask = mask_of(core)
    road_clear = mask_of(road_union.buffer(14 * PX))
    pads_union = mask_of(unary_union(list(geo["pads"].values())).buffer(3 * PX))
    cnoise = noise(6)
    clear_mask = ((edt_out_px(core_mask) * VPX) < 70 + 25 * cnoise) | pads_union | road_clear
    building_mask = mask_of(unary_union([g for _, g in geo["buildings"]]))

    road_img = Image.new("L", (NX, NY), 0)
    berm_img = Image.new("L", (NX, NY), 0)
    dr_road, dr_berm = ImageDraw.Draw(road_img), ImageDraw.Draw(berm_img)
    for e in edges.values():
        pts = [(x / PX, (H - y) / PX) for x, y in e["line"].coords]
        main_road = e["kind"] == "haul"
        dr_berm.line(pts, fill=255, width=11 if main_road else 8, joint="curve")
        dr_road.line(pts, fill=255, width=6 if main_road else 4, joint="curve")
    road_mask = np.asarray(road_img) > 127
    berm_mask = (np.asarray(berm_img) > 127) & ~road_mask

    forest_mask = ~(clear_mask | pit_mask | pad_mask | pond_mask | sea)
    forest_soft = ndimage.gaussian_filter(forest_mask.astype(np.float32), 1.6)
    canopy_h = forest_soft * (18.0 + 3.0 * noise(2.4) + 2.4 * noise(7))
    cdx = np.gradient(canopy_h, VPX, axis=1)
    cdy = -np.gradient(canopy_h, VPX, axis=0)
    cn = np.sqrt(cdx ** 2 + cdy ** 2 + 1)
    canopy_shade = (np.clip((-cdx * Lx - cdy * Ly + Lz) / cn, 0, 1) / hs_flat).astype(np.float32)
    del cdx, cdy, cn, canopy_h
    fine, clump, grain = noise(1.1), noise(5), noise(2.2)

    def hexrgb(hx):
        hx = hx.lstrip("#")
        return np.array([int(hx[i:i + 2], 16) for i in (0, 2, 4)], np.float32) / 255.0

    # palet sama persis dengan tools/site/generate_site.py
    THEMES = {
        "dark": dict(forest="#1a261d", forest_hi="#223127", cleared="#2b2822", pit="#3b352e", pit_deep="#2b2824",
                     pad="#36332d", road="#5a5347", berm="#22201c", water="#13282a", water_edge="#1d393b",
                     pile="#1f1d1a", building="#46423b", shade_lo=0.42, shade_gain=0.95, tex=0.06, canopy=0.55),
        "light": dict(forest="#cad3c4", forest_hi="#d2dacc", cleared="#ddd8cd", pit="#d7cdba", pit_deep="#c8bfae",
                      pad="#e4e1d9", road="#f4f1ea", berm="#c4bdaf", water="#a9c6c7", water_edge="#bcd3d3",
                      pile="#6b665f", building="#c9c4ba", shade_lo=0.78, shade_gain=0.36, tex=0.02, canopy=0.12),
    }
    water_mask = pond_mask | sea
    wf = np.clip(ndimage.distance_transform_edt(water_mask) * VPX / 25.0, 0, 1)[..., None]
    for theme, T in THEMES.items():
        img = np.empty((NY, NX, 3), np.float32)
        canopy = np.clip(0.5 + 0.5 * np.tanh(0.8 * clump), 0, 1)[..., None]
        img[:] = hexrgb(T["forest"]) * (1 - canopy) + hexrgb(T["forest_hi"]) * canopy
        img *= (1 + T["tex"] * fine)[..., None]
        img[clear_mask] = hexrgb(T["cleared"]) * (1 + 0.5 * T["tex"] * grain[clear_mask])[..., None]
        depth = np.clip((90 - z) / 90, 0, 1)
        pcol = hexrgb(T["pit"]) * (1 - depth[..., None]) + hexrgb(T["pit_deep"]) * depth[..., None]
        img[pit_mask] = pcol[pit_mask] * (1 + 0.45 * T["tex"] * grain[pit_mask])[..., None]
        img[pad_mask] = hexrgb(T["pad"]) * (1 + 0.3 * T["tex"] * grain[pad_mask])[..., None]
        img[pile_mask] = hexrgb(T["pile"]) * (1 + 0.5 * T["tex"] * fine[pile_mask])[..., None]
        img[building_mask] = hexrgb(T["building"])
        img[berm_mask] = hexrgb(T["berm"])
        img[road_mask] = hexrgb(T["road"]) * (1 + 0.25 * T["tex"] * grain[road_mask])[..., None]
        shade = (T["shade_lo"] + T["shade_gain"] * hs) / (T["shade_lo"] + T["shade_gain"] * hs_flat)
        shade = shade * (1 + T["canopy"] * (canopy_shade - 1))
        img *= shade[..., None]
        wcol = hexrgb(T["water_edge"]) * (1 - wf) + hexrgb(T["water"]) * wf
        img[water_mask] = wcol[water_mask]
        img = np.clip(img, 0, 1)
        out = Image.fromarray((img * 255 + 0.5).astype(np.uint8), "RGB")
        out.save(SITE / f"basemap-{theme}@2x.webp", "WEBP", quality=80, method=4)
        out.resize((NX // 2, NY // 2), Image.LANCZOS).save(SITE / f"basemap-{theme}.webp", "WEBP", quality=82, method=4)
        if theme == "dark":
            out.resize((1600, int(1600 * NY / NX)), Image.LANCZOS).save(SITE / "preview.jpg", quality=82)

    # kontur 5 m (RL semu) di luar area tambang, seperti peta bka
    step = 4
    zs = ndimage.gaussian_filter(z, 2.0)[::step, ::step]
    excl = (mask_of(core.buffer(20 * PX)) | pad_mask | pond_mask | sea)[::step, ::step]
    cg = contourpy.contour_generator(xs[::step], ys[::step], np.ma.array(zs, mask=excl), line_type="Separate")
    contours = []
    for lvl in range(5, 200, 5):
        for seg in cg.lines(lvl):
            if len(seg) < 6:
                continue
            line = LineString(seg).simplify(PX * 1.5)
            if line.length < 120 / VPX * PX:
                continue
            contours.append(feature(line, layer="contour", rl=lvl, index=(lvl % 25 == 0)))
    return NX, NY, PX, contours



# =========================================================================== P2H
def build_p2h(path: Path):
    """Form P2H klien (sheet `P2H DT WT FT ...`, FR.STM.MO-002) jadi template untuk dump truck (DTS/DTSA)."""
    wb = openpyxl.load_workbook(path, data_only=False)
    ws = next(w for w in wb.worksheets if w.title.strip().upper().startswith("P2H DT"))
    clean = lambda v: " ".join(str(v).split()) if v is not None else ""
    head = {}
    for row in ws.iter_rows(min_row=1, max_row=5, values_only=True):
        vals = [clean(v) for v in row if v is not None]
        for i, v in enumerate(vals):
            if v in ("No. Dok.", "Revisi", "Tanggal Terbit") and i + 1 < len(vals):
                head[v] = vals[i + 1].lstrip(": ").strip()
            if v.startswith("PEMERIKSAAN PERAWATAN HARIAN"):
                head["title"] = v
    sections, items, notes = [], [], []
    sec, seq, no, in_notes = None, 0, 0, False
    for row in ws.iter_rows(min_row=14, values_only=True):
        vals = [v for v in row if v is not None and clean(v) != ""]
        if not vals:
            continue
        first = clean(vals[0])
        if first.startswith("Penting"):
            in_notes = True
            continue
        if in_notes:
            text = clean(vals[-1]) if isinstance(vals[0], (int, float)) else first
            if text.startswith("Kode Bahaya") or text.startswith("P2H") or text.startswith("Salinan") or text.startswith("Mengoperasikan"):
                notes.append(text)
            continue
        if len(first) == 1 and first.isalpha() and len(vals) >= 2:
            sec = first
            sections.append(dict(code=sec, title=clean(vals[1])))
            continue
        codes = [clean(v) for v in vals[1:] if clean(v) in ("AA", "A", "B", "C")]
        if sec and codes:
            seq += 1
            no = int(vals[0]) if isinstance(vals[0], (int, float)) else no + 1
            label = re.sub(r"\[\s*(.*?)\s*\]", r"[\1]", clean(vals[1]))
            items.append(dict(section=sec, seq=seq, no=no, label=label, label_raw=str(vals[1]), danger_code=codes[0], pic=None))
    return dict(id="P2H-DT", doc_no=head.get("No. Dok."), revision=head.get("Revisi"), issued=head.get("Tanggal Terbit"),
                company="PT. SINAR TERANG MANDIRI TBK", title=head.get("title", "P2H DUMP TRUCK"),
                unit_classes=["dump_truck"], unit_types=["DTS", "DTSA"],
                danger_codes={"AA": dict(action="stop", label="Unit harus diperbaiki sebelum dioperasikan (stop operasi)"),
                              "A": dict(action="fix_24h", label="Kerusakan harus diperbaiki dalam 1 x 24 jam")},
                sections=sections, items=items, notes=notes, source=dict(file=path.name, sheet=ws.title.strip()))


# =========================================================================== FLEET
def plan_fleets(prod, haulers):
    """Peta, 4 fleet, rute, dan kalibrasi kasar dari panjang rute (DT 46 t, isi 30 km/jam, kosong 40 km/jam)."""
    obs = collections.defaultdict(lambda: collections.Counter())
    for p in prod:
        obs[p["loader"]][p["hauler"]] += p["trips"]
    nodes, edges, main_line = build_map({k: sum(v.values()) for k, v in obs.items()})
    fleets = []
    for fid, loader, lp, dp, gfl, gfd in [("F1", "EXC 209", "LP209", "DP_TSP", "GF-LZ-EXC209", "GF-DZ-TSP15"),
                                          ("F2", "EXC 213", "LP213", "DP_TSP", "GF-LZ-EXC213", "GF-DZ-TSP15"),
                                          ("F3", "EXC 212", "LP212", "DP_IMIP", "GF-LZ-EXC212", "GF-DZ-IMIP"),
                                          ("F4", "EXC 215", "LP215", "DP_IMIP", "GF-LZ-EXC215", "GF-DZ-IMIP")]:
        fleets.append(dict(id=fid, name=f"Fleet {loader}", material="SAP", pit=LOADERS[loader], dump="TSP_15" if dp == "DP_TSP" else "IMIP",
                           haul_group="internal" if dp == "DP_TSP" else "external",
                           load_node=lp, load_geofence=gfl, dump_node=dp, dump_geofence=gfd, active=True,
                           note=("Internal: " if fid in ("F1", "F2") else "Eksternal: ") + f"{loader}, data Daily Report STM 1 sampai 20 Des 2026.",
                           _loader=loader))
    routes = build_routes(nodes, edges, fleets)
    days = collections.defaultdict(set)
    for p in prod:
        days[p["loader"]].add(p["date"])
    shifts_of = collections.defaultdict(set)
    for p in prod:
        shifts_of[p["loader"]].add((p["date"], p["shift"]))
    fleets_cal = {}
    taken = {}
    for f in fleets:
        loader = f["_loader"]
        km = f["_haul_m"] / 1000
        load_min, dump_min = 4.0, 1.5
        haul_min, ret_min = km / 30 * 60, km / 40 * 60
        cycle = load_min + haul_min + dump_min + ret_min
        # Truk jalan = yang cukup untuk ritase per shift data klien di siklus peta ini (570 menit efektif + 10%).
        # Jalan peta lebih pendek dan tanpa antrean timbangan, jadi kalau semua 191 truk jalan, excavator jadi
        # antrean panjang di jalan. Sisanya cadangan: Standby S06 (menunggu perintah) di parkir, bisa di-dispatch.
        tps = sum(obs[loader].values()) / max(1, len(shifts_of[loader]))
        need = math.ceil(tps * cycle / 570 * 1.1)
        for t in sorted(obs[loader], key=lambda x: (-obs[loader][x], x)):
            if len([k for k, v in taken.items() if v == f["id"]]) >= need:
                break
            if t not in taken:
                taken[t] = f["id"]
        trucks = [t for t in haulers if taken.get(t) == f["id"]]
        trips_total = sum(obs[loader].values())
        nd = max(1, len(days[loader]))
        per_truck_shift = round(trips_total / max(1, len(obs[loader])) / nd / 2, 1)
        mf = round(len(trucks) * load_min / cycle, 2)
        cal = dict(truck_model="DTS", trucks=len(trucks), passes_per_truck=4, loader_model="EXC", haul_km=round(km, 2), load_min=load_min,
                   haul_loaded_min=round(haul_min, 1), dump_min=dump_min, return_empty_min=round(ret_min, 1),
                   cycle_time_min_no_queue=round(cycle, 1), match_factor=mf, queue_min_per_cycle_est=0.0,
                   loader_hang_min_per_truck_cycle_est=0.0, productivity_per_hour=round(min(len(trucks), cycle / load_min) * 46 * 60 / cycle),
                   unit="TON", per_shift_est=round(min(len(trucks), cycle / load_min) * 46 * 60 / cycle * 10.5),
                   ritase_per_truck_per_shift=round(10.5 * 60 / cycle, 1), fuel_ratio_est=0.5,
                   note="Perkiraan kasar dari panjang jalan peta kerangka (DT 46 t, isi 30 km/jam, kosong 40 km/jam). "
                        f"Data klien: rata-rata {per_truck_shift} ritase per truk per shift.")
        f["initial_trucks"] = trucks
        f["observed"] = dict(days=nd, trips=trips_total, trucks=len(obs[loader]), ritase_per_truck_per_shift=per_truck_shift)
        f["calibration"] = cal
        fleets_cal[loader] = cal
    truck_fleet = {t: taken.get(t) for t in haulers}
    for f in fleets:
        f.pop("_loader", None)
        f.pop("_haul_m", None)
    # urutan kunci seperti fleets.json lain
    fleets = [{k: f[k] for k in ["id", "name", "material", "pit", "dump", "haul_group", "load_node", "load_geofence", "dump_node", "dump_geofence",
                                  "active", "note", "haul_route", "return_route", "initial_trucks", "observed", "calibration"]} for f in fleets]
    return nodes, edges, main_line, fleets, routes, fleets_cal, truck_fleet


def initial_of(fleets, fid):
    """Status awal unit: truk fleet mulai operasi di front-nya, cadangan Standby S06 di Parkir Unit."""
    if not fid:
        return dict(node="PARK", status="standby", reason_code="S06")
    return dict(node=next(f["load_node"] for f in fleets if f["id"] == fid), status="operating", reason_code=None)


def write_map(nodes, edges, main_line, routes, built):
    """Render basemap dan tulis semua file `site/` kecuali name-map."""
    feats_nodes, feats_edges, gfs, layout, kms, site_geo = built
    SITE.mkdir(parents=True, exist_ok=True)
    NX, NY, PX, contours = render_basemap(edges, site_geo, main_line)
    tl, tr_, br, bl = ll(0, H), ll(W, H), ll(W, 0), ll(0, 0)
    center = ll(W / 2, H / 2)
    km_main = main_line.length
    node_km = {nid: round(main_line.project(Point(*n["xy"])) / 1000, 2) for nid, n in nodes.items()
               if main_line.distance(Point(*n["xy"])) < 5}
    meta = dict(site="Site MBMA (Hauling Saprolite)", crs="EPSG:4326", origin_sw=list(bl), size_m=[round(W, 1), round(H, 1)],
                bounds=[bl[0], bl[1], tr_[0], tr_[1]], center=list(center),
                view=dict(zoom=10.6, min_zoom=9.5, max_zoom=19, bearing=0),
                basemap=dict(dark=dict(url="basemap-dark.webp", url_2x="basemap-dark@2x.webp"),
                             light=dict(url="basemap-light.webp", url_2x="basemap-light@2x.webp"),
                             coordinates=[list(tl), list(tr_), list(br), list(bl)], pixel_size_m=round(PX, 3),
                             note="Pakai sebagai MapLibre image source. coordinates = TL, TR, BR, BL. Medan dikarang, gaya sama dengan bka."),
                elevation=dict(min_rl=-5.0, max_rl=400.0, unit="m (RL)"),
                hr01_length_m=round(km_main, 1), hr01_node_km=node_km,
                source="Kerangka dari screenshot Google Earth (Abel 21 Des 2026) + KMZ PIT_BR23_180126; ganti dengan garis survey.")

    write_json(SITE / "site-meta.json", meta)
    write_json(SITE / "road-nodes.geojson", fc(feats_nodes))
    write_json(SITE / "road-network.geojson", fc(feats_edges), compact=True)
    write_json(SITE / "geofences.geojson", fc(gfs), compact=True)
    write_json(SITE / "site-layout.geojson", fc(layout), compact=True)
    write_json(SITE / "km-markers.geojson", fc(kms))
    write_json(SITE / "cameras.geojson", fc([]))
    write_json(SITE / "contours.geojson", fc(contours), compact=True)
    write_json(SITE / "routes.json", dict(routes=routes))
    return NX, NY, PX


def report_map(fleets, main_line, NX, NY, PX):
    rep = [f"- Peta: {W / 1000:.1f} x {H / 1000:.1f} km, jalan utama {main_line.length / 1000:.1f} km, basemap {NX} x {NY} px ({PX:.1f} m/px)", ""]
    for f in fleets:
        c = f["calibration"]
        rep.append(f"- {f['id']} {f['name']}: {c['trucks']} truk awal, jarak {c['haul_km']} km, siklus {c['cycle_time_min_no_queue']} mnt, "
                   f"data {f['observed']['ritase_per_truck_per_shift']} rit/truk/shift")
    return rep


def rebuild_map():
    """`--peta`: peta, rute, fleet, dan fleet awal unit dibangun ulang dari JSON hasil build (Excel tidak perlu)."""
    read = lambda name: json.loads((OUT / name).read_text(encoding="utf-8"))
    prod, units = read("production.json")["rows"], read("units.json")["units"]
    haulers = [u["id"] for u in units]
    nodes, edges, main_line, fleets, routes, fleets_cal, truck_fleet = plan_fleets(prod, haulers)
    size = write_map(nodes, edges, main_line, routes, build_site(nodes, edges, main_line, fleets_cal))
    for u in units:
        u["fleet_id"] = truck_fleet[u["id"]]
        u["initial"] = initial_of(fleets, u["fleet_id"])
    write_json(OUT / "units.json", dict(units=units))
    write_json(OUT / "fleets.json", dict(fleets=fleets))
    # laporan build: baris truk dan peta diganti, ringkasan data Excel tetap
    lines = (OUT / "report.md").read_text(encoding="utf-8").splitlines()
    head = lines[: next(i for i, x in enumerate(lines) if x.startswith("- Peta:"))]
    on = sum(1 for u in units if u["fleet_id"])
    head = [f"- Truk jalan {on}, cadangan Standby S06 di parkir {len(units) - on}" if x.startswith("- Truk jalan") else x for x in head]
    rep = head + report_map(fleets, main_line, *size)
    (OUT / "report.md").write_text("\n".join(rep) + "\n", encoding="utf-8")
    print("\n".join(rep))


# =========================================================================== MAIN
FIRST = ["Agus", "Budi", "Candra", "Dedi", "Eko", "Fajar", "Gilang", "Hendra", "Irfan", "Joko", "Kurniawan", "Lukman",
         "Muhammad", "Nanda", "Oki", "Putra", "Rahmat", "Rizki", "Sandi", "Taufik", "Udin", "Wahyu", "Yusuf", "Zainal",
         "Arif", "Bayu", "Dimas", "Fikri", "Hadi", "Ilham", "Jefri", "Kevin", "Laode", "Mansur", "Nurdin", "Ramli",
         "Syahrul", "Tamrin", "Wawan", "Yudi", "Asri", "Basri", "Haris", "Imran", "Jamal", "Kasim", "Lahmudin", "Mustafa"]
LAST = ["Saputra", "Pratama", "Hidayat", "Lamadi", "Tamburaka", "Lasaba", "Nur", "Ramadhan", "Wijaya", "Setiawan",
        "Gunawan", "Halim", "Rauf", "Sulaiman", "Siregar", "Lubis", "Pasaribu", "Rante", "Pongsibanne", "Manurung",
        "Daeng", "Lahiya", "Bachtiar", "Kadir", "Yamin", "Tahir", "Rasyid", "Laupe", "Sallo", "Tombili"]


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    if sys.argv[1] == "--peta":
        rebuild_map()
        return
    src = Path(sys.argv[1])
    # argumen kedua (opsional): form P2H klien `Timesheet_dan_P2H_DTS.xlsx`
    prod_raw, hm_raw, fuel_raw, swapped = read_excel(src)
    print(f"prod {len(prod_raw)} baris (tanggal internal dibalik {swapped}), hm {len(hm_raw)}, fuel {len(fuel_raw)}")

    # ---------------------------------------------------------------- produksi
    prod = []
    hauler_loader = collections.defaultdict(collections.Counter)
    last_day = collections.defaultdict(lambda: ("", None))
    for cat, d, r in prod_raw:
        loader, hauler = unit_id(r[2]), unit_id(r[5])
        if loader not in LOADERS or not hauler:
            continue
        trips = int(r[6] or 0)
        if trips <= 0:
            continue
        ton_raw = float(r[7] or 0)
        date = ymd(d)
        prod.append(dict(date=date, shift=shift_code(r[1]), loader=loader, hauler=hauler, area="HAULING", category=cat,
                         pit=LOADERS[loader], pit_area=LOADERS[loader], block_id=None, material="SAP", material_raw="SAPROLITE",
                         remarks=None, dump="TSP_15" if cat == "INTERNAL" else "IMIP", trips=trips, ton=None, ton_wbn=round(ton_raw, 2),
                         ton_raw=round(ton_raw, 2), bcm=None, status_block=None, blasting=False, ng=None, status_dome=None))
        hauler_loader[hauler][loader] += trips
        if date >= last_day[hauler][0]:
            last_day[hauler] = (date, loader)
    haulers = sorted(hauler_loader, key=lambda s: (s.split()[0], int(s.split()[1]) if s.split()[1].isdigit() else 0))
    # payload nominal per jenis truk dari ton per trip data
    tpt = collections.defaultdict(list)
    for p in prod:
        tpt[p["hauler"].split()[0]].append(p["ton_raw"] / p["trips"])
    payload = {k: round(float(np.median(v)), 1) for k, v in tpt.items()}
    for p in prod:
        p["ton"] = round(p["trips"] * payload[p["hauler"].split()[0]], 2)
        p["bcm"] = round(p["ton"] / 1.86, 3)
    print("payload nominal", payload, "unit", len(haulers))

    # fleet awal truk: excavator terakhir yang memuatnya
    fleet_of_loader = {"EXC 209": "F1", "EXC 213": "F2", "EXC 212": "F3", "EXC 215": "F4"}
    truck_fleet = {t: fleet_of_loader[last_day[t][1]] for t in haulers}

    # ---------------------------------------------------------------- peta + rute
    nodes, edges, main_line, fleets, routes, fleets_cal, truck_fleet = plan_fleets(prod, haulers)
    feats_nodes, feats_edges, gfs, layout, kms, site_geo = build_site(nodes, edges, main_line, fleets_cal)

    # ---------------------------------------------------------------- HM, BBM
    hm_rows, hm_last = [], {}
    clamped = 0
    for r in hm_raw:
        u = unit_id(r[2])
        if u not in truck_fleet:
            continue
        hs_, he_ = r[4], r[5]
        hs_ = float(hs_) if isinstance(hs_, (int, float)) and hs_ > 0 else None
        he_ = float(he_) if isinstance(he_, (int, float)) and he_ > 0 else None
        num = lambda v: max(0.0, float(v)) if isinstance(v, (int, float)) else 0.0
        # data klien sering lebih dari 12 jam per shift (standby diisi 12, kadang minus): WH dulu, lalu breakdown,
        # standby mengisi sisa
        wh = min(num(r[6]), 12.0)
        bd = min(num(r[7]), 12.0 - wh)
        sb = min(num(r[8]), 12.0 - wh - bd)
        clamped += (wh, bd, sb) != (num(r[6]), num(r[7]), num(r[8]))
        hm_rows.append(dict(date=ymd(r[0]), shift=shift_code(r[1]), unit=u, operator_raw=None, operators=[], area="HAULING",
                            hm_start=hs_, hm_end=he_, wh=round(wh, 2), breakdown_h=round(bd, 2),
                            standby_h=round(sb, 2), km_start=0.0, km_end=0.0,
                            activity=None, breakdown_reason=None, standby_reason=None, rit=None, department="HAULING",
                            vendor=None, remarks=str(r[9]) if r[9] else None, split=False))
        if he_:
            hm_last[u] = max(hm_last.get(u, 0), he_)
    fuel_rows = []
    for r in fuel_raw:
        u = unit_id(r[2])
        if u not in truck_fleet or not isinstance(r[3], (int, float)) or r[3] <= 0:
            continue
        fuel_rows.append(dict(date=ymd(r[0]), shift=shift_code(r[1]), unit=u, hm=None, liters=float(r[3]), department="HAULING",
                              work_area="HAULING", location="FS", location_raw=None, type_unit=u.split()[0]))

    # ---------------------------------------------------------------- operator dummy + unit
    operators, units = [], []
    n = 0
    for t in haulers:
        ops = {}
        for crew in ("A", "B"):
            n += 1
            oid = f"OPR-M{n:04d}"
            name = f"{FIRST[h(t + crew + 'f') % len(FIRST)]} {LAST[h(t + crew + 'l') % len(LAST)]}"
            operators.append(dict(id=oid, name=name, employee_no=f"MBMA-{n:04d}", crew=crew, role="driver", primary_class="dump_truck",
                                  primary_model=t.split()[0], shifts_seen=0, pin_demo="1234"))
            ops[crew] = oid
        for r in hm_rows:
            if r["unit"] == t:
                r["operators"] = [ops["A" if r["shift"] == "DS" else "B"]]
        fid = truck_fleet[t]
        main_loader = hauler_loader[t].most_common(1)[0][0]
        tag = t.replace(" ", "")
        units.append(dict(id=t, **{"class": "dump_truck"}, model_id=t.split()[0], type_unit=t.split()[0], type_guessed=False,
                          department="HAULING", area="INTERNAL" if main_loader in INTERNAL else "EXTERNAL",
                          haul_group="internal" if main_loader in INTERNAL else "external", source="Daily Report STM",
                          year=None, hm_start=hm_last.get(t, 0.0), fleet_id=fid, role=None, status_hint=None, hm_remarks=None,
                          initial=initial_of(fleets, fid),
                          devices=dict(gps_imei=f"86{h(t, 13):013d}", fuel_flow_meter=f"FFM-{tag}", dashcam=f"DCM-{tag}",
                                       tablet=f"TAB-{tag}", payload_source="nominal"),
                          operators=ops))

    models = []
    for k in sorted(payload):
        models.append(dict(id=k, cls="dump_truck", brand="Generik", model=f"Dump truck saprolite {payload[k]:g} t ({k})",
                           icon="dump_truck_mid", type_unit=k, tank_l=400,
                           fuel=dict(working_lph=18.0, idle_lph=3.5, max_lph=28.0, return_ratio=0.5),
                           fuel_basis="perkiraan (data BBM klien per shift, tanpa flow meter)", rated_payload_t=payload[k],
                           payload={"SAP": payload[k]}, payload_unit={"SAP": "TON"}, payload_source="nominal",
                           speed=dict(loaded_flat=30, loaded_up8=12, empty_flat=40, empty_up8=20, down_loaded_max=25, down_empty_max=35),
                           dump_s=60))
    models.append(dict(id="EXC", cls="excavator", brand="Generik", model="Excavator (ukuran tidak tercatat)", icon="excavator",
                       type_unit="EXC", tank_l=600, fuel=dict(working_lph=25.0, idle_lph=5.0, max_lph=38.0, return_ratio=0.5),
                       fuel_basis="perkiraan", bucket_m3=2.0, cycle_s=22, passes={k: 4 for k in payload}))

    # ---------------------------------------------------------------- site.json, komoditas, dll
    wbn_site = json.loads((ROOT / "data/profiles/wbn/site.json").read_text())
    site = dict(wbn_site)
    site["site"] = dict(code="MBMA", name="Site MBMA (Hauling Saprolite)", is_fictional=False, region="Morowali, Sulawesi Tengah",
                        timezone="Asia/Makassar", tz_label="WITA", locale="id-ID", map_meta="data/profiles/mbma/site/site-meta.json")
    site["commodity_profile"] = "nickel_mbma"
    total_trips_shift = sum(p["ton"] for p in prod) / max(1, len({(p["date"], p["shift"]) for p in prod}))
    site["targets"] = dict(site["targets"])
    site["targets"]["per_shift"] = {"SAP": round(total_trips_shift, 1)}
    site["targets"]["per_day"] = {"SAP": round(total_trips_shift * 2, 1)}
    site["targets"]["per_month"] = {"SAP": round(total_trips_shift * 60, 1)}
    site["targets"]["units"] = {"SAP": "TON"}
    site["targets"]["fuel_ratio"] = {"SAP": 0.5}
    site["targets"].pop("plan_by_area", None)
    site["targets"]["fuel_ratio_basis"] = "perkiraan, belum ada data klien"
    site["rules"] = json.loads(json.dumps(site["rules"]))
    # truk kosong Standby di Parkir Unit, bukan di jalan hauling
    site["schedule"] = {**site["schedule"], "standby_at_park": True}
    # siklus hauling puluhan km: batas siklus ritase dilonggarkan
    site["rules"]["ritase"]["max_cycle_min"] = 600
    commodity = {"nickel_mbma": dict(label="Nikel saprolit (MBMA hauling)", materials=[dict(code="SAP", name="Saprolit", unit="TON", unit_label="ton",
                                                                                            density_t_per_bcm=1.86, kind="product")],
                                     waste_material="SAP", waste_materials=[], product_materials=["SAP"], payload_t_per_trip=payload.get("DTS", 46.0),
                                     strip_ratio={"label": "Stripping ratio", "unit": "ton/ton"}, fuel_ratio_units={"SAP": "L/ton"},
                                     dump_point_labels={"SAP": "Stockpile"},
                                     notes="Data asli MBMA 1 sampai 20 Des 2026, cuma hauling saprolite (EXC 209, 213, 212, 215).")}

    name_map = dict(note="Nama asli MBMA -> id peta. Dibuat tools/mbma/build_mbma.py.",
                    pit={"BR1": "PIT-BR1", "DS": "PIT-DS", "TSP15": "TSP-15"},
                    loading=dict(by_pit={"BR1": "GF-LZ-EXC209", "DS": "GF-LZ-EXC213", "TSP15": "GF-LZ-EXC212"},
                                 by_loader={l: f"GF-LZ-EXC{l.split()[1]}" for l in LOADERS}),
                    dump={"TSP_15": "GF-DZ-TSP15", "IMIP": "GF-DZ-IMIP"},
                    dump_rule={"TSP_15": "internal", "IMIP": "eksternal"})

    # ---------------------------------------------------------------- tulis
    NX, NY, PX = write_map(nodes, edges, main_line, routes, (feats_nodes, feats_edges, gfs, layout, kms, site_geo))
    write_json(SITE / "name-map.json", name_map)
    write_json(OUT / "units.json", dict(units=units))
    write_json(OUT / "operators.json", dict(operators=operators, staff=[]))
    write_json(OUT / "equipment-models.json", dict(models=models))
    write_json(OUT / "fleets.json", dict(fleets=fleets))
    write_json(OUT / "commodity-profiles.json", commodity)
    write_json(OUT / "site.json", site)
    write_json(OUT / "demo-scenarios.json", dict(scenarios=[]))
    if len(sys.argv) > 2:
        p2h = build_p2h(Path(sys.argv[2]))
        write_json(OUT / "p2h-templates.json", dict(templates=[p2h]))
        print(f"P2H {p2h['id']} {p2h['doc_no']} rev {p2h['revision']}: {len(p2h['items'])} item, seksi {[x['code'] for x in p2h['sections']]}")
    write_json(OUT / "production.json", dict(rows=sorted(prod, key=lambda p: (p["date"], p["shift"], p["loader"], p["hauler"]))), compact=True)
    write_json(OUT / "hour-meter.json", dict(rows=hm_rows), compact=True)
    write_json(OUT / "fuel.json", dict(rows=fuel_rows), compact=True)

    rep = [f"# Laporan build MBMA ({dt.date.today()})", "",
           f"- Truk jalan {sum(1 for u in units if u['fleet_id'])}, cadangan Standby S06 di parkir {sum(1 for u in units if not u['fleet_id'])}",
           f"- Sumber: `{src.name}`",
           f"- Produksi hauling: {len(prod)} baris, {sum(p['trips'] for p in prod)} trip, tanggal internal dibalik bulan-hari: {swapped} baris",
           f"- Unit (DT): {len(units)}, operator dummy: {len(operators)}, payload nominal: {payload}",
           f"- HM: {len(hm_rows)} baris ({clamped} baris dipotong supaya WH + breakdown + standby maks 12 jam), BBM: {len(fuel_rows)} baris"]
    rep += report_map(fleets, main_line, NX, NY, PX)
    (OUT / "report.md").write_text("\n".join(rep) + "\n", encoding="utf-8")
    print("\n".join(rep))


if __name__ == "__main__":
    main()
