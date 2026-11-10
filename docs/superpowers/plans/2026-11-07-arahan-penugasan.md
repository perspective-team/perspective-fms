# Ready + Arahan penugasan di tablet: rencana implementasi

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Login tablet = Standby S04, P2H lolos = Standby S06 (ready), operator menekan "Mulai kerja" di kartu Arahan penugasan = Operasi; truk bertablet tidak pernah jalan atau ganti status sendiri; control room melihat siapa yang siap dan penugasan mana yang belum diterima.

**Architecture:** Aturan murni (jenis penugasan, label tugas support, status saat ack, status setelah breakdown selesai, tiba di tujuan, siap) di `packages/domain/src/assignment.ts`. Kolom `acknowledged_at/by` di `fleet_assignment` + query penugasan di `packages/db/src/repo/assignments.ts` (dipakai web). Web: endpoint `start-work`, login/P2H/ack mengirim status lewat `publishTabletStatus` (ops `status_set` + `cmd:sim set_status`), `state.assignment`. Worker: status saat ack, deteksi tiba `go_to`/`follow_route`, S06 setelah breakdown untuk unit bertablet, `rs` di event `units`. Simulator: unit bertablet/ditahan tidak bergerak atau ganti status sendiri. Tablet: kartu besar + panel ringkas. Papan Dispatch: lencana Siap + Belum diterima.

**Tech Stack:** TypeScript strict, Next.js App Router, Zod, `postgres` raw SQL, dbmate, ioredis, Zustand, TanStack Query, Vitest, Playwright, Biome.

**Spec:** `docs/superpowers/specs/2026-11-07-arahan-penugasan-design.md` (keputusannya final, jangan dibuka ulang). Baca juga bagian yang dirujuk dari `2026-11-07-shift-selesai-toast-design.md`.

## Sebelum mulai

Rencana ini dijalankan setelah fitur Shift selesai (`docs/superpowers/plans/2026-11-07-shift-selesai-toast.md`), Hak akses (`2026-11-07-hak-akses-developer-design.md`), dan Jam shift (`2026-11-07-jam-shift-design.md`) selesai di branch ini. Nama di bawah diambil dari dokumen itu; **baca kodenya dulu dan pakai nama yang benar-benar ada** kalau berbeda:

- Web: `holdUnit`, `publishTabletStatus`, `NO_OPERATOR_REASON` (`apps/web/src/server/modules/tablet/tablet-hold.ts`), `sessionInfo` (`tablet.repository.ts`), `closeWithSummary`, `requireTablet` (`tablet.service.ts`).
- Worker: `LiveUnit.sessionOperatorId`, `LiveUnit.noOperator`, `applySessionEvent` (`apps/worker/src/processor.ts`), harness tes Processor di `apps/worker/src/sessions.test.ts` (kalau ada, pakai ulang).
- Simulator: `SimUnit.held`, `setTablet(unitId, attached, hold?)` (`apps/simulator/src/engine.ts`). Fitur Jam shift memindah logika ISHOMA di `scheduleShift`; cari loop ISHOMA versi baru, jangan pakai nomor baris lama.
- Tablet: `useTabletToasts`, `pushToast`, `TabletToastKind` (`apps/web/src/components/tablet/toasts.ts`), `ShiftEndButton`, helper e2e `e2e/tablet-helpers.ts` (kalau dibuat oleh Shift selesai).
- `make migrate` dari worktree ini (stack kedua: Postgres `localhost:5434`, Redis `localhost:6381`, web `http://localhost:3400`); `make seed` cuma kalau DB worktree belum di-seed (seed mengganti isi DB). `make check` hijau sebelum Task 1.

## Global Constraints

- Kerja hanya di worktree `/Users/nexiomacbookpro/Desktop/Tools/Perspective/perspective-fms-next`. Jangan baca/ubah `/Users/nexiomacbookpro/Desktop/Tools/Perspective/perspective-fms` (sesi lain).
- Lapisan backend: route -> controller (Zod + `requireTablet`/`requireAccess`) -> service -> repository. SQL parameterized lewat tagged template.
- Migration baru `infra/db/migrations/20261108030000_assignment_ack.sql`, header `-- migrate:up` / `-- migrate:down`, jangan edit migration lama. `fleet.updated_at` sudah ada (`20261101000000_init.sql`), yang ditambah cuma `fleet.updated_by`.
- Konstanta satu tempat di `packages/domain/src/assignment.ts`: `SHIFT_CHANGE_REASON = 'S04'`, `READY_REASON = 'S06'`, `NO_OPERATOR_REASON = 'S07'`, `ARRIVAL_RADIUS_M = 30`, `ARRIVAL_MAX_KMH = 5`.
- Status dari web selalu lewat `publishTabletStatus` (ops `status_set` + `cmd:sim set_status`, tidak pernah salah satunya saja), dan dilewati kalau unit punya breakdown terbuka (`openBreakdownForUnit`).
- "Diterima" dihitung per sesi: `acknowledged_at >= operator_session.login_at`. Semua penulisan ack lewat `acknowledgeAssignment` (idempoten per sesi).
- `UnitLite.rs` selalu dikirim (`null` kalau tidak ada alasan). Anggaran SSE `units` < 8 KB/detik (`docs/04-architecture.md` bagian 11).
- Nama channel/key Redis cuma dari `packages/shared/src/channels.ts` (fitur ini tidak menambah key).
- Simulator tidak menulis DB; worker satu-satunya pembuat data turunan (status jam kerja, penyelesaian perintah). Web menulis input manusia (ack penugasan).
- Teks UI lewat `tr()` + entri `apps/web/src/lib/i18n/en.ts` (`EN`), teks data dari server lewat `EN_DATA`. Tanpa em dash (U+2014) atau en dash (U+2013), sentence case, tanpa panah di teks tombol, jangan gabung meta pakai titik tengah.
- Warna cuma token (tanpa hex), tanpa `backdrop-blur`. Status selalu ikon/label + warna. Angka lewat helper `packages/domain` (`fmtQty`, `fmtTime`, `fmtDateShort`), angka live `tabular-nums`.
- Tes DB di worktree ini wajib ke 5434: pakai `make check` (memuat `.env` worktree) atau awali perintah dengan `DATABASE_URL=postgres://fms:fms_dev_pw@localhost:5434/fms`. `pnpm vitest` polos jatuh ke 5433 (stack sesi lain): jangan.
- E2E: `BASE_URL=http://localhost:3400 pnpm e2e` (app worktree harus jalan, `make dev`).
- Shell rule (implementer dan subagent): baca/cari pakai tool Read/Grep/Glob, bukan `cat`/`grep` yang dirangkai; satu perintah sederhana per Bash call, tanpa `$(...)`, backtick, loop, atau subshell; ubah file pakai Edit/Write, bukan sed/heredoc; jangan `rm -rf`, file sementara di scratchpad sesi sendiri.
- Commit: conventional commits Inggris singkat, tanpa baris atribusi Claude apa pun. Jangan ikut commit `CLAUDE.md`, `docs/10-migration-plan.md`, `docs/migration/`.
- Cek per task sebelum commit: `make check` hijau.

## Review Focus

1. Operator mengetuk "Mulai kerja" dua kali cepat: jam diterima tidak bergeser, tidak ada error merah, kartu langsung mengecil. Tes: Task 2 (`acknowledgeAssignment` idempoten), Task 6 (dua kali `startWork`), Task 8 (`showAssignmentCard` dengan `startedLocally`).
2. Perintah dispatcher masuk saat kartu besar tampil: yang tampil kartu perintah (harus diakui), kartu penugasan sembunyi; setelah Terima pindah fleet, panel berganti isi + toast "Penugasan baru". Tes: Task 8.
3. Perintah `go_to`/`follow_route` lama digantikan perintah baru sebelum unit tiba: unit tidak mendadak Standby S06 di tujuan lama. Tes: Task 4.
4. Breakdown selesai untuk truk bertablet (termasuk breakdown dari P2H ada X): Standby S06, truk diam, Mulai kerja boleh tanpa P2H ulang. Tes: Task 4 (worker), Task 5 (simulator), Task 6 (start-work).
5. Worker restart saat `follow_route` berjalan: kedatangan tetap terdeteksi, perintah yang sudah tergantikan tidak dipantau. Tes: Task 4.

