# Daftar unit + halaman detail unit (U-3): rencana implementasi

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Menu baru **Unit** (`/units`): tabel 38 unit yang live, bisa dicari, disaring, diurutkan (urutan beku), dan di-export; halaman `/units/[id]` dengan kolom kiri live + peta mini dan 5 tab (Kinerja, Fuel, Keselamatan, Perawatan, Riwayat) per periode, tiap tab dijaga kunci akses menu aslinya.

**Architecture:** Rumus MTBF/MTTR per unit murni di `packages/domain`. Aturan tabel (saring, urut, kotak status, tab dan periode dari URL) murni di `apps/web/src/lib/units.ts`, dipakai klien dan server. Backend tetap di modul `units` (route -> controller -> service -> repository); query laporan yang se-site (`refuels`, `overspeeds`, `fatigueEvents`) dapat parameter `unitId` opsional, agregasi siklus per fase dikerjakan di SQL. Halaman server membaca hak akses lalu meneruskan daftar kunci ke komponen klien; data live dari store SSE yang sudah ada.

**Tech Stack:** TypeScript strict, Next.js App Router, React 19, Zod, `postgres` raw SQL, dbmate, Zustand, TanStack Query, ECharts (bar + line, sudah terdaftar), MapLibre (lewat `PointsMap`), exceljs, Vitest, Playwright, Biome.

**Spec:** `docs/superpowers/specs/2026-11-12-daftar-unit-detail-design.md` (baca utuh dulu). Pola kunci akses: commit `7cb4ec3`.

## Global Constraints

- Lapisan: route (parsing saja) -> controller (Zod + `requireAccess`) -> service -> repository di `apps/web/src/server/modules/units/`. SQL tagged template, selalu parameterized. Agregasi di SQL, rumus bisnis di `packages/domain`.
- Kunci akses baru `units` (grup `monitoring`). Default: semua role yang punya `live` (dispatcher, safety, manager, maintenance, admin); developer `full_access`. Migration baru, jangan edit migration lama.
- Hak akses tab: Kinerja = `production`, Fuel = `fuel`, Keselamatan = `safety`, Perawatan = `maintenance`, Riwayat = `live`. Endpoint tab mengecek `units` **dan** kunci tab (dua panggilan `requireAccess`, karena `requireAccess(a, b)` = salah satu). Tombol Playback cuma kalau boleh `playback`. Kolom Produksi dan Fuel shift di daftar (dan di export) disembunyikan untuk role tanpa `production` / `fuel`, juga dikosongkan di server.
- `/api/stream` cuma `requireUser()` (tidak dijaga `live`), jadi role dengan `units` sudah dapat SSE; tidak ada perubahan di stream.
- Tidak ada perubahan skema selain migration `role_access`. Tidak ada dependency baru. Grafik pakai bar/line yang sudah terdaftar di `lib/charts/echarts-setup.ts`.
- Teks UI dan pesan error lewat `tr()` + `apps/web/src/lib/i18n/en.ts`, konstanta modul lewat `localized(...)`, sentence case. Tanpa em dash (U+2014) atau en dash (U+2013) di UI, komentar, dokumen; tanpa titik tengah pemisah meta; tanpa panah di teks tombol.
- Warna lewat token saja (tanpa hex di komponen), tanpa `backdrop-blur` di atas peta. Status selalu `StatusBadge` (ikon/titik + label). Angka lewat helper `@fms/domain` (`fmtNumber`, `fmtQty`, `fmtPct`, `fmtDuration`, `fmtTime`, `fmtDate`, ...), angka live `tabular-nums` (kelas `tabular`).
- Waktu disimpan UTC, ditampilkan WITA. Periode detail: `shift`, `today`, `yesterday`, `7d`, `30d` (Shift ini, Hari ini, Kemarin, 7 hari, 30 hari); hari = hari produksi (mulai DS) kecuali tab Riwayat (hari kalender, endpoint lama).
- Tabel: tinggi baris sekitar 48 px, padding sel horizontal 16 px, zebra lewat token baru `--row-alt`, hover `bg-surface-2`, header lengket. Urutan baris beku: cuma dihitung ulang saat header diklik atau saringan berubah.
- Unit id selalu divalidasi `^[A-Z]{2}-\d{2,3}$`. `operator.sim_profile` tidak pernah keluar.
- Stack dev jalan di `http://localhost:3200` (jangan di-restart; kalau butuh restart, minta Abel). DB tes default `localhost:5433` (`packages/db/src/test-db.ts`). Tes satu file: `pnpm vitest run <file>`. E2E: `pnpm e2e <spec>` (base URL 3200).
- Migration: `make migrate`. Cache hak akses web per proses dikunci versi Redis, jadi setelah migration jalankan `docker compose exec redis redis-cli INCR access:version` (MacBook, root repo) supaya server dev membaca baris `role_access` baru.
- Sebelum commit tiap task: `pnpm typecheck && pnpm lint && pnpm test` hijau (tes DB butuh stack jalan).
- Shell (implementer dan subagent): baca/cari pakai Read/Grep/Glob, bukan rangkaian `cat`/`grep`; satu perintah sederhana per panggilan Bash, tanpa `$(...)`, backtick, loop, subshell; ubah file pakai Edit/Write; tanpa `rm -rf` (hapus file pakai `git rm`).
- Commit per task: conventional commits Inggris singkat, tanpa baris atribusi Claude apa pun. Jangan commit `.env`. Jangan push.
- "(konfirmasi nama)" = cek nama sebenarnya di kode, pakai itu, sebut bedanya di laporan task.

## Review Focus

1. Shift malam lewat tengah malam (02.00 WITA) dengan periode Kemarin / Hari ini: Kemarin = hari produksi sebelumnya (mulai DS), bukan hari kalender, dan tidak pernah jendela kosong atau terbalik. Tes di Task 3.
2. Unit tanpa data di periode (LV-01 tanpa ritase/fuel, unit baru, jam kerja 0): semua angka `null` atau 0 yang tampil "-", tidak pernah `NaN`, `Infinity`, atau 500; Perawatan menulis "Belum ada breakdown". Tes di Task 1, Task 5, Task 6.
3. Role tanpa kunci tab yang membuka `?tab=kinerja` atau memanggil endpoint langsung: tab jatuh ke tab pertama yang boleh, endpoint 403, kolom Produksi/Fuel kosong di JSON summary. Tes di Task 3 (`pickTab`, `allowedTabs`), Task 4 (summary tanpa akses), Task 9 (e2e 403).
4. Input URL rusak: `/units/xx-1`, `/units/DT-999` (pola benar, unit tidak ada), `?period=foo`, `?tab=apa`: halaman 404 rapi atau jatuh ke default di UI, API 400/404 dengan pesan jelas, tidak pernah 500. Tes di Task 3, Task 5, Task 9.
5. Data live terus berubah saat tabel diurutkan/disaring (status, rit, HM) dan summary dimuat ulang tiap 60 detik: urutan dan keanggotaan baris tidak berubah, cuma isi sel. Tes di Task 3 (`orderUnits` murni, satu-satunya pemicu urut ulang) dan Task 8 (e2e urutan 10 detik).

## Keputusan rencana (celah spec yang diputuskan di sini)

