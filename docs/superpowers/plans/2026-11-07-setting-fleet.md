# Setting fleet + Cari pengganti: rencana implementasi

> Diubah 8 Nov: truk breakdown keluar dari MF dan Cari pengganti juga untuk excavator, lihat `../specs/2026-11-08-breakdown-replacement-design.md`.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dispatcher membuat dan mengubah fleet dari tab Setting fleet di Dispatch (rute dan angka perencanaan dihitung otomatis), mencari pengganti truk breakdown satu klik, dan worker, simulator, tablet, serta laporan langsung mengikuti fleet dari database tanpa restart.

**Architecture:** Rumus perencanaan, validasi editor, dan urutan kandidat pengganti murni di `packages/domain` (dipakai server dan klien). SQL fleet bersama di `packages/db/src/repo/fleets.ts` dipakai web (simpan), simulator (baca saja, koneksi read-only), dan Demo reset. Modul web `fleets` dan `replacements` mengumumkan perubahan lewat `evt:ops fleet_changed`, `cmd:sim fleets_changed`, dan `site_changed { kind: 'fleets' }`; truk tetap dipindah lewat perintah `assign_fleet` biasa. Simulator menerima data fleet lewat seam `FleetWorldData` (DB di produksi, file di tes dan `sim-check`) dan meng-upsert runtime fleet tanpa membuat truk melompat.

**Tech Stack:** TypeScript strict, Next.js App Router + React 19, Zod, `postgres` raw SQL + PostGIS, dbmate, ioredis, MapLibre GL v5, TanStack Query, Vitest, Playwright, Biome.

**Spec:** `docs/superpowers/specs/2026-11-07-setting-fleet-design.md` (baca dulu; keputusannya final, jangan dibuka ulang).

## Global Constraints

- Lapisan backend: route -> controller (Zod + `requireAccess`) -> service (logika, transaksi, publish) -> repository (SQL). SQL yang juga dipakai simulator dan Demo reset ada di `packages/db/src/repo/fleets.ts`; service web memanggilnya dengan `tx as unknown as Db` (pola `tablet.service.ts:148`).
- Semua endpoint fleet dan pengganti memakai kunci akses `dispatch`.
- Migration baru `infra/db/migrations/20261108060000_fleet_setting.sql` (`-- migrate:up` / `-- migrate:down`); jangan edit migration lama. Migration fitur sebelumnya (`20261108010000` sampai `20261108050000`) sudah ada saat rencana ini dijalankan.
- Kode fleet `^F\d{1,3}$`, fleet baru `F{n}` (n = angka terbesar + 1). Rute fleet `R-{fleetId}-HAUL` / `R-{fleetId}-RETURN` dengan `kind` `haul` / `return`. Kanal broadcast fleet `broadcast:{fleetId}`.
- Satu titik muat + satu titik buang per fleet. Titik muat = geofence `loading` aktif dengan `loader_unit_id` = alat muat. Simpul jalan titik muat/buang = `geofence.node_id`.
- Rumus perencanaan = `tools/master/generate_master.py:430-499`: `EFF_SPEED = 0.86`, `JOB_EFF = 0.83` (sudah di `match-factor.ts`), `PLAN_HOURS = 9.5`, waktu muat `(passes x cycle_s + 35) / 60`, waktu buang `(dump_s + 25) / 60`. Rute dan kalibrasi dihitung ulang dan disimpan cuma kalau alat muat, titik muat, atau titik buang berubah.
- Worker tidak diubah cara menghitung truk di MF dan saran dispatch (SCN-05 tetap DT-208 + DT-209, +99 BCM/jam).
- Simulator cuma membaca DB (koneksi `readOnly`) dan tidak pernah menulis; tetap jalan dari file kalau `DATABASE_URL` kosong atau DB tidak bisa dihubungi saat start. `data/master/fleets.json` + `data/site/routes.json` tetap sumber seed dan Demo reset.
- Nama channel/key Redis cuma dari `packages/shared/src/channels.ts` (fitur ini tidak menambah key).
- Teks UI dan pesan error lewat `tr()` + `apps/web/src/lib/i18n/en.ts` (`i18n.test.ts` hijau). Tanpa em dash (U+2014) dan en dash (U+2013), tanpa titik tengah sebagai pemisah meta, tanpa panah di teks tombol.
- Warna cuma token (tanpa hex di komponen, tanpa `backdrop-blur`), status selalu ikon/label + warna, angka lewat helper `packages/domain` + `tabular-nums`, tiap tampilan data punya state memuat/kosong/error.
- Bergantung pada fitur yang sudah mendarat: Material (`model_payload`, `material.is_active`, helper `nominalPayload`, `site_changed { kind: 'materials' }`), Arahan penugasan (`fleet.updated_by`, `fleet_assignment.acknowledged_at`, simulator tidak menyalakan/menggerakkan unit bertablet sendiri), Hak akses (`requireAccess` dari DB), Kehadiran (`operator_session.source`), Shift selesai (unit `held`). Nomor baris di rencana ini dari snapshot 7 Nov sebelum fitur-fitur itu; cari lewat nama fungsi.
- Stack worktree: Postgres `localhost:5434`, Redis `localhost:6381`, web `http://localhost:3400`. Tes integrasi DB diawali `DATABASE_URL=postgres://fms:fms_dev_pw@localhost:5434/fms` (samakan user/password dengan `.env` worktree), memakai `withRollback` dan pola skip CI `packages/db/src/repo/sessions.test.ts:18-19`. E2E: `BASE_URL=http://localhost:3400 pnpm e2e`.
- Shell (implementer dan subagent): baca/cari pakai Read/Grep/Glob, bukan rangkaian `cat`/`grep`; satu perintah sederhana per panggilan Bash, tanpa `$(...)`, backtick, loop, atau subshell; ubah file pakai Edit/Write; jangan `rm -rf`.
- Commit: conventional commits bahasa Inggris singkat, tanpa baris atribusi Claude apa pun. Jangan ikut commit `CLAUDE.md`, `docs/10-migration-plan.md`, `docs/migration/`.
- Cek tiap task sebelum commit: `pnpm typecheck && pnpm lint && pnpm test` hijau.

## Review Focus

1. Dua fleet aktif memakai excavator atau area muat yang sama (aktifkan F5 saat fleet baru memakai EX-05, atau dua dispatcher menyimpan bersamaan): DB menolak lewat index unik parsial, API membalas 409 dengan pesan jelas, simulator memuat truk di fleet yang aktif. Tes di Task 4, 6, 9.
2. Titik buang fleet aktif diubah saat truknya bermuatan di jalan: truk buang dulu di titik lama, lalu memakai rute baru, posisi tidak pernah melompat. Tes di Task 6.
3. Demo reset setelah dispatcher mengubah F2 dan memberi fleet baru nama fleet bawaan: F1 sampai F5 kembali persis seed, fleet buatan nonaktif dan diberi akhiran kode, reset tidak gagal karena nama unik. Tes di Task 4 dan 11.
4. Titik buang tidak terjangkau (tanpa simpul, simpul sama dengan titik muat, atau tidak tersambung di graf): editor menahan Simpan dengan pesan per field, server membalas 400/422 tanpa meninggalkan fleet atau rute setengah jadi. Tes di Task 2 dan 9.
5. Tugaskan pengganti ditekan dua kali atau oleh dua dispatcher: cuma satu truk rusak dikeluarkan dan satu perintah berlaku, permintaan kedua 409. Tes di Task 10.

---

### Task 1: Rumus perencanaan fleet (domain)

**Files:**
- Create: `packages/shared/src/fleet-world.ts` (tipe `FleetCalibration`), `packages/domain/src/fleet-plan.ts`, `packages/domain/src/fleet-plan.test.ts`
- Modify: `packages/shared/src/index.ts`, `packages/domain/src/index.ts` (export)

**Interfaces:**
- Produces:
  - `type FleetCalibration` (shared): key snake_case persis `fleets.json > calibration`: `truck_model, trucks, passes_per_truck, haul_km, load_min, haul_loaded_min, dump_min, return_empty_min, cycle_time_min_no_queue, match_factor, queue_min_per_cycle_est, loader_hang_min_per_truck_cycle_est, productivity_per_hour, unit, per_shift_est, ritase_per_truck_per_shift, fuel_ratio_est (number | null), note`.
  - `EFF_SPEED = 0.86`, `PLAN_HOURS = 9.5`
  - `type TruckSpeedSpec = { loaded_flat; loaded_up8; empty_flat; empty_up8; down_loaded_max; down_empty_max }` (bentuk `equipment-models.json > speed`)
  - `type PlanStep = { lengthM: number; speedLimitKmh: number; gradePct: number }` (grade searah perjalanan)
  - `planSteps(g: RoadGraph, refs: readonly EdgeRef[]): PlanStep[]` (pakai `length_m` edge, bukan panjang proyeksi; grade dibalik untuk `reverse`)
  - `planSpeedKmh(s: TruckSpeedSpec, gradePct: number, loaded: boolean): number`, `travelMinutes(steps: readonly PlanStep[], s: TruckSpeedSpec, loaded: boolean): number`
  - `type FleetCycleBase = { passes; loadMin; haulLoadedMin; dumpMin; returnEmptyMin; cycleMinNoQueue; haulKm }`
  - `fleetCycleBase(p: { passes: number; loaderCycleS: number; truckDumpS: number; speeds: TruckSpeedSpec; haul: readonly PlanStep[]; ret: readonly PlanStep[] }): FleetCycleBase`
  - `type FleetPlanFigures = { trucks; mf; productivityPerHour; perShiftEst; ritasePerTruckPerShift; queueMin; hangMin; fuelRatioEst: number | null }`
  - `fleetPlanFigures(base: Pick<FleetCycleBase, 'loadMin' | 'cycleMinNoQueue'>, p: { trucks: number; payload: number; truckWorkingLph: number; loaderWorkingLph: number; hours?: number }): FleetPlanFigures`
  - `roundTo(x: number, digits: number): number`
  - `toCalibration(base: FleetCycleBase, plan: FleetPlanFigures, meta: { truckModel: string; unitLabel: string; note: string }): FleetCalibration`
  - `dominantTruckModel(truckModels: readonly string[], loaderPasses: Record<string, number>, payloads: Record<string, Record<string, number>>, material: string): string | null`

