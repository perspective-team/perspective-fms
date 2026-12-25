#!/usr/bin/env python3
"""
Generator master data dummy buat demo Perspective FMS (Site Bukit Arang, fiktif).

Jalankan dari root project SETELAH peta site di-generate:
    python3 tools/site/generate_site.py
    python3 tools/master/generate_master.py

Output: data/master/*.json. Semua angka sengaja dibikin masuk akal buat tambang
batubara open pit di Kaltim (payload, kecepatan, konsumsi BBM, cycle time).
Bagian "calibration" di fleets.json adalah hitungan kasar dari jarak rute asli di
peta; simulator idealnya menghasilkan angka di sekitar itu.

File JSON hasil generate boleh diedit langsung. Generator ini cuma buat bikin awal.
"""
from __future__ import annotations

import json
import random
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SITE = ROOT / "data" / "site"
OUT = ROOT / "data" / "master"
OUT.mkdir(parents=True, exist_ok=True)
rnd = random.Random(20261031)


def dump(name, obj):
    (OUT / name).write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n")


# ---------------------------------------------------------------------------
# Site & aturan
# ---------------------------------------------------------------------------
SITE_CFG = {
    "brand": {"name": "Perspective", "product": "Fleet Management System", "short": "Perspective FMS",
              "logo_mark": "assets/brand/perspective-mark.svg"},
    "site": {
        "code": "BKA",
        "name": "Site Bukit Arang",
        "is_fictional": True,
        "region": "Kutai Kartanegara, Kalimantan Timur",
        "timezone": "Asia/Makassar",
        "tz_label": "WITA",
        "locale": "id-ID",
        "map_meta": "data/site/site-meta.json",
    },
    "commodity_profile": "coal",
    "shifts": [
        {"code": "DS", "name": "Shift Siang", "start": "06:00", "end": "18:00", "crew": "A", "tablet_theme": "light"},
        {"code": "NS", "name": "Shift Malam", "start": "18:00", "end": "06:00", "crew": "B", "tablet_theme": "dark"},
    ],
    "schedule": {
        "shift_handover_min": 20,
        "p2h_min": 15,
        "safety_talk_min": 10,
        "ishoma": [
            {"shift": "DS", "window": ["11:30", "13:30"], "duration_min": 60, "staggered_groups": 2},
            {"shift": "NS", "window": ["23:30", "01:30"], "duration_min": 60, "staggered_groups": 2},
        ],
        "effective_hours_plan": 9.5,
    },
    "targets": {
        "per_shift": {"OB": 12500, "COAL": 2000},
        "per_day": {"OB": 25000, "COAL": 4000},
        "per_month": {"OB": 750000, "COAL": 120000},
        "strip_ratio_plan": 6.25,
        "availability_pct": {"PA": 90, "MA": 88, "UA": 80, "EU": 72},
        "fuel_ratio": {"OB": 0.80, "COAL": 0.60},
        "max_queue_min_per_cycle": 3.0,
        "match_factor_band": [0.85, 1.15],
    },
    "rules": {
        "traffic": {"keep": "left", "lane_offset_m": 6},
        "overspeed": {
            "tolerance_kmh": 3,
            "min_duration_s": 5,
            "severity": {"minor_max_over_kmh": 10, "major_max_over_kmh": 20},
            "notify_roles": ["safety", "dispatcher"],
            "tablet_warning_at_kmh_over": 0,
        },
        "idle": {"min_minutes": 5, "max_speed_kmh": 1, "excluded_geofence_types": ["loading", "dumping", "facility"]},
        "queue": {"radius_m": 160, "max_speed_kmh": 3},
        "ritase": {"min_load_dwell_s": 60, "min_dump_dwell_s": 25, "max_cycle_min": 120,
                   "suspect_if": ["load_without_dump", "dump_without_load", "dwell_too_short"]},
        "fuel": {"standard_deviation_pct": 15, "refuel_reconciliation_pct": 5, "tamper_return_ratio": 0.98,
                 "flow_sample_s": 10},
        "offline": {"timeout_s": 60},
        "chat": {"block_free_text_over_kmh": 5},
        "geofence_restricted_alert_roles": ["safety", "dispatcher"],
    },
    "weather_default": "cerah",
}

COMMODITY_PROFILES = {
    "coal": {
        "label": "Batubara",
        "materials": [
            {"code": "OB", "name": "Overburden", "unit": "BCM", "unit_label": "BCM", "density_t_per_bcm": 2.25},
            {"code": "COAL", "name": "Batubara", "unit": "TON", "unit_label": "ton", "loose_density_t_per_m3": 0.85},
        ],
        "waste_material": "OB",
        "product_materials": ["COAL"],
        "strip_ratio": {"label": "Stripping ratio", "unit": "BCM/ton"},
        "fuel_ratio_units": {"OB": "L/BCM", "COAL": "L/ton"},
        "dump_point_labels": {"COAL": "ROM Stockpile", "OB": "Disposal"},
    },
    "nickel": {
        "label": "Nikel laterit",
        "materials": [
            {"code": "OB", "name": "Overburden / Top Soil", "unit": "BCM", "unit_label": "BCM", "density_t_per_bcm": 1.8},
            {"code": "LIM", "name": "Limonit", "unit": "WMT", "unit_label": "WMT"},
            {"code": "SAP", "name": "Saprolit", "unit": "WMT", "unit_label": "WMT"},
        ],
        "waste_material": "OB",
        "product_materials": ["LIM", "SAP"],
        "strip_ratio": {"label": "Stripping ratio", "unit": "BCM/WMT"},
        "fuel_ratio_units": {"OB": "L/BCM", "LIM": "L/WMT", "SAP": "L/WMT"},
        "dump_point_labels": {"LIM": "ETO Stockpile", "SAP": "EFO Stockpile", "OB": "Disposal"},
        "notes": "Belum dipakai. Kalau Mas Yosa ternyata tambang nikel: ganti commodity_profile di site.json, "
                 "ganti armada jadi DT 10 roda / ADT (payload 20-30 t), ROM jadi ETO/EFO, satuan ton jadi WMT.",
    },
}

