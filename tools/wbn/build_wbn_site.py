#!/usr/bin/env python3
"""
Fase 4: peta + master WBN di atas peta fiktif batubara (data/site).

Tidak ada koordinat asli, jadi geometri bka dipakai ulang (basemap, jalan, pit, disposal sama). Yang
berubah: nama pit/dump/area jadi nama asli WBN, lantai Pit BLB dapat jalan baru dengan akses front per
loader, dump teratas (menurut trip) dapat titik + geofence sendiri, dan rute fleet dihitung ulang.

Jalankan dari root project sesudah tools/wbn/build_wbn.py (`make wbn-data` menjalankan keduanya):
    python3 -I tools/wbn/build_wbn_site.py

Masukan: data/site/* (peta bka) + data/profiles/wbn/{units,fleets,production,equipment-models,site}.json.
Keluaran: data/profiles/wbn/site/*.geojson|json (nama file sama dengan data/site), name-map.json, lalu
units.json & fleets.json ditulis ulang (node awal, geofence, rute, kalibrasi), plus demo-scenarios.json
dan quick-messages.json. Aman diulang (hasil sama).
"""
from __future__ import annotations

import heapq
import json
import math
import re
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BKA_SITE = ROOT / "data" / "site"
BKA_MASTER = ROOT / "data" / "master"
PROF = ROOT / "data" / "profiles" / "wbn"
OUT = PROF / "site"

ORE = ("LIM", "SAP", "LAM")
LZ_R = 45.0  # radius area muat (m)
GPS_GAP = 20.0  # jarak aman tepi jalan/area ke area terlarang (m): lebar lajur + simpangan GPS
DZ_R = 50.0  # radius area buang (m)

# nama peta bka -> nama WBN (node, ruas, geofence, layout, kamera, pesan cepat)
RENAME = [
    ("Pit Utara", "Pit BLB"), ("Pit Selatan", "Pit TOFU"),
    ("Disposal Timur", "Disposal BLB"), ("Disposal Barat", "Disposal TOFU"),
    ("ROM Stockpile", "Stockpile ore (TOS)"), ("Checkpoint ROM", "Checkpoint TOS"),
    ("Stockpile Batubara", "Stockpile ore"), ("Seam B2 tersingkap", "Singkapan limonit"),
    ("Seam A1 tersingkap", "Singkapan saprolit"), ("Batas IUP (fiktif)", "Batas IUP (peta fiktif)"),
]

# pit asli -> pit bka tempatnya, urutan barat ke timur. BLB09/BLB05 berbagi ujung timur (dipisah utara/selatan).
PIT_PARENT = {"BLB12": "PIT-U", "BLB10": "PIT-U", "BLB09": "PIT-U", "BLB05": "PIT-U", "TF5": "PIT-S", "TF9": "PIT-S"}
PIT_AREA = {"PIT-U": "BLB", "PIT-S": "TOFU"}
PIT_ALIAS = {"BLB5": "BLB05"}

# dump asli yang dapat titik sendiri, per zona (yang pertama memakai titik dump bka yang sudah ada)
DUMP_ZONES = {
    "DSP-T": ["WD_11@DP_T1", "WD_PLATFORM_WORKSHOP@DP_T2", "AKSES_WD_PLATFORM_WORKSHOP", "AKSES_WD_11",
              "BACKFILL_TOS_BLB_14_EXTEND", "AKSES_TOS_BLB_11"],
    "DSP-B": ["WD_TF_09@DP_B1", "BACKFILL_TF3", "MEDIAN_TOS_TF_11"],
    # ROM jadi simpang stockpile (bukan area): semua TOS di spur, jadi truk tidak lewat area TOS lain
    "ROM": ["TOS_BLB_13", "TOS_BLB_01", "TOS_BLB_11", "TOS_BLB_12", "TOS_BLB_02", "TOS_TF_STM_04", "TOS_TF_11",
            "TOS_TF_PPP_07", "GRIZZLY"],
    "ROAD": ["AKSES_LOADING_POINT", "AKSES_MINING_21", "AKSES_TOS_BLB_12", "AKSES_LOADING_POINT_TF5"],
}
# simpul yang bukan area dump dicoba dulu supaya truk tidak lewat area dump lain
DUMP_ANCHORS = {"DSP-T": ["DT_IN", "DP_T1", "DP_T2"], "DSP-B": ["DB_IN", "DP_B1"], "ROM": ["ROM"],
                "ROAD": ["J3", "J2", "PU_WEST", "PS_TOP", "JFS", "DT_IN", "DB_IN", "J1"]}
# dump kecil digabung ke dump yang namanya mirip: buang awalan/akhiran ini berulang sampai ketemu
DUMP_PREFIX = ("AKSES_", "MEDIAN_", "ROCKWALL_", "DOME_SOIL_", "BF_", "BACKFILL_", "PLATFORM_", "INPIT_")
DUMP_SUFFIX = ("_EXTEND", "_NORTH", "_ATAS")
DUMP_ALIAS = {"CRUSHER": "GRIZZLY"}

# kalibrasi: sama dengan tools/master/generate_master.py
EFF_SPEED = 0.86
JOB_EFF = 0.83


def load(p: Path):
    return json.loads(p.read_text())


def dump(p: Path, obj, compact=False) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    if compact:
        p.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")) + "\n")
    else:
        p.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n")


