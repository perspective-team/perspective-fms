# P6: Modul API sisa Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** semua endpoint `perspective-fms/docs/04-architecture.md` bagian 6 yang belum dibuat P3 ada di `be-fms` (dispatch, alert, breakdown, chat, produksi, BBM, safety, laporan + Excel, editor geofence dan rute, pengaturan tulis, demo), dengan tes, kontrak per modul (S2), dan langkah demo tertunda lewat pg-boss.

**Architecture:** tiap modul mengikuti resep master plan 7.1 (`routes -> controller -> service -> repository`, kontrak Zod di `packages/contracts`). Semua tulisan memakai satu pola: validasi dan baca Redis di luar transaksi, tulis DB dalam `withTransaction`, lalu efek setelah commit (`evt:ops`, `cmd:sim`, event UI lewat `publishAfterCommit`). Query laporan berat memakai tag `sql` Kysely dan helper bersama di `apps/api/src/reporting/`, supaya Ringkasan, halaman analitik, dan Laporan/Excel membaca sumber yang sama.

**Tech Stack:** Fastify + fastify-type-provider-zod, Kysely (`sql` untuk query berat/geo), pg-boss (job tertunda demo), ioredis, exceljs, Vitest.

**Spec:** `perspective-fms/docs/04-architecture.md` bagian 6, `02-features.md` (A3 sampai A16, C1), `03-domain-mining.md`; `00-master-plan.md` D5, D9, D11, D12, D15, D16, D18, D20, bagian 6.1, 7.1, 8.1, 8.3; `inventory-backend.md` bagian 1.2 dan 12.

## Global Constraints

Semua baris di `00-master-plan.md` bagian 5 berlaku. Tambahan fase ini:

- Repo `/Users/nexiomacbookpro/Desktop/Tools/Perspective/be-fms`, branch `feat/p6-be-modules` dari `dev` (setelah P3 di-merge). Semua perintah: `fnm exec --using=26.12.1 <perintah>`.
- Urutan tugas = prioritas fitur: [W] dulu (alert, breakdown, dispatch, chat, produksi, BBM, safety, ringkasan, laporan, demo), lalu [S] (geofence, rute), lalu [B] (pengaturan). Di dalam [W] urutan mengikuti ketergantungan (alert dipakai breakdown/safety/dispatch; dispatch dan chat dipakai demo).
- Awal fase dan awal tiap tugas: baca `fe-fms/docs/TODO.md` bagian "needs from be-fms" (cuma baca). Permintaan yang menyentuh modul tugas ini dikerjakan di tugas itu.
- Path route persis seperti tabel tiap tugas (termasuk `/api`); cara prefix ikut P3. ID `alert`, `alert_activity`, `breakdown`, `message`, `dispatch_order`, `dispatch_suggestion`, `overspeed_event`, `cycle`, `refuel_event` = `uuid` (D12); kode teks (unit, fleet, geofence, route, conversation) tetap.
- Waktu kejadian yang ditulis (alert action, breakdown, order, pesan, keputusan saran, overspeed handled, demo) dari `siteClock.now()` (D15). `systemClock` cuma untuk idempotency, audit, metadata file.
- Respons = resource langsung. Error lewat `AppError` dengan kode di `packages/core/src/errors/project-codes.ts` (tabel tugas 1). API tidak mengirim teks terjemahan, kecuali laporan dengan parameter `lang` (D9). Teks bebas buatan BE yang baru dilarang: catatan aktivitas berisi nilai (assignee, catatan user), bukan kalimat.
- Efek setelah commit, tidak pernah di dalam transaksi (DATA-1): `runAfterCommit` (tugas 1). Gagal publish di-log dengan `requestId`, tidak dilempar. Payload event UI selalu lengkap sesuai `uiEventSchema` (tidak ada `alert_updated` parsial).
- `Idempotency-Key` wajib (header `idempotency-key`, maks 255, tidak kosong) di: `POST /api/dispatch/orders`, `POST /api/breakdowns`, `POST /api/conversations/:id/messages`, `POST /api/broadcast`, `POST /api/site/routes/:id/send`. Scope `<METHOD> <path template> <tenantId>`. POST transisi status (aksi alert, saran, fleet, read, demo) tanpa key: diulang = 409 dari cek status atomik.
- Pagination cursor template (`apps/api/src/pagination.ts`) untuk `GET /api/alerts`, `GET /api/conversations/:id/messages`, `GET /api/production/cycles`, `GET /api/dispatch/orders`. Daftar lain berupa objek papan/laporan dengan batas bernama di `<domain>.constants.ts`.
- SQL berat: alias kolom camelCase dalam kutip (`AS "materialCode"`), agregat di-cast `::int`/`::float8`, kolom `date` di-cast `::text` (pg tanpa type parser), kecuali P1 sudah memasang parser (cek P6 mapping). Cek-lalu-tulis memakai `forUpdate` pada baris `unit`/`fleet`/target, berurutan menurut id (DATA-2).
- Tes integrasi: membuat datanya sendiri (id baru), menegaskan ada/tidaknya baris sendiri, tidak bergantung jumlah baris lain, tidak menghapus seed. Tiap file tes memakai unit sendiri supaya file paralel tidak saling ganggu: alerts `DT-101`, breakdowns `DT-102`/`DT-103`, dispatch `DT-201`/`DT-202`/`DT-208`/`DT-209`, chat `DT-204`/`DT-205`, safety `DT-106`, routes `DT-301`/`DT-302`, demo `F5`/`DT-305`/`DT-306`.
- Gerbang coverage template: tiap `apps/api/src/modules/**/*.service.ts` minimal 80% lines dan 75% branches (unit + integrasi).
- Tiap tugas modul berakhir: `fnm exec --using=26.12.1 make api-docs`, commit kode + `packages/contracts/openapi.json` + `packages/contracts/src/api-types.gen.ts` + `postman/collections`, lalu satu baris di `docs/CONTRACT-LOG.md` dengan format `<YYYY-MM-DD> <short-sha> <modul> <path...>` (sha dari `git log -1 --format=%h`), commit terpisah `docs(contract): log the <modul> contract`.
- Cek manual BE (dipakai tugas di bawah): `fnm exec --using=26.12.1 make dev-fms`, login `curl -s -c <scratchpad>/jar -H "content-type: application/json" -H "origin: <APP_PUBLIC_ORIGIN>" -d '{"username":"dispatcher","password":"demo1234"}' http://127.0.0.1:4000/api/auth/login`, lalu `curl -s -b <scratchpad>/jar -H "origin: <APP_PUBLIC_ORIGIN>" <url>`. Satu perintah per panggilan.
- Aturan shell Abel: baca file pakai Read/Grep/Glob; satu perintah sederhana per panggilan, tanpa `$(...)`, backtick, `for`/`while`, subshell; ubah file pakai Edit/Write; jangan `rm -rf`.

## Review Focus

1. **Batas hari produksi WITA:** cycle dengan `dump_end_at` tepat `06:00:00` WITA masuk hari produksi baru; `period=today` pada 06:00:30 WITA mulai 06:00 WITA hari itu, pada 05:59:59 masih hari kemarin. Tes: tugas 7 langkah 1.
2. **POST diulang setelah timeout:** key dan body sama -> respons sama, satu baris, satu set event/ops/sim (tablet tidak dapat perintah dobel); key sama body beda -> 422. Tes: tugas 3, 4, 6.
3. **Event alert sampai ke role yang benar:** semua `alert_updated` (aksi alert, PATCH breakdown, PATCH overspeed, keputusan saran) membawa AlertLite lengkap dengan `targetRoles`; listener `safety` menerimanya lewat `filterForRole` P3 tanpa error (bug lama overspeed). Tes: tugas 2 dan 9.
4. **Langkah demo tertunda dan reset:** SCN-04 lalu reset sebelum 180 detik simulasi -> langkah akhir tidak jalan; tanpa reset jalan tepat sekali walau job dikirim ulang. Tes: tugas 12.
5. **Excel EN:** `GET /api/reports/production?format=xlsx&period=30d&lang=en` -> nama file `daily-production-report.xlsx`, header Inggris, jam sel = WITA (bukan UTC seperti kode lama). Tes: tugas 11.

---

### Task 1: Fondasi P6 (helper bersama, izin, kode error)

**Files:**
- Modify: `docs/PROGRESS.md` (bagian baru "P6 mapping")
- Create kalau P1/P2/P3 belum punya padanan: `packages/realtime/src/ops-publisher.ts`, `apps/api/src/realtime/after-commit.ts`, `apps/api/src/realtime/live-reader.ts`, `apps/api/src/http/idempotent.ts`, `apps/api/src/fms-testing/as-role.ts`, `apps/api/src/fms-testing/redis-probe.ts`
- Modify: `apps/api/src/auth/roles.ts` (izin P6), `packages/core/src/errors/project-codes.ts` (kode P6)
- Test: `packages/realtime/src/ops-publisher.test.ts`, `apps/api/src/realtime/after-commit.test.ts`, `apps/api/src/http/idempotent.test.ts`, `apps/api/src/auth/roles.test.ts`

