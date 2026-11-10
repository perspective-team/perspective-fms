# Kehadiran operator (absen): rencana implementasi

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Control room punya layar Kehadiran per tanggal + shift (tepat waktu, terlambat, belum/tidak hadir, di luar jadwal, pulang, pengganti, pindah unit) dengan laci rincian dan Excel; operator yang login/pulang langsung terlihat di control room; operator simulasi dan histori 30 hari ikut absen tanpa mengubah angka produksi.

**Architecture:** Aturan status murni di `packages/domain/src/attendance.ts`, dipakai layar, Excel, dan tes. `operator_session` dapat kolom `source` (`tablet` | `sim`): simulator mengirim `sim_operator_session` lewat `evt:ops`, worker yang menulis baris `source = 'sim'` tanpa HM, seed histori membuat sesi yang sama. Web: modul `attendance` (satu query roster + sesi + P2H, baris dihitung fungsi domain); event UI `operator_changed` dari web (login, unit ditahan) dan worker (sesi sim, timeout) memperbarui store live dan layar. Semua cek "dipegang tablet" memakai `source = 'tablet'`.

**Tech Stack:** TypeScript strict, Next.js App Router, React 19, Zod, `postgres` raw SQL, dbmate, ioredis, Zustand, TanStack Query, exceljs, Vitest, Playwright, Biome.

**Spec:** `docs/superpowers/specs/2026-11-07-kehadiran-design.md` (keputusannya final). Kontrak fitur yang mendarat lebih dulu, jangan direncanakan ulang: `2026-11-07-shift-selesai-toast-design.md` + rencana `docs/superpowers/plans/2026-11-07-shift-selesai-toast.md` Task 6 sampai 11, `2026-11-07-hak-akses-developer-design.md`, `2026-11-07-jam-shift-design.md`, `2026-11-07-arahan-penugasan-design.md`, `2026-11-07-material-design.md`.

## Global Constraints

- Backend: route -> controller (Zod + `requireAccess('attendance')`) -> service -> repository, modul `apps/web/src/server/modules/attendance/`. SQL tagged template, selalu parameterized.
- Migration baru `infra/db/migrations/20261108050000_attendance.sql` (`-- migrate:up` / `-- migrate:down`): `operator_session.source text NOT NULL DEFAULT 'tablet' CHECK (source IN ('tablet','sim'))`, index `operator_session (shift_date, shift_code)`, baris `role_access` kunci `attendance` untuk dispatcher, safety, manager, admin (developer sudah `full_access`). Jangan edit migration lama.
- Konstanta satu tempat `packages/domain/src/attendance.ts`: `LATE_GRACE_MIN = 15`, `SIM_LOGIN_MIN_MIN = 2`, `SIM_LOGIN_MAX_MIN = 28`, `SIM_LATE_SHARE = 0.15`. `EARLY_LOGIN_MIN = 60` tetap di `session.ts`. Jeda serah terima simulator tetap 30 menit.
- Operator terjadwal = `unit_roster` crew shift itu (`crewOfShift`: DS crew A, NS crew B) di unit aktif yang punya tablet (`unit.devices->>'tablet' IS NOT NULL`), operator aktif. Hasilnya 36 per shift (LV-01/LV-02 tidak bertablet).
- Sesi sim: `source = 'sim'`, `hm_login`/`hm_logout` selalu null, P2H lolos, logout `end_reason = 'shift_end'`. Cek "unit dipegang operator tablet" selalu `source = 'tablet'`.
- Simulator tidak menulis DB. Keluaran `make sim-check` sama persis dengan baseline Task 0 kecuali baris judul (durasi) dan `Event ops`.
- Event UI `operator_changed { unitId, operatorId, operatorName, sessionId, at }` cuma di kanal umum `ui:events` (web: `publishUi(ev)` tanpa `unitId`; worker: `this.publish(ev)` yang cuma jalan saat `live`).
- Teks UI dan pesan error lewat `tr()` + `apps/web/src/lib/i18n/en.ts`, konstanta modul lewat `localized(...)`, sentence case. Tanpa em dash (U+2014) atau en dash (U+2013) di UI, komentar, dokumen; tanpa titik tengah pemisah meta; tanpa panah di teks tombol.
- Warna lewat token saja (tanpa hex), tanpa `backdrop-blur`. Status selalu ikon + teks + warna. Angka `tabular-nums`, format lewat helper `packages/domain` (`fmtTime`, `fmtDate`, `fmtDuration`, `fmtNumber`, `fmtQty`). Ikuti `docs/06-design-system.md`.
- Tidak ada dependency baru (exceljs sudah ada).
- Stack dev worktree ini: Postgres `localhost:5434`, Redis `localhost:6381`, web `http://localhost:3400` (`make dev`). `make` mengekspor `.env` (DATABASE_URL ke 5434), jadi cek penuh selalu lewat `make check`. Tes satu file: `DATABASE_URL=postgres://fms:fms_dev_pw@localhost:5434/fms?sslmode=disable pnpm vitest run <file>` (default `test-db.ts` port 5433 milik checkout lain). E2E: `BASE_URL=http://localhost:3400 pnpm e2e`.
- Jangan baca atau sentuh `/Users/nexiomacbookpro/Desktop/Tools/Perspective/perspective-fms` (checkout lain).
- Shell (implementer dan subagent): baca/cari pakai Read/Grep/Glob, bukan rangkaian `cat`/`grep`; satu perintah sederhana per panggilan Bash, tanpa `$(...)`, backtick, loop, subshell; ubah file pakai Edit/Write; tanpa `rm -rf`.
- Commit per task: conventional commits Inggris singkat, tanpa baris atribusi Claude apa pun. Jangan ikut commit `CLAUDE.md`, `docs/10-migration-plan.md`, `docs/migration/`, `.env`.
- Sebelum commit tiap task: `make check` hijau.
- "(konfirmasi nama)" = bagian yang bergantung pada fitur yang belum ada di kode saat rencana ditulis: cari dulu di kode, pakai nama sebenarnya, sebut bedanya di laporan task.

## Review Focus

1. Operator login dua kali di shift yang sama (tablet dimuat ulang, atau dipindah lalu kembali ke unitnya): tetap satu baris, status dari login pertama, unit dipakai dan keterangan dari sesi terakhir, durasi tidak dobel. Tes di Task 3.
2. Tanggal/shift tanpa sesi sama sekali (shift berikutnya, tanggal lama) atau query rusak (`date` tanpa `shift`, `2026-02-30`): semua Belum hadir atau Tidak hadir sesuai jam site, query rusak 400 dengan pesan jelas, tidak pernah 500. Tes di Task 3.
3. Ledakan event di pergantian shift (36 logout lalu 36 login, layar Kehadiran terbuka di dua tab): paling banyak satu request ulang per detik per tab, label operator di detail unit tidak tertinggal. Tes di Task 4 dan Task 5.
4. Simulator atau worker restart di tengah serah terima (snapshot hilang, event diulang) dan logout sim untuk sesi yang sudah ditutup login tablet: tidak ada sesi sim dobel, jeda login sama, tidak ada error. Tes di Task 9 dan Task 10.
5. Export Excel dalam mode Inggris: nama sheet, judul, teks status, dan nama file Inggris, baris sama dengan layar. Tes di Task 3.

## Keputusan rencana (celah spec yang diputuskan di sini)

