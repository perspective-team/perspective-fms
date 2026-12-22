# Profil site WBN (nikel, data asli klien)

Semua file di folder ini dibuat oleh `tools/wbn/build_wbn.py` dari Excel klien di `data/source/wbn/`
(Excel tidak di-commit), lalu `tools/wbn/build_wbn_site.py` membuat peta `site/` dan melengkapi
`units.json` (node awal), `fleets.json` (titik, geofence, rute, kalibrasi), `demo-scenarios.json`, dan
`quick-messages.json`. Jangan edit manual: jalankan ulang `make wbn-data` (butuh `uv`, menjalankan keduanya).
Area muat/buang, spur ke front, dan semua jalan dijaga jauh dari geofence `restricted` aktif (sump, kolam, lereng):
area >= radius + 20 m, jalan >= setengah lebar + 20 m (`GPS_GAP`), dicek `Site.free()` dan assert di akhir, supaya
tidak ada alert area terlarang tiap siklus. Spur front juga tidak boleh sejajar < 30 m dengan jalan lain (truk di
jalan itu terbaca di spur 15 km/jam, jadi overspeed). Cek hasilnya: `SITE_PROFILE=wbn make sim-check` harus
"Masuk area terlarang: {}" dan overspeed satu digit.
Apa yang dibuang atau diubah, dan kenapa: `report.md`.

Cuma ADT dan excavator (2 Des 2026): GPS klien hanya dipasang di ADT dan excavator, jadi `build_wbn.py` (`KEEP_CLASSES`)
membuang unit kelas lain (tower light, dozer, LV, DT, fuel truck, water truck, grader, compactor, genset, manhaul,
support, wheel loader) beserta baris HM, Fuel, dan template P2H-nya. Hasil: 122 unit (61 ADT + 61 EXC), operator
cuma yang tercatat di HM ADT/EXC, P2H cuma `P2H-ADT` dan `P2H-EXC`. Isi BBM ADT/EXC tetap dari sheet Fuel; di
simulator excavator diisi fuelman FS (sumber `FS`) karena tidak ada fuel truck yang dipantau.
Sejak 9 Des `build_wbn_site.py` membuang excavator dari `units.json` (tidak dipantau, fleet dikunci area front),
jadi profil wbn sekarang cuma 61 ADT. `production.json` tetap per excavator; seed memetakannya ke fleet lewat
`name-map.json` (`loading.by_loader`).

Periode data: 29 Okt sampai 25 Nov 2026. Tanggal `YYYY-MM-DD`, shift `DS` (06:00-18:00 WIT) atau `NS`.
Id unit ditulis seperti di Excel, dirapikan: huruf besar, satu spasi (`ADT 108`, `EXC 3012`).

## File yang bentuknya sama dengan `data/master/`

| File | Bentuk | Bedanya dengan data batubara |
| --- | --- | --- |
| `units.json` | `{ units: UnitMaster[] }` | `initial.node` diisi `build_wbn_site.py` menurut kelas (fleet di front-nya, breakdown/scrap/demob di WS, hauler tanpa fleet di PARK; aturan kelas lain masih ada di skrip tapi tidak terpakai sejak cuma ADT). Roster: satu operator paling banyak satu slot roster di seluruh site, dan `crew` operator di `operators.json` sama dengan slot itu (tablet menyaring roster per crew shift). Tambahan: `type_unit`, `type_guessed`, `department`, `area` (TOFU/LIMBER/SUPPORT/MANAGEMENT), `source` (sheet asal), `status_hint` (`scrap`/`demob`/null), `hm_remarks`, `initial.todo`. Kelas baru: `adt`, `wheel_loader`, `compactor`, `tower_light`, `genset`, `manhaul`, `support` (perlu migration Fase 3; profil wbn sekarang cuma memakai `adt`, kelas lain tetap ada di skema). |
| `equipment-models.json` | `{ models: EquipmentModel[] }` | Model generik per TYPE UNIT (`brand: "Generik"`). Tambahan: `type_unit`, `fuel_basis`, `payload_unit` (TON untuk semua material). Model `UNKNOWN` untuk unit yang jenisnya tidak diketahui. |
| `operators.json` | `{ operators: OperatorMaster[], staff: [] }` | Tanpa `simper` dan `sim_profile`. Tambahan: `primary_class`, `shifts_seen`. `role`: `driver` atau `operator`. `pin_demo` 1234. |
| `fleets.json` | `{ fleets: FleetMaster[] }` | 17 fleet; yang tanpa ADT (F16, F17) nonaktif. Kalibrasi dihitung seperti `tools/master/generate_master.py` (ADT 35 t). Tambahan: `pit`, `dump`, `observed` (trip, ton, ton_wbn per truk dan shift di 25 Nov). |
| `site.json` | sama dengan `data/master/site.json` | Tambahan `targets.units`, `targets.plan_by_area`, `targets.fuel_ratio_basis`. `map_meta` menunjuk `data/profiles/wbn/site/site-meta.json`. |
| `demo-scenarios.json`, `quick-messages.json` | sama | Skenario cuma SCN-04 dan SCN-05 (yang lain memakai id unit batubara). Nama tempat di pesan cepat diganti nama WBN. |
| `commodity-profiles.json` | `{ nickel_wbn: MaterialProfile }` | Tambahan `materials[].kind` (`waste`/`product`), `waste_materials`, `payload_t_per_trip`. |

## Peta `site/`

Geometri peta fiktif batubara dipakai ulang (basemap tetap file bka, disajikan `/api/map/site/`). Nama diganti: Pit Utara = area
BLB (pit BLB12 barat, BLB10 tengah, ujung timur BLB09 utara dan BLB05 selatan), Pit Selatan = area TOFU (TF5 barat, TF9 timur),
Disposal Timur = Disposal BLB, Disposal Barat = Disposal TOFU, ROM = stockpile ore (TOS). Simpul dan ruas bka
tetap ada (id dipakai simulator), ditambah jalan lantai pit (`PF*`, `PS*`), akses front per loader (`LP_<loader>`),
dan akses dump (`DZ*`). `site-layout.geojson` berisi 6 polygon pit asli (`PIT-<pit>`) untuk deteksi pit di
dispatch; peta di browser memakai file profil wbn lewat `/api/map/layout` dan `/api/map/site/<file>` (sejak 21 Des).
File yang tidak ada di `site/` (basemap, kontur, patok KM) jatuh ke file bka.

`site/name-map.json` dipakai impor histori (Fase 5) untuk memetakan setiap baris produksi ke peta:

```text
{ pit: { <pit asli, termasuk BLB5>: "PIT-<pit>" },
  loading: { by_pit: { <pit>: <geofence area muat> }, by_loader: { <EXC>: <geofence area muat> } },
  dump: { <nama dump asli>: <geofence area buang> },     // semua dump di production.json
  dump_rule: { <nama dump asli>: <alasan pemetaan> } }   // titik sendiri / nama mirip / gabung per area
```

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
| `ton` | number | trips x 35 (payload nominal, dipakai seed) |
| `ton_wbn` | number | trips x 32,5 (kolom Ton (WBN) klien, cuma cek sumber) |
| `ton_raw` | number | kolom Ton asli (trips x 33,984) |
| `bcm` | number | ton / faktor, informasi saja (WASTE & QUARRY 2,11, LIM & LAM 1,64, SAP 1,86, TOPSOIL 1,4) |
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
| `split` | bool | true kalau unit punya lebih dari 1 baris di shift itu (ADT 117/118/126) |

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
