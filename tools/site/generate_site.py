#!/usr/bin/env python3
"""
Generator peta site fiktif "Site Bukit Arang" untuk demo Perspective FMS.

Semua geometri dibikin di koordinat lokal (meter, x ke timur, y ke utara),
lalu dikonversi ke WGS84 (lon/lat) waktu ditulis ke GeoJSON.

Jalankan dari root project:
    pip install -r tools/site/requirements.txt
    python3 tools/site/generate_site.py

Output ke data/site/ (lihat data/README.md). Hasilnya deterministik (seed tetap),
jadi aman di-generate ulang. Kalau mau ubah layout (posisi pit, jalan, dll),
ubah konstanta di bagian "LAYOUT" lalu jalankan ulang.
"""
from __future__ import annotations

import json
import math
from pathlib import Path

import contourpy
import networkx as nx
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, mapping
from shapely.geometry.polygon import orient
import shapely
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "data" / "site"
OUT.mkdir(parents=True, exist_ok=True)

# --------------------------------------------------------------------------
# FRAME: area peta 6,4 km x 4,7 km. Raster basemap 4096 x 3024 px (1,5625 m/px)
# --------------------------------------------------------------------------
W, H = 6400.0, 4725.0
NX, NY = 4096, 3024
PX = W / NX
LAT0, LON0 = -0.6400, 116.8200  # pojok kiri bawah (Kutai Kartanegara, Kaltim)
M_LAT = 110574.0
M_LON = 111320.0 * math.cos(math.radians(LAT0))
RNG = np.random.default_rng(20261031)


def to_wgs(geom):
    return shapely.transform(geom, lambda c: np.column_stack([LON0 + c[:, 0] / M_LON, LAT0 + c[:, 1] / M_LAT]))


def ll(x, y):
    return [round(LON0 + x / M_LON, 6), round(LAT0 + y / M_LAT, 6)]


def _round_coords(c):
    if isinstance(c, (list, tuple)) and c and isinstance(c[0], (int, float)):
        return [round(float(c[0]), 6), round(float(c[1]), 6)]
    return [_round_coords(i) for i in c]


def feature(geom, **props):
    if geom.geom_type in ("Polygon", "MultiPolygon"):
        geom = orient(geom, 1.0) if geom.geom_type == "Polygon" else MultiPolygon([orient(p, 1.0) for p in geom.geoms])
    g = mapping(to_wgs(geom))
    g = {"type": g["type"], "coordinates": _round_coords(g["coordinates"])}
    return {"type": "Feature", "properties": props, "geometry": g}


def write_fc(name, feats, extra=None):
    fc = {"type": "FeatureCollection", "features": feats}
    if extra:
        fc.update(extra)
    path = OUT / name
    path.write_text(json.dumps(fc, ensure_ascii=False, separators=(",", ":")))
    return path


# --------------------------------------------------------------------------
# Geometry helpers
# --------------------------------------------------------------------------
def blob(cx, cy, rx, ry, rot, seed, n=280, amp=(0.055, 0.03, 0.018), harm=(2, 3, 5)):
    rng = np.random.default_rng(seed)
    t = np.linspace(0, 2 * np.pi, n, endpoint=False)
    r = np.ones_like(t)
    for a, h in zip(amp, harm):
        r += a * np.sin(h * t + rng.uniform(0, 2 * np.pi))
    x, y = rx * r * np.cos(t), ry * r * np.sin(t)
    c, s = math.cos(math.radians(rot)), math.sin(math.radians(rot))
    return Polygon(np.c_[cx + x * c - y * s, cy + x * s + y * c]).buffer(0)


def rect(cx, cy, w, h, rot=0.0):
    c, s = math.cos(math.radians(rot)), math.sin(math.radians(rot))
    pts = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]
    return Polygon([(cx + x * c - y * s, cy + x * s + y * c) for x, y in pts])