---

### Task 1: Aturan penugasan murni + tipe bersama

**Files:**
- Create: `packages/domain/src/assignment.ts`, `packages/domain/src/assignment.test.ts`, `packages/shared/src/assignment.ts`
- Modify: `packages/domain/src/index.ts`, `packages/shared/src/index.ts` (export), `apps/web/src/server/modules/tablet/tablet-hold.ts` (`NO_OPERATOR_REASON` diimpor dari domain, tetap di-export ulang supaya importer lama aman)

**Interfaces:**
- Produces (`packages/shared/src/assignment.ts`):
  - `ASSIGNMENT_KINDS = ['fleet', 'loader', 'support', 'none'] as const`, `type AssignmentKind`
  - `type TabletAssignment = { kind: AssignmentKind; fleetId: string | null; fleetName: string | null; loader: { unitId: string; operatorName: string | null } | null; load: { id: string; name: string } | null; dump: { id: string; name: string } | null; material: { code: string; name: string; unit: string } | null; target: { ritase?: number; production?: number; unit?: string } | null; trucks?: string[]; task?: string; assignedBy: { id: string; name: string } | null; assignedAt: string | null; acknowledgedAt: string | null }`
- Produces (`packages/domain/src/assignment.ts`, konstanta di Global Constraints):
  - `supportTaskLabel(role: string | null): string | null`: `support:road_maintenance` "Perawatan jalan", `support:disposal_timur` "Dozing disposal timur", `support:disposal_barat` "Dozing disposal barat", `support:dust_control` "Penyiraman debu", `support:field_refuel` "Isi BBM lapangan"; akhiran lain: underscore jadi spasi, huruf pertama kapital; bukan `support:` -> null.
  - `assignmentKind(p: { cls: string; role: string | null; truckFleetId: string | null; loaderFleetActive: boolean | null }): AssignmentKind`: role `support:*` -> support; role `loader` -> loader kalau `loaderFleetActive === true`, selain itu none; `dump_truck` tanpa role -> fleet kalau `truckFleetId`, selain itu none; lainnya none.
  - `statusOnAck(kind: OrderKind, p: { fleetId: string | null; reasonCode?: string | null }): { status: UnitStatus; reasonCode: string | null } | null`
  - `statusAfterRepair(p: { tabletSession: boolean; noOperator: boolean }): { status: UnitStatus; reasonCode: string | null }`
  - `arrivedAt(p: { pos: XY; target: XY; spdKmh: number }): boolean` (jarak <= `ARRIVAL_RADIUS_M` dan speed <= `ARRIVAL_MAX_KMH`)
  - `assignmentAcknowledged(p: { acknowledgedAt: Date | null; loginAt: Date }): boolean`
  - `isReadyState(p: { st: UnitStatus | null | undefined; rs: string | null | undefined }): boolean` (standby dengan S04 atau S06)

- [ ] **Step 1: Tulis tes gagal** `assignment.test.ts`:

```ts
expect(supportTaskLabel('support:road_maintenance')).toBe('Perawatan jalan')
expect(supportTaskLabel('support:disposal_barat')).toBe('Dozing disposal barat')
expect(supportTaskLabel('support:haul_road_watering')).toBe('Haul road watering')
expect(supportTaskLabel('loader')).toBeNull()
expect(supportTaskLabel(null)).toBeNull()

const truck = { cls: 'dump_truck', role: null, loaderFleetActive: null }
expect(assignmentKind({ ...truck, truckFleetId: 'F1' })).toBe('fleet')
expect(assignmentKind({ ...truck, truckFleetId: null })).toBe('none')
const ex = { cls: 'excavator', role: 'loader', truckFleetId: null }
expect(assignmentKind({ ...ex, loaderFleetActive: true })).toBe('loader')
expect(assignmentKind({ ...ex, loaderFleetActive: false })).toBe('none')
expect(assignmentKind({ ...ex, loaderFleetActive: null })).toBe('none')
expect(
  assignmentKind({
    cls: 'grader',
    role: 'support:road_maintenance',
    truckFleetId: null,
    loaderFleetActive: null,
  }),
).toBe('support')
expect(
  assignmentKind({ cls: 'light_vehicle', role: 'supervisor', truckFleetId: null, loaderFleetActive: null }),
).toBe('none')

const op = { status: 'operating', reasonCode: null }
expect(statusOnAck('assign_fleet', { fleetId: 'F2' })).toEqual(op)
expect(statusOnAck('assign_fleet', { fleetId: null })).toBeNull()
for (const k of ['follow_route', 'go_to', 'resume'] as const)
  expect(statusOnAck(k, { fleetId: null })).toEqual(op)
expect(statusOnAck('standby', { fleetId: null, reasonCode: 'S12' })).toEqual({
  status: 'standby',
  reasonCode: 'S12',
})
expect(statusOnAck('standby', { fleetId: null })).toEqual({ status: 'standby', reasonCode: 'S06' })
expect(statusOnAck('go_to_workshop', { fleetId: null })).toBeNull()
expect(statusOnAck('refuel', { fleetId: null })).toBeNull()

expect(statusAfterRepair({ tabletSession: true, noOperator: false })).toEqual({
  status: 'standby',
  reasonCode: 'S06',
})
expect(statusAfterRepair({ tabletSession: false, noOperator: true })).toEqual({
  status: 'standby',
  reasonCode: 'S07',
})
expect(statusAfterRepair({ tabletSession: false, noOperator: false })).toEqual(op)

const o = { x: 0, y: 0 }
expect(arrivedAt({ pos: { x: 30, y: 0 }, target: o, spdKmh: 5 })).toBe(true)
expect(arrivedAt({ pos: { x: 31, y: 0 }, target: o, spdKmh: 0 })).toBe(false)
expect(arrivedAt({ pos: { x: 10, y: 0 }, target: o, spdKmh: 6 })).toBe(false)

const login = new Date('2026-11-07T00:00:00Z')
expect(assignmentAcknowledged({ acknowledgedAt: null, loginAt: login })).toBe(false)
expect(assignmentAcknowledged({ acknowledgedAt: new Date(login.getTime() - 1), loginAt: login })).toBe(false)
expect(assignmentAcknowledged({ acknowledgedAt: login, loginAt: login })).toBe(true)

expect(isReadyState({ st: 'standby', rs: 'S06' })).toBe(true)
expect(isReadyState({ st: 'standby', rs: 'S04' })).toBe(true)
expect(isReadyState({ st: 'standby', rs: 'S12' })).toBe(false)
expect(isReadyState({ st: 'operating', rs: null })).toBe(false)
expect(isReadyState({ st: undefined, rs: undefined })).toBe(false)
```

- [ ] **Step 2:** `DATABASE_URL=postgres://fms:fms_dev_pw@localhost:5434/fms pnpm vitest run packages/domain/src/assignment.test.ts` -> FAIL (modul belum ada).
- [ ] **Step 3:** Implementasi `assignment.ts` (domain) dan tipe di `packages/shared/src/assignment.ts`; `XY` dari `./geo`, `dist` boleh dipakai. Ganti literal `'S07'` di `tablet-hold.ts` dengan impor `NO_OPERATOR_REASON` dari `@fms/domain`.
- [ ] **Step 4:** Tes PASS, `make check` hijau.
- [ ] **Step 5:** Commit `feat(domain): assignment rules and ready status helpers`.

---

### Task 2: Migration + query penugasan (DB)

**Files:**
- Create: `infra/db/migrations/20261108030000_assignment_ack.sql`, `packages/db/src/repo/assignments.ts`, `packages/db/src/repo/assignments.test.ts`
- Modify: `packages/db/src/index.ts` (export)