1. Terjadwal cuma unit bertablet (lihat Global Constraints); staf LV-01/LV-02 tidak ikut absen.
2. Event `sim_operator_session` tanpa field `hm`: spec menyebut `hm` di bentuk event, tapi juga memutuskan sesi sim tanpa HM. Field yang selalu diabaikan tidak dibuat.
3. Jeda login sim satu fungsi murni `simLoginDelayMs` untuk simulator dan seed, dengan RNG terpisah (simulator `Rng.fromKey(seed, unit:shiftKey:login)`, seed `new Rng(seed * 7919 + 101)`), jadi gerak simulasi, histori lama, dan kalibrasi tidak bergeser.
4. Sesi sim tidak mengubah atribusi operator di worker (operator sim = roster). Worker cuma mencatat `simOperatorId` untuk `UnitLive.loggedIn`. Login sim membersihkan `noOperator` (unit ditahan yang dilepas simulator di awal shift kembali teratribusi ke roster).
5. Terlambat dibulatkan ke atas: `lateMin = ceil(menit)`, login 06:15:01 tampil "+16 mnt".
6. Keterangan tambahan di luar daftar spec: `logout` teknis = "Keluar {jam}"; sesi yang ditutup login operator itu sendiri di unit lain = "Pindah ke {unit} {jam}" (biasanya cuma terlihat di laci).
7. P2H sim disimpan `{ items: {}, reasons: {}, hm: null, note: null, at, failed: [], source: 'sim' }` (lolos, tanpa daftar poin karena daftar P2H ada di `apps/web`).
8. Daftar `others` tablet memakai crew yang sama dengan daftar roster (di jendela login awal 60 menit: dua crew).
9. Ringkasan sesi histori dihitung di JS dari array histori yang sama (tanpa query per sesi, seed tetap cepat), dijaga tes kesetaraan dengan `sessionSummary`.
10. Operator yang pindah unit lewat kotak cari: unit lamanya tetap dijalankan simulator dan ritasenya tetap teratribusi ke roster sampai shift berikutnya (dicatat di PROGRESS.md > Asumsi).
11. Excel: Operator dan NIK kolom terpisah, label (Pindah unit/Pengganti/Di luar jadwal) kolom sendiri supaya bisa disaring; jam ditulis teks WITA dari helper yang sama dengan layar.
12. E2E tidak bisa memajukan jam ke shift berikutnya; pelepasan unit ditahan di awal shift diuji di `engine.test.ts`.

---

### Task 0: Prasyarat dan angka dasar (tanpa commit)

- [ ] **Step 1: Cek prasyarat (konfirmasi nama).** Harus sudah ada di branch: `apps/worker/src/sessions.ts` (`closeTimedOutSessions`, `applySessionEvent`, `LiveUnit.noOperator`, interval 60 detik di `main.ts`); `SimUnit.held`, `setTablet(unitId, attached, hold?)`, `reset()` melepas held; `e2e/shift-end.spec.ts` (+ helper tablet kalau diekstrak); tabel `role`/`role_access`, bentuk baru `users.json > role_access`, katalog akses (`packages/shared/src/access.ts`); `shiftAt`/`shiftByDate` ikut jadwal; `POST /api/tablet/start-work`, query lencana Siap/Belum diterima, aturan breakdown selesai ke S06; migration material. Ada yang belum: berhenti dan lapor.
- [ ] **Step 2:** Stack jalan (`make dev`, web 3400), `make check` hijau.
- [ ] **Step 3: Baseline simulator.** `pnpm sim:check > output/sim-check-before.txt`, baca filenya, catat OB, batubara, overspeed, idle, suspect, fuel ratio (bandingkan PROGRESS.md > Asumsi: OB ~12.600 BCM, batubara ~2.080 ton, overspeed 5 sampai 10, idle 1 sampai 3, suspect 0, F1 0,75, F3 0,58).
- [ ] **Step 4: Baseline seed.** `make seed`, catat `Histori 30 hari (X dtk)` dan `Seed selesai dalam Y dtk`, lalu jalankan ulang `make dev`.

---

### Task 1: Aturan kehadiran murni + tipe bersama

**Files:**
- Create: `packages/domain/src/attendance.ts`, `packages/domain/src/attendance.test.ts`
- Modify: `packages/domain/src/index.ts`, `packages/shared/src/domain-enums.ts`, `packages/shared/src/events.ts`, `packages/shared/src/ui-events.ts`, `packages/shared/src/session.test.ts`, `apps/worker/src/processor.ts` (`liveUnits`)

**Interfaces:**
- Produces:
  - `domain-enums.ts`: `SESSION_SOURCES = ['tablet', 'sim'] as const` / `SessionSource`; `ATTENDANCE_STATUSES = ['on_time', 'late', 'not_yet', 'absent', 'off_schedule'] as const` / `AttendanceStatus`; `ATTENDANCE_TAGS = ['moved', 'substitute', 'off_schedule'] as const` / `AttendanceTag`.
  - `opsEventSchema` tambah `{ ...base, type: z.literal('sim_operator_session'), unitId: z.string(), operatorId: z.string(), action: z.enum(['login', 'logout']) }`.
  - `ui-events.ts`: `type OperatorChanged = { unitId: string; operatorId: string | null; operatorName: string | null; sessionId: number | null; at: string }`; `UiEvent` tambah `{ type: 'operator_changed'; data: OperatorChanged }`; `UnitLive.loggedIn: boolean` (true: `operatorId` sedang login lewat sesi tablet atau sim; false: `operatorId` roster terjadwal atau null). Worker sementara mengisi `Boolean(u.sessionOperatorId)`; Task 9 menambah sesi sim.
  - `attendanceStatus(p: { scheduled: boolean; logins: readonly Date[]; shiftStart: Date; shiftEnd: Date; now: Date }): { status: AttendanceStatus; lateMin: number | null; firstLoginAt: Date | null }`. Login pertama = paling awal. Terjadwal + login: `first - shiftStart <= LATE_GRACE_MIN` menit -> `on_time` (login sebelum shift juga), selain itu `late` dengan `lateMin = Math.ceil(selisih menit)`. Terjadwal tanpa login: `now < shiftEnd` -> `not_yet`, selain itu `absent`. Tidak terjadwal -> `off_schedule`.
  - `attendanceTag(p: { scheduled: boolean; scheduledUnitId: string | null; usedUnitId: string | null; spare: boolean; operatorCrew: Crew; shiftCrew: Crew }): AttendanceTag | null`: terjadwal + `usedUnitId` ada dan beda dari `scheduledUnitId` -> `moved`; tidak terjadwal + `spare` + crew sama -> `substitute`; tidak terjadwal lainnya -> `off_schedule`; selain itu null.
  - `simLoginDelayMs(u1: number, u2: number): number` (u1, u2 di [0,1), dibulatkan ke detik penuh): `u1 < SIM_LATE_SHARE` -> `15 mnt + 1 dtk + u2 * (13 mnt - 1 dtk)`, selain itu `2 mnt + u2 * 13 mnt`. Tepat waktu 2:00 sampai 15:00, terlambat 15:01 sampai 28:00.

- [ ] **Step 1: Tulis tes gagal** `attendance.test.ts` (DS 2026-11-07 dari `shiftByDate`: mulai `2026-11-06T22:00:00Z`, selesai `2026-11-07T10:00:00Z`):
  - `tepat di batas 15 menit`: login `22:15:00Z` -> `on_time`, `lateMin` null; `22:15:01Z` -> `late`, 16; `22:23:00Z` -> `late`, 23.
  - `login sebelum shift masuk shift itu dan tepat waktu`: NS 2026-11-07 (mulai `10:00Z`), login `09:50Z` -> `on_time`.
  - `belum hadir sampai tepat jam selesai`: tanpa login, now = selesai - 1 ms -> `not_yet`; now = selesai -> `absent`.
  - `di luar jadwal`: `scheduled: false`, login `22:40Z` -> `off_schedule`, `lateMin` null.
  - `banyak sesi pakai login paling awal`: logins `[23:10Z, 22:05Z]` -> `firstLoginAt` `22:05Z`, `on_time`.
  - `attendanceTag`: terjadwal DT-103 dipakai DT-305 -> `moved`; terjadwal dipakai unitnya -> null; terjadwal tanpa sesi -> null; cadangan crew A di DS -> `substitute`; operator crew B di DS -> `off_schedule`; cadangan crew B di DS -> `off_schedule`.
  - `simLoginDelayMs`: `(0.5, 0)` = 120000; `(0.5, 0.999999)` = 900000; `(0.1, 0)` = 901000; `(0.1, 0.999999)` = 1680000; hasil selalu kelipatan 1000.
  - `sebaran jeda`: 10.000 sampel dari mulberry32 lokal seed 42 -> porsi > 900000 di [0,13; 0,17], min >= 120000, max <= 1680000.
  - `session.test.ts`: `sim_operator_session` login dan logout lolos; `action: 'pause'` ditolak; tanpa `operatorId` ditolak.
- [ ] **Step 2:** `pnpm vitest run packages/domain/src/attendance.test.ts` -> FAIL (modul belum ada).
- [ ] **Step 3:** Implementasi + export; tambah enum, event, `UnitLive.loggedIn`, isi di `liveUnits` worker; perbaiki fixture `UnitLive` yang diminta typecheck.
- [ ] **Step 4:** Tes PASS, `make check` hijau.
- [ ] **Step 5:** Commit `feat(domain): attendance status rules and sim login jitter`.