- [ ] **Step 1: Tulis tes gagal** `fleet-plan.test.ts` (baca file data seperti `graph.test.ts`: `road-network.geojson`, `road-nodes.geojson`, `routes.json`, `data/master/fleets.json`, `equipment-models.json`, `units.json`):
  - `kalibrasi F1 sampai F4 sama dengan fleets.json`: model truk = `calibration.truck_model`, loader = model unit `loader_id`, langkah dari `planSteps(g, edges)` rute haul/return di `routes.json`, `trucks = initial_trucks.length`, payload `equipment-models > payload[material]`. Bandingkan `toCalibration(...)` dengan file: `haul_km` sama persis; menit-menit, `queue_min_per_cycle_est`, `loader_hang_min_per_truck_cycle_est`, `ritase_per_truck_per_shift` selisih <= 0,1; `match_factor`, `fuel_ratio_est` <= 0,01; `productivity_per_hour` <= 1; `per_shift_est` <= 10. (Port Python generator ke data sekarang sudah dicek: F1 sampai F4 identik setelah pembulatan.)
  - `F5 tanpa truk`: `match_factor 0`, `productivity_per_hour 0`, `fuel_ratio_est null`, `ritase_per_truck_per_shift 0`, `cycle_time_min_no_queue` 23,4 (<= 0,1).
  - `rute otomatis = rute bawaan`: `g.shortestEdges(from_node, to_node)` sama persis dengan `edges` 10 rute fleet di `routes.json`.
  - `dominantTruckModel`: tanpa truk, PC850-8 + COAL -> `FMX440-8x4`; + OB -> `HD465-7R`; `['HD785-7','HD465-7R','HD465-7R']` + PC1250-8 + OB -> `HD465-7R`; tidak ada yang cocok -> `null`.
  - `planSpeedKmh` di tanjakan 20% tidak di bawah 8; `travelMinutes([], ...)` = 0.
- [ ] **Step 2:** `pnpm vitest run packages/domain/src/fleet-plan.test.ts` -> FAIL (modul belum ada).
- [ ] **Step 3: Implementasi** port 1:1 `speed_for`, `travel_min`, dan blok kalibrasi `generate_master.py:435-499`. Yang tidak ditentukan tes:
  - `roundTo(x, d)` = `Number(x.toFixed(d))` untuk `d >= 0`, `Math.round(x / 10 ** -d) * 10 ** -d` untuk `d < 0` (sama dengan `round()` Python kecuali nilai tepat setengah).
  - MF, produktivitas, antri pakai `matchFactor`, `productivityPerHour`, `queueMinPerCycle` (`match-factor.ts`). `hangMin = max(0, CT - truk x waktu muat)` (rumus generator, **bukan** `loaderHangMinPerCycle`). Ritase = produktivitas / payload / truk x jam. `fuel_lph = truk x truckWorkingLph + loaderWorkingLph x (truk > 0 ? 0,55 + 0,45 x min(MF, 1) : 0,2)`; fuel ratio null kalau produktivitas 0.
  - `fleetPlanFigures` memakai base tanpa pembulatan; `toCalibration` yang membulatkan (menit 1 desimal, MF 2, produktivitas 0, per shift ke puluhan, ritase 1, fuel ratio 2, `haul_km` 2).
  - `dominantTruckModel`: model terbanyak di antara truk (seri: kode model terkecil); kalau kosong, key pertama `loaderPasses` (urutan JSON) yang punya payload material itu.
- [ ] **Step 4:** tes PASS + `pnpm typecheck`.
- [ ] **Step 5:** Commit `feat(domain): fleet planning figures from road graph`.

---

### Task 2: Validasi editor dan urutan kandidat pengganti (domain)

**Files:**
- Create: `packages/domain/src/fleet-draft.ts`, `packages/domain/src/fleet-draft.test.ts`, `packages/domain/src/replacement.ts`, `packages/domain/src/replacement.test.ts`
- Modify: `packages/domain/src/index.ts`

**Interfaces:**
- Consumes: `matchFactor`, `UnitStatus`.
- Produces:
  - `type FleetDraft = { name: string; loaderUnitId: string | null; materialCode: string | null; dumpGeofenceId: string | null; truckIds: string[]; isActive: boolean }`
  - `type FleetDraftContext = { editingId: string | null; fleets: { id; name; isActive; loaderUnitId; loadGeofenceId: string | null }[]; loaders: { unitId; passes: Record<string, number>; loadArea: { id; nodeId: string | null; isActive: boolean } | null }[]; dumps: { id; nodeId: string | null; materialCode: string | null; isActive: boolean }[]; materials: { code; isActive: boolean }[]; trucks: { unitId; modelId; fleetId: string | null; status: UnitStatus | null; payloads: Record<string, number> }[] }`
  - `type FleetIssueField = 'name' | 'loader' | 'material' | 'dump' | 'trucks'`
  - `type FleetIssueCode = 'name_required' | 'name_taken' | 'loader_required' | 'loader_in_use' | 'loader_no_load_area' | 'load_area_no_node' | 'material_required' | 'material_inactive' | 'dump_required' | 'dump_inactive' | 'dump_no_node' | 'dump_material_mismatch' | 'dump_same_as_load' | 'truck_model_incompatible' | 'truck_no_payload' | 'truck_unavailable' | 'trucks_need_active'`
  - `type FleetIssue = { field: FleetIssueField; code: FleetIssueCode; ref?: string; unitIds?: string[] }`
  - `validateFleetDraft(d: FleetDraft, ctx: FleetDraftContext): FleetIssue[]`
  - `truckFit(t: { modelId: string; payloads: Record<string, number> }, passes: Record<string, number>, material: string): 'ok' | 'model_incompatible' | 'no_payload'`
  - `type ReplacementFleet = { id; name; isActive; loaderUnitId; loaderPasses: Record<string, number>; materialCode; loadMin; cycleMinNoQueue; truckIds: string[] }`
  - `type ReplacementTruck = { unitId; modelId; fleetId: string | null; status: UnitStatus | null; payloads: Record<string, number>; etaMin: number | null; operatorName: string | null; location: string | null }`
  - `type ReplacementCandidate = ReplacementTruck & { group: 'standby' | 'other_fleet'; source: { fleetId: string; mfBefore: number; mfAfter: number; short: boolean } | null; targetMfAfter: number }`
  - `type UnavailableReason = 'model_incompatible' | 'no_payload' | 'breakdown' | 'offline' | 'maintenance'`
  - `type ReplacementPlan = { context: { mfWithout: number; enough: boolean; trucksWithout: number }; candidates: ReplacementCandidate[]; unavailable: { unitId: string; modelId: string; reason: UnavailableReason }[] }`
  - `planReplacement(p: { brokenUnitId: string; target: ReplacementFleet; fleets: readonly ReplacementFleet[]; trucks: readonly ReplacementTruck[] }): ReplacementPlan`

Aturan `validateFleetDraft` (keputusan yang tes tidak sepenuhnya kunci):
- `name_required`: nama trim < 3 karakter. `name_taken` (ref = nama): fleet lain (`id !== editingId`) dengan `lower(trim(nama))` sama.
- `loader_no_load_area`: loader tanpa `loadArea` aktif; `load_area_no_node`: area muat tanpa simpul; `loader_in_use` (ref = nama fleet): draft aktif dan fleet aktif lain memakai loader itu atau area muat yang sama.
- `dump_inactive`, `dump_no_node`, `dump_material_mismatch` (geofence punya material dan beda), `dump_same_as_load` (simpul buang = simpul muat).
- Truk terpilih: `truck_model_incompatible` / `truck_no_payload` (unitIds) dari `truckFit`; `truck_unavailable` (unitIds) untuk truk yang belum di fleet ini dan statusnya `breakdown`/`offline`/`maintenance` (truk yang sudah di fleet ini tidak dipermasalahkan); `trucks_need_active` kalau ada truk terpilih tapi draft nonaktif.

Aturan `planReplacement` (keputusan Claude di spec, dilonggarkan):
- Lewati truk rusak itu sendiri dan truk yang sudah di fleet target.
- Tidak bisa dipakai, urutan cek: `model_incompatible`, `no_payload` (material target), lalu status `breakdown`/`offline`/`maintenance`.
- Sisanya kandidat: `standby` kalau `fleetId` null, `other_fleet` kalau punya fleet. `source.mfBefore` = MF fleet asal dengan truknya sekarang, `mfAfter` = dikurangi satu, `short = mfAfter < 1`. `targetMfAfter` = MF target dengan jumlah `truckIds` target (truk rusak keluar, pengganti masuk).
- Urutan: standby dulu (ETA naik, null terakhir, lalu kode), lalu other_fleet (`mfBefore` turun, ETA naik, kode).
- `context.mfWithout` = MF target tanpa truk rusak, `enough = mfWithout >= 1`.
- MF selalu `matchFactor({ trucks, loadMin, cycleMinNoQueue })` dengan angka kalibrasi fleet (sama dengan papan dispatch dan worker).

- [ ] **Step 1: Tes gagal** `fleet-draft.test.ts` (konteks inline dari seed: F1 sampai F5 dengan F5 nonaktif, loader EX-01 sampai EX-05 dengan `passes` dari `equipment-models.json`, dump T1/T2/B1/ROM + `GF-DZ-X` tanpa simpul + `GF-DZ-LP5` bersimpul `LP05`):
  - draft EX-05 / COAL / `GF-DZ-ROM` / `[DT-305, DT-306]` aktif -> `[]`.
  - EX-02 untuk fleet baru aktif -> `loader_in_use` ref `Fleet EX-02`; EX-02 saat mengedit F2 -> tanpa isu; EX-05 saat F5 dibuat aktif di konteks -> `loader_in_use`.
  - dump `GF-DZ-X` -> `dump_no_node`; `GF-DZ-B1` (OB) + COAL -> `dump_material_mismatch`; `GF-DZ-LP5` untuk EX-05 -> `dump_same_as_load` (Review Focus 4).
  - DT-101 (HD785-7) untuk EX-05 -> `truck_model_incompatible`; DT-201 (HD465-7R, tanpa payload COAL) untuk EX-05/COAL -> `truck_no_payload`.
  - DT-306 status `breakdown` belum di fleet -> `truck_unavailable`; truk breakdown yang sudah di fleet yang diedit -> tanpa isu.
  - nama `fleet ex-01` -> `name_taken`; `ab` -> `name_required`; truk terpilih + nonaktif -> `trucks_need_active`.
- [ ] **Step 2: Tes gagal** `replacement.test.ts`: target F2 (9 truk termasuk DT-204, `loadMin 2.8`, `cycleMinNoQueue 18.7`, passes `{HD465-7R: 5, HD785-7: 8}`, OB), F1 (7 truk, 3.1 / 23.2), F4 (4 truk, 2.8 / 24.2):
  - `context.mfWithout` ~ 1,198 (`toBeCloseTo(1.198, 3)`), `enough` true.
  - kandidat berurutan `DT-299` (HD465 tanpa fleet, ETA 5), `DT-102` (F1, ETA 4), `DT-101` (F1, ETA 10), `DT-210` (F4); sumber F1 `mfBefore` ~ 0,935, `mfAfter` ~ 0,802, `short` true; `targetMfAfter` ~ 1,348.
  - `unavailable`: DT-305 (FMX) `model_incompatible`, DT-103 (F1, breakdown) `breakdown`, model fiktif dengan passes tapi tanpa payload OB `no_payload`; DT-204 dan DT-206 tidak muncul di mana pun.
  - target F3 (FMX) tanpa FMX bebas -> `candidates` kosong.