# ---------------------------------------------------------------------------
# Model alat (angka perkiraan, cukup buat demo)
# ---------------------------------------------------------------------------
MODELS = [
    dict(id="HD785-7", cls="dump_truck", brand="Komatsu", model="HD785-7", icon="dump_truck_large",
         payload={"OB": 40.0}, rated_payload_t=91, tank_l=1330, tires=6,
         speed={"loaded_flat": 32, "loaded_up8": 12, "empty_flat": 42, "empty_up8": 22, "down_loaded_max": 25, "down_empty_max": 35},
         fuel={"working_lph": 52, "idle_lph": 11, "max_lph": 78, "return_ratio": 0.55},
         dump_s=60, mtbf_h=120, payload_source="plm"),
    dict(id="HD465-7R", cls="dump_truck", brand="Komatsu", model="HD465-7R", icon="dump_truck_mid",
         payload={"OB": 24.0}, rated_payload_t=55, tank_l=760, tires=6,
         speed={"loaded_flat": 34, "loaded_up8": 13, "empty_flat": 45, "empty_up8": 24, "down_loaded_max": 26, "down_empty_max": 36},
         fuel={"working_lph": 36, "idle_lph": 7, "max_lph": 52, "return_ratio": 0.55},
         dump_s=50, mtbf_h=130, payload_source="plm"),
    dict(id="FMX440-8x4", cls="dump_truck", brand="Volvo", model="FMX 440 8x4", icon="dump_truck_onroad",
         payload={"COAL": 30.0}, rated_payload_t=32, tank_l=400, tires=12,
         speed={"loaded_flat": 38, "loaded_up8": 15, "empty_flat": 50, "empty_up8": 28, "down_loaded_max": 28, "down_empty_max": 40},
         fuel={"working_lph": 21, "idle_lph": 3.2, "max_lph": 32, "return_ratio": 0.45},
         dump_s=70, mtbf_h=150, payload_source="weighbridge"),
    dict(id="PC2000-8", cls="excavator", brand="Komatsu", model="PC2000-8", icon="excavator",
         bucket_m3=12.0, cycle_s=30, tank_l=3400,
         passes={"HD785-7": 5}, fuel={"working_lph": 105, "idle_lph": 16, "max_lph": 140, "return_ratio": 0.6},
         mtbf_h=160),
    dict(id="PC1250-8", cls="excavator", brand="Komatsu", model="PC1250-8", icon="excavator",
         bucket_m3=6.7, cycle_s=27, tank_l=1360,
         passes={"HD465-7R": 5, "HD785-7": 8}, fuel={"working_lph": 66, "idle_lph": 10, "max_lph": 90, "return_ratio": 0.6},
         mtbf_h=170),
    dict(id="PC850-8", cls="excavator", brand="Komatsu", model="PC850-8", icon="excavator",
         bucket_m3=4.5, cycle_s=26, tank_l=1000,
         passes={"FMX440-8x4": 8, "HD465-7R": 6}, fuel={"working_lph": 48, "idle_lph": 7, "max_lph": 65, "return_ratio": 0.6},
         mtbf_h=180),
    dict(id="D375A-6", cls="dozer", brand="Komatsu", model="D375A-6", icon="dozer", tank_l=1200,
         fuel={"working_lph": 62, "idle_lph": 10, "max_lph": 85, "return_ratio": 0.55}, mtbf_h=200),
    dict(id="D155A-6", cls="dozer", brand="Komatsu", model="D155A-6", icon="dozer", tank_l=625,
         fuel={"working_lph": 35, "idle_lph": 6, "max_lph": 48, "return_ratio": 0.55}, mtbf_h=210),
    dict(id="GD825A-2", cls="grader", brand="Komatsu", model="GD825A-2", icon="grader", tank_l=416,
         speed={"working": 9, "travel": 30}, fuel={"working_lph": 22, "idle_lph": 4, "max_lph": 30, "return_ratio": 0.5},
         mtbf_h=240),
    dict(id="WT-HD465", cls="water_truck", brand="Komatsu", model="HD465 Water Tank 35.000 L", icon="water_truck",
         tank_l=760, cargo_l=35000, speed={"working": 18, "travel": 35},
         fuel={"working_lph": 34, "idle_lph": 7, "max_lph": 50, "return_ratio": 0.55}, mtbf_h=180),
    dict(id="FT-HINO500", cls="fuel_truck", brand="Hino", model="500 FM 260 JD Tanki 16.000 L", icon="fuel_truck",
         tank_l=200, cargo_l=16000, speed={"travel": 35}, fuel={"working_lph": 14, "idle_lph": 2.5, "max_lph": 22,
         "return_ratio": 0.4}, mtbf_h=250),
    dict(id="HILUX-DC", cls="light_vehicle", brand="Toyota", model="Hilux 2.4 4x4 D-Cab", icon="light_vehicle",
         tank_l=80, speed={"travel": 40}, fuel={"working_lph": 4.5, "idle_lph": 0.8, "max_lph": 8, "return_ratio": 0.3},
         mtbf_h=400),
]
MODEL = {m["id"]: m for m in MODELS}

# ---------------------------------------------------------------------------
# Unit
# ---------------------------------------------------------------------------
UNITS = []