---

### Task 2: Migration, kunci akses, repo sesi per sumber

**Files:**
- Create: `infra/db/migrations/20261108050000_attendance.sql`
- Modify: `data/master/users.json`, `packages/db/src/repo/sessions.ts`, `packages/db/src/repo/sessions.test.ts`, `packages/db/src/test-db.ts`, fixture `OpenSessionRow` di `apps/web/src/server/modules/tablet/*.test.ts` dan tes worker (tambah `source: 'tablet'`)

**Interfaces:**
- Consumes: Task 1 (`SessionSource`), `closeSessionWithSummary`, `shiftByDate`.
- Produces:
  - `OpenSessionRow.source: SessionSource`.
  - `openSessions(sql, filter?: { unitId?: string; operatorId?: string; source?: SessionSource })`: unit/operator tetap OR, `source` di-AND.
  - `unitMaxHm` dan `fillMissingHmEnd` cuma melihat `source = 'tablet'` (di `fillMissingHmEnd` filternya di dalam CTE `last`).
  - `unitKindOf(role: string | null, cls: string): SessionUnitKind` (aturan sama dengan SQL `unitKind`, dipakai seed).
  - `simP2h(at: Date)` -> `{ items: {}, reasons: {}, hm: null, note: null, at: at.toISOString(), failed: [], source: 'sim' }`.
  - `openSimSession(sql, p: { unitId: string; operatorId: string; at: Date; shiftDate: string; shiftCode: ShiftCode }): Promise<{ id: number; created: boolean; operatorName: string } | null>`, urutan: (1) ada sesi `tablet` terbuka di unit itu atau milik operator itu -> null; (2) sudah ada sesi `sim` (unit, operator) yang terbuka atau `login_at = at` -> `{ id, created: false }`; (3) sesi `sim` terbuka lain di unit itu atau milik operator itu -> `closeSessionWithSummary` reason `replaced`, hm null, `lastSeenAt` null, di `at`; (4) INSERT `source 'sim'`, `p2h = simP2h(at)`, HM null -> `created: true`.
  - `closeSimSession(sql, p: { unitId: string; operatorId: string; at: Date }): Promise<OpenSessionRow | null>`: sesi sim terbuka (unit, operator) ditutup `shift_end`, hm null.
  - `closeEndedSimSessions(sql, p: { now: Date }): Promise<OpenSessionRow[]>`: sesi sim terbuka dengan `shiftByDate(shiftDate, shiftCode).end <= now` ditutup `shift_end` di jam selesai shift itu.
  - `dbReady()` cek kolom `operator_session.source` (bukan `end_reason`).

- [ ] **Step 1: Migration** (isi di Global Constraints). `migrate:down`: `UPDATE role SET home_key = 'live' WHERE home_key = 'attendance'`, hapus baris `role_access` kunci `attendance`, drop index, drop kolom. Nama tabel/kolom akses (konfirmasi nama). `make migrate` sukses; `docker compose run --rm migrate rollback`, lalu `make migrate` lagi, sukses.
- [ ] **Step 2:** `users.json`: kunci `attendance` di dispatcher, safety, manager, admin (bentuk hak-akses). Jalankan tes kesetaraan seed vs migration milik hak-akses (cari `role_access` di `*.test.ts`) -> hijau. Katalog akses dan menu rail menunggu Task 5: link rail tidak boleh muncul sebelum halamannya ada (kalau katalog sendiri yang membuat link rail, tunda baris katalog ke Task 5).
- [ ] **Step 3: Tes gagal** di `sessions.test.ts` (withRollback, `DAY = '2020-03-02'`, helper yang ada; tambah parameter `source` dan `operator` di `insertSession`; stack dev punya sesi live, jadi tiap tes menghapus dulu sesi unit/operator ujinya di dalam transaksi seperti tes `openSessions` yang ada):
  - `openSessions: filter source di-AND dengan unit/operator`: sim + tablet terbuka di DT-101, sim di DT-102 -> `{ unitId: 'DT-101', source: 'sim' }` cuma sim DT-101; `{ source: 'tablet' }` tanpa baris sim; tiap baris punya `source`.
  - `unitMaxHm mengabaikan sesi sim`: sim dengan `hm_logout 999` -> hasil HM tablet.
  - `fillMissingHmEnd tidak mengisi sesi sim`: sesi tertutup terakhir di unit = sim `replaced` tanpa HM -> baris sim tetap null; yang terisi sesi tablet `replaced` sebelumnya.
  - `openSimSession`: buat baru (`created true`, `source 'sim'`, HM null, `p2h.failed` `[]`); panggilan ulang -> `created false`, id sama, satu baris; tablet terbuka di unit -> null; tablet milik operator di unit lain -> null; sim operator lain terbuka di unit -> ditutup `replaced` di `at`, baru dibuat; ulang dengan `login_at` sama setelah sesi ditutup -> `created false`.
  - `closeSimSession`: tertutup `shift_end`, HM null, `summary.workSeconds` = logout - login; panggilan kedua -> null.
  - `closeEndedSimSessions`: now `2020-03-02T12:00:00Z` -> sim DS DAY tertutup di `2020-03-02T10:00:00Z`; sim NS DAY dan tablet DS DAY tidak tersentuh.
- [ ] **Step 4:** `DATABASE_URL=postgres://fms:fms_dev_pw@localhost:5434/fms?sslmode=disable pnpm vitest run packages/db/src/repo/sessions.test.ts` -> FAIL; implementasi; PASS.
- [ ] **Step 5:** `make check` hijau. Commit `feat(db): session source, sim sessions and attendance access key`.

---

### Task 3: API Kehadiran (layar, rincian, Excel)

**Files:**
- Create: `apps/web/src/lib/attendance.ts`, `apps/web/src/lib/attendance.test.ts`, `apps/web/src/server/modules/attendance/attendance.schema.ts`, `attendance.repository.ts`, `attendance.rows.ts`, `attendance.rows.test.ts`, `attendance.service.ts`, `attendance.controller.ts`, `attendance.test.ts`, route `apps/web/src/app/api/attendance/route.ts`, `apps/web/src/app/api/attendance/export/route.ts`, `apps/web/src/app/api/attendance/operator/[id]/route.ts` (pola `RouteContext` seperti `app/api/alerts/[id]/route.ts`)
- Modify: `apps/web/src/lib/i18n/en.ts`

**Interfaces:**
- Consumes: Task 1, Task 2, `sessionSummary`, `buildWorkbook`/`FMT` (`reports/excel.ts`), `siteNow` (`units/units.controller.ts`), `crewOfShift`, `shiftAt`/`shiftByDate`.
- Produces `lib/attendance.ts` (klien dan server):

```ts
export type AttendanceShift = {
  code: ShiftCode
  name: string
  date: string
  start: string
  end: string
  crew: Crew
}
export type AttendanceSummary = {
  scheduled: number
  onTime: number
  late: number
  notYet: number
  absent: number
  offSchedule: number
}
export type AttendanceNote =
  | { kind: 'working' }
  | { kind: 'shift_end' | 'logout' | 'timeout'; at: string }
  | { kind: 'replaced'; at: string; byName: string | null; toUnitId: string | null }
export type AttendanceRow = {
  operatorId: string
  name: string
  employeeNo: string | null
  crew: Crew
  scheduled: boolean
  scheduledUnitId: string | null
  usedUnitId: string | null
  status: AttendanceStatus
  lateMin: number | null
  tag: AttendanceTag | null
  firstLoginAt: string | null
  lastLogoutAt: string | null
  p2h: 'pass' | 'fail' | 'none'
  hmStart: number | null
  hmEnd: number | null
  workSeconds: number | null
  note: AttendanceNote | null
  sessionCount: number
}
export type AttendanceView = {
  shift: AttendanceShift
  now: string
  summary: AttendanceSummary
  rows: AttendanceRow[]
}
export type AttendanceSessionDetail = {
  id: number
  unitId: string
  source: SessionSource
  loginAt: string
  logoutAt: string | null
  endReason: SessionEndReason | null
  note: AttendanceNote
  hmLogin: number | null
  hmLogout: number | null
  hmLogoutSource: 'operator' | 'next_operator' | null
  p2h: { state: 'pass' | 'fail' | 'none'; failed: { key: string; reason: string | null }[] }
  summary: SessionSummary | null
  summaryLive: boolean
}
export type AttendanceDetail = {
  shift: AttendanceShift
  row: AttendanceRow
  sessions: AttendanceSessionDetail[]
}
```