- [ ] **Step 3:** `pnpm vitest run packages/domain/src/fleet-draft.test.ts packages/domain/src/replacement.test.ts` -> FAIL.
- [ ] **Step 4:** Implementasi. Tes PASS + `pnpm typecheck`.
- [ ] **Step 5:** Commit `feat(domain): fleet draft validation and replacement ranking`.

---

### Task 3: Migration, kontrak bersama, kode fleet F{n}

**Files:**
- Create: `infra/db/migrations/20261108060000_fleet_setting.sql`, `packages/shared/src/events.test.ts`, `apps/web/src/server/modules/dispatch/dispatch.schema.test.ts`
- Modify: `packages/shared/src/fleet-world.ts`, `packages/shared/src/events.ts` (`simCommandSchema`), `packages/shared/src/ui-events.ts` (`site_changed`), `apps/web/src/server/modules/dispatch/dispatch.schema.ts:5`, `apps/web/src/server/modules/chat/chat.schema.ts:5,25`, `apps/web/src/lib/live/connector.tsx:117-121`

**Interfaces:**
- Produces:
  - Migration (keputusan skema, tulis persis):

```sql
-- migrate:up
-- Setting fleet: jejak pembuat, nama unik, satu excavator/area muat per fleet aktif, tautan pengganti breakdown.
ALTER TABLE fleet
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS created_by text REFERENCES app_user(id),
  ADD COLUMN IF NOT EXISTS updated_by text REFERENCES app_user(id);
CREATE UNIQUE INDEX fleet_name_key ON fleet (lower(btrim(name)));
CREATE UNIQUE INDEX fleet_active_loader_key ON fleet (loader_unit_id) WHERE is_active;
CREATE UNIQUE INDEX fleet_active_load_area_key ON fleet (load_geofence_id)
  WHERE is_active AND load_geofence_id IS NOT NULL;
ALTER TABLE fleet_assignment ADD COLUMN breakdown_id bigint REFERENCES breakdown(id);
CREATE INDEX fleet_assignment_breakdown_idx ON fleet_assignment (breakdown_id) WHERE breakdown_id IS NOT NULL;

-- migrate:down
DROP INDEX IF EXISTS fleet_assignment_breakdown_idx;
ALTER TABLE fleet_assignment DROP COLUMN IF EXISTS breakdown_id;
DROP INDEX IF EXISTS fleet_active_load_area_key;
DROP INDEX IF EXISTS fleet_active_loader_key;
DROP INDEX IF EXISTS fleet_name_key;
-- updated_by milik migration assignment_ack, dibiarkan
ALTER TABLE fleet DROP COLUMN IF EXISTS created_by, DROP COLUMN IF EXISTS created_at;
```

- `type FleetRouteDef = { id: string; fromNode: string; toNode: string; edges: { edge: string; dir: 'forward' | 'reverse' }[]; lengthM: number }`
- `type SimFleetDef = { id; name; loaderId; material; active: boolean; loadGeofenceId: string | null; dumpGeofenceId: string | null; loadNode: string; dumpNode: string; haul: FleetRouteDef; ret: FleetRouteDef; calibration: FleetCalibration }`
- `type FleetWorldData = { fleets: SimFleetDef[]; assignments: Record<string, string | null>; payloads: Record<string, Record<string, number>> }` (assignments: dump truck -> fleet assignment terbuka; payloads: model -> material -> payload)
- `simCommandSchema` + `{ cmd: 'fleets_changed' }` (simulator memuat ulang fleet dari DB).
- `site_changed.kind` + `'fleets'`; connector meng-invalidate `['fleets']`, `['fleet-setting']`, `['dispatch']`, `['breakdowns']`, `['replacements']`; `materials` dan `geofence` ikut meng-invalidate `['fleet-setting']`.
- `fleetIdSchema = /^F\d{1,3}$/` (ikut dipakai `routes.schema.ts:27`); chat `broadcast:(all|F\d{1,3})` dan target `^F\d{1,3}$`.

* [ ] **Step 1: Tes gagal:** `events.test.ts`: `simCommandSchema.parse({ cmd: 'fleets_changed' })` lolos. `dispatch.schema.test.ts`: `fleetIdSchema` terima `F6`, `F12`, `F123`, tolak `F`, `F1234`, `G1`; `conversationIdSchema` terima `broadcast:F12`; `broadcastSchema` terima target `F12`.
* [ ] **Step 2:** `pnpm vitest run packages/shared/src/events.test.ts apps/web/src/server/modules/dispatch/dispatch.schema.test.ts` -> FAIL.
* [ ] **Step 3:** Tulis migration, tipe, skema, connector.
* [ ] **Step 4:** Di stack worktree: `make migrate` sukses; `docker compose run --rm migrate rollback` lalu `make migrate` lagi, dua-duanya sukses; `make seed` tetap jalan.
* [ ] **Step 5:** Tes PASS + `pnpm typecheck`.
* [ ] **Step 6:** Commit `feat(db): fleet setting columns, active loader guards and fleet sim command`.

---

### Task 4: Repository fleet bersama (packages/db)

**Files:**
- Create: `packages/db/src/repo/fleets.ts`, `packages/db/src/repo/fleets.test.ts`
- Modify: `packages/db/src/index.ts`, `packages/db/src/seed/master.ts:240-253` (pakai `rebuildRouteGeom`), `packages/db/src/test-db.ts` (`asRootDb`), `packages/db/src/client.ts` + `client.test.ts` (opsi `readOnly`)

**Interfaces:**
- Consumes: tipe Task 1 dan 3; `FleetMaster`, `RouteMaster` (`@fms/shared/master`).
- Produces (semua menerima `sql: Db`):
  - `loadFleetWorld(sql): Promise<FleetWorldData>`: fleet yang punya rute haul + return; `loadNode = coalesce(node_id geofence muat, haul.from_node)`, `dumpNode = coalesce(node_id geofence buang, haul.to_node)`; assignments dari `fleet_assignment` terbuka unit `dump_truck`; payloads dari `loadModelPayloads(sql)` (repo Material) jadi `Record` model -> material.
  - `type FleetRecord = { id; name; loaderUnitId; materialCode; loadGeofenceId; dumpGeofenceId; haulRouteId; returnRouteId; isActive; calibration: FleetCalibration; createdAt: Date; createdBy: string | null; updatedAt: Date; updatedBy: string | null }`, `getFleet(sql, id): Promise<FleetRecord | null>`
  - `nextFleetId(sql): Promise<string>`: `pg_advisory_xact_lock(hashtext('fleet_id'))` lalu `F{max+1}`; hanya di dalam transaksi.
  - `type FleetRouteWrite = { id; name; kind: 'haul' | 'return'; fleetId; fromNode; toNode; nodeIds: string[]; edges: FleetRouteDef['edges']; lengthM: number; coordinates: [number, number][] }`; `upsertFleetRoute(sql, r, actor: string | null): Promise<void>` (`ON CONFLICT (id) DO UPDATE`, geom dari `coordinates` seperti `routes.repository.ts:66-70`).
  - `type FleetWrite = { id; name; loaderUnitId; materialCode; loadGeofenceId; dumpGeofenceId; isActive; calibration: FleetCalibration; actor: string | null; at: Date }`; `insertFleet(sql, f): Promise<void>` (rute `R-{id}-HAUL/RETURN`, kolom created/updated diisi `at`/`actor`, + `conversation` `broadcast:{id}` kind broadcast judul = nama); `updateFleet(sql, id, patch: Partial<Omit<FleetWrite, 'id' | 'actor' | 'at'>> & { actor: string; at: Date }): Promise<void>` (judul broadcast ikut nama).
  - `type FleetUsage = { openTrucks: number; cycles: number; assignments: number; orders: number; suggestions: number; messages: number }`; `fleetUsage(sql, id): Promise<FleetUsage>` (orders = `dispatch_order` dengan `fleet_id` itu atau `route_id` rute fleet itu; messages = pesan di `broadcast:{id}`).
  - `deleteFleet(sql, id): Promise<void>`: fleet, rute `R-{id}-*`, `conversation broadcast:{id}` (FK `route.fleet_id` deferrable, hapus fleet dulu).
  - `rebuildRouteGeom(sql, routeIds?: string[]): Promise<number>`: SQL `seed/master.ts:240-250` dipindah ke sini, kembalikan jumlah rute yang gagal jadi LineString (seed tetap melempar error kalau > 0).
  - `restoreSeedFleets(sql, p: { fleets: FleetMaster[]; routes: RouteMaster[]; loadAreas: { id: string; materialCode: string | null; loaderUnitId: string | null }[]; actor: string; at: Date }): Promise<{ deactivated: string[]; renamed: string[] }>`
  - `asRootDb(tx: Db): Db` (test-db): Proxy di atas koneksi transaksi tes supaya kode yang memanggil `db().begin(fn)` tetap jalan:

```ts
export function asRootDb(tx: Db): Db {
  return new Proxy(tx, {
    get: (t, k, r) =>
      k === 'begin'
        ? (fn: (s: Db) => unknown) => (t as unknown as DbTx).savepoint(fn as never)
        : Reflect.get(t, k, r),
  }) as Db
}
```

- `CreateDbOptions.readOnly?: boolean` -> `connection.default_transaction_read_only = 'on'`.

Urutan `restoreSeedFleets` (penting karena index unik parsial dan nama unik):
1. `UPDATE fleet SET is_active = false` untuk semua fleet; catat yang tadinya aktif dan bukan seed (`deactivated`).
2. Fleet bukan seed yang `lower(btrim(name))` sama dengan nama fleet seed: `name = name || ' (' || id || ')'` (`renamed`).
3. Upsert rute fleet seed (`routes` dengan `fleet` tidak null) lalu `rebuildRouteGeom(sql, ids)`.
4. Upsert fleet seed (`ON CONFLICT (id) DO UPDATE` nama, loader, material, area muat/buang, rute, `is_active`, `calibration`, `updated_at = at`, `updated_by = actor`).
5. `UPDATE geofence SET material_code, loader_unit_id, updated_at` untuk tiap `loadAreas`.
6. Upsert `conversation broadcast:{id}` seed dengan judul nama seed.