def unit(uid, model_id, fleet=None, start_node="PARK", status="operating", reason=None, role=None, year=None, hm=None):
    m = MODEL[model_id]
    imei = "86" + "".join(str(rnd.randint(0, 9)) for _ in range(13))
    has_flow = m["cls"] in ("dump_truck", "excavator", "dozer", "grader", "water_truck", "fuel_truck")
    UNITS.append({
        "id": uid,
        "class": m["cls"],
        "model_id": model_id,
        "year": year or rnd.randint(2016, 2023),
        "hm_start": hm if hm is not None else round(rnd.uniform(9000, 34000), 1),
        "fleet_id": fleet,
        "role": role,
        "initial": {"node": start_node, "status": status, "reason_code": reason},
        "devices": {
            "gps_imei": imei,
            "fuel_flow_meter": f"FFM-{uid.replace('-', '')}" if has_flow else None,
            "dashcam": f"DCM-{uid.replace('-', '')}" if m["cls"] in ("dump_truck", "water_truck", "fuel_truck", "light_vehicle") else None,
            "tablet": f"TAB-{uid.replace('-', '')}" if m["cls"] != "light_vehicle" else None,
            "payload_source": m.get("payload_source"),
        },
        "operators": {},
    })


for i in range(1, 8):
    unit(f"DT-10{i}", "HD785-7", "F1", "LP01")
for i in range(1, 10):
    unit(f"DT-20{i}", "HD465-7R", "F2", "LP02")
for i in range(10, 14):
    unit(f"DT-2{i:02d}", "HD465-7R", "F4", "LP04")
for i in range(1, 5):
    unit(f"DT-30{i}", "FMX440-8x4", "F3", "LP03")
unit("DT-305", "FMX440-8x4", None, "PARK", "standby", "S06")
unit("DT-306", "FMX440-8x4", None, "PARK", "standby", "S06")
unit("EX-01", "PC2000-8", "F1", "LP01", role="loader")
unit("EX-02", "PC1250-8", "F2", "LP02", role="loader")
unit("EX-03", "PC850-8", "F3", "LP03", role="loader")
unit("EX-04", "PC1250-8", "F4", "LP04", role="loader")
unit("EX-05", "PC850-8", "F5", "LP05", "standby", "S06", role="loader")
unit("DZ-01", "D375A-6", None, "DP_T1", role="support:disposal_timur")
unit("DZ-02", "D155A-6", None, "DP_B1", role="support:disposal_barat")
unit("GR-01", "GD825A-2", None, "J2", role="support:road_maintenance")
unit("WT-01", "WT-HD465", None, "J3", role="support:dust_control")
unit("FT-01", "FT-HINO500", None, "FS", role="support:field_refuel")
unit("LV-01", "HILUX-DC", None, "OFF", role="supervisor", year=2024, hm=3120.4)
unit("LV-02", "HILUX-DC", None, "WS", role="mechanic", year=2023, hm=4588.9)

# ---------------------------------------------------------------------------
# Operator & staff (nama fiktif)
# ---------------------------------------------------------------------------
NAMES = [
    "Agus Setiawan", "Rahmat Hidayat", "Dedi Kurniawan", "Yohanes Paembonan", "Muhammad Rizal", "Andi Syahrul",
    "Hendrik Sitompul", "Fajar Ramadhan", "Gusti Rahman", "Rina Marlina", "Wahyu Prasetyo", "Ilham Saputra",
    "Daniel Lumbantobing", "Eko Susanto", "Sigit Wibowo", "Taufik Hidayatullah", "Ridwan Fauzan", "Markus Tonapa",
    "Syaiful Anwar", "Dian Permana", "Lukman Habibi", "Nur Hasan", "Arif Maulana", "Joko Purnomo",
    "Bayu Aji Pratama", "Kadek Wirawan", "Made Suardana", "Rudi Haryanto", "Hasanuddin", "Mulyadi",
    "Siti Rahmawati", "Novi Andriani", "Benny Siregar", "Robert Simanjuntak", "Andreas Nainggolan", "Yudi Firmansyah",
    "Irfan Maulana", "Zulkifli", "Hamdani", "Syahputra Nasution", "Akbar Ramadhani", "Dodi Setiadi",
    "Feri Gunawan", "Galih Pambudi", "Heru Santoso", "Indra Permadi", "Jefri Tumbelaka", "Kevin Sumampouw",
    "Lalu Hamzani", "Maria Sihombing", "Nanda Pratama", "Oki Saputra", "Putu Ariawan", "Reza Ramadhan",
    "Sutrisno", "Tri Wahyudi", "Usman Effendi", "Hotman Manurung", "Wawan Kurniadi", "Yuli Astuti",
    "Zainal Mustofa", "Ahmad Fauzi", "Bonifasius Laka", "Charles Wenas", "Dimas Prakoso", "Erwin Batubara",
    "Fikri Haikal", "Gede Sudarma", "Hari Kuncoro", "Iwan Gunadi", "Bambang Sulistyo", "Cahyo Nugroho",
    "Edi Wahyono", "Firman Syah", "Gilang Permana", "Junaidi",
]
assert len(NAMES) == len(set(NAMES)) == 76