def rename(s):
    if not isinstance(s, str):
        return s
    for a, b in RENAME:
        s = s.replace(a, b)
    return s


def natural(s):
    return [int(t) if t.isdigit() else t for t in re.split(r"(\d+)", s)]


# ---- geometri: proyeksi lokal meter --------------------------------------------
LAT0, LON0 = -0.62, 116.85
KX = 111_320.0 * math.cos(math.radians(LAT0))
KY = 110_574.0


def xy(c):
    return ((c[0] - LON0) * KX, (c[1] - LAT0) * KY)


def lonlat(p):
    return [round(LON0 + p[0] / KX, 6), round(LAT0 + p[1] / KY, 6)]


def dist(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


def seg_dist(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    L2 = dx * dx + dy * dy
    t = 0.0 if L2 == 0 else max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2))
    return dist(p, (a[0] + t * dx, a[1] + t * dy))


def line_dist(p, pts):
    return min(seg_dist(p, pts[i], pts[i + 1]) for i in range(len(pts) - 1))


def seg_ring_dist(a, b, ring):
    """Jarak terdekat ruas a-b ke ring (0 kalau memotong/masuk), dicuplik tiap 5 m."""
    n = max(1, int(dist(a, b) / 5))
    pts = [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(n + 1)]
    return 0.0 if any(in_poly(p, ring) for p in pts) else min(
        min(line_dist(p, ring) for p in pts), min(seg_dist(v, a, b) for v in ring))


def in_poly(p, ring):
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i]
        xj, yj = ring[j]
        if (yi > p[1]) != (yj > p[1]) and p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def clip(ring, keep):
    """Sutherland-Hodgman: potong cincin [lon,lat] dengan setengah bidang keep(p) -> (inside, cross)."""
    out = []
    n = len(ring)
    for i in range(n):
        cur, prev = ring[i], ring[i - 1]
        ci, pi = keep.inside(cur), keep.inside(prev)
        if ci:
            if not pi:
                out.append(keep.cross(prev, cur))
            out.append(cur)
        elif pi:
            out.append(keep.cross(prev, cur))
    return out


class HalfPlane:
    """axis 0 = lon, 1 = lat; side +1 = >= v, -1 = <= v."""

    def __init__(self, axis, v, side):
        self.axis, self.v, self.side = axis, v, side

    def inside(self, p):
        return (p[self.axis] - self.v) * self.side >= 0

    def cross(self, a, b):
        t = (self.v - a[self.axis]) / (b[self.axis] - a[self.axis])
        return [round(a[0] + t * (b[0] - a[0]), 6), round(a[1] + t * (b[1] - a[1]), 6)]


def ring_of(feature):
    g = feature["geometry"]
    c = g["coordinates"]
    return c[0] if g["type"] == "Polygon" else c


def circle(center_xy, r, n=48):
    pts = [lonlat((center_xy[0] + r * math.cos(2 * math.pi * i / n), center_xy[1] + r * math.sin(2 * math.pi * i / n)))
           for i in range(n)]
    return [pts + [pts[0]]]


