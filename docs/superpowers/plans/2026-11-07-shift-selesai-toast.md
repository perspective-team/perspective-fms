# Shift selesai + HM akhir + toast tablet: rencana implementasi

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Operator menutup shift dari layar utama tablet dengan mengetik HM akhir; data shift tersimpan otomatis; sesi yang lupa ditutup tetap tertutup benar; semua notifikasi tablet tampil sebagai toast besar.

**Architecture:** Aturan murni (shift milik login, validasi HM akhir, syarat timeout) di `packages/domain`. SQL sesi + ringkasan di `packages/db/src/repo/sessions.ts`, dipakai web (tutup manual, replaced, logout teknis) dan worker (timeout). Web: endpoint `shift-summary` + `shift-end`, tablet terakhir aktif di Redis. Worker: job timeout + alert `hm_missing` + atribusi operator null untuk unit ditahan. Simulator: unit `held`. Tablet: tombol + modal Shift selesai, layar selesai, sistem toast + modal detail.

**Tech Stack:** TypeScript strict, Next.js App Router, Zod, `postgres` raw SQL, dbmate, ioredis, Zustand, Vitest, Playwright, Biome.

**Spec:** `docs/superpowers/specs/2026-11-07-shift-selesai-toast-design.md` (baca dulu, rencana ini merujuk ke sana).

## Global Constraints

- Lapisan backend: route -> controller (Zod + cek sesi) -> service -> repository. SQL parameterized lewat tagged template.
- Migration baru, jangan edit migration lama. Nama: `20261107000000_shift_end.sql`, header `-- migrate:up` / `-- migrate:down`.
- Nama channel/key Redis cuma dari `packages/shared/src/channels.ts`.
- Semua teks UI lewat `tr()` + entri di `apps/web/src/lib/i18n/en.ts`; judul alert worker diterjemahkan lewat `EN_PATTERNS`. Tanpa em dash (U+2014) atau en dash (U+2013).
- Warna cuma token, tanpa hex di komponen, tanpa `backdrop-blur`. Status selalu ikon/label + warna. Angka live `tabular-nums`, format lewat helper `packages/domain`.
- HM format desimal koma: `parseHm` / `fmtHmInput` (`packages/domain/src/format.ts`).
- Konstanta (satu tempat, `packages/domain/src/session.ts`): `EARLY_LOGIN_MIN = 60`, `SESSION_TIMEOUT_AFTER_SHIFT_MIN = 120`, `TABLET_IDLE_MIN = 30`, `SHIFT_REMINDER_MIN = 15`, `HM_GAP_TOLERANCE_H = 1`, `TOAST_MS = 6000`, `TOAST_MAX = 3`.
- Simulator tidak menulis DB; worker satu-satunya pembuat alert.
- Shell rule untuk subagent: baca/cari pakai Read/Grep/Glob, satu perintah sederhana per Bash call, tanpa `$(...)`, backtick, loop, subshell; ubah file pakai Edit/Write.
- Commit: conventional commits Inggris singkat, tanpa baris atribusi Claude. Jangan ikut commit `CLAUDE.md`, `docs/10-migration-plan.md`, `docs/migration/` (kerjaan Abel sendiri).
- Cek per task: `pnpm typecheck && pnpm lint && pnpm test` hijau sebelum commit.

## Review Focus

1. Operator menekan "Selesai shift" dua kali cepat (double tap): sesi cuma ditutup sekali, request kedua dapat 401, tablet tetap di layar selesai, tidak ada error merah. Tes di Task 5 dan Task 9.
2. HM akhir sama persis dengan HM awal (unit tidak bergerak sepanjang shift): diterima, bukan ditolak. Tes di Task 1.
3. Shift selesai saat unit sedang breakdown: status breakdown tidak berubah jadi Standby S07. Tes di Task 5.
4. Restart worker di tengah unit ditahan: unit tetap tanpa operator setelah restart (penanda ikut snapshot). Tes di Task 6.
5. Toast datang beruntun lebih dari 3: yang paling lama dibuang, modal detail yang sedang terbuka tidak ikut tertutup. Tes di Task 8.

---

### Task 0: Commit kerjaan 6 Nov yang belum di-commit

Cuma kalau Abel sudah bilang boleh commit (tanya dulu kalau belum). Kerjaan 6 Nov (Problem productivity, Idle F/R/P, breakdown Lainnya, HM prefill, warna status) di-commit terpisah dulu supaya diff fitur ini bersih.