**Interfaces:**
- Consumes: P1 `createRedis`, `createBus`, `CHANNELS`, `KEYS`, `opsEventSchema`, `simCommandSchema`, `uiEventSchema`, `ROLES`, `roleAccess(role)`; P3 `publishAfterCommit`, `ROLE_PERMISSIONS`, `Session` (dengan role control room); template `createIdempotencyStore`, `withTransaction`.
- Produces:
  - `createOpsPublisher(redis: Redis): OpsPublisher`, `OpsPublisher = { ops(event: OpsEvent): Promise<void>; sim(command: SimCommand): Promise<void> }` (XADD `evt:ops` `MAXLEN ~ 50000` field `d`; PUBLISH `cmd:sim`; keduanya parse Zod dulu). Di `packages/realtime` supaya worker demo (tugas 12) ikut memakai.
  - `AfterCommitEffects = { ops?: OpsEvent[]; sim?: SimCommand[]; ui?: Array<{ channel: string; event: UiEvent }> }`, `runAfterCommit(deps: { bus: Bus; publisher: OpsPublisher; logger: Pick<Logger, "error"> }, effects): Promise<void>` (urutan ops, sim, ui), `uiTo(event: UiEvent, unitIds?: readonly string[])` (ke `ui:events` + `ui:unit:{id}` per unit).
  - `createLiveReader(redis): LiveReader = { unit(id: string): Promise<UnitLive | null>; snapshot(): Promise<UnitLive[]>; simSpeed(): Promise<number> }` (JSON rusak -> null/[] + log; speed tidak valid -> 1).
  - `runIdempotent<T>(deps: IdempotentDeps, command: IdempotentCommand<T>): Promise<IdempotentResult<T>>` dengan `IdempotentCommand<T> = { route: string; tenantId: string; key: string; input: unknown; status: 200 | 201; schema: z.ZodType<T>; write(trx: Transaction<DB>): Promise<{ body: T; effects: AfterCommitEffects }> }`, `IdempotentResult<T> = { status: number; body: T; replayed: boolean }`, `IdempotentDeps = { idempotency: IdempotencyStore; transaction: <R>(fn: (trx: Transaction<DB>) => Promise<R>) => Promise<R>; afterCommit(effects: AfterCommitEffects): Promise<void>; logger: Pick<Logger, "error"> }`; konstanta `IDEMPOTENCY_KEY_HEADER = "idempotency-key"`, `IDEMPOTENT_REPLAYED_HEADER = "idempotent-replayed"`, `idempotencyHeadersSchema`.
  - Tes helper `asRole(role: Role): Record<string, string>` (header dev session P3 untuk role itu, tenant = site), `otherTenant(role)`, `asTablet(unitId)`, `probeRedis(url): Promise<RedisProbe>` (`listen(channels)`, `lastOpsId()`, `opsAfter(id)`, `close()`).
  - Izin P6 dan kode error P6 (tabel di bawah, nama persis).

- [ ] **Step 1: Inventaris hasil P1 sampai P3**

Baca `docs/PROGRESS.md`, `apps/api/src/app.ts`, `apps/api/src/auth/*.ts`, `apps/api/src/realtime/*.ts`, `packages/realtime/src/index.ts`, daftar `apps/api/src/modules/`. Tulis tabel "P6 mapping" di `docs/PROGRESS.md`: untuk tiap nama di Produces, "sudah ada sebagai `<nama P3>`" atau "dibuat di P6"; plus fakta ini: field role di `Session`, nama dependensi FMS di `buildApp` (redis, bus, siteClock, site data), pola tenant di tes IDOR P3, header dev untuk role dan tablet, parser tipe pg, modul parsial dari P3 (`breakdowns`, `chat`, `dispatch`, `settings`, `site`, `geofences`, `routes`) beserta fungsi service yang diekspor, nama `effectiveConfig` settings P3. Aturan: yang sudah ada dipakai, tidak diduplikasi (jscpd 70 token gagal); di sisa rencana ini nama P6 berarti padanan yang tercatat. Kalau P3 tidak punya penjaga tenant: buat `assertSiteTenant(tenantId: string, siteId: string): void` di `apps/api/src/auth/site-tenant.ts` (lempar `NOT_FOUND`), dipanggil controller sebelum service.

- [ ] **Step 2: Tulis tes yang gagal**

```ts
// ops-publisher.test.ts
it('XADDs a parsed ops event to evt:ops with MAXLEN ~ 50000 under field d')
// expect(redis.xadd).toHaveBeenCalledWith("evt:ops", "MAXLEN", "~", 50000, "*", "d", JSON.stringify(parsed))
it('rejects an invalid ops event before touching redis')
it('publishes a parsed sim command on cmd:sim')
// after-commit.test.ts
it('runs ops, then sim, then ui events') // urutan panggilan direkam
it('logs a failed ops publish with the request id and still sends the ui events')
// idempotent.test.ts (fake store seperti orders.service.test.ts template)
it('a new key writes once and completes the key inside the same transaction')
// calls: ["begin", "write", "complete 201"], lalu afterCommit sekali
it('a replay returns the stored body with replayed true and runs nothing')
it('the same key with another body is IDEMPOTENCY_MISMATCH') // 422
it('a running key is IDEMPOTENCY_IN_PROGRESS') // 409
it('a failed write releases the key and rethrows')
// roles.test.ts
expect(rolesWith('dispatch:use')).toEqual(['dispatcher', 'admin'])
expect(rolesWith('chat:use')).toEqual(['dispatcher', 'safety', 'admin'])
expect(rolesWith('settings:write')).toEqual(['admin'])
expect(rolesWith('safety:act')).toEqual(['dispatcher', 'safety', 'manager', 'admin'])
expect(rolesWith('routes:write')).toEqual(['dispatcher', 'admin'])
expect(rolesWith('geofences:write')).toEqual(['dispatcher', 'manager', 'maintenance', 'admin'])
expect(rolesWith('breakdowns:write')).toEqual(['dispatcher', 'manager', 'maintenance', 'admin'])
// alerts:read, alerts:act, breakdowns:read, breakdowns:stats, production:read, fuel:read,
// safety:read, reports:overview, reports:read, demo:run -> semua 5 role
```

- [ ] **Step 3: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 make test` Expected: FAIL (modul belum ada, izin P6 belum ada).

- [ ] **Step 4: Implementasi**

Izin P6 di `roles.ts`: tabel `P6_PERMISSION_GRANTS: Record<Permission, readonly MenuKey[]>` (izin diberikan kalau role punya salah satu menu key, `admin` = semua), gabung ke `ROLE_PERMISSIONS` dengan mekanisme P3. Isi (dari `requireAccess` lama):

| Izin               | Menu key                          | Dipakai                                |
| ------------------ | --------------------------------- | -------------------------------------- |
| `alerts:read`      | alerts, live, safety, maintenance | GET alert                              |
| `alerts:act`       | alerts, safety, maintenance       | aksi alert                             |
| `breakdowns:read`  | maintenance, live, alerts         | papan breakdown                        |
| `breakdowns:write` | maintenance, dispatch             | lapor, PATCH, saran mekanik            |
| `breakdowns:stats` | maintenance, reports              | statistik                              |
| `dispatch:use`     | dispatch                          | semua dispatch + fleet action          |
| `chat:use`         | chat                              | semua chat                             |
| `production:read`  | production, reports               | produksi                               |
| `fuel:read`        | fuel, reports                     | BBM                                    |
| `safety:read`      | safety, reports                   | GET safety                             |
| `safety:act`       | safety                            | PATCH overspeed                        |
| `reports:overview` | overview, reports                 | ringkasan                              |
| `reports:read`     | reports                           | laporan + Excel                        |
| `geofences:write`  | dispatch, master                  | tulis geofence                         |
| `routes:write`     | dispatch                          | preview, buat, hapus, kirim rute       |
| `settings:write`   | settings                          | PUT pengaturan                         |
| `demo:run`         | live                              | demo (semua role login, perilaku lama) |

Kode error P6 di `project-codes.ts` (pesan aman Inggris di `PROJECT_SAFE_MESSAGES`; teks Indonesia lama untuk `fe-fms` ada di kolom sumber):

| Kode                     | HTTP | Sumber teks lama                              |
| ------------------------ | ---- | --------------------------------------------- |
| `ALERT_CLOSED`           | 409  | `modules/alerts/alerts.service.ts:42`         |
| `BREAKDOWN_OPEN_EXISTS`  | 409  | `modules/breakdowns/breakdowns.service.ts:49` |
| `BREAKDOWN_RESOLVED`     | 409  | `breakdowns.service.ts:93`                    |
| `BREAKDOWN_STAGE_PASSED` | 409  | `breakdowns.service.ts:104`                   |
| `NOT_A_TRUCK`            | 400  | `modules/dispatch/dispatch.service.ts:81`     |
| `ALREADY_IN_FLEET`       | 409  | `dispatch.service.ts:83`                      |
| `FLEET_INACTIVE`         | 409  | `dispatch.service.ts:87`                      |
| `UNIT_IN_BREAKDOWN`      | 409  | `dispatch.service.ts:91`                      |
| `SUGGESTION_DECIDED`     | 409  | `dispatch.service.ts:148`                     |
| `FLEET_HAS_TRUCKS`       | 409  | `dispatch.service.ts:168`                     |
| `BROADCAST_ONLY`         | 400  | `modules/chat/chat.service.ts:39`             |
| `GEOFENCE_INVALID_SHAPE` | 400  | `modules/geofences/geofences.service.ts:13`   |
| `GEOFENCE_LOADER_TYPE`   | 400  | `geofences.service.ts:27`                     |
| `GEOFENCE_BUILTIN`       | 409  | `geofences.service.ts:69`                     |
| `GEOFENCE_HAS_HISTORY`   | 409  | `geofences.service.ts:73`                     |
| `ROUTE_UNKNOWN_NODE`     | 400  | `modules/routes/routes.service.ts:55`         |
| `NO_ROUTE`               | 422  | `routes.service.ts:61`                        |
| `ROUTE_BUILTIN`          | 409  | `routes.service.ts:112`                       |
| `ROUTE_USED`             | 409  | `routes.service.ts:114`                       |
| `ROUTE_NO_UNITS`         | 400  | `routes.service.ts:141`                       |
| `SCENARIO_NOT_RUNNABLE`  | 400  | `modules/demo/demo.service.ts:133`            |
| `DEMO_ALREADY_ACTIVE`    | 409  | `demo.service.ts:84`                          |

Isian kosong/tidak dikenal (catatan, assignee, kategori, template `{...}`) = `VALIDATION` dengan `fields: [{ path, code }]`, kode field `required`, `unknown`, `unfilled_template`. Kalau P3 sudah memakai kode yang sama, jangan dobel. Helper lain: port pola `perspective-fms/apps/web/src/server/ops.ts:16-41`, `modules/dispatch/dispatch.service.ts:24-28`, `modules/demo/demo.service.ts:18-22`, dan alur `be-fms/apps/api/src/modules/orders/orders.service.ts:118-162`.

- [ ] **Step 5: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 make check` Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add docs/PROGRESS.md packages/realtime/src apps/api/src/realtime apps/api/src/http apps/api/src/fms-testing apps/api/src/auth/roles.ts apps/api/src/auth/roles.test.ts packages/core/src/errors/project-codes.ts
git commit -m "feat(api): add shared helpers, permissions and error codes for the p6 modules"
```

### Task 2: Alert Center API (`alerts`)

| Route                          | Izin          | Input                                                                                                                               | Output              |
| ------------------------------ | ------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| `GET /api/alerts`              | `alerts:read` | `alertListQuerySchema`                                                                                                              | `alertPageSchema`   |
| `GET /api/alerts/:id`          | `alerts:read` | `{ id: uuid }`                                                                                                                      | `alertDetailSchema` |
| `POST /api/alerts/:id/:action` | `alerts:act`  | `action` = `ack`, `assign`, `note`, `resolve`, `dismiss`; body opsional `alertActionBodySchema` `{ note?: <=500, assignee?: <=80 }` | `alertDetailSchema` |

**Files:**
- Create: `packages/contracts/src/alerts.ts`; `apps/api/src/modules/alerts/alerts.{routes,controller,service,repository,constants}.ts`
- Modify: `packages/contracts/src/index.ts`, `apps/api/src/app.ts` (daftar route)
- Test: `alerts.service.test.ts`, `alerts.int.test.ts`, `alerts.idor.int.test.ts`

**Interfaces:**
- Consumes: tugas 1; P1 `alertLiteSchema` (bentuk AlertLite, termasuk `code`/`params` kalau P1 menambahkannya); `session.role`.
- Produces: `alertStatusSchema`, `alertListQuerySchema` (`status`, `type`, `severity` = string CSV divalidasi regex dari enum, `unit` `^[A-Z]{2}-\d{2,3}$`, `hours` 1..744 default 24, `cursor`, `limit` 1..100 default 50 = `ALERT_PAGE_LIMIT`), `alertPageSchema` `{ items: AlertLite[]; nextCursor; open: number }`, `alertDetailSchema` (AlertLite + `refTable`, `refId`, `payload`, `acknowledgedAt/By`, `resolvedAt/By`, `activity[]`); untuk modul lain: `alertsService.transitionByRef(trx, { refTable: string; refId: string; to: "acknowledged" | "in_progress"; action: "acknowledged" | "assigned"; actor: string; at: Date; note: string | null }): Promise<AlertLite[]>` dan `alertsService.resolveByRef(trx, { refTable: string; refId: string; actor: string; at: Date; note: string | null }): Promise<AlertLite[]>`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
it('ack on a resolved alert throws ALERT_CLOSED')
it('note without text is VALIDATION on field note')
it('assign without assignee is VALIDATION on field assignee')
it("assign moves to in_progress and writes activities assigned(note 'LV-02') then note('cek ban')")
it('resolve publishes one alert_updated with the full AlertLite after commit')
it('a non-admin list passes its role to the repository; admin passes null')
// int
it('pages newest first with a stable cursor (3 own alerts, limit 2 -> 2 pages)')
it("an alert for ['maintenance'] is missing from the safety list and its detail is 404")
it('an action publishes alert_updated on ui:events that parses with uiEventSchema and keeps targetRoles') // Review Focus 3
// idor
it('a tablet session gets 403 on all three routes')
it('another tenant gets 404 on detail and action')
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 make test` Expected: FAIL (modul belum ada).