1. Kotak hitungan: `maintenance` ikut kotak Breakdown (warna token sama), `offline` tidak masuk kotak mana pun (tetap tampil di tabel dengan label Offline). Panel Armada tidak punya kelompok, jadi ini yang dipakai.
2. Chip jenis: Hauler = `dump_truck`, Excavator = `excavator`, Support = kelas lain.
3. Kolom Rit = live `rit` dari store; excavator tampil "-" (tanpa rit sendiri). Produksi excavator = volume ritase yang dimuatnya (`cycle.loader_unit_id`).
4. HM: live `hm`, fallback `hmLast` = HM telemetri terakhir unit, kalau tidak ada `unit.hm_start`. Jam login: store `loginAt`, fallback sesi terbuka dari DB.
5. Rata-rata per fase siklus dihitung SQL `avg()` (aturan CLAUDE.md: agregasi di SQL), dites lewat tes service DB, bukan fungsi domain. Domain cuma MTBF/MTTR.
6. MTBF/MTTR per unit: breakdown yang **dilaporkan** di periode (sama dengan `breakdownStats` site); MTTR cuma breakdown yang sudah selesai. Daftar breakdown tetap memakai `breakdownHistory` (termasuk yang terbuka dari sebelum periode).
7. Kemarin untuk tab non-Riwayat = hari produksi kemarin penuh. Tab Riwayat memakai `/api/units/:id/history` lama: shift/today = `days=1&offset=0`, yesterday = `days=1&offset=1`, 7d = 7, 30d = 30.
8. Export Excel: klien mengirim `ids` sesuai urutan tabel sekarang (maks 100); server menyusun baris dari master + snapshot live Redis + summary shift. Kolom sama dengan tabel.
9. Summary shift dimuat ulang tiap 60 detik (`refetchInterval`), tanpa pemicu event.
10. Label menu `Unit` (kamus EN sudah `Unit: 'Unit'`), short `Unit`, ikon lucide `Truck`. Posisi katalog tepat setelah `live`.
11. Endpoint per tab: `/api/units/:id/performance|fuel|safety|maintenance?period=`, ringkasan `/api/units/summary`, export `/api/units/export?ids=`.
12. Kunci URL tab dalam Bahasa Indonesia (`kinerja`, `fuel`, `keselamatan`, `perawatan`, `riwayat`), default tab = tab pertama yang boleh, default periode `shift`.
13. Tombol "Buka detail" di Peta Live cuma tampil kalau role boleh `units`; halaman `/live` jadi server component async yang membaca `?unit=` dan kunci akses.

---

### Task 1: MTBF/MTTR per unit (domain)

**Files:**
- Create: `packages/domain/src/unit-reliability.ts`, `packages/domain/src/unit-reliability.test.ts`
- Modify: `packages/domain/src/index.ts`

**Interfaces:**
- Produces:
  - `type RepairSpan = { reportedAt: number; resolvedAt: number | null }` (epoch ms)
  - `type UnitReliability = { count: number; mtbfH: number | null; mttrH: number | null }`
  - `unitReliability(workS: number, repairs: readonly RepairSpan[]): UnitReliability`: `count = repairs.length`; `mtbfH = count > 0 ? workS / 3600 / count : null`; `mttrH` = rata-rata `max(0, resolvedAt - reportedAt)` dalam jam dari yang `resolvedAt != null`, `null` kalau tidak ada.

- [ ] **Step 1: Tes gagal** `unit-reliability.test.ts`:
  - `satu breakdown selesai`: `unitReliability(18000, [{ reportedAt: 0, resolvedAt: 5_400_000 }])` -> `{ count: 1, mtbfH: 5, mttrH: 1.5 }`.
  - `yang belum selesai ikut MTBF, tidak ikut MTTR`: `(36000, [{ 0, 3_600_000 }, { 10_000_000, null }])` -> `{ count: 2, mtbfH: 5, mttrH: 1 }`.
  - `tanpa breakdown`: `(36000, [])` -> `{ count: 0, mtbfH: null, mttrH: null }`.
  - `semua masih terbuka`: `(36000, [{ 0, null }])` -> `mtbfH: 10`, `mttrH: null`.
  - `jam kerja 0`: `(0, [{ 0, 60_000 }])` -> `mtbfH: 0`, tidak `NaN`.
  - `jam selesai lebih awal dari lapor (data rusak)`: `(3600, [{ 100, 50 }])` -> `mttrH: 0`.
- [ ] **Step 2:** `pnpm vitest run packages/domain/src/unit-reliability.test.ts` -> FAIL (modul belum ada).
- [ ] **Step 3:** Implementasi + `export * from './unit-reliability'` di `index.ts`.
- [ ] **Step 4:** Tes PASS.
- [ ] **Step 5:** Commit `feat(domain): per unit MTBF and MTTR`.

---

### Task 2: Kunci akses `units`

**Files:**
- Create: `infra/db/migrations/20261112000000_units_access.sql`
- Modify: `packages/shared/src/access.ts`, `packages/shared/src/access.test.ts`, `data/master/users.json`, `apps/web/src/components/shell/menu-icons.ts`, `apps/web/src/lib/i18n/en.ts`, `apps/web/src/server/modules/access/access.service.test.ts`, `e2e/access.spec.ts` (peta `labels`: `units: 'Unit'`)

**Interfaces:**
- Produces: `AccessKey` punya `'units'` (di `ACCESS_KEYS` tepat setelah `'live'`); katalog `{ key: 'units', group: 'monitoring', label: 'Unit', description: 'Daftar semua unit, kondisi live, dan detail per unit', lockedTo: null }`.
- Rail belum menampilkan Unit (belum ada entri `NAV`); entri `NAV` + `nav.test.ts` menyusul di Task 8 bersama halamannya.

- [ ] **Step 1: Tes gagal** `packages/shared/src/access.test.ts`: array `keys` tiap role ditambah `'units'` setelah `'live'` (dispatcher, safety, manager, maintenance, admin); `expect(map.admin.keys).toHaveLength(17)`. `access.service.test.ts`: `SAFETY = ['live', 'units', 'alerts', 'attendance', 'cameras', 'chat', 'safety', 'playback', 'reports']`.
- [ ] **Step 2:** `pnpm vitest run packages/shared/src/access.test.ts` -> FAIL.
- [ ] **Step 3:** `ACCESS_KEYS` + katalog; `users.json`: `"units"` setelah `"live"` di 5 role; `MENU_ICONS.units = Truck`; `en.ts`: `'Daftar semua unit, kondisi live, dan detail per unit': 'All units, their live condition, and per unit details'`.
- [ ] **Step 4: Migration** (pola `20261108060000_attendance_access.sql`, blok di dalam penanda `-- access-defaults:start` / `-- access-defaults:end`): `INSERT INTO role_access (role_id, access_key) VALUES ('dispatcher','units'),('safety','units'),('manager','units'),('maintenance','units'),('admin','units') ON CONFLICT DO NOTHING;`. Down: `UPDATE role SET home_key = 'live' WHERE home_key = 'units'; DELETE FROM role_access WHERE access_key = 'units';`. Jalankan `make migrate` -> sukses, lalu `docker compose exec redis redis-cli INCR access:version`.
- [ ] **Step 5:** `pnpm vitest run packages/shared/src/access.test.ts packages/db/src/repo/access.test.ts apps/web/src/server/modules/access/access.service.test.ts apps/web/src/lib/i18n/i18n.test.ts` -> PASS (tes kesetaraan seed vs migration ada di `packages/db/src/repo/access.test.ts`). Lalu `pnpm typecheck && pnpm lint && pnpm test`.
- [ ] **Step 6:** Commit `feat(access): units access key`.

---

### Task 3: Aturan murni daftar + detail, dan periode unit

**Files:**
- Create: `apps/web/src/lib/units.ts`, `apps/web/src/lib/units.test.ts`, `apps/web/src/server/modules/units/unit-period.ts`, `apps/web/src/server/modules/units/unit-period.test.ts`