- [ ] **Step 1:** `pnpm typecheck && pnpm lint && pnpm test`, harus hijau.
- [ ] **Step 2:** Commit file kerjaan 6 Nov saja (bukan `CLAUDE.md`, `docs/10-migration-plan.md`, `docs/migration/`):

```bash
git add PROGRESS.md apps/web/src/components/tablet/setup-screens.tsx apps/web/src/components/tablet/tablet-main.tsx apps/web/src/lib/i18n/en.ts apps/web/src/server/modules/reports/reports.repository.ts apps/web/src/server/modules/tablet/tablet.schema.ts apps/web/src/server/modules/tablet/tablet.service.ts data/master/delay-codes.json docs/02-features.md docs/03-domain-mining.md docs/04-architecture.md docs/06-design-system.md docs/08-demo-script.md tools/master/generate_master.py docs/11-flow-v2-gap.md docs/superpowers/
git commit -m "feat(tablet): productivity problem sheet, idle codes, breakdown note, HM prefill"
```

---

### Task 1: Aturan sesi murni di domain

**Files:**
- Create: `packages/domain/src/session.ts`, `packages/domain/src/session.test.ts`
- Modify: `packages/domain/src/index.ts` (export)

**Interfaces:**
- Produces:
  - konstanta di Global Constraints
  - `shiftForLogin(at: Date): ShiftInfo`: kalau shift berikutnya mulai dalam `EARLY_LOGIN_MIN` menit dari `at`, kembalikan shift berikutnya, selain itu `shiftAt(at)`.
  - `type HmEndCheck = { ok: false; code: 'below_start'; min: number } | { ok: true; gapHours: number; largeGap: boolean }`
  - `checkHmEnd(p: { hmEnd: number; hmStart: number | null; workSeconds: number }): HmEndCheck`. `largeGap = gapHours > workSeconds/3600 + HM_GAP_TOLERANCE_H`. `hmStart` null: selalu ok, `gapHours` 0, `largeGap` false.
  - `sessionTimedOut(p: { shiftEnd: Date; simNow: Date; lastSeenMs: number | null; wallNowMs: number }): boolean`: true kalau `simNow >= shiftEnd + 120 mnt` dan (`lastSeenMs` null atau `wallNowMs - lastSeenMs >= 30 mnt`).
  - `workWindowEnd(p: { reason: SessionEndReason; logoutAt: Date; lastSeenAt: Date | null }): Date`: `shift_end` -> `logoutAt`; lainnya -> `min(logoutAt, lastSeenAt ?? logoutAt)`.
  - `type SessionEndReason = 'shift_end' | 'replaced' | 'timeout' | 'logout'` (export dari `packages/shared/src/domain-enums.ts` sebagai `SESSION_END_REASONS`, domain re-use tipe itu).

- [ ] **Step 1: Tulis tes gagal** `session.test.ts`:
  - `shiftForLogin(new Date('2026-11-07T09:50:00Z'))` (17:50 WITA) -> `code 'NS'`, `shiftDate '2026-11-07'`; `09:00Z` (17:00 WITA) -> `'DS'`; `22:10Z` (06:10 WITA hari berikut) -> `'DS'` tanggal `'2026-11-08'`.
  - `checkHmEnd({ hmEnd: 15780.2, hmStart: 15780.2, workSeconds: 3600 })` -> `{ ok: true, gapHours: 0, largeGap: false }` (Review Focus 2).
  - `checkHmEnd({ hmEnd: 15779.9, hmStart: 15780.2, workSeconds: 3600 })` -> `{ ok: false, code: 'below_start', min: 15780.2 }`.
  - `checkHmEnd({ hmEnd: 15793.3, hmStart: 15780.2, workSeconds: 12*3600 })` -> `largeGap: true` (13,1 > 13); `15793.2` -> `largeGap: false`.
  - `sessionTimedOut`: shiftEnd 10:00Z, simNow 11:59Z -> false; simNow 12:00Z + lastSeen null -> true; simNow 12:00Z + lastSeen 10 mnt lalu -> false; lastSeen 30 mnt lalu -> true.
  - `workWindowEnd`: `shift_end` abaikan lastSeen; `timeout` dengan lastSeen lebih awal -> lastSeen; lastSeen null -> logoutAt.