- Label `localized`: `ATTENDANCE_STATUS_LABEL` (Tepat waktu, Terlambat, Belum hadir, Tidak hadir, Di luar jadwal), `ATTENDANCE_TAG_LABEL` (Pindah unit, Pengganti, Di luar jadwal), `P2H_STATE_LABEL` (Lolos, Tidak lolos, Belum), `SESSION_SOURCE_LABEL` (Tablet, Simulasi).
- `lateText(min: number)` -> `tr('+{0} mnt', min)`; `statusText(r: Pick<AttendanceRow, 'status' | 'lateMin'>)` -> label, terlambat jadi `Terlambat (+23 mnt)`.
- `noteText(note: AttendanceNote | null)`: `working` 'Masih bekerja'; `shift_end` `tr('Pulang {0}', jam)`; `logout` `tr('Keluar {0}', jam)`; `timeout` 'Ditutup otomatis'; `replaced` dengan `byName` `tr('Diganti {0} {1}', nama, jam)`, dengan `toUnitId` `tr('Pindah ke {0} {1}', unit, jam)`, tanpa keduanya `tr('Diganti {0}', jam)`; null `-`. Jam lewat `fmtTime`.
- `ATTENDANCE_FILTERS = ['scheduled', 'on_time', 'late', 'missing', 'off_schedule'] as const` + `matchesFilter(row, f)` (`missing` = `not_yet` + `absent`) + `matchesSearch(row, q)` (nama atau NIK, tanpa beda huruf besar, spasi dirapikan).
- Produces server:
  - Schema: `attendanceQuery = z.object({ date: z.iso.date().optional(), shift: z.enum(SHIFT_CODES).optional() })` + refine dua-duanya ada atau dua-duanya kosong (pesan `tr('Pilih tanggal dan shift sekaligus.')`); `exportQuery` (`date` wajib); `operatorIdParam` regex `/^[A-Z]{3}-\d{2,4}$/`.
  - `RawSession = Omit<AttendanceSessionDetail, 'loginAt' | 'logoutAt' | 'note' | 'p2h' | 'summaryLive'> & { loginAt: Date; logoutAt: Date | null; p2h: { failed?: string[]; reasons?: Record<string, string | null> } | null; next: { operatorId: string; name: string; unitId: string } | null }`, `RawAttendance = { operatorId; name; employeeNo; crew: Crew; role: string; scheduledUnitId: string | null; sessions: RawSession[] }`.
  - `attendanceRaw(p: { shiftDate: string; shiftCode: ShiftCode; crew: Crew; operatorId?: string }): Promise<RawAttendance[]>`, satu query: CTE roster terjadwal + CTE sesi shift itu (JSON camelCase lewat `jsonb_build_object`, termasuk `p2h`, `summary`, dan `next` = sesi lain yang `login_at` = `logout_at` sesi ini dan (unit sama atau operator sama), unit sama didahulukan, cuma untuk `end_reason = 'replaced'`), digabung ke `operator`, `WHERE terjadwal OR punya sesi`. Timestamp JSON diubah jadi `Date` di repository.
  - `attendance.rows.ts` (murni): `sessionNote(s: RawSession, operatorId: string): AttendanceNote`; `buildRow(raw: RawAttendance, ctx: { shiftStart: Date; shiftEnd: Date; shiftCrew: Crew; now: Date }): AttendanceRow` (status dari `attendanceStatus` semua `loginAt`; unit dipakai, P2H, HM, keterangan dari sesi terakhir menurut `loginAt`; tag dari `attendanceTag` dengan `spare = role === 'operator_spare'`; `workSeconds` = jumlah `summary.workSeconds` (atau logout - login) sesi tertutup + `now - loginAt` sesi terbuka, null tanpa sesi); `summarize(rows): AttendanceSummary`; `orderRows(rows)` (terjadwal urut unit terjadwal lalu nama, di luar jadwal di belakang urut jam masuk).
  - Service: `attendance(q): Promise<AttendanceView>` (tanpa date/shift = `shiftAt(await siteNow())`); `operatorDetail(operatorId, q): Promise<AttendanceDetail>` (404 `Errors.notFound(tr('Operator {0} di shift ini', id))` kalau tidak terjadwal dan tanpa sesi; sesi terbuka dapat ringkasan `sessionSummary` sampai sekarang, `summaryLive: true`); `exportAttendance(date): Promise<{ file: Buffer; filename: string }>`: sheet DS lalu NS tanggal itu, nama sheet = nama shift (lewat `trData`), judul `tr('Laporan Kehadiran Operator')`, periode `fmtDate(date)`, nama file `<judul jadi slug seperti reports.controller.ts>-<date>.xlsx`, kolom Operator, NIK, Unit terjadwal, Unit dipakai, Label, Masuk, Status, P2H, HM awal, Pulang, HM akhir, Durasi (jam), Keterangan; urutan baris = layar; teks lewat helper `lib/attendance.ts` yang sama.
  - Route: `GET /api/attendance`, `GET /api/attendance/export`, `GET /api/attendance/operator/[id]`.

- [ ] **Step 1: Tulis tes murni gagal** (`attendance.rows.test.ts`, `lib/attendance.test.ts`):
  - `satu operator dua sesi di unit yang sama: satu baris, status dari login pertama, keterangan dari sesi terakhir, durasi dijumlah` (Review Focus 1).
  - `pindah unit: unit dipakai dari sesi terakhir, tag moved`.
  - `diganti operator lain: note replaced dengan byName`; `ditutup login sendiri di unit lain: note replaced dengan toUnitId`.
  - `keterangan per end_reason dan sesi terbuka` (working, shift_end, logout, timeout).
  - `P2H dari sesi terakhir: none, pass, fail`.
  - `summarize dan orderRows`.
  - `statusText` -> `Terlambat (+23 mnt)`; `noteText` -> `Pulang 18:05`, `Diganti Dedi Kurniawan 19:20`.
  - `attendanceQuery`: `{}` lolos; `{ date: '2026-11-07', shift: 'DS' }` lolos; `{ date: '2026-11-07' }`, `{ date: '2026-02-30', shift: 'DS' }`, `{ date: '2026-11-07', shift: 'XS' }` gagal (Review Focus 2).
- [ ] **Step 2: Tulis tes integrasi gagal** `attendance.test.ts` (mock seperti `tablet/shift-end.test.ts`: `server-only`, `@/server/redis` dengan `hget` jam sim, `@/server/db` ke transaksi `withRollback`; jam WITA `new Date('2020-03-02T06:10:00+08:00')`). Data DS `2020-03-02`:

  | Operator              | Sesi                                                           | Harapan                                 |
  | --------------------- | -------------------------------------------------------------- | --------------------------------------- |
  | OPR-1001 (DT-101)     | sim DT-101 06:10, logout 18:00 `shift_end`                     | `on_time`, Pulang 18:00                 |
  | OPR-1002 (DT-102)     | tablet DT-102 06:23, terbuka                                   | `late` 23, Masih bekerja                |
  | OPR-1003 (DT-103)     | sim DT-103 06:08 `replaced` 07:00; tablet DT-305 07:00 terbuka | `on_time`, `moved`, unit dipakai DT-305 |
  | OPR-1025 (DT-305)     | sim DT-305 06:12 `replaced` 07:00                              | `on_time`, Diganti Dedi Kurniawan 07:00 |
  | OPR-1004 (DT-104)     | tablet DT-104 06:05, `timeout` 20:00                           | `on_time`, Ditutup otomatis             |
  | OPR-1073 (cadangan A) | tablet DT-106 06:40, terbuka                                   | `off_schedule`, `substitute`            |
  | OPR-1037 (crew B)     | tablet DT-107 06:30, terbuka                                   | `off_schedule`, `off_schedule`          |
  - `campuran sesi tablet/sim/replaced/timeout` (jam site DAY 21:00 WITA): tiap operator sesuai tabel; `summary` = `{ scheduled: N, onTime: 4, late: 1, notYet: 0, absent: N - 5, offSchedule: 2 }`, N dihitung dari roster crew A unit bertablet di DB (36).
  - `tanpa tanggal dan shift: shift berjalan dari jam site` (DAY 10:00 WITA) -> shift DS DAY, crew A.
  - `shift berikutnya: semua terjadwal Belum hadir` (NS DAY saat DAY 10:00 WITA); `shift lewat tanpa sesi: semua Tidak hadir` (DS `2020-03-03`, jam site `2020-03-04` 12:00 WITA) (Review Focus 2).
  - `operatorDetail`: OPR-1003 dua sesi, sesi sim HM null dan note `replaced` dengan `toUnitId` DT-305; OPR-1002 `summaryLive: true`, `summary.workSeconds` 52620; OPR-1038 (crew B, tanpa sesi DS) -> 404.
  - `Excel berisi baris yang sama dengan layar`: buka `file` pakai `new ExcelJS.Workbook().xlsx.load(...)`; sheet `Shift Siang` dan `Shift Malam`; baris data DS (mulai baris 5) = `rows.length` layar (N + 2); kolom Status OPR-1002 = `statusText` baris layar.
  - `Excel bahasa Inggris` (di dalam `runWithLocale('en', ...)` dari `@/server/i18n`): sheet `Day Shift`/`Night Shift`, `filename` diawali `operator-attendance-report-2020-03-02`, Status OPR-1002 `Late (+23 min)` (Review Focus 5).