**Interfaces:**
- Produces (`lib/units.ts`, tanpa `'use client'`, tanpa IO, dipakai klien dan server):
  - `UNIT_PERIODS = ['shift', 'today', 'yesterday', '7d', '30d'] as const`, `type UnitPeriod`; `PERIOD_LABEL: Record<UnitPeriod, string>` lewat `localized` (`Shift ini`, `Hari ini`, `Kemarin`, `7 hari`, `30 hari`).
  - `pickPeriod(raw: string | null): UnitPeriod` (tidak dikenal -> `'shift'`).
  - `HISTORY_RANGE: Record<UnitPeriod, { days: number; offset: number }>` (keputusan 7).
  - `UNIT_TABS = ['kinerja', 'fuel', 'keselamatan', 'perawatan', 'riwayat'] as const`, `type UnitTab`; `TAB_ACCESS: Record<UnitTab, AccessKey>` (Global Constraints); `TAB_LABEL` lewat `localized`.
  - `allowedTabs(keys: readonly AccessKey[]): UnitTab[]` (urutan `UNIT_TABS`).
  - `pickTab(raw: string | null, allowed: readonly UnitTab[]): UnitTab | null` (raw ada di `allowed` -> raw, selain itu `allowed[0] ?? null`).
  - `type StatusBox = 'operating' | 'delay' | 'standby' | 'breakdown'`; `statusBox(st: UnitStatus | null | undefined): StatusBox | null` (maintenance -> breakdown, offline/null -> null).
  - `type ClassChip = 'all' | 'hauler' | 'excavator' | 'support'`; `classChip(cls: string): Exclude<ClassChip, 'all'>`.
  - `type UnitListRow = { id: string; cls: string; status: UnitStatus | null; operatorName: string | null; fleetId: string | null; rit: number | null; volume: number | null; hm: number | null; fuelUsedL: number | null }`
  - `type UnitFilters = { q: string; cls: ClassChip; fleet: string | null; box: StatusBox | null }`, `type SortKey = 'id' | 'status' | 'operator' | 'fleet' | 'rit' | 'volume' | 'hm' | 'fuel'`, `type UnitSort = { key: SortKey; dir: 'asc' | 'desc' }`
  - `orderUnits(rows: readonly UnitListRow[], f: UnitFilters, s: UnitSort): string[]`: `q` di-trim, tidak peka huruf, cocok sebagian ke `id` atau `operatorName`; `fleet` sama persis; `box` lewat `statusBox`; status diurutkan menurut indeks `STATUS_ORDER` (`lib/status.ts`); `null` selalu di akhir apa pun arahnya; seri diurutkan `id` naik.
- Produces (`unit-period.ts`, server):
  - `unitPeriodQuery = z.object({ period: z.enum(UNIT_PERIODS).default('shift') })`
  - `type UnitRange = { key: UnitPeriod; from: Date; to: Date; label: string }`
  - `resolveUnitPeriod(key: UnitPeriod, now: Date, schedule: ShiftSchedule = currentShiftSchedule()): UnitRange`: `shift`/`today`/`7d`/`30d` lewat `resolvePeriod` (`server/modules/reports/period.ts`); `yesterday` = `productionDayIn(schedule, plusDays(shiftAtIn(schedule, now).shiftDate, -1))` penuh, label `tr('Kemarin, {0}', fmtDate(from))`.

- [ ] **Step 1: Tes gagal** `lib/units.test.ts` dengan baris A `DT-101` dump_truck operating, operator `Budi Santoso`, fleet `F1`, rit 5, volume 200, hm 1200, fuel 80; B `DT-102` dump_truck maintenance, operator null, `F1`, rit null, volume null, hm 900, fuel null; C `EX-01` excavator standby, `Andi`, `F1`, rit null, volume 600, hm 5000, fuel 120; D `DZ-01` dozer offline, null, fleet null, semua angka null kecuali fuel 10. `NONE = { q: '', cls: 'all', fleet: null, box: null }`:
  - `id naik` -> `['DT-101', 'DT-102', 'DZ-01', 'EX-01']`.
  - `cari nama operator dan kode`: `q: 'budi'` -> `['DT-101']`; `q: ' dt-10 '` -> `['DT-101', 'DT-102']`.
  - `chip jenis`: hauler -> `['DT-101', 'DT-102']`; excavator -> `['EX-01']`; support -> `['DZ-01']`.
  - `kotak Breakdown memuat maintenance, offline tidak masuk kotak`: `box: 'breakdown'` -> `['DT-102']`; `statusBox('offline')` -> `null`; `statusBox('maintenance')` -> `'breakdown'`.
  - `fleet`: `fleet: 'F1'` -> `['DT-101', 'DT-102', 'EX-01']`.
  - `null selalu di akhir`: rit desc -> `['DT-101', 'DT-102', 'DZ-01', 'EX-01']`; volume asc -> `['DT-101', 'EX-01', 'DT-102', 'DZ-01']`; volume desc -> `['EX-01', 'DT-101', 'DT-102', 'DZ-01']`.
  - `status ikut STATUS_ORDER`: status asc -> `['DT-101', 'EX-01', 'DT-102', 'DZ-01']`.
  - `tab dan periode dari URL`: `allowedTabs(['live', 'units', 'alerts', 'maintenance', 'fuel', 'reports', 'master'])` -> `['fuel', 'perawatan', 'riwayat']`; `pickTab('kinerja', ['fuel', 'perawatan', 'riwayat'])` -> `'fuel'`; `pickTab(null, UNIT_TABS)` -> `'kinerja'`; `pickTab('apa', ['riwayat'])` -> `'riwayat'`; `pickTab('fuel', [])` -> `null`; `pickPeriod('yesterday')` -> `'yesterday'`; `pickPeriod('foo')` dan `pickPeriod(null)` -> `'shift'`; `HISTORY_RANGE.yesterday` -> `{ days: 1, offset: 1 }`, `HISTORY_RANGE['30d']` -> `{ days: 30, offset: 0 }`.
- [ ] **Step 2: Tes gagal** `unit-period.test.ts` (`INITIAL_SCHEDULE`, DS 06.00 WITA):
  - `shift dan today`: now `2026-11-08T02:00:00Z` -> `shift.from` = `today.from` = `2026-11-07T22:00:00.000Z`, `to` = now.
  - `kemarin = hari produksi sebelumnya`: now `2026-11-08T02:00:00Z` -> from `2026-11-06T22:00:00.000Z`, to `2026-11-07T22:00:00.000Z`.
  - `kemarin saat shift malam lewat tengah malam`: now `2026-11-08T18:00:00Z` (02.00 WITA 9 Nov, NS 8 Nov) -> from `2026-11-06T22:00:00.000Z`, to `2026-11-07T22:00:00.000Z`.
  - `7d`: now `2026-11-08T02:00:00Z` -> from `2026-11-01T22:00:00.000Z`.
  - `periode rusak ditolak Zod`: `unitPeriodQuery.safeParse({ period: 'foo' }).success` -> `false`; `{}` -> `period: 'shift'`.
- [ ] **Step 3:** `pnpm vitest run apps/web/src/lib/units.test.ts apps/web/src/server/modules/units/unit-period.test.ts` -> FAIL.
- [ ] **Step 4:** Implementasi; tambah teks baru ke `en.ts` (`Kemarin, {0}` dan label periode/tab yang belum ada).
- [ ] **Step 5:** Tes PASS, `pnpm typecheck && pnpm lint && pnpm test`.
- [ ] **Step 6:** Commit `feat(units): list ordering, tab and period rules`.

---

### Task 4: Ringkasan shift per unit, HM terakhir, jam login

**Files:**
- Create: `apps/web/src/app/api/units/summary/route.ts`, `apps/web/src/server/modules/units/units.test.ts`
- Modify: `apps/web/src/server/modules/units/units.repository.ts`, `units.service.ts`, `units.controller.ts`, `apps/web/src/lib/queries.ts` (`UnitMaster.ratedPayloadT`, `UnitStats.hmLast`, `UnitStats.loginAt`), `apps/web/src/server/modules/reports/reports.repository.ts` (cuma kalau `materials()` perlu diekspor ulang; konfirmasi nama)

**Interfaces:**
- Consumes: `cyclesByUnit`, `excavatorProductivity`, `fuelByUnit`, `materials` (reports repo), `resolveUnitPeriod`, `canAccess` (`@fms/domain`), `getRoleAccess` (`server/auth/access.ts`).
- Produces:
  - `listUnits()` tambah `ratedPayloadT: number | null` (`(m.specs->>'rated_payload_t')::float8`).
  - `unitClass(id: string): Promise<string | null>` (null = tidak ada) di `units.repository.ts`.
  - `lastHmByUnit(unitId?: string): Promise<{ unitId: string; hm: number }[]>`: unit aktif, `coalesce(HM telemetri terakhir yang tidak null (LATERAL ... ORDER BY ts DESC LIMIT 1), u.hm_start)`.
  - `openLoginAt(unitId: string): Promise<Date | null>`: `login_at` sesi `operator_session` terbuka terbaru di unit itu.
  - `getUnitShiftStats(id, now)` tambah `hmLast: number | null`, `loginAt: string | null`.
  - `type UnitSummaryRow = { unitId: string; volume: number | null; materialUnit: MaterialUnit | null; fuelUsedL: number | null; hmLast: number }`
  - `unitsShiftSummary(range: { from: Date; to: Date }, can: { production: boolean; fuel: boolean }): Promise<UnitSummaryRow[]>`: satu baris per unit aktif; truk volume dari `cyclesByUnit`, excavator dari `excavatorProductivity` (volume dimuat); satuan dari `materials()`; unit tanpa ritase -> volume `0` kalau boleh produksi; tanpa akses -> `volume`/`materialUnit`/`fuelUsedL` `null`.
  - `GET /api/units/summary` -> `{ data: { period: { label, from, to }, rows: UnitSummaryRow[] } }`, `requireAccess('units')`, periode `shift` dari `siteNow()`.