- [ ] **Step 1: Tes gagal** `fleets.test.ts` (DB lokal ter-seed, semua di `withRollback`):
  - `loadFleetWorld`: F1 sampai F5 ada; F1 `loadNode 'LP01'`, `dumpNode 'DP_T1'`, `haul.edges` sama dengan `routes.json` R-F1-HAUL; `assignments['DT-101'] = 'F1'`, `assignments['DT-305'] = null`; `payloads['HD785-7'].OB = 40`; F5 `active` false.
  - `nextFleetId` -> `F6`; `insertFleet` F6 (EX-05, COAL, GF-LZ-05, GF-DZ-ROM, nonaktif) + dua `upsertFleetRoute` -> `nextFleetId` jadi `F7`; rute `GeometryType(geom) = 'LINESTRING'`; `conversation broadcast:F6` ada; `loadFleetWorld` memuat F6 dengan `dumpNode 'ROM'`.
  - Index unik (Review Focus 1): fleet aktif kedua ber-loader `EX-01` dengan area muat null -> error `constraint_name = 'fleet_active_loader_key'`; fleet aktif kedua ber-loader `EX-05` dengan area muat `GF-LZ-01` -> `fleet_active_load_area_key`; nama `fleet ex-01` -> `fleet_name_key`.
  - `fleetUsage('F1')`: `cycles > 0`, `openTrucks 7`; F6 baru: semua 0. `deleteFleet('F6')` menghapus fleet, dua rute, dan conversation.
  - `restoreSeedFleets` (Review Focus 3): ubah F2 (nama `Fleet Barat`, dump `GF-DZ-T2`, calibration `{}`, edges R-F2-HAUL kosong), buat F6 aktif EX-05 bernama `Fleet EX-02`, ubah material GF-LZ-05 jadi `OB`; jalankan -> F2 sama dengan `fleets.json` (nama, dump, calibration deep equal), R-F2-HAUL edges = `routes.json`, F6 nonaktif dan bernama `Fleet EX-02 (F6)`, hasil `{ deactivated: ['F6'], renamed: ['F6'] }`, GF-LZ-05 `COAL`.
  - `rebuildRouteGeom` -> 0.
  - `asRootDb(tx).begin(...)` menjalankan query di savepoint.
  - `client.test.ts`: `createDb(url, { max: 1, readOnly: true })` lalu `INSERT` -> error kode `25006`.
- [ ] **Step 2:** `DATABASE_URL=... pnpm vitest run packages/db/src/repo/fleets.test.ts packages/db/src/client.test.ts` -> FAIL.
- [ ] **Step 3:** Implementasi + seed memakai `rebuildRouteGeom`.
- [ ] **Step 4:** Tes PASS; `make seed` di stack worktree sukses (geom rute tetap utuh).
- [ ] **Step 5:** Commit `feat(db): shared fleet repository for setting, simulator and reset`.

---

### Task 5: Geofence muat/buang otomatis dapat simpul jalan

**Files:**
- Modify: `packages/db/src/repo/site-geo.ts` (`NODE_SNAP_MAX_M = 20`, `fillGeofenceNode`), `apps/web/src/server/modules/geofences/geofences.service.ts:31-61`, `apps/web/src/server/modules/geofences/geofences.controller.ts:19-29` (`nodeId` di `properties`), `apps/web/src/components/geofences/geofence-form.tsx`, `apps/web/src/lib/i18n/en.ts`
- Test: Create `packages/db/src/repo/site-geo.test.ts`

**Interfaces:**
- Produces: `fillGeofenceNode(sql: Db, geofenceId: string): Promise<string | null>`. Cuma tipe `loading`/`dumping`. Kandidat: simpul di dalam polygon atau <= `NODE_SNAP_MAX_M` m darinya (geography). Urutan: di dalam dulu, lalu jenis cocok (`dump_point` untuk dumping, `loading_point` untuk loading), lalu jarak ke polygon, lalu jarak ke centroid. Tidak ada kandidat -> `node_id = NULL`. Batas 20 m karena worker baru mencatat buang kalau truk di dalam polygon dan <= 32 m dari simpul (`interpreter.ts:81, 259-260`).

- [ ] **Step 1: Tes gagal** `site-geo.test.ts` (`withRollback`, geofence uji dibuat dengan `ST_Multi(ST_Buffer(road_node.geom::geography, r)::geometry)`):
  - buffer 60 m di `DP_T2`, tipe dumping -> `'DP_T2'`; buffer 60 m di `LP05`, tipe loading -> `'LP05'`.
  - buffer 30 m di titik `(116.81, -0.649)` -> `null` dan kolom `node_id` null.
  - tipe `restricted` -> `null`, `node_id` tidak diubah.
- [ ] **Step 2:** FAIL. **Step 3:** Implementasi. Service: `create` memanggil setelah `repo.insert`; `update` memanggil kalau `geometry` atau `type` berubah; keduanya di transaksi yang sama, `announce` tetap (worker memuat ulang geofence dan titik buang, Task 8). Form geofence tipe loading/dumping yang sudah tersimpan menampilkan `Terhubung ke jalan di {0}` atau peringatan (ikon + teks) `Belum terhubung ke jalan. Perluas area sampai mencakup simpul jalan tempat truk berhenti.`
- [ ] **Step 4:** Tes PASS + `pnpm typecheck` + `i18n.test.ts`.
- [ ] **Step 5:** Commit `feat(geofences): snap loading and dumping areas to the nearest road node`.

---

### Task 6: Simulator: fleet dari data yang disuntikkan

**Files:**
- Create: `apps/simulator/src/fleet-files.ts`
- Modify: `apps/simulator/src/world.ts`, `apps/simulator/src/engine.ts` (`setupFleets` 164-190, `setupUnits` 196-269, `placeInitial` 288-301, `nominalPayload` 340-345, `updateTruck` `to_loader`/`queue_load` 780-821, `updateLoader` 965-975, `loadFactor` 1136, `assign_fleet` 1245-1274, `reset` 1618-1647, `snapshot`/`restore` 1662-1711), `apps/simulator/src/check.ts` (field `SimFleetDef`), `apps/simulator/src/engine.test.ts`

**Interfaces:**
- Consumes: `FleetWorldData`, `SimFleetDef` (Task 3).
- Produces:
  - `fleetWorldFromFiles(): FleetWorldData` (dari `fleets.json`, `routes.json`, `units.json` `fleet_id`, `equipment-models.json` `payload`).
  - `loadWorld(fleetData: FleetWorldData = fleetWorldFromFiles()): World`. `World.fleets: SimFleetDef[]`, `World.assignments: Record<string, string | null>`, `World.payload(modelId: string, material: string): number` (data -> payload JSON model -> payload pertama -> 20), `World.setFleetData(d: FleetWorldData): void` (ganti fleet/assignment/payload, rute fleet ditimpa di peta `routes`, cache path rute yang definisinya berubah dibuang; rute non-fleet dari `routes.json` tetap).
  - `SimEngine.applyFleetData(d: FleetWorldData): void` = `world.setFleetData(d)` + `syncFleets()`. Constructor memanggil `syncFleets()` (pengganti `setupFleets`).
  - `SimEngine.fleetOfLoader(unitId: string): FleetRt | undefined`: fleet aktif dulu, alias tidak ikut.
  - `FleetRt.master: FleetMaster` diganti `FleetRt.def: SimFleetDef`.

Algoritma `syncFleets()` (tidak ditentukan tes):
1. Tiap def: `haul = world.path(def.haul.id)`, `ret = world.path(def.ret.id)`. Runtime belum ada: buat seperti `setupFleets` sekarang. Simpul buang baru dapat `DumpRt` kapasitas `node === 'ROM' ? 1 : 2`.
2. Runtime ada dan jalurnya berubah (objek path haul/ret beda, `loadNode`, `dumpNode`, atau `loaderId` beda): salin runtime lama ke `${id}~prev`; truk `fleetId === id` yang `loaded` atau `phase === 'loading'` -> `fleetId = '${id}~prev'`, `pendingFleetId = pendingFleetId ?? id` (pola `pendingFleetId` di case `dump`, `engine.ts:883-886`, yang menyelesaikan siklus di jalur lama). Perbarui runtime di tempat; `queue`/`loading` dikosongkan kalau `loadNode` atau `loaderId` berubah; `loaderPos` = `anchor` excavator kalau loader sama dan anchor <= 50 m dari `loadNode`, selain itu dihitung ulang.
3. Runtime ada, jalur sama: perbarui def, nama, material, `active`.
4. Hapus runtime yang tidak ada di data dan alias `~prev` yang tidak lagi dirujuk `fleetId`/`pendingFleetId` unit mana pun.
5. Cuma excavator yang **di sinkron ini** baru jadi alat muat fleet aktif (fleet baru aktif, fleet berubah nonaktif ke aktif, atau loader fleet aktif berganti), sedang `standby`, dan bukan `operatorHeld(u)` (helper Arahan penugasan: tablet atau held): bangunkan seperti `fleet_active` (`engine.ts:1322-1326`). Excavator yang standby karena skenario (S08 peledakan, hujan) tidak ikut dibangunkan.

Perubahan perilaku lain (tiap baris satu keputusan):
- `setupUnits`/`reset`: fleet dump truck dari `world.assignments[id] ?? null` (fallback `m.fleet_id` kalau unit tidak ada di data).
- `nominalPayload`: `world.payload(modelId, f.def.material)`.
- `placeInitial`, `updateLoader`, `loadFactor`, `reset`: cari loader lewat `fleetOfLoader`. `updateLoader` tanpa fleet sama sekali -> standby S06 seperti fleet nonaktif (pengecualian `operatorHeld` dari Arahan tetap berlaku).
- `to_loader` dan `queue_load`: kalau `u.path.toNode !== f.loadNode` dan bukan `operatorHeld(u)` -> `leaveQueues` + `routeToLoader` (truk bertablet menunggu perintah penyegaran diterima).
- `assign_fleet` untuk unit `phase === 'breakdown'`: cuma pembukuan (`loaded` -> `pendingFleetId`, kosong -> `leaveQueues` + `fleetId`), tanpa rute dan tanpa ubah status.
- `snapshot` melewati alias; `restore` tidak menimpa `active` (data DB yang benar), unit dengan `fleetId` alias dipetakan ke `pendingFleetId ?? id tanpa akhiran`.
- SCN-01 tetap memakai F2 (`engine.ts:1364-1405`); Demo reset mengembalikan F2 sebelum demo.