- [ ] **Step 3:** Jalankan dua file tes (perintah satu file di Global Constraints) -> FAIL.
- [ ] **Step 4:** Implementasi + route + entri EN semua teks baru (contoh: Tepat waktu = On time, Terlambat = Late, Belum hadir = Not in yet, Tidak hadir = Absent, Di luar jadwal = Off schedule, Pindah unit = Moved unit, Pengganti = Substitute, `+{0} mnt` = `+{0} min`, Laporan Kehadiran Operator = Operator Attendance Report).
- [ ] **Step 5:** Tes PASS, `make check` hijau (termasuk `i18n.test.ts`). Commit `feat(attendance): attendance API with detail and Excel export`.

---

### Task 4: Operator yang login tampil live di control room

**Files:**
- Create: `apps/web/src/lib/live/operator.ts`, `apps/web/src/lib/live/operator.test.ts`
- Modify: `apps/web/src/lib/live/store.ts`, `apps/web/src/lib/live/store.test.ts`, `apps/web/src/lib/live/connector.tsx`, `apps/web/src/components/live/unit-detail.tsx`, `apps/web/src/components/dispatch/dispatch-board.tsx`, `apps/web/src/lib/i18n/en.ts`

**Interfaces:**
- Consumes: Task 1 (`OperatorChanged`, `UnitLive.loggedIn`).
- Produces:
  - `useUnits` tambah `setOperator(e: OperatorChanged): void`: unit yang sudah ada -> `operatorId = e.operatorId`, `loggedIn = e.operatorId !== null`, `version + 1`; unit tanpa data live -> state tidak berubah.
  - connector `case 'operator_changed'`: `setOperator(ev.data)` lalu `window.dispatchEvent(new CustomEvent('fms:operator', { detail: ev.data }))` (dipakai Task 5).
  - `liveOperator(p: { loggedIn?: boolean; operatorId?: string | null; names?: ReadonlyMap<string, string>; rosterName?: string | null }): { name: string | null; scheduled: boolean }`: login -> nama dari `names` (jatuh ke `operatorId`), `scheduled: false`; tidak login -> `rosterName`, `scheduled: true`.
  - Detail unit (baris Operator) dan kartu truk Dispatch: nama + teks kecil `tr('terjadwal')` (`text-ink-3`) kalau `scheduled`. Kartu langganan `operatorId` dan `loggedIn` unit itu saja (selector per field); peta nama dibuat sekali di `DispatchBoard` dari `useOperators()` lalu diteruskan.

- [ ] **Step 1: Tes gagal:**
  - `store.test.ts`: `setOperator login: operatorId dan loggedIn true`; `setOperator null: loggedIn false`; `unit belum ada: state sama persis`; `applyLite sesudah setOperator tidak menghapus operatorId/loggedIn` (Review Focus 3).
  - `operator.test.ts`: login + nama dikenal; login + nama belum dimuat (pakai id); tidak login + roster (`scheduled true`); semua kosong (`{ name: null, scheduled: true }`).
- [ ] **Step 2:** FAIL. **Step 3:** Implementasi + kamus EN (`terjadwal` = `scheduled`). **Step 4:** PASS, `make check`.
- [ ] **Step 5:** Cek di browser 1280: detail unit dan kartu Dispatch menampilkan nama + "terjadwal" untuk unit tanpa login. Commit `feat(live): show logged-in operator, scheduled one otherwise`.

---

### Task 5: Layar Kehadiran

**Files:**
- Create: `apps/web/src/app/(app)/attendance/page.tsx`, `apps/web/src/components/attendance/attendance-view.tsx`, `attendance-cards.tsx`, `attendance-table.tsx`, `attendance-drawer.tsx`, `apps/web/src/lib/live/event-refetch.ts`, `apps/web/src/lib/live/event-refetch.test.ts`
- Modify: `apps/web/src/lib/nav.ts` (`MENU_KEYS` + item `{ key: 'attendance', href: '/attendance', label: 'Kehadiran', short: 'Hadir', access: 'attendance', group: 'monitoring' }` sesudah Alert Center), `apps/web/src/components/shell/rail.tsx` (ikon lucide `UserCheck`), katalog akses hak-akses (konfirmasi nama; grup Monitoring, label Kehadiran, deskripsi "Hadir, terlambat, dan belum hadir operator per shift"), `apps/web/src/lib/i18n/en.ts`

**Interfaces:**
- Consumes: Task 3 (API, `lib/attendance.ts`), Task 4 (`fms:operator`), `P2H_SECTIONS` (`lib/p2h.ts`) untuk label poin X.
- Produces: `createDebouncer(fn: () => void, ms: number): { trigger(): void; cancel(): void }` (trailing, satu panggilan per jendela) dan hook `useEventRefetch(eventName: string, refetch: () => void, ms = 1000): void`. URL `/attendance?date=YYYY-MM-DD&shift=DS|NS&op=OPR-xxxx` (tanpa date/shift = shift berjalan dari server); filter kartu dan kata cari di state komponen.
- Isi layar:
  - Toolbar: tanggal (`input type=date`, `max` = tanggal site hari ini), tombol segmen Shift Siang/Shift Malam, label `tr('Crew {0}')`, tautan "Shift berjalan" kalau sedang melihat shift lain, kotak cari (ikon Search, placeholder "Cari nama atau NIK", tombol hapus), tombol Export Excel (`<a href download>` seperti `components/reports/reports-view.tsx:71`).
  - Lima kartu tombol (`aria-pressed`): Terjadwal (sub `Crew A`), Tepat waktu, Terlambat, Belum/Tidak hadir (angka `notYet + absent`, sub `tr('{0} belum, {1} tidak hadir')`), Di luar jadwal. Ikon + warna token per status: tepat waktu `CircleCheck` `st-operating`, terlambat `Clock` `st-delay`, belum hadir `CircleDashed` `ink-2`, tidak hadir `CircleX` `st-breakdown`, di luar jadwal `UserRoundPlus` `st-standby`. Klik kartu aktif lagi = lepas filter.
  - Chip filter aktif di bawah kartu: `Filter: {label}` + tombol X (`aria-label` `tr('Hapus filter {0}')`).
  - Tabel terjadwal (kolom spec), lalu bagian "Di luar jadwal" (judul + satu kalimat: cadangan = Pengganti, crew lain = Di luar jadwal). Status ikon + teks + warna, terlambat ada `+23 mnt`, tag jadi chip kecil di sel Unit dipakai. Kolom Operator (nama + NIK) lengket kiri, tabel `overflow-x-auto`. Baris bisa diklik dan Enter -> laci (`?op=`).
  - Laci (`Sheet`, pola `AlertDrawer` di `alerts-view.tsx`): nama, NIK, crew, status + tag; ringkas unit terjadwal/dipakai, masuk, pulang, durasi total; tiap sesi: unit + lencana sumber, jam login sampai logout + `noteText(s.note)`, HM awal/akhir (`-` untuk sim) + sumber HM akhir (diketik operator / dari HM awal operator berikutnya), P2H (Lolos, atau daftar poin X + alasan), ringkasan (Ritase; excavator "Ritase dimuat"; support tanpa ritase/produksi; produksi per material `fmtQty`; lama per status Operasi/Standby/Delay/Breakdown `fmtDuration`; sesi terbuka ditandai "sampai sekarang").
  - State: memuat (kerangka kartu + `LoadingRows`), error (`ErrorState` + Coba lagi), kosong (`EmptyState` "Belum ada jadwal untuk shift ini"), hasil saring kosong ("Tidak ada operator yang cocok" + tombol Hapus filter).
  - Live: `useEventRefetch('fms:operator', refetch)` + `refetchInterval: 60_000` (Belum hadir jadi Tidak hadir saat shift berganti walau tanpa event).