- [ ] **Step 1: Tes gagal** `units.test.ts` (pola `history.test.ts`: mock `server-only` dan `@/server/db`, `withRollback`, data 2020, jendela `from 2020-03-01T00:00Z`, `to 2020-03-02T00:00Z`). Fixture: dua cycle valid `DT-101` (loader `EX-01`, material `unit = 'BCM'`, payload 20 dan 30, `dump_end_at` di jendela, `shift_date '2020-03-01'`), satu cycle `status 'suspect'` payload 99; `fuel_hourly` DT-101 jam 01.00 used 40 dan 02.00 used 50:
  - `ringkasan shift: truk, excavator, fuel`: baris DT-101 -> `volume 50`, `materialUnit 'BCM'`, `fuelUsedL 90`, `typeof hmLast === 'number'`; EX-01 -> `volume 50`; jumlah baris = jumlah unit aktif (`SELECT count(*) FROM unit WHERE is_active`).
  - `tanpa akses produksi dan fuel`: `can { production: false, fuel: false }` -> DT-101 `volume null`, `materialUnit null`, `fuelUsedL null`.
  - `statistik unit punya HM dan jam login`: `getUnitShiftStats('DT-101', NOW)` punya kunci `hmLast` (number) dan `loginAt` (string atau null); unit `DT-999` -> lempar `notFound`.
- [ ] **Step 2:** `pnpm vitest run apps/web/src/server/modules/units/units.test.ts` -> FAIL.
- [ ] **Step 3:** Implementasi repo + service + `summaryController()` (`const user = await requireAccess('units'); const access = await getRoleAccess(); can = { production: canAccess(access, user.role, 'production'), fuel: canAccess(access, user.role, 'fuel') }`) + route (pola `history/route.ts`, `dynamic = 'force-dynamic'`).
- [ ] **Step 4:** Tes PASS; `curl -s -o /dev/null -w "%{http_code}" http://localhost:3200/api/units/summary` tanpa cookie -> `401`.
- [ ] **Step 5:** `pnpm typecheck && pnpm lint && pnpm test`, commit `feat(units): shift summary per unit, last HM and login time`.

---

### Task 5: Endpoint tab Kinerja dan Fuel

**Files:**
- Create: `apps/web/src/server/modules/units/unit-tabs.repository.ts`, `unit-tabs.service.ts`, `unit-tabs.test.ts`, `apps/web/src/app/api/units/[id]/performance/route.ts`, `apps/web/src/app/api/units/[id]/fuel/route.ts`
- Modify: `units.controller.ts`, `apps/web/src/server/modules/reports/reports.repository.ts` (`refuels`)

**Interfaces:**
- Consumes: `stateTotals` (`history.repository.ts`), `fuelHourlyUnit`, `computeTimeModel`, `fuelRatio`, `fuelRateLph`, `shiftAt`, `unitClass`, `resolveUnitPeriod`, `unitPeriodQuery`.
- Produces:
  - Repo `unitProduction(unitId: string, from: Date, to: Date, asLoader: boolean): Promise<{ ritase: number; volume: number; materialUnit: MaterialUnit | null; avgCycleS: number | null; queueLoadS: number | null; loadS: number | null; haulS: number | null; queueDumpS: number | null; dumpS: number | null; returnS: number | null }>`: `cycle` dengan `status <> 'suspect'`, `dump_end_at` di `[from, to)`, kolom filter `${sql(asLoader ? 'loader_unit_id' : 'unit_id')}`, `avg()` per fase (null diabaikan SQL), `avg(total_s) FILTER (WHERE total_s < 7200)` seperti `cyclesByUnit`, satuan dari join `material`.
  - Repo `unitDaily(unitId, from, to, asLoader): Promise<{ date: string; ritase: number; volume: number }[]>` dikelompokkan `shift_date` (hari produksi).
  - `refuels(from, to, unitId?: string)`: tambah filter opsional `unit_id` dan kolom `hm` (tipe ikut). Pemanggil lama tidak berubah.
  - `type PeriodOut = { key: UnitPeriod; label: string; from: string; to: string }`
  - `unitPerformance(id: string, r: UnitRange): Promise<UnitPerformance>`; `UnitPerformance = { period: PeriodOut; asLoader: boolean; materialUnit: MaterialUnit | null; ritase: number | null; volume: number; ritPerHour: number | null; avgCycleS: number | null; model: Pick<TimeModel, 'PA' | 'MA' | 'UA' | 'EU'>; hours: { operating: number; delay: number; standby: number; breakdown: number }; phases: { queueLoadS: number | null; loadS: number | null; haulS: number | null; queueDumpS: number | null; dumpS: number | null; returnS: number | null } | null; daily: { date: string; ritase: number; volume: number }[] }`. `asLoader = cls === 'excavator'`; excavator: `ritase null`, `phases null`. `hours` dalam detik, `breakdown` = breakdown + maintenance. `ritPerHour = W > 0 ? ritase / (W / 3600) : null`. `daily` cuma untuk `7d`/`30d`, selain itu `[]`. Unit tidak ada -> `Errors.notFound`.
  - `unitFuel(id, r): Promise<UnitFuel>`; `UnitFuel = { period: PeriodOut; usedL: number; rateLph: number | null; lPerUnit: number | null; materialUnit: MaterialUnit | null; idleFuelL: number; bucket: 'hour' | 'day'; series: { at: string; usedL: number }[]; refuels: { id: number; ts: string; liters: number; hm: number | null; source: string; fuelman: string | null; deviationPct: number | null }[] }`. Dijumlah dari `fuelHourlyUnit`; `rateLph = fuelRateLph(usedL, engineS)`; `lPerUnit = fuelRatio(usedL, volume dari unitProduction)`; `bucket = 'day'` untuk `7d`/`30d` (kunci `shiftAt(hour).shiftDate`), selain itu per jam (ISO).
  - Controller `tabController(tab: 'performance' | 'fuel' | 'safety' | 'maintenance'): (req: Request, rawId: string) => Promise<Response>` dengan `TAB_KEY = { performance: 'production', fuel: 'fuel', safety: 'safety', maintenance: 'maintenance' }`: `await requireAccess('units'); await requireAccess(TAB_KEY[tab])`, `idSchema.parse`, `unitPeriodQuery.parse`, `resolveUnitPeriod(period, await siteNow())`. Task 6 cuma menambah dua cabang.