- [ ] **Step 3: Implementasi**

Port `perspective-fms/apps/web/src/server/modules/alerts/alerts.service.ts:10-57`, `alerts.repository.ts:20-110`, `alerts.schema.ts`, `packages/db/src/repo/alerts.ts:37-107`. Berubah: Kysely + `ST_X/ST_Y`; filter role di SQL (`admin` tanpa filter, lainnya `role = ANY(target_roles)`); jendela `[siteClock.now() - hours, now]`; cursor `(created_at, id)`; aksi = satu `UPDATE ... WHERE id = $1 AND status NOT IN ('resolved','dismissed') RETURNING` untuk ack/assign/resolve/dismiss (tidak ada baris -> SELECT untuk membedakan 404 vs `ALERT_CLOSED`), `note` boleh di alert tertutup; assign menulis aktivitas `assigned` dengan note = assignee, lalu `note` kalau user menulis catatan (tidak ada kalimat "Ditugaskan ke" dari BE); efek: `uiTo({ type: "alert_updated", data })` ke `ui:events` saja (seperti lama).

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 make check` lalu `fnm exec --using=26.12.1 make test-integration` Expected: PASS.

- [ ] **Step 5: Cek manual**

`/api/alerts?status=open,acknowledged&limit=5` sebagai dispatcher -> 200 dengan `items` dan `open`; login `safety` -> tidak ada alert `fuel_anomaly` tamper (target dispatcher, maintenance).

- [ ] **Step 6: Kontrak + commit**

```bash
git add packages/contracts apps/api/src/modules/alerts apps/api/src/app.ts postman/collections
git commit -m "feat(alerts): port the alert center endpoints"
```

Lalu baris CONTRACT-LOG `alerts /api/alerts /api/alerts/{id} /api/alerts/{id}/{action}` dan commit-nya.

### Task 3: Papan breakdown API (`breakdowns`)

| Route                                | Izin                     | Input                                                                                                                  | Output                                                                                 |
| ------------------------------------ | ------------------------ | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `GET /api/breakdowns`                | `breakdowns:read`        |                                                                                                                        | `breakdownBoardSchema` `{ items, categories, now }` (aktif + selesai 24 jam, maks 200) |
| `POST /api/breakdowns`               | `breakdowns:write` + key | `createBreakdownSchema` `{ unitId, categoryCode ^B\d\d$, note? <=500 }`                                                | 201 `breakdownSchema`                                                                  |
| `PATCH /api/breakdowns/:id`          | `breakdowns:write`       | `updateBreakdownSchema` (diskriminasi `action`: `acknowledge`, `dispatch{assignee}`, `start_repair`, `resolve{note?}`) | `{ id, status }`                                                                       |
| `GET /api/breakdowns/:id/suggestion` | `breakdowns:write`       |                                                                                                                        | `mechanicSuggestionSchema` `{ assignee: string \| null, distanceM: number \| null }`   |

**Files:**
- Create/Modify: `packages/contracts/src/breakdowns.ts`; `apps/api/src/modules/breakdowns/breakdowns.{routes,controller,service,repository,constants}.ts` (perluas kalau P3 sudah membuat untuk tablet); `apps/api/src/modules/tablet/*` (cuma kalau logika lapor breakdown ada di sana)
- Modify: `packages/contracts/src/index.ts`, `apps/api/src/app.ts`
- Test: `breakdowns.service.test.ts`, `breakdowns.int.test.ts`, `breakdowns.idor.int.test.ts`

**Interfaces:**
- Consumes: tugas 1, tugas 2 `alertsService.transitionByRef`, `createLiveReader`.
- Produces: `breakdownsService.report(command: { tenantId: string; actor: string; source: "dispatcher" | "tablet"; operatorId: string | null; input: CreateBreakdown }): Promise<{ body: Breakdown; effects: AfterCommitEffects }>` (dipakai HTTP lewat `runIdempotent` dan tablet P3), `breakdownStatusSchema`, `breakdownSchema`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
it('report on a unit with an open breakdown throws BREAKDOWN_OPEN_EXISTS and sends nothing')
it(
  "report sends ops breakdown_reported with the new breakdownId and sim { cmd: 'breakdown', unitId, categoryCode } after commit",
)
it('an unknown category is VALIDATION on categoryCode with code unknown')
it('acknowledge moves the linked alert to acknowledged')
it("dispatch to LV-02 sends sim go_to { unitId: 'LV-02', lon, lat, breakdownId, onArrive: 'standby' }")
it('going back a stage throws BREAKDOWN_STAGE_PASSED')
it('a resolved breakdown throws BREAKDOWN_RESOLVED')
it(
  'resolve sends ops breakdown_updated resolved, sim repair, sim go_to WS for an LV assignee, and writes no row',
)
it('suggestion picks the nearest active unit with role mechanic') // D20, bukan LV-02 hardcode
// int
it('the same key and body replays 201 with one row and one breakdown_reported in evt:ops') // Review Focus 2
it('the same key with another body is 422')
// idor: safety 403 on POST/PATCH/suggestion; tablet 403 everywhere; other tenant 404 on PATCH
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 make test` Expected: FAIL.

- [ ] **Step 3: Implementasi**

Port `modules/breakdowns/breakdowns.service.ts:23-163`, `breakdowns.repository.ts:43-124`, `breakdowns.schema.ts`, `packages/db/src/repo/breakdowns.ts:16-26`. Berubah: posisi dari `liveReader.unit` sebelum transaksi; di transaksi `forUpdate` baris `unit` lalu cek breakdown terbuka lalu insert (`reported_at` = siteClock); alert breakdown tetap dibuat worker dari `breakdown_reported` (P2); PATCH non-resolve = satu transaksi update breakdown + `alertsService.transitionByRef` (note = assignee), efek `breakdown_updated` ke `ui:events` + `ui:unit:{unitId}`, `alert_updated`, sim `go_to` kalau assignee cocok `^LV-\d{2}$`; resolve cuma ops + sim seperti lama; saran mekanik: unit aktif `role = 'mechanic'` terdekat, jarak `Math.hypot(dLon * 111_320, dLat * 110_574)` (konstanta bernama). Kalau P3 menaruh lapor breakdown di modul tablet, pindahkan ke `breakdownsService.report`; tes integrasi tablet tetap lulus tanpa diubah.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 make check` lalu `fnm exec --using=26.12.1 make test-integration` Expected: PASS.

- [ ] **Step 5: Cek manual**

POST `/api/breakdowns` dua kali dengan `-H "idempotency-key: cek-1"` body `{"unitId":"DT-305","categoryCode":"B01"}` -> 201 lalu 201 dengan header `idempotent-replayed: true`; alert breakdown muncul di `/api/alerts` dalam 2 detik (worker).

- [ ] **Step 6: Kontrak + commit**

```bash
git add packages/contracts apps/api/src/modules/breakdowns apps/api/src/modules/tablet apps/api/src/app.ts postman/collections
git commit -m "feat(breakdowns): port the breakdown board endpoints"
```

Baris CONTRACT-LOG `breakdowns /api/breakdowns /api/breakdowns/{id} /api/breakdowns/{id}/suggestion`.

### Task 4: Dispatch: papan, preview, perintah

| Route                                    | Izin                 | Input                                                                           | Output                                                                                                                                                         |
| ---------------------------------------- | -------------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/dispatch/board`                | `dispatch:use`       |                                                                                 | `dispatchBoardSchema` `{ now, fleets (dengan `pitName`string atau null dari`pitAt`), trucks, orders (2 jam + terbuka, maks 60), suggestions (open, maks 20) }` |
| `GET /api/dispatch/orders`               | `dispatch:use`       | `listDispatchOrdersQuerySchema` `{ status?, cursor?, limit 1..100 default 20 }` | `dispatchOrderPageSchema`                                                                                                                                      |
| `POST /api/dispatch/orders`              | `dispatch:use` + key | `createDispatchOrderSchema` (field + 3 refine dari `dispatch.schema.ts:7-34`)   | 201 `orderLiteSchema`                                                                                                                                          |
| `GET /api/dispatch/preview?unit=&fleet=` | `dispatch:use`       | `dispatchPreviewQuerySchema`                                                    | `dispatchPreviewSchema` `{ unitId, from, to }`                                                                                                                 |

**Files:**
- Create/Modify: `packages/contracts/src/dispatch.ts`; `apps/api/src/modules/dispatch/dispatch.{routes,controller,service,repository,constants}.ts` (kalau isinya lewat 300 baris: `dispatch-orders.service.ts` sebagai bagian service); `apps/api/src/modules/tablet/*` (cuma kalau ack order ada di sana)
- Modify: `packages/contracts/src/index.ts`, `apps/api/src/app.ts`
- Test: `dispatch.service.test.ts`, `dispatch.int.test.ts`, `dispatch.idor.int.test.ts`

**Interfaces:**
- Consumes: tugas 1; P1 `fleetFigures` (`packages/domain`), `ORDER_KINDS`.
- Produces: `dispatchService.prepareOrder(command: { tenantId: string; actor: string; input: CreateDispatchOrder; suggestionId?: string; activatingFleetId?: string }): Promise<PreparedOrder>` (semua validasi, baca Redis dan DB, tanpa tulis), `dispatchService.insertOrders(trx: Transaction<DB>, orders: PreparedOrder[]): Promise<{ orders: OrderLite[]; effects: AfterCommitEffects }>`, `dispatchService.ackOrder({ unitId, operatorId, orderId })` (P3 tablet), `orderLiteSchema`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
it('assign_fleet for a non-truck throws NOT_A_TRUCK')
it("assign_fleet to the truck's own fleet throws ALREADY_IN_FLEET")
it('assign_fleet to an inactive fleet throws FLEET_INACTIVE unless it is the fleet being activated')
it('a unit whose live status is breakdown throws UNIT_IN_BREAKDOWN')
it('follow_route with a route lacking edges throws NOT_FOUND')
it(
  "insertOrders cancels the unit's previous sent order and emits ops order_created, ui order to ui:events and ui:unit:DT-208, sim order execute false",
)
it('preview DT-208 from F2 to F4 uses payload 24 and trucks 9->8 and 4->5')
it('board fleets carry payloadPerTruck 40 (F1), 24 (F2, F4), 30 (F3, F5)') // D20
// int: replay POST /api/dispatch/orders -> same body.id, header idempotent-replayed, one order event on ui:unit:DT-208 and one sim order (Review Focus 2)
// idor: safety 403 on all four; other tenant 404 on POST
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 make test` Expected: FAIL.

- [ ] **Step 3: Implementasi**

Port `modules/dispatch/dispatch.service.ts:30-143` dan `182-222`, `dispatch.repository.ts:20-110`, `dispatch.schema.ts`. Berubah: rute dibaca repository dispatch sendiri (`findRouteForOrder`, tabel `route`), tidak impor modul routes (memutus siklus lama); `payloadPerTruck` = `equipment_model.specs->'payload'->>fleet.material_code` untuk `fleet.calibration->>'truck_model'`, preview memakai angka yang sama (bukan model truk yang dipindah); `insertOrders` mengunci baris `unit` (urut id) sebelum membatalkan `sent` lama; `GET /api/dispatch/orders` jadi daftar order ber-cursor (dulu duplikat papan, tidak dipakai UI); efek per order: ops `order_created`, `uiTo({ type: "order" }, [unitId])`, sim `order` `execute: false` dengan `fromNode`, `edges`, `nodeId` rute. Kalau ack tablet ada di modul tablet, pindahkan ke `dispatchService.ackOrder`; tes tablet tetap lulus.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 make check` lalu `fnm exec --using=26.12.1 make test-integration` Expected: PASS.

- [ ] **Step 5: Cek manual**

`/api/dispatch/preview?unit=DT-208&fleet=F4` -> `from.fleetId` `F2`, `to.fleetId` `F4`; POST order `assign_fleet` DT-208 ke F4 -> simulator membawa truk ke EX-04 (cek `/api/units` fleet berubah setelah ack otomatis 4 sampai 10 detik).

- [ ] **Step 6: Kontrak + commit**

```bash
git add packages/contracts apps/api/src/modules/dispatch apps/api/src/modules/tablet apps/api/src/app.ts postman/collections
git commit -m "feat(dispatch): port the board, preview and order endpoints"
```

Baris CONTRACT-LOG `dispatch-orders /api/dispatch/board /api/dispatch/orders /api/dispatch/preview`.

### Task 5: Dispatch: saran dan fleet

| Route                                          | Izin           | Input                                                                                | Output                                                    |
| ---------------------------------------------- | -------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------- |
| `POST /api/dispatch/suggestions/:id/:decision` | `dispatch:use` | `decision` = `approve`, `reject`                                                     | `suggestionDecisionResultSchema` `{ id, status, orders }` |
| `POST /api/fleets/:id/:action`                 | `dispatch:use` | `action` = `activate`, `deactivate`; body opsional `{ unitIds: max 12, default [] }` | `fleetActionResultSchema` `{ id, active, orders }`        |

**Files:**
- Modify: `packages/contracts/src/dispatch.ts`, `apps/api/src/modules/dispatch/*`
- Test: `dispatch-decisions.service.test.ts`, `dispatch-decisions.int.test.ts`, tambah kasus di `dispatch.idor.int.test.ts`

**Interfaces:**
- Consumes: tugas 4 `prepareOrder`/`insertOrders`, tugas 2 `alertsService.resolveByRef`.
- Produces: `dispatchService.setFleetActive({ tenantId, actor, fleetId, active, unitIds }): Promise<FleetActionResult>` (dipakai demo SCN-06).

- [ ] **Step 1: Tulis tes yang gagal**

```ts
it(
  'approve creates assign_fleet orders with suggestionId, resolves the linked alert and emits suggestion, alert_updated, order per unit',
)
it('a second approve throws SUGGESTION_DECIDED and creates no order')
it('approve with a unit in breakdown fails with UNIT_IN_BREAKDOWN and leaves the suggestion open')
it('reject also resolves the linked alert') // perilaku lama dispatch.repository.ts:140-143
it('deactivate with open assignments throws FLEET_HAS_TRUCKS')
it(
  "activate F5 with [DT-305, DT-306] sends ops fleet_changed, sim fleet_active, 2 orders and ui order_updated { kind: 'fleet', fleetId: 'F5', active: true }",
)
it('an invalid activate body (13 unitIds) is 400') // dulu body rusak ditelan
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 make test` Expected: FAIL.

- [ ] **Step 3: Implementasi**

Port `modules/dispatch/dispatch.service.ts:145-179`, `dispatch.repository.ts:130-155`. Berubah: semua order disiapkan dulu (gagal satu = tidak ada yang ditulis), lalu satu transaksi: `UPDATE dispatch_suggestion ... WHERE id = $1 AND status = 'open' RETURNING` + `resolveByRef('dispatch_suggestion', id)` + `insertOrders`; fleet: `forUpdate` baris `fleet`, hitung assignment terbuka, update `is_active` + `insertOrders` dalam satu transaksi; efek setelah commit.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 make check` lalu `fnm exec --using=26.12.1 make test-integration` Expected: PASS.

- [ ] **Step 5: Kontrak + commit**

```bash
git add packages/contracts apps/api/src/modules/dispatch postman/collections
git commit -m "feat(dispatch): port suggestion decisions and fleet activation"
```

Baris CONTRACT-LOG `dispatch-decisions /api/dispatch/suggestions/{id}/{decision} /api/fleets/{id}/{action}`.

### Task 6: Komunikasi API (`chat`)

| Route                                  | Izin             | Input                                                                                                                | Output                             |
| -------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| `GET /api/conversations`               | `chat:use`       |                                                                                                                      | `conversationSchema[]`             |
| `GET /api/conversations/:id/messages`  | `chat:use`       | `id` = `conversationIdSchema` `^(unit:[A-Z]{2}-\d{2,3}\|broadcast:(all\|F\d))$`, `cursor`, `limit` 1..100 default 50 | `messagePageSchema` (terbaru dulu) |
| `POST /api/conversations/:id/messages` | `chat:use` + key | `sendMessageSchema` `{ body 1..500 tanpa { }, quickCode? ^[A-Z]{1,2}\d{2}$ }`                                        | 201 `messageSchema`                |
| `POST /api/conversations/:id/read`     | `chat:use`       |                                                                                                                      | `{ read: number }`                 |
| `POST /api/broadcast`                  | `chat:use` + key | `broadcastSchema` (send + `target` `all` atau `F\d`)                                                                 | 201 `{ message, recipients }`      |

**Files:**
- Create/Modify: `packages/contracts/src/chat.ts` (perluas kalau P3 membuat untuk tablet); `apps/api/src/modules/chat/chat.{routes,controller,service,repository,constants}.ts`; `apps/api/src/modules/tablet/*` (cuma kalau kirim/baca pesan ada di sana); `packages/contracts/src/live.ts` (cuma kalau data event `message` masih `z.record`: ganti jadi union `messageSchema | messageReadSchema`)
- Test: `chat.service.test.ts`, `chat.int.test.ts`, `chat.idor.int.test.ts`

**Interfaces:**
- Produces: `chatService.sendToUnit`, `chatService.sendFromOperator({ unitId, operatorId, input })` (P3 tablet), `chatService.broadcast({ actor, input }): Promise<{ message: Message; recipients: number }>` (demo), `chatService.markRead(conversationId, reader: "dispatcher" | "operator")`, `messageSchema`, `messageReadSchema`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
it('sendToUnit on a broadcast conversation throws BROADCAST_ONLY')
it('an unknown conversation is NOT_FOUND')
it('a body with {loader} is VALIDATION on body with code unfilled_template')
it('broadcast to F2 targets open assignments of F2 plus EX-02 and publishes to ui:events and each ui:unit')
it(
  "markRead by dispatcher marks only operator messages and publishes { kind: 'read', conversationId, ids, readAt, reader }",
)
// int: replay POST message -> one row, one publish (Review Focus 2); 3 messages, limit 2 -> nextCursor; read count
// idor: manager 403, tablet 403, other tenant 404
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 make test` Expected: FAIL.

- [ ] **Step 3: Implementasi**

Port `modules/chat/chat.service.ts:19-107`, `chat.repository.ts:32-119`, `chat.schema.ts`. Berubah: insert pesan + update `conversation.last_message_at` dalam satu transaksi, `created_at` = siteClock; daftar pesan ber-cursor `(created_at, id)` terbaru dulu (dulu 100 terakhir urut naik); efek `uiTo({ type: "message" }, targets)`. Pindahkan logika pesan tablet P3 ke service ini kalau perlu; tes tablet tetap lulus.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 make check` lalu `fnm exec --using=26.12.1 make test-integration` Expected: PASS.

- [ ] **Step 5: Cek manual**

Login tablet DT-204 di repo lama tidak dipakai; cukup POST pesan ke `unit:DT-204` lalu `GET /api/tablet/state` sebagai tablet DT-204 (P3) memuat pesan itu.

- [ ] **Step 6: Kontrak + commit**

```bash
git add packages/contracts apps/api/src/modules/chat apps/api/src/modules/tablet apps/api/src/app.ts postman/collections
git commit -m "feat(chat): port conversations, messages, read receipts and broadcast"
```

Baris CONTRACT-LOG `chat /api/conversations /api/conversations/{id}/messages /api/conversations/{id}/read /api/broadcast`.

### Task 7: Dasar laporan + Produksi (`production`)

| Route                        | Izin              | Input                                                   | Output                                                                                       |
| ---------------------------- | ----------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `GET /api/production`        | `production:read` | `periodQuerySchema`                                     | `productionReportSchema` `{ period, units, fleets, daily, excavators, suspects (maks 200) }` |
| `GET /api/production/cycles` | `production:read` | period + `unit` + `cursor` + `limit` 1..200 default 100 | `unitCyclePageSchema`                                                                        |

**Files:**
- Create: `apps/api/src/reporting/period.ts`, `apps/api/src/reporting/state-seconds.ts`, `apps/api/src/reporting/state-queries.ts`, `apps/api/src/reporting/time-model.ts`; `packages/contracts/src/period.ts`, `packages/contracts/src/production.ts`; `apps/api/src/modules/production/production.{routes,controller,service,repository,constants}.ts`
- Test: `apps/api/src/reporting/period.test.ts`, `apps/api/src/reporting/time-model.test.ts`, `production.service.test.ts`, `production.int.test.ts`, `production.idor.int.test.ts`

**Interfaces:**
- Produces: `PERIOD_PRESETS` (`shift`, `today`, `7d`, `30d`, `mtd`, `custom`), `periodQuerySchema` `{ period default 'today', from?, to? (iso date) }`, `periodSchema` `{ preset, from, to }`; `resolvePeriod(query: PeriodQuery, now: Date): Period` (`{ preset, from: Date, to: Date }`, tanpa label); `stateSecondsSource(db, from, to): Promise<RawBuilder<unknown>>`; `statusSecondsByUnit(db, from, to)`, `standbyByReason(db, from, to)`; `timeModelBy(rows)`; `productionService.report(period)`, `productionService.summary(period)` (byMaterial, targets, hourly, fleets untuk ringkasan), `productionService.unitCycles(...)`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// period.test.ts (Review Focus 1)
expect(resolvePeriod({ period: 'today' }, new Date('2026-11-04T22:00:30.000Z')).from.toISOString()).toBe(
  '2026-11-04T22:00:00.000Z',
)
expect(resolvePeriod({ period: 'today' }, new Date('2026-11-04T21:59:59.000Z')).from.toISOString()).toBe(
  '2026-11-03T22:00:00.000Z',
)
expect(resolvePeriod({ period: 'shift' }, new Date('2026-11-05T10:00:10.000Z')).from.toISOString()).toBe(
  '2026-11-05T10:00:00.000Z',
) // 18:00 WITA
expect(resolvePeriod({ period: '7d' }, new Date('2026-11-05T03:00:00.000Z')).from.toISOString()).toBe(
  '2026-10-29T22:00:00.000Z',
)
expect(resolvePeriod({ period: 'mtd' }, new Date('2026-11-05T03:00:00.000Z')).from.toISOString()).toBe(
  '2026-10-31T22:00:00.000Z',
)
it('custom to is capped at now')
// time-model.test.ts: kelas urut dump_truck, excavator, dozer, grader, water_truck, fuel_truck, light_vehicle; overall = dump_truck + excavator
// production.int.test.ts: cycle di 2026-10-19T22:00:00.000Z masuk custom 2026-10-20, cycle di 2026-10-19T21:59:59.000Z tidak (cek lewat id di /api/production/cycles?unit=...)
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 make test` Expected: FAIL.

- [ ] **Step 3: Implementasi**

Port `modules/reports/period.ts:22-68` (tanpa `label`, `DAY_MS` konstanta), `packages/db/src/repo/state-daily.ts:46-62` (fragmen `sql` Kysely, UNION ALL), `reports.repository.ts:11-88` dan `179-253`, `reports.service.ts:16-52` dan `124-149`. Zona waktu dari konstanta domain P1 (`Asia/Makassar`). `apps/api/src/reporting/` ada di luar `modules/`, jadi boleh dipakai repository modul mana pun (helper SQL bersama, bukan repository modul).

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 make check` lalu `fnm exec --using=26.12.1 make test-integration` Expected: PASS.

- [ ] **Step 5: Kontrak + commit**

```bash
git add packages/contracts apps/api/src/reporting apps/api/src/modules/production apps/api/src/app.ts postman/collections
git commit -m "feat(production): add the shared reporting base and production endpoints"
```

Baris CONTRACT-LOG `production /api/production /api/production/cycles`.

### Task 8: BBM API (`fuel`)

| Route                            | Izin        | Input              | Output                                                                        |
| -------------------------------- | ----------- | ------------------ | ----------------------------------------------------------------------------- |
| `GET /api/fuel`                  | `fuel:read` | period             | `fuelReportSchema` `{ period, threshold, units, fleets, refuels (maks 500) }` |
| `GET /api/fuel/units/:id/hourly` | `fuel:read` | `id` unit + period | `fuelHourlySchema[]`                                                          |

**Files:**
- Create: `packages/contracts/src/fuel.ts`; `apps/api/src/modules/fuel/fuel.{routes,controller,service,repository,constants}.ts`
- Test: `fuel.service.test.ts`, `fuel.int.test.ts`, `fuel.idor.int.test.ts`

**Interfaces:**
- Consumes: tugas 7 `resolvePeriod`; P3 settings `effectiveConfig` (`rules.fuel.refuel_reconciliation_pct`, `targets.fuel_ratio`); P1 `fuelRatio`.
- Produces: `fuelService.report(period)`, `fuelService.unitHourly(unitId, period)`, `fuelService.fleetRatios(period)` (ringkasan).

- [ ] **Step 1: Tulis tes yang gagal**

```ts
it('a refuel with deviation 18.8 is flagged at threshold 5; -5 is not') // SCN-03, A9
it('rateLph is null when engineH is 0')
it('deviationPct compares rate with the model standard')
it('fleet ratio target comes from targets.fuel_ratio (OB 0.8, COAL 0.6)')
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 make test` Expected: FAIL.

- [ ] **Step 3: Implementasi**

Port `reports.repository.ts:99-163`, `reports.service.ts:151-190`. Berubah: tanpa cache settings 10 detik (SCALE-1), batas `FUEL_REFUEL_MAX = 500`.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 make check` lalu `fnm exec --using=26.12.1 make test-integration` Expected: PASS.

- [ ] **Step 5: Kontrak + commit**

```bash
git add packages/contracts apps/api/src/modules/fuel apps/api/src/app.ts postman/collections
git commit -m "feat(fuel): port the fuel report endpoints"
```

Baris CONTRACT-LOG `fuel /api/fuel /api/fuel/units/{id}/hourly`.

### Task 9: Safety API (`safety`) + perbaikan `alert_updated`

| Route                             | Izin          | Input                                                                                 | Output                                                                                         |
| --------------------------------- | ------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `GET /api/safety`                 | `safety:read` | period                                                                                | `safetyReportSchema` `{ period, events (maks 500), operators, violations (maks 100), counts }` |
| `PATCH /api/safety/overspeed/:id` | `safety:act`  | `overspeedUpdateSchema` `{ status: acknowledged \| coached \| closed, notes? <=500 }` | `{ id, status }`                                                                               |

**Files:**
- Create: `packages/contracts/src/safety.ts`; `apps/api/src/modules/safety/safety.{routes,controller,service,repository,constants}.ts`
- Test: `safety.service.test.ts`, `safety.int.test.ts`, `safety.idor.int.test.ts`

**Interfaces:**
- Consumes: tugas 2 `alertsService.resolveByRef`; P3 `filterForRole`; P1 `safetyScore`.
- Produces: `safetyService.report(period)`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
it(
  'coached resolves alerts referencing the overspeed and publishes alert_updated that parses with uiEventSchema and has targetRoles',
)
it('acknowledged changes the overspeed only, no alert')
it('an unknown id is NOT_FOUND')
// int (Review Focus 3): alert target ['safety','dispatcher'] untuk overspeed DT-106 -> PATCH coached ->
//   baris alert resolved + aktivitas 'resolved', event di ui:events, dan filterForRole(event, "safety") mengembalikan event (tidak melempar)
// idor: maintenance 403 on PATCH, tablet 403, other tenant 404
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 make test` Expected: FAIL.

- [ ] **Step 3: Implementasi**

Port `reports.repository.ts:255-321`, `reports.service.ts:192-215`, `reports.controller.ts:58-84`. Berubah: SQL PATCH pindah ke repository (dulu di controller), satu transaksi update overspeed + `resolveByRef('overspeed_event', id, note = notes ?? null)`; event `alert_updated` lengkap (bug inventory 12.8); tanpa teks "Sudah dibina" dari BE.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 make check` lalu `fnm exec --using=26.12.1 make test-integration` Expected: PASS.

- [ ] **Step 5: Kontrak + commit**

```bash
git add packages/contracts apps/api/src/modules/safety apps/api/src/app.ts postman/collections
git commit -m "feat(safety): port the safety report and fix the partial alert_updated event"
```

Baris CONTRACT-LOG `safety /api/safety /api/safety/overspeed/{id}`.

### Task 10: Ringkasan + statistik breakdown (model waktu)

| Route                       | Izin               | Input  | Output                                                                                                   |
| --------------------------- | ------------------ | ------ | -------------------------------------------------------------------------------------------------------- |
| `GET /api/reports/overview` | `reports:overview` | period | `overviewSchema`                                                                                         |
| `GET /api/breakdowns/stats` | `breakdowns:stats` | period | `breakdownStatsSchema` `{ period, categories, summary { count, mttrMin, responseMin }, mtbfH, perUnit }` |

`overviewSchema` = `{ period, production[{ materialCode, actual, target, ritase }], targetPerShift { OB, COAL }, stripRatio, stripRatioPlan, fuelRatio { OB, COAL }, fuelRatioTarget, availabilityTarget { PA, MA, UA, EU }, timeModel, timeByClass[], hourly[], fleets[], constraints[{ kind: queue \| breakdown \| standby, subject, hours, detail }] }`.

**Files:**
- Create: `packages/contracts/src/reports.ts` (bagian overview), `apps/api/src/modules/reports/reports.{routes,controller,service,constants}.ts`
- Modify: `packages/contracts/src/breakdowns.ts`, `apps/api/src/modules/breakdowns/*` (kelompok endpoint stats)
- Test: `reports-overview.service.test.ts`, `breakdowns-stats.service.test.ts`, `reports.int.test.ts`, `reports.idor.int.test.ts`

**Interfaces:**
- Consumes: tugas 7 (`productionService.summary`, `statusSecondsByUnit`, `standbyByReason`, `timeModelBy`), tugas 8 `fuelService.fleetRatios`; P1 `loadSiteData()` (`strip_ratio_plan`, `fuel_ratio`, `availability_pct`), P3 `effectiveConfig` (`targets.per_shift`).
- Produces: `breakdownsService.stats(period)`, `breakdownsService.hoursByUnit(period)`, `reportsService.overview(period)`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
it('constraints keep queues above 0.2 h, sort by hours and keep the top 5')
it('a standby constraint carries subject = reason code and detail = reason name, never a sentence')
it('mtbfH = operating hours of trucks and excavators / breakdown count; null at 0 breakdowns')
it('targetPerShift is { OB: 12500, COAL: 2000 } with the seed settings')
// int (A3): untuk periode custom yang sama, overview.fleets == /api/production fleets
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 make test` Expected: FAIL.

- [ ] **Step 3: Implementasi**

Port `reports.service.ts:54-122` dan `217-239`, `reports.repository.ts:90-97` (ke breakdowns repository) dan `323-338`. Berubah: label kendala dan label periode tidak dibuat BE (D9); `QUEUE_CONSTRAINT_MIN_H = 0.2`, `CONSTRAINT_LIMIT = 5`; modul `reports` boleh tanpa repository (memanggil service lain dan helper `reporting/`).

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 make check` lalu `fnm exec --using=26.12.1 make test-integration` Expected: PASS.

- [ ] **Step 5: Kontrak + commit**

```bash
git add packages/contracts apps/api/src/modules/reports apps/api/src/modules/breakdowns apps/api/src/app.ts postman/collections
git commit -m "feat(reports): add the overview and breakdown statistics"
```

Baris CONTRACT-LOG `overview /api/reports/overview /api/breakdowns/stats`.

### Task 11: Laporan JSON + Excel (`lang`)

| Route                    | Izin           | Input                                                                                                                                                                                 | Output                        |
| ------------------------ | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| `GET /api/reports/:type` | `reports:read` | `type` = `production`, `ritase`, `fuel`, `overspeed`, `availability`, `timemodel`; `reportQuerySchema` = period + `format` `json` (default) \| `xlsx` + `lang` `id` (default) \| `en` | `reportSchema` atau file xlsx |

`reportSchema` = `{ type, title, periodLabel, siteName, period, sheets[{ key, name, columns[{ key, header, format: text \| int \| dec1 \| dec2 \| pct \| datetime, width }], rows: Record<string, string \| number \| null>[] }] }`. Teks `title`, `name`, `header`, `periodLabel` dalam `lang`, sama persis dengan Excel (pratinjau = file).

**Files:**
- Create: `apps/api/src/modules/reports/report-sheets/{production,ritase,fuel,overspeed,availability}.ts`, `apps/api/src/modules/reports/excel/report-text.ts`, `apps/api/src/modules/reports/excel/data-en.ts`, `apps/api/src/modules/reports/excel/workbook.ts`
- Modify: `packages/contracts/src/reports.ts`, `apps/api/src/modules/reports/reports.{routes,controller,service}.ts`, `apps/api/package.json` (dependency `exceljs` `4.4.0`, sama dengan repo lama)
- Test: `excel/workbook.test.ts`, `excel/report-text.test.ts`, `reports-export.int.test.ts`

**Interfaces:**
- Consumes: tugas 7 sampai 10 (service sumber angka), P1 `loadSiteData().site.name`.
- Produces: `REPORT_TYPES`, `REPORT_LANGS`, `reportSchema`, `buildWorkbook(report: Report, clock: Clock): Promise<Buffer>`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
expect(reportFileName('Daily Production Report')).toBe('daily-production-report.xlsx')
expect(reportFileName('Laporan Produksi Harian')).toBe('laporan-produksi-harian.xlsx')
expect(periodLabel({ preset: 'today', from: new Date('2026-08-16T22:00:00.000Z') }, 'id')).toBe(
  'Hari ini, 17 Agu 2026',
)
expect(periodLabel({ preset: 'today', from: new Date('2026-08-16T22:00:00.000Z') }, 'en')).toBe(
  'Today, 17 Aug 2026',
)
// workbook.test.ts (baca ulang dengan exceljs), laporan production lang en:
//   sheet 1 name "Overview", A1 "Daily Production Report: Overview", baris 4 ["Material","Actual","Target","Achievement","Trips"],
//   numFmt kolom int "#,##0", pct "0.0%", ySplit 4, autoFilter ada kalau ada baris,
//   sel datetime dari "2026-11-04T22:00:00.000Z" terbaca 2026-11-05T06:00:00.000Z (jam WITA, Review Focus 5)
// int: xlsx lang en -> 200, content-type spreadsheetml, content-disposition berisi daily-production-report.xlsx, cache-control no-store
// int (A3/A14): baris Ringkasan sheet production == overview.production untuk periode yang sama
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 make test` Expected: FAIL.

- [ ] **Step 3: Implementasi**

Port `reports.controller.ts:86-374` (satu file per jenis laporan di `report-sheets/`), `excel.ts:1-58`. Teks ID = argumen `tr()` di `reports.controller.ts`, `period.ts:22-68`, `excel.ts:24`; teks EN = entri yang sama di `perspective-fms/apps/web/src/lib/i18n/en.ts`. Sel data string untuk `lang=en` lewat `translateDataEn()` (port `en.ts:948-977`, `1053-1062`, `1116-1123`: kategori breakdown, kode delay, tingkat overspeed, material/shift, label lokasi). Berubah: `format` kunci (dipetakan ke numFmt Excel di `workbook.ts`), jam datetime ditulis sebagai jam dinding WITA, `wb.created = clock.now()`, nama sheet maks 31 karakter, tanggal label lewat `Intl.DateTimeFormat` `id-ID`/`en-GB` zona `Asia/Makassar`. Satu route: `format=xlsx` -> `reply.type(XLSX_MIME).header("content-disposition", ...).send(buffer)`. Warna ARGB Excel jadi konstanta di `workbook.ts`.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 make check` lalu `fnm exec --using=26.12.1 make test-integration` Expected: PASS.

- [ ] **Step 5: Cek manual**

`curl -s -b <jar> -o <scratchpad>/laporan.xlsx "http://127.0.0.1:4000/api/reports/production?format=xlsx&period=30d&lang=en"` lalu buka di Numbers: judul, periode, header tebal, kolom tidak berantakan, jam = WITA.

- [ ] **Step 6: Kontrak + commit**

```bash
git add packages/contracts apps/api/src/modules/reports apps/api/package.json pnpm-lock.yaml postman/collections
git commit -m "feat(reports): add report sheets and the excel export with a lang parameter"
```

Baris CONTRACT-LOG `reports /api/reports/{type}`.

### Task 12: Demo API + langkah tertunda pg-boss (D16)

| Route                              | Izin                               | Input                                    | Output                                |
| ---------------------------------- | ---------------------------------- | ---------------------------------------- | ------------------------------------- |
| `GET /api/demo/status`             | public, rate limit 60 per 60000 ms |                                          | `{ enabled: boolean }`                |
| `GET /api/demo/scenarios`          | `demo:run`                         |                                          | `demoScenarioSchema[]`                |
| `POST /api/demo/scenarios/:id/run` | `demo:run`                         | `id` `^SCN-\d{2}$`                       | `{ id, startedAt }`                   |
| `POST /api/demo/speed`             | `demo:run`                         | `{ speed?: 0.25..60, paused?: boolean }` | input                                 |
| `POST /api/demo/weather`           | `demo:run`                         | `{ condition: WEATHER_CONDITIONS }`      | `{ condition }`                       |
| `POST /api/demo/reset`             | `demo:run`                         |                                          | `{ reset: true, breakdowns: number }` |

`DEMO_PANEL_ENABLED=false` -> semua kecuali status 404 `NOT_FOUND` (route tetap terdaftar supaya `openapi.json` sama di semua env).

**Files:**
- Create: `packages/contracts/src/demo.ts` (termasuk `demoStepJobSchema`); `apps/api/src/modules/demo/demo.{routes,controller,service,repository,constants}.ts`; `apps/worker/src/jobs/demo-step.ts`, `apps/worker/src/jobs/demo-step.repository.ts`
- Modify: `apps/api/src/app.ts`, `apps/worker/src/main.ts` (daftar job P2)
- Test: `demo.service.test.ts`, `demo.int.test.ts`, `demo.idor.int.test.ts`, `apps/worker/src/jobs/demo-step.test.ts`, `apps/worker/src/jobs/demo-step.int.test.ts`

**Interfaces:**
- Consumes: tugas 5 `setFleetActive`, tugas 6 `chatService.broadcast`, tugas 1 `createOpsPublisher`; P1 `loadSiteData()` (skenario, quick messages, units/fleets awal), template `enqueueOutbox`, worker `defineJob`, `boss` dari main.ts.
- Produces: event outbox `demo.step` dan queue `demo.step.run`, `demoStepJobSchema` `{ scenarioId: "SCN-04" | "SCN-09"; delaySimS: number; scheduledAt: string; actor: string; weather?: WeatherCondition; geofenceOff?: string; resumeUnits: string[]; broadcast: { quickCode: string; body: string } }`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
it('SCN-01, 02, 03, 07 only send sim run_scenario')
it('SCN-05 sends ops suggestion_evaluate')
it("SCN-08 sends sim offline { unitId: 'DT-302', seconds: 90 }")
it(
  "SCN-04 broadcasts BC01, sets weather hujan_lebat and enqueues demo.step { delaySimS: 180, weather: 'cerah', broadcast.quickCode: 'BC06' }",
)
it(
  'SCN-09 activates GF-RZ-BLAST, broadcasts BC03 with {jam} = WITA now + 15 min, sends status_set S08 for F1/F2 trucks + EX-01, EX-02, enqueues delay 240 with resumeUnits and geofenceOff',
)
it('SCN-06 that hits a 409 throws DEMO_ALREADY_ACTIVE')
it('an id not in the scenario file is NOT_FOUND')
// worker unit
it('demo.step at speed 10 sends demo.step.run with startAfter 18 and singletonKey scenarioId:scheduledAt')
it('speed 0 counts as 1')
it('demo.step.run skips when an audit row demo.reset exists after scheduledAt') // Review Focus 4
// worker int: SCN-04 step -> message BC06 in broadcast:all + ui message, sim weather cerah, ops weather_changed; SCN-09 step -> geofence off + geofence_changed + status_set operating per unit
// api int: flag off -> 404; reset after SCN-06 -> F5 inactive, DT-305/306 back to their initial fleet, open alerts resolved, orders cancelled, ops demo_reset, sim reset, audit demo.reset
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 make test` Expected: FAIL.

- [ ] **Step 3: Implementasi**

Port `modules/demo/demo.service.ts:15-198`, `demo.controller.ts`. Berubah: `later()` diganti outbox `demo.step` di transaksi tulisan langkah pertama; job `demo.step` (worker) membaca speed dari `sim:clock` dan memanggil `boss.send("demo.step.run", toEnvelope(data, requestId), { startAfter: Math.max(1, Math.round(delaySimS / speed)), singletonKey })`; job `demo.step.run` menjalankan langkah akhir di worker (pesan broadcast lewat repository kecil di `demo-step.repository.ts`, bentuk payload dari `messageSchema`, ops/sim lewat `createOpsPublisher`) dan berhenti kalau ada audit `demo.reset` lebih baru dari `scheduledAt` (perbaikan: dulu timer tetap jalan setelah reset); reset tetap satu transaksi di repository demo (lintas tabel, harus atomik) + `writeAudit("demo.reset")`; event `zone` SCN-09 pakai siteClock. Konstanta: `SIM_SCENARIOS`, `BLAST_GEOFENCE = "GF-RZ-BLAST"`, `BLAST_FLEETS = ["F1","F2"]`, `BLAST_LOADERS = ["EX-01","EX-02"]`, `RAIN_DELAY_SIM_S = 180`, `BLAST_DELAY_SIM_S = 240`, `BLAST_NOTICE_MIN = 15`, `OFFLINE_DEMO = { unitId: "DT-302", seconds: 90 }`.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 make check` lalu `fnm exec --using=26.12.1 make test-integration` Expected: PASS.

- [ ] **Step 5: Cek manual**

`make dev-fms`, POST `/api/demo/speed` `{"speed":10}`, POST `/api/demo/scenarios/SCN-04/run`; sekitar 18 detik kemudian `/api/conversations/broadcast:all/messages?limit=1` berisi `BC06` dan `sim:clock` weather `cerah`. Ulangi lalu reset sebelum 18 detik: BC06 tidak muncul.

- [ ] **Step 6: Kontrak + commit**

```bash
git add packages/contracts apps/api/src/modules/demo apps/worker/src/jobs apps/worker/src/main.ts apps/api/src/app.ts postman/collections
git commit -m "feat(demo): port the demo panel endpoints with delayed steps on pg-boss"
```

Baris CONTRACT-LOG `demo /api/demo/status /api/demo/scenarios /api/demo/scenarios/{id}/run /api/demo/speed /api/demo/weather /api/demo/reset`.

### Task 13: Editor geofence (tulis) + kode tanpa balapan (D12)

| Route                            | Izin              | Input                                    | Output       |
| -------------------------------- | ----------------- | ---------------------------------------- | ------------ |
| `POST /api/site/geofences`       | `geofences:write` | `createGeofenceSchema`                   | 201 `{ id }` |
| `PATCH /api/site/geofences/:id`  | `geofences:write` | `updateGeofenceSchema` (minimal 1 field) | `{ id }`     |
| `DELETE /api/site/geofences/:id` | `geofences:write` |                                          | `{ id }`     |

**Files:**
- Create: `db/migrations/<timestamp>_editor_code_sequences.sql` (lewat skill `new-migration`: `CREATE SEQUENCE geofence_editor_seq; CREATE SEQUENCE route_custom_seq;`, down `DROP SEQUENCE` keduanya)
- Create/Modify: `packages/contracts/src/geofences.ts`; `apps/api/src/modules/geofences/geofences.{routes,controller,service,repository,constants}.ts` (perluas kalau GET daftar P3 ada di sini)
- Modify: `db/schema.sql` (hasil `make db-migrate`)
- Test: `geofences.service.test.ts`, `geofences.int.test.ts`, `geofences.idor.int.test.ts`

**Interfaces:**
- Produces: `createGeofenceSchema`, `updateGeofenceSchema`, `polygonSchema` (cincin tertutup 4..201 titik, lon 116.81..116.89, lat -0.65..-0.59 = `SITE_BOUNDS`), `GEOFENCE_TYPES`, `ID_PREFIX`; kode editor `<ID_PREFIX[type]>-E<nn>` (contoh `GF-RZ-E01`), tidak bisa bentrok dengan kode seed (`GF-LZ-01`, `GF-RZ-BLAST`).

- [ ] **Step 1: Tulis tes yang gagal**

```ts
it('a loader on a non-loading type throws GEOFENCE_LOADER_TYPE')
it('changing the type away from loading clears loaderUnitId')
it('deleting a site geofence throws GEOFENCE_BUILTIN')
it('deleting a referenced one throws GEOFENCE_HAS_HISTORY')
// int
it('5 parallel creates of type restricted get 5 distinct ids matching ^GF-RZ-E\\d{2,}$') // pengganti max()+1
it(
  'a bow-tie [[116.82,-0.62],[116.83,-0.61],[116.83,-0.62],[116.82,-0.61],[116.82,-0.62]] is 400 GEOFENCE_INVALID_SHAPE',
)
it("PATCH isActive sends ops geofence_changed and ui site_changed { kind: 'geofence', id }")
// idor: safety 403, other tenant 404
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 make test` Expected: FAIL.

- [ ] **Step 3: Implementasi**

Migrasi dulu: `fnm exec --using=26.12.1 make db-migrate`, commit `db/migrations db/schema.sql`, lalu `fnm exec --using=26.12.1 make db-check`. Port `modules/geofences/geofences.service.ts:19-80`, `geofences.repository.ts:10-89`, `geofences.schema.ts`. Berubah: id dari `nextval('geofence_editor_seq')` di transaksi; `ST_IsValid` + insert `ST_Multi` di transaksi; PATCH/DELETE `forUpdate` baris geofence; audit `writeAudit` aksi `geofence.create`, `geofence.update` (`{ fields }`), `geofence.delete`, target `geofence`; efek ops `geofence_changed` + ui `site_changed`.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 make check` lalu `fnm exec --using=26.12.1 make test-integration` lalu `fnm exec --using=26.12.1 make db-check` Expected: PASS.

- [ ] **Step 5: Kontrak + commit**

```bash
git add packages/contracts apps/api/src/modules/geofences apps/api/src/app.ts postman/collections
git commit -m "feat(geofences): port the geofence editor writes with sequence based codes"
```

Baris CONTRACT-LOG `geofences /api/site/geofences /api/site/geofences/{id}`.

### Task 14: Rute (preview, buat, hapus, kirim)

| Route                            | Izin                 | Input                                                                         | Output                                                               |
| -------------------------------- | -------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `POST /api/site/routes/preview`  | `routes:write`       | `routeStopsSchema` `{ from, to, via max 8 }`                                  | `routePreviewSchema` `{ edges, nodeIds, lengthM, etaMin, geometry }` |
| `POST /api/site/routes`          | `routes:write`       | `{ name 3..80, stops }`                                                       | 201 preview + `id`                                                   |
| `DELETE /api/site/routes/:id`    | `routes:write`       |                                                                               | `{ id }`                                                             |
| `POST /api/site/routes/:id/send` | `routes:write` + key | `sendRouteSchema` `{ unitIds max 40, fleetId?, note? }` (minimal satu tujuan) | `{ sent: string[]; skipped: { unitId; code }[] }`                    |

**Files:**
- Create/Modify: `packages/contracts/src/routes.ts`; `apps/api/src/modules/routes/routes.{routes,controller,service,repository,constants}.ts`
- Test: `routes.service.test.ts`, `routes.int.test.ts`, `routes.idor.int.test.ts`

**Interfaces:**
- Consumes: tugas 4 `prepareOrder`/`insertOrders`, tugas 13 `route_custom_seq`, P1 `RoadGraph`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
it('an unknown stop throws ROUTE_UNKNOWN_NODE')
it('unconnected stops throw NO_ROUTE') // 422
it('eta for 1000 m at limit 40 is 2.1 min (70% of the limit, min 5 km/h)')
it('deleting a fleet route throws ROUTE_BUILTIN')
it('deleting a sent route throws ROUTE_USED')
it('send skips a unit in breakdown with code UNIT_IN_BREAKDOWN and sends the rest')
it('send to a fleet with no trucks and no unitIds throws ROUTE_NO_UNITS')
// int: preview LP01 -> DP_T1 starts with LP01, ends with DP_T1; parallel creates -> distinct ^R-C-\d{2,}$; send replay -> orders created once
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 make test` Expected: FAIL.

- [ ] **Step 3: Implementasi**

Port `modules/routes/routes.service.ts:39-154`, `routes.repository.ts:32-100`, `routes.schema.ts`. Berubah: `RoadGraph` dibangun per request dari 2 query kecil (tanpa cache proses, SCALE-1); id `R-C-` + `lpad(nextval('route_custom_seq'), 2, '0')`; audit `route.create`/`route.delete`; kirim = satu perintah idempotent: siapkan order per unit (gagal `AppError` -> `skipped` dengan `code`), lalu satu transaksi `insertOrders`; konstanta `ETA_SPEED_FACTOR = 0.7`, `ETA_MIN_KMH = 5`, `DEFAULT_LIMIT_KMH = 30`, `COORD_DECIMALS = 7`.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 make check` lalu `fnm exec --using=26.12.1 make test-integration` Expected: PASS.

- [ ] **Step 5: Kontrak + commit**

```bash
git add packages/contracts apps/api/src/modules/routes apps/api/src/app.ts postman/collections
git commit -m "feat(routes): port route preview, create, delete and send"
```

Baris CONTRACT-LOG `routes /api/site/routes/preview /api/site/routes /api/site/routes/{id} /api/site/routes/{id}/send`.

### Task 15: Pengaturan tulis (`PUT /api/settings`)

| Route               | Izin             | Input                                                                                 | Output                        |
| ------------------- | ---------------- | ------------------------------------------------------------------------------------- | ----------------------------- |
| `PUT /api/settings` | `settings:write` | `saveSettingsSchema` `{ rules: ruleOverridesSchema, targets: targetOverridesSchema }` | bentuk `GET /api/settings` P3 |

**Files:**
- Modify: `packages/contracts/src/settings.ts`, `apps/api/src/modules/settings/*` (modul baca dari P3)
- Test: `settings-save.service.test.ts`, `settings-save.int.test.ts`, tambah kasus di IDOR settings P3

**Interfaces:**
- Consumes: P3 `settingsService.get()`, P1 `ruleOverridesSchema`, `targetOverridesSchema`, `shiftAt`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
it(
  'values equal to the defaults are dropped: tolerance_kmh 3 + idle 7 stores rules { idle: { min_minutes: 7 } }',
)
it("sends ops rules_changed and ui site_changed { kind: 'rules' } after commit")
// int: shift_target diubah mulai shift berjalan (DS: DS + NS hari ini dan seterusnya), shift kemarin tidak; audit settings.update
// idor: dispatcher 403
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 make test` Expected: FAIL.

- [ ] **Step 3: Implementasi**

Port `modules/settings/settings.service.ts:43-70`, `settings.repository.ts:9-37`, `packages/db/src/repo/settings.ts:21-31`. Berubah: tanpa cache proses; shift dari `siteClock`; audit `writeAudit("settings.update")`.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 make check` lalu `fnm exec --using=26.12.1 make test-integration` Expected: PASS.

- [ ] **Step 5: Kontrak + commit**

```bash
git add packages/contracts apps/api/src/modules/settings postman/collections
git commit -m "feat(settings): save rule and target overrides"
```

Baris CONTRACT-LOG `settings /api/settings (PUT)`.

### Task 16: Gerbang P6, docs, merge

**Files:**
- Create: `apps/api/src/fms-endpoints.test.ts`
- Modify: `docs/api.md`, `README.md`, `CLAUDE.md` (bagian proyek), `docs/DOCS-MAP.md`, `docs/PROGRESS.md`, `docs/TODO.md`, `.claude/skills/port-api-module/SKILL.md`

- [ ] **Step 1: Tes cakupan endpoint**

`fms-endpoints.test.ts` membaca `packages/contracts/openapi.json` dan menegaskan setiap method + path di `perspective-fms/docs/04-architecture.md` bagian 6 (P3 + P6, ditulis sebagai konstanta `ENDPOINTS` di tes) ada. Run: `fnm exec --using=26.12.1 make test` Expected: PASS.

- [ ] **Step 2: Gerbang**

Run satu per satu: `fnm exec --using=26.12.1 make check`, `fnm exec --using=26.12.1 make test-integration`, `fnm exec --using=26.12.1 make coverage`, `fnm exec --using=26.12.1 make db-check`, `fnm exec --using=26.12.1 make sim-check`, `fnm exec --using=26.12.1 make api-docs`, `git status --short`.
Expected: semua exit 0, `git status` kosong (kontrak tidak basi).

- [ ] **Step 3: Cek manual alur demo**

`make dev-fms`, demo speed 10, jalankan SCN-01 sampai SCN-10 (SCN-10 operator mengantuk, dashcam, alert Fatigue) satu per satu lewat curl, reset di antaranya. Expected: tiap skenario jalan, `/api/alerts` dan papan berubah sesuai `perspective-fms/docs/07-simulator.md`.

- [ ] **Step 4: Docs**

`docs/api.md`: semua route P6, izin, kode error, header idempotency, pagination, parameter `lang`. README: daftar fitur API. CLAUDE.md: pola efek setelah commit, `apps/api/src/reporting/`, job demo. DOCS-MAP: folder baru. TODO: utang (teks bebas di judul alert dan catatan seed (D18), tulisan broadcast ganda di worker demo, `GET /api/dispatch/orders` berubah jadi daftar). PROGRESS: entri P6 + Asumsi di bawah. Skill `port-api-module`: tambah pola `runIdempotent` dan `runAfterCommit` (buat lewat `write-skill` kalau belum ada). Jalankan agen `docs-sync` dengan daftar file sejak awal branch, perbaiki temuannya.

- [ ] **Step 5: Commit + merge**

```bash
git add apps/api/src/fms-endpoints.test.ts docs README.md CLAUDE.md .claude/skills
git commit -m "docs: describe the p6 modules and close the phase"
git checkout dev
git merge --no-ff feat/p6-be-modules -m "chore: merge p6 be modules"
```

## Interface baru untuk master plan

- `be-fms`: `createOpsPublisher(redis)` (`packages/realtime/src/ops-publisher.ts`), `runAfterCommit`/`AfterCommitEffects`/`uiTo` (`apps/api/src/realtime/after-commit.ts`), `createLiveReader(redis)` (`apps/api/src/realtime/live-reader.ts`), `runIdempotent` (`apps/api/src/http/idempotent.ts`), helper laporan `apps/api/src/reporting/{period,state-seconds,state-queries,time-model}.ts`.
- Service lintas modul: `alertsService.transitionByRef`, `alertsService.resolveByRef`, `breakdownsService.report`, `chatService.sendFromOperator`, `chatService.markRead`, `chatService.broadcast`, `dispatchService.prepareOrder`, `dispatchService.insertOrders`, `dispatchService.ackOrder`, `dispatchService.setFleetActive`.
- Izin P6 (tugas 1) dan kode error P6 (tugas 1): `fe-fms` butuh pesan `errors.<KODE>` untuk tiap kode.
- `GET /api/demo/status` (public) `{ enabled }`; outbox `demo.step` + queue `demo.step.run` + `demoStepJobSchema`; parameter `lang` (`id`/`en`) di `GET /api/reports/:type`; format baris `docs/CONTRACT-LOG.md` per modul.

## Asumsi

- P3 membuat sebagian `breakdowns`/`chat`/`dispatch` untuk endpoint tablet; P6 memakai dan melengkapinya, tidak membuat jalur kedua (tugas 1 langkah 1).
- `evt:ops` dan `cmd:sim` dikirim setelah commit, bukan lewat outbox: outbox bisa telat sampai 3 detik, padahal A4/B4 minta < 2 detik (D5). Gagal kirim di-log.
- Langkah akhir SCN-04/SCN-09 dijalankan worker (job pg-boss ada di worker, api stateless); tulisan pesan broadcast di worker jadi dobel kecil dengan modul chat, dicatat sebagai utang.
- Endpoint demo tetap terbuka untuk semua role login selama `DEMO_PANEL_ENABLED=true` (perilaku lama, e2e login sebagai dispatcher).
- Perubahan sengaja dari kode lama: aksi resolve/dismiss pada alert tertutup = 409; body aktivasi fleet yang rusak = 400; preview payload dari model truk fleet (sama dengan gauge papan); jam Excel = WITA; langkah demo tidak jalan setelah reset; `GET /api/dispatch/orders` jadi daftar ber-cursor; `order_created` tetap dikirim walau worker mengabaikannya (paritas).
- Kode editor `GF-<TIPE>-E<nn>` dan `R-C-<nn>` dari sequence (D12); format boleh diubah Abel tanpa migrasi data.