**Interfaces:**
- Consumes: Task 1 (`TabletAssignment`, `assignmentKind`, `supportTaskLabel`).
- Produces:
  - Kolom `fleet_assignment.acknowledged_at timestamptz`, `fleet_assignment.acknowledged_by text REFERENCES operator(id)`, `fleet.updated_by text REFERENCES app_user(id)` (pakai `ADD COLUMN IF NOT EXISTS`; `migrate:down` membuang ketiganya).
  - `assignmentFor(sql: Db, unitId: string): Promise<TabletAssignment>`. Aturan isi:
    - fleet (truk): dari `fleet_assignment` terbuka + `fleet` + `material` + geofence muat/buang; `loader.operatorName` = nama operator sesi terbuka unit alat muat (null kalau tidak ada); `target.ritase = Math.round(calibration.ritase_per_truck_per_shift)` kalau > 0, selain itu `target` null; `assignedBy` dari `assigned_by` + `app_user.full_name`; `assignedAt` = `started_at`; `acknowledgedAt` = `acknowledged_at`.
    - loader: fleet dengan `loader_unit_id = unitId`, utamakan yang aktif (`ORDER BY is_active DESC, id`); `trucks` = unit dengan `fleet_assignment` terbuka di fleet itu, urut kode; `target = { production: calibration.per_shift_est, unit: material.unit }` kalau > 0; `assignedBy`/`assignedAt` dari `fleet.updated_by`/`updated_at` hanya kalau `updated_by` terisi, selain itu null/null; `acknowledgedAt` null.
    - fleet alat muat nonaktif: `kind 'none'` tapi `fleetId`/`fleetName` tetap terisi (kartu bisa bilang fleet mana yang belum aktif), field lain null.
    - support: `task = supportTaskLabel(role)`, sisanya null. none: semua null.
  - `acknowledgeAssignment(sql: Db, p: { unitId: string; operatorId: string; at: Date; sessionLoginAt: Date }): Promise<Date | null>`: update baris terbuka dengan `fleet_id IS NOT NULL` hanya kalau `acknowledged_at IS NULL OR acknowledged_at < sessionLoginAt`; kembalikan `acknowledged_at` yang berlaku (baru atau yang sudah ada), null kalau tidak ada baris fleet.
  - `openTruckSessions(sql: Db): Promise<{ unitId: string; operatorName: string; loginAt: Date; acknowledgedAt: Date | null }[]>`: sesi terbuka unit `dump_truck` + `acknowledged_at` penugasan terbukanya.

- [ ] **Step 1:** Tulis migration. `make migrate` -> sukses; `docker compose run --rm migrate rollback` -> sukses; `make migrate` lagi -> sukses.
- [ ] **Step 2: Tulis tes integrasi gagal** `assignments.test.ts` (pola `sessions.test.ts`: `dbReady`, `withRollback`, data uji dimasukkan di dalam transaksi). DB dev ikut dipakai demo (SCN-05/06 memindah truk dan mengaktifkan F5), jadi tiap tes menyiapkan sendiri di dalam transaksi state yang dipakainya: tutup baris `fleet_assignment` terbuka unit itu lalu insert baris baru, set `fleet.is_active` yang diharapkan.
  - `DT-103` (seed F1, `assigned_by` null): `{ kind: 'fleet', fleetId: 'F1', fleetName: 'Fleet EX-01', loader: { unitId: 'EX-01', operatorName: null }, load: { id: 'GF-LZ-01' }, dump: { id: 'GF-DZ-T1' }, material: { code: 'OB', unit: 'BCM' }, target: { ritase: 20 }, assignedBy: null, acknowledgedAt: null }` (`toMatchObject`).
  - Sesi terbuka di `EX-01` (insert `operator_session` dengan `OPR-1027`): `loader.operatorName` = `operator.full_name` OPR-1027 (ambil lewat query di tes).
  - `UPDATE fleet_assignment SET assigned_by = 'dispatcher'` untuk DT-103 -> `assignedBy.id 'dispatcher'`, `name` = `app_user.full_name`.
  - `EX-01`: `kind 'loader'`, `trucks` sama dengan daftar `fleet_assignment` terbuka F1 (query di tes, urut), `target: { production: 5710, unit: 'BCM' }`, `assignedBy: null`, `assignedAt: null`.
  - `EX-05` (F5 nonaktif): `{ kind: 'none', fleetId: 'F5', fleetName: 'Fleet EX-05', load: null, material: null, target: null }`. Lalu `UPDATE fleet SET is_active = true, updated_by = 'dispatcher', updated_at = X WHERE id = 'F5'` -> `kind 'loader'`, `trucks: []`, `assignedBy.id 'dispatcher'`, `assignedAt: X.toISOString()`.
  - `GR-01`: `{ kind: 'support', task: 'Perawatan jalan', fleetId: null }`. `DT-305`: `{ kind: 'none', fleetId: null }`.
  - `acknowledgeAssignment` DT-103 (login L, at T1 >= L) -> T1, `acknowledged_by` = operator; panggilan kedua dengan T2 -> tetap T1 (Review Focus 1); `acknowledged_at` < L -> diganti T3; DT-305 -> null; EX-01 -> null.
  - `openTruckSessions`: sesi terbuka DT-103 muncul dengan `operatorName`; sesi yang sudah `logout_at` tidak; sesi `EX-01` tidak (bukan dump truck).
- [ ] **Step 3:** `DATABASE_URL=postgres://fms:fms_dev_pw@localhost:5434/fms pnpm vitest run packages/db/src/repo/assignments.test.ts` -> FAIL.
- [ ] **Step 4:** Implementasi `assignments.ts`. Tes PASS, `make check` hijau.
- [ ] **Step 5:** Commit `feat(db): assignment acknowledgement columns and assignment queries`.

---

### Task 3: Alasan status `rs` di event `units` + ukur SSE

**Files:**
- Modify: `packages/shared/src/ui-events.ts` (`UnitLite`), `apps/worker/src/processor.ts` (`liteUnits`, sekarang ~780-801), `apps/web/src/lib/queries.ts` (hook), `apps/web/src/components/live/unit-detail.tsx` (~42, ~76), `apps/web/src/components/live/unit-hover.tsx` (~37), `apps/web/src/components/live/fleet-panel.tsx` (`UnitRow`)
- Create: `apps/worker/src/processor.test.ts`

**Interfaces:**
- Produces:
  - `UnitLite.rs: string | null` (wajib, bukan opsional). `UnitLive` ikut lewat `UnitLite &`; `UnitLive.reason` tetap ada (tidak dipakai klien lagi).
  - `useReasonName(code: string | null | undefined): string | null` di `lib/queries.ts` (pakai `useDelayCodes()`).
  - Klien membaca `u.rs`, bukan `u.reason` (yang dari snapshot dan basi). `UnitRow` Daftar Armada: untuk standby, maintenance, dan delay tanpa aktivitas tampil `${STATUS_LABEL[st]}, ${nama alasan}`; hover card dan detail unit memakai nama alasan dari `rs`.

- [ ] **Step 1: Ukur SSE sebelum** (app worktree jalan, kode worker belum diubah). File di scratchpad sesi sendiri (`<scratch>`):
  - `curl -s -c <scratch>/cr.txt -H 'Content-Type: application/json' -d '{"username":"dispatcher","password":"<password_demo dari data/master/users.json>"}' http://localhost:3400/api/auth/login`
  - `curl -sN -b <scratch>/cr.txt --max-time 60 -o <scratch>/sse-before.txt http://localhost:3400/api/stream` (exit 28 karena timeout itu normal)
  - Tulis `<scratch>/sse-size.mjs` (Write): baca file argumen 1, jumlahkan byte baris `data: {"type":"units"` dan semua baris `data:` kecuali `snapshot`, bagi dengan detik argumen 2, cetak KB/detik keduanya. Jalankan `node <scratch>/sse-size.mjs <scratch>/sse-before.txt 60`, catat angkanya.