- [ ] **Step 2:** `pnpm vitest run packages/domain/src/session.test.ts` -> FAIL (modul belum ada).
- [ ] **Step 3:** Implementasi di `session.ts` (pakai `shiftAt` dari `shift.ts`; `checkHmEnd` bulatkan `gapHours` ke 1 desimal sebelum dibandingkan supaya 13,1 vs 13 stabil).
- [ ] **Step 4:** Tes PASS.
- [ ] **Step 5:** Commit `feat(domain): shift end rules for tablet sessions`.

---

### Task 2: Migration + skema bersama + key Redis

**Files:**
- Create: `infra/db/migrations/20261107000000_shift_end.sql`
- Modify: `packages/shared/src/domain-enums.ts` (`SESSION_END_REASONS`, `ALERT_TYPES` + `'hm_missing'`), `packages/shared/src/channels.ts`, `packages/shared/src/events.ts`, Create `packages/shared/src/session.ts` (+ export di index), `apps/web/src/components/alerts/alerts-view.tsx` (label `hm_missing`), `apps/web/src/lib/i18n/en.ts`

**Interfaces:**
- Produces:
  - Kolom `operator_session.end_reason`, `hm_logout_source`, `summary` (definisi persis di spec bagian Data, `end_reason` termasuk `'logout'`).
  - `alert.type` CHECK ditambah `'hm_missing'`. Cek nama constraint dulu (`make psql`, `\d alert`), dugaan `alert_type_check`; migration `DROP CONSTRAINT` + `ADD CONSTRAINT` dengan nama sama. `migrate:down` membalik semuanya.
  - `KEYS.tabletSeen(sessionId: number) => \`tablet:seen:${sessionId}\`` (nilai: epoch ms jam dinding, TTL 86400 detik).
  - `operator_session` ops event: field baru opsional `hold: z.boolean().optional()` (true = unit ditahan tanpa operator).
  - Ops event baru `session_hm_filled`: `{ ...base, type, unitId: string, sessionId: number }`.
  - `simCommandSchema` `tablet`: field baru `hold: z.boolean().optional()`.
  - `sessionSummarySchema` (Zod) + `type SessionSummary` di `packages/shared/src/session.ts`, bentuk persis contoh JSON spec: `{ workSeconds, statusSeconds: Partial<Record<UnitStatus, number>>, cycles: number | null, production: { material: string; qty: number; unit: string }[] | null, unitKind: 'hauler' | 'loader' | 'support', hmStart: number | null, hmEnd: number | null }`. `cycles`/`production` null untuk `support`.
  - Label alert `hm_missing`: `localized('HM akhir belum diisi')`, EN "End hour meter missing".

- [ ] **Step 1:** Tulis migration. Jalankan `make infra` (atau `dbmate up` lewat Makefile) -> sukses; `dbmate rollback` lalu `up` lagi -> sukses.
- [ ] **Step 2:** Tes skema di `packages/shared` (file tes skema yang ada, atau `session.test.ts` baru): `sessionSummarySchema.parse(contohSpec)` lolos; `opsEventSchema.parse({ type:'operator_session', ..., operatorId:null, sessionId:null, hold:true })` lolos; event lama tanpa `hold` tetap lolos.
- [ ] **Step 3:** Ubah enum, channel, event, label. `pnpm typecheck` hijau (`Record<AlertType,…>` di `alerts-view.tsx` memaksa label baru).
- [ ] **Step 4:** `pnpm test` hijau (termasuk `i18n.test.ts`).
- [ ] **Step 5:** Commit `feat(db): session end reason, summary and hm_missing alert type`.

---

### Task 3: Repository sesi bersama + tes integrasi DB

**Files:**
- Create: `packages/db/src/repo/sessions.ts`, `packages/db/src/repo/sessions.test.ts`, `packages/db/src/test-db.ts`
- Modify: `packages/db/src/index.ts` (export)