- [ ] **Step 0:** Catat keluaran `make sim-check` sebelum perubahan (simpan di scratchpad) untuk dibandingkan di Step 5.
- [ ] **Step 1: Tes gagal** di `engine.test.ts` (fixture dari `fleetWorldFromFiles()`; helper `withF6(d)` menambah F6 = salinan def F5 dengan id `F6`, aktif, rute `R-F6-HAUL/RETURN` ber-edges F5, assignments DT-305/306 -> `F6`):
  - `fleet baru dari data dijalankan`: 3 jam shift DS 5 Nov, interpreter mencatat >= 3 ritase valid untuk DT-305 dan DT-306 dengan `loadGeofenceId 'GF-LZ-05'`, `dumpGeofenceId 'GF-DZ-ROM'`; ritase F5 0; EX-05 phase `work` (F5 nonaktif + F6 aktif memakai EX-05, Review Focus 1).
  - `fleet diubah saat truk bermuatan` (Review Focus 2): majukan sampai DT-101 phase `haul`; terapkan data dengan dump F1 = `GF-DZ-T2`/`DP_T2` (edges dari `world.graph.shortestEdges('LP01','DP_T2')` dan sebaliknya); DT-101 tetap menuju `DP_T1`, `fleetId 'F1~prev'`, `pendingFleetId 'F1'`; setelah buang `fleetId 'F1'` dan path berikutnya ke `LP01`; haul berikutnya `toNode 'DP_T2'`; dengan `advance(1)` per langkah, lompatan posisi DT-101 tidak pernah > 25 m.
  - `truk breakdown dikeluarkan dari fleet`: `breakdown` DT-204 lalu `assign_fleet` null -> 120 detik posisi berubah < 1 m, phase `breakdown`; setelah `repair`, dalam 40 menit DT-204 menuju `PARK`.
  - `applyFleetData data sama tidak mengubah apa pun`: dua engine seed sama, satu menerima `applyFleetData(fleetWorldFromFiles())` di detik 600; setelah 600 detik lagi posisi DT-201 sama (`toBeCloseTo` 6 desimal).
- [ ] **Step 2:** `pnpm vitest run apps/simulator/src/engine.test.ts` -> FAIL.
- [ ] **Step 3:** Implementasi.
- [ ] **Step 4:** Semua tes simulator PASS (termasuk `engine.test.ts:47-48` dan snapshot/restore).
- [ ] **Step 5:** `make sim-check` -> angka sama dengan Step 0 (data seed tidak berubah, perilaku tidak boleh berubah) dan tetap di kalibrasi PROGRESS (OB ~12.600 BCM, batubara ~2.080 ton).
- [ ] **Step 6:** Commit `feat(simulator): run fleets from injected fleet data`.

---

### Task 7: Simulator membaca fleet dari database

**Files:**
- Create: `apps/simulator/src/fleet-source.ts`, `apps/simulator/src/fleet-source.test.ts`
- Modify: `apps/simulator/src/main.ts` (start 57, tick 141-145, shutdown 38-50), `apps/simulator/src/config.ts` (`DATABASE_URL` opsional), `apps/simulator/package.json` (+ `"@fms/db": "workspace:*"`), `pnpm-lock.yaml` (lewat `pnpm install`), `docker-compose.yml` (simulator `depends_on: db: condition: service_healthy`)

**Interfaces:**
- Consumes: `loadFleetWorld` + `createDb({ readOnly: true })` (Task 4), `fleetWorldFromFiles`, `applyFleetData` (Task 6).
- Produces:
  - `type FleetSource = { kind: 'db' | 'files'; load(): Promise<FleetWorldData | null>; close(): Promise<void> }`
  - `createFleetSource(p: { databaseUrl: string | undefined; log: Logger }): FleetSource`: tanpa URL -> `files`; dengan URL -> pool `createDb(url, { max: 2, applicationName: 'fms-simulator', readOnly: true })`, `load()` menangkap error (log) dan mengembalikan null.
  - `loadInitialFleetData(src: FleetSource, log: Logger, opts?: { tries?: number; delayMs?: number }): Promise<FleetWorldData>`: coba DB 10 x 3 detik, lalu jatuh ke `fleetWorldFromFiles()` dengan log warn.
  - `main.ts`: `loadWorld(await loadInitialFleetData(...))`; perintah `fleets_changed` dan `reset` memanggil `await source.load()` lalu `eng.applyFleetData(d)` (null: log error, data lama dipakai) sebelum perintah berikutnya diproses; `reset` tetap menghapus `KEYS.simState` lalu `eng.command(c)`.

- [ ] **Step 1: Tes gagal** `fleet-source.test.ts` (DB sungguhan, pola skip `sessions.test.ts`):
  - `withRollback`: salin baris rute `R-F5-*` jadi `R-F6-*`, `insertFleet` F6 aktif (EX-05, GF-LZ-05, GF-DZ-ROM), F5 tetap nonaktif, assignment DT-305 ke F6; `loadWorld(await loadFleetWorld(sql))` + `new SimEngine(...)` -> runtime F6 `dumpNode 'ROM'`, `haul.toNode 'ROM'`; DT-305 `behavior 'truck'`, `fleetId 'F6'`.
  - `createFleetSource({ databaseUrl: undefined, log })` -> `kind 'files'`, `load()` berisi 5 fleet.
- [ ] **Step 2:** FAIL. **Step 3:** Implementasi + `pnpm install`.
- [ ] **Step 4:** Tes PASS; `pnpm --filter @fms/simulator build` sukses (bundle ikut `@fms/db`).
- [ ] **Step 5:** Restart simulator di stack worktree: log menyebut fleet dimuat dari database (5 fleet), Peta Live di `:3400` tetap bergerak.
- [ ] **Step 6:** Commit `feat(simulator): read fleets from the database`.

---

### Task 8: Worker memuat ulang fleet dan titik buang

**Files:**
- Create: `apps/worker/src/context.test.ts`
- Modify: `apps/worker/src/context.ts` (`Ctx`, 170-179, `reloadGeofences` 241-244), `apps/worker/src/dispatch.ts` (`reloadFleets` 117-122), `apps/worker/src/processor.ts` (case `fleet_changed` 633-635)

**Interfaces:**
- Produces:
  - `Ctx.nodePt: Map<string, XY>`, `Ctx.dumpPoints: Map<string, XY>` (Map yang sama diberikan ke `TelemetryInterpreter`).
  - `rebuildDumpPoints(ctx: Pick<Ctx, 'geofenceRows' | 'nodePt' | 'dumpPoints'>): void`: kosongkan lalu isi ulang Map yang sama dari geofence `dumping` bersimpul. Dipanggil `loadContext` dan `reloadGeofences`.
  - `Dispatch.reloadFleets()`: sinkron penuh dari DB, fleet yang dihapus keluar dari `ctx.fleets` (Map yang sama).
  - `fleet_changed`: `reloadFleets()` lalu `reloadGeofences()` (material area muat bisa berubah).

- [ ] **Step 1: Tes gagal** `context.test.ts`:
  - `rebuildDumpPoints`: baris `GF-DZ-T1` (`DP_T1`), `GF-DZ-X` (`DP_T2`), `GF-LZ-01` -> Map berisi T1 dan X saja, instance Map sama; setelah `nodeId` X jadi null dan dipanggil lagi -> X hilang.
  - `reloadFleets` (DB sungguhan, baca saja): `ctx.fleets` diisi `F99` palsu -> setelah reload tidak ada `F99`, ada F1 sampai F5 (`new Dispatch(ctx, sql, {} as DbWriter, () => {})`).
- [ ] **Step 2:** FAIL. **Step 3:** Implementasi. **Step 4:** PASS + `pnpm typecheck`.
- [ ] **Step 5:** Commit `fix(worker): reload fleets and dump points on fleet and geofence changes`.

---

### Task 9: API Setting fleet

**Files:**
- Create: `apps/web/src/server/modules/routes/road-graph.ts`, `apps/web/src/server/modules/fleets/{fleets.schema,fleets.repository,fleets.service,fleets.controller}.ts`, `apps/web/src/server/modules/fleets/fleets.service.test.ts`, `apps/web/src/server/test-live.ts`, `apps/web/src/lib/fleet-setting.ts`, `apps/web/src/app/api/fleets/setting/route.ts` (GET), `apps/web/src/app/api/fleets/preview/route.ts` (POST), `apps/web/src/app/api/fleets/[id]/route.ts` (PATCH, DELETE)
- Modify: `apps/web/src/app/api/fleets/route.ts` (+ POST), `apps/web/src/server/modules/routes/routes.service.ts:11-37` (pakai `roadGraph`), `apps/web/src/server/modules/dispatch/dispatch.service.ts` (`createOrder` 69-143, `approveSuggestion` 151, `setFleet` 164-179), `apps/web/src/server/modules/dispatch/dispatch.repository.ts` (`insertOrder(o, sql = db())`), `apps/web/src/lib/orders.ts` (`OrderLite.target`, `orderText`), `apps/web/src/components/tablet/tablet-app.tsx` (SSE `site_changed` kind `fleets` -> `refetch()`), `apps/web/src/lib/i18n/en.ts`