- [ ] **Step 2: Tulis tes gagal** `processor.test.ts`: Processor dengan stub ctx (`units` Map, `locator.describe` -> `{ label: 'HR-01 KM 1,0' }`), sql/redis/writer stub (pakai harness `sessions.test.ts` kalau ada; kalau tidak, export `LiveUnit` dari processor). Dua unit `lastTs > 0`: standby `reason 'S06'` -> `rs 'S06'`; operating `reason null` -> `rs null` dan `'rs' in lite` true.
- [ ] **Step 3:** `DATABASE_URL=postgres://fms:fms_dev_pw@localhost:5434/fms pnpm vitest run apps/worker/src/processor.test.ts` -> FAIL.
- [ ] **Step 4:** Implementasi (`rs: u.reason ?? null` di `liteUnits`, tipe, hook, tiga komponen klien). `make check` hijau (typecheck memaksa semua pembuat `UnitLite` mengisi `rs`).
- [ ] **Step 5: Ukur SSE sesudah** (worker `tsx watch` sudah restart): ulangi curl ke `<scratch>/sse-after.txt` lalu `node <scratch>/sse-size.mjs <scratch>/sse-after.txt 60`. Lulus kalau `units` sesudah < 8 KB/detik dan naiknya sekitar 0,4 KB/detik. Catat sebelum/sesudah untuk PROGRESS (Task 11).
- [ ] **Step 6:** Cek browser Peta Live (1280 px): detail unit standby menampilkan "Standby S06 Menunggu perintah" dan berubah live saat status berubah (tanpa reload); baris Armada standby menampilkan alasannya.
- [ ] **Step 7:** Commit `feat(live): send status reason code in units event`.

---

### Task 4: Worker: status saat ack, deteksi tiba, S06 setelah breakdown

**Files:**
- Modify: `apps/worker/src/context.ts` (`Ctx.nodes`), `apps/worker/src/dispatch.ts`, `apps/worker/src/processor.ts` (`status_set` tidak berubah; `breakdown_updated` resolved sekarang ~615-620; `order_acked` ~630; `handleTelemetry`)
- Create: `apps/worker/src/dispatch.test.ts`; Modify: `apps/worker/src/processor.test.ts`

**Interfaces:**
- Consumes: Task 1 (`statusAfterRepair`, `arrivedAt`, `READY_REASON`).
- Produces:
  - `Ctx.nodes: Map<string, XY>` (dari `nodePt` yang sudah dihitung di `loadContext`).
  - `Dispatch.onOrderAcked(orderId: number, unitId: string, ts: number, operatorId: string | null): void`. Langsung (sinkron) `pendingArrival.delete(unitId)`, lalu job writer: `completed` saat ack cuma untuk `standby` dan `resume` (`follow_route` sekarang `in_progress` sampai tiba); `assign_fleet` menyisipkan `fleet_assignment` dengan `acknowledged_at = at`, `acknowledged_by = operatorId`; `go_to`/`follow_route` -> `trackArrival` dengan target dari `dispatch_order.target` (`nodeId` -> `ctx.nodes`, kalau tidak `lon`/`lat` -> `ctx.proj.toXY`; tidak ketemu -> tidak dipantau). `ORDER_COLS` ditambah `target`.
  - `Dispatch.trackArrival(unitId: string, orderId: number, target: XY): void`
  - `Dispatch.onPosition(unitId: string, pos: XY, spdKmh: number, ts: number): boolean`: kalau `arrivedAt`, hapus pantauan, `complete(orderId)`, kembalikan true.
  - `Dispatch.init()` juga memuat pantauan: per unit, order terakhir yang diterima (`DISTINCT ON (unit_id) ... ORDER BY unit_id, acknowledged_at DESC, id DESC`) dipantau kalau `kind IN ('go_to','follow_route')` dan `status IN ('acknowledged','in_progress')`. `resetFromDb()` mengosongkan pantauan.
  - Processor: `order_acked` meneruskan `this.units.get(e.unitId)?.sessionOperatorId ?? null`; `handleTelemetry` setelah posisi diperbarui dan sebelum `effective()`: kalau `opStatus !== 'breakdown'` dan `dispatch.onPosition(u.id, r.xy, t.speedKmh, ts)` -> `opStatus 'standby'`, `opReason READY_REASON`, `opSource 'auto'`; resolved breakdown: `statusAfterRepair({ tabletSession: Boolean(u.sessionOperatorId), noOperator: Boolean(u.noOperator) })` menggantikan "selalu operating".

- [ ] **Step 1: Tulis tes gagal** `dispatch.test.ts` (DB rollback, `new DbWriter(sql, stubLog)` lalu `await writer.flush()`, ctx stub `{ units, fleets, proj: new LocalProjection(SITE_ORIGIN), nodes: new Map([['PARK', { x: 0, y: 0 }]]) }`, `publish = vi.fn()`; order di-insert sendiri status `sent`):
  - `assign_fleet` F2 untuk `DT-305`, ack `ts` operator `OPR-1001` -> baris lama `ended_at = ts`, baris baru `fleet_id 'F2'`, `acknowledged_at = ts`, `acknowledged_by 'OPR-1001'`; order `in_progress`.
  - `follow_route` ack -> `in_progress`, `completed_at` null; `standby` ack -> `completed`.
  - `go_to` target `{ nodeId: 'PARK' }` ack -> `onPosition('DT-305', { x: 25, y: 0 }, 10, t1)` false (masih jalan); `onPosition(..., 2, t2)` true -> flush -> order `completed`, `completed_at = t2`, `publish` dipanggil dengan `order_updated` status `completed`; panggilan berikutnya false.
  - Review Focus 3: `go_to` diterima lalu `resume` diterima -> `onPosition` di target `go_to` false, order `go_to` tetap `in_progress`.
  - Review Focus 5: DB berisi `follow_route` diterima `in_progress` target `PARK` sebagai order terakhir unit -> `new Dispatch(...).init()` lalu `onPosition` di PARK true; ditambah `resume` diterima lebih baru -> false.
- [ ] **Step 2: Tulis tes gagal** di `processor.test.ts`:
  - resolved breakdown: `sessionOperatorId 'OPR-1001'` + `opStatus 'breakdown'` -> `opStatus 'standby'`, `opReason 'S06'`; tanpa sesi -> `'operating'`; `noOperator true` -> standby `'S07'`.
  - tiba: `dispatch.trackArrival('DT-103', 9, { x: 0, y: 0 })`, stub `interpreter.process` mengembalikan `xy { x: 5, y: 0 }`, speed 0 -> `opStatus 'standby'`, `opReason 'S06'`, `opSource 'auto'`, `status 'standby'`, `reason 'S06'`.
- [ ] **Step 3:** Jalankan dua file tes dengan prefix `DATABASE_URL=postgres://fms:fms_dev_pw@localhost:5434/fms` -> FAIL.
- [ ] **Step 4:** Implementasi. Tes PASS, `make check` hijau.
- [ ] **Step 5:** Commit `feat(worker): status on order ack, arrival detection, ready after repair`.

---

### Task 5: Simulator: unit bertablet tidak bergerak atau ganti status sendiri

**Files:**
- Modify: `apps/simulator/src/engine.ts`, `apps/simulator/src/engine.test.ts`

**Interfaces:**
- Consumes: Task 1 (`READY_REASON`, `NO_OPERATOR_REASON`), `SimUnit.held` (Shift selesai).
- Produces (perilaku, nama fungsi yang ada):
  - `private operatorHeld(u: SimUnit): boolean` = `u.tablet || u.held` (kalau Shift selesai sudah membuat helper serupa, perluas yang itu).
  - `scheduleShift`: unit `operatorHeld` tidak di-`interrupt` ke `shift_start` dan dilewati di loop ISHOMA (tidak masuk ISHOMA, tidak di-resume dari ISHOMA). `updateUnit` `shift_start`: unit `operatorHeld` cuma berhenti, tanpa resume otomatis setelah 30 menit.
  - `applyWeather`: lewati `operatorHeld`.
  - `updateLoader` fleet nonaktif: unit `operatorHeld` tidak di-standby-kan sendiri. Aktivasi alat muat di `command` `assign_fleet` dan `fleet_active`: cuma kalau `!operatorHeld(ex)` (`f.active` tetap diubah).
  - `repair(u)`: `u.tablet` -> `interrupt(standby, Infinity)` + `setOpStatus(standby, READY_REASON)`; `u.held` -> `interrupt(standby, Infinity)`, `u.status = 'standby'`, `u.reason = NO_OPERATOR_REASON` tanpa emit; lainnya seperti sekarang.
  - `reset()`: `held = false` dulu (Shift selesai), lalu untuk `u.tablet`: lewati aktivasi alat muat dan resume `standby && reason !== 'S06'`; truk bertablet yang sedang diam (standby, shift_start, ishoma, idle_stop, parked, breakdown) cukup `u.fleetId = target; u.pendingFleetId = undefined` tanpa `command assign_fleet`.
  - `executeOrder` `go_to`: `if (u.status !== 'operating') this.setOpStatus(u, 'operating', null)` sebelum `goTo`/`goToPoint`.
  - `arrive(u, 'standby')`: truk tidak bermuatan -> `u.resume = null`.
  - `resumeWork(u)`: truk yang fasenya jadi `to_loader` dan `u.path?.toNode` bukan `loadNode` fleet-nya -> `routeToLoader(u)` (memperbaiki truk macet di tujuan `go_to` setelah Lanjut kerja / Mulai kerja).