CLASS_PERMIT = {
    "HD785-7": ["HD785", "HD465"], "HD465-7R": ["HD465", "DT-onroad"], "FMX440-8x4": ["DT-onroad"],
    "PC2000-8": ["PC2000", "PC1250"], "PC1250-8": ["PC1250", "PC850"], "PC850-8": ["PC850", "PC400"],
    "D375A-6": ["D375", "D155"], "D155A-6": ["D155", "D85"], "GD825A-2": ["GD825"], "WT-HD465": ["HD465", "WT"],
    "FT-HINO500": ["DT-onroad", "FT"],
}
operators = []
name_iter = iter(NAMES)
op_units = [u for u in UNITS if u["class"] != "light_vehicle"]
TODAY = date(2026, 11, 1)
style_pool = (["tertib"] * 10) + (["normal"] * 21) + (["agresif"] * 5)
FORCED_STYLE = {("DT-103", "A"): "agresif", ("DT-204", "A"): "normal", ("DT-210", "A"): "agresif"}
seq = 1001
for crew in ("A", "B"):
    styles = style_pool[:]
    rnd.shuffle(styles)
    for idx, u in enumerate(op_units):
        oid = f"OPR-{seq}"
        seq += 1
        style = FORCED_STYLE.get((u["id"], crew), styles[idx % len(styles)])
        comp = {"tertib": (0.86, 0.94), "normal": (0.94, 1.02), "agresif": (1.06, 1.16)}[style]
        expiry = TODAY + timedelta(days=rnd.randint(40, 600))
        operators.append({
            "id": oid, "name": next(name_iter), "employee_no": f"BKA-{rnd.randint(19, 26)}{rnd.randint(1000, 9999)}",
            "crew": crew, "role": "operator", "primary_model": u["model_id"],
            "simper": {"number": f"SMP-{rnd.randint(22, 26)}-{rnd.randint(100, 999)}", "permits": CLASS_PERMIT[u["model_id"]],
                       "expiry": expiry.isoformat()},
            "experience_years": rnd.randint(1, 14), "pin_demo": "1234",
            "sim_profile": {"driving_style": style, "speed_compliance": round(rnd.uniform(*comp), 3),
                            "reaction_s": round(rnd.uniform(2, 9), 1)},
        })
        u["operators"][crew] = oid
spare = [next(name_iter) for _ in range(4)]
for nm, crew in zip(spare, ["A", "A", "B", "B"]):
    operators.append({"id": f"OPR-{seq}", "name": nm, "employee_no": f"BKA-{rnd.randint(19, 26)}{rnd.randint(1000, 9999)}",
                      "crew": crew, "role": "operator_spare", "primary_model": "HD465-7R",
                      "simper": {"number": f"SMP-{rnd.randint(22, 26)}-{rnd.randint(100, 999)}", "permits": ["HD465", "DT-onroad"],
                                 "expiry": (TODAY + timedelta(days=rnd.randint(40, 600))).isoformat()},
                      "experience_years": rnd.randint(1, 6), "pin_demo": "1234",
                      "sim_profile": {"driving_style": "normal", "speed_compliance": 0.98, "reaction_s": 5.0}})
    seq += 1
# 3 SIMPER yang mau habis (biar halaman master data ada peringatan)
for o, d in zip([operators[7], operators[22], operators[41]], [12, 21, 27]):
    o["simper"]["expiry"] = (TODAY + timedelta(days=d)).isoformat()

STAFF = [
    {"id": "STF-01", "name": "Bima Satria", "crew": "A", "role": "supervisor", "title": "Pengawas Produksi", "vehicle": "LV-01"},
    {"id": "STF-02", "name": "Teguh Wicaksono", "crew": "A", "role": "mechanic", "title": "Mekanik Lapangan", "vehicle": "LV-02"},
    {"id": "STF-03", "name": "Andre Kusuma", "crew": "B", "role": "supervisor", "title": "Pengawas Produksi", "vehicle": "LV-01"},
    {"id": "STF-04", "name": "Rendy Saputro", "crew": "B", "role": "mechanic", "title": "Mekanik Lapangan", "vehicle": "LV-02"},
]
for u in UNITS:
    if u["id"] == "LV-01":
        u["operators"] = {"A": "STF-01", "B": "STF-03"}
    if u["id"] == "LV-02":
        u["operators"] = {"A": "STF-02", "B": "STF-04"}

USERS = [
    {"username": "dispatcher", "name": "Rizky Pratama", "role": "dispatcher", "title": "Dispatcher / Controller"},
    {"username": "safety", "name": "Dewi Anggraini", "role": "safety", "title": "Safety Officer"},
    {"username": "manager", "name": "Hendra Wijaya", "role": "manager", "title": "Site Manager"},
    {"username": "maintenance", "name": "Yoga Pradana", "role": "maintenance", "title": "Planner Maintenance"},
    {"username": "admin", "name": "Admin Sistem", "role": "admin", "title": "Administrator"},
    # tidak tampil di Masuk cepat; seed cuma membuatnya kalau DEVELOPER_PASSWORD diisi di .env
    {"username": "developer", "name": "Developer", "role": "developer", "title": "Developer sistem", "quick_login": False, "password_env": "DEVELOPER_PASSWORD"},
]
# Default hak akses per role (sama dengan blok access-defaults di infra/db/core/20261224000000_core.sql dan
# 20261226010000_owner_role.sql), kunci urut katalog packages/shared/src/access.ts. Developer full access, tidak punya daftar kunci.
ROLE_ACCESS = {
    "dispatcher": {"home": "live", "keys": ["live", "units", "overview", "alerts", "attendance", "operators", "cameras", "dispatch", "chat", "geofences", "site_editor", "maintenance", "production", "fuel", "safety", "playback", "reports", "master"]},
    "safety": {"home": "live", "keys": ["live", "units", "alerts", "attendance", "operators", "cameras", "chat", "safety", "playback", "reports"]},
    "manager": {"home": "overview", "keys": ["live", "units", "overview", "attendance", "operators", "maintenance", "production", "fuel", "safety", "reports", "master"]},
    "maintenance": {"home": "maintenance", "keys": ["live", "units", "alerts", "maintenance", "fuel", "reports", "master"]},
    "admin": {"home": "live", "keys": ["live", "units", "overview", "alerts", "attendance", "operators", "cameras", "dispatch", "chat", "geofences", "site_editor", "maintenance", "production", "fuel", "safety", "playback", "reports", "master", "settings", "shifts", "access"]},
    "central_admin": {"home": "live", "keys": ["live", "units", "overview", "alerts", "attendance", "operators", "cameras", "dispatch", "chat", "geofences", "site_editor", "maintenance", "production", "fuel", "safety", "playback", "reports", "master", "settings", "shifts", "access"]},
    "developer": {"full_access": True, "home": "live"},
    "owner": {"home": "overview", "keys": ["live", "units", "overview", "alerts", "attendance", "operators", "cameras", "geofences", "maintenance", "production", "fuel", "safety", "playback", "reports"]},
}