# ---- graf jalan ----------------------------------------------------------------
class Site:
    def __init__(self):
        self.nodes = {f["properties"]["id"]: f for f in load(BKA_SITE / "road-nodes.geojson")["features"]}
        self.edges = {f["properties"]["id"]: f for f in load(BKA_SITE / "road-network.geojson")["features"]}
        self.n_edge = 0
        self.tips: list[tuple[float, float]] = []  # pusat area muat/buang yang sudah dipakai
        self.blocked: list[list[tuple[float, float]]] = []  # ring area terlarang aktif (sump, kolam)

    def pt(self, nid):
        return xy(self.nodes[nid]["geometry"]["coordinates"])

    def add_node(self, nid, kind, name, p, elev, **props):
        assert nid not in self.nodes and len(nid) <= 12, nid
        self.nodes[nid] = {"type": "Feature", "properties": {"id": nid, "kind": kind, "name": name, "elev": elev, **props},
                           "geometry": {"type": "Point", "coordinates": lonlat(p)}}

    def add_edge(self, a, b, road, road_name, kind, speed, width):
        self.n_edge += 1
        eid = f"EW{self.n_edge:02d}"
        pa, pb = self.pt(a), self.pt(b)
        L = dist(pa, pb)
        ea, eb = self.nodes[a]["properties"].get("elev") or 0, self.nodes[b]["properties"].get("elev") or 0
        self.edges[eid] = {"type": "Feature", "properties": {
            "id": eid, "road": road, "road_name": road_name, "from_node": a, "to_node": b, "kind": kind,
            "length_m": round(L, 1), "speed_limit_kmh": speed, "width_m": width,
            "grade_pct": round((eb - ea) / L * 100, 2), "two_way": True},
            "geometry": {"type": "LineString", "coordinates": [lonlat(pa), lonlat(pb)]}}
        return eid

    def edge_pts(self, eid):
        return [xy(c) for c in self.edges[eid]["geometry"]["coordinates"]]

    def free(self, tip, r, anchor, apart=False):
        """
        Titik `tip` (ujung spur dari `anchor`, atau `anchor` sendiri kalau titik buntu) tidak menutupi jalan lain,
        tidak terlalu dekat area lain, dan spur-nya tidak lewat area yang sudah ada.
        """
        if any(dist(tip, t) < 2 * max(r, LZ_R) + 30 for t in self.tips):
            return False
        # area muat/buang di tepi sump atau kolam bikin alert area terlarang tiap siklus
        if any(in_poly(tip, ring) or line_dist(tip, ring) < r + GPS_GAP for ring in self.blocked):
            return False
        # jalan spur sendiri juga jangan menyerempet sump/kolam (unit lewat tepinya tiap siklus)
        a = self.pt(anchor)
        if any(seg_ring_dist(a, tip, ring) < 9 + GPS_GAP for ring in self.blocked):
            return False
        for nid in self.nodes:
            if nid != anchor and dist(tip, self.pt(nid)) < r + 60:
                return False
        a = self.pt(anchor)
        self_dead_end = dist(tip, a) < 1
        for eid, e in self.edges.items():
            if self_dead_end and anchor in (e["properties"]["from_node"], e["properties"]["to_node"]):
                continue
            if line_dist(tip, self.edge_pts(eid)) < r + 20:
                return False
        # spur front tidak boleh sejajar dekat jalan lain: truk di jalan itu terbaca di spur (15 km/jam) -> overspeed
        mids = [(a[0] + (tip[0] - a[0]) * k / 10, a[1] + (tip[1] - a[1]) * k / 10) for k in range(1, 10)]
        mids = [p for p in mids if dist(p, a) >= 50]
        if apart and any(line_dist(p, self.edge_pts(eid)) < 30 for p in mids for eid in self.edges):
            return False
        # spur dari titik yang sudah jadi area (mis. ROM) boleh mulai dari area itu sendiri
        return self_dead_end or all(seg_dist(t, a, tip) >= max(r, LZ_R) + 20 for t in self.tips if dist(t, a) >= 1)

    def spur(self, anchor, zone_ok, r, lengths, bearings, apart=False):
        a = self.pt(anchor)
        for L in lengths:
            for b in bearings:
                rad = math.radians(b)
                tip = (a[0] + L * math.sin(rad), a[1] + L * math.cos(rad))
                if zone_ok(tip) and self.free(tip, r, anchor, apart):
                    return tip
        return None

    def degree(self, nid):
        return sum(1 for e in self.edges.values() if nid in (e["properties"]["from_node"], e["properties"]["to_node"]))

    def shortest(self, src, dst):
        adj = defaultdict(list)
        for eid, e in self.edges.items():
            p = e["properties"]
            adj[p["from_node"]].append((p["to_node"], eid, "forward", p["length_m"]))
            if p.get("two_way", True):
                adj[p["to_node"]].append((p["from_node"], eid, "reverse", p["length_m"]))
        best = {src: 0.0}
        prev = {}
        q = [(0.0, src)]
        while q:
            d, n = heapq.heappop(q)
            if n == dst:
                break
            if d > best.get(n, math.inf):
                continue
            for m, eid, dr, L in adj[n]:
                nd = d + L
                if nd < best.get(m, math.inf):
                    best[m] = nd
                    prev[m] = (n, eid, dr)
                    heapq.heappush(q, (nd, m))
        assert dst in best, f"tidak ada jalan {src} -> {dst}"
        steps, nodes, n = [], [dst], dst
        while n != src:
            pn, eid, dr = prev[n]
            steps.append({"edge": eid, "dir": dr})
            nodes.append(pn)
            n = pn
        return nodes[::-1], steps[::-1], round(best[dst], 1)