- [ ] **Step 1: Tes gagal** `event-refetch.test.ts` (fake timers): 36 `trigger()` dalam 100 ms -> `fn` sekali setelah 1000 ms; `trigger()` lagi sesudahnya -> dua kali; `cancel()` sebelum jatuh tempo -> tidak terpanggil (Review Focus 3).
- [ ] **Step 2:** FAIL. **Step 3:** Implementasi debouncer, lalu halaman, menu, kamus EN. **Step 4:** PASS, `make check` hijau.
- [ ] **Step 5: Cek di browser** `http://localhost:3400/attendance` (dispatcher, 1280x800): kartu menyaring + chip bisa dihapus, cari, ganti tanggal/shift, Excel terunduh, laci (klik dan Enter), error lewat `?date=2026-02-30&shift=DS`, mode EN (tombol EN di bar atas). Perbaiki yang jelek terhadap `docs/06-design-system.md`.
- [ ] **Step 6:** Commit `feat(attendance): attendance screen with filters, drawer and Excel`.

---

### Task 6: Login tablet dan unit ditahan memberi tahu control room

**Files:**
- Modify: `apps/web/src/server/modules/tablet/tablet.service.ts` (`login`), `apps/web/src/server/modules/tablet/tablet-hold.ts` (`holdUnit`), `tablet-login.test.ts`, `shift-end.test.ts`

**Interfaces:**
- Consumes: Task 1, Task 2 (`OpenSessionRow.source`).
- Produces:
  - `login`: semua sesi lama unit/operator tetap ditutup `replaced` (tablet dan sim). Sesudah transaksi, tiap sesi yang berhasil ditutup di unit lain: `source 'tablet'` -> `holdUnit` (seperti sekarang); `source 'sim'` -> `publishOps({ type: 'operator_session', unitId: lain, operatorId: null, sessionId: null })` tanpa `hold` + `publishUi` `operator_changed` null untuk unit itu (unit tetap dijalankan simulator). Terakhir `publishUi({ type: 'operator_changed', data: { unitId, operatorId, operatorName: op.name, sessionId, at } })`.
  - `holdUnit`: tambah `publishUi` `operator_changed { unitId, operatorId: null, operatorName: null, sessionId: null, at }`.

- [ ] **Step 1: Tes gagal** (mock `publishUi` mencatat event; fixture `session()` dapat `source`):
  - `tablet-login.test.ts`: `sesi sim di unit lain: ditutup replaced, unit tidak ditahan, worker diberi tahu tanpa hold` (tanpa `status_set`, tanpa hold, ada `operator_session` DT-102 `operatorId: null` tanpa `hold`, `operator_changed` DT-102 null dan DT-101 OPR-1); `sesi sim di unit ini: ditutup replaced, operator_changed unit ini berisi operator baru`; tes lama `di unit lain: ... ditahan` tetap lulus dengan `source: 'tablet'`.
  - `shift-end.test.ts`: `sukses` dan `logout teknis` juga memeriksa `operator_changed` null untuk DT-101.
- [ ] **Step 2:** FAIL. **Step 3:** Implementasi. **Step 4:** PASS, `make check`.
- [ ] **Step 5:** Commit `feat(tablet): notify control room when operators log in or leave`.

---

### Task 7: Tablet: cari operator lain crew ini

**Files:**
- Create: `apps/web/src/lib/operator-search.ts`, `apps/web/src/lib/operator-search.test.ts`, `apps/web/src/server/modules/tablet/tablet-roster.test.ts`
- Modify: `apps/web/src/server/modules/tablet/tablet.repository.ts`, `tablet.service.ts` (`rosterFor`), `tablet-login.test.ts`, `apps/web/src/components/tablet/setup-screens.tsx` (`LoginScreen`, tipe `Roster`), `apps/web/src/lib/i18n/en.ts`

**Interfaces:**
- Produces:
  - `crewOperatorsElsewhere(unitId: string, crews: readonly Crew[]): Promise<{ id: string; name: string; unitId: string }[]>` (tanpa NIK, endpoint dipanggil sebelum login): `unit_roster` dengan crew di `crews` di unit aktif lain, operator aktif `role = 'operator'`, urut nama.
  - `rosterFor` -> `{ shiftName, crew, operators, others }` (`others` memakai `crews` yang sama dengan `roster`).
  - `searchOperators<T extends { name: string }>(list: readonly T[], q: string, max = 6): T[]`: q dirapikan; kurang dari 2 huruf -> `[]`; cocok kalau tiap kata ada di nama, tanpa beda huruf besar.
  - UI di bawah daftar roster + cadangan: `<label>` "Operator lain crew ini", placeholder "Cari nama operator" (cari nama saja: daftar dipanggil sebelum login, jadi NIK tidak dikirim; revisi review keamanan), bantuan "Untuk operator yang dipindah dari unit lain."; hasil = tombol bergaya sama dengan roster (nama + `tr('Terjadwal di {0}', unit)`, `aria-pressed`, ukuran sentuh sama), memilih sama dengan memilih roster; tanpa hasil -> `tr('Tidak ada operator crew {0} dengan nama itu.', crew)`. Panel PIN menulis nama yang dipilih (`tr('Masukkan PIN {0}', nama)`). 393 px: satu kolom.

- [ ] **Step 1: Tes gagal:**
  - `operator-search.test.ts`: `ag` -> Agus Setiawan; ` AGUS  set` -> Agus Setiawan; `BKA-1928` (NIK) -> `[]` (tablet tidak mencari NIK); `a` -> `[]`; daftar 10 cocok -> 6.
  - `tablet-login.test.ts` (`rosterFor`): 12.00 -> `crewOperatorsElsewhere('DT-101', ['A'])`; 17.50 -> `['A', 'B']`; `others` diteruskan apa adanya.
  - `tablet-roster.test.ts` (DB, withRollback): `crewOperatorsElsewhere('DT-305', ['A'])` berisi `{ id: 'OPR-1001', unitId: 'DT-101' }`, tidak berisi OPR-1025 (roster DT-305), OPR-1073 (cadangan), operator crew B.
- [ ] **Step 2:** FAIL. **Step 3:** Implementasi + kamus EN. **Step 4:** PASS, `make check`.
- [ ] **Step 5: Cek di browser** (`/tablet`, unit DT-305) 1280x800 dan 393x852: kotak cari, hasil, pilih lalu PIN, tidak ada teks terpotong. Commit `feat(tablet): search same-crew operators from other units at login`.

---

### Task 8: "Dipegang tablet" cuma sesi tablet

**Files (konfirmasi nama):** `apps/worker/src/sessions.ts` (`closeTimedOutSessions`), query lencana Siap/Belum diterima papan Dispatch (arahan-penugasan), aturan breakdown selesai kembali ke S06 (web atau worker), plus temuan grep. Tes di file tes masing-masing fitur.

- [ ] **Step 1:** `grep -rn "logout_at IS NULL" apps packages` dan `grep -rn "openSessions(" apps packages` (dua panggilan). Klasifikasi tiap temuan: cari per id sesi/cookie -> biarkan; "unit dipegang operator tablet" -> `source = 'tablet'` atau `openSessions(sql, { ..., source: 'tablet' })`.
- [ ] **Step 2: Tes gagal:** timeout: sesi sim yang shift-nya lewat 2 jam dan tidak pernah terlihat -> tidak ditutup, sesi tablet yang sama -> ditutup; lencana: unit dengan sesi sim terbuka + S06 -> tanpa lencana Siap/Belum diterima; breakdown selesai untuk unit yang cuma punya sesi sim -> kembali Operasi, bukan S06.
- [ ] **Step 3:** FAIL -> ubah -> PASS, `make check`.
- [ ] **Step 4:** Commit `fix: only tablet sessions count as tablet-held`.

---

### Task 9: Worker: sesi operator simulasi

**Files:**
- Modify: `apps/worker/src/processor.ts`, `apps/worker/src/sessions.ts`, `apps/worker/src/main.ts`, `apps/worker/src/sessions.test.ts` (atau `sim-sessions.test.ts` baru)