- [ ] **Step 1:** `make sim-check`, simpan keluarannya (catat di scratchpad).
- [ ] **Step 2: Tulis tes gagal** di `engine.test.ts` (describe baru, `seed 7`, tanpa kejadian acak; `pos` dibandingkan dengan `Math.hypot`):
  - Semua engine baru memulai unit di fase `shift_start` 30 menit, jadi tiap tes `advance(2400)` dulu sebelum memasang tablet.
  - Bertablet diam di S04/S06: engine mulai `shiftByDate('2026-11-05','DS').start`, `advance(2400)`, `command tablet DT-103 attached`, `set_status standby S04`, `advance(120)`, catat posisi, `advance(900)` -> geser < 1 m, `status 'standby'`, `reason 'S04'`; `set_status standby S06`, `advance(900)` -> tetap; `set_status operating`, `advance(300)` -> geser > 50 m, fase bukan `standby`; tidak ada `status_set` `actor 'sim_operator'` untuk DT-103 di `ops`.
  - Lewat pergantian shift: engine mulai `shift.end` - 60 mnt, `advance(2400)`, DT-103 bertablet + `set_status standby S06`, `advance(3000)` -> fase tetap `standby`, reason `S06`, posisi tetap; DT-101 (tanpa tablet) sempat `reason 'S04'` setelah `shift.end`.
  - ISHOMA dan hujan: engine mulai `2026-11-05T03:00:00Z` (11.00 WITA), `advance(1800)`, DT-103 bertablet + `set_status operating`, maju per 60 detik selama 40 menit -> reason DT-103 tidak pernah `S03`, minimal satu truk tanpa tablet sempat `S03`; lalu `applyWeather('hujan_ringan')` -> DT-103 tetap operating, DT-101 jadi `S01`.
  - Review Focus 4: DT-103 bertablet, `command breakdown`, `command repair` -> `status 'standby'`, `reason 'S06'`, `advance(300)` posisi tetap.
  - Tiba `go_to` lalu Mulai kerja: tunggu DT-103 tidak bermuatan, `command order { kind: 'go_to', nodeId: 'PARK', orderId: 1, execute: true }`, maju per 60 detik sampai `phase 'standby'` dan `v 0` (maks 30 mnt), `set_status operating`, `advance(180)` -> `path.toNode === fleets.get('F1').loadNode`, sudah bergerak.
  - `reset()` tidak menjalankan DT-103 bertablet S06 (posisi tetap 300 detik); `fleet_active F5 true` dengan EX-05 bertablet S06 -> EX-05 tetap `standby`, `fleets.get('F5').active` true; `set_status operating` -> fase `work`.
- [ ] **Step 3:** `DATABASE_URL=postgres://fms:fms_dev_pw@localhost:5434/fms pnpm vitest run apps/simulator/src/engine.test.ts` -> FAIL.
- [ ] **Step 4:** Implementasi. Tes PASS (tes lama 3 jam dan snapshot tetap lulus), `make check` hijau.
- [ ] **Step 5:** `make sim-check` -> angka sama persis dengan Step 1 (perubahan cuma menyentuh unit bertablet/ditahan dan jalur perintah yang tidak dipakai sim-check). Kalau beda: cari sebabnya dulu, kalibrasi di PROGRESS Asumsi wajib tetap.
- [ ] **Step 6:** Commit `feat(simulator): tablet units never move or change status on their own`.

---

### Task 6: Server tablet: login S04, P2H S06, start-work, Lanjut operasi, `state.assignment`

**Files:**
- Create: `apps/web/src/server/modules/tablet/tablet-assignment.ts`, `apps/web/src/app/api/tablet/start-work/route.ts`, `apps/web/src/server/modules/tablet/start-work.test.ts`
- Modify: `tablet.service.ts` (`login`, `p2h` sekarang ~331-334, `setStatus` ~359-382, `state`), `tablet.controller.ts`, `tablet.repository.ts` (`activeOrderRoute`), `tablet-hold.ts` (`holdUnit`), `apps/web/src/components/tablet/types.ts`, `tablet-login.test.ts`, `apps/web/src/lib/i18n/en.ts`

**Interfaces:**
- Consumes: Task 1, Task 2, Task 3 (`UnitLive.rs`).
- Produces:
  - `notifyAssignmentChanged(unitId: string): Promise<void>`: `publishUi({ type: 'order_updated', data: { kind: 'assignment', unitId } }, unitId)` (papan Dispatch dan tablet ambil ulang).
  - `recordAssignmentAck(p: { unitId: string; operatorId: string; sessionId: number; at: Date }): Promise<Date | null>`: `sessionInfo` -> `acknowledgeAssignment` -> `notifyAssignmentChanged` kalau ada baris fleet.
  - `startWork(t: TabletSession): Promise<{ status: 'operating'; reasonCode: null; acknowledgedAt: string | null }>`. Urutan cek dan error (semua 409, pesan lewat `tr()`):
    1. P2H belum dikirim: `P2H_REQUIRED` "Kirim P2H dulu sebelum mulai kerja."
    2. breakdown terbuka: `UNIT_BREAKDOWN` "Unit masih breakdown. Mulai kerja setelah control room menyelesaikan perbaikan."
    3. live `st === 'operating'`: `ALREADY_OPERATING` "Unit sudah Operasi." (standby, delay, maintenance, offline, tanpa data live: boleh; operator yang sempat memilih Delay lewat Lapor kendala tetap bisa mulai)
    4. `assignmentFor` `kind 'none'`: `NO_ASSIGNMENT` "Belum ada penugasan. Tunggu arahan dispatcher."
       Lalu `recordAssignmentAck`, `publishTabletStatus(operating, null)`.
  - `POST /api/tablet/start-work` (tanpa body) -> `startWorkController()` -> `{ data: <hasil startWork> }`.
  - `login`: setelah `sendSim tablet attached:true`, kalau tidak ada breakdown terbuka -> `publishTabletStatus(standby, SHIFT_CHANGE_REASON)`; lalu `notifyAssignmentChanged(unitId)`.
  - `p2h` lolos: kalau tidak ada breakdown terbuka -> `publishTabletStatus(standby, READY_REASON)` (bukan operating); respon tetap `{ ok: true, failed, breakdownId: null }`.
  - `setStatus(t, 'operating', null)`: live `isReadyState` -> `return startWork(t)`; selain itu status seperti biasa lalu `recordAssignmentAck` (setiap Operasi dari tablet dicatat sebagai penugasan diterima).
  - `holdUnit`: panggil `notifyAssignmentChanged(unitId)` di akhir.
  - `state(t)` + `TabletState.assignment: TabletAssignment` (dari `assignmentFor(db(), t.unitId)`).
  - `activeOrderRoute`: cuma order dengan `status IN ('acknowledged','in_progress')` (follow_route sekarang selesai saat tiba, jadi rute lama tidak boleh menimpa rute fleet setelah Mulai kerja).
  - `en.ts`: empat pesan error di atas (EN: "Send the P2H before starting work.", "The unit is still broken down. Start work after the control room completes the repair.", "The unit is already operating.", "No assignment yet. Wait for dispatcher instructions.") dan label `EN_DATA` lima tugas support: "Road maintenance", "East disposal dozing", "West disposal dozing", "Dust suppression", "Field refuelling".

- [ ] **Step 1: Perbarui tes** `tablet-login.test.ts` (tes ini sekarang akan gagal):
  - "di unit yang sama": `statusSets()` -> `[{ unitId: 'DT-101', status: 'standby', reasonCode: 'S04', source: 'tablet' }]`; `published` -> `operator_session` lalu `status_set` S04; `simSent` -> `[{ cmd: 'tablet', unitId: 'DT-101', attached: true }, { cmd: 'set_status', unitId: 'DT-101', status: 'standby', reasonCode: 'S04' }]`.
  - "di unit lain": `statusSets()` -> S07 DT-102 lalu S04 DT-101. "closed false": `statusSets()` -> cuma S04 DT-101.
  - Tes baru: `openBreakdown` 5 cuma untuk DT-101 -> tidak ada `status_set` dan `set_status` untuk DT-101.