**Interfaces:**
- Consumes: Task 1, 2, 4 (`nextFleetId`, `insertFleet`, `updateFleet`, `upsertFleetRoute`, `fleetUsage`, `deleteFleet`, `getFleet`); dari fitur Material: `loadMaterials`, `loadModelPayloads` (`packages/db/src/repo/materials.ts`), `nominalPayload` dan `unitLabel` (`@fms/domain`); dari Arahan: `setFleetActive(id, active, { by, at })`. `TruckOption.payloads` cuma pasangan persis model + material (payload yang belum diisi = truk tidak cocok, sesuai spec Material).
- Produces:
  - `roadGraph(): Promise<RoadGraph>` (cache per proses, dipindah dari `routes.service.ts`); `routeBetween(g, from, to): { edges: EdgeRef[]; nodeIds: string[]; lengthM: number; coordinates: [number, number][] } | null` (`lengthM` = jumlah `length_m` edge dibulatkan 0,1; null kalau simpul tidak ada di graf atau tidak tersambung).
  - `lib/fleet-setting.ts` (tanpa `server-only`, dipakai server dan klien): tipe DTO di bawah + `fleetIssueText(issue: FleetIssue, names: { loaders?: Record<string, string>; fleets?: Record<string, string> }): string` (pesan `tr()` per kode: apa yang salah + saran tindakan, contoh `loader_in_use`: `tr('{0} sedang dipakai {1} yang aktif. Nonaktifkan {1} dulu atau pilih excavator lain.')`).
  - `type FleetSetting = { fleets: FleetCard[]; loaders: LoaderOption[]; dumps: DumpOption[]; trucks: TruckOption[]; materials: { code; name; unit; isActive }[] }`
    - `FleetCard = { id; name; isActive; loaderUnitId; loaderModel; materialCode; materialName; materialUnit; loadGeofenceId; loadName; dumpGeofenceId; dumpName; haulKm: number | null; truckIds: string[]; calibration: FleetCalibration; mfPlan: number; seed: boolean; deleteBlock: 'active' | 'seed' | 'used' | null; updatedAt: string; updatedByName: string | null }` (aktif dulu, lalu id; `mfPlan` = `matchFactor` truk sekarang + kalibrasi, 0 kalau nonaktif)
    - `LoaderOption = { unitId; modelId; passes: Record<string, number>; loadArea: { id; name; nodeId: string | null; isActive: boolean; materialCode: string | null } | null; usedBy: { id; name } | null }`
    - `DumpOption = { id; name; nodeId: string | null; materialCode: string | null; isActive: boolean }`
    - `TruckOption = { unitId; modelId; fleetId: string | null; fleetName: string | null; status: UnitStatus | null; payloads: Record<string, number> }`
  - `type FleetPreview = { routeChanged: boolean; haul: RouteGeo; ret: RouteGeo; base: FleetCycleBase; plan: FleetPlanFigures; truckModel: string; mixedModels: boolean }`, `RouteGeo = { edges; nodeIds; lengthM; geometry: { type: 'LineString'; coordinates: [number, number][] } }`
  - Zod: `fleetDraftSchema = z.object({ name: z.string().trim().min(3).max(60), loaderUnitId: z.string().regex(/^EX-\d{2}$/), materialCode: z.string().regex(/^[A-Z][A-Z0-9_]{1,9}$/), dumpGeofenceId: geofenceIdSchema, truckIds: z.array(unitIdSchema).max(20).default([]), isActive: z.boolean().default(true) })`; `updateFleetSchema = fleetDraftSchema.partial().extend({ confirmRouteChange: z.boolean().default(false) })` (minimal satu field); `previewFleetSchema = fleetDraftSchema.omit({ name: true, isActive: true }).extend({ fleetId: fleetIdSchema.optional() })`.
  - Endpoint (kunci `dispatch`): `GET /api/fleets/setting` -> `{ data: FleetSetting }`; `POST /api/fleets/preview` -> `{ data: FleetPreview }`; `POST /api/fleets` -> 201 `{ data: { id; orders: OrderLite[]; skipped: { unitId; reason }[] } }`; `PATCH /api/fleets/:id` -> 200 bentuk sama; `DELETE /api/fleets/:id` -> `{ data: { id } }`.
  - Error: 400 `FLEET_INVALID` (pesan isu pertama), 409 `FLEET_NAME_TAKEN` / `FLEET_LOADER_IN_USE` (juga dari `constraint_name` 23505: `fleet_name_key`, `fleet_active_loader_key`, `fleet_active_load_area_key`), 422 `NO_ROUTE`, 409 `FLEET_ROUTE_CONFIRM`, 409 `FLEET_IN_USE` (pesan sesuai `deleteBlock`: fleet aktif, fleet bawaan site, atau sudah punya riwayat ritase/perintah/penugasan; saran nonaktifkan).
  - `type CreateOrderOpts = { suggestionId?: number | null; refresh?: boolean; target?: Record<string, unknown> }`; `createOrder(input, actor, opts: CreateOrderOpts = {})` = `prepareOrder(input, actor, opts): Promise<PreparedOrder>` (semua cek yang ada sekarang + bentuk baris dan perintah sim) -> `insertOrder(p.row, sql = db())` -> `announceOrder(order: OrderLite, p: PreparedOrder): Promise<void>` (ops `order_created`, UI `order`, `cmd:sim order`). `refresh` melewati aturan "sudah di fleet itu" (hanya kalau `fleetId` = fleet truk) dan menyimpan `target.refresh = true`; `opts.target` digabung ke `target`. `approveSuggestion` memakai `{ suggestionId }`.
  - `liveSnapshotJson(over?: Record<string, Partial<UnitLive>>): string` (`server/test-live.ts`, khusus tes): semua unit `units.json` di koordinat simpul `initial.node`, `st 'operating'`, ditimpa `over`.
  - `setFleet` aktifkan: fleet aktif lain yang memakai loader atau area muat yang sama -> 409 `FLEET_LOADER_IN_USE` (`tr('{0} sedang dipakai {1} yang aktif. Nonaktifkan {1} dulu.')`), 23505 juga dipetakan ke 409.
  - `OrderLite.target` + `refresh?: boolean; replaces?: string; breakdownId?: number`; `orderText` `assign_fleet` refresh: `tr('Penugasan diperbarui: setelah dumping, ikuti rute baru {0}.')`, replaces: `tr('Gantikan {0}: setelah dumping, pindah ke {1}. Rute baru sudah di peta.')`.

Alur service (keputusan):
- Konteks validasi = `FleetDraftContext` dari repository + status live (`KEYS.liveSnapshot`). `validateFleetDraft` -> 400. Rute: `routeBetween(load, dump)` + `routeBetween(dump, load)`, null -> 422 tanpa menulis apa pun. Model truk = `dominantTruckModel`, payload dari `model_payload`, angka dari Task 1.
- Create (`db().begin`): `nextFleetId`, `upsertFleetRoute` x2, `insertFleet` (kalibrasi baru, note `Dihitung otomatis dari rute dan batas kecepatan (Setting fleet).`), material area muat diganti kalau beda, `audit_log` `fleet_create`. Sesudah commit: `publishOps fleet_changed`, `sendSim fleets_changed`, `publishUi site_changed { kind: 'fleets', id }` ke semua + kanal unit loader (tablet excavator ambil ulang state), `site_changed geofence` kalau material area muat berubah, lalu `assign_fleet` per truk (gagal per truk masuk `skipped`).
- Update: `routeChanged` = loader, area muat, atau titik buang beda dari yang tersimpan. Route + kalibrasi dihitung ulang dan disimpan cuma kalau `routeChanged`. Fleet aktif yang punya truk + `routeChanged` + `confirmRouteChange` false -> 409. Truk ditambah -> `assign_fleet` ke fleet ini; dikurangi -> `assign_fleet` null; truk tetap + `routeChanged` + aktif -> `assign_fleet` ke fleet yang sama dengan `refresh: true`. Nonaktif cuma kalau tidak ada truk (aturan `setFleet`). Publish seperti create (kanal loader lama dan baru).
- Preview: fleet yang ada + `routeChanged` false -> rute dari baris `route` tersimpan dan base dari kalibrasi tersimpan; selain itu dihitung segar. `plan` selalu dihitung live dengan jumlah truk draft.
- Delete: `deleteBlock` (aktif, id ada di `fleets.json`, atau `fleetUsage` > 0) -> 409; selain itu `deleteFleet` + audit, publish.

- [ ] **Step 1:** Pindahkan graf ke `road-graph.ts`; tes routes yang ada tetap hijau.
- [ ] **Step 2: Tes gagal** `fleets.service.test.ts` (DB sungguhan + `vi.mock('@/server/db', () => ({ db: () => asRootDb(current) }))`, Redis/ops di-mock seperti `shift-end.test.ts`; `redis().get(KEYS.liveSnapshot)` mengembalikan `liveSnapshotJson()` dari `server/test-live.ts`: semua unit `units.json` di simpul awalnya, status `operating` kecuali di-override):
  - `createFleet` EX-05 / COAL / GF-DZ-ROM / DT-305, DT-306 -> id `F6`; baris fleet + R-F6-HAUL (`from_node 'LP05'`, `to_node 'ROM'`, geom LineString) + R-F6-RETURN + `broadcast:F6` + audit; `publishOps fleet_changed`, `sendSim fleets_changed`; dua baris `dispatch_order` `assign_fleet` F6.
  - `previewFleet` sama -> `base.haulKm 3.59`, `truckModel 'FMX440-8x4'`, `routeChanged` true.
  - `updateFleet('F6', { truckIds: ['DT-305'] })` -> rute dan kalibrasi tidak berubah (deep equal), satu perintah `assign_fleet` null untuk DT-306, tanpa perintah refresh.
  - `updateFleet('F2', { dumpGeofenceId: 'GF-DZ-T2' })` -> 409 `FLEET_ROUTE_CONFIRM`; dengan `confirmRouteChange: true` -> R-F2-HAUL `to_node 'DP_T2'`, `calibration.haul_km` bukan 2,34, 9 perintah dengan `target.refresh` true.
  - EX-02 untuk fleet baru -> 400 `FLEET_INVALID`, pesan menyebut EX-02. Setelah F6 aktif ber-EX-05: `setFleet('F5', true, ...)` -> 409 dan F5 tetap nonaktif (Review Focus 1).
  - Titik buang pulau (Review Focus 4): sisipkan `road_node 'ZZ01'` tanpa ruas + geofence dumping COAL ber-`node_id 'ZZ01'` -> `createFleet` 422 `NO_ROUTE`, jumlah baris `fleet` dan `route` tidak berubah.
  - `deleteFleet`: F1 -> 409 (`used`), F5 -> 409 (`seed`), fleet nonaktif baru tanpa truk -> terhapus beserta rute dan conversation.
- [ ] **Step 3:** `DATABASE_URL=... pnpm vitest run apps/web/src/server/modules/fleets/fleets.service.test.ts` -> FAIL.
- [ ] **Step 4:** Implementasi (route handler pola `app/api/site/routes/[id]/route.ts`), kamus EN.
- [ ] **Step 5:** PASS + `pnpm typecheck && pnpm lint && pnpm test`.
- [ ] **Step 6:** Commit `feat(dispatch): fleet setting API with route and planning preview`.

---

### Task 10: API Cari pengganti + data kartu breakdown

**Files:**
- Create: `apps/web/src/server/modules/replacements/{replacements.schema,replacements.repository,replacements.service,replacements.controller}.ts`, `replacements.service.test.ts`, `apps/web/src/app/api/dispatch/replacements/route.ts` (GET), `apps/web/src/app/api/dispatch/replace/route.ts` (POST)
- Modify: `apps/web/src/lib/fleet-setting.ts` (tipe `ReplacementView`), `apps/web/src/server/modules/breakdowns/breakdowns.repository.ts` (`SELECT` 56-65, `BreakdownDto`), `apps/web/src/lib/i18n/en.ts`

**Interfaces:**
- Consumes: `planReplacement`, `travelMinutes`, `planSteps` (domain), `roadGraph`, `prepareOrder`/`insertOrder`/`announceOrder`, `liveSnapshotJson` (Task 9).
- Produces:
  - `type ReplacementView = { kind: 'loader'; unitId; fleetId: string | null } | { kind: 'not_needed'; unitId; reason: 'not_in_breakdown' | 'no_fleet' | 'unsupported' } | { kind: 'replaced'; unitId; breakdownId; replacementUnitId; orderStatus } | { kind: 'truck'; unitId; modelId; breakdownId; fleet: { id; name; loaderUnitId; materialCode; materialName }; plan: ReplacementPlan }`
  - `GET /api/dispatch/replacements?unitId=DT-204` -> `{ data: ReplacementView }` (unit selain dump truck/excavator -> `not_needed` `unsupported`, supaya tombol di detail alert tidak perlu tahu kelas unit). ETA kandidat = `travelMinutes` kosong dari simpul terdekat posisi live ke simpul muat fleet target; operator = sesi `operator_session` terbuka (sumber apa pun); lokasi = `UnitLive.loc`.
  - `POST /api/dispatch/replace { brokenUnitId, replacementUnitId }` -> `{ data: { order: OrderLite; breakdownId: number } }`. Error: 409 `REPLACE_NOT_BREAKDOWN`, 409 `REPLACE_NO_FLEET` (`tr('{0} sudah dikeluarkan dari fleet. Muat ulang panel.')`), 409 `REPLACE_NOT_ELIGIBLE` (alasan dari `UnavailableReason`), 400 bukan dump truck.
  - `BreakdownDto` + `unitClass: string`, `replacementUnitId: string | null` (order `assign_fleet` tidak dibatalkan dengan `(target->>'breakdownId')::bigint = b.id`, terbaru), `returnFleetId: string | null` (fleet baris assignment sebelum baris `breakdown_id = b.id` yang masih terbuka dengan `fleet_id` null).