**Interfaces:**
- Consumes: kolom Task 2, `SessionSummary` Task 2.
- Produces:
  - `withRollback<T>(fn: (sql: Db) => Promise<T>): Promise<T>` di `test-db.ts`: `createDb(DATABASE_URL ?? 'postgres://fms:fms_dev_pw@localhost:5433/fms', {max:1})`, jalankan `fn` di `sql.begin`, selalu rollback (lempar sentinel lalu tangkap), `sql.end()` di finally.
  - `type OpenSessionRow = { id: number; unitId: string; operatorId: string; shiftDate: string; shiftCode: ShiftCode; loginAt: Date; hmLogin: number | null }`
  - `unitKind(sql: Db, unitId: string): Promise<'hauler' | 'loader' | 'support'>`: `unit.role = 'loader'` -> loader; `role IS NULL` dan class dump truck -> hauler (cek nilai `class` di `data/master/units.json`); selain itu support.
  - `sessionSummary(sql: Db, p: { unitId: string; from: Date; to: Date; hmStart: number | null; hmEnd: number | null }): Promise<SessionSummary>`: status dari `unit_state_log` dipotong `[from,to]` (`greatest/least`, interval terbuka `ended_at IS NULL` pakai `to`); cycles/production dari `cycle` status valid dengan `load_end_at` di `[from,to)`, `unit_id = p.unitId` (hauler) atau `loader_unit_id = p.unitId` (loader), produksi dikelompokkan per `material_code` dengan satuan dari tabel `material`.
  - `openSessions(sql: Db, filter?: { unitId?: string; operatorId?: string }): Promise<OpenSessionRow[]>` (filter = OR).
  - `closeSessionRow(sql: Db, p: { id: number; at: Date; reason: SessionEndReason; hm: number | null; hmSource: 'operator' | null; summary: SessionSummary }): Promise<boolean>`: `WHERE id AND logout_at IS NULL`, true kalau baris berubah.
  - `fillMissingHmEnd(sql: Db, p: { unitId: string; currentSessionId: number; hm: number }): Promise<number | null>`: sesi terakhir unit itu selain `currentSessionId`, `logout_at NOT NULL`, `hm_logout IS NULL`, `end_reason IN ('replaced','timeout')` -> set `hm_logout`, `hm_logout_source='next_operator'`, `summary = jsonb_set(summary,'{hmEnd}', hm)`; kembalikan id atau null.

- [ ] **Step 1: Tulis tes integrasi gagal** `sessions.test.ts` (DB lokal hasil `make seed`, semua lewat `withRollback`, data uji di-insert sendiri dengan unit/operator dari seed):
  - `sessionSummary hauler`: insert 2 cycle valid OB + 1 cycle `suspect` untuk DT uji di dalam rentang, 1 valid di luar rentang -> `cycles 2`, `production [{material:'OB', qty: payload*2, unit:'BCM'}]` sesuai kolom qty cycle.
  - `sessionSummary loader`: cycle dengan `loader_unit_id = 'EX-01'` -> `unitKind 'loader'`, `cycles` dihitung dari situ.
  - `sessionSummary status dipotong`: interval `operating` 05:00 sampai 07:00, rentang sesi 06:00 sampai 08:00, interval `standby` terbuka sejak 07:00 -> `operating 3600`, `standby 3600`.
  - `closeSessionRow` kedua kali -> false, kolom tidak berubah (Review Focus 1 di tingkat DB).
  - `fillMissingHmEnd`: sesi `replaced` tanpa HM terisi; sesi `shift_end` tidak tersentuh (return null).
- [ ] **Step 2:** `pnpm vitest run packages/db/src/repo/sessions.test.ts` -> FAIL.
- [ ] **Step 3:** Implementasi.
- [ ] **Step 4:** PASS. Catat di file tes: butuh `make infra && make seed`.
- [ ] **Step 5:** Commit `feat(db): shared session summary and close queries`.

---

### Task 4: Login, P2H, state, terakhir aktif

**Files:**
- Modify: `apps/web/src/server/modules/tablet/tablet.repository.ts`, `tablet.service.ts`, `apps/web/src/app/api/tablet/stream/route.ts`, `apps/web/src/components/tablet/types.ts`
- Create: `apps/web/src/server/modules/tablet/tablet-hold.ts` (helper tahan unit), `apps/web/src/server/modules/tablet/tablet-session.test.ts`