# ---------------------------------------------------------------------------
# Kode delay, breakdown, pesan cepat
# ---------------------------------------------------------------------------
DELAY_CODES = [
    {"code": "S01", "category": "standby", "name": "Hujan"},
    {"code": "S02", "category": "standby", "name": "Jalan licin"},
    {"code": "S03", "category": "standby", "name": "ISHOMA (istirahat, sholat, makan)"},
    {"code": "S04", "category": "standby", "name": "Ganti shift & P2H"},
    {"code": "S05", "category": "standby", "name": "Safety talk"},
    {"code": "S06", "category": "standby", "name": "Menunggu perintah"},
    {"code": "S07", "category": "standby", "name": "Tidak ada operator"},
    {"code": "S08", "category": "standby", "name": "Peledakan (blasting)"},
    {"code": "S09", "category": "standby", "name": "Visibilitas rendah (kabut/debu)"},
    {"code": "S10", "category": "standby", "name": "Alat muat tidak tersedia"},
    {"code": "S11", "category": "standby", "name": "Demo"},
    {"code": "S12", "category": "standby", "name": "Istirahat"},
    {"code": "S13", "category": "standby", "name": "Sholat"},
    {"code": "D01", "category": "delay", "name": "Antri muat"},
    {"code": "D02", "category": "delay", "name": "Antri buang"},
    {"code": "D03", "category": "delay", "name": "Isi BBM"},
    {"code": "D04", "category": "delay", "name": "Perbaikan jalan"},
    {"code": "D05", "category": "delay", "name": "Menunggu dozer di disposal"},
    {"code": "D06", "category": "delay", "name": "Cek unit ringan"},
    {"code": "D07", "category": "delay", "name": "Pindah front"},
    # Idle problem produktivitas (tablet "Idle"): F front, R road, P disposal. Status unit tetap delay.
    {"code": "F01", "category": "delay", "name": "Front bergelombang"},
    {"code": "F02", "category": "delay", "name": "Front licin"},
    {"code": "F03", "category": "delay", "name": "Front sempit"},
    {"code": "F04", "category": "delay", "name": "Front melorong"},
    {"code": "F05", "category": "delay", "name": "Tinggi jenjang tidak standar"},
    {"code": "F06", "category": "delay", "name": "Front lunak"},
    {"code": "F07", "category": "delay", "name": "Front crowded"},
    {"code": "F08", "category": "delay", "name": "Front berair"},
    {"code": "F09", "category": "delay", "name": "Front miring"},
    {"code": "R01", "category": "delay", "name": "Jalan bergelombang"},
    {"code": "R02", "category": "delay", "name": "Jalan licin"},
    {"code": "R03", "category": "delay", "name": "Jalan sempit"},
    {"code": "R04", "category": "delay", "name": "Jalan berdebu/berkabut"},
    {"code": "R05", "category": "delay", "name": "Jalan crowded"},
    {"code": "P01", "category": "delay", "name": "Disposal bergelombang"},
    {"code": "P02", "category": "delay", "name": "Disposal licin"},
    {"code": "P03", "category": "delay", "name": "Disposal sempit"},
    {"code": "P04", "category": "delay", "name": "Disposal lunak"},
    {"code": "P05", "category": "delay", "name": "Disposal crowded"},
    {"code": "P06", "category": "delay", "name": "Disposal berair"},
    {"code": "M01", "category": "maintenance", "name": "Servis berkala (PM)"},
]
BREAKDOWN = [
    {"code": "B01", "name": "Ban pecah / bocor", "icon": "tire", "mttr_min": [45, 110], "can_move": False, "weight_truck": 0.28, "weight_loader": 0.0},
    {"code": "B02", "name": "Mesin", "icon": "engine", "mttr_min": [150, 420], "can_move": False, "weight_truck": 0.14, "weight_loader": 0.15},
    {"code": "B03", "name": "Hidrolik", "icon": "hydraulic", "mttr_min": [60, 220], "can_move": True, "weight_truck": 0.12, "weight_loader": 0.35},
    {"code": "B04", "name": "Kelistrikan", "icon": "electric", "mttr_min": [30, 120], "can_move": True, "weight_truck": 0.16, "weight_loader": 0.15},
    {"code": "B05", "name": "Transmisi / powertrain", "icon": "gear", "mttr_min": [200, 540], "can_move": False, "weight_truck": 0.08, "weight_loader": 0.0},
    {"code": "B06", "name": "Rem", "icon": "brake", "mttr_min": [60, 180], "can_move": False, "weight_truck": 0.06, "weight_loader": 0.0},
    {"code": "B07", "name": "Undercarriage", "icon": "track", "mttr_min": [120, 360], "can_move": False, "weight_truck": 0.0, "weight_loader": 0.15},
    {"code": "B08", "name": "Kecelakaan / insiden", "icon": "incident", "mttr_min": [120, 720], "can_move": False, "weight_truck": 0.02, "weight_loader": 0.02, "safety_alert": True},
    {"code": "B09", "name": "Lainnya", "icon": "wrench", "mttr_min": [30, 150], "can_move": True, "weight_truck": 0.14, "weight_loader": 0.18},
]
QUICK = {
    "operator_to_dispatcher": [
        {"code": "Q01", "text": "Siap, laksanakan"},
        {"code": "Q02", "text": "Antri lama di loading"},
        {"code": "Q03", "text": "Jalan licin, mohon dicek"},
        {"code": "Q04", "text": "Ada material tumpah di jalan"},
        {"code": "Q05", "text": "Minta izin isi BBM"},
        {"code": "Q06", "text": "Unit kurang enak, minta dicek mekanik"},
        {"code": "Q07", "text": "Disposal penuh, butuh dozer"},
        {"code": "Q08", "text": "Visibilitas rendah"},
        {"code": "Q09", "text": "Selesai, siap kerja lagi"},
    ],
    "dispatcher_to_operator": [
        {"code": "C01", "text": "Setelah dumping, pindah ke {loader}"},
        {"code": "C02", "text": "Kurangi kecepatan, perhatikan batas speed"},
        {"code": "C03", "text": "Isi BBM sekarang di Fuel Station"},
        {"code": "C04", "text": "Merapat ke Workshop"},
        {"code": "C05", "text": "Standby di tempat aman"},
        {"code": "C06", "text": "Lanjut kerja, kondisi aman"},
        {"code": "C07", "text": "Ikuti rute baru di layar"},
        {"code": "C08", "text": "Hati-hati, ada unit berhenti di {lokasi}"},
    ],
    "broadcast": [
        {"code": "BC01", "text": "Hujan. Semua unit standby di tempat aman sampai ada info lanjut."},
        {"code": "BC02", "text": "Jalan licin. Batas kecepatan HR-01 sementara 20 km/jam."},
        {"code": "BC03", "text": "Peledakan jam {jam}. Kosongkan Pit Utara radius 500 m."},
        {"code": "BC04", "text": "Ganti shift 15 menit lagi. Siapkan P2H."},
        {"code": "BC05", "text": "ISHOMA bergilir sesuai jadwal grup."},
        {"code": "BC06", "text": "Kondisi aman. Semua unit lanjut kerja."},
    ],
}