def main():
    units_doc = load(PROF / "units.json")
    units = units_doc["units"]
    unit_by_id = {u["id"]: u for u in units}
    fleets = load(PROF / "fleets.json")["fleets"]
    models = {m["id"]: m for m in load(PROF / "equipment-models.json")["models"]}
    site_cfg = load(PROF / "site.json")
    prod = load(PROF / "production.json")["rows"]
    layout = load(BKA_SITE / "site-layout.geojson")
    bka_gf = load(BKA_SITE / "geofences.geojson")["features"]

    S = Site()
    S.blocked = [[xy(c) for c in ring_of(f)] for f in bka_gf
                 if f["properties"]["type"] == "restricted" and f["properties"].get("active", True)]
    for f in S.nodes.values():
        f["properties"]["name"] = rename(f["properties"]["name"])
    for f in S.edges.values():
        f["properties"]["road_name"] = rename(f["properties"]["road_name"])
    pit_feat = {f["properties"]["id"]: f for f in layout["features"] if f["properties"].get("layer") == "pit"}
    disposal = {f["properties"]["id"]: f for f in layout["features"] if f["properties"].get("layer") == "disposal"}
    boundary = next(f for f in layout["features"] if f["properties"].get("layer") == "boundary")
    pit_xy = {k: [xy(c) for c in ring_of(f)] for k, f in pit_feat.items()}

    # ---- lantai Pit BLB: jalan baru dari LP03 ke timur, naik ke PU_TOP -----------------------------------
    for n in ("LP01", "LP02", "LP03", "LP04", "LP05"):
        S.nodes[n]["properties"].update(kind="junction", name=f"Simpang lantai pit {n[-1]}")
        S.nodes[n]["properties"].pop("material", None)
    S.nodes["ROM"]["properties"].update(kind="junction", name="Simpang stockpile ore (TOS)")
    S.nodes["ROM"]["properties"].pop("material", None)
    chain = ["LP03"]
    for k in range(7):
        nid = f"PF{k + 1}"
        S.add_node(nid, "junction", f"Simpang lantai Pit BLB {k + 1}", xy([116.8352 + k * 0.0016, -0.6093]),
                   round(-20 + 40 * k / 6, 1))
        S.add_edge(chain[-1], nid, "PF-BLB", "Jalan lantai Pit BLB", "ramp", 25, 22)
        chain.append(nid)
    S.add_edge("PF7", "PU_TOP", "RMP-BLB", "Ramp timur Pit BLB", "ramp", 20, 25)
    assert all(in_poly(S.pt(n), pit_xy["PIT-U"]) for n in chain), "lantai pit BLB keluar dari polygon pit"
    # lantai Pit TOFU: jalan dari LP04 ke utara lalu ke barat
    chain_s = ["LP04"]
    for k, lon in enumerate((116.8452, 116.8434, 116.8416)):
        nid = f"PS{k + 1}"
        S.add_node(nid, "junction", f"Simpang lantai Pit TOFU {k + 1}", xy([lon, -0.6270]), 20.0)
        S.add_edge(chain_s[-1], nid, "PF-TF", "Jalan lantai Pit TOFU", "ramp", 25, 22)
        chain_s.append(nid)
    assert all(in_poly(S.pt(n), pit_xy["PIT-S"]) for n in chain_s), "lantai pit TOFU keluar dari polygon pit"

    # ---- wilayah pit asli: potong polygon pit bka ---------------------------------------------------------
    def strips(parent, cuts):
        ring = ring_of(pit_feat[parent])
        out = {}
        for pit, planes in cuts.items():
            r = ring
            for hp in planes:
                r = clip(r, hp)
            if r[0] != r[-1]:
                r = r + [r[0]]
            out[pit] = r
        return out

    pit_rings = {}
    pit_rings.update(strips("PIT-U", {
        "BLB12": [HalfPlane(0, 116.8408, -1)],
        "BLB10": [HalfPlane(0, 116.8408, 1), HalfPlane(0, 116.8452, -1)],
        "BLB09": [HalfPlane(0, 116.8452, 1), HalfPlane(1, -0.6089, 1)],
        "BLB05": [HalfPlane(0, 116.8452, 1), HalfPlane(1, -0.6089, -1)],
    }))
    pit_rings.update(strips("PIT-S", {
        "TF5": [HalfPlane(0, 116.8440, -1)],
        "TF9": [HalfPlane(0, 116.8440, 1)],
    }))
    pit_ring_xy = {k: [xy(c) for c in r] for k, r in pit_rings.items()}

    # ---- area muat: satu per fleet + satu per pit yang tidak punya fleet -------------------------------------
    pit_loader_trips = defaultdict(Counter)
    pit_mat = defaultdict(Counter)
    for r in prod:
        pit_loader_trips[r["pit"]][r["loader"]] += r["trips"]
        pit_mat[r["pit"]][r["material"]] += r["trips"]
    fleet_loaders = {f["loader_id"] for f in fleets}
    load_areas = []  # dict(id, node, pit, loader, material, name, fleet)
    for f in fleets:
        load_areas.append({"pit": f["pit"], "loader": f["loader_id"], "material": f["material"], "fleet": f["id"]})
    for pit in PIT_PARENT:
        if not any(a["pit"] == pit for a in load_areas):
            spare = next(ld for ld, _ in pit_loader_trips[pit].most_common() if ld not in fleet_loaders)
            load_areas.append({"pit": pit, "loader": spare, "material": pit_mat[pit].most_common(1)[0][0], "fleet": None})
    # titik buntu yang sudah ada dipakai langsung; spur tidak dibuat dari titik yang sudah jadi area muat
    dead_ends = {"PIT-U": ["LP02"], "PIT-S": ["LP05"]}
    spur_anchors = {"PIT-U": [*chain[1:], "LP03"], "PIT-S": chain_s[1:]}
    used_existing = set()
    for a in sorted(load_areas, key=lambda a: (list(PIT_PARENT).index(a["pit"]), a["fleet"] is None,
                                              natural(a["fleet"] or ""))):
        ring = pit_ring_xy[a["pit"]]
        ok = lambda p, ring=ring: in_poly(p, ring)  # noqa: E731
        compact = a["loader"].replace(" ", "")
        nid, gid = (f"LP_{compact}", f"GF-LZ-{compact}") if a["fleet"] else (f"LP_{a['pit']}", f"GF-LZ-{a['pit']}")
        anchors = spur_anchors[PIT_PARENT[a["pit"]]]
        dead = next((n for n in dead_ends[PIT_PARENT[a["pit"]]] if n not in used_existing and S.degree(n) == 1
                     and ok(S.pt(n)) and S.free(S.pt(n), LZ_R, n)), None)
        a["name"] = f"Front {a['loader']} ({a['pit']})"
        if dead:
            used_existing.add(dead)
            a["node"] = dead
            S.nodes[dead]["properties"].update(kind="loading_point", name=a["name"], material=a["material"])
            S.tips.append(S.pt(dead))
        else:
            tip = None
            # pilihan rapat cuma cadangan (pit sempit di samping sump), supaya area lain tidak ikut bergeser
            for lengths, bearings in (((130, 170), (0, 180, 30, 330, 150, 210, 60, 300, 120, 240)),
                                      ((100, 150, 210, 250), tuple(range(0, 360, 15)))):
                for anc in anchors:
                    tip = S.spur(anc, ok, LZ_R, lengths, bearings, apart=True)
                    if tip:
                        break
                if tip:
                    break
            assert tip, f"tidak ada tempat area muat {a['pit']} {a['loader']}"
            elev = S.nodes[anc]["properties"].get("elev") or 0
            S.add_node(nid, "loading_point", a["name"], tip, elev, material=a["material"])
            S.add_edge(anc, nid, f"AF-{len(S.tips) + 1:02d}", f"Akses front {a['loader']}", "ramp", 15, 18)
            S.tips.append(tip)
            a["node"] = nid
        a["id"] = gid

    # ---- area buang -----------------------------------------------------------------------------------------
    dump_trips = Counter()
    dump_mat = defaultdict(Counter)
    dump_pit = defaultdict(Counter)
    for r in prod:
        dump_trips[r["dump"]] += r["trips"]
        dump_mat[r["dump"]][r["material"]] += r["trips"]
        dump_pit[r["dump"]][r["pit"]] += r["trips"]
    pits_all_xy = list(pit_xy.values()) + [[xy(c) for c in ring_of(f)] for f in disposal.values()]
    bnd = [xy(c) for c in ring_of(boundary)]
    rom = S.pt("ROM")
    zone_ok = {
        "DSP-T": lambda p: in_poly(p, [xy(c) for c in ring_of(disposal["DSP-T"])]),
        "DSP-B": lambda p: in_poly(p, [xy(c) for c in ring_of(disposal["DSP-B"])]),
        "ROM": lambda p: dist(p, rom) <= 360,
        "ROAD": lambda p: in_poly(p, bnd) and not any(in_poly(p, r) for r in pits_all_xy),
    }
    dump_areas = {}  # real name -> dict(id, node, material, name)
    n_dump = 0
    for zone, names in DUMP_ZONES.items():
        for entry in names:
            real, _, existing = entry.partition("@")
            assert real in dump_trips, f"dump {real} tidak ada di production"
            mat = dump_mat[real].most_common(1)[0][0]
            label = real.replace("_", " ")
            if existing:
                nid = existing
                S.nodes[nid]["properties"].update(kind="dump_point", name=f"Dump {label}", material=mat)
                S.tips.append(S.pt(nid))
            else:
                tip = None
                for anc in DUMP_ANCHORS[zone]:
                    tip = S.spur(anc, zone_ok[zone], DZ_R, (150, 220, 290), [b * 30 for b in range(12)])
                    if tip:
                        break
                assert tip, f"tidak ada tempat dump {real} di zona {zone}"
                n_dump += 1
                nid = f"DZ{n_dump:02d}"
                elev = (S.nodes[anc]["properties"].get("elev") or 0) + 2
                S.add_node(nid, "dump_point", f"Dump {label}", tip, elev, material=mat)
                S.add_edge(anc, nid, f"AD-{n_dump:02d}", f"Akses dump {label}", "dump_ramp", 15, 20)
                S.tips.append(tip)
            dump_areas[real] = {"id": f"GF-DZ-{real.replace('_', '-')}", "node": nid, "material": mat,
                                "name": f"Dump {label}", "zone": zone}

    def area_of(real):
        pit = dump_pit[real].most_common(1)[0][0]
        return "TOFU" if pit.startswith("TF") else "BLB"

    dump_map, dump_rule = {}, {}
    for real in sorted(dump_trips, key=lambda d: -dump_trips[d]):
        if real in dump_areas:
            dump_map[real], dump_rule[real] = dump_areas[real]["id"], "titik sendiri"
            continue
        cand = DUMP_ALIAS.get(real, real)
        changed = True
        while cand not in dump_areas and changed:
            changed = False
            for p in DUMP_PREFIX:
                if cand.startswith(p) and cand[len(p):]:
                    cand, changed = cand[len(p):], True
            for s in DUMP_SUFFIX:
                if cand.endswith(s):
                    cand, changed = cand[: -len(s)], True
        if cand in dump_areas:
            dump_map[real], dump_rule[real] = dump_areas[cand]["id"], f"nama mirip {cand}"
            continue
        area = area_of(real)
        if real.startswith(("AKSES_", "PEMBUATAN_")) or "LOADING_POINT" in real:
            tgt = "AKSES_LOADING_POINT_TF5" if area == "TOFU" else "AKSES_MINING_21"
            why = f"jalan/akses {area}"
        elif dump_mat[real].most_common(1)[0][0] in ORE:
            tgt = "TOS_TF_11" if area == "TOFU" else "TOS_BLB_13"
            why = f"stockpile ore {area}"
        else:
            tgt = "WD_TF_09" if area == "TOFU" else "WD_11"
            why = f"waste dump {area}"
        dump_map[real], dump_rule[real] = dump_areas[tgt]["id"], why

    # ---- geofence -------------------------------------------------------------------------------------------
    gfs = []
    for f in bka_gf:
        p = f["properties"]
        if p["type"] in ("loading", "dumping"):
            continue  # area bka (loader EX-0x, material OB/COAL) diganti area WBN di bawah
        f = json.loads(json.dumps(f))
        f["properties"]["name"] = rename(p["name"])
        gfs.append(f)
    for a in load_areas:
        gfs.append({"type": "Feature", "properties": {
            "id": a["id"], "type": "loading", "name": f"Area {a['name']}", "node": a["node"],
            "loader_unit_id": a["loader"], "material": a["material"], "speed_limit_kmh": 10,
            "follows_loader": True, "radius_m": LZ_R, "pit": a["pit"]},
            "geometry": {"type": "Polygon", "coordinates": circle(S.pt(a["node"]), LZ_R)}})
    for real, d in dump_areas.items():
        gfs.append({"type": "Feature", "properties": {
            "id": d["id"], "type": "dumping", "name": f"Area {d['name']}", "node": d["node"],
            "material": d["material"], "speed_limit_kmh": 10, "capacity": 2, "radius_m": DZ_R, "dump": real},
            "geometry": {"type": "Polygon", "coordinates": circle(S.pt(d["node"]), DZ_R)}})
    ids = [g["properties"]["id"] for g in gfs]
    assert len(ids) == len(set(ids)), "id geofence dobel"
    for g in gfs:
        if g["properties"]["type"] in ("loading", "dumping"):
            c = S.pt(g["properties"]["node"])
            assert S.blocked and all(
                not in_poly(c, ring) and line_dist(c, ring) >= g["properties"]["radius_m"] + GPS_GAP
                for ring in S.blocked), f"{g['properties']['id']} menumpuk area terlarang"
    # tiap jalan berjarak >= setengah lebar + GPS_GAP dari area terlarang aktif, supaya unit tidak "masuk" tiap lewat
    for eid, e in S.edges.items():
        pts, half = S.edge_pts(eid), (e["properties"].get("width_m") or 20) / 2
        for ring in S.blocked:
            d = min(seg_ring_dist(pts[i], pts[i + 1], ring) for i in range(len(pts) - 1))
            assert d >= half + GPS_GAP, f"jalan {eid} {e['properties']['road_name']} {d:.0f} m dari area terlarang"
    # pola id yang diterima API (geofences.schema.ts, routes.schema.ts)
    assert all(re.fullmatch(r"GF-[A-Z0-9-]+", i) for i in ids), ids
    assert all(re.fullmatch(r"[A-Z0-9_]{2,12}", n) for n in S.nodes), list(S.nodes)

    # ---- fleet: titik, rute, kalibrasi ---------------------------------------------------------------------
    la_by_fleet = {a["fleet"]: a for a in load_areas if a["fleet"]}
    hours = site_cfg["schedule"]["effective_hours_plan"]
    adt = models["ADT"]
    routes = []

    def speed_for(m, grade, loaded):
        s = m["speed"]
        flat, up8 = (s["loaded_flat"], s["loaded_up8"]) if loaded else (s["empty_flat"], s["empty_up8"])
        if grade > 1.5:
            v = flat - (flat - up8) * min(grade, 10) / 8.0
        elif grade < -1.5:
            v = min(flat, s["down_loaded_max"] if loaded else s["down_empty_max"])
        else:
            v = flat
        return max(v, 8)

    def travel_min(steps, loaded):
        t = 0.0
        for st in steps:
            e = S.edges[st["edge"]]["properties"]
            g = e["grade_pct"] if st["dir"] == "forward" else -e["grade_pct"]
            v = min(speed_for(adt, g, loaded), e["speed_limit_kmh"]) * EFF_SPEED
            t += (e["length_m"] / 1000.0) / v * 60.0
        return t

    for f in fleets:
        la = la_by_fleet[f["id"]]
        dz = dump_areas.get(f["dump"])
        assert dz, f"dump fleet {f['id']} ({f['dump']}) belum punya titik"
        f.update(load_node=la["node"], load_geofence=la["id"], dump_node=dz["node"], dump_geofence=dz["id"],
                 haul_route=f"R-{f['id']}-HAUL", return_route=f"R-{f['id']}-RETURN")
        for kind, a, b, rid, name in (("haul", la["node"], dz["node"], f["haul_route"], f"{la['name']} ke {dz['name']}"),
                                      ("return", dz["node"], la["node"], f["return_route"], f"{dz['name']} ke {la['name']}")):
            nodes, steps, L = S.shortest(a, b)
            routes.append({"id": rid, "fleet": f["id"], "kind": kind, "name": name, "from_node": a, "to_node": b,
                           "nodes": nodes, "edges": steps, "length_m": L})
        haul = next(r for r in routes if r["id"] == f["haul_route"])
        ret = next(r for r in routes if r["id"] == f["return_route"])
        loader = unit_by_id[f["loader_id"]]
        lm = models[loader["model_id"]]
        n = len(f["initial_trucks"])
        f["active"] = n > 0
        if not f["active"]:
            f["note"] = (f.get("note") or "") + " Nonaktif: tidak ada ADT yang paling banyak ikut loader ini di 25 Nov."
        passes = (lm.get("passes") or {}).get("ADT", 12)
        load_min = (passes * (lm.get("cycle_s") or 20) + 35) / 60.0
        h_min, r_min = travel_min(haul["edges"], True), travel_min(ret["edges"], False)
        dump_min = (adt["dump_s"] + 25) / 60.0
        ct = load_min + h_min + dump_min + r_min
        mf = n * load_min / ct if n else 0.0
        payload = adt["payload"][f["material"]]
        rate = 0.0 if n == 0 else (60.0 / load_min if mf >= 1 else n * 60.0 / ct) * payload * JOB_EFF
        lph = n * adt["fuel"]["working_lph"] + lm["fuel"]["working_lph"] * ((0.55 + 0.45 * min(mf, 1.0)) if n else 0.2)
        f["calibration"] = {
            "truck_model": "ADT", "trucks": n, "passes_per_truck": passes, "loader_model": loader["model_id"],
            "haul_km": round(haul["length_m"] / 1000, 2), "load_min": round(load_min, 1),
            "haul_loaded_min": round(h_min, 1), "dump_min": round(dump_min, 1), "return_empty_min": round(r_min, 1),
            "cycle_time_min_no_queue": round(ct, 1), "match_factor": round(mf, 2),
            "queue_min_per_cycle_est": round(max(0.0, n * load_min - ct), 1) if n else 0.0,
            "loader_hang_min_per_truck_cycle_est": round(max(0.0, ct - n * load_min), 1) if n else 0.0,
            "productivity_per_hour": round(rate), "unit": "TON",
            "per_shift_est": round(rate * hours, -1), "ritase_per_truck_per_shift": round(rate / payload / n * hours, 1) if n else 0,
            "fuel_ratio_est": round(lph / rate, 2) if rate else None,
            "note": "Perkiraan kasar dari jarak & batas kecepatan rute di peta fiktif (payload 35 t). Simulator boleh beda +-10%.",
        }
        f.pop("todo", None)
        for t in f["initial_trucks"]:
            assert unit_by_id[t]["fleet_id"] == f["id"], (t, f["id"])

    # ---- unit: node awal + status --------------------------------------------------------------------------
    la_by_loader = {a["loader"]: a for a in load_areas}
    fleet_by_id = {f["id"]: f for f in fleets}
    road_nodes = ["J1", "J2", "J3", "JFS", "DT_IN", "DB_IN", "PU_TOP", "PU_WEST", "PS_TOP"]
    pit_nodes = ["LP01", "LP04", *chain[1:], *chain_s[1:]]
    work_nodes = [a["node"] for a in load_areas] + [d["node"] for d in dump_areas.values()]
    dump_nodes = [d["node"] for d in dump_areas.values()]
    rr = Counter()

    def rotate(key, lst):
        rr[key] += 1
        return lst[(rr[key] - 1) % len(lst)]

    place_log = Counter()
    for u in sorted(units, key=lambda u: natural(u["id"])):
        cls, st = u["class"], u["initial"]["status"]
        fl = fleet_by_id.get(u["fleet_id"]) if u["fleet_id"] else None
        if u.get("status_hint") in ("scrap", "demob"):
            node, st, why = "WS", "standby", "scrap/demob"
        elif fl and cls in ("adt", "dump_truck"):
            node, st, why = fl["load_node"], "operating", "fleet"
        elif u["id"] in la_by_loader:
            a = la_by_loader[u["id"]]
            active = fleet_by_id[a["fleet"]]["active"] if a["fleet"] else False
            node, st, why = a["node"], ("operating" if active else "standby"), "front"
        elif st == "breakdown":
            node, why = "WS", "breakdown"
        elif cls in ("adt", "dump_truck"):
            node, why = "PARK", "hauler cadangan"
        elif cls in ("excavator", "wheel_loader"):
            node, why = (rotate("pit", pit_nodes) if st == "operating" else "PARK"), "loader tanpa fleet"
        elif cls == "dozer":
            node, why = rotate("dozer", work_nodes), "dozer"
        elif cls in ("grader", "compactor", "water_truck"):
            node, why = rotate("road", road_nodes), "jalan"
        elif cls == "tower_light":
            node, why = rotate("tl", work_nodes), "tower light"
        elif cls == "genset":
            node, why = rotate("gn", ["WS", "OFF", "FS"]), "genset"
        elif cls == "fuel_truck":
            node, why = "FS", "fuel"
        elif cls in ("light_vehicle", "manhaul"):
            node, why = rotate("lv", ["OFF", "WS"]), "kantor/workshop"
        else:
            node, why = "WS", "support"
        reason = "S06" if st == "standby" else None
        u["initial"] = {"node": node, "status": st, "reason_code": reason}
        place_log[f"{why}:{node if why in ('fuel', 'support', 'hauler cadangan', 'breakdown', 'scrap/demob') else '*'}"] += 1
        assert node in S.nodes, (u["id"], node)
    del dump_nodes

    # ---- layout: pit asli + label area ---------------------------------------------------------------------
    lay_out = []
    pit_layout_id = {}
    for f in layout["features"]:
        p = f["properties"]
        if p.get("layer") == "pit":
            parent = p["id"]
            for pit, ring in pit_rings.items():
                if PIT_PARENT[pit] != parent:
                    continue
                lid = f"PIT-{pit}"
                pit_layout_id[pit] = lid
                lay_out.append({"type": "Feature", "properties": {
                    "layer": "pit", "id": lid, "name": pit, "area": PIT_AREA[parent], "parent": parent,
                    "rim_rl": p.get("rim_rl"), "floor_rl": p.get("floor_rl")},
                    "geometry": {"type": "Polygon", "coordinates": [ring]}})
                cx = sum(c[0] for c in ring[:-1]) / (len(ring) - 1)
                cy = sum(c[1] for c in ring[:-1]) / (len(ring) - 1)
                lay_out.append({"type": "Feature", "properties": {"layer": "place_label", "name": pit, "rank": "minor"},
                                "geometry": {"type": "Point", "coordinates": [round(cx, 6), round(cy, 6)]}})
            continue
        f = json.loads(json.dumps(f))
        for k in ("name", "label"):
            if k in f["properties"]:
                f["properties"][k] = rename(f["properties"][k])
        if p.get("layer") == "place_label" and p.get("name") in ("Pit Utara", "Pit Selatan"):
            f["properties"]["name"] = "BLB" if p["name"] == "Pit Utara" else "TOFU"
        lay_out.append(f)
    for pit, a in ((a["pit"], a) for a in load_areas):
        assert in_poly(S.pt(a["node"]), pit_ring_xy[pit]), f"area muat {a['id']} di luar pit {pit}"

    # ---- tulis ---------------------------------------------------------------------------------------------
    fc = lambda feats: {"type": "FeatureCollection", "features": feats}  # noqa: E731
    dump(OUT / "road-nodes.geojson", fc(list(S.nodes.values())), compact=True)
    dump(OUT / "road-network.geojson", fc(list(S.edges.values())), compact=True)
    # fleet dikunci front (9 Des 2026): area front tanpa excavator, membawa waktu muat per truk (kalibrasi fleet)
    load_min = {f["load_geofence"]: f["calibration"]["load_min"] for f in fleets}
    for g in gfs:
        p = g["properties"]
        if p["type"] == "loading":
            p.pop("loader_unit_id", None)
            p.pop("follows_loader", None)
            p["load_min"] = load_min.get(p["id"], 3.5)
    dump(OUT / "geofences.geojson", fc(gfs), compact=True)
    dump(OUT / "site-layout.geojson", fc(lay_out), compact=True)
    dump(OUT / "routes.json", {"routes": routes})
    cams = load(BKA_SITE / "cameras.geojson")
    for c in cams["features"]:
        c["properties"]["name"] = rename(c["properties"]["name"])
    dump(OUT / "cameras.geojson", cams, compact=True)
    dump(OUT / "site-meta.json", load(BKA_SITE / "site-meta.json"))
    pit_map = {pit: pit_layout_id[pit] for pit in PIT_PARENT}
    pit_map.update({alias: pit_layout_id[real] for alias, real in PIT_ALIAS.items()})
    by_pit = {}
    for a in load_areas:
        by_pit.setdefault(a["pit"], a["id"])
    by_pit.update({alias: by_pit[real] for alias, real in PIT_ALIAS.items()})
    dump(OUT / "name-map.json", {
        "note": "Nama asli WBN (production.json, hour-meter.json) -> id peta. Dibuat tools/wbn/build_wbn_site.py.",
        "pit": pit_map,
        "loading": {"by_pit": by_pit, "by_loader": {a["loader"]: a["id"] for a in load_areas}},
        "dump": dump_map,
        "dump_rule": dump_rule,
    })
    # excavator tidak dipantau (tanpa sensor, keputusan 7 Des): unitnya tidak masuk units.json, fleet tanpa loader_id.
    # production.json tetap per excavator; seed memetakannya ke fleet lewat name-map loading.by_loader.
    units_doc["units"] = [u for u in units if u["class"] != "excavator"]
    dump(PROF / "units.json", units_doc)
    dump(PROF / "fleets.json", {"fleets": [{k: v for k, v in f.items() if k != "loader_id"} for f in fleets]})

    qm = load(BKA_MASTER / "quick-messages.json")
    for lst in qm.values():
        for q in lst:
            q["text"] = rename(q["text"])
    dump(PROF / "quick-messages.json", qm)
    # skenario bka memakai id unit batubara (DT-204, EX-05, ...): untuk WBN cuma yang tidak butuh unit tertentu
    scn = [s for s in load(BKA_MASTER / "demo-scenarios.json")["scenarios"] if s["id"] in ("SCN-04", "SCN-05")]
    for s in scn:
        if s["id"] == "SCN-05":
            s["summary"] = "Sistem membandingkan match factor semua fleet dan memberi saran pindah truk dari fleet yang antri ke fleet yang excavatornya menunggu."
            s["params"] = {}
            s.pop("expected", None)
    dump(PROF / "demo-scenarios.json", {"scenarios": scn})

    active = sum(1 for f in fleets if f["active"])
    print(f"nodes={len(S.nodes)} edges={len(S.edges)} geofences={len(gfs)} load_areas={len(load_areas)} "
          f"dump_areas={len(dump_areas)} dumps_mapped={len(dump_map)} routes={len(routes)} "
          f"fleets={len(fleets)} active={active} units={len(units)} -> {OUT.relative_to(ROOT)}")
    print("placement:", dict(sorted(place_log.items())))
    for f in fleets:
        c = f["calibration"]
        print(f"  {f['id']:4} {f['loader_id']:9} {f['material']:7} {f['pit']:6} -> {f['dump']:28} trucks={c['trucks']} "
              f"haul={c['haul_km']}km ct={c['cycle_time_min_no_queue']}m mf={c['match_factor']} active={f['active']}")


if __name__ == "__main__":
    main()