- [ ] **Step 1: Tes gagal** `unit-tabs.test.ts` (pola `history.test.ts`, jendela `R = { key: '7d', from: 2020-03-01T00:00Z, to: 2020-03-02T00:00Z, label: 'x' }`). Fixture DT-101: `unit_state_log` operating 01.00 sampai 05.00, delay 05.00 sampai 06.00, standby 06.00 sampai 08.00, breakdown 08.00 sampai 09.00; cycle c1 `queue_load_s 60, load_s 120, haul_s 600, queue_dump_s 30, dump_s 60, return_s 500, total_s 1370, payload 20`, c2 `120, 180, 700, null, 80, 540, 1620, payload 30`, keduanya loader `EX-01`, `shift_date '2020-03-01'`, material BCM; satu cycle suspect payload 99; `fuel_hourly` 01.00 used 40 engine 3600 idle_fuel 5, 02.00 used 50 engine 3600 idle_fuel 3; `refuel_event` DT-101 03.00 300 L hm 1240.5 dan DT-102 03.00 200 L:
  - `kinerja truk`: `ritase 2`, `volume 50`, `materialUnit 'BCM'`, `avgCycleS 1495`, `ritPerHour 0.4`, `phases { queueLoadS: 90, loadS: 150, haulS: 650, queueDumpS: 30, dumpS: 70, returnS: 520 }`, `model.PA 0.875`, `model.EU 0.625`, `model.MA` dan `model.UA` `toBeCloseTo(0.8333, 4)` dan `toBeCloseTo(0.7143, 4)`, `hours { operating: 14400, delay: 3600, standby: 7200, breakdown: 3600 }`, `daily [{ date: '2020-03-01', ritase: 2, volume: 50 }]`.
  - `kinerja excavator = volume dimuat`: `unitPerformance('EX-01', R)` -> `asLoader true`, `ritase null`, `volume 50`, `phases null`.
  - `periode harian tanpa grafik per hari`: `{ ...R, key: 'today' }` -> `daily []`.
  - `unit tanpa data`: `unitPerformance('LV-01', R)` -> `ritase 0`, `volume 0`, `ritPerHour null`, `avgCycleS null`, `model.PA null`; `unitFuel('LV-01', R)` -> `usedL 0`, `rateLph null`, `lPerUnit null`, `refuels []`.
  - `fuel`: `usedL 90`, `rateLph 45`, `lPerUnit 1.8`, `idleFuelL 8`, `bucket 'day'`, `series [{ at: '2020-03-01', usedL: 90 }]`; dengan `key: 'today'` -> `bucket 'hour'`, `series` panjang 2; `refuels` panjang 1, `hm 1240.5`, `liters 300`.
  - `unit tidak ada`: `unitPerformance('DT-999', R)` -> reject `notFound`.
- [ ] **Step 2:** `pnpm vitest run apps/web/src/server/modules/units/unit-tabs.test.ts` -> FAIL.
- [ ] **Step 3:** Implementasi repo, service, controller, dua route (pola `history/route.ts`).
- [ ] **Step 4:** Tes PASS; tes laporan lama tetap hijau: `pnpm vitest run apps/web/src/server/modules/reports`.
- [ ] **Step 5:** `pnpm typecheck && pnpm lint && pnpm test`, commit `feat(units): performance and fuel tab endpoints`.

---

### Task 6: Endpoint tab Keselamatan dan Perawatan

**Files:**
- Create: `apps/web/src/app/api/units/[id]/safety/route.ts`, `apps/web/src/app/api/units/[id]/maintenance/route.ts`
- Modify: `unit-tabs.repository.ts`, `unit-tabs.service.ts`, `unit-tabs.test.ts`, `units.controller.ts`, `reports.repository.ts` (`overspeeds`, `fatigueEvents`)

**Interfaces:**
- Consumes: `breakdownHistory`, `stateTotals`, `unitReliability` (Task 1), `p2hState` + `RawP2h` (`server/modules/attendance/attendance.rows.ts`), `P2hState` (`lib/attendance.ts`).
- Produces:
  - `overspeeds(from, to, unitId?: string)`, `fatigueEvents(from, to, unitId?: string)`: filter opsional `unit_id`.
  - Repo `sessionsForUnit(unitId, from, to): Promise<{ id: number; loginAt: Date; logoutAt: Date | null; operatorName: string; p2h: RawP2h; fitRisks: string[] | null }[]>`: sesi yang beririsan dengan jendela, `LEFT JOIN fit_check fc ON fc.session_id = s.id`, urut `login_at DESC`, `LIMIT 100`.
  - `unitSafety(id, r): Promise<UnitSafety>`; `UnitSafety = { period: PeriodOut; overspeeds: { id: number; startedAt: string; locationLabel: string | null; maxSpeedKmh: number; speedLimitKmh: number; severity: 'minor' | 'major' | 'critical'; operatorName: string | null }[]; fatigue: { id: number; createdAt: string; severity: 'warning' | 'critical'; locationLabel: string | null; operatorName: string | null; status: string }[]; sessions: { id: number; loginAt: string; logoutAt: string | null; operatorName: string; p2h: P2hState; p2hFailed: string[]; fitRisks: string[] | null }[] }`.
  - `unitMaintenance(id, r): Promise<UnitMaintenance>`; `UnitMaintenance = { period: PeriodOut; reliability: UnitReliability; breakdowns: (Omit<BreakdownHistoryRow, 'reportedAt' | 'resolvedAt'> & { reportedAt: string; resolvedAt: string | null; seconds: number })[] }`. `reliability = unitReliability(W dari stateTotals, breakdown dengan reportedAt >= r.from)`; `seconds` dihitung seperti `getUnitHistory`.

- [ ] **Step 1: Tes gagal** (tambah di `unit-tabs.test.ts`, fixture state log Task 5 dipakai ulang). Fixture: overspeed DT-101 02.00 max 45 limit 40 `minor`, overspeed DT-102 02.00; alert `type 'fatigue'` DT-101 03.00; sesi DT-101 operator `OPR-1001` login 00.30 logout 10.00 `p2h {"failed":["lampu"]}` + `fit_check risks {'slept_6h'}`, sesi kedua login 10.00 tanpa logout, `p2h null`; breakdown DT-101 dilaporkan 08.00 selesai 09.30 `hm_at_report 1234.5`, `hm_at_resolve 1236.0`, `engine_seconds 900`; breakdown DT-101 dilaporkan `2020-02-29T20:00Z` masih terbuka:
  - `keselamatan cuma unit ini`: `overspeeds` panjang 1, `maxSpeedKmh 45`, `speedLimitKmh 40`; `fatigue` panjang 1; `sessions` panjang 2, sesi lama `p2h 'fail'`, `p2hFailed ['lampu']`, `fitRisks ['slept_6h']`; sesi baru `p2h 'none'`, `fitRisks null`.
  - `perawatan: HMBD dan MTBF/MTTR`: `breakdowns` panjang 2, pertama `hmAtReport 1234.5`, `engineSeconds 900`, `seconds 5400`; `reliability { count: 1, mtbfH: 5, mttrH: 1.5 }` (W = 5 jam; breakdown dari sebelum jendela tidak dihitung).
  - `perawatan tanpa breakdown`: `unitMaintenance('LV-01', R)` -> `reliability { count: 0, mtbfH: null, mttrH: null }`, `breakdowns []`.
- [ ] **Step 2:** `pnpm vitest run apps/web/src/server/modules/units/unit-tabs.test.ts` -> FAIL.
- [ ] **Step 3:** Implementasi + cabang `safety`/`maintenance` di `tabController` + dua route.
- [ ] **Step 4:** Tes PASS; `pnpm vitest run apps/web/src/server/modules/reports` tetap hijau.
- [ ] **Step 5:** `pnpm typecheck && pnpm lint && pnpm test`, commit `feat(units): safety and maintenance tab endpoints`.

---

### Task 7: Export Excel daftar unit

**Files:**
- Create: `apps/web/src/server/modules/units/units-export.ts`, `units-export.test.ts`, `apps/web/src/app/api/units/export/route.ts`
- Modify: `units.controller.ts`, `en.ts`