# ---------------------------------------------------------------------------
# Fleet + kalibrasi dari rute asli di peta
# ---------------------------------------------------------------------------
routes = {r["id"]: r for r in json.loads((SITE / "routes.json").read_text())["routes"]}
edges = {f["properties"]["id"]: f["properties"] for f in json.loads((SITE / "road-network.geojson").read_text())["features"]}

FLEETS = [
    dict(id="F1", name="Fleet EX-01", loader_id="EX-01", material="OB", load_node="LP01", load_geofence="GF-LZ-01",
         dump_node="DP_T1", dump_geofence="GF-DZ-T1", active=True, note="Fleet utama, match factor mendekati 1"),
    dict(id="F2", name="Fleet EX-02", loader_id="EX-02", material="OB", load_node="LP02", load_geofence="GF-LZ-02",
         dump_node="DP_B1", dump_geofence="GF-DZ-B1", active=True, note="Kelebihan truk: antrian di loading (bahan demo saran dispatch)"),
    dict(id="F3", name="Fleet EX-03", loader_id="EX-03", material="COAL", load_node="LP03", load_geofence="GF-LZ-03",
         dump_node="ROM", dump_geofence="GF-DZ-ROM", active=True, note="Coal getting ke ROM, jarak paling jauh"),
    dict(id="F4", name="Fleet EX-04", loader_id="EX-04", material="OB", load_node="LP04", load_geofence="GF-LZ-04",
         dump_node="DP_T2", dump_geofence="GF-DZ-T2", active=True, note="Kekurangan truk: excavator sering nunggu (hang)"),
    dict(id="F5", name="Fleet EX-05", loader_id="EX-05", material="COAL", load_node="LP05", load_geofence="GF-LZ-05",
         dump_node="ROM", dump_geofence="GF-DZ-ROM", active=False, note="Belum jalan. Diaktifkan lewat dispatch (DT-305, DT-306)"),
]
EFF_SPEED = 0.86   # faktor percepatan/perlambatan, simpang, papasan
HOURS = SITE_CFG["schedule"]["effective_hours_plan"]
JOB_EFF = 0.83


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


def travel_min(route_id, m, loaded):
    t = 0.0
    for step in routes[route_id]["edges"]:
        e = edges[step["edge"]]
        g = e["grade_pct"] if step["dir"] == "forward" else -e["grade_pct"]
        v = min(speed_for(m, g, loaded), e["speed_limit_kmh"]) * EFF_SPEED
        t += (e["length_m"] / 1000.0) / v * 60.0
    return t