def circle(cx, cy, r, n=48):
    return Point(cx, cy).buffer(r, resolution=n // 4)


def largest(g):
    if g.geom_type == "MultiPolygon":
        return max(g.geoms, key=lambda p: p.area)
    return g


def ring_point(poly, d, ang_deg, center):
    """Titik di 'cincin' jarak d dari tepi polygon (d>0 ke dalam, d<0 ke luar), searah sudut dari center."""
    g = poly if d == 0 else largest(poly.buffer(-d, resolution=32))
    a = math.radians(ang_deg)
    ray = LineString([center, (center.x + 20000 * math.cos(a), center.y + 20000 * math.sin(a))])
    inter = g.exterior.intersection(ray)
    pts = [inter] if inter.geom_type == "Point" else [p for p in getattr(inter, "geoms", []) if p.geom_type == "Point"]
    if not pts:
        raise ValueError(f"ring_point gagal d={d} ang={ang_deg}")
    p = max(pts, key=lambda q: q.distance(center))
    return (p.x, p.y)


def sweep(poly, center, a0, d0, a1, d1, n=28):
    return [ring_point(poly, d0 + (d1 - d0) * i / n, a0 + (a1 - a0) * i / n, center) for i in range(n + 1)]


def ramp(poly, center, a0, d0, a1, d1, n=30, enter=22.0):
    """Ramp dari node di luar rim (d0<0): masuk radial ke dalam dulu, lalu menyusur dinding sambil turun/naik."""
    sgn = 1.0 if a1 > a0 else -1.0
    first = [ring_point(poly, d0, a0, center), ring_point(poly, enter * 0.5, a0 + sgn * 2.0, center)]
    rest = sweep(poly, center, a0 + sgn * 6.0, enter, a1, d1, n=n)
    return first + rest


def catmull(points, step=6.0):
    P = np.asarray(points, float)
    if len(P) == 2:
        L = LineString(P)
        k = max(2, int(L.length / step))
        return LineString([L.interpolate(i / k, normalized=True).coords[0] for i in range(k + 1)])
    P = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]])
    out = []
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[i - 1], P[i], P[i + 1], P[i + 2]
        n = max(2, int(np.linalg.norm(p2 - p1) / step))
        for t in np.linspace(0, 1, n, endpoint=False):
            t2, t3 = t * t, t * t * t
            out.append(0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    out.append(P[-2])
    return LineString(out)


# --------------------------------------------------------------------------
# LAYOUT: area tambang
# --------------------------------------------------------------------------
BENCH_H, BENCH_S, BENCH_F = 10.0, 28.0, 5.0      # tinggi jenjang, jarak horizontal per jenjang, lebar muka jenjang
LIFT_H, LIFT_S, LIFT_F = 15.0, 45.0, 21.0        # disposal: tinggi lift, jarak per lift, lebar lereng

PITS = {
    "PIT-U": dict(name="Pit Utara", poly=blob(2150, 3420, 960, 545, -10, 11), rim=70.0, n=9),
    "PIT-S": dict(name="Pit Selatan", poly=blob(2620, 1340, 570, 365, 18, 12), rim=62.0, n=5),
}
DUMPS = {
    "DSP-T": dict(name="Disposal Timur", poly=blob(5150, 3180, 770, 560, 8, 21), base=66.0, n=4),
    "DSP-B": dict(name="Disposal Barat", poly=blob(760, 2200, 520, 470, -20, 22), base=62.0, n=3),
}
for k, p in PITS.items():
    p["center"] = p["poly"].centroid
    p["floor"] = p["rim"] - BENCH_H * p["n"]
for k, d in DUMPS.items():
    d["center"] = d["poly"].centroid
    d["top"] = d["base"] + LIFT_H * d["n"]

pU, pS = PITS["PIT-U"], PITS["PIT-S"]
dT, dB = DUMPS["DSP-T"], DUMPS["DSP-B"]


def bench_d(k):
    """Jarak ke dalam (m) untuk berdiri di tengah jenjang ke-k (k=1: jenjang pertama di bawah rim)."""
    return (k - 1) * BENCH_S + BENCH_F + (BENCH_S - BENCH_F) / 2


def lift_d(k):
    return (k - 1) * LIFT_S + LIFT_F + (LIFT_S - LIFT_F) / 2


# Titik-titik penting (node jaringan jalan). Posisi di pit/disposal diturunkan dari cincin jenjang.
NODES = {}


def node(nid, xy, kind, name, elev, **extra):
    NODES[nid] = dict(id=nid, x=float(xy[0]), y=float(xy[1]), kind=kind, name=name, elev=float(elev), **extra)


node("ROM", (5080, 1120), "dump_point", "ROM Stockpile", 48, material="COAL")
node("J1", (4420, 1300), "junction", "Simpang Workshop", 52)
node("JFS", (3950, 1520), "junction", "Simpang Fuel", 55)
node("FS", (3820, 1385), "facility", "Fuel Station", 54, facility="fuel_station")
node("J2", (3430, 1760), "junction", "Simpang Selatan", 58)
node("J3", (3540, 2620), "junction", "Simpang Tengah", 66)
node("WS", (4050, 760), "facility", "Workshop", 50, facility="workshop")
node("PARK", (3780, 640), "facility", "Parkir Unit", 50, facility="parking")
node("OFF", (4560, 640), "facility", "Kantor & Control Room", 49, facility="office")

node("PU_TOP", ring_point(pU["poly"], -30, -38, pU["center"]), "pit_exit", "Mulut Pit Utara Timur", pU["rim"])
node("PU_WEST", ring_point(pU["poly"], -30, -147, pU["center"]), "pit_exit", "Mulut Pit Utara Barat", pU["rim"] - 2)
node("LP01", ring_point(pU["poly"], bench_d(4), -100, pU["center"]), "loading_point", "Front EX-01", pU["rim"] - 4 * BENCH_H, material="OB")
node("LP03", ring_point(pU["poly"], bench_d(9) + 40, -178, pU["center"]), "loading_point", "Front EX-03 (Batubara)", pU["floor"], material="COAL")
node("LP02", ring_point(pU["poly"], bench_d(6), 152, pU["center"]), "loading_point", "Front EX-02", pU["rim"] - 6 * BENCH_H, material="OB")

node("PS_TOP", ring_point(pS["poly"], -30, 38, pS["center"]), "pit_exit", "Mulut Pit Selatan", pS["rim"])
node("LP04", ring_point(pS["poly"], bench_d(4), -48, pS["center"]), "loading_point", "Front EX-04", pS["rim"] - 4 * BENCH_H, material="OB")
node("LP05", ring_point(pS["poly"], bench_d(5) + 30, -168, pS["center"]), "loading_point", "Front EX-05 (Batubara)", pS["floor"], material="COAL")

node("DT_IN", ring_point(dT["poly"], -22, 196, dT["center"]), "checkpoint", "Masuk Disposal Timur", dT["base"] + 2)
node("DP_T1", ring_point(dT["poly"], lift_d(4) + 22, 128, dT["center"]), "dump_point", "Dumping Timur 1", dT["top"], material="OB")
node("DP_T2", ring_point(dT["poly"], lift_d(4) + 22, 292, dT["center"]), "dump_point", "Dumping Timur 2", dT["top"], material="OB")
node("DB_IN", ring_point(dB["poly"], -22, 36, dB["center"]), "checkpoint", "Masuk Disposal Barat", dB["base"] + 2)
node("DP_B1", ring_point(dB["poly"], lift_d(3) + 18, 112, dB["center"]), "dump_point", "Dumping Barat 1", dB["top"], material="OB")


def N(nid):
    return (NODES[nid]["x"], NODES[nid]["y"])


# Edge jalan: (id, road_code, road_name, from, to, kind, speed_limit, width, control_points)
EDGES_SPEC = [
    ("E01", "HR-01", "Jalan Hauling Utama", "ROM", "J1", "haul", 40, 30, [N("ROM"), (4850, 1185), (4620, 1245), N("J1")]),
    ("E02", "HR-01", "Jalan Hauling Utama", "J1", "JFS", "haul", 40, 30, [N("J1"), (4230, 1365), (4090, 1450), N("JFS")]),
    ("E03", "HR-01", "Jalan Hauling Utama", "JFS", "J2", "haul", 40, 30, [N("JFS"), (3745, 1605), (3560, 1690), N("J2")]),
    ("E04", "HR-01", "Jalan Hauling Utama", "J2", "J3", "haul", 40, 30, [N("J2"), (3395, 2010), (3455, 2310), N("J3")]),
    ("E05", "HR-01", "Jalan Hauling Utama", "J3", "PU_TOP", "haul", 40, 30, [N("J3"), (3440, 2790), (3270, 2915), N("PU_TOP")]),
    ("E06", "HR-01", "Jalan Lingkar Pit Utara", "PU_TOP", "PU_WEST", "rim", 30, 25,
     sweep(pU["poly"], pU["center"], -38, -30, -147, -30, n=40)),
    ("E07", "HR-01", "Jalan Hauling Utama", "PU_WEST", "DB_IN", "haul", 40, 30, [N("PU_WEST"), (1420, 2900), (1190, 2775), N("DB_IN")]),
    ("E08", "HR-02", "Jalan Hauling Disposal Timur", "J3", "DT_IN", "haul", 40, 30, [N("J3"), (3800, 2725), (4150, 2820), N("DT_IN")]),
    ("E09", "HR-03", "Jalan Hauling Pit Selatan", "J2", "PS_TOP", "haul", 40, 30, [N("J2"), (3300, 1735), (3160, 1700), N("PS_TOP")]),
    ("E10", "RMP-PU1", "Ramp Pit Utara 1", "PU_TOP", "LP01", "ramp", 20, 25,
     ramp(pU["poly"], pU["center"], -38, -30, -100, bench_d(4), n=30)),
    ("E11", "RMP-PU2", "Ramp Pit Utara 2", "LP01", "LP03", "ramp", 20, 25,
     sweep(pU["poly"], pU["center"], -100, bench_d(4), -178, bench_d(9) + 40, n=34)),
    ("E12", "RMP-PU3", "Ramp Pit Utara Barat", "PU_WEST", "LP02", "ramp", 20, 25,
     ramp(pU["poly"], pU["center"], -147, -30, -208, bench_d(6), n=34)),
    ("E13", "RMP-PS1", "Ramp Pit Selatan", "PS_TOP", "LP04", "ramp", 20, 25,
     ramp(pS["poly"], pS["center"], 38, -30, -48, bench_d(4), n=30)),
    ("E14", "RMP-PS2", "Jalan Lantai Pit Selatan", "LP04", "LP05", "ramp", 20, 22,
     sweep(pS["poly"], pS["center"], -48, bench_d(4), -168, bench_d(5) + 30, n=30)),
    ("E15", "RMP-DT1", "Ramp Disposal Timur 1", "DT_IN", "DP_T1", "dump_ramp", 25, 25,
     ramp(dT["poly"], dT["center"], 196, -22, 128, lift_d(4) + 22, n=30, enter=14.0)),
    ("E16", "RMP-DT2", "Ramp Disposal Timur 2", "DT_IN", "DP_T2", "dump_ramp", 25, 25,
     ramp(dT["poly"], dT["center"], 196, -22, 292, lift_d(4) + 22, n=36, enter=14.0)),
    ("E17", "RMP-DB1", "Ramp Disposal Barat", "DB_IN", "DP_B1", "dump_ramp", 25, 25,
     ramp(dB["poly"], dB["center"], 36, -22, 112, lift_d(3) + 18, n=30, enter=14.0)),
    ("E18", "AR-01", "Jalan Akses Workshop", "J1", "WS", "access", 30, 15, [N("J1"), (4330, 1120), (4170, 930), N("WS")]),
    ("E19", "AR-02", "Jalan Akses Kantor", "WS", "OFF", "access", 30, 12, [N("WS"), (4250, 700), (4420, 660), N("OFF")]),
    ("E20", "AR-03", "Jalan Parkir Unit", "WS", "PARK", "access", 20, 15, [N("WS"), (3920, 690), N("PARK")]),
    ("E21", "AR-04", "Jalan Fuel Station", "JFS", "FS", "access", 20, 18, [N("JFS"), (3880, 1450), N("FS")]),
]
NODES["LP02"]["note"] = "Ramp barat turun searah jarum jam dari mulut barat"

EDGES = {}
for eid, code, rname, a, b, kind, vmax, width, cps in EDGES_SPEC:
    cps = [N(a)] + [tuple(p) for p in cps[1:-1]] + [N(b)]
    line = catmull(cps, step=6.0) if kind not in ("rim", "ramp", "dump_ramp") else catmull(cps, step=8.0)
    coords = list(line.coords)
    coords[0], coords[-1] = N(a), N(b)
    line = LineString(coords)
    length = line.length
    grade = (NODES[b]["elev"] - NODES[a]["elev"]) / length * 100.0
    EDGES[eid] = dict(id=eid, road=code, road_name=rname, a=a, b=b, kind=kind, speed_limit=vmax, width=width,
                      line=line, length=length, grade=grade)

# --------------------------------------------------------------------------
# Graph + rute
# --------------------------------------------------------------------------
G = nx.Graph()
for e in EDGES.values():
    G.add_edge(e["a"], e["b"], weight=e["length"], eid=e["id"])


def route(nodes_seq):
    edges, total = [], 0.0
    for u, v in zip(nodes_seq, nodes_seq[1:]):
        eid = G[u][v]["eid"]
        e = EDGES[eid]
        edges.append({"edge": eid, "dir": "forward" if e["a"] == u else "reverse"})
        total += e["length"]
    return edges, total


FLEET_ROUTES = [
    ("F1", "LP01", "DP_T1"),
    ("F2", "LP02", "DP_B1"),
    ("F3", "LP03", "ROM"),
    ("F4", "LP04", "DP_T2"),
    ("F5", "LP05", "ROM"),
]
routes = []
for fleet, load, dump in FLEET_ROUTES:
    path = nx.shortest_path(G, load, dump, weight="weight")
    edges, total = route(path)
    routes.append(dict(id=f"R-{fleet}-HAUL", fleet=fleet, kind="haul", name=f"{NODES[load]['name']} ke {NODES[dump]['name']}",
                       from_node=load, to_node=dump, nodes=path, edges=edges, length_m=round(total, 1)))
    rpath = list(reversed(path))
    redges, rtotal = route(rpath)
    routes.append(dict(id=f"R-{fleet}-RETURN", fleet=fleet, kind="return", name=f"{NODES[dump]['name']} ke {NODES[load]['name']}",
                       from_node=dump, to_node=load, nodes=rpath, edges=redges, length_m=round(rtotal, 1)))

# rute ke fasilitas dari setiap titik muat/buang (buat breakdown, isi BBM, akhir shift)
for src in ["LP01", "LP02", "LP03", "LP04", "LP05", "DP_T1", "DP_T2", "DP_B1", "ROM"]:
    for dst in ["FS", "WS", "PARK"]:
        path = nx.shortest_path(G, src, dst, weight="weight")
        edges, total = route(path)
        routes.append(dict(id=f"R-{src}-{dst}", fleet=None, kind="facility", name=f"{NODES[src]['name']} ke {NODES[dst]['name']}",
                           from_node=src, to_node=dst, nodes=path, edges=edges, length_m=round(total, 1)))

# --------------------------------------------------------------------------
# KM marker sepanjang HR-01 (KM 0 di ROM)
# --------------------------------------------------------------------------
hr01_seq = ["ROM", "J1", "JFS", "J2", "J3", "PU_TOP", "PU_WEST", "DB_IN"]
hr01_coords = []
for u, v in zip(hr01_seq, hr01_seq[1:]):
    e = EDGES[G[u][v]["eid"]]
    cs = list(e["line"].coords) if e["a"] == u else list(reversed(e["line"].coords))
    hr01_coords += cs if not hr01_coords else cs[1:]
HR01 = LineString(hr01_coords)
km_feats = []
km_points = []
km = 0.0
while km <= HR01.length / 1000.0 + 1e-9:
    p = HR01.interpolate(km * 1000.0)
    label = f"KM {km:.1f}".replace(".", ",") if abs(km - round(km)) > 1e-9 else f"KM {int(round(km))}"
    km_feats.append(feature(p, id=f"KM-HR01-{int(round(km * 10)):03d}", road="HR-01", km=round(km, 1), label=label,
                            major=abs(km - round(km)) < 1e-9))
    km_points.append((km, p))
    km += 0.5
node_km = {nid: round(HR01.project(Point(N(nid))) / 1000.0, 2) for nid in hr01_seq}

# --------------------------------------------------------------------------
# Geofence
# --------------------------------------------------------------------------
geof = []


def gf(gid, geom, gtype, name, **props):
    geof.append(feature(geom, id=gid, type=gtype, name=name, **props))


# fleet dikunci front (9 Des 2026): area front tanpa excavator, waktu muat per truk (menit) dipakai kalibrasi fleet
LOADERS = {"LP01": "EX-01", "LP02": "EX-02", "LP03": "EX-03", "LP04": "EX-04", "LP05": "EX-05"}
LOAD_MIN = {"LP01": 3.1, "LP02": 2.8, "LP03": 4.0, "LP04": 2.8, "LP05": 4.0}
for lp, ex in LOADERS.items():
    x, y = N(lp)
    gf(f"GF-LZ-{lp[2:]}", circle(x, y, 70), "loading", f"Area Muat {ex}", node=lp,
       material=NODES[lp]["material"], speed_limit_kmh=10, radius_m=70, load_min=LOAD_MIN[lp])
for dp, nm in [("DP_T1", "Area Dumping Timur 1"), ("DP_T2", "Area Dumping Timur 2"), ("DP_B1", "Area Dumping Barat 1")]:
    x, y = N(dp)
    gf(f"GF-DZ-{dp.replace('DP_', '')}", circle(x, y, 85), "dumping", nm, node=dp, material="OB", speed_limit_kmh=10,
       capacity=2, radius_m=85)
x, y = N("ROM")
gf("GF-DZ-ROM", circle(x, y, 75), "dumping", "Area Dumping ROM", node="ROM", material="COAL", speed_limit_kmh=10, capacity=1,
   radius_m=75)


def gate(nid, eid, gid, name, length=36, width=46):
    e = EDGES[eid]
    line = e["line"]
    d = line.project(Point(N(nid)))
    d2 = min(line.length, d + 15) if d < 1 else max(0, d - 15)
    p1, p2 = line.interpolate(d), line.interpolate(d2)
    ang = math.degrees(math.atan2(p2.y - p1.y, p2.x - p1.x))
    gf(gid, rect(p1.x, p1.y, length, width, ang), "checkpoint", name, node=nid, road=e["road"])


gate("PU_TOP", "E05", "GF-CP-PUT", "Checkpoint Mulut Pit Utara Timur")
gate("PU_WEST", "E07", "GF-CP-PUB", "Checkpoint Mulut Pit Utara Barat")
gate("PS_TOP", "E09", "GF-CP-PS", "Checkpoint Mulut Pit Selatan")
gate("DT_IN", "E08", "GF-CP-DT", "Checkpoint Masuk Disposal Timur")
gate("DB_IN", "E07", "GF-CP-DB", "Checkpoint Masuk Disposal Barat")
gate("ROM", "E01", "GF-CP-ROM", "Checkpoint ROM")

for j in ["J1", "JFS", "J2", "J3"]:
    x, y = N(j)
    gf(f"GF-SZ-{j}", circle(x, y, 60), "speed_zone", f"Zona Simpang {NODES[j]['name'].replace('Simpang ', '')}", node=j,
       speed_limit_kmh=20, radius_m=60)

PADS = {
    "ROM": dict(name="Pad ROM Stockpile", poly=blob(5130, 1060, 330, 230, 12, 31, amp=(0.04, 0.02, 0.01)), z=48),
    "WS": dict(name="Pad Workshop", poly=rect(4010, 700, 420, 250, 8), z=50),
    "OFF": dict(name="Pad Kantor", poly=rect(4580, 610, 230, 170, 8), z=49),
    "FS": dict(name="Pad Fuel Station", poly=rect(3800, 1360, 150, 105, 30), z=54),
    "PARK": dict(name="Parkir Unit", poly=rect(3720, 610, 230, 150, 8), z=50),
}
facility_zone = unary_union([PADS["WS"]["poly"], PADS["OFF"]["poly"], PADS["PARK"]["poly"]]).buffer(25)
gf("GF-SZ-FAC", facility_zone, "speed_zone", "Zona Workshop & Kantor", speed_limit_kmh=15)
gf("GF-FC-WS", PADS["WS"]["poly"], "facility", "Workshop", facility="workshop", node="WS")
gf("GF-FC-FS", PADS["FS"]["poly"].buffer(10), "facility", "Fuel Station", facility="fuel_station", node="FS", speed_limit_kmh=10)
gf("GF-FC-PARK", PADS["PARK"]["poly"], "facility", "Parkir Unit", facility="parking", node="PARK")
gf("GF-FC-OFF", PADS["OFF"]["poly"], "facility", "Kantor & Control Room", facility="office", node="OFF")

# Zona terlarang
blast_c = ring_point(pU["poly"], bench_d(3), 28, pU["center"])
gf("GF-RZ-BLAST", circle(blast_c[0], blast_c[1], 220), "restricted", "Zona Peledakan Pit Utara", active=False,
   reason="blasting", note="Aktif hanya saat jadwal peledakan (bisa dinyalakan dari Demo Panel)")
wall = unary_union([
    Point(ring_point(pU["poly"], 8, a, pU["center"])).buffer(50) for a in range(74, 117, 6)
])
gf("GF-RZ-WALL", wall, "restricted", "Lereng Rawan Longsor Pit Utara", active=True, reason="geotechnical")

sumpU = ring_point(pU["poly"], bench_d(9) + 70, 8, pU["center"])
sumpS = ring_point(pS["poly"], bench_d(5) + 45, 10, pS["center"])
PONDS = {
    "SMP-U": dict(name="Sump Pit Utara", poly=blob(sumpU[0], sumpU[1], 62, 34, -10, 44, amp=(0.08, 0.05, 0.03))),
    "SMP-S": dict(name="Sump Pit Selatan", poly=blob(sumpS[0], sumpS[1], 44, 26, 18, 45, amp=(0.08, 0.05, 0.03))),
    "KP1": dict(name="Kolam Pengendapan 1", poly=blob(1680, 900, 175, 105, 25, 41, amp=(0.08, 0.05, 0.03))),
    "KP2": dict(name="Kolam Pengendapan 2", poly=blob(3105, 2300, 120, 80, -15, 42, amp=(0.08, 0.05, 0.03))),
    "KP3": dict(name="Kolam Pengendapan 3", poly=blob(4420, 3720, 150, 82, 5, 43, amp=(0.08, 0.05, 0.03))),
}
for k, p in PONDS.items():
    gf(f"GF-RZ-{k}", p["poly"].buffer(15), "restricted", p["name"], active=True, reason="water")

# --------------------------------------------------------------------------
# Layout visual (pit, jenjang, disposal, fasilitas)
# --------------------------------------------------------------------------
layout = []


def lay(geom, layer, **props):
    layout.append(feature(geom, layer=layer, **props))


boundary = Polygon([(140, 160), (6240, 120), (6290, 2400), (6230, 4600), (3200, 4630), (160, 4560), (110, 2300)])
lay(boundary.exterior, "boundary", name="Batas IUP (fiktif)")

def rings_at(poly, d):
    g = poly.buffer(-d, resolution=32)
    if g.is_empty:
        return []
    polys = g.geoms if g.geom_type == "MultiPolygon" else [g]
    return [p.exterior for p in polys if p.area > 400]

for pid, p in PITS.items():
    lay(p["poly"], "pit", id=pid, name=p["name"], rim_rl=p["rim"], floor_rl=p["floor"])
    for k in range(0, p["n"]):
        rl_top = p["rim"] - BENCH_H * k
        for r in rings_at(p["poly"], k * BENCH_S):
            lay(r, "bench_crest", pit=pid, rl=rl_top)
        for r in rings_at(p["poly"], k * BENCH_S + BENCH_F):
            lay(r, "bench_toe", pit=pid, rl=rl_top - BENCH_H)
        # label RL di tiap jenjang
        if k % 2 == 0:
            try:
                lx, ly = ring_point(p["poly"], k * BENCH_S + 2, 55 if pid == "PIT-U" else 150, p["center"])
                lay(Point(lx, ly), "bench_label", pit=pid, label=f"RL {int(rl_top)}")
            except ValueError:
                pass
    floor = largest(p["poly"].buffer(-(p["n"] - 1) * BENCH_S - BENCH_F, resolution=32))
    lay(floor, "pit_floor", pit=pid, rl=p["floor"])

seam_U = LineString(catmull([ring_point(pU["poly"], bench_d(9) + 5, 158, pU["center"]),
                             N("LP03"),
                             ring_point(pU["poly"], bench_d(9) + 35, -130, pU["center"]),
                             ring_point(pU["poly"], bench_d(9) + 5, -75, pU["center"])], 10).coords).buffer(30, cap_style=1)
seam_U = seam_U.intersection(largest(pU["poly"].buffer(-(pU["n"] - 1) * BENCH_S - BENCH_F)))
seam_S = LineString(catmull([ring_point(pS["poly"], bench_d(5) + 4, 150, pS["center"]),
                             N("LP05"),
                             ring_point(pS["poly"], bench_d(5) + 4, -110, pS["center"])], 10).coords).buffer(24, cap_style=1)
seam_S = seam_S.intersection(largest(pS["poly"].buffer(-(pS["n"] - 1) * BENCH_S - BENCH_F)))
lay(seam_U, "coal_seam", pit="PIT-U", name="Seam B2 tersingkap")
lay(seam_S, "coal_seam", pit="PIT-S", name="Seam A1 tersingkap")

reclam = dB["poly"].intersection(Polygon([(0, 0), (1500, 0), (1500, 2050), (0, 2600)])).buffer(-6)
for did, d in DUMPS.items():
    lay(d["poly"], "disposal", id=did, name=d["name"], base_rl=d["base"], top_rl=d["top"])
    for k in range(0, d["n"]):
        for r in rings_at(d["poly"], k * LIFT_S):
            lay(r, "dump_toe", disposal=did, rl=d["base"] + LIFT_H * k)
        for r in rings_at(d["poly"], k * LIFT_S + LIFT_F):
            lay(r, "dump_crest", disposal=did, rl=d["base"] + LIFT_H * (k + 1))
lay(reclam, "reclamation", name="Area Reklamasi 2024")

for k, p in PADS.items():
    lay(p["poly"], "pad", id=f"PAD-{k}", name=p["name"])

piles = [blob(5185, 1185, 95, 24, 12, 51, amp=(0.04, 0.02, 0.01)),
         blob(5210, 1105, 100, 25, 12, 52, amp=(0.04, 0.02, 0.01)),
         blob(5235, 1025, 90, 23, 12, 53, amp=(0.04, 0.02, 0.01))]
for i, pl in enumerate(piles, 1):
    lay(pl, "stockpile", id=f"SP-{i}", name=f"Stockpile Batubara {i}", material="COAL")

BUILDINGS = [
    ("Workshop Utama", rect(4050, 720, 110, 46, 8)), ("Tyre Shop", rect(3930, 650, 46, 28, 8)),
    ("Gudang Sparepart", rect(4150, 640, 56, 30, 8)), ("Wash Bay", rect(3900, 790, 40, 22, 8)),
    ("Kantor Tambang", rect(4560, 610, 72, 26, 8)), ("Control Room", rect(4625, 665, 34, 22, 8)),
    ("Kantin", rect(4510, 680, 30, 18, 8)), ("Kanopi Fuel Station", rect(3805, 1365, 36, 16, 30)),
    ("Hopper & Crusher", rect(5385, 1095, 30, 30, 12)), ("Pos Jaga", rect(4720, 540, 10, 8, 8)),
]
for nm, g in BUILDINGS:
    lay(g, "building", name=nm)
for i, (tx, ty) in enumerate([(3770, 1385), (3762, 1360), (3754, 1335)], 1):
    lay(circle(tx, ty, 6.5, 24), "tank", name=f"Tangki Solar {i}", capacity_l=50000)
conveyor = LineString([(5400, 1100), (5700, 1160), (6100, 1240), (6400, 1300)])
lay(conveyor, "conveyor", name="Conveyor ke Pelabuhan (KM 32)")

for k, p in PONDS.items():
    lay(p["poly"], "pond", id=k, name=p["name"])

LABELS = [
    ("Pit Utara", pU["center"].x, pU["center"].y + 40, "major"),
    ("Pit Selatan", pS["center"].x + 30, pS["center"].y + 20, "major"),
    ("Disposal Timur", dT["center"].x + 40, dT["center"].y + 10, "major"),
    ("Disposal Barat", dB["center"].x + 10, dB["center"].y + 40, "major"),
    ("ROM Stockpile", 5130, 1260, "minor"), ("Workshop", 4050, 860, "minor"),
    ("Kantor & Control Room", 4600, 760, "minor"), ("Fuel Station", 3700, 1290, "minor"),
    ("Parkir Unit", 3690, 520, "minor"), ("Area Reklamasi", 500, 1880, "minor"),
]
for k, p in PONDS.items():
    off = 60 if k.startswith("SMP") else 120
    LABELS.append((p["name"], p["poly"].centroid.x, p["poly"].centroid.y - off, "minor"))
for nm, x, y, rank in LABELS:
    lay(Point(x, y), "place_label", name=nm, rank=rank)

CAMERAS = [
    ("CAM-01", "PTZ Pit Utara", ring_point(pU["poly"], -70, 95, pU["center"]), "ptz", 200),
    ("CAM-02", "PTZ Disposal Timur", ring_point(dT["poly"], -40, 150, dT["center"]), "ptz", 250),
    ("CAM-03", "ROM Stockpile", (4980, 1240), "fixed", 140),
    ("CAM-04", "Simpang Tengah", (3600, 2660), "fixed", 230),
    ("CAM-05", "Fuel Station", (3850, 1430), "fixed", 210),
    ("CAM-06", "PTZ Pit Selatan", ring_point(pS["poly"], -60, 75, pS["center"]), "ptz", 240),
]
cam_feats = [feature(Point(x, y), id=cid, name=nm, kind=kind, heading_deg=hd, stream_url=None, snapshot_url=None)
             for cid, nm, (x, y), kind, hd in CAMERAS]

# --------------------------------------------------------------------------
# DEM (model elevasi) + hillshade buat basemap raster
# --------------------------------------------------------------------------
print("DEM...")
xs = ((np.arange(NX) + 0.5) * PX).astype(np.float32)
ys = (H - (np.arange(NY) + 0.5) * PX).astype(np.float32)
X, Y = np.meshgrid(xs, ys)


def gauss(cx, cy, s, a):
    return a * np.exp(-((X - cx) ** 2 + (Y - cy) ** 2) / (2 * s * s))


z = 62.0 + gauss(420, 4200, 950, 30) + gauss(6050, 4350, 850, 40) + gauss(6150, 480, 700, 24) \
    + gauss(2900, 4550, 600, 18) + gauss(300, 300, 800, 14) + gauss(3900, 4300, 420, 16) + gauss(1250, 4550, 380, 14) \
    + gauss(6100, 2350, 450, 18) + gauss(2100, 180, 520, 12) - gauss(1650, 850, 900, 18) - gauss(3150, 2250, 500, 10)
noise_lo = ndimage.gaussian_filter(RNG.standard_normal((NY, NX)).astype(np.float32), 70)
noise_lo /= noise_lo.std() + 1e-6
noise_hill = ndimage.gaussian_filter(RNG.standard_normal((NY, NX)).astype(np.float32), 34)
noise_hill /= noise_hill.std() + 1e-6
noise_mid = ndimage.gaussian_filter(RNG.standard_normal((NY, NX)).astype(np.float32), 14)
noise_mid /= noise_mid.std() + 1e-6
z = (z + 10.0 * noise_lo + 4.0 * noise_hill + 1.4 * noise_mid).astype(np.float32)
del noise_hill


def mask_of(geom):
    img = Image.new("L", (NX, NY), 0)
    dr = ImageDraw.Draw(img)
    polys = geom.geoms if geom.geom_type == "MultiPolygon" else [geom]
    for p in polys:
        dr.polygon([(x / PX, (H - y) / PX) for x, y in p.exterior.coords], fill=255)
        for hole in p.interiors:
            dr.polygon([(x / PX, (H - y) / PX) for x, y in hole.coords], fill=0)
    return np.asarray(img) > 127


def edt_in(mask):
    return (ndimage.distance_transform_edt(mask) * PX).astype(np.float32)


def edt_out(mask):
    return (ndimage.distance_transform_edt(~mask) * PX).astype(np.float32)


masks = {}
for pid, p in PITS.items():
    m = mask_of(p["poly"])
    masks[pid] = m
    d = edt_in(m)
    k = np.floor(d / BENCH_S)
    r = d - k * BENCH_S
    zp = p["rim"] - BENCH_H * k - BENCH_H * np.clip(r / BENCH_F, 0, 1)
    zp = np.where(k >= p["n"], p["floor"], zp)
    zp = np.minimum(zp, p["rim"])
    dout = edt_out(m)
    w = np.exp(-dout / 45.0)
    z = np.where(m, zp, z * (1 - w) + p["rim"] * w).astype(np.float32)

for did, dmp in DUMPS.items():
    m = mask_of(dmp["poly"])
    masks[did] = m
    d = edt_in(m)
    k = np.floor(d / LIFT_S)
    r = d - k * LIFT_S
    zd = dmp["base"] + LIFT_H * k + LIFT_H * np.clip(r / LIFT_F, 0, 1)
    zd = np.where(k >= dmp["n"], dmp["top"], zd)
    dout = edt_out(m)
    w = np.exp(-dout / 40.0)
    z = np.where(m, zd, z * (1 - w) + dmp["base"] * w).astype(np.float32)

# tumpukan hasil dumping (paddock) di sekitar titik buang aktif
cone = np.zeros((NY, NX), np.float32)
for dp, did in [("DP_T1", "DSP-T"), ("DP_T2", "DSP-T"), ("DP_B1", "DSP-B")]:
    cx, cy = N(dp)
    top_mask = masks[did] & (edt_in(masks[did]) > DUMPS[did]["n"] * LIFT_S + 4)
    for i in range(160):
        a, rr = RNG.uniform(0, 2 * np.pi), 200 * math.sqrt(RNG.uniform(0, 1))
        px_, py_ = int((cx + rr * math.cos(a)) / PX), int((H - (cy + rr * math.sin(a))) / PX)
        if 0 <= px_ < NX and 0 <= py_ < NY and top_mask[py_, px_]:
            cone[py_, px_] = 1.0
kr = 5
yy, xx = np.mgrid[-kr:kr + 1, -kr:kr + 1]
kern = np.clip(1 - np.hypot(xx, yy) / kr, 0, 1).astype(np.float32) * 3.2
z += ndimage.convolve(cone, kern, mode="constant")

pad_mask = np.zeros((NY, NX), bool)
for k, p in PADS.items():
    m = mask_of(p["poly"].buffer(6))
    pad_mask |= m
    dout = edt_out(m)
    w = np.where(m, 1.0, np.exp(-dout / 30.0))
    z = (z * (1 - w) + p["z"] * w).astype(np.float32)
for i, pl in enumerate(piles):
    m = mask_of(pl)
    d = edt_in(m)
    z += np.where(m, np.minimum(d * 0.38, 14.0), 0).astype(np.float32)

pond_mask = np.zeros((NY, NX), bool)
for k, p in PONDS.items():
    m = mask_of(p["poly"])
    pond_mask |= m
    z = np.where(m, np.minimum(z, (PITS["PIT-U"]["floor"] - 2) if k == "SMP-U" else (PITS["PIT-S"]["floor"] - 2) if k == "SMP-S" else 44.0), z)

zf = ndimage.gaussian_filter(z, 0.7)
dzdx = np.gradient(zf, PX, axis=1)
dzdy = -np.gradient(zf, PX, axis=0)
EXAG = 2.8
nxv, nyv = -EXAG * dzdx, -EXAG * dzdy
nlen = np.sqrt(nxv ** 2 + nyv ** 2 + 1)
az, alt = math.radians(315), math.radians(42)
Lx, Ly, Lz = math.cos(alt) * math.sin(az), math.cos(alt) * math.cos(az), math.sin(alt)
hs = np.clip((nxv * Lx + nyv * Ly + Lz) / nlen, 0, 1).astype(np.float32)
hs_flat = Lz

# land cover
mine_core = unary_union([p["poly"] for p in PITS.values()] + [d["poly"] for d in DUMPS.values()])
clearing = unary_union([mine_core.buffer(95, resolution=24), unary_union([p["poly"] for p in PADS.values()]).buffer(40),
                        unary_union([e["line"] for e in EDGES.values()]).buffer(34)])
clear_mask = mask_of(clearing)
cnoise = ndimage.gaussian_filter(RNG.standard_normal((NY, NX)).astype(np.float32), 6)
cnoise /= cnoise.std()
clear_mask &= ~(edt_out(mask_of(mine_core)) > 70 + 25 * cnoise) | pad_mask | mask_of(unary_union([e["line"] for e in EDGES.values()]).buffer(34))
pit_mask = masks["PIT-U"] | masks["PIT-S"]
dump_mask = masks["DSP-T"] | masks["DSP-B"]
reclam_mask = mask_of(reclam)
seam_mask = mask_of(seam_U) | mask_of(seam_S)
pile_mask = np.zeros((NY, NX), bool)
for pl in piles:
    pile_mask |= mask_of(pl)

road_img = Image.new("L", (NX, NY), 0)
berm_img = Image.new("L", (NX, NY), 0)
dr_road, dr_berm = ImageDraw.Draw(road_img), ImageDraw.Draw(berm_img)
for e in EDGES.values():
    pts = [(x / PX, (H - y) / PX) for x, y in e["line"].coords]
    dr_berm.line(pts, fill=255, width=max(2, int((e["width"] + 8) / PX)), joint="curve")
    dr_road.line(pts, fill=255, width=max(2, int(e["width"] / PX)), joint="curve")
road_mask = np.asarray(road_img) > 127
berm_mask = (np.asarray(berm_img) > 127) & ~road_mask

# kanopi hutan: tinggi pohon ~18 m + variasi tajuk, di-hillshade terpisah biar keliatan kayak foto udara
forest_mask = ~(clear_mask | pit_mask | dump_mask | pad_mask | pond_mask | reclam_mask)
forest_soft = ndimage.gaussian_filter(forest_mask.astype(np.float32), 1.6)
reclam_soft = ndimage.gaussian_filter(reclam_mask.astype(np.float32), 1.6)
crowns = ndimage.gaussian_filter(RNG.standard_normal((NY, NX)).astype(np.float32), 2.4)
crowns /= crowns.std() + 1e-6
clump2 = ndimage.gaussian_filter(RNG.standard_normal((NY, NX)).astype(np.float32), 7)
clump2 /= clump2.std() + 1e-6
canopy_h = forest_soft * (18.0 + 3.0 * crowns + 2.4 * clump2) + reclam_soft * (5.0 + 1.0 * crowns)
cdx = np.gradient(canopy_h, PX, axis=1)
cdy = -np.gradient(canopy_h, PX, axis=0)
cn = np.sqrt((1.0 * cdx) ** 2 + (1.0 * cdy) ** 2 + 1)
hs_canopy = np.clip((-cdx * Lx - cdy * Ly + Lz) / cn, 0, 1)
canopy_shade = (hs_canopy / hs_flat).astype(np.float32)
del cdx, cdy, cn, clump2, crowns, canopy_h
fine = ndimage.gaussian_filter(RNG.standard_normal((NY, NX)).astype(np.float32), 1.1)
fine /= fine.std()
clump = ndimage.gaussian_filter(RNG.standard_normal((NY, NX)).astype(np.float32), 5)
clump /= clump.std()
grain = ndimage.gaussian_filter(RNG.standard_normal((NY, NX)).astype(np.float32), 2.2)
grain /= grain.std()


def hexrgb(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], np.float32) / 255.0