Alur `replace` (sekali jalan, Review Focus 5): cek awal (breakdown terbuka, dump truck, assignment terbuka fleet X, pengganti ada di `plan.candidates`, `prepareOrder` pengganti) -> `db().begin`: `UPDATE fleet_assignment SET ended_at = at WHERE unit_id = broken AND ended_at IS NULL AND fleet_id = X RETURNING id` (0 baris -> 409 `REPLACE_NO_FLEET`), sisipkan assignment `fleet_id` null + `assigned_by` + `reason 'Breakdown #{id}, diganti {pengganti}'` + `breakdown_id`, `insertOrder(..., tx)` dengan `target { replaces, breakdownId, label }`, audit `breakdown_replace` -> sesudah commit: `publishOps fleet_assigned { unitId: broken, fleetId: null }`, `sendSim assign_fleet { unitId: broken, fleetId: null }` (simulator cuma membukukan, Task 6), `announceOrder`, `publishUi site_changed { kind: 'fleets' }`.

- [ ] **Step 1: Tes gagal** `replacements.service.test.ts` (pola mock Task 9; breakdown terbuka DT-204 lewat `insertBreakdown`; snapshot live DT-204 `breakdown`):
  - `replacements('DT-204')` -> `kind 'truck'`, `plan.context.mfWithout` ~ 1,198, `enough` true, kandidat pertama dari F1 (`group 'other_fleet'`), DT-305 di `unavailable` dengan `model_incompatible`.
  - `replace(DT-204, DT-107)` -> assignment terbuka DT-204 `fleet_id` null, `breakdown_id` terisi, reason `Breakdown #<id>, diganti DT-107`; `dispatch_order` DT-107 `assign_fleet` F2 `target.replaces 'DT-204'`; ops `fleet_assigned` null; sim `assign_fleet` null.
  - `replace` kedua dengan pasangan sama -> 409 `REPLACE_NO_FLEET`; cuma satu order tidak dibatalkan untuk breakdown itu.
  - `replace(DT-204, DT-305)` -> 409 `REPLACE_NOT_ELIGIBLE`, tidak ada baris berubah.
  - `replacements('EX-02')` -> `kind 'loader'`; `replacements('DZ-01')` -> `not_needed` `unsupported`; DT-204 setelah diganti -> `kind 'replaced'` dengan `replacementUnitId 'DT-107'`.
  - `listBoard` -> breakdown itu `unitClass 'dump_truck'`, `replacementUnitId 'DT-107'`, `returnFleetId 'F2'`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementasi + kamus EN. **Step 4:** PASS + `pnpm typecheck && pnpm lint && pnpm test`.
- [ ] **Step 5:** Commit `feat(dispatch): replacement candidates and replace action`.

---

### Task 11: Demo reset mengembalikan fleet bawaan

**Files:**
- Create: `apps/web/src/server/modules/demo/demo.service.test.ts`
- Modify: `apps/web/src/server/modules/demo/demo.service.ts` (`reset` 154-198)

**Interfaces:**
- Consumes: `restoreSeedFleets` (Task 4), `masterFiles.fleets()`, `siteFiles.routes()`, geofence `loading` dari `siteFiles.geofences()` (`material`, `loader_unit_id`).
- Produces: `reset` di transaksi yang sama: loop assignment yang ada (truk kembali ke fleet `units.json`, termasuk truk di fleet buatan dispatcher dan truk rusak yang sudah diganti) lalu `restoreSeedFleets` menggantikan loop `UPDATE fleet SET is_active` (175-176). Sesudah commit tambah `publishUi site_changed { kind: 'fleets' }` dan `{ kind: 'geofence' }`. Urutan `demo_reset` + `cmd:sim reset` tetap (simulator memuat ulang DB sebelum reset, Task 7).

- [ ] **Step 1: Tes gagal** `demo.service.test.ts` (pola mock Task 9):
  - Siapkan: F2 diubah (nama `Fleet Barat`, dump GF-DZ-T2, calibration `{}`), F6 aktif EX-05 bernama `Fleet EX-02`, DT-305 dipindah ke F6, material GF-LZ-05 `OB`. `run('SCN-06', ...)` -> 409 `EX-05 sudah aktif. Reset demo dulu untuk mengulang.`
  - `reset('dispatcher')` (Review Focus 3) -> F2 sama dengan `fleets.json`, F6 nonaktif bernama `Fleet EX-02 (F6)`, DT-305 assignment terbuka `fleet_id` null, GF-LZ-05 `COAL`; `published` berisi `demo_reset`, `simSent` berisi `reset`, `publishUi` dipanggil dengan `site_changed fleets`.
  - Sesudah reset, `run('SCN-06', ...)` sukses dan membuat perintah `assign_fleet` F5 untuk DT-305 dan DT-306.
- [ ] **Step 2:** FAIL. **Step 3:** Implementasi. **Step 4:** PASS.
- [ ] **Step 5:** Commit `fix(demo): reset restores seed fleets and deactivates dispatcher fleets`.

---

### Task 12: UI tab Setting fleet + editor

**Files:**
- Create: `apps/web/src/components/dispatch/dispatch-view.tsx`, `fleet-setting.tsx`, `fleet-editor.tsx`, `fleet-route-map.tsx`
- Modify: `apps/web/src/app/(app)/dispatch/page.tsx` (render `DispatchView`), `apps/web/src/components/dispatch/dispatch-board.tsx` (`PageBody`/`PageHeader` pindah ke `DispatchView`; aturan `f.id !== 'F1'` di 339 dihapus jadi aturan umum: fleet aktif tanpa truk boleh dinonaktifkan), `apps/web/src/lib/i18n/en.ts`

**Interfaces:**
- Consumes: endpoint Task 9 (`FleetSetting.materials` jadi pilihan material, jadi editor tidak bergantung bentuk respons Material), DTO dan `fleetIssueText` (`lib/fleet-setting.ts`), `validateFleetDraft`, `truckFit`, `classifyMatchFactor`, format helper (domain), `useUnitsField('st')` untuk status live truk.
- Produces:
  - `DispatchView`: header Dispatch + tablist pola `master-view.tsx:119-137` (`role="tab"`) dengan `Papan` dan `Setting fleet`, state di URL `?tab=setting` (default papan).
  - `FleetSetting`: kartu per fleet (aktif dulu, `grid` auto-fill min 300 px): nama + kode, alat muat + model, material, `{muat} ke {buang}`, jarak, jumlah truk, `MF rencana` + label band, status aktif (ikon Power + teks); tombol `Ubah` (aria-label `Ubah {nama}`) dan `Fleet baru`. State memuat (`LoadingRows`), kosong (`EmptyState` ajakan buat fleet), error (`ErrorState` + coba lagi).
  - `FleetEditor({ fleetId: string | 'new' | null; onClose })`: `Sheet` kanan `w-full sm:max-w-[760px]`, isi bergulir, footer lengket.
  - `FleetRouteMap({ haul, ret, load, dump, className })`: pola `components/map/points-map.tsx` (layer dasar sama), garis haul token `accent` tebal, return `ink-3` putus-putus, penanda titik muat `gf-loading` dan buang `gf-dumping`, `fitBounds` ke rute, `map.resize()` setelah animasi sheet selesai (sekitar 400 ms).

Isi editor (urut, label = teks yang dipakai e2e):
- `Nama fleet` (input) + switch `Aktif` (terkunci dengan petunjuk `Pindahkan semua truk dulu` kalau fleet masih punya truk).
- `Alat muat`: daftar kartu radio excavator (kode, model, area muat); yang tidak bisa dipilih abu-abu dengan alasan (`fleetIssueText`). Di bawahnya baca saja: `Titik muat ikut posisi {loader}: {area muat}` (ikon MapPin).
- `Material`: `<select>` material aktif, default material area muat; kalau beda, catatan `Material area muat {0} ikut diganti jadi {1} saat disimpan.`
- `Titik buang`: daftar kartu radio geofence dumping yang materialnya cocok atau tanpa material; tanpa simpul abu-abu dengan `Belum terhubung ke jalan`.
- `Rute`: `FleetRouteMap` + `Jarak angkut {km}`, waktu angkut dan kembali (menit dari `base`); memuat: skeleton; error 422: pesan di bawah Titik buang.
- `Truk`: baris checkbox (aria-label kode truk): kode, model, fleet sekarang (`Tanpa fleet` / nama), status (titik + label); truk dari fleet lain diberi tanda `pindah dari {fleet}`; yang tidak cocok/rusak terkunci dengan alasan dan dikelompokkan di bagian `Tidak cocok` yang tertutup. Catatan kalau model campur: `Angka perencanaan memakai {model} untuk semua truk.`
- `Angka perencanaan` (baca saja, `tabular-nums`): waktu muat, cycle time tanpa antri, MF + band, produktivitas per jam, perkiraan per shift, ritase per truk per shift, fuel ratio perkiraan, dengan catatan sumber rumus.
- Footer: `Batal`, `Simpan` (terkunci selama ada isu, preview memuat/error, atau sedang menyimpan) + ringkasan `{n} isian perlu dibetulkan`; `Hapus fleet` (cuma kalau `deleteBlock` null, selain itu alasan singkat).
- Dialog konfirmasi: ubah rute fleet aktif bertruk (`{n} truk menerima perintah penugasan baru di tablet. Truk yang sedang bermuatan buang dulu di titik lama, lalu memakai rute baru.` + catatan material kalau berubah; tombol `Simpan dan kirim perintah`), hapus (`Rute {haul} dan {return} ikut dihapus.`).
- Validasi langsung pakai `validateFleetDraft` di klien (pesan per field, `aria-invalid` + `aria-describedby`); preview dipanggil (debounce 300 ms, `placeholderData` sebelumnya) cuma kalau loader, material, dan titik buang lolos.
- Sukses: toast `Fleet disimpan, langsung dipakai`; ada `skipped` -> toast peringatan per truk dengan alasannya; invalidate `['fleet-setting']`, `['dispatch']`, `['fleets']`.