**Interfaces:**
- Consumes: `listUnits`, `initialSnapshot` (`live.service.ts`), `unitsShiftSummary`, `delayCodes` + `operators` (`server/modules/master/master.repository.ts`), `buildWorkbook` + `FMT` (`reports/excel.ts`), `STATUS_LABEL` (`lib/status.ts`), `reasonText` (konfirmasi: pindahkan ke modul tanpa `'use client'` kalau `lib/queries.ts` tidak bisa diimpor server).
- Produces:
  - `exportColumns(can: { production: boolean; fuel: boolean }): Column[]`: kunci `unit`, `model`, `status`, `reason`, `operator`, `fleet`, `rit`, `volume`, `materialUnit`, `hm`, `fuelUsedL`; header `Unit`, `Model`, `Status`, `Alasan`, `Operator`, `Fleet`, `Rit`, `Produksi`, `Satuan`, `HM`, `Fuel shift (L)` lewat `tr()`; `volume`/`materialUnit` hilang tanpa `production`, `fuelUsedL` hilang tanpa `fuel`.
  - `buildExportRows(p: { ids: readonly string[]; master: UnitRow[]; live: UnitLive[]; summary: UnitSummaryRow[]; operatorName: Map<string, string>; reasonName: Map<string, string>; can: { production: boolean; fuel: boolean } }): Record<string, unknown>[]` (murni): urutan ikut `ids`, id tak dikenal dilewati, operator cuma kalau `loggedIn`, excavator `rit` null, HM = live `hm ?? hmLast`.
  - `exportUnits(ids: string[], now: Date, can): Promise<{ file: Buffer; filename: string }>`: judul `tr('Daftar unit')`, sheet `tr('Unit')`, label periode shift, nama file `unit-{shiftDate}-{shiftCode}.xlsx`.
  - `GET /api/units/export?ids=DT-101,DT-102`: `requireAccess('units')`, `ids` dipisah koma, tiap id lolos `idSchema`, 1 sampai 100 id; respon xlsx seperti `attendance.controller.ts > exportController`.

- [ ] **Step 1: Tes gagal** `units-export.test.ts` (murni, tanpa DB): master DT-101 (dump_truck) dan EX-01; live DT-101 `st 'standby'`, `rs 'S06'`, `operatorId 'OPR-1001'`, `loggedIn true`, `rit 4`, `hm 1201.5`; live EX-01 `loggedIn false`, `operatorId 'OPR-2'`, `rit 9`, `hm null`; summary EX-01 `hmLast 5000`:
  - `urutan ikut ids, id tak dikenal dilewati`: ids `['EX-01', 'XX-99', 'DT-101']` -> unit `['EX-01', 'DT-101']`.
  - `isi sel`: DT-101 `status 'Standby'`, `reason 'S06 Menunggu perintah'` (reasonName `S06 -> 'Menunggu perintah'`), `operator` = nama OPR-1001, `rit 4`, `hm 1201.5`; EX-01 `operator null`, `rit null`, `hm 5000`.
  - `tanpa akses`: `can { production: false, fuel: false }` -> baris tanpa kunci `volume`, `materialUnit`, `fuelUsedL`; `exportColumns` sama tanpa tiga kolom itu.
  - `controller menolak ids rusak`: schema `ids` -> `''`, `'dt-1'`, 101 id ditolak.
- [ ] **Step 2:** `pnpm vitest run apps/web/src/server/modules/units/units-export.test.ts` -> FAIL.
- [ ] **Step 3:** Implementasi + route + kamus EN.
- [ ] **Step 4:** Tes PASS, `pnpm typecheck && pnpm lint && pnpm test`.
- [ ] **Step 5:** Commit `feat(units): Excel export of the unit list`.

---

### Task 8: Halaman daftar `/units`

**Files:**
- Create: `apps/web/src/app/(app)/units/page.tsx`, `apps/web/src/components/units/units-view.tsx`, `apps/web/src/components/units/units-table.tsx`, `apps/web/src/lib/units-queries.ts`, `e2e/units.spec.ts`
- Modify: `apps/web/src/lib/nav.ts`, `apps/web/src/lib/nav.test.ts`, `apps/web/src/server/auth/access.ts`, `apps/web/src/styles/tokens.css`, `apps/web/src/app/globals.css`, `en.ts`

**Interfaces:**
- Consumes: Task 3 (`orderUnits`, `statusBox`, `classChip`, types), `useUnitsMaster`, `useFleets`, `useOperators`, `useDelayCodes`, `reasonText`, `useUnitsField`, `useUnits`, `liveOperator` (konfirmasi apakah dipakai: Operator = yang login saja), `StatusBadge`, `EmptyState`/`ErrorState`/`LoadingRows`.
- Produces:
  - `currentKeys(): Promise<AccessKey[]>` di `server/auth/access.ts`: kunci yang boleh untuk user login (`ACCESS_KEYS.filter(k => canAccess(access, role, k))`), `[]` kalau belum login.
  - `useUnitsSummary()` (`['units-summary']`, `refetchInterval: 60_000`) dan `useUnitTab<T>(id: string, endpoint: 'performance' | 'fuel' | 'safety' | 'maintenance', period: UnitPeriod)` (`['unit-tab', id, endpoint, period]`, `staleTime: 30_000`) di `lib/units-queries.ts` (`'use client'`).
  - `UnitsView({ canProduction, canFuel }: { canProduction: boolean; canFuel: boolean })`.
  - Token `--row-alt` (tema gelap dan terang, `color-mix(in srgb, var(--ink) 4%, transparent)` gelap, 3% terang; sesuaikan visual) + `--color-row-alt` di `@theme`; kelas `even:bg-row-alt`.
  - `NAV.units = { href: '/units', short: 'Unit' }`.

- [ ] **Step 1: Tes gagal** `nav.test.ts`: menu safety jadi `['live', 'units', 'alerts', 'attendance', 'cameras', 'chat', 'safety', 'playback', 'reports']`; `menuForPath('/units/DT-103')?.key` -> `'units'`. E2E `e2e/units.spec.ts` (login `dispatcher` lewat `login()` dari `e2e/helpers.ts`):
  - `daftar unit: 38 baris, cari, chip, buka detail`: `/units`, `tbody tr` = 38; isi kotak cari `DT-10` -> 7; kosongkan, chip `Excavator` -> 5, chip `Support` -> 7, chip `Semua` -> 38; kotak `Operasi`: `aria-pressed="true"` dan jumlah baris = angka di kotak saat diklik, klik lagi -> 38; saringan yang tidak cocok (`zzz`) -> teks `Tidak ada unit yang cocok`, tombol `Hapus saringan` -> 38; klik baris DT-103 -> URL `/units/DT-103` (halaman detail menyusul Task 9, cukup URL).
  - `urutan beku`: klik header `HM` -> `aria-sort="ascending"`; catat 10 id teratas, tunggu 10 detik, id sama persis.
  - `export`: tombol `Export Excel` -> event download, `suggestedFilename()` cocok `/^unit-\d{4}-\d{2}-\d{2}-(DS|NS)\.xlsx$/`.
  - `kolom ikut hak akses`: login `maintenance` -> header `Fuel shift` ada, `Produksi` tidak; login `safety` -> keduanya tidak ada.
- [ ] **Step 2:** `pnpm vitest run apps/web/src/lib/nav.test.ts` dan `pnpm e2e e2e/units.spec.ts` -> FAIL.
- [ ] **Step 3: Implementasi.** `page.tsx` (server): `currentKeys()`, `generateMetadata = pageTitle('Unit')`, `<Suspense fallback={<LoadingRows rows={8} />}>`. `UnitsView`: 4 kotak hitungan (`role="group"`, tombol `aria-pressed`, jumlah dari `useUnitsField('st')` + `statusBox`), cari, chip, pilih fleet (`select.tsx`), tombol Export (`/api/units/export?ids=` sesuai urutan tampil, nonaktif kalau 0 baris). Urutan: `order` disimpan di state, dihitung `orderUnits(rows snapshot dari useUnits.getState(), filters, sort)` cuma saat `filters`/`sort` berubah atau master/live pertama kali siap; isi sel per baris langganan field (`useUnits((s) => s.units[id]?.st)` dkk). Baris = `<Link>` ke `/units/{id}` (Enter jalan, bisa tab baru). Header `aria-sort`, lengket. Kolom Produksi `fmtQty(volume, materialUnit)`, Fuel shift `fmtQty(L, 'L')`, HM `fmtNumber(hm, 1)`, angka `tabular`. Teks baru ke `en.ts`.
- [ ] **Step 4:** Tes PASS. Screenshot `/units` 1280 dan 1920 px tema gelap (Playwright MCP atau `page.screenshot` ke `output/screenshots/units-*.png`), cek jarak lega dan zebra tipis.
- [ ] **Step 5:** `pnpm typecheck && pnpm lint && pnpm test`, commit `feat(units): unit list page with live table, filters and export`.

---

### Task 9: Halaman detail: kerangka, kolom kiri live, peta mini, Peta Live `?unit=`

