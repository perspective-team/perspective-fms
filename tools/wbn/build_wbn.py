#!/usr/bin/env python3
"""
Bersihkan Excel asli klien WBN (tambang nikel) jadi JSON di data/profiles/wbn/.

Jalankan dari root project (atau `make wbn-data`):
    uv run -q --with openpyxl --with xlrd python -I tools/wbn/build_wbn.py \
        --src data/source/wbn --out data/profiles/wbn

Excel klien = data tidak dipercaya: script ini sengaja di luar folder sumber dan
dijalankan dengan `python -I`. Excel tidak di-commit (gitignore), JSON hasilnya di-commit.
Bentuk tiap file JSON dijelaskan di data/profiles/wbn/README.md. Apa yang dibuang atau
diubah, dan kenapa, ditulis ke data/profiles/wbn/report.md.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

import openpyxl
import xlrd

ROOT = Path(__file__).resolve().parents[2]

PROD_FILE = "PRODUKSI MINING 29 OKTOBER - 27 NOVEMBER 2026 (3).xlsx"
REV_FILE = "27112026 - Estimasi Revenue WBN November 2026.xlsx"
P2H_ADT_FILE = "1. FR.STM.MO-001 P2H ADT.xls"
P2H_DTH_FILE = "2. FR.STM.MO-002 P2H DTH WT FT ST MH.xls"

WBN_T = 32.5  # ton per trip yang ditagih klien (kolom Ton (WBN)), cuma buat cek sumber
PAYLOAD_T = 35.0  # payload nominal semua hauler; produksi = trip x 35 t (keputusan Abel 3 Des 2026)
SRC_PAYLOAD_T = 33.984  # kolom Capacity/Ton di Excel
# ton -> BCM, dihitung balik dari sheet Outlook (LAM belum ada di Outlook: asumsi sama dengan LIM)
FACTOR = {"WASTE": 2.11, "QUARRY": 2.11, "LIM": 1.64, "LAM": 1.64, "SAP": 1.86, "TOPSOIL": 1.4}
ORE = ("LIM", "SAP", "LAM")
SHIFTS_PER_MONTH = 60

# TYPE UNIT di LIST UNIT -> kelas unit
TYPE_CLASS = {
    "ADT": "adt", "DTH 30T": "dump_truck",
    "EXC": "excavator", "EXC 20T": "excavator", "EXC 30T": "excavator", "EXC 30T RB": "excavator",
    "EXC 40T": "excavator", "EXC 50T": "excavator",
    "BULLDOZER": "dozer", "MOTOR GRADER": "grader", "WATER TRUCK": "water_truck", "FUEL TRUCK": "fuel_truck",
    "LIGHT VEHICLE": "light_vehicle", "WHEEL LOADER": "wheel_loader", "COMPACT": "compactor",
    "TOWER LIGHT": "tower_light", "GENSET": "genset", "MANHAUL": "manhaul",
    "SERVICE TRUCK": "support", "TYRE TRUCK": "support", "CRANE TRUCK": "support", "LOWBOY": "support",
    "FORKLIFT": "support", "TELEHANDLER": "support", "MESIN LAS": "support", "POMPA AIR": "support",
    "COMPRESSOR": "support", "WATER FILL": "support", "TRUCK BARANG": "support",
}
# tebakan TYPE UNIT dari prefix id, buat unit yang cuma muncul di HM/Fuel (dipakai kalau LIST UNIT
# tidak punya prefix itu dan Fuel tidak menyebut jenisnya)
PREFIX_TYPE = {
    "ADT": "ADT", "BD": "BULLDOZER", "EXC": "EXC", "FT": "FUEL TRUCK", "GN": "GENSET", "LV": "LIGHT VEHICLE",
    "MH": "MANHAUL", "WT": "WATER TRUCK", "CT": "CRANE TRUCK", "MG": "MOTOR GRADER", "TL": "TOWER LIGHT",
    "DTH": "DTH 30T", "WL": "WHEEL LOADER", "ST": "SERVICE TRUCK", "TS": "SERVICE TRUCK",
}
# ikon peta: harus salah satu ICON_KINDS di apps/web/src/components/map/icons.ts (kelas lain pakai glyph terdekat)
CLASS_ICON = {"adt": "dump_truck_mid", "dump_truck": "dump_truck_mid", "excavator": "excavator", "dozer": "dozer",
              "grader": "grader", "wheel_loader": "dozer", "compactor": "grader", "water_truck": "water_truck",
              "fuel_truck": "fuel_truck"}
CLASS_ORDER = ["adt", "dump_truck", "excavator", "dozer", "grader", "wheel_loader", "compactor", "water_truck",
               "fuel_truck", "manhaul", "light_vehicle", "tower_light", "genset", "support"]
KEEP_CLASSES = {"adt", "excavator"}  # cuma unit ini yang punya GPS di site klien
DRIVER_CLASSES = {"adt","dump_truck", "water_truck", "fuel_truck", "light_vehicle", "manhaul", "support"}

# model generik per TYPE UNIT (merek/tipe asli tidak ada di data; ukuran dari sheet Dayrate MTD)
MODEL_LABEL = {
    "ADT": "Articulated Dump Truck 45T", "DTH 30T": "Dump Truck 30T", "EXC": "Excavator (ukuran tidak tercatat)",
    "EXC 20T": "Excavator 20T", "EXC 30T": "Excavator 30T", "EXC 30T RB": "Excavator Breaker 30T",
    "EXC 40T": "Excavator 40T", "EXC 50T": "Excavator 50T", "BULLDOZER": "Bulldozer",
    "MOTOR GRADER": "Motor Grader 260 HP", "COMPACT": "Vibratory Roller 12T", "TOWER LIGHT": "Lighting Plant",
}
# asumsi kasar buat simulator (bucket m3, cycle detik); passes ke ADT dihitung dari payload
EXC_SPEC = {"EXC 20T": (1.0, 18), "EXC 30T": (1.6, 20), "EXC 30T RB": (1.6, 20), "EXC 40T": (2.2, 22),
            "EXC 50T": (2.8, 24), "EXC": (1.6, 20)}
LOOSE_T_PER_M3 = 1.8  # asumsi: material lepas di bucket, ton per m3
HAULER_SPEED = {"loaded_flat": 30, "loaded_up8": 12, "empty_flat": 40, "empty_up8": 20,
                "down_loaded_max": 25, "down_empty_max": 35}

DUMP_FIX = {"TOS_TF_PP_07": "TOS_TF_PPP_07", "REKLAMASI_AREA23": "REKLAMASI_AREA_23",
            "AKSES_REKLAMASI_AREA23": "AKSES_REKLAMASI_AREA_23"}
PIT_FIX = {"BLB5": "BLB05"}

# lokasi isi BBM: nilai persis -> nilai baku (setelah huruf besar + spasi dirapikan), lalu aturan regex
LOCATION_EXACT = {
    "99": None, "PLT WS": "PLATFORM WS", "PLT.WS": "PLATFORM WS", "PLAT WS": "PLATFORM WS",
    "P.WS": "PLATFORM WS", "P.WORKSHOP": "PLATFORM WS", "MES": "MESS", "MESS": "MESS",
    "MES LIMBER": "MESS LIMBER", "MES LB": "MESS LIMBER", "MES BIRIBIRI": "MESS BIRIBIRI",
    "WORKSHOP": "WS", "BELAKANG WORKSHOP": "BELAKANG WS", "KUARI": "QUARRY",
}
LOCATION_RULES = [
    (re.compile(r"^(?:JL|JLN|JALAN)\.? ?0*(\d+)(.*)$"), "JL"),
    (re.compile(r"^(?:TOFU|TODU|TF) ?0*(\d+)(.*)$"), "TOFU"),
    (re.compile(r"^TOS ?0*(\d+)(.*)$"), "TOS"),
    (re.compile(r"^BLB ?0*(\d+)(.*)$"), "BLB"),
    (re.compile(r"^LD ?0*(\d+)(.*)$"), "LD"),
]

STANDBY_REASONS = {"TIDAK ADA PEKERJAAN", "WORKSHOP", "STANDBY", "COMPLETED COMPONENT", "UNIT SPARE"}
# isi kolom nama operator yang bukan nama orang
NOT_A_NAME = {"-", "", "0", "NONE", "SPARE", "STANDBY", "BREAKDOWN", "TIDAK ADA OPERATOR", "NO OPERATOR",
              "TANPA OPERATOR", "KOSONG", "#N/A", "N/A", "TIDAK ADA", "BD", "STB"}

# typo yang jelas di teks P2H (label_raw tetap disimpan)
P2H_TYPO = {"HYDROULIC": "HYDRAULIC", "STERING": "STEERING", "IDDLER": "IDLER", "CISEL": "CHISEL",
            "FATIQUE": "FATIGUE", "DASHBORD": "DASHBOARD", "PEMBERSI": "PEMBERSIH", "AKTIV": "AKTIF",
            "( RIQ )": "( RIG )", "SUPPRESION": "SUPPRESSION", "CHASIS": "CHASSIS"}

report: list[str] = []


def rpt(line: str = "") -> None:
    report.append(line)


def clean(v):
    """Teks: trim + spasi ganda jadi satu; kosong -> None. Angka dibiarkan."""
    if v is None:
        return None
    if isinstance(v, str):
        v = re.sub(r"[ \t\xa0]+", " ", v).strip()
        return v or None
    return v


def num(v):
    if v is None or (isinstance(v, str) and not v.strip()):
        return None
    if isinstance(v, (int, float)):
        return float(v)
    try:
        return float(str(v).replace(",", ".").strip())
    except ValueError:
        return None


def r2(x, nd=3):
    return None if x is None else round(x, nd)


def unit_id(v):
    v = clean(v)
    if v is None:
        return None
    v = str(v).upper()
    m = re.fullmatch(r"([A-Z]+) ?(\d+)", v)
    return f"{m.group(1)} {m.group(2)}" if m else v


def shift_code(v):
    return {"D/S": "DS", "N/S": "NS"}[clean(v)]


def ymd(v):
    assert isinstance(v, datetime), v
    return v.strftime("%Y-%m-%d")


def natural(s):
    return [int(t) if t.isdigit() else t for t in re.split(r"(\d+)", s)]


def h(text: str, n: int = 10) -> int:
    return int(hashlib.sha256(text.encode()).hexdigest(), 16) % (10**n)


def header_index(row, names):
    norm = [re.sub(r"\s+", " ", str(c)).strip().upper() if c is not None else None for c in row]
    out = {}
    for n in names:
        hits = [i for i, c in enumerate(norm) if c is not None and (c == n.upper() or c.startswith(n.upper() + " "))]
        assert hits, f"kolom {n!r} tidak ada di header {row}"
        out[n] = hits[0]
    return out


def data_rows(rows):
    return [r for r in rows if any(c not in (None, "") for c in r)]


def dump_json(out: Path, name: str, obj) -> None:
    (out / name).write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n")


def dump_rows(out: Path, name: str, rows: list[dict]) -> None:
    """Dataset besar: satu baris JSON per record biar diff git kecil."""
    body = ",\n".join("    " + json.dumps(r, ensure_ascii=False) for r in rows)
    (out / name).write_text('{\n  "rows": [\n' + body + "\n  ]\n}\n")


# ---------------------------------------------------------------------------
# LIST UNIT
# ---------------------------------------------------------------------------
def read_list_unit(rows):
    hi = header_index(rows[1], ["UNIT ID", "DEPARTEMEN", "AREA", "TYPE UNIT"])
    units, dup = {}, []
    src = data_rows(rows[2:])
    for r in src:
        uid = unit_id(r[hi["UNIT ID"]])
        if uid is None:
            continue
        rec = {"type": clean(r[hi["TYPE UNIT"]]), "department": clean(r[hi["DEPARTEMEN"]]), "area": clean(r[hi["AREA"]])}
        if uid in units:
            dup.append((uid, units[uid], rec))
            continue
        units[uid] = rec
    rpt("## LIST UNIT")
    rpt(f"- Baris data: {len(src)}. Unit unik: {len(units)}.")
    for uid, a, b in dup:
        rpt(f"- `{uid}` dobel, baris kedua dibuang (sama: {a == b}).")
    for uid, rec in units.items():
        if rec["type"] is None:
            rec["type"] = "LIGHT VEHICLE"
            rec["type_guessed"] = True
            rpt(f"- `{uid}` tanpa TYPE UNIT/departemen/area: dianggap LIGHT VEHICLE (dari namanya).")
    return units


# ---------------------------------------------------------------------------
# Daily Prod
# ---------------------------------------------------------------------------
def normalize_dump(v):
    v = clean(v)
    if v is None:
        return None
    v = re.sub(r"\s*_\s*", "_", v.upper())
    v = v.replace(" ", "_")
    return DUMP_FIX.get(v, v)


def read_production(rows):
    cols = ["Date", "Shift", "Equipment", "Area", "Category", "Lokasi Pit", "Block ID", "Material", "ADT",
            "Dump Area", "Dome ID", "Trip", "Capacity", "Ton", "Remarks", "Status Block ID", "Blasting",
            "Ton (WBN)", "NG", "Status Dome"]
    hi = header_index(rows[0], cols)
    src = data_rows(rows[1:])
    out, dropped = [], []
    dump_changes, mat_changes = Counter(), Counter()
    ton_mismatch = 0
    for r in src:
        g = lambda c: r[hi[c]]  # noqa: E731
        trips = int(num(g("Trip")) or 0)
        if trips <= 0:
            dropped.append(r)
            continue
        mat_raw = clean(g("Material")).upper()
        remarks = clean(g("Remarks"))
        remarks = None if remarks in (None, "-") else remarks.upper()
        mat = mat_raw
        if mat_raw == "WASTE" and remarks == "QUARRY":
            mat = "QUARRY"
        elif mat_raw == "BIOMASS":
            mat = "WASTE"  # 1 baris, dibuang ke WD_11 seperti waste
        if mat != mat_raw:
            mat_changes[(mat_raw, remarks, mat)] += 1
        dump_raw = clean(g("Dump Area"))
        dump = normalize_dump(dump_raw)
        if dump != dump_raw:
            dump_changes[(dump_raw, dump)] += 1
        ton_wbn = trips * WBN_T
        if abs((num(g("Ton (WBN)")) or 0) - ton_wbn) > 1e-6:
            ton_mismatch += 1
        pit = clean(g("Lokasi Pit")).upper()
        pit = PIT_FIX.get(pit, pit)
        sb = clean(g("Status Block ID"))
        sd = clean(g("Status Dome"))
        out.append({
            "date": ymd(g("Date")),
            "shift": shift_code(g("Shift")),
            "loader": unit_id(g("Equipment")),
            "hauler": unit_id(g("ADT")),
            "area": clean(g("Area")),
            "category": clean(g("Category")).upper(),
            "pit": pit,
            "pit_area": "TOFU" if pit.startswith("TF") else "BLB",
            "block_id": clean(g("Block ID")),
            "material": mat,
            "material_raw": mat_raw,
            "remarks": remarks,
            "dump": dump,
            "trips": trips,
            "ton": r2(trips * PAYLOAD_T),
            "ton_wbn": r2(ton_wbn),
            "ton_raw": r2(num(g("Ton"))),
            "bcm": r2(trips * PAYLOAD_T / FACTOR[mat]),
            "status_block": None if sb is None else ("CLOSE" if sb.upper().startswith("CLOSE") else sb.upper()),
            "blasting": clean(g("Blasting")) == "BLASTING",
            "ng": clean(g("NG")),
            "status_dome": None if sd is None else ("CLOSE" if sd.upper().startswith("CLOSE") else sd.upper()),
        })
    # self-check: trip & ton sebelum dan sesudah bersih-bersih
    src_trips = sum(int(num(r[hi["Trip"]]) or 0) for r in src)
    drop_trips = sum(int(num(r[hi["Trip"]]) or 0) for r in dropped)
    src_ton_wbn = sum(num(r[hi["Ton (WBN)"]]) or 0 for r in src)
    drop_ton_wbn = sum(num(r[hi["Ton (WBN)"]]) or 0 for r in dropped)
    out_trips = sum(x["trips"] for x in out)
    out_ton = sum(x["ton_wbn"] for x in out)
    assert out_trips == src_trips - drop_trips, (out_trips, src_trips, drop_trips)
    assert abs(out_ton - (src_ton_wbn - drop_ton_wbn)) < 0.01, (out_ton, src_ton_wbn, drop_ton_wbn)
    assert ton_mismatch == 0, f"{ton_mismatch} baris Ton (WBN) != trip x 32,5"
    caps = {num(r[hi["Capacity"]]) for r in src}
    dome = {r[hi["Dome ID"]] for r in src}

    dates = sorted({x["date"] for x in out})
    rpt("## Daily Prod -> production.json")
    rpt(f"- Baris data: {len(src)} masuk, {len(out)} keluar. Tanggal {dates[0]} s/d {dates[-1]} "
        "(nama file bilang 27 Nov, data berhenti 25 Nov).")
    for r in dropped:
        rpt(f"- Dibuang (trip = 0): {ymd(r[hi['Date']])} {r[hi['Shift']]} {r[hi['Equipment']]} -> {r[hi['ADT']]}, "
            f"{r[hi['Material']]} {r[hi['Dump Area']]}.")
    rpt(f"- Trip: {src_trips} sumber, {out_trips} keluar. Ton (WBN): {src_ton_wbn:,.1f} sumber, {out_ton:,.1f} keluar "
        "(self-check lulus; semua baris Ton (WBN) = trip x 32,5).")
    rpt(f"- Kolom Capacity selalu {sorted(caps)} t (kolom Ton = trip x 33,984), ton asli disimpan di ton_raw. "
        f"Ton (WBN) = trip x 32,5 disimpan di ton_wbn.")
    rpt(f"- **Dipakai:** `ton` = trip x {PAYLOAD_T} t (payload nominal sama rata, keputusan 3 Des 2026). "
        "Total ton kita sekitar 7,7% di atas kolom Ton (WBN) dan 3% di atas kolom Ton. `bcm` = ton / faktor, cuma informasi.")
    rpt(f"- Kolom Dome ID selalu kosong ({dome}): dibuang. Kode dome ada di kolom NG (`ng`).")
    rpt("- Pit `BLB5` jadi `BLB05`. `status_block` CLOSE BLOCK jadi CLOSE; `status_dome` CLOSE DOME / 'CLOSE ' jadi CLOSE. "
        "Remarks '-' jadi null.")
    for (a, rem, b), n in sorted(mat_changes.items()):
        rpt(f"- Material {a} (remarks {rem}) jadi {b}: {n} baris.")
    rpt("  - QUARRY dipisah dari WASTE karena profil punya material QUARRY sendiri (faktor sama 2,11). "
        "BIOMASS (1 baris, block BIOMASS, dibuang ke WD_11) dihitung sebagai WASTE. Material asli ada di `material_raw`.")
    rpt("- Nama dump yang dirapikan:")
    for (a, b), n in sorted(dump_changes.items()):
        rpt(f"  - `{a}` -> `{b}` ({n} baris)")
    by_mat = Counter()
    for x in out:
        by_mat[x["material"]] += x["trips"]
    rpt(f"- Trip per material: {dict(by_mat.most_common())}.")
    rpt(f"- Pit: {dict(Counter(x['pit'] for x in out).most_common())}. Dump unik: {len({x['dump'] for x in out})}.")
    return out


# ---------------------------------------------------------------------------
# Operator names (HM)
# ---------------------------------------------------------------------------
NAME_JUNK = Counter()


def split_names(raw):
    raw = clean(raw)
    if raw is None or not isinstance(raw, str):
        return []
    names = []
    for part in re.split(r"[/&,]", raw.upper()):
        n = re.sub(r"\s+", " ", part).strip(" .-")
        if n in NOT_A_NAME or len(n) < 3 or re.fullmatch(r"[\d\s.]+", n):
            if n:
                NAME_JUNK[n] += 1
            continue
        names.append(n)
    return names


def name_key(n):
    return re.sub(r"[\s.']", "", n)


# ---------------------------------------------------------------------------
# HM
# ---------------------------------------------------------------------------
def clean_reason(v):
    v = clean(v)
    if v is None or not isinstance(v, str):
        return v
    lines = [re.sub(r"\s+", " ", ln).strip().strip("'\"").strip() for ln in v.splitlines()]
    v = "\n".join(ln for ln in lines if ln).strip("'\" ")
    return v or None


def read_hm(rows):
    cols = ["Date", "Shift", "Equipment", "Nama Operator / Driver", "Area", "Hm Awal", "Hm Akhir", "WH", "Breakdown",
            "Standby", "KM Awal", "KM Akhir", "Kegiatan", "Justifikasi Breakdown", "Justifikasi Standby", "Rit",
            "Departement", "Vendor", "Remarks"]
    hi = header_index(rows[0], cols)
    src = data_rows(rows[1:])
    out, clamped, odd_stb = [], 0, Counter()
    for r in src:
        g = lambda c: r[hi[c]]  # noqa: E731
        stb = num(g("Standby")) or 0.0
        if stb < 0:
            clamped += 1
            stb = 0.0
        reason_s = clean(g("Justifikasi Standby"))
        reason_s = reason_s.upper() if isinstance(reason_s, str) else None
        if reason_s and reason_s not in STANDBY_REASONS:
            odd_stb[reason_s] += 1
        act = clean(g("Kegiatan"))
        rit = num(g("Rit"))
        out.append({
            "date": ymd(g("Date")),
            "shift": shift_code(g("Shift")),
            "unit": unit_id(g("Equipment")),
            "operator_raw": clean(g("Nama Operator / Driver")) if isinstance(g("Nama Operator / Driver"), str) else None,
            "operators": split_names(g("Nama Operator / Driver")),  # nama dulu, diganti id di main()
            "area": clean(g("Area")),
            "hm_start": r2(num(g("Hm Awal")), 2),
            "hm_end": r2(num(g("Hm Akhir")), 2),
            "wh": r2(num(g("WH")) or 0.0, 2),
            "breakdown_h": r2(num(g("Breakdown")) or 0.0, 2),
            "standby_h": r2(stb, 2),
            "km_start": r2(num(g("KM Awal")), 1),
            "km_end": r2(num(g("KM Akhir")), 1),
            "activity": act.upper() if isinstance(act, str) else None,
            "breakdown_reason": clean_reason(g("Justifikasi Breakdown")),
            "standby_reason": reason_s,
            "rit": int(rit) if rit else 0,
            "department": clean(g("Departement")),
            "vendor": clean(g("Vendor")),
            "remarks": clean(g("Remarks")),
            "split": False,
        })
    groups = defaultdict(list)
    for x in out:
        groups[(x["date"], x["shift"], x["unit"])].append(x)
    split_rows = [x for g in groups.values() if len(g) > 1 for x in g]
    for x in split_rows:
        x["split"] = True
    not12 = [x for x in out if not x["split"] and abs(x["wh"] + x["breakdown_h"] + x["standby_h"] - 12) > 0.05]
    rpt("## HM -> hour-meter.json")
    rpt(f"- Baris data: {len(src)} masuk, {len(out)} keluar (tidak ada yang dibuang). Unit: {len({x['unit'] for x in out})}.")
    rpt(f"- Standby negatif (pembulatan) di-clamp ke 0: {clamped} baris.")
    rpt(f"- Unit dengan lebih dari 1 baris per shift (`split: true`, semua baris disimpan): {len(split_rows)} baris, "
        f"{sorted({(x['unit'], x['date'], x['shift']) for x in split_rows})}.")
    rpt(f"- Baris (bukan split) dengan WH + BD + standby != 12 jam (toleransi 0,05): {len(not12)}.")
    for x in not12[:20]:
        rpt(f"  - {x['date']} {x['shift']} {x['unit']}: WH {x['wh']} BD {x['breakdown_h']} STB {x['standby_h']}")
    if odd_stb:
        rpt(f"- Alasan standby di luar daftar baku: {dict(odd_stb)}.")
    rpt("- Justifikasi breakdown: tanda kutip pembuka/penutup dari Excel dibuang, baris dipertahankan (newline).")
    return out


# ---------------------------------------------------------------------------
# Fuel
# ---------------------------------------------------------------------------
def normalize_location(v):
    v = clean(v)
    if v is None:
        return None
    v = re.sub(r"\s+", " ", str(v).upper()).strip()
    if v in LOCATION_EXACT:
        return LOCATION_EXACT[v]
    for rx, label in LOCATION_RULES:
        m = rx.match(v)
        if m:
            return f"{label} {int(m.group(1)):02d}{m.group(2)}".strip()
    return v


def read_fuel(rows):
    cols = ["DATE", "UNIT", "SHIFT", "HM PENGISIHAN", "FUEL", "FUEL RATE", "DEPARTEMENT", "AREA KERJA",
            "Lokasi Pengisian", "TYPE UNIT"]
    hi = header_index(rows[0], cols)
    src = data_rows(rows[1:])
    out, loc_changes = [], Counter()
    for r in src:
        g = lambda c: r[hi[c]]  # noqa: E731
        loc_raw = clean(g("Lokasi Pengisian"))
        loc_raw = str(loc_raw) if loc_raw is not None else None
        loc = normalize_location(loc_raw)
        if loc != loc_raw:
            loc_changes[(loc_raw, loc)] += 1
        t = clean(g("TYPE UNIT"))
        out.append({
            "date": ymd(g("DATE")),
            "shift": shift_code(g("SHIFT")),
            "unit": unit_id(g("UNIT")),
            "hm": r2(num(g("HM PENGISIHAN")), 2),
            "liters": num(g("FUEL")),
            "department": clean(g("DEPARTEMENT")),
            "work_area": clean(g("AREA KERJA")),
            "location": loc,
            "location_raw": loc_raw,
            "type_unit": None if t in (None, "#N/A") else t,
        })
    src_l = sum(num(r[hi["FUEL"]]) or 0 for r in src)
    out_l = sum(x["liters"] or 0 for x in out)
    assert abs(src_l - out_l) < 1e-6, (src_l, out_l)
    rpt("## Fuel -> fuel.json")
    rpt(f"- Baris data: {len(src)} masuk, {len(out)} keluar. Liter: {src_l:,.1f} sumber = {out_l:,.1f} keluar (self-check lulus).")
    rpt(f"- Baris tanpa HM pengisian: {sum(1 for x in out if x['hm'] is None)}. Baris tanpa liter: "
        f"{sum(1 for x in out if x['liters'] is None)}.")
    rpt("- Kolom FUEL RATE dibuang (dihitung ulang sendiri). TYPE UNIT '#N/A' jadi null.")
    locs_before = len({x["location_raw"] for x in out})
    locs_after = len({x["location"] for x in out})
    rpt(f"- Lokasi isi: {locs_before} nilai asli jadi {locs_after}. Perubahan:")
    for (a, b), n in sorted(loc_changes.items(), key=lambda kv: (str(kv[0][1]), str(kv[0][0]))):
        rpt(f"  - `{a}` -> `{b}` ({n})")
    return out


# ---------------------------------------------------------------------------
# Revenue workbook: plan volume
# ---------------------------------------------------------------------------
def read_plan(path: Path):
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = wb["MTD Outlook"]
    rows = [r for r in ws.iter_rows(min_row=2, max_row=5, values_only=True)]
    assert clean(rows[0][1]) == "TOFU - BLB", rows[0]
    hdr, plan = rows[2], rows[3]
    assert clean(plan[1]) == "PLAN", plan
    tofu_blb = {}
    for i in range(2, 14):  # blok kiri (harian), kolom C..N
        name = clean(hdr[i])
        if name in ("TOPSOIL", "SAP", "LIM", "WASTE", "QUARRY") and num(plan[i]):
            tofu_blb[name] = num(plan[i])
    ws = wb["Resume"]
    limber = {}
    item_map = {"Topsoil Removal": "TOPSOIL", "Overburden/Waste": "WASTE", "Limonite": "LIM", "Saprolite": "SAP"}
    for r in ws.iter_rows(min_row=45, max_row=60, values_only=True):
        if clean(r[3]) in item_map and num(r[4]):
            limber[item_map[clean(r[3])]] = num(r[4])
    assert set(tofu_blb) == {"SAP", "LIM", "WASTE"}, tofu_blb
    rpt("## Estimasi Revenue -> target")
    rpt(f"- `MTD Outlook` baris 5 PLAN (TOFU - BLB, BCM/bulan): {', '.join(f'{k} {v:,.1f}' for k, v in tofu_blb.items())}.")
    rpt(f"- `Resume` VOLUME PLAN Limber (BCM/bulan): {', '.join(f'{k} {v:,.1f}' for k, v in limber.items())}.")
    rpt(f"- Target per shift = plan bulanan / {SHIFTS_PER_MONTH}. Semua material diubah ke ton = BCM x faktor. "
        "Target aktif site = TOFU - BLB (pit di Daily Prod cuma TF*/BLB*). Plan Limber disimpan di `targets.plan_by_area`.")
    return tofu_blb, limber


# ---------------------------------------------------------------------------
# P2H templates (.xls)
# ---------------------------------------------------------------------------
def fix_typo(s):
    for a, b in P2H_TYPO.items():
        s = re.sub(rf"(?<![A-Z]){re.escape(a)}(?![A-Z])", b, s)
    return s


def xs(sh, r, c):
    v = sh.cell_value(r, c) if c < sh.ncols else ""
    return re.sub(r"\s+", " ", str(v)).strip() if isinstance(v, str) else v


def meta_value(sh, labels):
    for r in range(min(12, sh.nrows)):
        for c in range(sh.ncols - 1):
            if xs(sh, r, c) in labels:
                return str(xs(sh, r, sh.ncols - 1)).lstrip(":").strip()
    return None


NEW_CODES = {"AA": {"action": "stop", "label": "Unit harus diperbaiki sebelum dioperasikan (stop operasi)"},
             "A": {"action": "fix_24h", "label": "Kerusakan harus diperbaiki dalam 1 x 24 jam"}}
OLD_CODES = {"A": {"action": "stop", "label": "Unit harus diperbaiki sebelum dioperasikan (stop operasi)"},
             "B": {"action": "fix_shift", "label": "Kerusakan harus diperbaiki dalam 1 shift"},
             "C": {"action": "fix_weekly", "label": "Diperbaiki saat check mingguan dan service"}}


def parse_p2h_new(path: Path, sheet: str, tid: str, classes, unit_types):
    sh = xlrd.open_workbook(str(path)).sheet_by_name(sheet)
    sections, items, notes, mode = [], [], [], "head"
    for r in range(sh.nrows):
        c0, c1 = xs(sh, r, 0), xs(sh, r, 1)
        if isinstance(c0, str) and c0.startswith("Penting"):
            mode = "notes"
            continue
        if mode == "notes":
            if isinstance(c0, str) and c0.startswith("Apakah"):
                break
            if c1:
                notes.append(c1)
            continue
        if isinstance(c0, str) and re.fullmatch(r"[A-Z]", c0) and c1:
            sections.append({"code": c0, "title": c1})
            mode = "items"
        elif mode == "items" and isinstance(c0, float) and c1:
            code = xs(sh, r, 5)
            assert code in NEW_CODES, (sheet, r, code)
            items.append({"section": sections[-1]["code"], "seq": len(items) + 1, "no": int(c0),
                          "label": fix_typo(c1), "label_raw": c1, "danger_code": code, "pic": None})
    return {
        "id": tid, "doc_no": meta_value(sh, {"No. Dok."}), "revision": meta_value(sh, {"Revisi"}),
        "issued": meta_value(sh, {"Tanggal Terbit"}), "company": xs(sh, 0, 2), "title": xs(sh, 3, 2),
        "unit_classes": classes, "unit_types": unit_types, "danger_codes": NEW_CODES,
        "sections": sections, "items": items, "notes": notes,
        "source": {"file": path.name, "sheet": sheet},
    }


def parse_p2h_old(path: Path, sheet: str, tid: str, classes, unit_types):
    sh = xlrd.open_workbook(str(path)).sheet_by_name(sheet)
    sections, items, notes, mode = [], [], [], "head"
    for r in range(sh.nrows):
        c0, c2 = xs(sh, r, 0), xs(sh, r, 2)
        if isinstance(c0, str) and c0.startswith("Penting"):
            mode = "notes"
            continue
        if mode == "notes":
            if c2 == "Tanda Tangan":
                break
            if c2:
                notes.append(c2)
            continue
        m = re.fullmatch(r"([A-Z])\. (.+)", c0) if isinstance(c0, str) else None
        if m:
            sections.append({"code": m.group(1), "title": m.group(2)})
            mode = "items"
        elif mode == "items" and isinstance(c0, float) and c2:
            code = xs(sh, r, 6)
            assert code in OLD_CODES, (sheet, r, code)
            items.append({"section": sections[-1]["code"], "seq": len(items) + 1, "no": int(c0),
                          "label": fix_typo(c2), "label_raw": c2, "danger_code": code, "pic": xs(sh, r, 1) or None})
    return {
        "id": tid, "doc_no": meta_value(sh, {"No. Document"}), "revision": meta_value(sh, {"Revisi"}),
        "issued": meta_value(sh, {"Tanggal"}), "company": None, "title": xs(sh, 6, 0),
        "unit_classes": classes, "unit_types": unit_types, "danger_codes": OLD_CODES,
        "sections": sections, "items": items, "notes": notes,
        "source": {"file": path.name, "sheet": sheet},
    }


def build_p2h(src: Path):
    adt, dth = src / P2H_ADT_FILE, src / P2H_DTH_FILE
    t = [
        parse_p2h_new(adt, "STM.FR.PROD-001ADT", "P2H-ADT", ["adt"], ["ADT"]),
        parse_p2h_new(dth, "STM.FR.PROD-002DTH", "P2H-DTH", ["dump_truck", "water_truck", "fuel_truck", "support", "manhaul"],
                      ["DTH 30T", "WATER TRUCK", "FUEL TRUCK", "SERVICE TRUCK", "MANHAUL"]),
        parse_p2h_old(adt, "STM.FR.MO.PROD-00317", "P2H-EXC", ["excavator"],
                      ["EXC", "EXC 20T", "EXC 30T", "EXC 30T RB", "EXC 40T", "EXC 50T"]),
        parse_p2h_old(adt, "STM.FR.MO.PROD-00417", "P2H-DOZER", ["dozer", "grader", "wheel_loader", "compactor"],
                      ["BULLDOZER", "MOTOR GRADER", "WHEEL LOADER", "COMPACT"]),
    ]
    assert [len(x["items"]) for x in t[:2]] == [32, 27], [len(x["items"]) for x in t[:2]]
    # salinan form 2017 di file DTH harus sama dengan file ADT
    for sheet, tpl in (("STM.FR.MO.PROD-00317", t[2]), ("STM.FR.MO.PROD-00417", t[3])):
        other = parse_p2h_old(dth, sheet, tpl["id"], [], [])
        assert other["items"] == tpl["items"], f"{sheet} beda antara 2 file"
    same = [(a["label_raw"], a["danger_code"]) for a in t[2]["items"]] == [(b["label_raw"], b["danger_code"]) for b in t[3]["items"]]
    if same:
        t[3]["source_warning"] = ("Item form PROD-004 (Bulldozer/MG/WL/VB) di Excel klien identik dengan PROD-003 "
                                  "(Excavator-Breaker): ada item arm/boom/bucket/breaker. Dipakai apa adanya, tanya klien.")
    rpt("## P2H -> p2h-templates.json")
    for x in t:
        rpt(f"- {x['id']}: {x['doc_no']} rev {x['revision']} ({x['issued']}), {len(x['sections'])} seksi, "
            f"{len(x['items'])} item, kode {dict(Counter(i['danger_code'] for i in x['items']))}, kelas {x['unit_classes']}.")
    if same:
        rpt("- **Peringatan:** isi item PROD-004 (Bulldozer/MG/WL/VB) di kedua file identik dengan PROD-003 (Excavator-Breaker). "
            "Kelihatannya salah salin di Excel klien. Dipakai apa adanya + `source_warning`.")
    rpt("- Form 2017 PROD-001 (ADT lama) tidak dipakai: sudah diganti FR.STM.MO-001 rev 003.")
    rpt("- Kode bahaya beda arti: form baru AA = stop operasi, A = perbaiki 1 x 24 jam; form 2017 A = stop, B = 1 shift, "
        "C = check mingguan. Arti per template ada di `danger_codes[*].action`.")
    rpt("- Tidak ada template P2H untuk light_vehicle, tower_light, genset (dan support selain service truck) di data klien.")
    fixed = sorted({(i["label_raw"], i["label"]) for x in t for i in x["items"] if i["label"] != i["label_raw"]})
    rpt(f"- Typo yang dibetulkan di `label` ({len(fixed)} item, `label_raw` tetap asli): "
        + "; ".join(f"`{a}` -> `{b}`" for a, b in fixed[:12]) + (" ..." if len(fixed) > 12 else ""))
    return t


# ---------------------------------------------------------------------------
# main
# ---------------------------------------------------------------------------
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", default=str(ROOT / "data" / "source" / "wbn"))
    ap.add_argument("--out", default=str(ROOT / "data" / "profiles" / "wbn"))
    args = ap.parse_args()
    src, out = Path(args.src), Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    rpt("# Laporan bersih-bersih data WBN")
    rpt()
    rpt(f"Dibuat oleh `tools/wbn/build_wbn.py` dari `{src.relative_to(ROOT) if src.is_relative_to(ROOT) else src}`. "
        "Jangan edit manual: jalankan ulang `make wbn-data`.")
    rpt()

    wb = openpyxl.load_workbook(src / PROD_FILE, read_only=True, data_only=True)
    sheet = {n: [tuple(r) for r in wb[n].iter_rows(values_only=True)] for n in ["LIST UNIT", "Daily Prod", "HM", "Fuel"]}
    wb.close()

    listed = read_list_unit(sheet["LIST UNIT"])
    rpt()
    prod = read_production(sheet["Daily Prod"])
    rpt()
    hm = read_hm(sheet["HM"])
    rpt()
    fuel = read_fuel(sheet["Fuel"])
    rpt()
    plan_tb, plan_limber = read_plan(src / REV_FILE)
    rpt()
    p2h = build_p2h(src)
    rpt()

    # ---- unit master -------------------------------------------------------
    prefix_types = defaultdict(Counter)
    for uid, rec in listed.items():
        prefix_types[uid.split(" ")[0]][rec["type"]] += 1
    fuel_type = {}
    for x in fuel:
        if x["type_unit"]:
            fuel_type.setdefault(x["unit"], Counter())[x["type_unit"]] += 1
    units = {uid: dict(rec, source="LIST UNIT") for uid, rec in listed.items()}
    seen = [(x["unit"], "HM", x["department"]) for x in hm] + [(x["unit"], "Fuel", x["department"]) for x in fuel]
    seen += [(x["loader"], "Daily Prod", None) for x in prod] + [(x["hauler"], "Daily Prod", None) for x in prod]
    extra_log, type_conflict = [], Counter()
    for uid, where, dept in seen:
        if uid in units:
            ft = fuel_type.get(uid)
            if ft and units[uid]["source"] == "LIST UNIT" and ft.most_common(1)[0][0] != units[uid]["type"]:
                type_conflict[(uid, units[uid]["type"], ft.most_common(1)[0][0])] += 1
            continue
        prefix = uid.split(" ")[0]
        if uid in fuel_type:
            typ, how = fuel_type[uid].most_common(1)[0][0], "TYPE UNIT di sheet Fuel"
        elif prefix in prefix_types:
            typ, how = prefix_types[prefix].most_common(1)[0][0], f"jenis terbanyak prefix {prefix} di LIST UNIT"
        elif prefix in PREFIX_TYPE:
            typ, how = PREFIX_TYPE[prefix], f"tebakan prefix {prefix}"
        else:
            typ, how = None, "tidak diketahui"
        units[uid] = {"type": typ, "department": dept, "area": None, "source": where, "type_guessed": True}
        extra_log.append((uid, where, typ, how))
    rpt("## Unit tambahan (tidak ada di LIST UNIT)")
    for uid, where, typ, how in sorted(extra_log, key=lambda t: natural(t[0])):
        rpt(f"- `{uid}` (dari {where}): {typ or '??'} ({how}).")
    for (uid, a, b), n in sorted(type_conflict.items()):
        rpt(f"- Jenis beda: `{uid}` LIST UNIT {a}, Fuel {b} ({n} baris). Dipakai LIST UNIT.")
    rpt()

    for uid, u in units.items():
        if u["type"] is None:
            u["cls"] = "support"
            u["type_guessed"] = True
        else:
            assert u["type"] in TYPE_CLASS, f"TYPE UNIT {u['type']!r} ({uid}) belum dipetakan ke kelas"
            u["cls"] = TYPE_CLASS[u["type"]]

    # Klien (2 Des) cuma pasang GPS di ADT dan excavator: unit lain beserta HM, BBM, dan P2H-nya dibuang.
    dropped = Counter(u["cls"] for u in units.values() if u["cls"] not in KEEP_CLASSES)
    units = {uid: u for uid, u in units.items() if u["cls"] in KEEP_CLASSES}
    hm_n, fuel_n, p2h_n = len(hm), len(fuel), len(p2h)
    hm = [x for x in hm if x["unit"] in units]
    fuel = [x for x in fuel if x["unit"] in units]
    p2h = [t for t in p2h if set(t["unit_classes"]) & KEEP_CLASSES]
    rpt("## Cuma ADT dan excavator")
    rpt(f"- GPS klien cuma di ADT dan excavator. Unit dibuang per kelas: {dict(dropped.most_common())}. "
        f"Baris HM dibuang {hm_n - len(hm)}, baris Fuel dibuang {fuel_n - len(fuel)}, template P2H dibuang {p2h_n - len(p2h)}.")
    rpt()

    # ---- operator master ---------------------------------------------------
    variants = defaultdict(Counter)  # key -> spelling -> count
    for x in hm:
        for n in x["operators"]:
            variants[name_key(n)][n] += 1
    canon = {k: c.most_common(1)[0][0] for k, c in variants.items()}
    merged = {k: sorted(c) for k, c in variants.items() if len(c) > 1}
    op_ids = {k: f"OPR-W{i + 1:04d}" for i, k in enumerate(sorted(canon, key=lambda k: canon[k]))}
    shift_cnt = defaultdict(Counter)  # op id -> DS/NS
    unit_shift_ops = defaultdict(Counter)  # (unit, shift) -> op id
    op_class = defaultdict(Counter)
    op_model = defaultdict(Counter)
    for x in hm:
        ids = [op_ids[name_key(n)] for n in x["operators"]]
        x["operators"] = ids
        for oid in ids:
            shift_cnt[oid][x["shift"]] += 1
            unit_shift_ops[(x["unit"], x["shift"])][oid] += 1
            op_class[oid][units[x["unit"]]["cls"]] += 1
            op_model[oid][units[x["unit"]]["type"]] += 1
    operators = []
    for k, oid in sorted(op_ids.items(), key=lambda kv: kv[1]):
        cls = op_class[oid].most_common(1)[0][0]
        typ = op_model[oid].most_common(1)[0][0]
        operators.append({
            "id": oid, "name": canon[k], "employee_no": f"WBN-{oid[-4:]}",  # unik (kolom UNIQUE), dari nomor id
            "crew": "A" if shift_cnt[oid]["DS"] >= shift_cnt[oid]["NS"] else "B",
            "role": "driver" if cls in DRIVER_CLASSES else "operator",
            "primary_class": cls, "primary_model": typ.replace(" ", "-") if typ else None,
            "shifts_seen": shift_cnt[oid]["DS"] + shift_cnt[oid]["NS"],
            "pin_demo": "1234",
        })
    op_by_id = {o["id"]: o for o in operators}
    multi = sum(1 for x in hm if len(x["operators"]) > 1)
    named = sum(1 for x in hm if x["operators"])
    rpt("## Operator -> operators.json")
    rpt(f"- Baris HM dengan nama: {named}; berisi lebih dari 1 nama: {multi}. Nama unik setelah dipecah & dirapikan: {len(operators)}.")
    rpt(f"- Ejaan yang digabung (beda spasi/titik saja): {len(merged)}: "
        + "; ".join(" = ".join(v) for v in list(merged.values())[:15]) + (" ..." if len(merged) > 15 else ""))
    rpt(f"- Isi kolom nama yang bukan nama orang (dibuang): {dict(NAME_JUNK)}.")
    rpt(f"- Tanpa penggabungan ejaan: {sum(len(c) for c in variants.values())} nama; setelah digabung: {len(operators)}.")
    odd = sorted({o["name"] for o in operators if len(o["name"]) <= 4 or re.search(r"\d", o["name"])})
    rpt(f"- Nama pendek/aneh (dibiarkan, cek manual): {odd}.")
    rpt("- PIN demo semua operator 1234 (sama seperti data/master/operators.json). employee_no dikarang dari nomor id (WBN-0001). "
        "crew = slot roster operator itu (lihat Roster); operator tanpa roster: A kalau lebih sering di shift DS, selain itu B. role driver untuk truk/LV/manhaul/support, operator untuk alat berat.")
    rpt()

    # ---- fleets (tanggal terakhir) ------------------------------------------
    last = max(x["date"] for x in prod)
    day = [x for x in prod if x["date"] == last]
    truck_loader = defaultdict(Counter)
    for x in day:
        truck_loader[x["hauler"]][x["loader"]] += x["trips"]
    truck_home = {t: c.most_common(1)[0][0] for t, c in truck_loader.items()}
    loader_rows = defaultdict(list)
    for x in day:
        loader_rows[x["loader"]].append(x)
    fleets = []
    for i, (ld, rows) in enumerate(sorted(loader_rows.items(), key=lambda kv: -sum(r["trips"] for r in kv[1]))):
        def top(field):
            c = Counter()
            for r in rows:
                c[r[field]] += r["trips"]
            return c.most_common(1)[0][0]
        trucks = Counter()
        for r in rows:
            if truck_home[r["hauler"]] == ld:
                trucks[r["hauler"]] += r["trips"]
        mat, pit, dump = top("material"), top("pit"), top("dump")
        by_shift = Counter()
        for r in rows:
            by_shift[r["shift"]] += r["trips"]
        ltype = units[ld]["type"]
        fleets.append({
            "id": f"F{i + 1}", "name": f"Fleet {ld}", "loader_id": ld, "material": mat,
            "pit": pit, "dump": dump,
            "load_node": f"TODO-LP-{pit}", "load_geofence": f"TODO-GF-LZ-{pit}",
            "dump_node": f"TODO-DP-{dump}", "dump_geofence": f"TODO-GF-DZ-{dump}",
            "active": True,
            "note": f"Dari Daily Prod {last}: {sum(by_shift.values())} trip ({dict(by_shift)}).",
            "haul_route": f"TODO-R-F{i + 1}-HAUL", "return_route": f"TODO-R-F{i + 1}-RETURN",
            "initial_trucks": sorted(trucks, key=lambda t: (-trucks[t], natural(t))),
            "observed": {"date": last, "trips": sum(r["trips"] for r in rows),
                         "trips_by_truck": {t: c[ld] for t, c in sorted(truck_loader.items(), key=lambda kv: natural(kv[0]))
                                            if c[ld]},
                         "ton": r2(sum(r["ton"] for r in rows)), "ton_wbn": r2(sum(r["ton_wbn"] for r in rows)),
                         "trips_by_shift": dict(by_shift)},
            "calibration": {"truck_model": "ADT", "trucks": len(trucks),
                            "passes_per_truck": None, "loader_model": ltype.replace(" ", "-"),
                            "unit": "TON",
                            "todo": "Fase 4: haul_km, waktu siklus, match factor dihitung dari peta"},
            "todo": "Fase 4: node, geofence, dan rute diisi saat peta WBN dibuat",
        })
    fleet_of = {}
    for f in fleets:
        for t in f["initial_trucks"]:
            fleet_of[t] = f["id"]
        fleet_of[f["loader_id"]] = f["id"]
    moved = {t: dict(c) for t, c in truck_loader.items() if len(c) > 1}
    rpt("## Fleet -> fleets.json")
    rpt(f"- Dari Daily Prod {last}: {len(fleets)} fleet (loader), {len(truck_home)} ADT.")
    rpt(f"- ADT yang melayani lebih dari 1 loader di hari itu ({len(moved)}): masuk fleet tempat trip-nya paling banyak. {moved}")
    rpt("- node/geofence/rute masih `TODO-*` (Fase 4).")
    rpt()

    # ---- equipment models ---------------------------------------------------
    unit_liters, unit_wh, unit_max_fill = Counter(), Counter(), Counter()
    for x in fuel:
        unit_liters[x["unit"]] += x["liters"] or 0
        unit_max_fill[x["unit"]] = max(unit_max_fill[x["unit"]], x["liters"] or 0)
    for x in hm:
        unit_wh[x["unit"]] += x["wh"]
    types = sorted({u["type"] for u in units.values() if u["type"]},
                   key=lambda t: (CLASS_ORDER.index(TYPE_CLASS[t]), natural(t)))
    models = []
    for t in types:
        cls = TYPE_CLASS[t]
        us = [uid for uid, u in units.items() if u["type"] == t]
        lit = sum(unit_liters[u] for u in us)
        wh = sum(unit_wh[u] for u in us)
        m = {"id": t.replace(" ", "-"), "cls": cls, "brand": "Generik", "model": MODEL_LABEL.get(t, t.title()),
             "icon": CLASS_ICON.get(cls, "light_vehicle"), "type_unit": t}
        fill = max((unit_max_fill[u] for u in us), default=0)
        if fill:
            m["tank_l"] = int(math.ceil(fill / 50) * 50)
        if lit and wh > 0:
            lph = lit / wh
            m["fuel"] = {"working_lph": r2(lph, 1), "idle_lph": r2(lph * 0.2, 1), "max_lph": r2(lph * 1.5, 1),
                         "return_ratio": 0.5}
            m["fuel_basis"] = f"liter Fuel / WH HM 29 Okt - {last}, {len(us)} unit"
        if cls in ("adt", "dump_truck"):
            # semua material ton, payload nominal sama rata
            m["rated_payload_t"] = PAYLOAD_T
            m["payload"] = {mat: PAYLOAD_T for mat in ("WASTE", "TOPSOIL", "QUARRY", *ORE)}
            m["payload_unit"] = {mat: "TON" for mat in m["payload"]}
            m["payload_source"] = "nominal"
            m["speed"] = HAULER_SPEED
            m["dump_s"] = 45
        if t in EXC_SPEC:
            bucket, cyc = EXC_SPEC[t]
            m["bucket_m3"] = bucket
            m["cycle_s"] = cyc
            m["passes"] = {"ADT": math.ceil(PAYLOAD_T / (bucket * LOOSE_T_PER_M3))}
        models.append(m)
    if any(u["type"] is None for u in units.values()):
        models.append({"id": "UNKNOWN", "cls": "support", "brand": "Generik", "model": "Jenis tidak diketahui",
                       "icon": "light_vehicle", "type_unit": None})
    model_ids = {m["type_unit"]: m["id"] for m in models}
    rpt("## Model -> equipment-models.json")
    rpt(f"- {len(models)} model generik, satu per TYPE UNIT. Merek/tipe asli tidak ada di data (brand `Generik`). "
        "Ukuran dari sheet `Dayrate MTD` (ADT 45T, DT 30T, EXC 20/30/40/50T, Motor Grader 260 HP, Vibratory Roller 12T).")
    rpt("- Konsumsi BBM `fuel.working_lph` = total liter Fuel / total WH HM per jenis (idle 20%, max 150%, return_ratio 0,5: asumsi). "
        "tank_l = isi terbesar sekali isi, dibulatkan ke atas per 50 L (perkiraan kasar).")
    rpt(f"- Payload nominal semua hauler: {PAYLOAD_T} t/trip, semua material dalam ton. "
        "Kecepatan hauler, bucket, cycle, passes: asumsi kasar untuk simulator.")
    rpt()

    # ---- units.json ----------------------------------------------------------
    last_hm = {}
    for x in sorted(hm, key=lambda x: (x["date"], x["shift"])):
        last_hm[x["unit"]] = x
    max_hm = defaultdict(float)
    for x in hm:
        if x["hm_end"]:
            max_hm[x["unit"]] = max(max_hm[x["unit"]], x["hm_end"])
    for x in fuel:
        if x["hm"] and x["unit"] not in max_hm:
            max_hm[x["unit"]] = max(max_hm.get(x["unit"], 0.0), x["hm"])
    hint_of = {}
    for x in hm:
        rem = (x["remarks"] or "").upper()
        if "SCRAP" in rem or "PEREMAJAAN" in rem:
            hint_of[x["unit"]] = "scrap"
        elif "DEMOB" in rem:
            hint_of[x["unit"]] = "demob"
    remarks_of = {x["unit"]: x["remarks"] for x in hm if x["remarks"]}
    loaders = {x["loader"] for x in prod}
    class_pool = defaultdict(list)
    for o in operators:
        class_pool[o["primary_class"]].append(o["id"])
    fallback_log = Counter()

    # Roster: satu operator paling banyak satu unit per crew. Klaim asli (operator x unit x shift, A dari DS,
    # B dari NS) diproses dari jumlah shift terbanyak; operator yang sudah dipakai di crew itu dilewati, unit
    # lalu pakai operator aslinya berikutnya. Setelah itu klaim silang shift, lalu pool kelas, lalu pool semua.
    roster: dict[tuple[str, str], str] = {}
    used = {"A": set(), "B": set()}

    def take(uid, slot, op, kind):
        # satu operator satu slot roster di seluruh site: crew operator = slot itu (tablet menyaring roster per crew)
        if (uid, slot) in roster or op in used["A"] or op in used["B"]:
            return False
        roster[(uid, slot)] = op
        used[slot].add(op)
        fallback_log[kind] += 1
        return True

    for cross in (False, True):
        claims = []
        for uid in units:
            for slot, sh in (("A", "DS"), ("B", "NS")):
                src = unit_shift_ops[(uid, ("NS" if sh == "DS" else "DS") if cross else sh)]
                claims += [(n, uid, slot, op) for op, n in src.items()]
        for n, uid, slot, op in sorted(claims, key=lambda c: (-c[0], natural(c[1]), c[2], c[3])):
            take(uid, slot, op, "asli:silang" if cross else "asli")
    all_ops = [o["id"] for o in operators]
    for uid in sorted(units, key=natural):
        for slot in ("A", "B"):
            if (uid, slot) in roster:
                continue
            for kind, pool in (("pool:kelas", class_pool.get(units[uid]["cls"], [])), ("pool:semua", all_ops)):
                start = h(uid + slot) % max(len(pool), 1)
                if any(take(uid, slot, pool[(start + i) % len(pool)], kind) for i in range(len(pool))):
                    break
            assert (uid, slot) in roster, f"operator habis untuk {uid} crew {slot}"

    crew_of_slot = {op: slot for (_uid, slot), op in roster.items()}
    for o in operators:
        o["crew"] = crew_of_slot.get(o["id"], o["crew"])

    def pick_roster(uid, _cls):
        return roster[(uid, "A")], roster[(uid, "B")]

    unit_rows = []
    for uid in sorted(units, key=lambda u: (CLASS_ORDER.index(units[u]["cls"]), natural(u))):
        u = units[uid]
        a, b = pick_roster(uid, u["cls"])
        lh = last_hm.get(uid)
        if lh is None:
            status = "standby"
        elif lh["wh"] > 0:
            status = "operating"
        elif lh["breakdown_h"] > 0:
            status = "breakdown"
        else:
            status = "standby"
        tag = re.sub(r"[^A-Z0-9]", "", uid)
        unit_rows.append({
            "id": uid, "class": u["cls"], "model_id": model_ids.get(u["type"], "UNKNOWN"),
            "type_unit": u["type"], "type_guessed": u.get("type_guessed", False),
            "department": u["department"], "area": u["area"], "source": u["source"],
            "year": None, "hm_start": r2(max_hm.get(uid, 0.0), 2),
            "fleet_id": fleet_of.get(uid),
            "role": "loader" if uid in loaders else None,
            "status_hint": hint_of.get(uid), "hm_remarks": remarks_of.get(uid),
            "initial": {"node": None, "status": status, "reason_code": None,
                        "todo": "Fase 4: node awal diisi saat peta WBN dibuat"},
            "devices": {"gps_imei": f"86{h('imei' + uid, 13):013d}", "fuel_flow_meter": f"FFM-{tag}",
                        "dashcam": f"DCM-{tag}" if u["cls"] in ("adt", "dump_truck", "excavator") else None,
                        "tablet": f"TAB-{tag}" if u["cls"] not in ("tower_light", "genset") else None,
                        "payload_source": "nominal" if u["cls"] in ("adt", "dump_truck") else None},
            "operators": {"A": a, "B": b},
        })
    unknown_model = [x["id"] for x in unit_rows if x["model_id"] == "UNKNOWN"]
    rpt("## Unit -> units.json")
    rpt(f"- {len(unit_rows)} unit (cuma ADT + EXC). Per kelas: "
        f"{dict(Counter(x['class'] for x in unit_rows).most_common())}.")
    rpt(f"- Unit tanpa model (jenis tidak diketahui, kelas support): {unknown_model}.")
    rpt(f"- status_hint: {dict(Counter(v for v in hint_of.values()))} dari Remarks HM (PLAN SCRAP / plan peremajaan = scrap, DEMOB KE HJM = demob).")
    rpt("- hm_start = HM Akhir terbesar di HM (kalau tidak ada: HM pengisian terbesar di Fuel, lalu 0). initial.status dari baris HM terakhir "
        "(WH > 0 operating, BD > 0 breakdown, selain itu standby). initial.node = null: diisi Fase 4.")
    rpt("- Roster: A = operator paling sering di shift DS unit itu, B = paling sering di NS (beda orang), dan satu operator "
        "paling banyak satu slot roster di seluruh site, crew operator = slot itu (klaim dengan jumlah shift terbanyak menang, unit yang kalah pakai operator aslinya "
        "berikutnya). Kalau habis: operator unit itu dari shift lain, lalu operator kelas yang sama yang belum dipakai di "
        f"crew itu, lalu operator mana saja (deterministik dari hash id). Jumlah slot per sumber: {dict(fallback_log)}.")
    rpt("- devices: IMEI palsu (86 + 13 digit hash id), FFM/DCM/TAB dikarang dari id.")
    rpt()

    # ---- ganti nama -> id selesai; self-checks --------------------------------
    unit_ids = {x["id"] for x in unit_rows}
    for x in prod:
        assert x["loader"] in unit_ids and x["hauler"] in unit_ids, x
    for x in hm + fuel:
        assert x["unit"] in unit_ids, x
    for x in unit_rows:
        assert x["operators"]["A"] in op_by_id and x["operators"]["B"] in op_by_id, x
        assert x["operators"]["A"] != x["operators"]["B"], x
        for slot in ("A", "B"):
            assert op_by_id[x["operators"][slot]]["crew"] == slot, (x["id"], slot)
    for slot in ("A", "B"):
        dup = [o for o, n in Counter(x["operators"][slot] for x in unit_rows).items() if n > 1]
        assert not dup, f"operator dobel di crew {slot}: {dup}"
    for f in fleets:
        assert all(units[t]["cls"] == "adt" for t in f["initial_trucks"]), f
        assert units[f["loader_id"]]["cls"] == "excavator", f

    # ---- site + commodity profile -------------------------------------------
    coal = json.loads((ROOT / "data" / "master" / "site.json").read_text())
    site = json.loads(json.dumps(coal))
    site["site"].update({"code": "WBN", "name": "Site Tofu - BLB (WBN)", "is_fictional": False,
                         "region": "Halmahera Tengah, Maluku Utara", "timezone": "Asia/Jayapura", "tz_label": "WIT",
                         "map_meta": "data/profiles/wbn/site/site-meta.json"})
    site["commodity_profile"] = "nickel_wbn"
    site["shifts"][0].update({"start": "06:00", "end": "18:00"})
    site["shifts"][1].update({"start": "18:00", "end": "06:00"})
    # plan Excel dalam BCM, diubah ke ton = BCM x faktor
    per_month = {m: r2(v * FACTOR[m], 1) for m, v in plan_tb.items()}
    site["targets"]["per_month"] = per_month
    site["targets"]["per_day"] = {m: r2(v / (SHIFTS_PER_MONTH / 2), 1) for m, v in per_month.items()}
    site["targets"]["per_shift"] = {m: r2(v / SHIFTS_PER_MONTH, 1) for m, v in per_month.items()}
    site["targets"]["units"] = {m: "TON" for m in per_month}
    site["targets"]["plan_by_area"] = {
        "TOFU_BLB": {"source": "MTD Outlook baris 5 PLAN", "bcm_per_month": {m: r2(v, 1) for m, v in plan_tb.items()}},
        "LIMBER": {"source": "Resume baris 49-54 VOLUME PLAN", "bcm_per_month": {m: r2(v, 1) for m, v in plan_limber.items()}},
    }
    ore_t_plan = sum(v for m, v in per_month.items() if m in ORE)
    site["targets"]["strip_ratio_plan"] = r2(per_month["WASTE"] / ore_t_plan, 2)
    # fuel ratio dari data: liter unit produksi dibagi volume, dibagi sesuai porsi trip
    prod_units = loaders | {x["hauler"] for x in prod}
    lit = sum(unit_liters[u] for u in prod_units)
    trips_ore = sum(x["trips"] for x in prod if x["material"] in ORE)
    trips_all = sum(x["trips"] for x in prod)
    waste_t = sum(x["ton"] for x in prod if x["material"] not in ORE)
    ore_t = sum(x["ton"] for x in prod if x["material"] in ORE)
    fr_waste = lit * (1 - trips_ore / trips_all) / waste_t
    fr_ore = lit * (trips_ore / trips_all) / ore_t
    site["targets"]["fuel_ratio"] = {m: r2(fr_ore if m in ORE else fr_waste, 2) for m in ("WASTE", "TOPSOIL", "QUARRY", *ORE)}
    site["targets"]["fuel_ratio_basis"] = "aktual 29 Okt - 25 Nov: liter EXC+ADT produksi / volume, dibagi menurut porsi trip"
    dump_json(out, "site.json", site)

    profile = {
        "nickel_wbn": {
            "label": "Nikel laterit (WBN)",
            "materials": [
                # bertarget dulu: kotak KPI ambil 3 material pertama, QUARRY/TOPSOIL/LAM tidak punya plan sendiri di Excel
                {"code": "WASTE", "name": "Waste", "unit": "TON", "unit_label": "ton", "density_t_per_bcm": FACTOR["WASTE"], "kind": "waste"},
                {"code": "LIM", "name": "Limonit", "unit": "TON", "unit_label": "ton", "density_t_per_bcm": FACTOR["LIM"], "kind": "product"},
                {"code": "SAP", "name": "Saprolit", "unit": "TON", "unit_label": "ton", "density_t_per_bcm": FACTOR["SAP"], "kind": "product"},
                {"code": "TOPSOIL", "name": "Top soil", "unit": "TON", "unit_label": "ton", "density_t_per_bcm": FACTOR["TOPSOIL"], "kind": "waste"},
                {"code": "QUARRY", "name": "Quarry", "unit": "TON", "unit_label": "ton", "density_t_per_bcm": FACTOR["QUARRY"], "kind": "waste"},
                {"code": "LAM", "name": "LAM", "unit": "TON", "unit_label": "ton", "density_t_per_bcm": FACTOR["LAM"], "kind": "product",
                 "note": "Kepanjangan LAM belum diketahui; faktor BCM diasumsikan sama dengan LIM"},
            ],
            "waste_material": "WASTE",
            "waste_materials": ["WASTE", "TOPSOIL", "QUARRY"],
            "product_materials": list(ORE),
            "payload_t_per_trip": PAYLOAD_T,
            "strip_ratio": {"label": "Stripping ratio", "unit": "ton/ton"},
            "fuel_ratio_units": {m: "L/ton" for m in ("WASTE", "TOPSOIL", "QUARRY", *ORE)},
            "dump_point_labels": {"WASTE": "Waste dump", "TOPSOIL": "Waste dump", "QUARRY": "Waste dump",
                                  "LIM": "TOS", "SAP": "TOS", "LAM": "TOS"},
            "notes": "Data asli WBN (29 Okt - 25 Nov 2026). Semua material dalam ton, payload nominal 35 t per trip. "
                     "Faktor ton ke BCM (density) dihitung balik dari sheet Outlook file revenue klien.",
        }
    }
    dump_json(out, "commodity-profiles.json", profile)
    rpt("## Site -> site.json + commodity-profiles.json")
    rpt(f"- Target per shift: {site['targets']['per_shift']} (ton). Strip ratio plan {site['targets']['strip_ratio_plan']} ton/ton.")
    rpt(f"- Fuel ratio aktual (dipakai sebagai target): {site['targets']['fuel_ratio']}.")
    rpt("- schedule, availability, rules: disalin dari site batubara (tidak spesifik batubara). Peta (`map_meta`) menunjuk "
        "`data/profiles/wbn/site/site-meta.json` yang dibuat Fase 4.")
    rpt("- Profil `nickel_wbn` ditulis ke `data/profiles/wbn/commodity-profiles.json` (bentuk sama dengan data/master). "
        "Ada field tambahan `kind`, `waste_materials`, `payload_t_per_trip`. Nama LAM belum diketahui.")
    rpt()

    # ---- tulis ---------------------------------------------------------------
    dump_json(out, "units.json", {"units": unit_rows})
    dump_json(out, "equipment-models.json", {"models": models})
    dump_json(out, "operators.json", {"operators": operators, "staff": []})
    dump_json(out, "fleets.json", {"fleets": fleets})
    dump_json(out, "p2h-templates.json", {"templates": p2h})
    dump_rows(out, "production.json", prod)
    dump_rows(out, "hour-meter.json", hm)
    dump_rows(out, "fuel.json", fuel)

    rpt("## Self-check (assert, semua lulus)")
    rpt("- Total trip dan ton_wbn (trip x 32,5) production = sumber dikurangi baris yang dibuang.")
    rpt("- Total liter fuel = sumber.")
    rpt("- Semua loader/hauler di production dan semua unit di HM/Fuel ada di units.json.")
    rpt("- Roster A/B setiap unit ada di operators.json, A != B, dan tidak ada operator dobel dalam satu crew. "
        "Fleet: loader excavator, truk ADT.")
    rpt("- Template P2H ADT 32 item, DTH 27 item; salinan form 2017 di kedua file identik (dicek sebelum template non ADT/EXC dibuang).")
    (out / "report.md").write_text("\n".join(report) + "\n")
    print(f"units={len(unit_rows)} models={len(models)} operators={len(operators)} fleets={len(fleets)} "
          f"production={len(prod)} hm={len(hm)} fuel={len(fuel)} p2h={len(p2h)} -> {out}")


if __name__ == "__main__":
    main()
