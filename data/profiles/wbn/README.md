# Profil site WBN (nikel, data asli klien)

Semua file di folder ini dibuat oleh `tools/wbn/build_wbn.py` dari Excel klien di `data/source/wbn/`
(Excel tidak di-commit). Jangan edit manual: jalankan ulang `make wbn-data` (butuh `uv`).
Apa yang dibuang atau diubah, dan kenapa: `report.md`.

Periode data: 29 Okt sampai 25 Nov 2026. Tanggal `YYYY-MM-DD`, shift `DS` (06:00-18:00 WIT) atau `NS`.
Id unit ditulis seperti di Excel, dirapikan: huruf besar, satu spasi (`ADT 108`, `EXC 3012`, `WF WS TOFU`).

## File yang bentuknya sama dengan `data/master/`

| File | Bentuk | Bedanya dengan data batubara |
| --- | --- | --- |
| `units.json` | `{ units: UnitMaster[] }` | `initial.node` masih `null` (diisi Fase 4, skema sekarang wajib string). Tambahan: `type_unit`, `type_guessed`, `department`, `area` (TOFU/LIMBER/SUPPORT/MANAGEMENT), `source` (sheet asal), `status_hint` (`scrap`/`demob`/null), `hm_remarks`, `initial.todo`. Kelas baru: `adt`, `wheel_loader`, `compactor`, `tower_light`, `genset`, `manhaul`, `support` (perlu migration Fase 3). |
| `equipment-models.json` | `{ models: EquipmentModel[] }` | Model generik per TYPE UNIT (`brand: "Generik"`). Tambahan: `type_unit`, `fuel_basis`, `payload_unit` (WMT/BCM per material). Model `UNKNOWN` untuk unit yang jenisnya tidak diketahui. |
| `operators.json` | `{ operators: OperatorMaster[], staff: [] }` | Tanpa `simper` dan `sim_profile`. Tambahan: `primary_class`, `shifts_seen`. `role`: `driver` atau `operator`. `pin_demo` 1234. |
| `fleets.json` | `{ fleets: FleetMaster[] }` | Node/geofence/rute masih `TODO-*` (Fase 4). `calibration` belum lengkap (`todo`). Tambahan: `pit`, `dump`, `observed` (trip, ton, BCM per truk dan shift di 25 Nov). |
| `site.json` | sama dengan `data/master/site.json` | Tambahan `targets.units`, `targets.plan_by_area`, `targets.fuel_ratio_basis`. `map_meta` menunjuk `data/profiles/wbn/site/site-meta.json` (dibuat Fase 4). |
| `commodity-profiles.json` | `{ nickel_wbn: MaterialProfile }` | Tambahan `materials[].kind` (`waste`/`product`), `waste_materials`, `payload_t_per_trip`. |

## Dataset baru

Dataset besar ditulis `{ "rows": [ ... ] }`, satu record per baris.

### `production.json` (Daily Prod, 1 baris = loader x hauler x shift x blok x dump)

| Field | Tipe | Isi |
| --- | --- | --- |
| `date`, `shift` | string | tanggal, `DS`/`NS` |
| `loader`, `hauler` | string | id unit (EXC, ADT) |
| `area` | string | `MINING` / `MINE DEVELOPMENT` |
| `category` | string | `EXPIT` / `INPIT` |
| `pit` | string | `BLB05`, `BLB09`, `BLB10`, `BLB12`, `TF5`, `TF9` |
| `pit_area` | string | `TOFU` (pit TF*) / `BLB` |
| `block_id` | string | id blok tambang |
| `material` | string | `WASTE`, `QUARRY`, `TOPSOIL`, `LIM`, `SAP`, `LAM` |
| `material_raw` | string | material asli di Excel (QUARRY asalnya WASTE + remarks QUARRY; BIOMASS dihitung WASTE) |
| `remarks` | string/null | HGS, BRK, QUARRY, LIM, BOULDER, SAP, INPIT, TPSL |
| `dump` | string | nama dump/disposal, dirapikan |
| `trips` | int | jumlah trip (> 0) |
| `ton_wbn` | number | trips x 32,5 (dipakai) |
| `ton_raw` | number | kolom Ton asli (trips x 33,984) |
| `bcm` | number | ton_wbn / faktor (WASTE & QUARRY 2,11, LIM & LAM 1,64, SAP 1,86, TOPSOIL 1,4) |
| `status_block`, `status_dome` | string/null | `CLOSE` / `CONTINUE` |
| `blasting` | bool | blok hasil peledakan |
| `ng` | string/null | kode dome |

### `hour-meter.json` (HM, 1 baris = unit x shift)

| Field | Tipe | Isi |
| --- | --- | --- |
| `date`, `shift`, `unit` | string | |
| `operator_raw` | string/null | isi kolom nama asli |
| `operators` | string[] | id operator (`OPR-W....`), bisa lebih dari 1 |
| `area` | string | MINING / MANAGEMENT / PIT SERVICE / SUPPORT / REKLAMASI |
| `hm_start`, `hm_end` | number/null | HM awal/akhir |
| `wh`, `breakdown_h`, `standby_h` | number | jam kerja, breakdown, standby (standby negatif di-clamp ke 0) |
| `km_start`, `km_end` | number/null | |
| `activity` | string/null | kolom Kegiatan |
| `breakdown_reason` | string/null | Justifikasi Breakdown (multi baris) |
| `standby_reason` | string/null | TIDAK ADA PEKERJAAN, WORKSHOP, STANDBY, COMPLETED COMPONENT, UNIT SPARE |
| `rit` | int | ritase yang dicatat di HM |
| `department`, `vendor`, `remarks` | string/null | |
| `split` | bool | true kalau unit punya lebih dari 1 baris di shift itu (ADT 117/118/126, DTH 1113) |

### `fuel.json` (isi BBM)

| Field | Tipe | Isi |
| --- | --- | --- |
| `date`, `shift`, `unit` | string | |
| `hm` | number/null | HM saat isi |
| `liters` | number | liter |
| `department`, `work_area` | string | |
| `location` | string/null | lokasi isi, dibakukan (`JL 09`, `TOFU 05`, `TOS 01`, `PLATFORM WS`, `MESS`, ...) |
| `location_raw` | string/null | lokasi asli |
| `type_unit` | string/null | TYPE UNIT di sheet Fuel (`#N/A` jadi null) |

### `p2h-templates.json`

```text
{ templates: [{
  id, doc_no, revision, issued, company, title,
  unit_classes: string[],          // kelas unit yang memakai template ini
  unit_types: string[],            // TYPE UNIT asli
  danger_codes: { <kode>: { action: "stop" | "fix_24h" | "fix_shift" | "fix_weekly", label } },
  sections: [{ code, title }],
  items: [{ section, seq, no, label, label_raw, danger_code, pic }],  // pic: OPRT/DRV (form 2017) atau null
  notes: string[],                 // catatan "Penting" di form
  source: { file, sheet },
  source_warning?: string
}] }
```