calib_rows = []
for fl in FLEETS:
    trucks = [u for u in UNITS if u["fleet_id"] == fl["id"] and u["class"] == "dump_truck"]
    loader = next(u for u in UNITS if u["id"] == fl["loader_id"])
    lm = MODEL[loader["model_id"]]
    fl["haul_route"] = f"R-{fl['id']}-HAUL"
    fl["return_route"] = f"R-{fl['id']}-RETURN"
    fl["initial_trucks"] = [t["id"] for t in trucks]
    tm_id = trucks[0]["model_id"] if trucks else ("FMX440-8x4" if fl["material"] == "COAL" else "HD465-7R")
    tm = MODEL[tm_id]
    passes = lm["passes"].get(tm_id, 6)
    load_min = (passes * lm["cycle_s"] + 35) / 60.0
    haul = travel_min(fl["haul_route"], tm, True)
    ret = travel_min(fl["return_route"], tm, False)
    dump_min = (tm["dump_s"] + 25) / 60.0
    ct = load_min + haul + dump_min + ret
    n = len(trucks)
    mf = n * load_min / ct if n else 0.0
    payload = tm["payload"][fl["material"]]
    if n == 0:
        rate = 0.0
    elif mf >= 1:
        rate = 60.0 / load_min * payload * JOB_EFF
    else:
        rate = n * 60.0 / ct * payload * JOB_EFF
    queue_min = max(0.0, n * load_min - ct) if n else 0.0
    hang_min = max(0.0, ct - n * load_min) if n else 0.0
    trips_per_truck = (rate / payload / n) * HOURS if n else 0
    fuel_lph = n * tm["fuel"]["working_lph"] + lm["fuel"]["working_lph"] * (0.55 + 0.45 * min(mf, 1.0) if n else 0.2)
    fr = fuel_lph / rate if rate else None
    fl["_raw"] = dict(load_min=load_min, ct=ct, payload=payload)
    fl["calibration"] = {
        "truck_model": tm_id, "trucks": n, "passes_per_truck": passes,
        "haul_km": round(routes[fl["haul_route"]]["length_m"] / 1000, 2),
        "load_min": round(load_min, 1), "haul_loaded_min": round(haul, 1), "dump_min": round(dump_min, 1),
        "return_empty_min": round(ret, 1), "cycle_time_min_no_queue": round(ct, 1),
        "match_factor": round(mf, 2), "queue_min_per_cycle_est": round(queue_min, 1),
        "loader_hang_min_per_truck_cycle_est": round(hang_min, 1),
        "productivity_per_hour": round(rate), "unit": "BCM" if fl["material"] == "OB" else "ton",
        "per_shift_est": round(rate * HOURS, -1), "ritase_per_truck_per_shift": round(trips_per_truck, 1),
        "fuel_ratio_est": round(fr, 2) if fr else None,
        "note": "Perkiraan kasar dari jarak & batas kecepatan rute di peta. Simulator boleh beda +-10%.",
    }
    calib_rows.append((fl["id"], tm_id, n, fl["calibration"]))

# ---------------------------------------------------------------------------
# Skenario demo (dipakai Demo Panel)
# ---------------------------------------------------------------------------
SCENARIOS = [
    {"id": "SCN-01", "title": "Ban pecah di KM 5", "unit_id": "DT-204", "kind": "breakdown",
     "summary": "DT-204 (Fleet EX-02) lapor ban pecah lewat tablet di HR-01 KM 5,0. Control room dapat pop-up + lokasi.",
     "params": {"category": "B01", "location": {"road": "HR-01", "km": 5.0}, "mechanic_vehicle": "LV-02",
                "auto_steps": [{"after_s": 0, "do": "unit_moves_to_km_then_stops", "note": "taruh unit 200 m sebelum KM 5,0 di rute angkut, biarkan jalan sampai KM 5,0 lalu berhenti"},
                               {"after_s": 5, "do": "tablet_breakdown_report"},
                               {"after_s": 60, "do": "suggest_mechanic_dispatch"}]},
     "talking_point": "Dulu lewat WhatsApp, sekarang 2 tap dari tablet langsung muncul di control room lengkap titiknya."},
    {"id": "SCN-02", "title": "Overspeed di HR-02 arah Simpang Tengah", "unit_id": "DT-103", "kind": "overspeed",
     "summary": "DT-103 (kosong, balik dari Disposal Timur) jalan 52 km/jam di jalan batas 40 km/jam selama 9 detik. Tablet operator langsung kasih peringatan, tim Safety dapat notif.",
     "params": {"edge": "E08", "direction": "reverse", "peak_kmh": 52, "duration_s": 9, "position": "unit_moves_onto_edge_then_speeds"},
     "talking_point": "Data speed dari GPS & dashcam masuk dashboard, safety langsung tau siapa, di mana, berapa cepat."},
    {"id": "SCN-03", "title": "Selisih BBM DT-106", "unit_id": "DT-106", "kind": "fuel_anomaly",
     "summary": "Isi ulang tercatat 640 L, tapi flow meter cuma catat 520 L kepakai sejak isi sebelumnya. Selisih 18,8%.",
     "params": {"refuel_l": 640, "consumed_l": 520},
     "talking_point": "Sensor baca BBM masuk & balik dari mesin tanpa ngebolongin tangki, jadi selisih kelihatan per unit."},
    {"id": "SCN-04", "title": "Hujan, semua standby", "unit_id": None, "kind": "weather",
     "summary": "Dispatcher kirim broadcast hujan. Semua unit masuk Standby S01, lalu lanjut kerja setelah 3 menit.",
     "params": {"duration_s": 180, "broadcast": "BC01", "resume_broadcast": "BC06"},
     "talking_point": "Satu klik broadcast ke semua tablet, jam standby karena hujan otomatis kecatat buat laporan."},
    {"id": "SCN-05", "title": "Antri panjang di EX-02", "unit_id": None, "kind": "dispatch_suggestion",
     "summary": "Fleet EX-02 kelebihan truk (antri), Fleet EX-04 kekurangan (excavator nunggu). Sistem kasih saran pindah 2 truk.",
     "params": {"from_fleet": "F2", "to_fleet": "F4", "trucks": ["DT-208", "DT-209"]},
     "talking_point": "Ini bagian Controlling: bukan cuma liat, tapi sistem kasih saran dan dispatcher tinggal approve."},
    {"id": "SCN-06", "title": "Aktifkan EX-05", "unit_id": "EX-05", "kind": "dispatch",
     "summary": "DT-305 dan DT-306 yang standby di parkiran ditugaskan ke EX-05 (coal getting Pit Selatan).",
     "params": {"fleet": "F5", "trucks": ["DT-305", "DT-306"]},
     "talking_point": "Rute baru langsung muncul di tablet operator, ritase dihitung otomatis dari geofence."},
    {"id": "SCN-07", "title": "Masuk zona rawan longsor", "unit_id": "LV-01", "kind": "geofence_violation",
     "summary": "LV-01 masuk area Lereng Rawan Longsor Pit Utara. Alert ke Safety & Dispatcher.",
     "params": {"geofence": "GF-RZ-WALL"},
     "talking_point": "Geofence bukan cuma buat ritase, tapi juga pagar keselamatan."},
    {"id": "SCN-08", "title": "Sinyal hilang", "unit_id": "DT-302", "kind": "offline",
     "summary": "GPS DT-302 tidak kirim data 90 detik di dalam Pit Utara, status jadi Offline lalu pulih sendiri.",
     "params": {"duration_s": 90},
     "talking_point": "Data yang telat masuk tetap disimpan (buffer di device), jadi laporan tetap utuh."},
    {"id": "SCN-09", "title": "Jadwal peledakan Pit Utara", "unit_id": None, "kind": "blasting",
     "summary": "Zona peledakan diaktifkan, broadcast BC03, unit di Pit Utara diarahkan keluar & standby S08.",
     "params": {"geofence": "GF-RZ-BLAST", "broadcast": "BC03", "duration_s": 240},
     "talking_point": "Kontrol area kerja dari control room, semua operator dapat instruksi yang sama di waktu yang sama."},
]