**Files:**
- Create: `apps/web/src/app/(app)/units/[id]/page.tsx`, `apps/web/src/app/(app)/units/[id]/not-found.tsx`, `apps/web/src/components/units/unit-detail-view.tsx`, `apps/web/src/components/units/unit-live-column.tsx`, `apps/web/src/components/units/unit-mini-map.tsx`
- Modify: `apps/web/src/components/map/points-map.tsx`, `apps/web/src/app/(app)/live/page.tsx`, `apps/web/src/components/live/live-view.tsx`, `e2e/units.spec.ts`, `en.ts`

**Interfaces:**
- Consumes: `currentKeys`, `unitClass` atau `unitExists`, `allowedTabs`, `pickTab`, `pickPeriod`, `PERIOD_LABEL`, `TAB_LABEL`, `useUnitStats` (sekarang dengan `hmLast`, `loginAt`), `useUnitsMaster` (`ratedPayloadT`), `useFleets`, `LoadBadge`, `StatusBadge`, `ACTIVITY_LABEL`, `CLASS_LABEL`.
- Produces:
  - `UnitDetailView({ unitId, keys }: { unitId: string; keys: AccessKey[] })`: baca `?tab` dan `?period` (`useSearchParams`), ganti lewat `router.replace(..., { scroll: false })`; tab `Tabs` (`components/ui/tabs.tsx`) cuma `allowedTabs(keys)`; isi tab placeholder `EmptyState` sampai Task 10 sampai 12 (tab dimuat saat dibuka saja); tanpa tab sama sekali -> `EmptyState` `Role ini belum boleh membuka data detail unit`.
  - `UnitLiveColumn({ unitId, canPlayback }: { unitId: string; canPlayback: boolean })`: isi 4a spec (identitas + HM `u.hm ?? stats.hmLast`, status + alasan + sejak, aktivitas, `LoadBadge` untuk dump truck, speed/batas, operator + jam login `loginAt ?? stats.loginAt`, fleet + excavator pasangan dari `useFleets`, `fuelLph`), tombol Chat, Dispatch, Playback (link sama dengan `unit-detail.tsx`).
  - `PointsMap` dapat prop opsional `focus?: { lon: number; lat: number }` (saat berubah dan peta siap: `jumpTo({ center, zoom: 15 })`) dan `interactive?: boolean` (default `true`, diteruskan ke konstruktor `Map`).
  - `UnitMiniMap({ unitId })`: langganan `lat`/`lon` unit saja, satu titik, `interactive={false}`, dibungkus `<Link href="/live?unit={id}" aria-label={tr('Buka {0} di Peta Live', id)}>`; tanpa posisi -> teks `Posisi unit belum ada`.
  - `LivePage` jadi async: baca `searchParams.unit` (validasi pola id), `canUnits = (await currentKeys()).includes('units')`, `<LiveView initialUnit={...} canUnits={...} />`; `LiveView` `useEffect` sekali: `select(initialUnit, true)`; `canUnits` diteruskan ke `UnitDetail` (dipakai Task 12).
  - `[id]/page.tsx`: id tidak lolos pola atau unit tidak ada -> `notFound()`; `not-found.tsx`: judul `Unit tidak ditemukan`, deskripsi `Kode unit salah atau unit sudah tidak aktif.`, link `Kembali ke daftar unit` ke `/units`. Judul halaman `pageTitle` dengan kode unit (konfirmasi bentuk `pageTitle` untuk teks dinamis).

- [ ] **Step 1: Tes gagal** di `e2e/units.spec.ts`:
  - `detail: kolom kiri, tab, peta mini ke Peta Live`: login dispatcher, `/units/DT-103` -> heading `DT-103`, 5 tab (`Kinerja`, `Fuel`, `Keselamatan`, `Perawatan`, `Riwayat`), tombol periode `Kemarin` -> URL berisi `period=yesterday` dan `aria-pressed="true"`; link peta mini `href="/live?unit=DT-103"`, diklik -> region `Detail DT-103` tampil, tombol `Mengikuti` `aria-pressed="true"`.
  - `unit tidak ada`: `/units/XX-999` dan `/units/xx-1` -> teks `Unit tidak ditemukan`, link `Kembali ke daftar unit` -> `/units`.
  - `tab ikut hak akses`: login `maintenance`, `/units/DT-103?tab=kinerja` -> tab cuma `Fuel`, `Perawatan`, `Riwayat`, tab terpilih `Fuel`; `page.request.get('/api/units/DT-103/performance?period=shift')` -> 403; `page.request.get('/api/units/DT-103/fuel?period=foo')` -> 400; `page.request.get('/api/units/DT-999/fuel')` -> 404.
- [ ] **Step 2:** `pnpm e2e e2e/units.spec.ts` -> FAIL.
- [ ] **Step 3:** Implementasi. Konfirmasi Peta Live benar-benar mengikuti unit yang dipilih dari URL (kamera bergerak walau data live datang setelah `select`); kalau tidak, perbaiki di tempat follow ditangani (cari `followUnit`).
- [ ] **Step 4:** Tes PASS; cek visual `/units/DT-103` 1280 dan 1920 px gelap, peta mini tidak render ulang kalau unit diam (Performance panel atau log `setData`).
- [ ] **Step 5:** `pnpm typecheck && pnpm lint && pnpm test`, commit `feat(units): unit detail page with live column and mini map, live map reads ?unit=`.

---

### Task 10: Tab Kinerja dan Fuel

**Files:**
- Create: `apps/web/src/components/units/tab-performance.tsx`, `apps/web/src/components/units/tab-fuel.tsx`
- Modify: `unit-detail-view.tsx`, `e2e/units.spec.ts`, `en.ts`

**Interfaces:**
- Consumes: `useUnitTab<UnitPerformance>(id, 'performance', period)`, `useUnitTab<UnitFuel>(id, 'fuel', period)` (tipe diimpor sebagai `type` dari `unit-tabs.service.ts`, pola `UnitHistory` di `lib/queries.ts`), `Chart` (`components/charts/chart.tsx`, prop `build`, `title`, `table`).
- Produces: `TabPerformance({ unitId, period })`, `TabFuel({ unitId, period })`.
  - Kinerja: kartu Ritase (excavator: kartu Produksi dimuat, tanpa Ritase), Produksi, Rit/jam, Waktu siklus rata-rata; kartu PA, MA, UA, EU (`fmtPct`); jam Operasi/Standby/Delay/Breakdown (`fmtQty(s / 3600, tr('jam'), 1)`); grafik bar waktu rata-rata per fase (label `Antri muat`, `Muat`, `Angkut`, `Antri buang`, `Buang`, `Kembali`, menit) cuma truk; grafik bar ritase per hari cuma `7d`/`30d` (excavator: volume per hari).
  - Fuel: kartu Total liter, L/jam, L/BCM (satuan ikut `materialUnit`: `L/BCM` atau `L/ton`), Fuel saat idle; grafik bar per jam atau per hari (`bucket`); tabel isi fuel (Jam, Liter, HM, Sumber, Fuelman).
  - Tiap tab: `LoadingRows`, `ErrorState` (`onRetry`), kosong (`EmptyState`: `Belum ada ritase di periode ini` / `Belum ada pemakaian fuel di periode ini`); angka null tampil `-`.

- [ ] **Step 1: Tes gagal** e2e `tab kinerja dan fuel tampil tanpa error`: dispatcher, `/units/DT-103?tab=kinerja&period=7d` -> teks `PA` dan `Rit/jam` tampil, tidak ada `role=alert` di panel tab; tab `Fuel` -> teks `L/jam` tampil, tanpa `role=alert`; `/units/EX-01?tab=kinerja` -> tidak ada teks `Antri muat`.
- [ ] **Step 2:** `pnpm e2e e2e/units.spec.ts` -> FAIL.
- [ ] **Step 3:** Implementasi + kamus EN.
- [ ] **Step 4:** Tes PASS; cek visual kedua tab 1280 px gelap.
- [ ] **Step 5:** `pnpm typecheck && pnpm lint && pnpm test`, commit `feat(units): performance and fuel tabs`.

---

### Task 11: Tab Keselamatan dan Perawatan