THEMES = {
    "dark": dict(forest="#1a261d", forest_hi="#223127", cleared="#2b2822", pit="#3b352e", pit_deep="#2b2824",
                 floor="#2d2924", seam="#0d0c0b", dump="#3e382f", dump_top="#463f35", reclam="#28382a",
                 pad="#36332d", road="#5a5347", berm="#22201c", water="#13282a", water_edge="#1d393b",
                 pile="#1f1d1a", shade_lo=0.42, shade_gain=0.95, tex=0.06, canopy=0.55),
    "light": dict(forest="#cad3c4", forest_hi="#d2dacc", cleared="#ddd8cd", pit="#d7cdba", pit_deep="#c8bfae",
                  floor="#cdc3b2", seam="#57524c", dump="#ddd4c4", dump_top="#e4dccf", reclam="#c9d6be",
                  pad="#e4e1d9", road="#f4f1ea", berm="#c4bdaf", water="#a9c6c7", water_edge="#bcd3d3",
                  pile="#6b665f", shade_lo=0.78, shade_gain=0.36, tex=0.02, canopy=0.12),
}

zn = np.clip((z - (-20)) / (130 - (-20)), 0, 1)
results = {}
for theme, T in THEMES.items():
    print(f"render {theme}...")
    img = np.empty((NY, NX, 3), np.float32)
    canopy = np.clip(0.5 + 0.5 * np.tanh(0.8 * clump), 0, 1)[..., None]
    img[:] = hexrgb(T["forest"]) * (1 - canopy) + hexrgb(T["forest_hi"]) * canopy
    img *= (1 + T["tex"] * fine)[..., None]
    sel = clear_mask
    img[sel] = hexrgb(T["cleared"]) * (1 + 0.5 * T["tex"] * grain[sel])[..., None]
    img[reclam_mask] = hexrgb(T["reclam"]) * (1 + 0.6 * T["tex"] * fine[reclam_mask])[..., None]
    dm = dump_mask & ~reclam_mask
    dtop = np.clip((z - 60) / 70, 0, 1)
    dcol = hexrgb(T["dump"]) * (1 - dtop[..., None]) + hexrgb(T["dump_top"]) * dtop[..., None]
    img[dm] = (dcol[dm] * (1 + 0.5 * T["tex"] * grain[dm])[..., None])
    depth = np.clip((70 - z) / 90, 0, 1)
    pcol = hexrgb(T["pit"]) * (1 - depth[..., None]) + hexrgb(T["pit_deep"]) * depth[..., None]
    img[pit_mask] = pcol[pit_mask] * (1 + 0.45 * T["tex"] * grain[pit_mask])[..., None]
    img[seam_mask] = hexrgb(T["seam"]) * (1 + 0.6 * T["tex"] * fine[seam_mask])[..., None]
    img[pad_mask] = hexrgb(T["pad"]) * (1 + 0.3 * T["tex"] * grain[pad_mask])[..., None]
    img[pile_mask] = hexrgb(T["pile"]) * (1 + 0.5 * T["tex"] * fine[pile_mask])[..., None]
    img[berm_mask] = hexrgb(T["berm"])
    img[road_mask] = hexrgb(T["road"]) * (1 + 0.25 * T["tex"] * grain[road_mask])[..., None]
    shade = T["shade_lo"] + T["shade_gain"] * hs
    shade = shade / (T["shade_lo"] + T["shade_gain"] * hs_flat)
    shade = shade * (1 + T["canopy"] * (canopy_shade - 1))
    img *= shade[..., None]
    wd = edt_in(pond_mask)
    wf = np.clip(wd / 25.0, 0, 1)[..., None]
    wcol = hexrgb(T["water_edge"]) * (1 - wf) + hexrgb(T["water"]) * wf
    img[pond_mask] = wcol[pond_mask]
    img = np.clip(img, 0, 1)
    out = Image.fromarray((img * 255 + 0.5).astype(np.uint8), "RGB")
    out.save(OUT / f"basemap-{theme}@2x.webp", "WEBP", quality=80, method=6)
    out.resize((NX // 2, NY // 2), Image.LANCZOS).save(OUT / f"basemap-{theme}.webp", "WEBP", quality=82, method=6)
    results[theme] = out

# --------------------------------------------------------------------------
# Kontur alam (5 m), di luar area tambang
# --------------------------------------------------------------------------
print("contours...")
step = 4
zs = ndimage.gaussian_filter(z, 2.0)[::step, ::step]
xs_s, ys_s = xs[::step], ys[::step]
excl = mask_of(unary_union([mine_core.buffer(20), unary_union([p["poly"] for p in PADS.values()]).buffer(20),
                            unary_union([p["poly"] for p in PONDS.values()]).buffer(10)]))[::step, ::step]
zm = np.ma.array(zs, mask=excl)
cg = contourpy.contour_generator(xs_s, ys_s, zm, line_type="Separate")
contours = []
for lvl in range(40, 135, 5):
    for seg in cg.lines(lvl):
        if len(seg) < 6:
            continue
        line = LineString(seg).simplify(2.5)
        if line.length < 120:
            continue
        contours.append(feature(line, layer="contour", rl=lvl, index=(lvl % 25 == 0)))

# --------------------------------------------------------------------------
# Tulis output
# --------------------------------------------------------------------------
print("write...")
corners = [ll(0, H), ll(W, H), ll(W, 0), ll(0, 0)]  # TL, TR, BR, BL (urutan image source MapLibre)
meta = {
    "site": "Site Bukit Arang (fiktif)",
    "crs": "EPSG:4326",
    "origin_sw": ll(0, 0),
    "size_m": [W, H],
    "bounds": [ll(0, 0)[0], ll(0, 0)[1], ll(W, H)[0], ll(W, H)[1]],
    "center": ll(W / 2, H / 2),
    "view": {"zoom": 14.4, "min_zoom": 13.2, "max_zoom": 19, "bearing": 0},
    "basemap": {
        "dark": {"url": "basemap-dark.webp", "url_2x": "basemap-dark@2x.webp"},
        "light": {"url": "basemap-light.webp", "url_2x": "basemap-light@2x.webp"},
        "coordinates": corners,
        "pixel_size_m": PX,
        "note": "Pakai sebagai MapLibre image source. coordinates = TL, TR, BR, BL.",
    },
    "elevation": {"min_rl": round(float(z.min()), 1), "max_rl": round(float(z.max()), 1), "unit": "m (RL)"},
    "hr01_length_m": round(HR01.length, 1),
    "hr01_node_km": node_km,
}
(OUT / "site-meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2))

write_fc("site-layout.geojson", layout)
write_fc("contours.geojson", contours)
write_fc("geofences.geojson", geof)
write_fc("km-markers.geojson", km_feats)
write_fc("cameras.geojson", cam_feats)

road_feats = []
for e in EDGES.values():
    a_km = node_km.get(e["a"]) if e["road"] == "HR-01" else None
    road_feats.append(feature(e["line"], id=e["id"], road=e["road"], road_name=e["road_name"], from_node=e["a"],
                              to_node=e["b"], kind=e["kind"], length_m=round(e["length"], 1), speed_limit_kmh=e["speed_limit"],
                              width_m=e["width"], grade_pct=round(e["grade"], 2), two_way=True,
                              from_elev_rl=NODES[e["a"]]["elev"], to_elev_rl=NODES[e["b"]]["elev"]))
write_fc("road-network.geojson", road_feats)
node_feats = [feature(Point(n["x"], n["y"]), **{k: v for k, v in n.items() if k not in ("x", "y")}) for n in NODES.values()]
write_fc("road-nodes.geojson", node_feats)
(OUT / "routes.json").write_text(json.dumps({"routes": routes}, ensure_ascii=False, indent=1))

# --------------------------------------------------------------------------
# Laporan ringkas buat dicek
# --------------------------------------------------------------------------
print("\nEDGES:")
for e in EDGES.values():
    print(f"  {e['id']} {e['road']:8s} {e['a']:>7s}->{e['b']:<7s} {e['length']:7.0f} m  grade {e['grade']:+5.1f}%  limit {e['speed_limit']}")
print("\nROUTES (haul):")
for r in routes:
    if r["kind"] == "haul":
        print(f"  {r['id']:12s} {r['length_m']:7.0f} m  {' > '.join(r['nodes'])}")
print("\nHR-01 node KM:", node_km)
print("HR-01 length:", round(HR01.length), "m")
print("elev range:", float(z.min()), float(z.max()))

# --------------------------------------------------------------------------
# Preview PNG (buat dicek manusia, bukan dipakai app)
# --------------------------------------------------------------------------
print("preview...")
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib import font_manager

fam = "Inter" if any("Inter" in f.name for f in font_manager.fontManager.ttflist) else "DejaVu Sans"
plt.rcParams["font.family"] = fam
fig = plt.figure(figsize=(16, 16 * H / W), dpi=150)
ax = fig.add_axes([0, 0, 1, 1])
ax.imshow(np.asarray(results["dark"].resize((NX // 2, NY // 2))), extent=[0, W, 0, H], origin="upper")
ax.set_xlim(0, W)
ax.set_ylim(0, H)
ax.axis("off")
def _local(arr):
    arr = np.asarray(arr)
    return (arr[:, 0] - LON0) * M_LON, (arr[:, 1] - LAT0) * M_LAT


for f in contours:
    lx, ly = _local(f["geometry"]["coordinates"])
    ax.plot(lx, ly, color="#ede6d8", lw=0.55 if f["properties"]["index"] else 0.3,
            alpha=0.22 if f["properties"]["index"] else 0.10)
for f in layout:
    lyr = f["properties"]["layer"]
    if lyr in ("bench_crest", "dump_crest", "bench_toe", "dump_toe") and f["geometry"]["type"] == "LineString":
        lx, ly = _local(f["geometry"]["coordinates"])
        crest = lyr.endswith("crest")
        ax.plot(lx, ly, color="#ede6d8", lw=0.45 if crest else 0.3, alpha=0.38 if crest else 0.18,
                ls="-" if crest else (0, (2, 2)))
GF_COL = {"loading": "#3987e5", "dumping": "#9085e9", "checkpoint": "#ede6d8", "speed_zone": "#f5b70a",
          "restricted": "#e66767", "facility": "#b1a897"}
for f in geof:
    t = f["properties"]["type"]
    for ring in ([f["geometry"]["coordinates"][0]] if f["geometry"]["type"] == "Polygon"
                 else [p[0] for p in f["geometry"]["coordinates"]]):
        arr = np.array(ring)
        lx = (arr[:, 0] - LON0) * M_LON
        ly = (arr[:, 1] - LAT0) * M_LAT
        dashed = t in ("restricted", "speed_zone") or not f["properties"].get("active", True)
        ax.fill(lx, ly, color=GF_COL[t], alpha=0.10 if t != "checkpoint" else 0.25, lw=0)
        ax.plot(lx, ly, color=GF_COL[t], lw=0.9, ls=(0, (3, 2)) if dashed else "-", alpha=0.9)
for e in EDGES.values():
    xy = np.array(e["line"].coords)
    w = {"haul": 2.6, "rim": 2.2, "ramp": 1.8, "dump_ramp": 1.8, "access": 1.3}[e["kind"]]
    ax.plot(xy[:, 0], xy[:, 1], color="#1a1916", lw=w + 1.6, solid_capstyle="round")
    ax.plot(xy[:, 0], xy[:, 1], color="#d9cfbd", lw=w, solid_capstyle="round")
for km, p in km_points:
    major = abs(km - round(km)) < 1e-9
    ax.plot(p.x, p.y, marker="s", ms=4.5 if major else 2.8, color="#f5b70a" if major else "#ede6d8", mec="#1a1916", mew=0.6)
    if major:
        ax.annotate(f"KM {int(round(km))}", (p.x, p.y), xytext=(5, 5), textcoords="offset points", fontsize=7,
                    color="#f5b70a", weight="bold")
for n in NODES.values():
    if n["kind"] in ("loading_point", "dump_point"):
        ax.plot(n["x"], n["y"], marker="o", ms=5, color="#3987e5" if n["kind"] == "loading_point" else "#9085e9",
                mec="#ede6d8", mew=0.8)
        ax.annotate(n["name"], (n["x"], n["y"]), xytext=(6, -10), textcoords="offset points", fontsize=6.5, color="#ede6d8")
for nm, x, y, rank in LABELS:
    ax.text(x, y, nm, color="#ede6d8", fontsize=11 if rank == "major" else 7, ha="center", va="center",
            weight="semibold" if rank == "major" else "normal", alpha=0.95)
for cid, nm, (x, y), kind, hd in CAMERAS:
    ax.plot(x, y, marker="^", ms=5, color="#2dd4bf", mec="#1a1916", mew=0.6)
ax.text(120, 120, "Site Bukit Arang (fiktif) | preview data/site | 1 kotak = 500 m", color="#b1a897", fontsize=8)
for gx in range(0, int(W) + 1, 500):
    ax.axvline(gx, color="#ede6d8", alpha=0.04, lw=0.5)
for gy in range(0, int(H) + 1, 500):
    ax.axhline(gy, color="#ede6d8", alpha=0.04, lw=0.5)
fig.savefig(OUT / "preview.jpg", dpi=150, pil_kwargs={"quality": 86})
plt.close(fig)
print("done")