**Interfaces:**
- Consumes: Task 1 (event), Task 2 (`openSimSession`, `closeSimSession`, `closeEndedSimSessions`, `openSessions` + `source`), `applySessionEvent` dan interval timeout (shift-selesai Task 6, konfirmasi nama).
- Produces:
  - `LiveUnit.simOperatorId?: string | null` (ikut snapshot `worker:state`).
  - `loggedInOperator(u: { sessionOperatorId?: string | null; simOperatorId?: string | null }): string | null` (tablet didahulukan).
  - `handleOps`: `case 'sim_operator_session'` -> `onSimSession(e, ts)`; kunci `alreadySeen` tambah `${action}:${operatorId}`; `case 'operator_session'` (sesudah `applySessionEvent`) juga `u.simOperatorId = null`.
  - `onSimSession`, login: `u.sessionOperatorId` ada -> abaikan; sinkron `u.simOperatorId = operatorId`, `u.noOperator = false`; job writer `sim-session`: `openSimSession` dengan `shiftAt(ts)`; null -> `simOperatorId` kembali null kalau masih operator ini; `created` -> `publish({ type: 'operator_changed', data: { unitId, operatorId, operatorName, sessionId: id, at: e.ts } })`. Logout: sinkron `simOperatorId = null` kalau sama; job: `closeSimSession`; tertutup dan unit tidak dipegang tablet -> publish `operator_changed` null.
  - `liveUnits()`: `loggedIn: loggedInOperator(u) !== null`.
  - `init()`: unit yang `simOperatorId` belum ada di snapshot diisi dari `openSessions(sql, { source: 'sim' })`.
  - `onSimSessionsClosed(list: OpenSessionRow[]): void`: bersihkan `simOperatorId` yang cocok + publish null.
  - Penanganan timeout dari shift-selesai Task 6 (`onSessionsTimedOut`, konfirmasi nama): tambah publish `operator_changed` null per unit (spec: worker memberi tahu saat timeout).
  - `main.ts`: di interval 60 detik yang sama dengan timeout (gated `proc.live`): `closeEndedSimSessions(sql, { now: new Date(await simNow()) })` lalu `proc.onSimSessionsClosed(list)`.

- [ ] **Step 1: Tes gagal** (DB withRollback + `Processor` asli: `loadContext(sql)`, `new DbWriter(sql, pino({ level: 'silent' }))`, redis tiruan `{ publish: vi.fn(async () => 1) }`, `proc.live = true`, `await writer.flush()` sesudah `handleOps`; pakai harness tes Task 6 shift-selesai kalau sudah ada; unit uji DT-201 + roster-nya, sesi live unit/operator itu dihapus dulu di dalam transaksi):
  - `loggedInOperator`: tablet saja, sim saja, keduanya (tablet menang).
  - `login sim: baris sim terbuka, operator_changed terbit, liveUnits loggedIn true`.
  - `login sim saat unit dipegang tablet: diabaikan, tanpa baris baru`.
  - `logout sim: tertutup shift_end tanpa HM, operator_changed null, loggedIn false`.
  - `logout sim untuk sesi yang sudah ditutup login tablet: tanpa error, tanpa publish` (Review Focus 4).
  - `login yang sama diproses ulang dengan seenOps kosong: tetap satu baris` (Review Focus 4).
  - `unit ditahan: login sim membersihkan noOperator`.
  - `closeEndedSimSessions + onSimSessionsClosed: loggedIn false, publish null`.
  - `timeout sesi tablet: operator_changed null terbit untuk unit itu`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementasi. **Step 4:** PASS, `make check`.
- [ ] **Step 5:** Commit `feat(worker): record simulated operator sessions`.

---

### Task 10: Simulator: operator simulasi ikut absen

**Files:**
- Modify: `apps/simulator/src/engine.ts`, `apps/simulator/src/engine.test.ts`

**Interfaces:**
- Consumes: Task 1 (`simLoginDelayMs`, event), `held`/`setTablet(unitId, attached, hold?)`/`reset()` dari shift-selesai Task 7 dan aturan unit bertablet dari arahan-penugasan (konfirmasi nama).
- Produces:
  - `SimUnit.simSession: string | null` (operator sesi sim yang dianggap terbuka), `SimUnit.simLoginAt: number | null` (login tertunda); default null, ikut snapshot.
  - private `sessionUnits: ReadonlySet<string>` = unit dengan `devices.tablet` tidak null (36 unit).
  - private `loginDelay(unitId: string, shiftKey: string): number` = `simLoginDelayMs(r.next(), r.next())` dengan `r = Rng.fromKey(this.opts.seed, \`${unitId}:${shiftKey}:login\`)` (`u.rng` tidak disentuh).
  - private `emitSession(u: SimUnit, action: 'login' | 'logout', operatorId: string)` -> `sink.ops({ type: 'sim_operator_session', ts, actor: 'sim_operator', unitId, operatorId, action })`.
  - private `releaseHeld(u: SimUnit, t: number)`: `held = false`; behavior `parked` -> phase `parked`, `resume` null, ignition mati, `setOpStatus` status/alasan awal master (DT-305/306: standby S06); lainnya -> `interrupt(u, 'shift_start', t + 30 * MIN)`.
  - Perilaku:
    - Start baru, unit `sessionUnits`: `simLoginAt = max(start, shiftAt(start).start + loginDelay)`.
    - Pergantian shift, tablet terpasang: tidak ada logout/login, unit tidak berubah.
    - Pergantian shift, unit ditahan: `releaseHeld`, lalu `simLoginAt = t + loginDelay`.
    - Pergantian shift, unit lain: `simSession` ada -> logout tepat di `t`; S04 seperti sekarang; `simLoginAt = t + loginDelay`.
    - Tiap tick, `simLoginAt <= t`: unit bertablet atau ditahan -> buang; selain itu login `u.operatorId`, `simSession = operatorId`.
    - `setTablet` terpasang atau ditahan: `simSession = null`, `simLoginAt = null`.
    - `setTablet` lepas tanpa hold: tanpa `simSession` -> `simLoginAt = simTime`.
    - `reset()`: unit `sessionUnits` tanpa tablet, tanpa `simSession`, tanpa login tertunda -> `simLoginAt = simTime`.

- [ ] **Step 1: Tes gagal** `engine.test.ts` (start `shiftByDate('2026-11-05', 'DS').start + 11,5 jam`, seed 7, tanpa kejadian acak, `ops` ditampung; jalan 3600 detik melewati 18.00 WITA = `2026-11-05T10:00:00Z`):
  - `pergantian shift: logout lama tepat di batas, login crew B dalam 2 sampai 28 menit`: 36 logout ber-ts `2026-11-05T10:00:00.000Z` dengan `operatorId` = `operators.A` di `units.json`; 36 login `operators.B` dengan ts di [`10:02:00Z`, `10:28:00Z`]; tidak ada event untuk LV-01/LV-02.
  - `unit bertablet dilewati`: `setTablet('DT-305', true)` sebelum 18.00 -> tidak ada logout/login DT-305.
  - `unit ditahan dilepas di shift berikutnya`: `setTablet('DT-101', false, true)` dan `setTablet('DT-305', false, true)` sebelum 18.00 -> tanpa logout keduanya; `held` false sesudah 18.00; login crew B keduanya di jendela; DT-101 dapat `status_set` S04 dari `sim_operator` di 18.00 lalu `operating` setelah 18.30; DT-305 tetap phase `parked`, status standby S06.
  - `jeda login sama setelah restore` (Review Focus 4): snapshot di 18.01, restore ke engine baru, keduanya maju ke 18.30 -> ts login semua unit sama.
  - `reset: unit ditahan dilepas dan operator roster langsung login`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementasi. **Step 4:** PASS (`pnpm vitest run apps/simulator/src/engine.test.ts`).
- [ ] **Step 5: Kalibrasi tetap.** `pnpm sim:check > output/sim-check-after.txt`, lalu `diff output/sim-check-before.txt output/sim-check-after.txt`: yang beda cuma baris judul (durasi) dan `Event ops` (sekarang ada `sim_operator_session`). Beda lain = ada yang menyentuh gerak/RNG unit, betulkan.
- [ ] **Step 6:** `make check`. Commit `feat(simulator): simulated operators log in and out at shift change`.

---

### Task 11: Seed histori: sesi operator simulasi