**Interfaces:**
- Consumes: Task 1, 2, 3.
- Produces:
  - `touchTablet(sessionId: number): Promise<void>` (SET `KEYS.tabletSeen` EX 86400), `lastSeen(sessionId: number): Promise<Date | null>`. Dipanggil di `requireTablet` (setelah lolos) dan tiap 60 detik selama SSE tablet tersambung.
  - `holdUnit(p: { unitId: string; actor: string; at: Date }): Promise<void>` di `tablet-hold.ts`: kalau unit tidak punya breakdown terbuka -> publish `status_set` standby `S07` source `tablet` + `sendSim set_status`; lalu selalu publish `operator_session { operatorId:null, sessionId:null, hold:true }` + `sendSim { cmd:'tablet', unitId, attached:false, hold:true }`. Logika status diambil dari `setStatus` (ekstrak bagian publish ke fungsi internal yang dipakai keduanya, jangan duplikasi).
  - `closeWithSummary(p: { session: OpenSessionRow; at: Date; reason: SessionEndReason; hm: number | null; hmSource: 'operator' | null }): Promise<{ closed: boolean; summary: SessionSummary }>` di service: window end dari `workWindowEnd` + `lastSeen`, ringkasan dari `sessionSummary`, tutup dari `closeSessionRow`.
  - `login` memakai `shiftForLogin`, `hm_login` null. Sebelum insert: `openSessions({unitId, operatorId})` -> `closeWithSummary(reason 'replaced')`; sesi di unit lain -> `holdUnit` unit itu. `openSession` di repository disederhanakan: cuma INSERT (penutupan pindah ke service).
  - `p2h`: setelah `saveP2h`, `fillMissingHmEnd`; kalau mengembalikan id -> publish ops `session_hm_filled`.
  - `state(t).shift` tambah `endsAt: string` (ISO, dari `shift_date`/`shift_code` sesi lewat `shiftByDate`), dan `session: { loginAt: string; hmStart: number | null; unitKind: 'hauler'|'loader'|'support' }`. `TabletState` di `types.ts` ikut.
- [ ] **Step 1: Tes gagal** `tablet-session.test.ts` untuk fungsi murni yang dipakai service: tidak ada infra service test; uji `closeWithSummary` lewat `withRollback` dengan modul Redis di-mock (`vi.mock('@/server/redis')`, cek `KEYS.tabletSeen` dipanggil). Kasus: replaced dengan lastSeen lebih awal -> `summary.workSeconds` sampai lastSeen.
- [ ] **Step 2:** FAIL. **Step 3:** Implementasi. **Step 4:** PASS + `pnpm typecheck`.
- [ ] **Step 5:** Commit `feat(tablet): login replaces stale sessions, shift ownership, tablet last seen`.

---

### Task 5: Endpoint shift-summary, shift-end, logout teknis

**Files:**
- Modify: `tablet.schema.ts`, `tablet.controller.ts`, `tablet.service.ts`, `apps/web/src/lib/i18n/en.ts`
- Create: `apps/web/src/app/api/tablet/shift-summary/route.ts` (GET), `apps/web/src/app/api/tablet/shift-end/route.ts` (POST), tes `apps/web/src/server/modules/tablet/shift-end.test.ts`

**Interfaces:**
- Produces:
  - `shiftEndSchema = z.object({ hm: z.number({ error: 'Isi horse meter akhir dulu' }).nonnegative().max(999_999.9), confirmLargeGap: z.boolean().default(false) })`
  - `GET /api/tablet/shift-summary` -> `{ data: { summary: SessionSummary; loginAt; endsAt; hmStart; prevHm } }` (ringkasan sampai sekarang).
  - `POST /api/tablet/shift-end` -> `{ data: { summary: SessionSummary } }`. Error: 400 `HM_BELOW_START` pesan `tr('HM akhir {0} lebih kecil dari HM awal ({1}). Cek lagi angka di HM meter.')`; 400 `HM_LARGE_GAP` pesan `tr('Selisih HM {0} jam, padahal kerja {1} jam. Cek lagi HM meter, lalu konfirmasi.')`; sesi tertutup -> 401 dari `requireTablet`.
  - Batas bawah: `hm_login` sesi, kalau null `p2hInfo.prevHm`.
  - Urutan service: validasi -> `closeWithSummary(reason 'shift_end', hmSource 'operator')` -> kalau `closed` false lempar 401 `TABLET_LOGIN_REQUIRED` -> `holdUnit` -> `s.destroy()`.
  - `logout()` (teknis): `closeWithSummary(reason 'logout', hm null)` + `holdUnit` + destroy. Endpoint tetap.
- [ ] **Step 1: Tes gagal** `shift-end.test.ts` (DB rollback + Redis/ops di-mock, sesi dibuat lewat repo):
  - HM di bawah awal -> AppError 400 `HM_BELOW_START`, sesi masih terbuka.
  - Selisih besar tanpa konfirmasi -> 400 `HM_LARGE_GAP`; dengan `confirmLargeGap:true` -> sukses.
  - Sukses -> baris `end_reason 'shift_end'`, `hm_logout_source 'operator'`, `summary.hmEnd` = HM; `publishOps` dipanggil dengan `hold:true`; `sendSim` dengan `hold:true`.
  - Unit dengan breakdown terbuka -> `status_set` tidak dipublish, `operator_session hold` tetap (Review Focus 3).
  - Panggilan kedua (closed false) -> 401 (Review Focus 1).