- [ ] **Step 2: Tulis tes gagal** `start-work.test.ts` (salin harness `shift-end.test.ts`: mock `server-only`, Redis dengan `get` per key termasuk `KEYS.liveUnit`, ops + `publishUi` spy, `@/server/db` ke transaksi tes, cookie, `openBreakdownForUnit`; sesi DT-103 di-insert sendiri, `p2h` `{}` kecuali disebut; baris `fleet_assignment` terbuka DT-103 = F1 dan DT-305 = null disiapkan sendiri di transaksi, jangan bergantung pada state demo):
  - Sukses (live standby S06, sim 10.00): hasil `{ status: 'operating', reasonCode: null, acknowledgedAt: at('10:00').toISOString() }`; baris `fleet_assignment` DT-103 `acknowledged_at` 10.00, `acknowledged_by` operator; `statusSets()` `[{ status: 'operating', reasonCode: null, source: 'tablet' }]`; `simSent` berisi `set_status operating`; `publishUi` dipanggil dengan `{ type: 'order_updated', data: { kind: 'assignment', unitId: 'DT-103' } }`.
  - Review Focus 1: panggilan kedua jam 10.01 (live masih S06) -> `acknowledgedAt` tetap 10.00.
  - `p2h` null -> `P2H_REQUIRED`, tanpa publish. Breakdown terbuka -> `UNIT_BREAKDOWN`. Live operating -> `ALREADY_OPERATING`. Sesi di DT-305 -> `NO_ASSIGNMENT`.
  - Review Focus 4: `p2h` berisi `failed` (pernah ada X), `openBreakdown` null -> sukses.
  - `setStatus(t, 'operating', null)` live S06 -> ack tercatat (sama dengan startWork); live standby S12 -> `status_set` operating dan ack juga tercatat.
  - `p2h(t, semua true, {}, 999999)` -> `statusSets()` `[{ status: 'standby', reasonCode: 'S06' }]`, `simSent` berisi `set_status standby S06`; dengan breakdown terbuka -> tidak ada `status_set`.
  - `activeOrderRoute('DT-103')`: `follow_route` diterima `in_progress` dengan `route_id 'R-F1-HAUL'` -> rute kembali; status `completed` -> null.
- [ ] **Step 3:** Jalankan dua file tes dengan prefix `DATABASE_URL=postgres://fms:fms_dev_pw@localhost:5434/fms` -> FAIL.
- [ ] **Step 4:** Implementasi + route + kamus. Tes PASS, `make check` hijau (`i18n.test.ts` termasuk).
- [ ] **Step 5:** Commit `feat(tablet): ready state after P2H, start work endpoint, assignment in state`.

---

### Task 7: Server dispatch: status saat ack, fleet diubah oleh, data lencana papan

**Files:**
- Modify: `apps/web/src/server/modules/dispatch/dispatch.service.ts` (`ackFromTablet` ~182-222, `setFleet`, `board`), `dispatch.repository.ts` (`setFleetActive`), `apps/web/src/app/api/tablet/orders/[id]/ack/route.ts`, `apps/web/src/server/modules/demo/demo.service.ts` (`reset`)
- Create: `apps/web/src/server/modules/dispatch/dispatch-ack.test.ts`

**Interfaces:**
- Consumes: Task 1 (`statusOnAck`, `assignmentAcknowledged`), Task 2 (`openTruckSessions`), Task 6 (`recordAssignmentAck`).
- Produces:
  - `ackFromTablet(orderId: number, t: TabletSession)` (route memberi `t` utuh). Urutan: `publishOps order_acked` -> `sendSim order execute:true` -> `statusOnAck(o.kind, { fleetId: o.fleetId, reasonCode: target.reasonCode })` -> kalau tidak null dan tidak ada breakdown terbuka: `publishTabletStatus(...)` -> kalau `kind === 'resume'`: `recordAssignmentAck({ unitId, operatorId, sessionId, at })`. Blok `status_set` lama (cuma standby/resume) dihapus.
  - `setFleetActive(id: string, active: boolean, p: { by: string; at: Date })`: `updated_at = p.at` (jam site, bukan `now()`), `updated_by = p.by`. `setFleet` memberi `{ by: actor, at }` dan publish `order_updated { kind: 'fleet', fleetId, active }` dengan `unitId = f.loaderUnitId` (global + kanal tablet alat muat).
  - Demo reset: `UPDATE fleet SET is_active = ..., updated_at = ${at}, updated_by = NULL`.
  - `board().trucks[i].session: { operatorName: string; loginAt: string; acknowledged: boolean } | null` (gabung `openTruckSessions` + `assignmentAcknowledged`).

- [ ] **Step 1: Tulis tes gagal** `dispatch-ack.test.ts` (mock saja, tanpa DB: `server-only`, Redis `hget` jam sim, ops, `./dispatch.repository`, routes repository, `openBreakdownForUnit`, `@/server/modules/tablet/tablet-assignment`):
  - `assign_fleet` F2 -> `published` tipe `['order_acked', 'status_set']` dengan operating; `simSent` `order` dulu lalu `set_status operating`.
  - `assign_fleet` null, `go_to_workshop`, `refuel` -> tanpa `status_set` dan `set_status`.
  - `standby` `target.reasonCode 'S12'` -> standby S12; tanpa reasonCode -> S06.
  - `resume` -> operating + `recordAssignmentAck` dipanggil dengan `{ unitId, operatorId, sessionId }` dari `t`; `go_to`/`follow_route` -> operating, `recordAssignmentAck` tidak dipanggil.
  - Breakdown terbuka -> `order` tetap terkirim, tanpa `status_set`.
  - `setFleet('F5', true, 'dispatcher')` -> `setFleetActive('F5', true, { by: 'dispatcher', at })`, `publishUi` dengan unitId `'EX-05'`.
  - `board()` -> truk dengan sesi + ack >= login `acknowledged true`; ack null `false`; tanpa sesi `session null`.
- [ ] **Step 2:** `DATABASE_URL=postgres://fms:fms_dev_pw@localhost:5434/fms pnpm vitest run apps/web/src/server/modules/dispatch/dispatch-ack.test.ts` -> FAIL.
- [ ] **Step 3:** Implementasi. Tes PASS, `make check` hijau.
- [ ] **Step 4:** Commit `feat(dispatch): status on tablet ack, fleet changed by, session badges data`.

---

### Task 8: Tablet UI: kartu Arahan penugasan + panel ringkas

**Files:**
- Create: `apps/web/src/components/tablet/assignment-view.ts`, `assignment-view.test.ts`, `assignment-card.tsx`
- Modify: `tablet-main.tsx` (panel kanan sekarang ~224-280, area peta ~203-222), `tablet-app.tsx` (handler SSE `order_updated`, efek isi store), `setup-screens.tsx` (tombol P2H ~540 dan docstring ~252), `toasts.ts` (jenis `'assignment'`) + modal detailnya, `apps/web/src/lib/i18n/en.ts`, `e2e/i18n.spec.ts` (~120), `scripts/capture.mjs` (~174)