def fleet_rate(fid, n):
    r = next(f for f in FLEETS if f["id"] == fid)["_raw"]
    mf = n * r["load_min"] / r["ct"]
    rate = 60.0 / r["load_min"] * r["payload"] * JOB_EFF if mf >= 1 else n * 60.0 / r["ct"] * r["payload"] * JOB_EFF
    return rate, mf, max(0.0, n * r["load_min"] - r["ct"])


b2, mf2, q2 = fleet_rate("F2", 9)
b4, mf4, q4 = fleet_rate("F4", 4)
a2, mfa2, qa2 = fleet_rate("F2", 7)
a4, mfa4, qa4 = fleet_rate("F4", 6)
scn5 = next(x for x in SCENARIOS if x["id"] == "SCN-05")
scn5["expected"] = {
    "before": {"F2": {"trucks": 9, "mf": round(mf2, 2), "queue_min": round(q2, 1), "bcm_per_hour": round(b2)},
               "F4": {"trucks": 4, "mf": round(mf4, 2), "queue_min": round(q4, 1), "bcm_per_hour": round(b4)}},
    "after": {"F2": {"trucks": 7, "mf": round(mfa2, 2), "queue_min": round(qa2, 1), "bcm_per_hour": round(a2)},
              "F4": {"trucks": 6, "mf": round(mfa4, 2), "queue_min": round(qa4, 1), "bcm_per_hour": round(a4)}},
    "gain_bcm_per_hour": round((a2 + a4) - (b2 + b4)),
    "gain_bcm_per_shift": round(((a2 + a4) - (b2 + b4)) * HOURS, -1),
}

# ---------------------------------------------------------------------------
# Tulis
# ---------------------------------------------------------------------------
dump("site.json", SITE_CFG)
dump("commodity-profiles.json", COMMODITY_PROFILES)
dump("equipment-models.json", {"models": MODELS})
dump("units.json", {"units": UNITS})
dump("operators.json", {"operators": operators, "staff": STAFF})
dump("users.json", {"password_demo": "demo1234", "users": USERS, "role_access": ROLE_ACCESS})
for fl in FLEETS:
    fl.pop("_raw", None)
dump("fleets.json", {"fleets": FLEETS})
dump("delay-codes.json", {"codes": DELAY_CODES})
dump("breakdown-categories.json", {"categories": BREAKDOWN})
dump("quick-messages.json", QUICK)
dump("demo-scenarios.json", {"scenarios": SCENARIOS})

print(f"units={len(UNITS)} operators={len(operators)} staff={len(STAFF)} users={len(USERS)}")
print("\nKALIBRASI FLEET (per jam efektif, {} jam/shift)".format(HOURS))
tot = {"OB": 0, "COAL": 0}
for fid, tm, n, c in calib_rows:
    mat = next(f["material"] for f in FLEETS if f["id"] == fid)
    if n:
        tot[mat] += c["per_shift_est"]
    print(f"  {fid} {tm:11s} n={n:<2d} haul {c['haul_km']:4.2f} km  load {c['load_min']:3.1f}  haul {c['haul_loaded_min']:4.1f}  "
          f"dump {c['dump_min']:3.1f}  ret {c['return_empty_min']:4.1f}  CT {c['cycle_time_min_no_queue']:4.1f}  MF {c['match_factor']:4.2f}  "
          f"{c['productivity_per_hour']:5d} {c['unit']}/jam  shift {c['per_shift_est']:7.0f}  rit/truk {c['ritase_per_truck_per_shift']:4.1f}  FR {c['fuel_ratio_est']}")
print("TOTAL per shift:", tot, " SR:", round(tot["OB"] / tot["COAL"], 2) if tot["COAL"] else None)
print("SCN-05 expected:", json.dumps(scn5["expected"]))