- [ ] **Step 2:** FAIL. **Step 3:** Implementasi + route + kamus EN. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(tablet): shift end endpoint with end hour meter`.

---

### Task 6: Worker: unit ditahan, timeout, alert hm_missing

**Files:**
- Modify: `apps/worker/src/processor.ts`, `apps/worker/src/main.ts`, `apps/web/src/lib/i18n/en.ts` (`EN_PATTERNS`)
- Create: `apps/worker/src/sessions.ts`, `apps/worker/src/sessions.test.ts`

**Interfaces:**
- Consumes: Task 1 (`sessionTimedOut`, `workWindowEnd`), Task 3 (repo), Task 2 (events, `KEYS.tabletSeen`).
- Produces:
  - `LiveUnit.noOperator?: boolean`. `applySessionEvent(u: LiveUnit, e: { operatorId: string | null; hold?: boolean }): void` (export, murni): operatorId ada -> `sessionOperatorId = operatorId`, `noOperator = false`; null + hold -> `sessionOperatorId = null`, `noOperator = true`; null tanpa hold -> keduanya bersih.
  - `operatorFor`: `noOperator` -> null.
  - `demo_reset`: semua `noOperator = false`.
  - `case 'session_hm_filled'`: `resolveAlertsByRef(sql,'operator_session', sessionId, at, actor)` + `publishAlertUpdates`.
  - `closeTimedOutSessions(deps: { sql: Db; redis: Redis; simNow: Date; wallNowMs: number }): Promise<Array<{ session: OpenSessionRow; summary: SessionSummary }>>` di `sessions.ts`: `openSessions` -> filter `sessionTimedOut` (shiftEnd dari `shiftByDate`) -> `closeWithSummary` versi worker (reason `timeout`, hm null).
  - `Processor.onSessionsTimedOut(list)`: per sesi `applySessionEvent(u, {operatorId:null, hold:true})`, alert `{ type:'hm_missing', severity:'info' (pakai severity terendah yang ada), unitId, refTable:'operator_session', refId:id, title:\`HM akhir ${unitId} belum diisi\`, message:\`${operatorName}, ${shiftName} ${shiftDate}\`, targetRoles:['dispatcher'] }`, status Standby S07 lewat jalur status worker yang sama dengan `status_set`(kecuali breakdown),`cmd:sim tablet attached:false hold:true`.
  - `main.ts`: interval 60 detik, gated `proc.live`.
  - `EN_PATTERNS`: `/^HM akhir (.+) belum diisi$/` -> `End hour meter for $1 not filled`.
- [ ] **Step 1: Tes gagal** `sessions.test.ts`: `applySessionEvent` tiga kasus; snapshot/restore `LiveUnit` dengan `noOperator: true` tetap true setelah `init(saved)` (Review Focus 4); `closeTimedOutSessions` dengan DB rollback + Redis mock: sesi shift lewat 2 jam dan lastSeen 40 mnt -> tertutup `timeout`; lastSeen 5 mnt -> tidak.
- [ ] **Step 2:** FAIL. **Step 3:** Implementasi. **Step 4:** PASS + `i18n.test.ts` hijau.
- [ ] **Step 5:** Commit `fix(worker): stop attributing to closed sessions, auto close stale sessions`.

---

### Task 7: Simulator: unit held

**Files:**
- Modify: `apps/simulator/src/engine.ts`, `apps/simulator/src/engine.test.ts`

**Interfaces:**
- Produces: `SimUnit.held: boolean` (default false, ikut snapshot). `setTablet(unitId, attached, hold?: boolean)`: attached -> `tablet = true, held = false`; `!attached && hold` -> `tablet = false, held = true`, unit berhenti (v=0, `interrupt(u,'standby', Infinity)`), status `standby`/`S07` diset tanpa emit `status_set` (web/worker yang mengirim); `!attached && !hold` -> perilaku lama. Unit held dilewati di `scheduleShift`, ISHOMA, cuaca, kejadian acak, auto-accept order. `reset()` -> semua `held = false`.
- [ ] **Step 1: Tes gagal** di `engine.test.ts`: unit DT dipasang `setTablet('DT-101', false, true)`, jalan melewati pergantian shift 18:00 -> posisi tidak berubah, `status 'standby'`, reason `S07`, tidak ada `status_set` dari `sim_operator` untuk unit itu; lalu `setTablet('DT-101', true)` -> `held false`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementasi + command `tablet` meneruskan `hold`. **Step 4:** PASS + `make sim-check` tidak berubah dari kalibrasi di PROGRESS.md.
- [ ] **Step 5:** Commit `feat(simulator): hold tablet units without operator after shift end`.

---

### Task 8: Toast tablet + modal detail

**Files:**
- Create: `apps/web/src/components/tablet/toasts.ts` (store + reducer), `apps/web/src/components/tablet/toasts.test.ts`, `apps/web/src/components/tablet/tablet-toaster.tsx` (UI toast + modal detail)
- Modify: `apps/web/src/components/tablet/tablet-app.tsx` (handle SSE -> toast), `tablet-main.tsx` (render toaster, hapus banner zona di `Banners`, broadcast tetap), `apps/web/src/lib/i18n/en.ts`, `docs/06-design-system.md`

**Interfaces:**
- Produces:
  - `type TabletToastKind = 'chat' | 'breakdown' | 'order_acked' | 'order_status' | 'cycle' | 'zone' | 'shift_reminder'`
  - `type TabletToast = { id: string; kind: TabletToastKind; title: string; body?: string; at: number; detail?: Record<string, string | number> }`
  - `pushToast(list: TabletToast[], t: TabletToast, max = TOAST_MAX): TabletToast[]` (baru di depan, buang yang paling lama).
  - `useTabletToasts`: `{ items, open: TabletToast | null, push(t), dismiss(id), openDetail(id), closeDetail() }`. Auto-hilang `TOAST_MS` per item; `open` tidak terpengaruh item hilang.
  - Pemicu di `tablet-app.tsx`: `message` dari dispatcher (kecuali overlay `chat` terbuka), `breakdown_updated` unit ini, `order_updated` `acknowledged` dari unit ini -> `order_acked`, `completed`/`cancelled` -> `order_status`, `cycle` valid -> `cycle` ("Ritase ke-{0} tercatat"), `zone` enter tipe yang sudah difilter -> `zone`. Bunyi tetap dari `play()` yang ada, toast tidak menambah bunyi.
  - UI: atas tengah, `max-w-[640px]` di `md`, `inset-x-4` di HP, judul `text-title`, ikon lucide + garis warna per jenis dari token; X untuk tutup; tekan badan toast -> modal (pakai pola `Sheet` yang ada) dengan isi per jenis sesuai tabel spec + tombol aksi (buka Chat, buka Status breakdown, Shift selesai).
- [ ] **Step 1: Tes gagal** `toasts.test.ts`: `pushToast` 4 item -> 3 tersisa, yang pertama dibuang (Review Focus 5); `openDetail` lalu item itu `dismiss` -> `open` tetap terisi.
- [ ] **Step 2:** FAIL. **Step 3:** Implementasi. **Step 4:** PASS + `i18n.test.ts`.
- [ ] **Step 5:** Commit `feat(tablet): large toasts with detail modal for tablet notifications`.

---

### Task 9: UI Shift selesai di tablet

**Files:**
- Create: `apps/web/src/components/tablet/hm-field.tsx` (ekstrak dari P2H), `apps/web/src/components/tablet/shift-end.tsx`
- Modify: `setup-screens.tsx` (P2H pakai `HmField`), `tablet-main.tsx` (tombol di header, hapus Keluar di Menu, pengingat 15 mnt), `tablet-app.tsx` (stage `'done'`), `apps/web/src/lib/i18n/en.ts`

**Interfaces:**
- Consumes: Task 5 endpoint, Task 8 `useTabletToasts`, `state.shift.endsAt`, `state.session`.
- Produces:
  - `HmField({ id, label, refLabel, refValue, value, onChange, error, warning })`: kotak referensi besar + input, warna merah saat `error`, kuning saat `warning`, `aria-describedby` ke pesan. P2H harus tampil sama persis seperti sebelum ekstrak.
  - `ShiftEndButton({ endsAt, onClick })` di header sebelah kanan sebelum Menu: normal secondary; lewat `endsAt` -> varian merah + baris kedua `tr('Lewat {0} mnt', n)`; header dapat garis merah tipis bawah.
  - `ShiftEndSheet({ onClose, onDone })`: ambil `/api/tablet/shift-summary`, tampilkan ringkasan (format lewat helper domain; excavator "Ritase dimuat"; support tanpa ritase/produksi), `HmField` HM akhir kosong; `checkHmEnd` di klien untuk error/peringatan live; peringatan besar -> tombol jadi "Ya, HM sudah benar" (konfirmasi kedua) lalu kirim `confirmLargeGap:true`; tombol dikunci saat request berjalan (cegah double tap).
  - `ShiftEndDone({ summary, onContinue })`: ringkasan final + tombol "Selesai", lanjut ke stage `login`. Respon 401 dari shift-end -> tampilkan pesan `tr('Sesi sudah ditutup.')` dan lanjut ke login.
  - Pengingat: efek di `TabletMain` pakai `useClock`; saat `now >= endsAt - 15 mnt` sekali per `sessionId` (sessionStorage `fms.tablet.reminded`) -> toast `shift_reminder`.
- [ ] **Step 1:** Ekstrak `HmField`, P2H tetap lulus e2e P2H yang ada (Task 10 menjalankannya), screenshot P2H 1280 + 393 dibanding sebelum ekstrak.
- [ ] **Step 2:** Bangun `shift-end.tsx` + wiring. `pnpm typecheck && pnpm lint && pnpm test`.
- [ ] **Step 3:** Cek manual di browser (`make dev`, port 3200, unit DT-205): 1280x800 dan 393x852, tombol, modal, HM merah, peringatan + konfirmasi kedua, layar selesai, tombol merah lewat jam shift (Demo Panel percepat jam), toast pengingat.
- [ ] **Step 4:** Commit `feat(tablet): shift end button, end hour meter sheet and summary`.

---

### Task 10: E2E Playwright

**Files:**
- Create: `e2e/shift-end.spec.ts`
- Modify: `e2e/i18n.spec.ts` (keluar lewat End shift, bukan Log out), `scripts/capture.mjs` (tambah screenshot modal Shift selesai + toast; `finally` tetap pakai `/api/tablet/logout`)

**Interfaces:**
- Consumes: app jalan (`make dev` atau `make up`) + seed.
- [ ] **Step 1: Tulis spec** `shift-end.spec.ts` (unit DT-305 seperti i18n spec, pakai helper login + P2H yang sama; ekstrak helper ke `e2e/tablet-helpers.ts` kalau dipakai dua spec):
  - Per viewport `{1280x800}` dan `{393x852}`: tombol "Shift selesai" terlihat di header tanpa membuka Menu; Menu tidak punya "Keluar"; tidak ada overflow horizontal (`document.documentElement.scrollWidth <= innerWidth`).
  - HM akhir di bawah HM awal -> input `aria-invalid=true`, tombol disabled.
  - HM akhir jauh lebih besar -> peringatan, tombol konfirmasi kedua, kirim sukses.
  - Layar selesai menampilkan durasi dan HM; "Selesai" -> layar login unit; `GET /api/tablet/state` -> 401.
  - Toast: dispatcher (context browser kedua, login dispatcher, `POST` pesan ke unit lewat API komunikasi yang ada) -> toast muncul di atas tengah di tablet dalam 5 detik, klik -> modal berisi teks pesan, X menutup.
  - Screenshot tiap langkah ke `output/screenshots/e2e-shift-end-*.png` untuk dicek visual.
- [ ] **Step 2:** `pnpm e2e` -> semua lulus (spec lama + baru).
- [ ] **Step 3:** Lihat screenshot satu-satu terhadap `docs/06-design-system.md` (spasi, tipografi, kontras, tidak ada teks terpotong di 393). Perbaiki yang jelek, ulangi Step 2.
- [ ] **Step 4:** Commit `test(e2e): shift end flow and tablet toasts`.

---

### Task 11: Docs + progress

**Files:** `docs/02-features.md`, `docs/03-domain-mining.md` (aturan HM akhir, shift milik login, timeout), `docs/04-architecture.md` (endpoint, event `hold`, `session_hm_filled`, key `tablet:seen`), `docs/05-data-model.md` (kolom baru, alert type), `docs/06-design-system.md` (toast tablet, tombol Shift selesai), `docs/08-demo-script.md` (kalau langkah demo menyentuh Keluar), `docs/10-migration-plan.md` (catat perubahan skema untuk repo baru, cukup tambah baris, jangan rombak kerjaan Abel), `docs/11-flow-v2-gap.md` (bagian 5 jadi selesai), `PROGRESS.md` (catatan sesi + Asumsi + Keputusan).

- [ ] **Step 1:** Jalankan agen `docs-sweep` dengan daftar file yang berubah, perbaiki temuannya.
- [ ] **Step 2:** `make check` hijau, `pnpm e2e` hijau.
- [ ] **Step 3:** Commit `docs: shift end, session summary and tablet toasts`.