**Interfaces:**
- Consumes: Task 6 (`TabletState.assignment`, `POST /api/tablet/start-work`), Task 3 (`me.rs`), Task 1 (`isReadyState`), toast Shift selesai.
- Produces:
  - `showAssignmentCard(p: { st: UnitStatus | undefined; rs: string | null | undefined; pendingOrders: number; startedLocally: boolean }): boolean` = `isReadyState` && `pendingOrders === 0` && `!startedLocally`.
  - `assignmentKey(a: TabletAssignment): string` (`kind|fleetId|task`), `assignmentToast(prev: TabletAssignment | undefined, next: TabletAssignment): string | null`, `assignedByText(a: Pick<TabletAssignment, 'assignedBy' | 'assignedAt'>, now: string): string`.
  - `AssignmentCard({ assignment, reasonLabel, onStart, onReport, className })` (kartu besar) dan `AssignmentPanel({ assignment, className })` (ringkas).
  - Copy (ID -> EN, semua lewat `tr()`): region kartu "Arahan penugasan" -> "Assignment"; region panel "Penugasan aktif" -> "Current assignment"; "Mulai kerja" (sudah ada); "Lapor kendala" -> "Report a problem"; "Kirim P2H" -> "Send P2H"; "Menunggu arahan dispatcher" -> "Waiting for dispatcher instructions"; "Unit ini belum punya penugasan. Dispatcher akan mengirim perintah ke tablet ini." -> "This unit has no assignment yet. The dispatcher will send an order to this tablet."; "{0} belum aktif. Tunggu dispatcher mengaktifkan fleet." -> "{0} is not active yet. Wait for the dispatcher to activate it."; "Unit tetap diam sampai Mulai kerja ditekan." -> "The unit stays put until you press Start work."; "Alat muat" -> "Loader"; "Titik muat" -> "Loading point"; "Titik buang" -> "Dumping point"; "Material"; "Target"; "Truk" -> "Trucks"; "{0} truk" -> "{0} trucks"; "{0} rit per shift" -> "{0} loads per shift"; "{0} per shift"; "Dari" -> "From"; "Penugasan awal shift" -> "Start of shift assignment"; "Penugasan baru: {0}" -> "New assignment: {0}"; "Penugasan selesai. Tunggu arahan dispatcher." -> "Assignment ended. Wait for dispatcher instructions."; "Mulai kerja belum terkirim, coba lagi" -> "Start work was not sent, try again".
- Tata letak:
  - Kartu besar tampil kalau `showAssignmentCard`. 1280: di area peta `absolute inset-x-6 bottom-6 z-30` (posisi kartu perintah, keduanya tidak pernah tampil bersamaan), `rounded-float border-2 border-accent bg-surface-1 p-5 shadow-float`. 393: kartu yang sama di `aside` sebagai elemen pertama `col-span-2`, lebar penuh di bawah peta (render dua kali dengan `max-md:hidden` / `md:hidden`; role selector Playwright mengabaikan yang tersembunyi).
  - Isi: label "Arahan penugasan" (`text-dense text-accent-text`), judul `fleetName` atau tugas (`text-title`), `dl` 3 kolom (HP 2): fleet = Alat muat (`EX-01, {operator}`), Titik muat, Titik buang, Material (`OB (BCM)`), Target (`20 rit per shift`), Dari; loader = Titik muat, Titik buang, Material, Truk (`7 truk` + daftar kode `text-dense text-ink-2`), Target (`fmtQty(5710, 'BCM')` per shift), Dari; support = Tugas; none = "Menunggu arahan dispatcher" + penjelasan (`{0} belum aktif...` kalau `fleetName` terisi). Baris "Unit tetap diam sampai Mulai kerja ditekan." untuk kind selain none. Tombol "Mulai kerja" (`size="touch" className="h-20 px-10 text-title"`, tidak ada untuk none) dan "Lapor kendala" (`variant="secondary"`, membuka `setOverlay('status')`).
  - Mulai kerja: tombol dikunci selama request, sukses -> `startedLocally` true (kartu langsung mengecil) sampai `me.st` bukan standby atau 15 detik lewat; gagal -> toast error pesan server.
  - Panel ringkas (`AssignmentPanel`) di `aside` di atas "Menuju" kalau kartu besar tidak tampil: label, fleet/tugas `text-section font-semibold`, 2 baris `text-dense text-ink-2` (alat muat, `{muat} ke {buang}`, material + target). Blok "Menuju" cuma dirender kalau ada `destination` (alat muat dan support tidak lagi melihat "Menunggu perintah" palsu).
  - Blok Status: `${STATUS_LABEL[st]}: ${nama alasan}` kalau `rs` ada (nama dari `state.delayCodes`), contoh "Standby: Menunggu perintah".
  - `tablet-app.tsx`: `order_updated` dengan `data.kind` `'assignment'` atau `'fleet'` -> `refetch()`; efek isi store menyimpan `assignment` sebelumnya di ref, `assignmentToast` tidak null -> push toast jenis `'assignment'` (ikon lucide `ClipboardList`, token accent; modal detail berisi fleet, alat muat, titik muat/buang, material). Komentar "follow_route langsung completed saat diterima" diperbarui.
  - P2H: tombol tanpa X jadi `tr('Kirim P2H')`. `e2e/i18n.spec.ts` klik "Send P2H" (bukan "Start work"); `scripts/capture.mjs` klik "Kirim P2H" lalu "Mulai kerja" di kartu.

- [ ] **Step 1: Tulis tes gagal** `assignment-view.test.ts`:
  - `showAssignmentCard`: standby S06 / 0 / false -> true; S04 -> true; S12 -> false; operating -> false; `pendingOrders 1` -> false (Review Focus 2); `startedLocally true` -> false (Review Focus 1).
  - `assignmentToast`: prev undefined -> null; key sama -> null; fleet F1 -> fleet F2 `fleetName 'Fleet EX-02'` -> `'Penugasan baru: Fleet EX-02'` (Review Focus 2); none -> loader `'Fleet EX-05'` -> `'Penugasan baru: Fleet EX-05'`; fleet -> none -> `'Penugasan selesai. Tunggu arahan dispatcher.'`.
  - `assignedByText`: `assignedBy null` -> `'Penugasan awal shift'`; `{ name: 'Rina' }`, `assignedAt '2026-11-07T02:12:00Z'`, now hari yang sama -> `'Rina, 10.12'`; now `'2026-11-08T01:00:00Z'` -> `'Rina, 7 Nov 10.12'`.
- [ ] **Step 2:** `DATABASE_URL=postgres://fms:fms_dev_pw@localhost:5434/fms pnpm vitest run apps/web/src/components/tablet/assignment-view.test.ts` -> FAIL.
- [ ] **Step 3:** Implementasi helper, komponen, wiring, kamus. Tes PASS, `make check` hijau.
- [ ] **Step 4: Cek browser** (`http://localhost:3400/tablet`, 1280x800 dan 393x852, tema siang dan malam): DT-103 setelah Kirim P2H -> kartu besar dengan isi benar, Mulai kerja -> kartu mengecil, panel ringkas di atas Menuju, status Operasi; EX-01 -> kartu alat muat (truk + target produksi); GR-01 -> tugas "Perawatan jalan"; DT-305 -> "Menunggu arahan dispatcher" tanpa Mulai kerja; Lapor kendala membuka Problem productivity; tidak ada teks terpotong atau scroll horizontal di 393. Bandingkan dengan `docs/06-design-system.md` bagian 5.3, perbaiki yang jelek.
- [ ] **Step 5:** Commit `feat(tablet): assignment card and panel on the main screen`.

---

### Task 9: Papan Dispatch: lencana Siap + Belum diterima

**Files:**
- Create: `apps/web/src/components/dispatch/truck-badges.ts`, `truck-badges.test.ts`
- Modify: `apps/web/src/components/dispatch/dispatch-board.tsx` (`Truck` type ~50, `TruckCard` ~404-484), `apps/web/src/lib/i18n/en.ts`

**Interfaces:**
- Consumes: Task 7 (`Truck.session`), Task 3 (`rs` live).
- Produces:
  - `truckBadges(p: { session: { acknowledged: boolean } | null; fleetId: string | null; st: UnitStatus; rs: string | null | undefined }): ('ready' | 'unacknowledged')[]`: `ready` kalau ada sesi dan standby S06; `unacknowledged` kalau ada sesi, `fleetId` terisi, dan belum diterima.
  - `TruckCard`: langganan `rs` unit itu saja (`useUnits((s) => s.units[t.id]?.rs)`); nama operator = `t.session.operatorName` kalau ada sesi, selain itu roster; baris lencana `flex-wrap gap-1`: Siap = `CircleCheck` (`text-st-operating`) + "Siap", `border-line text-ink`; Belum diterima = `Clock` (`text-accent-text`) + "Belum diterima", `border-accent/60 text-accent-text`; `rounded-sign px-1.5 text-label`. EN: "Siap" -> "Ready", "Belum diterima" -> "Not acknowledged".