**Files:**
- Create: `apps/web/src/components/units/tab-safety.tsx`, `apps/web/src/components/units/tab-maintenance.tsx`
- Modify: `unit-detail-view.tsx`, `e2e/units.spec.ts`, `en.ts`

**Interfaces:**
- Consumes: `useUnitTab<UnitSafety>`, `useUnitTab<UnitMaintenance>`, `P2H_SECTIONS` (`lib/p2h.ts`, label item dari kunci `p2hFailed`), `fitRiskLabel` (`lib/fit-check.ts`), `BREAKDOWN_STATUS` (sekarang di `unit-history.tsx`; pindahkan ke `lib/status.ts` supaya dipakai dua tab).
- Produces: `TabSafety({ unitId, period })`, `TabMaintenance({ unitId, period })`.
  - Keselamatan: kartu jumlah Overspeed, Alert kelelahan, P2H tidak lolos; tabel overspeed (Jam, Lokasi, Speed / batas, Tingkat, Operator); tabel kelelahan; tabel sesi (Login, Operator, P2H Lolos/Tidak lolos/Belum + item gagal, Bugar selamat Fit/Berisiko + risiko).
  - Perawatan: kartu MTBF (`fmtQty(mtbfH, tr('jam'), 1)`), MTTR, Jumlah breakdown; `count === 0` -> teks `Belum ada breakdown` di kartu MTBF/MTTR; tabel breakdown (Kategori, Keterangan, Dilaporkan, Selesai, Lama, HMBD, HM selesai, Jam mesin saat perbaikan, Status).

- [ ] **Step 1: Tes gagal** e2e `tab keselamatan dan perawatan tampil tanpa error`: dispatcher, `/units/DT-103?tab=keselamatan&period=30d` -> teks `Overspeed` tampil, tanpa `role=alert`; tab `Perawatan` -> teks `MTBF` dan header `HMBD` tampil (atau `Belum ada breakdown` kalau kosong), tanpa `role=alert`.
- [ ] **Step 2:** `pnpm e2e e2e/units.spec.ts` -> FAIL.
- [ ] **Step 3:** Implementasi + kamus EN.
- [ ] **Step 4:** Tes PASS; cek visual 1280 px gelap.
- [ ] **Step 5:** `pnpm typecheck && pnpm lint && pnpm test`, commit `feat(units): safety and maintenance tabs`.

---

### Task 12: Tab Riwayat, tombol Buka detail, dialog Riwayat dihapus

**Files:**
- Create: `apps/web/src/components/units/tab-history.tsx` (dipindah dari `components/live/unit-history.tsx` dengan `git mv`)
- Modify: `apps/web/src/components/live/unit-detail.tsx`, `apps/web/src/components/live/live-view.tsx`, `unit-detail-view.tsx`, `e2e/units.spec.ts`, `e2e/i18n.spec.ts`, `en.ts` (hapus kunci yang tidak terpakai lagi kalau tes kamus memintanya)
- Delete: `e2e/unit-history.spec.ts` (`git rm`; isinya pindah ke `units.spec.ts`)

**Interfaces:**
- Consumes: `useUnitHistory(id, days, enabled, offset)`, `HISTORY_RANGE`.
- Produces:
  - `TabHistory({ unitId, period, canPlayback }: { unitId: string; period: UnitPeriod; canPlayback: boolean })`: isi `HistoryBody` lama tanpa `Dialog`/`RANGES`, rentang dari `HISTORY_RANGE[period]`, judul kecil `{dari} sampai {sampai} WITA`, tombol Playback (`/playback?unit=`) kalau `canPlayback`.
  - `UnitDetail` prop `canUnits: boolean`; `UnitHistoryButton` diganti `<Button asChild><Link href="/units/{id}">Buka detail</Link></Button>` (cuma kalau `canUnits`). Tidak ada lagi impor `unit-history`.

- [ ] **Step 1: Tes gagal** e2e:
  - `peta live: Buka detail`: dispatcher `/live`, klik DT-103 di region `Armada`, tombol `Buka detail` -> URL `/units/DT-103`; tidak ada tombol `Riwayat` di panel detail.
  - `tab riwayat: Kemarin` (pengganti `unit-history.spec.ts`): `/units/DT-103?tab=riwayat`, teks `Status per hari`; klik periode `Kemarin` -> respon `/history?days=1&offset=1` ok, teks `per jam operasi` tampil, kartu ringkasan menempel tepi kanan grid (cek `gap < 2` yang sama dengan spec lama).
  - `i18n.spec.ts`: tambah `'/units'` dan `'/units/DT-103'` ke daftar halaman.
- [ ] **Step 2:** `pnpm e2e e2e/units.spec.ts e2e/i18n.spec.ts` -> FAIL.
- [ ] **Step 3:** Implementasi; `git rm e2e/unit-history.spec.ts`.
- [ ] **Step 4:** Tes PASS; `pnpm e2e e2e/smoke.spec.ts e2e/access.spec.ts` tetap hijau.
- [ ] **Step 5:** `pnpm typecheck && pnpm lint && pnpm test`, commit `feat(units): history tab replaces the history dialog, open detail from live map`.

---

### Task 13: Docs, PROGRESS, verifikasi akhir

**Files:**
- Modify: `docs/02-features.md`, `docs/04-architecture.md` (daftar API: `/api/units/summary`, `/api/units/export`, `/api/units/:id/performance|fuel|safety|maintenance`, akses per tab), `docs/06-design-system.md` (pola tabel lega + token `--row-alt`), `docs/migration/inventory-backend.md`, `docs/migration/inventory-frontend.md`, `docs/14-feedback-meeting-8-nov.md` (centang U-3 + pointer), `docs/15-site-editor-meeting-12-nov.md` (A.8 / E: U-3 selesai, menunggu tes Abel), `PROGRESS.md` (catatan sesi, asumsi dari "Keputusan rencana" yang belum ada di spec)

- [ ] **Step 1:** Grep `.md` yang di-track untuk `UnitHistoryButton`, `unit-history`, `dialog Riwayat`, `Riwayat (dialog)`; betulkan yang jadi salah.
- [ ] **Step 2:** Tulis perubahan docs di atas; tanpa em/en dash.
- [ ] **Step 3:** Jalankan agen `docs-sweep` dengan daftar file yang berubah di branch ini (perubahan besar: migration, route API baru); betulkan temuannya.
- [ ] **Step 4:** Verifikasi penuh: `pnpm typecheck && pnpm lint && pnpm test` hijau; `pnpm e2e e2e/units.spec.ts e2e/i18n.spec.ts e2e/access.spec.ts e2e/smoke.spec.ts` hijau; screenshot akhir `/units` dan `/units/DT-103` (tiap tab) di 1280 dan 1920 px tema gelap ke `output/screenshots/`.
- [ ] **Step 5:** Commit `docs: unit list and detail (U-3)`. Cek `git log --format=%B main..HEAD` tanpa baris atribusi Claude. Jangan push.

---

## Self-review

- **Cakupan spec:** 3 (daftar) -> Task 3, 4, 7, 8; 4a -> Task 4, 9; 4b -> Task 3, 9; 4c tab 1 sampai 5 -> Task 5, 6, 10, 11, 12; hak akses per tab -> Task 2, 5, 6, 8, 9; 5 (Peta Live, kunci akses) -> Task 2, 9, 12; 6 (backend) -> Task 4 sampai 7; 7 (batasan, peta mini 20 fps) -> Global Constraints, Task 9; 8 (tes) -> tiap task + Task 13; 9 (docs) -> Task 13. Anti tujuan "urutan loncat" -> Task 3 + Task 8; "dua tempat riwayat" -> Task 12.
- **Konsistensi tipe:** `UnitRange` (Task 3) dipakai Task 4 sampai 7; `PeriodOut` didefinisikan Task 5 dan dipakai Task 6; `UnitSummaryRow` Task 4 -> Task 7, 8; `tabController` Task 5 diperluas Task 6; `currentKeys` Task 8 dipakai Task 9, 12; `canUnits` Task 9 dipakai Task 12.
- **Tidak ada jenis grafik baru**, jadi `echarts-setup.ts` tidak berubah (bar + line sudah terdaftar).