**Files:**
- Modify: `packages/db/src/seed/history.ts`
- Create: `packages/db/src/seed/history.test.ts`

**Interfaces:**
- Consumes: `simLoginDelayMs` (Task 1), `simP2h`, `unitKindOf` (Task 2), `sessionSummary` (untuk tes).
- Produces: `seedHistory` menulis `operator_session` dan `counts.operator_session`. Per shift histori, tiap unit dengan `devices.tablet` tidak null: operator `u.operators[crew]`, login = mulai shift + `simLoginDelayMs(sessRng.next(), sessRng.next())` dengan `sessRng = new Rng(opts.seed * 7919 + 101)` (RNG histori lama tidak bergeser), logout = akhir shift, `end_reason 'shift_end'`, `source 'sim'`, HM null, `p2h = simP2h(login)`. Insert massal `jsonb_to_recordset` seperti tabel lain.
- Ringkasan dihitung di JS dari array `intervals` dan `cycles` yang sama, persis aturan `sessionSummary`: semua ms dipotong (`Math.trunc`) seperti `new Date(...)`; `statusSeconds`: per status, jumlah overlap interval unit itu (yang `end > start`) dengan `[login, logout)` dalam ms, lalu `Math.round(ms / 1000)`, status dengan overlap > 0 tetap masuk walau jadi 0; `cycles`/`production`: hauler lewat `unit_id`, loader lewat `loader_unit_id`, cuma `valid`, `load_end_at` di `[login, logout)`, produksi per material urut kode, `qty` dibulatkan 2 desimal, satuan dari profil komoditas; support `null`/`null`; `workSeconds = Math.round((logout - login) / 1000)`; `unitKind = unitKindOf(role, class)`; `hmStart`/`hmEnd` null.

- [ ] **Step 1: Tulis tes** `history.test.ts` (baca DB hasil seed; tidak ada sesi sim `shift_end` sama sekali -> gagal dengan pesan "Jalankan make seed ulang"). Shift uji = shift tertua kedua di antara sesi `source = 'sim'` (`ORDER BY shift_date, shift_code` `OFFSET 1`, pasti dari seed):
  - `tiap shift histori: satu sesi sim per operator terjadwal`: jumlah = roster crew itu di unit bertablet (36), tiap operator sekali, semua `shift_end`, HM null, `logout_at` = akhir shift, `login_at - mulai` di [120, 1680] detik.
  - `sekitar 15% terlambat di 30 hari`: porsi sesi sim histori dengan login > mulai + 15 menit di [0,10; 0,20].
  - `ringkasan sama dengan sessionSummary`: DT-101 (hauler), EX-01 (loader), GR-01 (support) di shift uji -> `sessionSummary(sql, { unitId, from: login, to: logout, hmStart: null, hmEnd: null })` sama dengan `summary` tersimpan (`qty` boleh `toBeCloseTo(..., 2)`).
- [ ] **Step 2:** Tes FAIL di DB seed lama.
- [ ] **Step 3:** Implementasi. `make seed`, catat `Histori 30 hari (X dtk)` dan `Seed selesai dalam Y dtk` dibanding Task 0 (target tambahan histori paling banyak sekitar 2 detik), jalankan ulang `make dev`.
- [ ] **Step 4:** Tes PASS, `make check`.
- [ ] **Step 5:** Commit `feat(seed): attendance sessions in 30-day history`.

---

### Task 12: E2E Playwright + cek visual

**Files:**
- Create: `e2e/attendance.spec.ts`
- Modify: `e2e/i18n.spec.ts` (`/attendance` di `PAGES`; cookie bahasa memakai `baseURL` dari config, bukan `http://localhost:3200` tertulis mati), helper tablet dari Task 10 shift-selesai (konfirmasi nama, mis. `e2e/tablet-helpers.ts`), `scripts/capture.mjs` (shot `['15', 'attendance', '/attendance']` di daftar halaman)

**Interfaces:**
- Consumes: semua task sebelumnya; app jalan di 3400 dengan seed baru dan simulator hidup.

- [ ] **Step 1: Tulis spec** `attendance.spec.ts` (control room: dispatcher, 1280x800; tablet: context kedua 393x852; screenshot ke `output/screenshots/e2e-attendance-*.png`):
  - Buka `/attendance`: judul Kehadiran, angka kartu Terjadwal = `summary.scheduled` dari `GET /api/attendance`, baris tabel = `scheduled + offSchedule`. Shot `page-1280`.
  - Klik kartu dengan angka > 0 (Tepat waktu, kalau 0 pakai Belum/Tidak hadir): chip muncul, semua sel status sesuai, X menghapus chip. Shot `filter-1280`.
  - Cari nama baris pertama -> baris tersaring; klik baris -> laci berisi nama operator dan daftar sesi (atau "Belum login"). Shot `drawer-1280`.
  - `GET /api/attendance/export?date=<shift.date>` -> 200, `content-disposition` cocok `/laporan-kehadiran-operator-\d{4}-\d{2}-\d{2}\.xlsx/`.
  - Tablet: target = `others` pertama dari `GET /api/tablet/roster?unit=DT-305` dengan unit `DT-1..`; pasang DT-305, ketik 4 huruf pertama namanya di kotak cari (shot `tablet-search-393`), pilih, PIN 1234, P2H lewat helper. Di control room (tanpa reload): baris operator itu menampilkan "Pindah unit" dan DT-305 dalam 20 detik. Shot `moved-1280`.
  - Tablet: Shift selesai dengan HM akhir lewat helper. Control room (tanpa reload): keterangan baris itu cocok `/Pulang \d{2}:\d{2}/` dalam 20 detik.
  - Pelepasan unit ditahan di shift berikutnya tidak dites di e2e (jam tidak bisa dimajukan), sudah di Task 10.
  - Shot tambahan login tablet dengan hasil cari di 1280 (`tablet-search-1280`).
- [ ] **Step 2:** `BASE_URL=http://localhost:3400 pnpm e2e` -> semua spec lulus (lama + baru, termasuk `i18n.spec.ts` dengan `/attendance`).
- [ ] **Step 3: Cek visual:** buka tiap PNG (Read) terhadap `docs/06-design-system.md`: spasi, tipografi Archivo, kontras dua tema, chip jelas, status ikon + teks, angka rata, tidak ada teks terpotong di 393. Perbaiki, ulangi Step 2.
- [ ] **Step 4:** Commit `test(e2e): attendance screen and tablet search flow`.

---

### Task 13: Docs + progress

**Files:** `docs/02-features.md` (bagian A baru Kehadiran [W] + kriteria selesai; B1 kotak cari operator lain; detail unit/Dispatch operator login vs terjadwal), `docs/03-domain-mining.md` (bagian 2: terjadwal, batas 15 menit + pembulatan ke atas, belum/tidak hadir, di luar jadwal, label Pengganti/Pindah unit, keterangan pulang, login awal 60 menit), `docs/04-architecture.md` (4.2 `sim_operator_session`; 4.4 `operator_changed` + `UnitLive.loggedIn`; 6 `/api/attendance`, `/api/attendance/export`, `/api/attendance/operator/:id`, `others` di `/api/tablet/roster`; job worker penutup sesi sim), `docs/05-data-model.md` (`operator_session.source`, index, kunci akses `attendance`, seed histori sesi sim di bagian 4), `docs/06-design-system.md` (kartu ringkasan yang menyaring + chip, ikon/warna status kehadiran, label "terjadwal"), `docs/07-simulator.md` (bagian 6 dan 9: sesi sim, jeda login, unit ditahan dilepas di awal shift), `docs/08-demo-script.md` (satu langkah demo Kehadiran + shot `15 attendance` di daftar screenshot), `docs/11-flow-v2-gap.md` (bagian 1 Absen selesai), `PROGRESS.md` (catatan sesi; Asumsi: Keputusan rencana 1, 4, 10, 12 + angka sim-check dan durasi seed sebelum/sesudah). Jangan ubah `CLAUDE.md` dan `docs/10-migration-plan.md`.

- [ ] **Step 1:** Tulis perubahan docs di atas.
- [ ] **Step 2:** Jalankan agen `docs-sweep` dengan daftar file yang berubah di branch untuk fitur ini, betulkan temuannya.
- [ ] **Step 3:** `make check` hijau, `BASE_URL=http://localhost:3400 pnpm e2e` hijau.
- [ ] **Step 4:** Commit `docs: operator attendance`.