- [ ] **Step 1: Tulis tes gagal** `truck-badges.test.ts`: sesi belum diterima + F1 + standby S06 -> `['ready', 'unacknowledged']`; sudah diterima + S06 -> `['ready']`; belum diterima + operating -> `['unacknowledged']`; tanpa sesi -> `[]`; belum diterima + `fleetId null` + S06 -> `['ready']`; standby S04 -> tanpa `ready`.
- [ ] **Step 2:** `DATABASE_URL=postgres://fms:fms_dev_pw@localhost:5434/fms pnpm vitest run apps/web/src/components/dispatch/truck-badges.test.ts` -> FAIL.
- [ ] **Step 3:** Implementasi. Tes PASS, `make check` hijau.
- [ ] **Step 4: Cek browser** `/dispatch` 1280 px: DT-103 login + Kirim P2H -> kartu truk menampilkan dua lencana; Mulai kerja -> Siap hilang dalam beberapa detik dan Belum diterima hilang setelah papan ambil ulang; kartu tanpa sesi tidak berubah; lencana tidak membuat kartu 236 px meluap.
- [ ] **Step 5:** Commit `feat(dispatch): ready and not acknowledged badges on truck cards`.

---

### Task 10: E2E, capture, cek visual

**Files:**
- Create: `e2e/assignment.spec.ts`
- Modify: `e2e/tablet-helpers.ts` (buat kalau belum ada), `e2e/i18n.spec.ts`, `scripts/capture.mjs`, `docs/08-demo-script.md` bagian 3 (baris screenshot baru)

**Interfaces:**
- Consumes: semua task sebelumnya, app jalan + seed.
- Produces: helper `pairAndLogin(page, unitId)`, `submitP2h(page, button = 'Kirim P2H')` (HM dari `state.p2h.lastHm` dibulatkan ke atas), `tabletState(page)`, `waitLive(page, st, rs?)` (poll `/api/tablet/state` sampai `data.live.st`/`rs` cocok, timeout 30 detik). Kalau helper Shift selesai sudah ada dengan nama lain, perluas yang itu dan ganti tombol submit P2H-nya ke "Kirim P2H".

- [ ] **Step 1: Tulis spec** `assignment.spec.ts` (`beforeAll`: login dispatcher, `/api/demo/speed { paused: false, speed: 1 }`, `/api/demo/reset`; `afterAll`: `/api/demo/reset` supaya unit yang ditahan dilepas). Untuk tiap viewport `{ 1280x800 }` dan `{ 393x852 }`, satu context per unit, keluar lewat `POST /api/tablet/logout` di akhir tiap tes:
  - DT-103: setelah Kirim P2H, `waitLive('standby', 'S06')`; region "Arahan penugasan" berisi "Fleet EX-01", "EX-01", nama titik muat/buang dari `state.assignment`; blok status "Standby: Menunggu perintah"; `scrollWidth <= innerWidth`; tombol Mulai kerja `toBeInViewport()`. Di 1280: context dispatcher kedua buka `/dispatch`, kartu DT-103 menampilkan "Siap" dan "Belum diterima". Klik Mulai kerja -> `waitLive('operating')`, region "Arahan penugasan" hilang, region "Penugasan aktif" tampil; di 1280 papan: "Siap" dan "Belum diterima" hilang dalam 15 detik.
  - DT-305: kartu "Menunggu arahan dispatcher", tombol Mulai kerja `toHaveCount(0)`, "Lapor kendala" tampil, `state.assignment.kind === 'none'`, status S06.
  - EX-01: kartu berisi "Fleet EX-01" dan `{n} truk` dengan `n = state.assignment.trucks.length`; Mulai kerja -> `waitLive('operating')`.
  - Screenshot tiap langkah ke `output/e2e/assignment/<unit>-<langkah>-<lebar>.png` (kartu, sesudah mulai, papan sebelum/sesudah).
- [ ] **Step 2:** `e2e/i18n.spec.ts`: kalau `addCookies` masih memakai `url: 'http://localhost:3200'` tertulis mati, ganti dengan `const BASE = process.env.BASE_URL ?? 'http://localhost:3200'` (kalau tidak, cookie bahasa Inggris tidak terpasang di 3400 dan tes bahasa gagal); setelah "Send P2H" pastikan region "Assignment" berisi "Waiting for dispatcher instructions" (DT-305 tidak punya fleet, jadi tidak ada Start work). `scripts/capture.mjs`: setelah Kirim P2H tunggu region "Arahan penugasan", potret shot baru `NN-tablet-assignment` (NN = nomor dua digit berikutnya yang belum dipakai di capture.mjs dan `docs/08-demo-script.md` bagian 3; tambahkan ke daftar `['10','11','12','13']`), lalu klik "Mulai kerja" dan lanjut seperti sekarang. Tambah barisnya di tabel screenshot docs/08.
- [ ] **Step 3:** `BASE_URL=http://localhost:3400 pnpm e2e` -> semua lulus (spec lama + Shift selesai + baru).
- [ ] **Step 4:** `BASE_URL=http://localhost:3400 ONLY=10 pnpm capture` (plus id shot baru) -> sukses.
- [ ] **Step 5: Cek visual:** buka tiap PNG (Read) dan bandingkan dengan `docs/06-design-system.md` (spasi, tipografi Archivo, kontras siang/malam, lencana terbaca tanpa warna, tidak ada teks terpotong di 393). Perbaiki yang jelek, ulangi Step 3.
- [ ] **Step 6:** Commit `test(e2e): assignment flow on tablet and dispatch board`.

---

### Task 11: Docs + progress + docs-sweep

**Files:** `docs/02-features.md` (B1 tombol Kirim P2H dan status S04/S06; B2 kartu + panel Arahan penugasan, alasan di blok Status, Menuju cuma kalau ada tujuan; B3 Lanjut operasi dari S04/S06 = Mulai kerja; B6 status saat Terima + toast Penugasan baru; A2 alasan live di Armada/detail; A4 lencana Siap/Belum diterima), `docs/03-domain-mining.md` (bagian 3: urutan status operator tablet, aturan ack, tiba = S06, breakdown selesai = S06/S07), `docs/04-architecture.md` (bagian 4.4 kunci `rs` di `units`; bagian 6 `POST /api/tablet/start-work` + `state.assignment` + perubahan P2H "tanpa X = Standby S06"; perilaku worker ack/tiba), `docs/05-data-model.md` (migration + kolom baru + arti "diterima per sesi"), `docs/06-design-system.md` (5.2 lencana; 5.3 kartu besar, panel ringkas, susunan HP), `docs/07-simulator.md` bagian 9 (unit bertablet tidak bergerak/ganti status sendiri, kedatangan dideteksi worker), `docs/08-demo-script.md` (H-1: Kirim P2H lalu Mulai kerja; menit 3 sampai 4: setelah breakdown selesai DT-204 Standby S06, tekan Mulai kerja; menit 7: Terima pindah fleet langsung Operasi), `docs/11-flow-v2-gap.md` (bagian 4 selesai), `PROGRESS.md` (catatan sesi + angka SSE sebelum/sesudah + sim-check; Asumsi: follow_route/go_to selesai saat tiba dalam 30 m dan <= 5 km/jam menggantikan asumsi "selesai saat diterima"; assign_fleet tanpa fleet, go_to_workshop, refuel tidak mengubah status saat Terima; start-work cuma menolak unit yang sudah Operasi; setiap Operasi dari tablet dan Terima "Lanjut kerja" mencatat penugasan diterima; alat muat bertablet tidak dinyalakan/dimatikan simulator; unit ditahan tanpa operator setelah breakdown selesai tetap Standby S07). Jangan ubah `CLAUDE.md` dan `docs/10-migration-plan.md`.

- [ ] **Step 1:** Perbarui docs di atas (tanpa em/en dash).
- [ ] **Step 2:** Jalankan agen `docs-sweep` dengan daftar file yang berubah di branch untuk fitur ini (Task 1 sampai 10), perbaiki temuannya.
- [ ] **Step 3:** `make check` hijau, `BASE_URL=http://localhost:3400 pnpm e2e` hijau.
- [ ] **Step 4:** Commit `docs: ready state and tablet assignment`.