- [ ] **Step 1:** Bangun komponen + kamus EN. `pnpm typecheck && pnpm lint && pnpm test` hijau.
- [ ] **Step 2:** Cek di browser (`http://localhost:3400/dispatch?tab=setting`, 1280 x 800, tema gelap): kartu, buat fleet EX-05 sampai pratinjau rute tampil, EX-02 abu-abu dengan alasan, dialog konfirmasi ubah titik buang F2 (batalkan), state error (matikan jaringan di devtools). Bandingkan dengan `docs/06-design-system.md` (token, tipografi Archivo, spasi), perbaiki yang jelek.
- [ ] **Step 3:** Commit `feat(dispatch): setting fleet tab with editor and route preview`.

---

### Task 13: UI panel Cari pengganti + pintu masuk

**Files:**
- Create: `apps/web/src/components/dispatch/replacement-sheet.tsx`
- Modify: `apps/web/src/components/dispatch/dispatch-board.tsx` (`TruckCard`), `apps/web/src/components/breakdowns/breakdown-board.tsx` (`Card`), `apps/web/src/components/alerts/alerts-view.tsx` (`AlertDrawer` 356-398), `apps/web/src/lib/i18n/en.ts`

**Interfaces:**
- Consumes: `GET /api/dispatch/replacements`, `POST /api/dispatch/replace`, `POST /api/dispatch/orders` (Task 9, 10), `BreakdownDto` baru.
- Produces: `ReplacementSheet({ unitId: string | null; onClose: () => void })`: `Sheet` kanan `sm:max-w-[560px]`, query `['replacements', unitId]` (refetch 15 detik selama terbuka), state memuat (`LoadingRows`) dan error (`ErrorState` + coba lagi).
  - `kind 'truck'`: judul `Cari pengganti {unit}`; kotak konteks: cukup -> `{fleet} masih cukup truk tanpa {unit}, MF {mf}. Pengganti tidak wajib.` (ikon info), kurang -> `{fleet} kekurangan truk tanpa {unit}, MF {mf}.` (ikon peringatan). Grup `Truk standby` (kalau kosong satu baris `Tidak ada truk standby yang cocok.`) dan `Dari fleet lain`. Baris kandidat: kode, model, status, lokasi, `Tiba sekitar {n} mnt`, operator atau `Tanpa operator`, dampak `{fleet} MF {a} jadi {b}` + tanda peringatan `{fleet} jadi kurang truk` kalau `short`, `MF {fleet target} jadi {x}`, tombol `Tugaskan` (aria-label `Tugaskan {kode}`). Bagian `Tidak bisa dipakai ({n})` (`<details>` tertutup) berisi kode + alasan. Kosong: `Tidak ada truk yang cocok untuk {loader}` + saran memeriksa truk standby di fleet lain.
  - Konfirmasi `Tugaskan {pengganti} ke {fleet}?`: `{unit} dikeluarkan dari {fleet} (Breakdown #{id}). {pengganti} menerima perintah pindah ke {fleet} di tablet.`; tombol dikunci selama request. Sukses: toast `{unit} dikeluarkan dari {fleet}, perintah terkirim ke {pengganti}`, panel menampilkan keadaan `replaced`. 409: toast pesan server + refetch.
  - `kind 'loader'`: `Mengganti alat muat berarti mengubah fleet. Aktifkan fleet lain atau pindahkan truk ke fleet aktif.` + tautan `Buka Setting fleet` (`/dispatch?tab=setting`) dan `Buka papan Dispatch`.
  - `kind 'not_needed'` / `'replaced'`: penjelasan singkat sesuai alasan (`unsupported`: `Cari pengganti cuma untuk dump truck.`).
- Pintu masuk: kartu breakdown (dump truck/excavator, belum selesai, belum diganti) tombol `Cari pengganti`; sudah diganti -> baris `Diganti {kode}`; kartu Selesai dengan `returnFleetId` dan fleet itu aktif (`useFleets()`) -> tombol `Kembalikan {unit} ke {fleet}` (`POST /api/dispatch/orders assign_fleet`). `TruckCard` status `breakdown` dan punya fleet -> tombol kecil `Cari pengganti`. `AlertDrawer` tipe `breakdown` dengan unit, belum selesai -> tombol `Cari pengganti`.

- [ ] **Step 1:** Bangun panel + pintu masuk + kamus EN. `pnpm typecheck && pnpm lint && pnpm test` hijau.
- [ ] **Step 2:** Cek di browser `:3400` 1280 x 800: jalankan SCN-01 dari Demo Panel, buka panel dari tiga pintu masuk, tugaskan satu, kartu breakdown menampilkan `Diganti`, selesaikan breakdown, tombol `Kembalikan` muncul dan mengirim perintah. Bandingkan dengan design system, perbaiki yang jelek.
- [ ] **Step 3:** Commit `feat(dispatch): find replacement panel for broken down trucks`.

---

### Task 14: E2E Playwright + cek visual

**Files:**
- Create: `e2e/fleet-setting.spec.ts`
- Modify (kalau login dipakai dua spec): ekstrak `login` + `PASSWORD` dari `e2e/smoke.spec.ts:6-16` ke `e2e/helpers.ts`

**Interfaces:**
- Consumes: stack worktree jalan + seed + Demo Panel aktif.

- [ ] **Step 1: Tulis spec** `test.describe.serial`, `test.use({ viewport: { width: 1280, height: 800 } })`, `beforeAll`/`afterAll` reset demo seperti smoke; screenshot ke `output/screenshots/e2e-fleet-*.png`:
  - `buat fleet baru`: `/dispatch?tab=setting` (screenshot `e2e-fleet-setting.png`), `Fleet baru`, nama `Fleet E2E {Date.now()}` (nama unik per jalan karena fleet lama cuma dinonaktifkan), pilih radio EX-05 -> teks `Titik muat ikut posisi EX-05`; radio EX-02 disabled; material `Batubara`; titik buang `Area Dumping ROM` -> peta (`canvas.maplibregl-canvas`) dan `3,59 km` tampil; centang DT-305, DT-306 -> angka perencanaan tampil (screenshot `e2e-fleet-editor.png`); `Simpan` -> id dari respons `POST /api/fleets`; tab `Papan` punya kolom fleet itu; dalam 60 detik `GET /api/dispatch/board` punya perintah `assign_fleet` ke id itu untuk DT-305 dan DT-306 berstatus `acknowledged`/`in_progress`.
  - `cari pengganti DT-204`: `POST /api/demo/scenarios/SCN-01/run`, tunggu breakdown DT-204 terbuka di `/api/breakdowns` (maks 120 detik), `/maintenance`, kartu DT-204 `Cari pengganti` -> teks `masih cukup truk tanpa DT-204, MF 1,20`, grup `Dari fleet lain` berisi kandidat, DT-305 di `Tidak bisa dipakai` (screenshot `e2e-fleet-replacement.png`); `Tugaskan` kandidat pertama + konfirmasi -> `/api/dispatch/board`: DT-204 `fleetId` null, kandidat punya perintah `assign_fleet` F2; kartu menampilkan `Diganti`.
  - `reset demo mengembalikan fleet bawaan`: `POST /api/demo/reset` -> `/api/fleets/setting`: fleet E2E nonaktif; F1 sampai F5 cocok `fleets.json` (loader, material, area muat/buang, aktif, `haulKm`); DT-204 kembali F2, DT-305/306 tanpa fleet.
  - `skenario demo tetap jalan`: SCN-06 -> 200 dan F5 aktif dengan perintah DT-305/306; reset; SCN-05 -> dalam 120 detik saran di `/api/dispatch/board` dengan `unitIds` DT-208 + DT-209 dan `expected.gain_per_hour` 99 (+-2); SCN-09 -> 200 dan `GF-RZ-BLAST` aktif di `/api/site/geofences`; reset.
- [ ] **Step 2:** `BASE_URL=http://localhost:3400 pnpm e2e` -> semua lulus (smoke, i18n, spec lain, dan spec baru).
- [ ] **Step 3:** Lihat tiga screenshot satu per satu terhadap `docs/06-design-system.md` (kontras, spasi, teks terpotong, peta terisi, tidak ada scroll horizontal). Perbaiki, ulangi Step 2.
- [ ] **Step 4:** `make sim-check` -> masih di kalibrasi.
- [ ] **Step 5:** Commit `test(e2e): fleet setting, replacement and demo scenarios`.

---

### Task 15: Docs + PROGRESS + docs-sweep

**Files:** `docs/02-features.md` (A4: Setting fleet + Cari pengganti), `docs/03-domain-mining.md` (bagian 5: rumus angka perencanaan fleet, aturan kandidat pengganti), `docs/04-architecture.md` (4.2 `fleet_changed` sinkron penuh, 4.3 `fleets_changed`, 4.4 `site_changed fleets`, bagian 6 endpoint baru, simulator membaca DB read-only + fallback file, bagian 10 simulator bergantung `db`), `docs/05-data-model.md` (kolom + index baru, `breakdown_id`, rute `R-{id}-*`, reset mengembalikan F1 sampai F5), `docs/06-design-system.md` (5.2: tab Setting fleet, editor panel samping, panel Cari pengganti), `docs/07-simulator.md` (sumber fleet DB/file, `fleets_changed`, upsert + alias `~prev`, reset), `docs/08-demo-script.md` (langkah demo Setting fleet + Cari pengganti, catatan reset sebelum SCN-01/SCN-06 kalau fleet diubah), `PROGRESS.md`. Jangan ubah `CLAUDE.md` dan `docs/10-migration-plan.md`.

- [ ] **Step 1:** Perbarui docs di atas.
- [ ] **Step 2:** `PROGRESS.md`: catatan sesi; Keputusan (simulator membaca fleet dari DB lewat koneksi read-only, aturan `CLAUDE.md` "Simulator hanya menghasilkan data mentah" tetap berlaku karena simulator cuma membaca); Asumsi (model truk dominan untuk angka perencanaan fleet campur; simpul geofence maks 20 m; fleet bawaan tidak bisa dihapus dan hapus ditolak kalau ada riwayat apa pun; reset memberi akhiran kode ke fleet buatan yang memakai nama bawaan; laporan BBM per fleet menghitung BBM excavator ke semua fleet yang memakai excavator itu; restart simulator saat transisi rute bisa membuat truk bermuatan melompat sekali); Pertanyaan untuk Abel (tiga pertanyaan terbuka di spec).
- [ ] **Step 3:** Jalankan agen `docs-sweep` dengan daftar file yang berubah di branch ini, betulkan temuannya.
- [ ] **Step 4:** `make check` hijau, `BASE_URL=http://localhost:3400 pnpm e2e` hijau.
- [ ] **Step 5:** Commit `docs: fleet setting, replacement and simulator fleet source`.
