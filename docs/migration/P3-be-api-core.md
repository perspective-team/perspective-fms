# P3: API inti `be-fms` (auth, SSE, modul baca, tablet) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `be-fms` melayani login control room dan tablet dengan session di database, dua stream SSE (snapshot lalu event live yang disaring per role atau unit), modul `units`, `site`, `master`, `settings` (baca), semua 13 endpoint tablet, dan `GET /api/health`, lalu menerbitkan kontrak OpenAPI pertama (S1) untuk `fe-fms`.

**Architecture:** kode proyek mengelilingi app Fastify template: `apps/api/src/auth/` (tabel `sessions`, resolver cookie, permission dari menu role), `apps/api/src/http/` (cookie, cek Origin, `Retry-After`, idempotency, `/api/health`), `apps/api/src/realtime/` (pembaca Redis, efek setelah commit, hub SSE, route stream), dan `apps/api/src/modules/<domain>/` dengan resep master plan 7.1. `buildApp` menerima `live` opsional: file milik template (`openapi-document.ts`, `testing/test-app.ts`, `route-coverage.int.test.ts`) tetap memanggilnya tanpa Redis (mode offline), sedangkan `main.ts` dan `buildFmsTestApp` memberi Redis, bus, jam site, dan hub sungguhan.

**Tech Stack:** Fastify 5.12.7, fastify-type-provider-zod 7.0.0 (respons `content` per content type), @fastify/swagger 9.9.2, @fastify/cookie (baru), bcryptjs (baru), Kysely 0.29.7, zod 4.6.7, ioredis lewat `@be-fms/realtime`, Vitest 5.0.5.

**Spec:** `00-master-plan.md` D3, D4, D5, D9, D12, D13, D15, D20, bagian 6.1, 7.1, 8.1, 8.3, 10; `inventory-backend.md` bagian 1 dan 2; `perspective-fms/docs/04-architecture.md` bagian 6 dan 7; kode lama `perspective-fms/apps/web/src/server/**` (baris disebut per tugas). Nama helper bersama disamakan dengan yang ditunggu `P6-be-modules.md` tugas 1.

## Global Constraints

Semua baris di `00-master-plan.md` bagian 5 berlaku. Tambahan fase ini:

- Repo `/Users/nexiomacbookpro/Desktop/Tools/Perspective/be-fms`, branch `feat/p3-api-core` dari `dev` setelah P1 dan P2 di-merge, satu commit per tugas. Awal fase: baca `fe-fms/docs/TODO.md` bagian "needs from be-fms" (cuma baca).
- Semua perintah ditulis `fnm exec --using=26.12.1 <perintah>`. Aturan shell Abel: satu perintah sederhana per langkah (tanpa `$(...)`, backtick, `for`/`while`, subshell), baca file pakai Read/Grep/Glob, ubah file pakai Edit/Write, jangan `rm -rf`.
- Bentuk respons = bentuk `data` lama dengan nama field yang sama, kecuali: tanpa bungkus `{ data }`, ID yang dulu `bigint` jadi UUID string (D12), teks buatan server diganti kode (D9). Error cuma envelope template; kode proyek cuma dari tabel tugas 1; alasan per field lewat `VALIDATION` + `fields[].code` (`required`, `unknown`, `reason_mismatch`, `unfilled_template`).
- Tiap route punya `policy` dari tabel permission tugas 1. Route tablet ber-session memakai `tablet:use`. Route publik memakai `rateLimit` dari konstanta modul dan `skipSession: true` kalau tidak membaca session. Session jenis lain di route yang salah (cookie tablet di route control room, atau sebaliknya) = 401.
- Dua jam (D15): `live.siteClock` untuk waktu kejadian yang ditulis (`login_at`, `logout_at`, P2H `at`, `message.created_at`, `breakdown.reported_at`, `ts` event ops, jendela shift, track, `orderRoute`); `clock` dari `AppDeps` (`systemClock`) untuk kedaluwarsa session, `last_seen_at`, idempotency, rate limit, dan timer hub.
- Kunci dan channel Redis cuma dari `CHANNELS`/`KEYS` di `packages/realtime/src/channels.ts` (termasuk 4 kunci `rl:*` baru di tugas 1). Perintah Redis dari api ditunggu maks 1,5 detik (PROD-3).
- SQL: query builder Kysely untuk CRUD, tag `sql` untuk join berat/geo (D11). Alias kolom camelCase dalam kutip (`AS "fleetId"`), agregat di-cast `::int`/`::float8`, kolom `numeric` di-cast `::float8`, kolom `date` di-cast `::text`, kecuali P1 sudah memasang parser tipe pg (cek `packages/core/src/db/` dan `docs/PROGRESS.md` P1). Cek-lalu-tulis memakai `forUpdate` pada baris `unit` (DATA-2).
- Tes integrasi FMS: `buildFmsTestApp({ slot })` (tugas 5) menjalankan app di satu transaksi yang di-rollback saat `close()`, dengan fixture per slot (tabel di bawah) supaya file yang jalan paralel tidak saling mengunci baris. Tes tidak pernah commit, `TRUNCATE`, `FLUSHDB`, atau menulis `sim:clock`. Redis tes: DB 15 (diset `project.mk`), tes stream pakai DB 14. Satu file integrasi dijalankan dengan `make test-int-file FILE=<path>` (tugas 2), bukan `vitest` langsung (env DB dan Redis tes cuma diset make).
- Angka contoh di file non-tes (`fms-testing/*.ts`) jadi konstanta bernama; lint `no-magic-numbers` cuma mati di `*.test.ts`.
- Tiap perubahan route atau skema kontrak: `fnm exec --using=26.12.1 make api-docs`, lalu `packages/contracts/openapi.json`, `packages/contracts/src/api-types.gen.ts`, dan `postman/collections/` masuk commit tugas itu (`make check` menjalankan `check-api-docs`).

Slot fixture tes integrasi (P6 memakai slot 21 sampai 89):

| Slot   | File                                                                                 |
| ------ | ------------------------------------------------------------------------------------ |
| 1      | `apps/api/src/auth/session.int.test.ts`                                              |
| 2, 3   | `apps/api/src/modules/auth/auth.int.test.ts` (3 = app kedua `APP_ENV=staging`)       |
| 4, 5   | `apps/api/src/modules/auth/auth-lockout.int.test.ts` (5 = app kedua `TRUST_PROXY=1`) |
| 6      | `apps/api/src/modules/auth/auth.idor.int.test.ts`                                    |
| 7      | `apps/api/src/realtime/stream.int.test.ts`                                           |
| 8      | `apps/api/src/http/api-health.int.test.ts`                                           |
| 9, 10  | `apps/api/src/modules/units/units.int.test.ts`, `units.idor.int.test.ts`             |
| 11, 12 | `apps/api/src/modules/site/site.int.test.ts`, `site.idor.int.test.ts`                |
| 13, 14 | `apps/api/src/modules/master/master.int.test.ts`, `master.idor.int.test.ts`          |
| 15, 16 | `apps/api/src/modules/settings/settings.int.test.ts`, `settings.idor.int.test.ts`    |
| 17     | `apps/api/src/modules/tablet/tablet-session.int.test.ts`                             |
| 18     | `apps/api/src/modules/tablet/tablet-state.int.test.ts`                               |
| 19     | `apps/api/src/modules/tablet/tablet-actions.int.test.ts`                             |
| 20     | `apps/api/src/modules/tablet/tablet.idor.int.test.ts`                                |

## Review Focus

1. **Session habis saat SSE terbuka:** stream ditutup tepat di `expiresAt`, reconnect dapat 401 (bukan loop reconnect dengan cookie basi), logout di tab lain menutup stream paling lambat 60 detik. Tes: tugas 3 langkah 1 (`ends the stream at closeAt`, `closes a revoked session at the next check`) dan tugas 7 langkah 1 (`closes when the session expires and reconnect is 401`).
2. **Klien lambat (tablet sinyal jelek, tab tidur):** diputus saat backlog socket > 1 MiB atau > 200 event tertahan selama snapshot, klien lain tetap menerima, reconnect dapat snapshot baru. Tes: tugas 3 langkah 1 (`drops a client more than 1 MiB behind`, `drops a client with more than 200 pending events`).
3. **Data live rusak atau parsial:** `alert_updated` tanpa `targetRoles` (bug overspeed lama) dan JSON rusak di `live:*` tidak mematikan stream atau melempar error; event parsial cuma sampai ke admin. Tes: tugas 3 (`filter.test.ts`), tugas 4 (`live-reader.test.ts`), tugas 7 (`a partial alert_updated does not break the stream`).
4. **Di belakang proxy (`fe-fms` pass-through, nginx):** kunci lockout per IP memakai IP klien asli kalau `TRUST_PROXY` diset, cookie `Secure` cuma di staging/prod, POST same-origin lewat proxy lolos dan cross-site ditolak, origin LAN demo bisa diizinkan lewat `API_CORS_ORIGINS`. Tes: tugas 1 langkah 1 (origin + cookie), tugas 6 langkah 1 (`keys the lockout by the forwarded client`, `sets Secure outside local and test`).
5. **Tablet dobel tap atau kirim ulang saat sinyal putus-nyambung:** satu `Idempotency-Key` = satu breakdown/pesan/ack; dua laporan breakdown bersamaan dengan key berbeda = satu 201 + satu 409. Tes: tugas 14 langkah 1 (`replays the same key without a second row`, `two reports at once make one breakdown`).

---

### Task 1: Fondasi: permission, kode error, kunci rate limit, plugin HTTP

**Files:**
- Create: `apps/api/src/auth/roles.ts`, `apps/api/src/http/cookies.ts`, `apps/api/src/http/origin-check.ts`, `apps/api/src/http/retry-after.ts`
- Modify: `packages/core/src/errors/project-codes.ts` (milik proyek, dikecualikan di `.template-owned`)
- Modify: `packages/realtime/src/channels.ts` (4 fungsi baru di `KEYS`)
- Modify: `apps/api/src/app.ts` (daftarkan 3 plugin setelah `registerSecurity`)
- Modify: `apps/api/package.json`, `apps/api/tsconfig.json` (dependency `@be-fms/site-data`, `@be-fms/realtime`, `@be-fms/domain`, `@be-fms/contracts` sudah ada; `@fastify/cookie`)
- Test: `apps/api/src/auth/roles.test.ts`, `apps/api/src/project-errors.test.ts`, `apps/api/src/http/http-plugins.test.ts`, `packages/realtime/src/channels.test.ts`

**Interfaces:**
- Consumes: `ROLES`, `roleAccess(role)`, `type Role` (`@be-fms/site-data`, P1); `Permission`, `isPermission` (`apps/api/src/auth/policy.ts`, template); `KEYS` (P1); `AppError` (core); config `APP_PUBLIC_ORIGIN`, `API_CORS_ORIGINS`, `APP_ENV`.
- Produces:
  - `PERMISSION_GRANTS` (tabel di bawah, `as const satisfies Record<Permission, readonly string[]>`), `type FmsPermission = keyof typeof PERMISSION_GRANTS`, `ANY_CONTROL_USER = "*"`, `permissionsFor(access: readonly string[]): FmsPermission[]`, `ROLE_PERMISSIONS: Record<Role, readonly FmsPermission[]>`, `rolesWith(permission: FmsPermission): Role[]` (urut `ROLES`), `TABLET_PERMISSIONS = ["tablet:use"] as const`.
  - `PROJECT_ERROR_CODES` + `PROJECT_SAFE_MESSAGES` (9 kode di langkah 3).
  - `KEYS.loginUser(username)` = `rl:login:{username}`, `KEYS.loginUserIp(username, ip)` = `rl:login:{username}:{ip}` (nama lama, `auth.service.ts:54-55`), `KEYS.pinOperator(operatorId)` = `rl:pin:{operatorId}`, `KEYS.pinUnit(unitId)` = `rl:pin:unit:{unitId}`.
  - `registerCookies(app): Promise<void>`, `setSessionCookie(reply, kind: SessionKind, token: string, opts: { maxAgeS: number; secure: boolean }): void`, `clearSessionCookie(reply, kind, opts: { secure: boolean }): void`, `secureCookies(appEnv): boolean`, `SESSION_COOKIE_NAMES = { control_room: "fms_session", tablet: "fms_tablet" }`, `type SessionKind = "control_room" | "tablet"` (keduanya diekspor dari `cookies.ts`, dipakai ulang `session.ts`).
  - `registerOriginCheck(app, opts: { allowedOrigins: readonly string[] }): void`.
  - `class RetryAfterError extends AppError { readonly retryAfterS: number }`, `registerRetryAfter(app): void`.

Tabel permission (satu permission per daftar `requireAccess(...)` lama; urutan baris = urutan kunci objek; nama P6 dipakai persis supaya P6 tidak membuat tabel kedua):

| Permission         | Kunci menu (salah satu cukup)     | Route                                                                                                                                                                                                                 |
| ------------------ | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `session:read`     | `*`                               | GET `/api/auth/me`                                                                                                                                                                                                    |
| `live:read`        | `*`                               | GET `/api/stream`, `/api/units`, `/api/units/{id}`, `/api/fleets`, `/api/site/geofences`, `/api/site/routes`, `/api/master/delay-codes`, `/api/master/operators`, `/api/master/quick-messages`, `/api/master/catalog` |
| `playback:read`    | playback, live                    | GET `/api/units/{id}/track`                                                                                                                                                                                           |
| `master:read`      | master                            | GET `/api/master/overview`                                                                                                                                                                                            |
| `settings:read`    | settings                          | GET `/api/settings`                                                                                                                                                                                                   |
| `settings:write`   | settings                          | PUT `/api/settings` (P6)                                                                                                                                                                                              |
| `alerts:read`      | alerts, live, safety, maintenance | GET alert (P6)                                                                                                                                                                                                        |
| `alerts:act`       | alerts, safety, maintenance       | aksi alert (P6)                                                                                                                                                                                                       |
| `breakdowns:read`  | maintenance, live, alerts         | papan breakdown (P6)                                                                                                                                                                                                  |
| `breakdowns:write` | maintenance, dispatch             | lapor, PATCH, saran mekanik (P6)                                                                                                                                                                                      |
| `breakdowns:stats` | maintenance, reports              | statistik breakdown (P6)                                                                                                                                                                                              |
| `dispatch:use`     | dispatch                          | dispatch + aksi fleet (P6)                                                                                                                                                                                            |
| `chat:use`         | chat                              | chat + broadcast (P6)                                                                                                                                                                                                 |
| `production:read`  | production, reports               | produksi (P6)                                                                                                                                                                                                         |
| `fuel:read`        | fuel, reports                     | BBM (P6)                                                                                                                                                                                                              |
| `safety:read`      | safety, reports                   | GET safety (P6)                                                                                                                                                                                                       |
| `safety:act`       | safety                            | PATCH overspeed (P6)                                                                                                                                                                                                  |
| `reports:overview` | overview, reports                 | ringkasan (P6)                                                                                                                                                                                                        |
| `reports:read`     | reports                           | laporan + Excel (P6)                                                                                                                                                                                                  |
| `geofences:write`  | dispatch, master                  | tulis geofence (P6)                                                                                                                                                                                                   |
| `routes:write`     | dispatch                          | preview, buat, hapus, kirim rute (P6)                                                                                                                                                                                 |
| `demo:run`         | live                              | demo, plus `DEMO_PANEL_ENABLED` (P6)                                                                                                                                                                                  |

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// roles.test.ts (users.json asli dari @be-fms/site-data)
it('every permission is resource:action and only tablets hold tablet:use', () => {
  expect(Object.keys(PERMISSION_GRANTS)).toHaveLength(22)
  expect(Object.keys(PERMISSION_GRANTS).every(isPermission)).toBe(true)
  expect(ROLES.some((r) => ROLE_PERMISSIONS[r].includes('tablet:use' as never))).toBe(false)
})
it('grants follow the old requireAccess menu lists', () => {
  const all = ['dispatcher', 'safety', 'manager', 'maintenance', 'admin']
  for (const p of [
    'session:read',
    'live:read',
    'playback:read',
    'alerts:read',
    'alerts:act',
    'breakdowns:read',
    'breakdowns:stats',
    'production:read',
    'fuel:read',
    'safety:read',
    'reports:overview',
    'reports:read',
    'demo:run',
  ] as const)
    expect(rolesWith(p)).toEqual(all)
  expect(rolesWith('master:read')).toEqual(['dispatcher', 'manager', 'maintenance', 'admin'])
  expect(rolesWith('breakdowns:write')).toEqual(['dispatcher', 'manager', 'maintenance', 'admin'])
  expect(rolesWith('geofences:write')).toEqual(['dispatcher', 'manager', 'maintenance', 'admin'])
  expect(rolesWith('safety:act')).toEqual(['dispatcher', 'safety', 'manager', 'admin'])
  expect(rolesWith('chat:use')).toEqual(['dispatcher', 'safety', 'admin'])
  expect(rolesWith('dispatch:use')).toEqual(['dispatcher', 'admin'])
  expect(rolesWith('routes:write')).toEqual(['dispatcher', 'admin'])
  expect(rolesWith('settings:read')).toEqual(['admin'])
  expect(rolesWith('settings:write')).toEqual(['admin'])
})
// project-errors.test.ts
it('project codes have their status and a safe message', () => {
  expect({ ...ERROR_CODES }).toMatchObject({
    INVALID_CREDENTIALS: 401,
    LOGIN_LOCKED: 429,
    INVALID_PIN: 401,
    PIN_LOCKED: 429,
    ORIGIN_REJECTED: 403,
    UNIT_IN_BREAKDOWN: 409,
    BREAKDOWN_OPEN_EXISTS: 409,
    FREE_TEXT_WHILE_MOVING: 409,
    ORDER_NOT_PENDING: 409,
  })
  expect(toErrorResponse(new AppError('PIN_LOCKED', 'detail'), 'r1')).toEqual({
    status: 429,
    body: { error: { code: 'PIN_LOCKED', message: SAFE_MESSAGES.PIN_LOCKED, requestId: 'r1' } },
  })
})
// channels.test.ts (tambahan)
it('rate-limit keys keep the old login names', () => {
  expect(KEYS.loginUser('dispatcher')).toBe('rl:login:dispatcher')
  expect(KEYS.loginUserIp('dispatcher', '10.0.0.1')).toBe('rl:login:dispatcher:10.0.0.1')
  expect(KEYS.pinOperator('OPR-1001')).toBe('rl:pin:OPR-1001')
  expect(KEYS.pinUnit('DT-101')).toBe('rl:pin:unit:DT-101')
})
// http-plugins.test.ts: Fastify polos dirakit seperti auth.test.ts template (request context, policies,
// security, registerCookies, registerOriginCheck({ allowedOrigins: ["http://localhost:3000", "http://192.168.1.10:3001"] }),
// registerRetryAfter, error handling) + route publik POST/GET /t, /cookie, /cookie-secure, /clear, /locked
it('a cross-site or same-site POST is 403 ORIGIN_REJECTED') // sec-fetch-site: cross-site | same-site
it('a foreign or null Origin without Sec-Fetch-Site is 403') // origin: https://evil.example.test | null
it('same-origin, a listed origin and a header-less POST pass') // sec-fetch-site same-origin (+ origin asing), origin LAN, tanpa header -> 200
it('safe methods are never checked') // GET + sec-fetch-site cross-site -> 200
it('session cookies are HttpOnly, SameSite=Lax, Path=/ and Secure only when asked', async () => {
  expect((await app.inject({ method: 'POST', url: '/cookie' })).cookies[0]).toMatchObject({
    name: 'fms_session',
    value: 'tok',
    maxAge: 43_200,
    path: '/',
    httpOnly: true,
    sameSite: 'Lax',
  })
  // /cookie-secure -> secure: true; /clear -> { value: "", maxAge: 0 }
})
it('RetryAfterError answers 429 with Retry-After') // headers["retry-after"] === "120", code LOGIN_LOCKED
it('secureCookies is false only for local and test')
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project api src/auth/roles.test.ts src/project-errors.test.ts src/http/http-plugins.test.ts` lalu `fnm exec --using=26.12.1 pnpm exec vitest run --project realtime channels` (nama project P1 di `vitest.config.ts`). Expected: FAIL (modul belum ada, kode belum dikenal).

- [ ] **Step 3: Implementasi**

- Dependency: `fnm exec --using=26.12.1 pnpm --dir apps/api add @be-fms/site-data@workspace:* @be-fms/realtime@workspace:* @be-fms/domain@workspace:* @fastify/cookie` (`saveExact` workspace mengunci versi), tambah `references` ke `../../packages/site-data`, `../../packages/realtime`, `../../packages/domain` di `apps/api/tsconfig.json`.
- `roles.ts`: `permissionsFor` memberi permission kalau `access` memuat `*` atau salah satu kunci daftarnya (daftar `["*"]` = semua user control room), semantik `canAccess` lama `perspective-fms/apps/web/src/lib/nav.ts:163-166`. `ROLE_PERMISSIONS` dihitung sekali dari `roleAccess`.
- Kode error (pesan aman bahasa Inggris, satu kalimat): `INVALID_CREDENTIALS` 401, `LOGIN_LOCKED` 429, `INVALID_PIN` 401, `PIN_LOCKED` 429, `ORIGIN_REJECTED` 403, `UNIT_IN_BREAKDOWN` 409 (`tablet.service.ts:136-140`), `BREAKDOWN_OPEN_EXISTS` 409 (`breakdowns.service.ts:48-52`), `FREE_TEXT_WHILE_MOVING` 409 (`tablet.service.ts:162-164`), `ORDER_NOT_PENDING` 409 (`dispatch.service.ts:185`). Kode lama `UNAUTHORIZED`/`TABLET_LOGIN_REQUIRED` jadi `UNAUTHENTICATED`, `BAD_REQUEST` jadi `VALIDATION`, `TOO_MANY_ATTEMPTS` jadi `LOGIN_LOCKED`.
- `cookies.ts`: daftarkan `@fastify/cookie` tanpa secret (token acak, cuma hash-nya di DB). `setSessionCookie` = `reply.setCookie(name, token, { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge })`; `clearSessionCookie` = cookie sama dengan nilai `""` dan `maxAge: 0`. `secureCookies` = `APP_ENV` bukan `local`/`test` (D4).
- `origin-check.ts`: hook `onRequest` untuk POST, PUT, PATCH, DELETE. Kalau `sec-fetch-site` ada: lolos cuma `same-origin` atau `none`. Kalau tidak ada tapi `origin` ada: lolos cuma kalau sama persis (setelah `new URL(o).origin`) dengan salah satu `allowedOrigins`; `null` atau URL rusak ditolak. Tanpa dua header itu (curl, server ke server): lolos, karena cookie `SameSite=Lax` sudah tidak ikut di POST lintas situs. Tolak = `AppError("ORIGIN_REJECTED")`.
- `retry-after.ts`: hook `onError` (jalan sebelum error handler template) memasang `retry-after` dari `retryAfterS` (cek properti angka, bukan `instanceof`).
- `app.ts`: setelah `await registerSecurity(app, config)`: `await registerCookies(app)`, `registerOriginCheck(app, { allowedOrigins: [config.APP_PUBLIC_ORIGIN, ...config.API_CORS_ORIGINS] })`, `registerRetryAfter(app)`, lalu `registerSessionResolution` seperti sebelumnya.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: dua perintah langkah 2, lalu `fnm exec --using=26.12.1 make check` dan `fnm exec --using=26.12.1 make test-integration` (tes template `app.int`, `error-leak`, `route-coverage` tetap lulus; `POST /__test/echo` tanpa header Origin lolos). Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/auth/roles.ts apps/api/src/auth/roles.test.ts apps/api/src/project-errors.test.ts apps/api/src/http apps/api/src/app.ts apps/api/package.json apps/api/tsconfig.json pnpm-lock.yaml packages/core/src/errors/project-codes.ts packages/realtime/src/channels.ts packages/realtime/src/channels.test.ts
git commit -m "feat(api): add fms permissions, error codes, cookies and the origin check"
```

### Task 2: Tabel `sessions`, session store, `cookieSessionResolver`, fixture tes

**Files:**
- Create: `db/migrations/<timestamp>_sessions.sql` (lewat `make db-new-migration NAME=sessions`)
- Modify: `db/schema.sql`, `packages/core/src/db/schema.gen.ts` (generate), `db/README.md` (bagian proyek: tabel `sessions`)
- Create: `apps/api/src/auth/session-store.ts`, `apps/api/src/fms-testing/fixtures.ts`
- Modify: `apps/api/src/auth/session.ts` (tambah tipe dan resolver FMS; `Session`, `SessionResolver`, `devSessionResolver` tetap karena file template mengimpornya)
- Modify: `project.mk` (target `test-int-file`, Redis DB 15 untuk tes)
- Test: `apps/api/src/auth/session.int.test.ts` (slot 1)

**Interfaces:**
- Consumes: tabel `app_user`, `operator`, `unit`, `operator_session` (P1, PK `operator_session` uuid); `ROLE_PERMISSIONS`, `TABLET_PERMISSIONS`, `SESSION_COOKIE_NAMES` (tugas 1); `loadSiteData()` (kode site `site.json > site.code`, `BKA`).
- Produces:
  - `SessionStore = { create(trx, s: NewSession): Promise<string>; findActive(tokenHash: string, kind: SessionKind, now: Date): Promise<ActiveSessionRow | null>; touch(id: string, now: Date): Promise<void>; revoke(trx, id: string, now: Date): Promise<void>; revokeTablets(trx, owner: { unitId: string; operatorId: string }, now: Date): Promise<void>; activeIds(ids: readonly string[], now: Date): Promise<ReadonlySet<string>> }`, `createSessionStore(db: Kysely<DB>)`.
  - `ControlSession = Session & { kind: "control_room"; sessionId: string; role: Role; name: string; expiresAt: Date }`, `TabletSession = Session & { kind: "tablet"; sessionId: string; unitId: string; operatorId: string; operatorSessionId: string; name: string; expiresAt: Date }`, `FmsSession`.
  - `newSessionToken(): { token: string; tokenHash: string }` (32 byte `randomBytes`, base64url 43 karakter; hash SHA-256 hex), `hashSessionToken(token)`, `sessionKindForRoute(url: string | undefined): SessionKind` (awalan `/api/tablet` = `tablet`), `cookieSessionResolver(deps: { store: SessionStore; clock: Clock }): SessionResolver`, `controlSessionOf(request): ControlSession`, `tabletSessionOf(request): TabletSession` (dua-duanya `sessionOf` template + cek `kind`, `INTERNAL` kalau salah).
  - `insertFixtures(trx: Transaction<DB>, slot: number): Promise<Fixture>` (id di langkah 3), `make test-int-file FILE=<path>`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// session.int.test.ts: pool + trx = await pool.startTransaction().execute(); fx = await insertFixtures(trx, 1);
// store = createSessionStore(trx); resolver pada jam tetap: at(iso) = cookieSessionResolver({ store, clock: fixedClock(iso) });
// req(url, cookies) = { routeOptions: { url }, cookies } as unknown as FastifyRequest; afterAll: rollback + destroy
it('a control token on a control route resolves the role session', async () => {
  expect(await at(T0).resolve(req('/api/units', { fms_session: token }))).toEqual({
    kind: 'control_room',
    sessionId: id,
    userId: fx.users.safety,
    tenantId: fx.siteCode,
    role: 'safety',
    name: expect.any(String),
    permissions: ROLE_PERMISSIONS.safety,
    expiresAt: new Date('2026-11-05T12:00:00.000Z'),
  })
})
it('missing, malformed and unknown tokens resolve to null') // {}, { fms_session: "abc" }, token acak yang tidak disimpan
it('expired, revoked and inactive-user sessions resolve to null') // expires_at <= now, revoke(), fx.inactiveUser
it('a tablet route reads only fms_tablet') // fms_session di /api/tablet/state -> null; fms_tablet -> TabletSession, permissions ["tablet:use"], userId = operatorId
it('a tablet session whose operator session is closed resolves to null')
it('last_seen_at moves only when it is older than 60 s') // T0+30s tidak berubah, T0+61s jadi T0+61s
it('revokeTablets revokes by unit or by operator and leaves control sessions')
it('activeIds keeps only live sessions')
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 make test-int-file FILE=apps/api/src/auth/session.int.test.ts` Expected: FAIL (target belum ada; setelah target ada: tabel `sessions` dan modul belum ada).

- [ ] **Step 3: Implementasi**

- `project.mk` (tambahan, recipe meniru `test-integration` template):

```make
test-int-file: infra-up ## Run one integration test file: make test-int-file FILE=apps/api/src/auth/session.int.test.ts
	@test -n "$(FILE)" || { echo "make test-int-file: give FILE=<path of a *.int.test.ts>" >&2; exit 1; }
	@$(DB_ENV) $(DB_SAFETY) && $(DB_ENV) --database-suffix=_test bash -c '$(MIGRATE_UP) && APP_ENV=test pnpm exec vitest run --project "*-int" $(FILE)'

# Integration tests use Redis DB 15, so they never touch the live:* keys of make dev.
test-integration coverage test-int-file: export REDIS_URL = redis://127.0.0.1:$(REDIS_PORT)/15
```

- Migrasi: `fnm exec --using=26.12.1 make db-new-migration NAME=sessions`, isi `-- migrate:up` (down kosong):

```sql
CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  kind text NOT NULL CHECK (kind IN ('control_room', 'tablet')),
  tenant_id text NOT NULL,
  user_id text REFERENCES app_user (id),
  operator_id text REFERENCES operator (id),
  unit_id text REFERENCES unit (id),
  operator_session_id uuid REFERENCES operator_session (id),
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  last_seen_at timestamptz NOT NULL,
  CONSTRAINT sessions_owner_check CHECK (
    (kind = 'control_room' AND user_id IS NOT NULL AND operator_id IS NULL AND unit_id IS NULL AND operator_session_id IS NULL)
    OR (kind = 'tablet' AND user_id IS NULL AND operator_id IS NOT NULL AND unit_id IS NOT NULL AND operator_session_id IS NOT NULL)
  )
);
CREATE INDEX sessions_tablet_open_idx ON sessions (unit_id, operator_id) WHERE kind = 'tablet' AND revoked_at IS NULL;
CREATE INDEX sessions_expires_at_idx ON sessions (expires_at);
```

Lalu `fnm exec --using=26.12.1 make db-migrate` dan `fnm exec --using=26.12.1 make db-types`. `db/README.md`: 3 baris (kenapa session di DB: bisa dicabut, cuma hash token yang disimpan, `tenant_id` = kode site D13).
- `findActive`: `sessions s` LEFT JOIN `app_user u`, `operator o`, `operator_session os`; syarat `token_hash`, `kind`, `revoked_at IS NULL`, `expires_at > now`, lalu `control_room` butuh `u.is_active`, `tablet` butuh `o.is_active` dan `os.logout_at IS NULL` (semantik `requireTablet` lama `tablet.service.ts:37-47`); kolom `role = u.role`, `name = coalesce(u.full_name, o.full_name)`.
- Resolver: pilih cookie dengan `sessionKindForRoute(request.routeOptions.url)`, token harus `^[A-Za-z0-9_-]{43}$`, lalu `findActive`. `touch` cuma kalau `last_seen_at` lebih tua dari `LAST_SEEN_THROTTLE_MS = 60_000`. Permission: control = `ROLE_PERMISSIONS[role]`, tablet = `TABLET_PERMISSIONS`; `userId` tablet = `operatorId`.
- `fixtures.ts` (semua di dalam transaksi tes, `kk` = slot 2 digit, `k` = slot): user `it{kk}-dispatcher|safety|manager|maintenance|admin`, `it{kk}-legacy` (dispatcher, hash cost 10), `it{kk}-inactive` (dispatcher, `is_active = false`), password `demo1234` cost 4; material `Q{kk}M` (BCM); model `Q{kk}-HD` (dump_truck, specs `{ "payload": { "Q{kk}M": 40 }, "payload_source": "plm" }`) dan `Q{kk}-EX` (excavator); unit `QA-{kk}1` (tablet + dashcam), `QA-{kk}2` (tablet), `QX-{kk}1` (loader, `role = 'loader'`, tablet), `QZ-{kk}1` (`devices.tablet` null); operator `OPR-9{kk}1` (crew A, roster `QA-{kk}1`), `OPR-9{kk}2` (crew A, `operator_spare`), `OPR-9{kk}3` (crew B, roster `QA-{kk}1`), PIN `1234` cost 4, `sim_profile` `{ "speed_factor": 1.1 }`; delay code `S{10+k}` standby, `D{10+k}` delay, `M{10+k}` maintenance; kategori breakdown `B{10+k}` (icon `tire`, mttr 45 sampai 110); road node `Q{kk}N1`, `Q{kk}N2`, segment `Q{kk}E1`; route `R-Q{kk}-HAUL` (haul, edges `[{ "edge": "Q{kk}E1", "dir": 1 }]`, LineString); geofence `GF-Q{kk}-01` (loading, MultiPolygon kotak 0,001 derajat dekat 116,85 / -0,62); fleet `QF{kk}` (loader `QX-{kk}1`, load geofence, haul route) + `fleet_assignment` dua truk; conversation `unit:QA-{kk}1`, `unit:QA-{kk}2`, `broadcast:QF{kk}`; camera `CAM-Q{kk}` (ptz). Kolom NOT NULL lain diisi sesuai `schema.gen.ts`. `Fixture` mengembalikan semua id + `siteCode`, `password`, `pin`.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: perintah langkah 2. Expected: PASS (8 tes).

- [ ] **Step 5: Commit, lalu cek drift**

```bash
git add db/migrations db/schema.sql db/README.md packages/core/src/db/schema.gen.ts apps/api/src/auth/session.ts apps/api/src/auth/session-store.ts apps/api/src/auth/session.int.test.ts apps/api/src/fms-testing/fixtures.ts project.mk
git commit -m "feat(auth): store sessions in postgres and resolve them from cookies"
```

Run: `fnm exec --using=26.12.1 make db-check` Expected: exit 0.

### Task 3: Hub SSE dan filter role

**Files:**
- Create: `apps/api/src/realtime/sse.constants.ts`, `apps/api/src/realtime/sse-hub.ts`, `apps/api/src/realtime/filter.ts`
- Test: `apps/api/src/realtime/sse-hub.test.ts`, `apps/api/src/realtime/filter.test.ts`

**Interfaces:**
- Consumes: `Bus` dari `@be-fms/realtime` (P1, `subscribe(channels, onEvent): Promise<() => Promise<void>>`), `UiEvent` dari `@be-fms/contracts` (P1 `live.ts`), `CHANNELS`, `Role`, `Clock`, `Logger`.
- Produces:
  - `createSseHub(deps: { bus: Pick<Bus, "subscribe">; logger: Logger; clock: Clock; sessionsAlive: SessionsAlive }): SseHub`, `SseHub = { attach(reply: FastifyReply, options: SseClientOptions): Promise<void>; close(): Promise<void>; clientCount(): number }`, `SseClientOptions = { channels: readonly string[]; snapshot(): Promise<readonly StreamFrame[]>; filter(channel: string, event: UiEvent): boolean; sessionId: string; closeAt: Date }`, `StreamFrame = { type: string; data: unknown }`, `SessionsAlive = (ids: readonly string[]) => Promise<ReadonlySet<string>>`.
  - `alertVisibleTo(alert: { targetRoles?: unknown }, role: Role): boolean`, `filterForRole(event: UiEvent, role: Role): boolean`, `filterForTablet(unitId: string): (channel: string, event: UiEvent) => boolean`.
  - Konstanta: `SSE_RETRY_MS = 3000`, `SSE_HEARTBEAT_MS = 15_000`, `SSE_MAX_BACKLOG_BYTES = 1_048_576`, `SSE_MAX_PENDING_EVENTS = 200`, `SSE_SNAPSHOT_TIMEOUT_MS = 2000`, `SSE_REVALIDATE_MS = 60_000`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// sse-hub.test.ts: FakeRaw extends Writable (writeHead merekam status+headers, _write menyimpan teks; mode lambat tidak pernah memanggil callback),
// reply palsu { raw, request: { id: "req-1" }, hijack: vi.fn(), getHeaders: () => ({}) }, bus palsu yang merekam subscribe/unsubscribe, vi.useFakeTimers()
it('starts with retry, then the snapshot frames, then live events', async () => {
  expect(raw.status).toBe(200)
  expect(raw.headers).toMatchObject({
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
    'x-request-id': 'req-1',
  })
  expect(raw.text).toBe(
    'retry: 3000\n\ndata: {"type":"snapshot","data":{"units":[],"kpi":null}}\n\ndata: {"type":"clock","data":{"simTime":"2026-11-05T00:00:00.000Z","speed":1,"paused":false}}\n\n' +
      `data: ${JSON.stringify(unitsEvent)}\n\n`,
  )
})
it('sends an event that arrives during the snapshot after the snapshot')
it('routes events by channel and client filter') // alert targetRoles ["safety"]: safety dapat, dispatcher tidak; tablet dapat ui:unit miliknya
it('writes a ping comment every 15 s') // advance 15_000 -> ": ping\n\n"
it('drops a client more than 1 MiB behind and keeps the others') // 200 event x 8 KiB: raw lambat destroyed, raw cepat dapat 200, log reason "backlog"
it('drops a client with more than 200 pending events') // snapshot tidak pernah selesai, 201 event -> reason "pending"
it('subscribes once per channel and unsubscribes after the last client') // 2 klien ui:events (juga attach bersamaan) -> 1 subscribe; unsubscribe setelah klien kedua pergi
it('ends the stream at closeAt') // advance 5_000 -> raw ended, reason "session_expired", tidak ada ping lagi
it('closes a revoked session at the next check') // sessionsAlive -> Set kosong, advance 60_000 -> reason "session_revoked"
it('cleans up when the client leaves') // raw.emit("close") -> clientCount 0, timer berhenti
it('close() ends every client and releases every subscription')
it('ends the stream when the snapshot fails') // snapshot reject -> reason "snapshot_failed", logger.warn
// filter.test.ts (port perspective-fms/apps/web/src/lib/live/filter.test.ts + kasus baru)
it('sends an overspeed alert to safety and dispatcher, not maintenance, always admin')
it('passes non-alert events to every role')
it('sends a partial alert_updated without targetRoles only to admin and never throws', () => {
  const partial = { type: 'alert_updated', data: { id: 'x', status: 'resolved' } } as unknown as UiEvent
  expect(filterForRole(partial, 'safety')).toBe(false)
  expect(filterForRole(partial, 'admin')).toBe(true)
  expect(() => filterForRole({ type: 'alert', data: null } as unknown as UiEvent, 'safety')).not.toThrow()
})
it('lets a tablet see its unit channel plus units and clock', () => {
  const f = filterForTablet('QA-011')
  expect(f('ui:unit:QA-011', messageEvent)).toBe(true)
  expect(f('ui:events', unitsEvent)).toBe(true)
  expect(f('ui:events', alertEvent)).toBe(false)
  expect(f('ui:unit:QA-012', messageEvent)).toBe(false)
})
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project api src/realtime` Expected: FAIL (modul belum ada).

- [ ] **Step 3: Implementasi**

Port `perspective-fms/apps/web/src/server/realtime/sse.ts:1-72` (frame `data:` JSON tanpa `event:`/`id:`, `retry: 3000`, `: ping`, putus kalau tertinggal), `hub.ts:13-58` (satu langganan dibagi ke semua klien, error listener ditangkap), `lib/live/filter.ts:4-12`. Yang berubah:
- `attach`: `reply.hijack()`, `reply.raw.writeHead(200, { ...reply.getHeaders(), ...SSE_HEADERS, "x-request-id": reply.request.id })`, tulis `retry`, daftarkan klien (event ditahan di `pending` sampai snapshot terkirim), langganan bus per channel dengan hitungan referensi dan janji langganan yang sedang jalan dibagi (satu koneksi subscriber per proses ada di bus P1), lalu `withTimeout(snapshot(), SSE_SNAPSHOT_TIMEOUT_MS)`, kirim frame snapshot, kirim `pending`, pasang timer heartbeat dan timer `closeAt`. `attach` selesai setelah setup; stream jalan terus.
- Tiap event diserialisasi sekali per event (bukan per klien). Setelah tiap tulis: `reply.raw.writableLength > SSE_MAX_BACKLOG_BYTES` = putus dengan `destroy()`. Angka lama 64 KiB high-water mark sama dengan default socket Node 26, jadi tidak diset; batas master plan "200 event" dipakai untuk antrian selama snapshot, batas 1 MiB lama untuk socket (alasan: satu frame `units` sekitar 6,6 KB, jadi hitungan event tidak membatasi memori).
- Satu timer hub tiap `SSE_REVALIDATE_MS` memanggil `sessionsAlive` untuk semua `sessionId` yang terpasang dan menutup yang hilang. Tutup klien: hentikan timer, kurangi referensi channel (unsubscribe di 0), `end()` (atau `destroy()` untuk backlog), satu log `info` `{ reason, durationMs }` dengan alasan `client_left`, `backlog`, `pending`, `session_expired`, `session_revoked`, `snapshot_failed`, `subscribe_failed`, `shutdown`.
- `filterForRole`: `alert`/`alert_updated` lolos kalau role `admin` atau `Array.isArray(data?.targetRoles) && targetRoles.includes(role)`; data tanpa array = cuma admin (deny by default; P6 memperbaiki publisher yang parsial).

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: perintah langkah 2, lalu `fnm exec --using=26.12.1 make check`. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/realtime
git commit -m "feat(realtime): add the sse hub with backpressure, expiry and role filters"
```

### Task 4: Pembungkus Redis: live reader, ops publisher, efek setelah commit

**Files:**
- Create: `packages/realtime/src/ops-publisher.ts` (ekspor dari `packages/realtime/src/index.ts`)
- Create: `apps/api/src/realtime/live-reader.ts`, `apps/api/src/realtime/publish.ts`, `apps/api/src/realtime/after-commit.ts`
- Create: `apps/api/src/fms-testing/live-samples.ts`
- Test: `packages/realtime/src/ops-publisher.test.ts`, `apps/api/src/realtime/live-reader.test.ts`, `apps/api/src/realtime/publish.test.ts`, `apps/api/src/realtime/after-commit.test.ts`

**Interfaces:**
- Consumes: `opsEventSchema`, `simCommandSchema`, `STREAMS`, `STREAM_MAXLEN`, `STREAM_DATA_FIELD`, `CHANNELS`, `KEYS`, `Bus` (P1); `unitLiveSchema`, `kpiShiftSchema`, `UiEvent` (`packages/contracts/src/live.ts`, P1; kalau salah satu belum diekspor, tambahkan di `live.ts` dari tipe lama `perspective-fms/packages/shared/src/ui-events.ts:33-96` dan catat di PROGRESS).
- Produces (nama P6 tugas 1):
  - `createOpsPublisher(redis: Redis): OpsPublisher`, `OpsPublisher = { ops(event: OpsEvent): Promise<void>; sim(command: SimCommand): Promise<void> }` (parse Zod dulu; XADD `evt:ops MAXLEN ~ 50000 * d <json>`; PUBLISH `cmd:sim`; tiap perintah ditunggu maks `OPS_COMMAND_TIMEOUT_MS = 1500`).
  - `createLiveReader(redis: Redis, logger: Pick<Logger, "warn">): LiveReader`, `LiveReader = { unit(id: string): Promise<UnitLive | null>; snapshot(): Promise<UnitLive[]>; kpi(): Promise<KpiShift | null>; ping(): Promise<void> }` (JSON rusak -> `null`/`[]` + warn; perintah > 1,5 detik -> `AppError("UNAVAILABLE")`), `unavailableLiveReader()`.
  - `publishAfterCommit(bus: Pick<Bus, "publish">, events: ReadonlyArray<{ channel: string; event: UiEvent }>, logger: Pick<Logger, "error">): Promise<void>` (master plan 6.1 + parameter logger).
  - `AfterCommitEffects = { ops?: OpsEvent[]; sim?: SimCommand[]; ui?: Array<{ channel: string; event: UiEvent }> }`, `runAfterCommit(deps: { bus: Pick<Bus, "publish">; publisher: OpsPublisher; logger: Pick<Logger, "error"> }, effects: AfterCommitEffects): Promise<void>` (urutan ops, sim, ui; tiap gagal di-log, tidak dilempar), `uiTo(event: UiEvent, unitIds?: readonly string[]): Array<{ channel; event }>` (`ui:events` + `ui:unit:{id}` per unit).
  - `sampleUnitLive(unitId: string, overrides?: Partial<UnitLive>): UnitLive`, `sampleKpiShift(): KpiShift` (lolos `unitLiveSchema`/`kpiShiftSchema`).

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// ops-publisher.test.ts (redis palsu)
it('XADDs a parsed ops event to evt:ops with MAXLEN ~ 50000 under field d', async () => {
  expect(redis.xadd).toHaveBeenCalledWith('evt:ops', 'MAXLEN', '~', 50000, '*', 'd', JSON.stringify(parsed))
})
it('rejects an invalid ops event before touching redis')
it('publishes a parsed sim command on cmd:sim')
// live-reader.test.ts
it('parses live:unit and live:snapshot and drops bad JSON with a warning') // '{bad' -> null / [] + warn
it('returns [] and null when the keys are missing')
it('rejects with UNAVAILABLE when redis does not answer in 1.5 s') // get tidak pernah selesai, advance 1500
it('unavailableLiveReader rejects every call with UNAVAILABLE')
// publish.test.ts
it('publishes every event and only logs the one that failed') // 2 event, 1 reject -> resolves, error log { channel, type }
// after-commit.test.ts
it('runs ops, then sim, then ui events')
it('logs a failed ops publish and still sends the sim command and ui events')
it('uiTo targets ui:events plus one channel per unit', () => {
  expect(uiTo(ev, ['QA-011']).map((e) => e.channel)).toEqual(['ui:events', 'ui:unit:QA-011'])
})
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project api src/realtime` lalu `fnm exec --using=26.12.1 pnpm exec vitest run --project realtime ops-publisher`. Expected: FAIL (modul belum ada).

- [ ] **Step 3: Implementasi**

Port `perspective-fms/apps/web/src/server/ops.ts:16-41` (`publishOps`, `sendSim`, `publishUi`) dan `modules/units/live.service.ts:6-27` (baca `live:snapshot`, `live:kpi:shift`). Yang berubah: tiap nilai Redis di-parse skema Zod (dulu `JSON.parse` + cast); timeout per perintah; `publishUi` jadi `uiTo` + `publishAfterCommit` (dulu pipeline langsung di service, sekarang efek setelah commit, D5); `sim:clock` tidak dibaca di sini (jam site lewat `siteClock`, D15).

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: dua perintah langkah 2, lalu `fnm exec --using=26.12.1 make check`. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/realtime/src apps/api/src/realtime apps/api/src/fms-testing/live-samples.ts
git commit -m "feat(realtime): add the live reader, ops publisher and after-commit effects"
```

### Task 5: Composition root: `LiveDeps`, `/api/health`, `main.ts`, `buildFmsTestApp`

**Files:**
- Create: `apps/api/src/realtime/live-deps.ts`, `apps/api/src/fms-routes.ts`, `apps/api/src/shutdown-steps.ts`, `apps/api/src/http/api-health.routes.ts`
- Create: `apps/api/src/fms-testing/fms-test-app.ts`, `apps/api/src/fms-testing/redis-probe.ts`
- Modify: `apps/api/src/app.ts` (`AppDeps.live?`, `fmsRoutes`, hook `preClose`), `apps/api/src/main.ts`, `project.mk` (`api-dev: infra-up`)
- Modify: `packages/contracts/src/health.ts` (`apiHealthSchema`), `packages/contracts/src/index.ts`
- Test: `apps/api/src/realtime/live-deps.test.ts`, `apps/api/src/shutdown-steps.test.ts`, `apps/api/src/http/api-health.int.test.ts` (slot 8)

**Interfaces:**
- Consumes: `createRedis(url, { name, logger })`, `createBus(redis)` (+ `close()`, lihat Interface baru), `createSiteClock({ redis, clock, refreshMs })`, `type SiteClock` (P1); `loadSiteData()` (P1); tugas 1 sampai 4.
- Produces:
  - `LiveDeps = { reader: LiveReader; publisher: OpsPublisher; bus: Bus; siteClock: SiteClock; hub: SseHub; limiter: AttemptLimiter; close(): Promise<void> }` (`limiter` ditambah tugas 6), `createLiveDeps(input: { config: AppConfig; logger: Logger; clock: Clock; sessionsAlive: SessionsAlive; siteClock?: SiteClock; redisDb?: number }): Promise<LiveDeps>`, `offlineLiveDeps(input: { clock: Clock; logger: Logger }): LiveDeps`, `wallSiteClock(clock: Clock): SiteClock` (state `{ simTime: clock.now(), speed: 1, paused: false }`), `unavailableBus(): Bus`.
  - `AppDeps = { config; logger; db; clock; sessions; live?: LiveDeps }` (5 kunci lama tetap wajib, jadi file template tetap kompilasi).
  - `FmsDeps = { config: AppConfig; logger: Logger; db: Kysely<DB>; clock: Clock; live: LiveDeps; siteData: SiteData; sessionStore: SessionStore }`, `fmsRoutes(app, deps: FmsDeps): void` (tiap tugas modul menambah satu baris).
  - `GET /api/health`: 200 `{ status: "ok", db: "ok", redis: "ok", release }` + `cache-control: no-store`; 503 envelope `UNAVAILABLE` kalau DB atau Redis tidak menjawab dalam `HEALTH_PROBE_TIMEOUT_MS = 1500`; publik 600 per 60 detik, `skipSession`.
  - `shutdownSteps(parts: { app; live: Pick<LiveDeps, "close">; db; graceMs: number }): ShutdownStep[]`.
  - `buildFmsTestApp(options: { slot: number; config?: Partial<AppConfig>; siteTime?: string; redisDb?: number }): Promise<FmsTestApp>`, `FmsTestApp = { app; db: Transaction<DB>; live: LiveDeps; redis: Redis; config: AppConfig; logger: Logger; fixture: Fixture; cookieFor(spec: CookieSpec): Promise<string>; close(): Promise<void> }`, `CookieSpec = { kind: "control_room"; role: Role; tenantId?: string; expiresInMs?: number } | { kind: "tablet"; unitId?: string; operatorId?: string; tenantId?: string; expiresInMs?: number }` (hasil `"fms_session=<token>"` atau `"fms_tablet=<token>"`; tablet juga membuka baris `operator_session`).
  - `probeRedis(url: string): Promise<RedisProbe>`, `RedisProbe = { listen(channels: readonly string[]): Promise<void>; heard(predicate: (m: { channel: string; data: unknown }) => boolean, timeoutMs?: number): Promise<{ channel: string; data: unknown }>; lastOpsId(): Promise<string>; opsAfter(id: string): Promise<OpsEvent[]>; close(): Promise<void> }`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// live-deps.test.ts
it(
  'offline deps never touch redis: reads and publishes reject with UNAVAILABLE, the site clock is the wall clock',
)
// shutdown-steps.test.ts
it('closes the app, then redis, then the pool', async () => {
  // jalankan steps berurutan dengan objek palsu -> calls === ["app.close", "live.close", "db.destroy"]
  expect(steps.map((s) => s.failure)).toEqual([
    'in-flight requests did not finish in time',
    'closing Redis failed',
    'closing the database pool failed',
  ])
})
// api-health.int.test.ts (slot 8)
it('answers 200 with db and redis ok and no caching', async () => {
  expect(res.json()).toEqual({ status: 'ok', db: 'ok', redis: 'ok', release: t.config.release })
  expect(res.headers['cache-control']).toBe('no-store')
})
it('is 503 UNAVAILABLE when the app runs without redis') // buildApp tanpa live (offline) + pool asli
it('is 503 UNAVAILABLE when the database does not answer') // DummyDriver yang gagal (salin dari app.int.test.ts) + t.live
it('answers HEAD and never resolves a session') // resolver penghitung -> 0 panggilan
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project api src/realtime/live-deps.test.ts src/shutdown-steps.test.ts` lalu `fnm exec --using=26.12.1 make test-int-file FILE=apps/api/src/http/api-health.int.test.ts`. Expected: FAIL (modul dan route belum ada).

- [ ] **Step 3: Implementasi**

- Cek dulu `packages/core/src/config/project-schema.ts`: `REDIS_URL`, `APP_PUBLIC_ORIGIN`, `SESSION_TTL_HOURS`, `TABLET_SESSION_TTL_HOURS` harus punya default (`redis://127.0.0.1:6381`, `http://localhost:3000`, 12, 14). Kalau belum, tambahkan default itu di tugas ini: `buildOpenApiDocument` milik template memanggil `loadConfig` cuma dengan `APP_ENV` + URL database.
- `createLiveDeps`: URL dari `config.REDIS_URL`, `redisDb` mengganti path (`/14`); `createRedis(url, { name: "api", logger })`; `bus = createBus(redis)`; `siteClock = input.siteClock ?? createSiteClock({ redis, clock, refreshMs: SITE_CLOCK_REFRESH_MS = 1000 })`, `start()` ditunggu maks `SITE_CLOCK_START_TIMEOUT_MS = 3000` (lewat: warn, api tetap jalan dengan jam sistem, D15); `hub = createSseHub({ bus, logger, clock, sessionsAlive })`; `close` = `siteClock.stop()`, `hub.close()`, `bus.close()`, `redis.quit()`. Offline: `unavailableLiveReader()`, publisher yang reject `UNAVAILABLE`, `unavailableBus()`, `wallSiteClock(clock)`.
- `app.ts`: `const live = deps.live ?? offlineLiveDeps({ clock, logger })`; `app.addHook("preClose", () => live.hub.close())` (stream SSE tidak menahan `app.close()`); `fmsRoutes(app, { config, logger, db, clock, live, siteData: loadSiteData(), sessionStore: createSessionStore(db) })` setelah `healthRoutes`.
- `api-health.routes.ts`: port `perspective-fms/apps/web/src/app/api/health/route.ts:7-26`; probe `SELECT 1` dan `reader.ping()` paralel dengan `withTimeout` (`apps/api/src/plugins/timeout.ts`); gagal = log `warn { db, redis }` lalu `AppError("UNAVAILABLE")` (PROD-1: satu bentuk error, siapa yang mati ada di log). `ts` lama dibuang, diganti `release`.
- `main.ts`: config, logger, pool, `sessionStore = createSessionStore(db)`, `live = await createLiveDeps({ config, logger, clock: systemClock, sessionsAlive: (ids) => sessionStore.activeIds(ids, systemClock.now()) })`, `sessions = cookieSessionResolver({ store: sessionStore, clock: systemClock })` (selalu; `AUTH_DEV_SESSIONS=true` cuma memberi warn "AUTH_DEV_SESSIONS is ignored: sign in through POST /api/auth/login"), `buildApp({ ..., live })`, `installShutdownSteps(process, { steps: shutdownSteps({ app, live, db, graceMs: 10_000 }), logger, exit })` (core; `installShutdown` template cuma tahu app + db), lalu `listen`.
- `fms-test-app.ts`: `config = { ...loadProcessConfig(), ...options.config }`; pool; `trx = await pool.startTransaction().execute()`; `fixture = await insertFixtures(trx, slot)`; `store = createSessionStore(trx)`; `live = await createLiveDeps({ ..., clock: systemClock, sessionsAlive: (ids) => store.activeIds(ids, systemClock.now()), siteClock: options.siteTime ? wallSiteClock(fixedClock(options.siteTime)) : undefined, redisDb })`; `app = await buildApp({ config, logger senyap, db: trx, clock: systemClock, sessions: cookieSessionResolver({ store, clock: systemClock }), live })`; `redis` mentah (`createRedis`, name `test`) untuk menulis `live:*` dan publish mentah; `close` = `app.close()`, `live.close()`, `redis.quit()`, `trx.rollback()`, `pool.destroy()`. `cookieFor` memakai `newSessionToken` + `store.create` (tanpa bcrypt, cepat), default tenant = `fixture.siteCode`, kedaluwarsa default 12 jam.
- `redis-probe.ts`: koneksi subscriber sendiri untuk `listen`; `lastOpsId` = `XREVRANGE evt:ops + - COUNT 1` (`0-0` kalau kosong); `opsAfter` = `XRANGE evt:ops (<id> +` lalu parse field `d`.
- `project.mk`: `api-dev: infra-up` (api butuh Redis sejak fase ini).

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: perintah langkah 2, lalu `fnm exec --using=26.12.1 make api-docs`, `fnm exec --using=26.12.1 make check` (termasuk `openapi-document.test.ts` dalam mode offline), `fnm exec --using=26.12.1 make test-integration`. Expected: PASS.

- [ ] **Step 5: Cek manual**

Run satu per satu: `fnm exec --using=26.12.1 make infra-up`, `fnm exec --using=26.12.1 make api-dev` (terminal lain), `curl -s http://127.0.0.1:4000/api/health`, `docker compose stop redis`, `curl -s -i http://127.0.0.1:4000/api/health`, `fnm exec --using=26.12.1 make infra-up`, `curl -s http://127.0.0.1:4000/api/health`.
Expected: `{"status":"ok","db":"ok","redis":"ok",...}`; saat Redis mati `503` dengan `"code":"UNAVAILABLE"` dalam sekitar 1,5 detik; setelah Redis naik lagi `ok` (ioredis menyambung ulang).

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/realtime/live-deps.ts apps/api/src/realtime/live-deps.test.ts apps/api/src/fms-routes.ts apps/api/src/shutdown-steps.ts apps/api/src/shutdown-steps.test.ts apps/api/src/http/api-health.routes.ts apps/api/src/http/api-health.int.test.ts apps/api/src/fms-testing apps/api/src/app.ts apps/api/src/main.ts project.mk packages/contracts/src packages/contracts/openapi.json postman/collections
git commit -m "feat(api): wire redis, the site clock and the sse hub, and add /api/health"
```

### Task 6: Modul `auth` control room: login, logout, me

**Files:**
- Create: `apps/api/src/auth/passwords.ts`, `apps/api/src/auth/attempt-limiter.ts`
- Create: `apps/api/src/modules/auth/auth.routes.ts`, `auth.controller.ts`, `auth.service.ts`, `auth.repository.ts`, `auth.constants.ts`
- Create: `packages/contracts/src/auth.ts`; Modify: `packages/contracts/src/index.ts`, `packages/contracts/package.json` (`@be-fms/site-data` untuk `ROLES`)
- Modify: `apps/api/src/realtime/live-deps.ts` (`limiter`; offline = tidak pernah mengunci), `apps/api/src/fms-routes.ts`, `apps/api/package.json` (`bcryptjs`)
- Test: `apps/api/src/auth/passwords.test.ts`, `apps/api/src/auth/attempt-limiter.test.ts`, `apps/api/src/modules/auth/auth.service.test.ts`, `auth.int.test.ts` (slot 2, 3), `auth-lockout.int.test.ts` (slot 4, 5), `auth.idor.int.test.ts` (slot 6)

**Interfaces:**
- Consumes: tugas 1, 2, 5; `writeAudit`, `withTransaction` (core); config `SESSION_TTL_HOURS`, `TRUST_PROXY`.
- Produces:
  - `BCRYPT_COST = 12`, `hashSecret(plain): Promise<string>`, `verifySecret(plain, hash: string | null): Promise<boolean>` (null = bandingkan dengan hash dummy cost 12; hash rusak = false, tidak melempar), `needsRehash(hash): boolean` (`getRounds < 12`), `dummyHash(): Promise<string>` (dihitung sekali).
  - `AttemptLimiter = { check(keys: readonly LimitKey[]): Promise<{ locked: boolean; retryAfterS: number }>; fail(keys: readonly LimitKey[], windowS: number): Promise<void>; clear(keys: readonly LimitKey[]): Promise<void> }`, `LimitKey = { key: string; max: number }`, `createAttemptLimiter({ redis: Pick<Redis, "get" | "ttl" | "incr" | "expire" | "del">; logger })`, `openAttemptLimiter()`.
  - Kontrak: `loginBodySchema` `{ username: trim 1..64, password: 1..128 }`, `sessionInfoSchema` `{ user: { id, name, role: z.enum(ROLES) }, access: string[], permissions: string[], expiresAt: iso }`, `loggedOutSchema` `{ loggedOut: true }`.
  - Route: `POST /api/auth/login` (publik `LOGIN_RATE_LIMIT = { max: 60, timeWindowMs: 60_000 }`, `skipSession`) 200 `SessionInfo` + cookie `fms_session` `Max-Age = SESSION_TTL_HOURS * 3600`; `POST /api/auth/logout` (publik 120 per 60 detik) 200 `{ loggedOut: true }` + cookie dihapus; `GET /api/auth/me` (`session:read`) 200 `SessionInfo`. Tanpa `redirectTo`: `fe-fms` menghitung halaman awal dari `access`.
  - Konstanta: `LOGIN_WINDOW_S = 300`, `LOGIN_MAX_FAILURES_PER_USER = 20`, `LOGIN_MAX_FAILURES_PER_USER_IP = 8`; audit `auth.login`, `auth.login_failed`, `auth.logout`, target `app_user`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// passwords.test.ts
it('hashes with cost 12 and verifies')
it('checks a missing hash against a cost-12 dummy and returns false')
it('returns false for a malformed hash')
it('needs a rehash below cost 12')
// attempt-limiter.test.ts (redis palsu dengan TTL)
it('locks after max failures with the remaining TTL as retryAfterS')
it('sets the window only on the first failure')
it('clear unlocks')
it('fails open with a warning when redis is down')
// auth.service.test.ts (fake: repository, store, limiter, passwords, audit, clock fixedClock("2026-11-05T00:00:00Z"))
it('checks an unknown user against the dummy hash and fails like a wrong password') // verify("demo1234", null); INVALID_CREDENTIALS; fail([{ key: "rl:login:ghost", max: 20 }, { key: "rl:login:ghost:10.0.0.1", max: 8 }], 300); audit reason "unknown_user"
it('refuses a locked user with LOGIN_LOCKED before any password check') // RetryAfterError retryAfterS 120, verify tidak dipanggil
it('lowercases the username')
it('refuses an inactive user with reason inactive')
it('success clears the counters, stores a 12 h session and audits the login') // expiresAt 2026-11-05T12:00:00.000Z, maxAgeS 43200, token 43 karakter
it('replaces a cost-10 hash with a cost-12 hash on success')
it('logout revokes the current session and audits it; without a session it does nothing')
// auth.int.test.ts (slot 2; app kedua slot 3 dengan config { APP_ENV: "staging" })
it('login sets fms_session and me returns the user', async () => {
  expect(cookie).toMatchObject({
    name: 'fms_session',
    maxAge: 43_200,
    path: '/',
    httpOnly: true,
    sameSite: 'Lax',
  })
  expect(cookie.value).toMatch(/^[A-Za-z0-9_-]{43}$/)
  expect(cookie.secure).toBeFalsy()
  expect(sessionInfoSchema.parse(me.json())).toMatchObject({
    user: { id: fx.users.safety, role: 'safety' },
    access: roleAccess('safety'),
    permissions: ROLE_PERMISSIONS.safety,
  })
})
it('wrong password and unknown user are 401 INVALID_CREDENTIALS with an audit row and no cookie')
it('logout revokes the session and clears the cookie, twice in a row') // me lama -> 401; logout tanpa cookie -> 200
it('expired and revoked sessions are 401') // cookieFor({ ..., expiresInMs: -1000 }), revoke
it('rejects a POST from another site before the password check') // origin evil -> 403 ORIGIN_REJECTED, counter tetap null
it('signs in with an old cost-10 hash and upgrades it to cost 12') // getRounds(password_hash) === 12
it('refuses an inactive user')
it('sets Secure outside local and test') // app slot 3
// auth-lockout.int.test.ts (slot 4; app kedua slot 5 dengan config { TRUST_PROXY: 1 })
it('locks the user for one IP after 8 failures, even with the right password') // ke-9 -> 429 LOGIN_LOCKED, retry-after 1..300; del kunci -> 200
it('locks the username after 20 failures across IPs') // remoteAddress bergilir, maks 7 per IP
it('clears the counters after a success')
it('keys the lockout by the forwarded client behind one proxy') // 8 gagal dari x-forwarded-for 203.0.113.5; 203.0.113.6 benar -> 200; .5 benar -> 429
// auth.idor.int.test.ts (slot 6)
it('a tablet cookie cannot read /api/auth/me')
it("logout revokes only the caller's session")
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project api src/auth src/modules/auth` lalu `fnm exec --using=26.12.1 make test-int-file FILE=apps/api/src/modules/auth/auth.int.test.ts`. Expected: FAIL (modul belum ada).

- [ ] **Step 3: Implementasi**

Port `perspective-fms/apps/web/src/server/modules/auth/auth.service.ts:10-76`, `auth.controller.ts:10-43`, `auth.repository.ts:14-25`, `auth.schema.ts:3-6`. Yang berubah:
- `fnm exec --using=26.12.1 pnpm --dir apps/api add bcryptjs`.
- Urutan login: lowercase, `limiter.check` (terkunci = `RetryAfterError("LOGIN_LOCKED", ..., retryAfterS)`), cari user, `verifySecret(password, user?.passwordHash ?? null)`, gagal = `limiter.fail` + audit `auth.login_failed` di transaksi sendiri (`data: { ip, reason }`, `reason` = `unknown_user`, `bad_password`, `inactive`) + `INVALID_CREDENTIALS`. Sukses: hash baru dihitung di luar transaksi kalau `needsRehash`; satu transaksi insert session + update `password_hash` + audit `auth.login` `{ ip }`; lalu `limiter.clear`. Counter cuma menghitung gagal (dulu INCR sebelum cek; hasil sama untuk percobaan gagal). Redis mati: limiter terbuka + warn (perilaku lama `auth.service.ts:28-31`).
- IP = `request.ip` (Fastify menghormati `TRUST_PROXY`); dulu `'direct'` atau entri XFF paling kanan.
- Login, logout: `tenantId` = kode site; `expiresAt` = `clock.now() + SESSION_TTL_HOURS` (systemClock, D15). Logout publik: kalau `request.session` control ada, revoke + audit; cookie selalu dihapus (Review Focus master plan 2).
- `me` tanpa query: dari `ControlSession` (`access = roleAccess(role)`, admin `["*"]`).
- Minta agen `security-reviewer` membaca diff tugas 1, 2, dan 6 sebelum commit; temuan high/critical diperbaiki dulu.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: perintah langkah 2 untuk tiga file int, lalu `fnm exec --using=26.12.1 make api-docs`, `fnm exec --using=26.12.1 make check`, `fnm exec --using=26.12.1 make test-integration`. Expected: PASS.

- [ ] **Step 5: Cek manual** (dev DB sudah di-seed P1, `make api-dev` jalan)

Run satu per satu: `curl -s -i -c <scratchpad>/p3.jar -H "content-type: application/json" -H "origin: http://localhost:3000" -d '{"username":"dispatcher","password":"demo1234"}' http://127.0.0.1:4000/api/auth/login`, `curl -s -b <scratchpad>/p3.jar http://127.0.0.1:4000/api/auth/me`, `curl -s -i -b <scratchpad>/p3.jar -X POST -H "origin: http://localhost:3000" http://127.0.0.1:4000/api/auth/logout`, `curl -s -i -b <scratchpad>/p3.jar http://127.0.0.1:4000/api/auth/me`.
Expected: login 200 + `Set-Cookie: fms_session=...; Max-Age=43200; Path=/; HttpOnly; SameSite=Lax`; me 200 role `dispatcher`; logout 200; me terakhir 401 `UNAUTHENTICATED`. Cookie jar berisi kredensial lokal: jangan ditempel ke chat.

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/auth apps/api/src/modules/auth apps/api/src/realtime/live-deps.ts apps/api/src/fms-routes.ts apps/api/package.json pnpm-lock.yaml packages/contracts packages/contracts/openapi.json postman/collections
git commit -m "feat(auth): add control room login, logout and me with lockout and audit"
```

### Task 7: Route stream SSE dan kontrak event

**Files:**
- Create: `packages/contracts/src/stream.ts`; Modify: `packages/contracts/src/index.ts`
- Create: `apps/api/src/realtime/snapshots.ts`, `apps/api/src/realtime/stream.routes.ts`, `apps/api/src/fms-testing/stream-client.ts`
- Modify: `apps/api/src/fms-routes.ts`, `apps/api/src/openapi-document.test.ts` (milik proyek)
- Test: `packages/contracts/src/stream.test.ts`, `apps/api/src/realtime/stream.int.test.ts` (slot 7, `redisDb: 14`)

**Interfaces:**
- Consumes: `uiEventSchema`, `tabletEventSchema`, `unitLiveSchema`, `kpiShiftSchema` (P1 `live.ts`); `createSseHub`, `filterForRole`, `filterForTablet` (tugas 3); `LiveReader`, `siteClock` (tugas 4, 5); `controlSessionOf`, `tabletSessionOf` (tugas 2).
- Produces:
  - `SSE_CONTENT_TYPE = "text/event-stream"`, `snapshotEventSchema` `{ type: "snapshot", data: { units: UnitLive[], kpi: KpiShift | null } }`, `controlStreamEventSchema = z.union([snapshotEventSchema, uiEventSchema])`, `tabletStreamEventSchema = z.union([snapshotEventSchema, tabletEventSchema])`, tipe `ControlStreamEvent`, `TabletStreamEvent`.
  - `GET /api/stream` (`live:read`): channel `[ui:events]`, snapshot `{ units: live:snapshot, kpi: live:kpi:shift }` lalu `clock` dari `siteClock.state()`, filter `filterForRole(event, role)`, ditutup di `expiresAt` session.
  - `GET /api/tablet/stream` (`tablet:use`): channel `[ui:events, ui:unit:{unitId}]`, snapshot `kpi: null` + `clock`, filter `filterForTablet(unitId)`.
  - OpenAPI dua route itu: `response: { 200: { description, content: { "text/event-stream": { schema } } } }` (bentuk yang dikenali `fastify-type-provider-zod` 7.0.0 `isContentTypeResponse` dan `@fastify/swagger`), `exposeHeadRoute: false`. `fe-fms` mengambil tipe event dari `paths["/api/stream"]["get"]["responses"][200]["content"]["text/event-stream"]`.
  - `openStream(url: string, cookie: string): Promise<StreamReader>` (`node:http`, bukan `fetch`, karena lint melarang `fetch` di file api non-tes), `StreamReader = { status: number; headers; next(predicate: (f: SseFrame) => boolean, timeoutMs?: number): Promise<SseFrame>; ended(timeoutMs?: number): Promise<void>; close(): void }`, `SseFrame = { kind: "retry" | "data" | "comment"; text: string; json?: unknown }`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// stream.test.ts
it('parses a snapshot frame and every ui event type, and rejects an unknown type')
// openapi-document.test.ts (tambahan)
it('documents both streams as text/event-stream with the event union', async () => {
  const doc = await buildOpenApiDocument()
  for (const path of ['/api/stream', '/api/tablet/stream']) {
    const ok = doc.paths?.[path]?.get?.responses?.['200'] as {
      content?: Record<string, { schema?: unknown }>
    }
    const json = JSON.stringify(ok.content?.['text/event-stream']?.schema)
    expect(json).toContain('"snapshot"')
    expect(json).toContain('"units"')
    expect(ok.content?.['application/json']).toBeUndefined()
  }
})
// stream.int.test.ts (slot 7, redisDb 14, app.listen({ port: 0, host: "127.0.0.1" }))
it('control stream starts with retry, the Redis snapshot and the site clock', async () => {
  // t.redis.set(KEYS.liveSnapshot, JSON.stringify([sampleUnitLive(fx.truck)])); set liveKpiShift
  expect(s.status).toBe(200)
  expect(s.headers['content-type']).toBe('text/event-stream; charset=utf-8')
  expect(s.headers['x-accel-buffering']).toBe('no')
  expect((await s.next(() => true)).text).toBe('retry: 3000')
  expect((await s.next((f) => f.kind === 'data')).json).toMatchObject({
    type: 'snapshot',
    data: { units: [{ id: fx.truck }], kpi: { shiftCode: 'DS' } },
  })
  expect((await s.next((f) => f.kind === 'data')).json).toMatchObject({ type: 'clock' })
})
it('sends an alert only to the targeted roles') // bus.publish alert targetRoles ["safety"] id unik, lalu event clock penanda:
// stream safety dapat alert; stream maintenance dapat penanda tanpa alert
it('a partial alert_updated does not break the stream') // t.redis.publish("ui:events", '{"type":"alert_updated","data":{"id":"x","status":"resolved"}}') lalu penanda -> penanda sampai
it('tablet stream gets its unit channel plus units and clock') // ui:unit:QA-071 sampai; ui:unit:QA-072 dan alert di ui:events tidak
it('is 401 without a cookie or with the other kind of cookie') // inject: /api/stream tanpa cookie, dengan cookie tablet; /api/tablet/stream dengan cookie control
it('closes when the session expires and reconnect is 401') // cookieFor({ role: "dispatcher", expiresInMs: 2000 }) -> ended(4000); buka lagi -> 401
it('delivers a published event in under 200 ms')
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 make test` lalu `fnm exec --using=26.12.1 make test-int-file FILE=apps/api/src/realtime/stream.int.test.ts`. Expected: FAIL (skema dan route belum ada).

- [ ] **Step 3: Implementasi**

Port `perspective-fms/apps/web/src/app/api/stream/route.ts:13-34` dan `app/api/tablet/stream/route.ts:15-38`. Yang berubah: auth lewat policy (dulu `requireUser`/`requireTablet` saat connect saja, sekarang juga ditutup di `expiresAt` dan dicek ulang tiap 60 detik oleh hub); kanal unit lewat langganan per channel (dulu `PSUBSCRIBE ui:unit:*`); frame `clock` selalu dikirim dari `siteClock.state()` (dulu cuma kalau `sim:clock` ada; tanpa simulator jam site = jam sistem, D15). Snapshot dibangun di `snapshots.ts` (`controlSnapshot(live)`, `tabletSnapshot(live)`, `clockFrame(state)`).

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: perintah langkah 2, lalu `fnm exec --using=26.12.1 make api-docs` dan `fnm exec --using=26.12.1 make check`. Expected: PASS.

- [ ] **Step 5: Cek manual** (butuh worker + simulator P2)

Run satu per satu: `fnm exec --using=26.12.1 make dev-fms`, login seperti tugas 6 langkah 5, `curl -s -N -b <scratchpad>/p3.jar http://127.0.0.1:4000/api/stream`.
Expected: `retry: 3000`, `data: {"type":"snapshot","data":{"units":[` 38 unit, `"kpi":{...}`, `data: {"type":"clock",...}`, lalu `data: {"type":"units",...}` sekitar sekali per detik dan `: ping` tiap 15 detik. Hentikan dengan Ctrl+C.

- [ ] **Step 6: Commit**

```bash
git add packages/contracts apps/api/src/realtime apps/api/src/fms-testing/stream-client.ts apps/api/src/fms-routes.ts apps/api/src/openapi-document.test.ts packages/contracts/openapi.json postman/collections
git commit -m "feat(realtime): add the control room and tablet sse streams with typed events"
```

### Task 8: Modul `units`

**Files:**
- Create: `packages/contracts/src/units.ts`; Modify: `packages/contracts/src/index.ts`
- Create: `apps/api/src/auth/site-tenant.ts`
- Create: `apps/api/src/modules/units/units.routes.ts`, `units.controller.ts`, `units.service.ts`, `units.repository.ts`, `units.constants.ts`
- Modify: `apps/api/src/fms-routes.ts`
- Test: `apps/api/src/auth/site-tenant.test.ts`, `units.service.test.ts`, `units.int.test.ts` (slot 9, `siteTime: "2026-11-05T00:30:00Z"`), `units.idor.int.test.ts` (slot 10)

**Interfaces:**
- Consumes: `shiftAt(at)` (`@be-fms/domain`, P1: `{ code, name, shiftDate, start, end }`), `live.siteClock`, `controlSessionOf`.
- Produces:
  - `assertSiteTenant(tenantId: string, siteCode: string): void` (beda = `AppError("NOT_FOUND")`; dipanggil di awal tiap method service FMS; nama P6).
  - Kontrak: `unitIdSchema` (`^[A-Z]{2}-\d{2,3}$`), `unitParamsSchema`, `unitSchema` (field lama `units.repository.ts:4-21`: `id, cls, modelId, brand, model, icon, year, role, fleetId, hasTablet, hasDashcam, payloadSource, crewAId, crewAName, crewBId, crewBName`), `unitListSchema`, `unitShiftStatsSchema` `{ shiftDate, shiftCode, ritase, volume, avgCycleS, avgQueueS, fuelUsedL, overspeed }`, `trackQuerySchema` (`hours` 0,25 sampai 24, default 1), `unitTrackSchema` `{ unitId, from, to, points: { t, lon, lat, spd, hdg }[], events: { ts, kind: "overspeed" | "breakdown" | "cycle", speedKmh: number | null }[] }`.
  - `GET /api/units` (`live:read`), `GET /api/units/{id}` (`live:read`), `GET /api/units/{id}/track` (`playback:read`); `unitsService(deps)` dengan `list`, `shiftStats`, `track`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// site-tenant.test.ts
it('throws NOT_FOUND for another tenant and passes the site')
// units.service.test.ts (repo palsu, wallSiteClock(fixedClock("2026-11-05T00:30:00Z")))
it('asks for the current shift: 2026-11-05 DS from 2026-11-04T22:00Z to 2026-11-05T10:00Z')
it('is NOT_FOUND for an unknown unit or another tenant')
it('tracks the last N site hours') // hours 2 -> from 2026-11-04T22:30:00.000Z, to 2026-11-05T00:30:00.000Z
// units.int.test.ts (slot 9)
it('lists active units with model, fleet and roster names and no simulator data', async () => {
  expect(units.find((u) => u.id === fx.truck)).toMatchObject({
    cls: 'dump_truck',
    modelId: fx.model,
    fleetId: fx.fleet,
    hasTablet: true,
    hasDashcam: true,
    crewAId: fx.operator,
    crewBId: fx.crewB,
  })
  expect(JSON.stringify(units)).not.toMatch(/sim_?profile|pin_?hash/i)
})
it('counts valid cycles of the current shift') // 1 cycle valid (payload 40, total_s 1500) + 1 invalid -> ritase 1, volume 40, avgCycleS 1500
it('is 404 for an unknown unit and 400 for a malformed id') // ZZ-99 -> NOT_FOUND, dt-1 -> VALIDATION
it('returns stored points and events of the last hour without server text') // 3 titik dalam jam terakhir + 1 di luar; overspeed max 61.4 -> { kind: "overspeed", speedKmh: 61.4 }; hours=25 -> 400
// units.idor.int.test.ts (slot 10)
it('another tenant gets 404 on every units route') // cookieFor({ role: "admin", tenantId: "OTHER" })
it('every control role may read units and tracks') // 5 role -> 200
it('a tablet cookie or no cookie is 401')
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project api src/auth/site-tenant.test.ts src/modules/units` lalu `fnm exec --using=26.12.1 make test-int-file FILE=apps/api/src/modules/units/units.int.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implementasi**

Port `perspective-fms/apps/web/src/server/modules/units/units.controller.ts:9-52`, `units.service.ts:6-19`, `units.repository.ts:23-107`. Yang berubah: `siteNow()` jadi `siteClock.now()`; `listUnits` query builder Kysely, statistik + track + event pakai `sql`; event track tanpa `label` (dulu teks "Overspeed 72 km/jam", D9), `speedKmh` = `max_speed_kmh` untuk overspeed, null untuk lain; batas `TRACK_POINT_LIMIT = 20_000`. Daftar unit berupa array (data master kecil, master plan 7.1 langkah 1); track dibatasi jendela 24 jam + 20.000 titik, bukan cursor.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: perintah langkah 2 + file idor, lalu `fnm exec --using=26.12.1 make api-docs` dan `fnm exec --using=26.12.1 make check`. Expected: PASS.

- [ ] **Step 5: Cek manual**

Run: `curl -s -b <scratchpad>/p3.jar http://127.0.0.1:4000/api/units` lalu `curl -s -b <scratchpad>/p3.jar "http://127.0.0.1:4000/api/units/DT-101/track?hours=1"`.
Expected: 38 unit; track berisi titik tiap sekitar 5 detik dari worker.

- [ ] **Step 6: Commit**

```bash
git add packages/contracts apps/api/src/auth/site-tenant.ts apps/api/src/auth/site-tenant.test.ts apps/api/src/modules/units apps/api/src/fms-routes.ts packages/contracts/openapi.json postman/collections
git commit -m "feat(units): port the units list, shift stats and track"
```

### Task 9: Buang modul contoh `orders`

**Files:** sesuai `.claude/skills/remove-example/SKILL.md` langkah 2 sampai 9, ditambah:
- Modify: `docs/CODING-STANDARD.md`, `.claude/rules/api.md`, `CLAUDE.md` bagian 7, `.claude/README.md` (milik template; skill ini sendiri menyuruh mengubahnya, dicatat di `docs/TODO.md` "move to template")
- Modify: `apps/api/src/openapi-document.test.ts`, `postman/environments/local.yaml`, `README.md`, `db/README.md`, `docs/api.md`, `tests/load/README.md`
- Create: `db/migrations/<timestamp>_drop_orders.sql`

**Interfaces:**
- Consumes: modul `units` (tugas 8) sebagai modul acuan baru.
- Produces: `apps/api/src/modules/units/` = modul acuan di docs; tabel `orders` hilang dari `schema.gen.ts`.

- [ ] **Step 1: Tulis tes yang gagal**

`openapi-document.test.ts`: ganti dua tes orders dengan:

```ts
it('documents the fms routes without test routes or a database') // paths memuat "/health", "/api/health", "/api/auth/login", "/api/units", "/api/units/{id}"; tanpa "/__test" dan "/orders"
it('describes the login body') // paths["/api/auth/login"].post punya requestBody
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project api src/openapi-document.test.ts` Expected: FAIL (`/orders` masih ada).

- [ ] **Step 3: Implementasi**

Ikuti skill langkah 2 sampai 9. Langkah 1 skill (branch `chore/remove-example`) diganti satu commit di branch fase; permintaan Abel lewat master plan. Pengganti kutipan:
- `docs/CODING-STANDARD.md`: SEC-1 ke `apps/api/src/modules/units/units.int.test.ts`, SEC-2 ke `apps/api/src/modules/units/units.idor.int.test.ts`, DATA-3 ke `packages/core/src/idempotency/idempotency.int.test.ts`, DATA-4 ke `packages/core/src/money.test.ts`, DATA-8 ke `apps/api/src/modules/auth/auth.service.ts`, SCALE-3 ke `apps/api/src/pagination.test.ts`, EFF-1 ke `sessions_tablet_open_idx` di migrasi `sessions`.
- `.claude/rules/api.md` MAINT-2: "Copy `apps/api/src/modules/units/`, the reference module."
- `postman/environments/local.yaml`: `devUser`, `devTenant`, `devPermissions` jadi `""` (be-fms memakai cookie dari `POST /api/auth/login`).
- Migrasi `drop_orders` (`DROP TABLE orders;`), lalu `make db-migrate`, `make db-types`, `make api-docs`.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: perintah langkah 2, `fnm exec --using=26.12.1 make check`, `fnm exec --using=26.12.1 make test-integration`, `git grep -n -i orders`. Expected: PASS; `git grep` cuma menampilkan baris yang diizinkan skill langkah 8.

- [ ] **Step 5: Commit, lalu cek drift**

```bash
git add -A
git commit -m "chore(api): remove the orders example module"
```

Run: `fnm exec --using=26.12.1 make db-check` Expected: exit 0.

### Task 10: Modul `site` (fleets, geofence, rute) + skill `port-api-module`

**Files:**
- Create: `packages/contracts/src/geo.ts`, `packages/contracts/src/site.ts`; Modify: `packages/contracts/src/index.ts`
- Create: `apps/api/src/modules/site/site.routes.ts`, `site.controller.ts`, `site.service.ts`, `site.repository.ts`, `site.constants.ts`
- Create: `.claude/skills/port-api-module/SKILL.md` (lewat skill `write-skill`)
- Modify: `apps/api/src/fms-routes.ts`
- Test: `site.service.test.ts`, `site.int.test.ts` (slot 11), `site.idor.int.test.ts` (slot 12)

**Interfaces:**
- Consumes: tugas 2, 5, 8.
- Produces:
  - Kontrak: `positionSchema`, `lineStringSchema`, `multiPolygonSchema` (`geo.ts`); `fleetSchema` (field lama `site.repository.ts:4-17`), `fleetListSchema`, `geofenceCollectionSchema` (FeatureCollection, properties `id, name, type, speedLimitKmh, materialCode, loaderUnitId, isActive, source: "editor" | "site", shape: { kind: "polygon" } | { kind: "circle", ... }`), `siteRouteSchema` (field lama `routes.repository.ts:6-21`, `createdAt` ISO, `geometry` LineString atau null), `siteRouteListSchema`.
  - `GET /api/fleets`, `GET /api/site/geofences` (`cache-control: no-store`), `GET /api/site/routes`, semua `live:read`; `siteService(deps)` dengan `fleets`, `geofences`, `routes` (dipakai `GET /api/tablet/geofences` di tugas 14).

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// site.service.test.ts
it('marks editor geofences and defaults the shape to polygon') // props {} -> source "site", shape { kind: "polygon" }
// site.int.test.ts (slot 11)
it('lists fleets with material and dump geofence') // QF11 -> { loaderUnitId: fx.loader, materialUnit: "BCM", isActive: true, haulRouteId: fx.route }
it('serves geofences as an uncached FeatureCollection', async () => {
  expect(res.headers['cache-control']).toBe('no-store')
  expect(fc.features.find((f) => f.id === fx.geofence)).toMatchObject({
    geometry: { type: 'MultiPolygon' },
    properties: { type: 'loading', source: 'site', shape: { kind: 'polygon' } },
  })
})
it('lists routes with geometry, edges and the used flag') // R-Q11-HAUL -> { kind: "haul", edges: [{ edge: "Q11E1", dir: 1 }], geometry: { type: "LineString" }, used: true }
// site.idor.int.test.ts (slot 12)
it('another tenant gets 404 on the three routes')
it('every control role may read them')
it('a tablet cookie is 401')
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 make test-int-file FILE=apps/api/src/modules/site/site.int.test.ts` Expected: FAIL.

- [ ] **Step 3: Implementasi**

Port `perspective-fms/apps/web/src/server/modules/site/site.repository.ts:19-25`, `packages/db/src/repo/site-geo.ts:52-57` + pemetaan properti `modules/geofences/geofences.controller.ts:10-33`, `modules/routes/routes.repository.ts:23-30` (`list`, `used` dari fleet dan `dispatch_order`). Geometri lewat `sql` `ST_AsGeoJSON(geom, 7)::jsonb`. GET di modul `site` (scope P3); tulisan geofence dan rute tetap P6.
Skill `port-api-module` (frontmatter `name`, `description`: "Use when porting one perspective-fms API module to be-fms apps/api/src/modules ..."): resep master plan 7.1 + aturan fase ini (tabel permission, `assertSiteTenant`, slot fixture + `buildFmsTestApp`, `cookieFor`, `make test-int-file`, `make api-docs` lalu commit file hasil generate, cast SQL). Catat di `docs/TODO.md` sebagai calon "move to template" yang umum.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: perintah langkah 2 + file idor, `fnm exec --using=26.12.1 make api-docs`, `fnm exec --using=26.12.1 make check` (termasuk `ai-lint` untuk skill). Expected: PASS.

- [ ] **Step 5: Cek manual**

Run: `curl -s -i -b <scratchpad>/p3.jar http://127.0.0.1:4000/api/site/geofences` Expected: `cache-control: no-store`, 31 feature dari seed.

- [ ] **Step 6: Commit**

```bash
git add packages/contracts apps/api/src/modules/site apps/api/src/fms-routes.ts .claude/skills/port-api-module docs/TODO.md packages/contracts/openapi.json postman/collections
git commit -m "feat(site): port fleets, geofences and routes reads"
```

### Task 11: Modul `master` (5 route) dan `settings` (GET)

**Files:**
- Create: `packages/contracts/src/master.ts`, `packages/contracts/src/settings.ts`, `packages/contracts/src/tablet.ts` (baru `P2H_ITEMS` dan `TABLET_STATUS_REASONS`, diperluas tugas 12 dan 14)
- Create: `apps/api/src/modules/master/master.{routes,controller,service,repository,constants}.ts`, `apps/api/src/modules/settings/settings.{routes,controller,service,repository,constants}.ts`
- Modify: `apps/api/src/fms-routes.ts`, `packages/contracts/src/index.ts`
- Test: `master.service.test.ts`, `master.int.test.ts` (slot 13), `master.idor.int.test.ts` (slot 14), `settings.service.test.ts`, `settings.int.test.ts` (slot 15), `settings.idor.int.test.ts` (slot 16)

**Interfaces:**
- Consumes: `loadSiteData()` (quick messages `master/quick-messages.json`, `site.json` rules + targets; kalau P1 belum memuat quick messages, tambahkan loader Zod-nya di `packages/site-data` di tugas ini), `applySettings` + skema override (port P1 dari `packages/shared/src/site-settings.ts`).
- Produces:
  - `P2H_ITEMS = ["ban", "rem", "lampu", "oli", "apar", "sabuk", "klakson", "kaca"]` (dari `tablet.schema.ts:12`), `TABLET_STATUS_REASONS = { standby: ["S01", "S02", "S03", "S05", "S06", "S08", "S09", "S10"], delay: ["D03", "D04", "D05", "D06"] }` (dari `components/tablet/tablet-main.tsx:64` dan `:395`), di `packages/contracts/src/tablet.ts`.
  - `GET /api/master/delay-codes`, `/operators`, `/quick-messages` (`live:read`), `/overview` (`master:read`), `/catalog` (`live:read`): `{ payloadByModel: Record<modelId, Record<materialCode, number>>, loaders: string[], cameras: { id, name, kind, unitId, headingDeg, lon, lat }[], dashcamUnits: string[], tabletStatusReasons, p2hItems }` (D20; sumber: `equipment_model.specs->'payload'`, unit `role = 'loader'`, tabel `camera`, `unit.devices->>'dashcam'`). `quick-messages` mempertahankan kunci file (`operator_to_dispatcher`, `dispatcher_to_operator`, `broadcast`).
  - `masterService(deps)` dengan `delayCodes()`, `delayCodeCategory(code): Promise<string | null>`, `quickMessages()` (dipakai tablet).
  - `GET /api/settings` (`settings:read`): `{ defaults: { rules, targets }, effective: { rules, targets }, overrides, updatedAt, updatedBy }` (field rules yang dipilih `settings.service.ts:24-32`); `settingsService(deps)` dengan `get()` dan `effectiveConfig(): Promise<SiteConfig>` (dihitung tiap panggilan, tanpa cache proses; dipakai P6).

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// master.int.test.ts (slot 13)
it('serves delay codes, operators and quick messages to any role') // { code: "S23", category: "standby" }; operator fx.operator crew "A"; body tanpa /sim_?profile|pin/i; quick operator_to_dispatcher[0] = { code: "Q01", text: "Siap, laksanakan" }
it('overview returns units, operators, roads, geofences and delay codes') // admin 200, geofences[].updatedAt ISO
it('catalog serves the data the old UI hard-coded', async () => {
  expect(c.payloadByModel[fx.model]).toEqual({ [fx.material]: 40 })
  expect(c.loaders).toContain(fx.loader)
  expect(c.dashcamUnits).toContain(fx.truck)
  expect(c.cameras).toContainEqual(expect.objectContaining({ id: fx.camera, kind: 'ptz' }))
  expect(c.p2hItems).toEqual(['ban', 'rem', 'lampu', 'oli', 'apar', 'sabuk', 'klakson', 'kaca'])
  expect(c.tabletStatusReasons.delay).toEqual(['D03', 'D04', 'D05', 'D06'])
})
// master.idor.int.test.ts (slot 14)
it('overview is 403 for safety and 200 for dispatcher, manager, maintenance, admin')
it('the other four routes are 200 for every role')
it('another tenant gets 404')
it('a tablet cookie is 401')
// settings.int.test.ts (slot 15; hapus baris site_setting di dalam transaksi tes dulu)
it('admin reads defaults equal to site.json and no overrides')
it('an override changes effective but not defaults') // ('rules', { overspeed: { tolerance_kmh: 9 } }, 'it15-admin') -> effective 9, updatedBy "it15-admin"
// settings.idor.int.test.ts (slot 16)
it('only admin reads settings') // 4 role lain 403
it('another tenant gets 404')
it('a tablet cookie is 401')
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 make test-int-file FILE=apps/api/src/modules/master/master.int.test.ts` lalu file settings. Expected: FAIL.

- [ ] **Step 3: Implementasi**

Port `perspective-fms/apps/web/src/server/modules/master/master.controller.ts:6-40`, `master.repository.ts:6-77`, `settings.service.ts:21-41`, `settings.repository.ts:5-32` (`load`, `lastUpdate`). Yang berubah: quick messages dari `loadSiteData()` (dulu baca file saat request); `effectiveConfig` tanpa cache 10 detik (SCALE-1, proses api stateless); daftar master berupa array (data kecil).

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: perintah langkah 2 untuk 4 file int, `fnm exec --using=26.12.1 make api-docs`, `fnm exec --using=26.12.1 make check`. Expected: PASS.

- [ ] **Step 5: Cek manual**

Run: `curl -s -b <scratchpad>/p3.jar http://127.0.0.1:4000/api/master/catalog` Expected: payload `HD785-7` `{"OB":40}`, loaders `EX-01` sampai `EX-05`, 6 kamera, dashcam `DT-204` dan `DT-103` (sesuai `units.json`).

- [ ] **Step 6: Commit**

```bash
git add packages/contracts apps/api/src/modules/master apps/api/src/modules/settings apps/api/src/fms-routes.ts packages/site-data packages/contracts/openapi.json postman/collections
git commit -m "feat(master): port master lists, the d20 catalog and the settings read"
```

### Task 12: Tablet: daftar unit dan roster publik, login dan logout PIN

**Files:**
- Modify: `packages/contracts/src/tablet.ts`
- Create: `apps/api/src/modules/tablet/tablet-session.routes.ts`, `tablet-session.controller.ts`, `tablet-session.service.ts`, `tablet.repository.ts`, `tablet.constants.ts`
- Modify: `apps/api/src/fms-routes.ts`
- Test: `tablet-session.service.test.ts`, `tablet-session.int.test.ts` (slot 17, `siteTime: "2026-11-05T00:30:00Z"`)

**Interfaces:**
- Consumes: tugas 2, 4, 5, 6 (`verifySecret`, `hashSecret`, `needsRehash`, `AttemptLimiter`, `RetryAfterError`), `shiftAt`, `site.json > shifts[].crew`; config `TABLET_SESSION_TTL_HOURS`.
- Produces:
  - Kontrak: `operatorIdSchema` (`^(OPR-\d{4}|STF-\d{2})$`), `tabletUnitSchema` `{ id, cls, model, fleetId }`, `rosterQuerySchema` `{ unit }`, `rosterSchema` `{ shiftCode, shiftName, crew, operators: { id, name, isRoster }[] }`, `tabletLoginBodySchema` `{ unitId, operatorId, pin: ^\d{4,6}$ }`, `tabletLoginResultSchema` `{ unitId, operator: { id, name }, expiresAt }`.
  - `GET /api/tablet/units` dan `GET /api/tablet/roster` (publik `TABLET_PUBLIC_RATE_LIMIT = { max: 300, timeWindowMs: 60_000 }`, `skipSession`); `POST /api/tablet/login` (publik 120 per 60 detik, `skipSession`) + cookie `fms_tablet` `Max-Age = TABLET_SESSION_TTL_HOURS * 3600`; `POST /api/tablet/logout` (publik 120 per 60 detik) 200 `{ loggedOut: true }`.
  - Konstanta: `PIN_WINDOW_S = 300`, `PIN_MAX_FAILURES_PER_OPERATOR = 5`, `PIN_MAX_FAILURES_PER_UNIT = 10`; audit `tablet.login`, `tablet.login_failed`, `tablet.logout`, target `unit`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// tablet-session.service.test.ts (fake)
it('a wrong PIN is INVALID_PIN, counts for the operator and the unit, and is audited')
it('a locked operator or unit gets PIN_LOCKED before any PIN check')
it('success closes open sessions of the unit or operator and opens one at site time') // shift_date 2026-11-05, shift_code DS, login_at 2026-11-05T00:30:00Z, hm dari reader.unit
it(
  'success sends operator_session to evt:ops and tablet attached true to cmd:sim after commit, and only logs a publish failure',
)
it('logout closes the operator session at site time and sends attached false')
// tablet-session.int.test.ts (slot 17)
it('units and roster are public and follow the shift crew') // tanpa cookie; QA-171 ada, QZ-171 tidak; roster crew "A": [OPR-9171 isRoster true, OPR-9172 false]; QZ-171 -> 404; "bad" -> 400
it('login sets fms_tablet and opens an operator session', async () => {
  expect(cookie).toMatchObject({
    name: 'fms_tablet',
    maxAge: 50_400,
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
  })
  // operator_session terbuka: shift_code DS, login_at 2026-11-05T00:30:00.000Z; probe.opsAfter(mark) memuat { type: "operator_session", unitId: fx.truck }
})
it('locks the operator after 5 wrong PINs') // ke-6 dengan PIN benar -> 429 PIN_LOCKED, retry-after 1..300
it('locks the unit after 10 wrong PINs across operators') // 4 + 4 + 2 gagal di 3 operator -> percobaan ke-11 -> 429
it('a second login on the same unit revokes the first session') // GET /api/tablet/stream dengan cookie pertama -> 401
it('logout clears the cookie, closes the operator session and tells the simulator') // probe.listen(["cmd:sim"]) -> { cmd: "tablet", attached: false }
it('checks the Origin like any POST') // origin evil -> 403
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 make test-int-file FILE=apps/api/src/modules/tablet/tablet-session.int.test.ts` Expected: FAIL.

- [ ] **Step 3: Implementasi**

Port `perspective-fms/apps/web/src/server/modules/tablet/tablet.service.ts:49-115` (units, rosterFor, login, logout), `tablet.repository.ts:4-71`, `tablet.schema.ts:4-10`. Yang berubah:
- PIN: limiter per operator dan per unit (dulu tanpa batas); `INVALID_PIN` juga untuk operator nonaktif; PIN cost 10 diganti cost 12 saat login sukses; audit gagal dan sukses (DATA-8).
- Satu transaksi: tutup `operator_session` terbuka milik unit atau operator (`logout_at` = jam site), `revokeTablets` (session tablet lama ikut tidak berlaku), insert `operator_session` (crew dari `site.json > shifts[].crew`, dulu `DS -> A` di kode), insert `sessions` (kedaluwarsa = systemClock + 14 jam), update `pin_hash` kalau perlu, audit. Setelah commit: `runAfterCommit` ops `operator_session` (`sessionId` = uuid) + sim `{ cmd: "tablet", unitId, attached: true }`.
- Respons login `expiresAt` menggantikan `sessionId` lama (id bigint tidak dipakai UI).
- Minta agen `security-reviewer` membaca diff tugas ini sebelum commit.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: perintah langkah 2, `fnm exec --using=26.12.1 make api-docs`, `fnm exec --using=26.12.1 make check`. Expected: PASS.

- [ ] **Step 5: Cek manual**

Run satu per satu: `curl -s http://127.0.0.1:4000/api/tablet/units`, `curl -s "http://127.0.0.1:4000/api/tablet/roster?unit=DT-101"`, `curl -s -i -c <scratchpad>/tab.jar -H "content-type: application/json" -H "origin: http://localhost:3000" -d '{"unitId":"DT-101","operatorId":"OPR-1001","pin":"1234"}' http://127.0.0.1:4000/api/tablet/login`, `curl -s -N -b <scratchpad>/tab.jar http://127.0.0.1:4000/api/tablet/stream`.
Expected: 36 unit bertablet; roster sesuai crew shift sekarang; login 200 + `Set-Cookie: fms_tablet=...; Max-Age=50400`; stream tablet mengirim snapshot, clock, `units`. Operator `OPR-1001` harus ada di roster `DT-101` (cek respons roster; kalau beda, pakai id dari respons itu).

- [ ] **Step 6: Commit**

```bash
git add packages/contracts apps/api/src/modules/tablet apps/api/src/fms-routes.ts packages/contracts/openapi.json postman/collections
git commit -m "feat(tablet): add pairing lists and pin login with lockout"
```

### Task 13: Layanan pendukung tablet: `runIdempotent`, chat, breakdowns, dispatch

**Files:**
- Create: `apps/api/src/http/idempotent.ts`
- Create: `apps/api/src/modules/chat/chat.service.ts`, `chat.repository.ts`, `chat.constants.ts`
- Create: `apps/api/src/modules/breakdowns/breakdowns.service.ts`, `breakdowns.repository.ts`, `breakdowns.constants.ts`
- Create: `apps/api/src/modules/dispatch/dispatch.service.ts`, `dispatch.repository.ts`, `dispatch.constants.ts`
- Create: `packages/contracts/src/chat.ts`, `breakdowns.ts`, `dispatch.ts`; Modify: `packages/contracts/src/index.ts`
- Test: `apps/api/src/http/idempotent.test.ts`, `chat.service.test.ts`, `breakdowns.service.test.ts`, `dispatch.service.test.ts` (route-nya P6; repository diuji lewat route tablet di tugas 14)

**Interfaces:**
- Consumes: `createIdempotencyStore`, `withTransaction`, `forUpdate` (core); `runAfterCommit`, `uiTo`, `LiveReader`, `OpsPublisher` (tugas 4); `assertSiteTenant`.
- Produces (nama dan bentuk P6 tugas 1):
  - `runIdempotent<T>(deps: IdempotentDeps, command: IdempotentCommand<T>): Promise<IdempotentResult<T>>`, `IdempotentCommand<T> = { route: string; tenantId: string; key: string; input: unknown; status: 200 | 201; schema: z.ZodType<T>; write(trx: Transaction<DB>): Promise<{ body: T; effects: AfterCommitEffects }> }`, `IdempotentResult<T> = { status: number; body: T; replayed: boolean }`, `IdempotentDeps = { idempotency: IdempotencyStore; transaction: <R>(fn: (trx: Transaction<DB>) => Promise<R>) => Promise<R>; afterCommit(effects: AfterCommitEffects): Promise<void>; logger: Pick<Logger, "error"> }`, `IDEMPOTENCY_KEY_HEADER = "idempotency-key"`, `IDEMPOTENT_REPLAYED_HEADER = "idempotent-replayed"`, `idempotencyHeadersSchema` (maks 255, tidak kosong, tanpa trim). Scope = `"<route> <tenantId>"`, `route` = `"<METHOD> <path template>"`.
  - Kontrak: `messageSchema` (field lama `chat.repository.ts:5-16`, `id` uuid), `messageReadSchema` `{ kind: "read", conversationId, ids: uuid[], readAt, reader }`, `sendMessageBodySchema` `{ body: trim 1..500, quickCode?: ^[A-Z]{1,2}\d{2}$ | null }`, `readResultSchema` `{ read: number }`; `breakdownSchema` (field lama `breakdowns.repository.ts:4-26`, `id` uuid), `breakdownStatusSchema`, `breakdownCategorySchema` `{ code, name, icon }`; `orderLiteSchema` (kolom `dispatch.repository.ts:66`, `id` uuid), `orderRouteSchema` `{ orderId, routeId, name, destName, geometry }`, `orderAckSchema` `{ id, status: "acknowledged" }`.
  - `chatService(deps)`: `recentMessages(conversationId, limit): Promise<Message[]>` (urut naik), `sendFromOperator(trx, { tenantId, unitId, operatorId, input }): Promise<{ body: Message; effects }>`, `markRead(conversationId, reader: "dispatcher" | "operator"): Promise<{ read: number }>`.
  - `breakdownsService(deps)`: `openForUnit(unitId): Promise<Breakdown | null>`, `categories(): Promise<BreakdownCategory[]>`, `report(trx, { tenantId, actor, source: "dispatcher" | "tablet", operatorId: string | null, input: { unitId, categoryCode, note? }, position: { lon, lat, loc } | null }): Promise<{ body: Breakdown; effects }>`.
  - `dispatchService(deps)`: `openOrdersFor(unitId): Promise<OrderLite[]>`, `activeOrderRoute(unitId): Promise<OrderRoute | null>`, `fleetLoaders(): Promise<Record<string, string>>`, `ackOrder(trx, { tenantId, unitId, operatorId, orderId }): Promise<{ body: OrderAck; effects }>`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// idempotent.test.ts (store palsu seperti tes service orders lama)
it('a new key writes once and completes the key inside the same transaction') // calls ["begin", "write", "complete 201"], afterCommit sekali
it('a replay returns the stored body with replayed true and runs nothing')
it('the same key with another body is IDEMPOTENCY_MISMATCH')
it('a running key is IDEMPOTENCY_IN_PROGRESS')
it('a failed write releases the key and rethrows')
it('a failed release is logged and the first error is rethrown')
// chat.service.test.ts
it('stores an operator message at site time in unit:<id> and targets ui:events and ui:unit:<id>')
it('rejects an unfilled {template} with VALIDATION field body unfilled_template')
it('is NOT_FOUND without the unit conversation')
it(
  'markRead by the operator marks dispatcher messages and publishes one read event; nothing to mark publishes nothing',
)
// breakdowns.service.test.ts
it('an unknown category is VALIDATION field categoryCode unknown')
it('an open breakdown is BREAKDOWN_OPEN_EXISTS after locking the unit row')
it('stores position and site time and returns breakdown_reported plus the sim breakdown command as effects')
// dispatch.service.test.ts
it("an unknown order or another unit's order is NOT_FOUND")
it('an order that is not sent is ORDER_NOT_PENDING')
it('acks a follow_route order with the route edges and execute true') // sim { cmd: "order", fromNode, edges, execute: true }
it('acks standby with status_set standby and the order reason, S06 when missing; resume with operating')
it('a failed XADD rejects with UNAVAILABLE so the key is released')
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project api src/http/idempotent.test.ts src/modules/chat src/modules/breakdowns src/modules/dispatch` Expected: FAIL.

- [ ] **Step 3: Implementasi**

- `idempotent.ts`: alur `be-fms` lama `apps/api/src/modules/orders/orders.service.ts:118-162` (dihapus di tugas 9, lihat git history), dibuat umum.
- Chat: port `perspective-fms/apps/web/src/server/modules/chat/chat.service.ts:19-25`, `56-72`, `93-107`, `chat.repository.ts:32-61`, `68-107`. Yang berubah: insert pesan + update `conversation.last_message_at` dalam transaksi pemanggil; event `message` lewat efek `uiTo(...)`; cek `{` atau `}` di service (dulu refine Zod).
- Breakdowns: port `breakdowns.service.ts:40-80`, `breakdowns.repository.ts:56-92`, `packages/db/src/repo/breakdowns.ts:16-26`. Yang berubah: posisi dibaca sebelum transaksi dan diberikan pemanggil; di transaksi `forUpdate` baris `unit`, cek kategori, cek breakdown terbuka, insert (`reported_at` = siteClock); ops `breakdown_reported` + sim `breakdown` jadi efek setelah commit (gagal = log error, laporan tetap tersimpan, sama dengan lama).
- Dispatch: port `dispatch.service.ts:182-222`, `dispatch.repository.ts:20-32`, `59-88`, `tablet.repository.ts:134-152` (`activeOrderRoute`: jendela 12 jam dari siteClock, dulu `now()` DB). Rute untuk ack dibaca repository dispatch sendiri (`findRouteForOrder`, tabel `route`), tidak lewat modul lain (memutus siklus lama). `ackOrder` tidak menulis DB, jadi XADD `order_acked` (+ `status_set` untuk standby/resume) dan sim `order` `execute: true` dijalankan di dalam `write` (gagal = 503 dan key dilepas), `effects` kosong.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: perintah langkah 2, lalu `fnm exec --using=26.12.1 make check`. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/http/idempotent.ts apps/api/src/http/idempotent.test.ts apps/api/src/modules/chat apps/api/src/modules/breakdowns apps/api/src/modules/dispatch packages/contracts
git commit -m "feat(api): add idempotent writes and the chat, breakdown and dispatch services for tablets"
```

### Task 14: Tablet: state, geofence, status, P2H, breakdown, pesan, read, ack

**Files:**
- Modify: `packages/contracts/src/tablet.ts`
- Create: `apps/api/src/modules/tablet/tablet.routes.ts`, `tablet.controller.ts`, `tablet-state.service.ts`, `tablet-actions.service.ts`
- Modify: `apps/api/src/modules/tablet/tablet.repository.ts`, `tablet.constants.ts`, `apps/api/src/fms-routes.ts`, `apps/api/src/openapi-document.test.ts`
- Test: `tablet-state.service.test.ts`, `tablet-actions.service.test.ts`, `tablet-state.int.test.ts` (slot 18), `tablet-actions.int.test.ts` (slot 19), `tablet.idor.int.test.ts` (slot 20); semua `siteTime: "2026-11-05T00:30:00Z"`

**Interfaces:**
- Consumes: tugas 10 (`siteService.geofences`), 11 (`masterService`, `P2H_ITEMS`, `TABLET_STATUS_REASONS`), 12, 13; `site.json > rules.chat.block_free_text_over_kmh` (5) dan `shifts[].tablet_theme`.
- Produces:
  - Kontrak: `tabletStateSchema` (kunci lama `tablet.service.ts:191-220`: `now, shift { code, name, date, theme }, unit, operator, fleet, live, delayCodes, quickMessages, breakdownCategories, messages, broadcasts, breakdown, rules { chatBlockOverKmh }, orders, orderRoute, loaders`, ditambah `p2hItems` dan `statusReasons`), `TABLET_STATUSES = ["operating", "standby", "delay", "maintenance"]`, `tabletStatusBodySchema` `{ status, reasonCode: ^[SDM]\d{2}$ | null }`, `tabletStatusResultSchema`, `p2hBodySchema` `{ items: z.record(z.enum(P2H_ITEMS), z.boolean()), note?: max 300 }`, `p2hResultSchema` `{ ok, failed }`, `tabletBreakdownBodySchema` `{ categoryCode: ^B\d{2}$, note?: max 500 }`, `tabletOrderParamsSchema` `{ id: uuid }`.
  - Route (semua `tablet:use`): `GET /api/tablet/state`, `GET /api/tablet/geofences` (sama dengan `/api/site/geofences`, `no-store`), `POST /api/tablet/status`, `POST /api/tablet/p2h`, `POST /api/tablet/breakdown` (201, `Idempotency-Key` wajib), `POST /api/tablet/messages` (201, key wajib), `POST /api/tablet/messages/read`, `POST /api/tablet/orders/{id}/ack` (key wajib). Replay = header `idempotent-replayed: true`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// tablet-actions.service.test.ts
it('standby without a reason is VALIDATION field reasonCode required')
it('a reason of another category is reason_mismatch, an unknown code is unknown')
it('an open breakdown blocks a status change with UNIT_IN_BREAKDOWN')
it('free text above 5 km/h is FREE_TEXT_WHILE_MOVING; a quick code passes')
it('a P2H with every item ok saves it at site time and sets operating; a failed item only saves')
// tablet-state.int.test.ts (slot 18)
it('state carries everything the tablet screen needs and no simulator data', async () => {
  expect(s).toMatchObject({
    now: '2026-11-05T00:30:00.000Z',
    shift: { code: 'DS', date: '2026-11-05', theme: 'light' },
    unit: { id: fx.truck },
    rules: { chatBlockOverKmh: 5 },
    loaders: { [fx.fleet]: fx.loader },
    breakdown: null,
    orderRoute: null,
    p2hItems: P2H_ITEMS,
  })
  expect(s.quickMessages).toHaveLength(9)
  expect(JSON.stringify(s)).not.toMatch(/sim_?profile|pin_?hash/i)
})
it('state lists messages oldest first and broadcasts of the fleet')
it('state shows sent orders and the route of the last acknowledged follow_route order') // acknowledged_at 1 jam lalu -> orderRoute.geometry LineString
it('geofences are an uncached FeatureCollection')
// tablet-actions.int.test.ts (slot 19; t.redis.set(KEYS.liveUnit(fx.truck), sampleUnitLive(fx.truck, { spd: 20, lon, lat, loc }))
it('status standby with a standby code sends status_set from the tablet and set_status to the simulator')
it('rejects standby without a reason, a mismatched reason and offline')
it('P2H ok sets operating; a failed item reports it')
it('reports a breakdown with the live position and replays the same key without a second row') // 201, lalu 201 + idempotent-replayed: true, satu baris
it('two reports at once make one breakdown') // Promise.all dua key beda -> [201, 409 BREAKDOWN_OPEN_EXISTS]
it('blocks free text while moving and accepts a quick message') // spd 20: body bebas -> 409, quickCode Q02 -> 201; probe.heard ui:unit:QA-191 type message
it('marks dispatcher messages read once') // { read: 1 } lalu { read: 0 }
it('acks a standby order once') // 200 { status: "acknowledged" }; ops order_acked + status_set reason dari order; key sama -> replay
it('acks a follow_route order with the route edges')
it('refuses an acknowledged order with ORDER_NOT_PENDING')
it('requires an Idempotency-Key on breakdown, messages and ack')
// tablet.idor.int.test.ts (slot 20)
it("acking another unit's order is 404")
it('a control-room cookie or no cookie is 401 on every tablet route')
it('a body that names another unit is 400') // strict schema, kunci unitId ditolak
it("a revoked tablet session is 401; another tenant's tablet session gets 404 on state")
// openapi-document.test.ts (tambahan)
it('documents the required Idempotency-Key on the tablet breakdown route')
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 make test-int-file FILE=apps/api/src/modules/tablet/tablet-actions.int.test.ts` Expected: FAIL.

- [ ] **Step 3: Implementasi**

Port `perspective-fms/apps/web/src/server/modules/tablet/tablet.service.ts:117-221`, `tablet.controller.ts:31-61`, `tablet.schema.ts:12-32`, `tablet.repository.ts:73-152`, `app/api/tablet/orders/[id]/ack/route.ts:7-11`, `app/api/tablet/geofences/route.ts:9-27`. Yang berubah:
- Unit dan operator selalu dari session tablet (body strict, tidak bisa menyebut unit lain).
- Status tanpa tulisan DB: `publisher.ops(status_set)` + `publisher.sim(set_status)` langsung (gagal = 503); kategori alasan lewat `masterService.delayCodeCategory`; breakdown terbuka lewat `breakdownsService.openForUnit`.
- P2H: simpan `{ items, note, at, failed }` ke `operator_session.p2h` (id dari session), lalu kalau semua lolos jalankan alur status `operating` (unit breakdown tetap 409 setelah P2H tersimpan, perilaku lama).
- Breakdown, pesan, ack lewat `runIdempotent` (route `POST /api/tablet/breakdown`, `POST /api/tablet/messages`, `POST /api/tablet/orders/:id/ack`). Posisi breakdown dan speed pesan dari `reader.unit` sebelum transaksi; Redis gagal = posisi null / speed 0 dengan warn (laporan tidak ditolak karena Redis).
- `state`: dipecah per bagian (konteks unit + fleet dengan geometri haul/return, live, pesan 50 + broadcast 5, breakdown, order, `orderRoute`, master) supaya tiap fungsi < 50 baris; `breakdownCategories` dari tabel `breakdown_category` (dulu file); `p2hItems` + `statusReasons` dari konstanta kontrak (D20).

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: perintah langkah 2 untuk 3 file int, `fnm exec --using=26.12.1 make api-docs`, `fnm exec --using=26.12.1 make check`, `fnm exec --using=26.12.1 make test-integration`. Expected: PASS.

- [ ] **Step 5: Cek manual** (`make dev-fms` jalan, cookie tablet dari tugas 12)

Run satu per satu: `curl -s -b <scratchpad>/tab.jar http://127.0.0.1:4000/api/tablet/state`, `curl -s -b <scratchpad>/tab.jar -H "content-type: application/json" -H "origin: http://localhost:3000" -d '{"status":"standby","reasonCode":"S01"}' http://127.0.0.1:4000/api/tablet/status`, lalu `curl -s -N -b <scratchpad>/p3.jar http://127.0.0.1:4000/api/stream`.
Expected: state lengkap; status 200; dalam sekitar 2 detik frame `units` menunjukkan `DT-101` dengan `"st":"standby"` (worker memproses `status_set`).

- [ ] **Step 6: Commit**

```bash
git add packages/contracts apps/api/src/modules/tablet apps/api/src/fms-routes.ts apps/api/src/openapi-document.test.ts packages/contracts/openapi.json postman/collections
git commit -m "feat(tablet): port tablet state, status, p2h, breakdown, messages and order ack"
```

### Task 15: Kontrak terbit (S1) dan gerbang fase

**Files:**
- Create: `docs/CONTRACT-LOG.md`
- Modify: `docs/api.md`, `README.md`, `CLAUDE.md` (bagian proyek), `docs/DOCS-MAP.md`, `docs/TODO.md`, `docs/PROGRESS.md`, `db/README.md`
- Modify: file rencana ini (kotak centang)

**Interfaces:**
- Consumes: semua tugas.
- Produces: S1 (master plan 8.3): baris S1 di `docs/CONTRACT-LOG.md`; `fe-fms` menjalankan `make contract-sync` setelah baris itu ada di `dev`.

- [ ] **Step 1: Kontrak final**

Run: `fnm exec --using=26.12.1 make api-docs` lalu `git status --short`. Kalau ada perubahan, commit `chore(contracts): regenerate the api docs`. Lalu `git log -1 --format=%h -- packages/contracts/openapi.json` untuk sha S1.

- [ ] **Step 2: Docs**

- `docs/api.md`: ganti bagian orders/dev session dengan bagian FMS: session dan cookie (`fms_session` 12 jam, `fms_tablet` 14 jam, `HttpOnly`, `SameSite=Lax`, `Secure` di staging/prod, `Path=/`; cookie jenis lain = 401), cek Origin (aturan + `API_CORS_ORIGINS` untuk origin LAN demo), lockout (8/20 per 300 detik login, 5 per operator dan 10 per unit untuk PIN, `Retry-After`), tabel permission (rujuk `apps/api/src/auth/roles.ts`), tabel kode error proyek + kode field + pemetaan kode lama, SSE (frame, header, batas 1 MiB dan 200 event, alasan putus, reconnect -> 401 = ke login), daftar 30 path P3 + permission, `/api/health`, di belakang proxy (`TRUST_PROXY` = jumlah proxy termasuk `fe-fms`; proxy wajib meneruskan `cookie`, `origin`, `sec-fetch-site`, `x-request-id`, menambah `x-forwarded-for`, mengembalikan `set-cookie` dan `retry-after` apa adanya), tes (`buildFmsTestApp`, slot, Redis DB 15/14, `make test-int-file`), Postman (login dulu).
- `README.md`: login demo (`dispatcher` / `demo1234`, operator PIN `1234`), cek cepat curl, `make api-dev` sekarang ikut menyalakan Redis.
- `CLAUDE.md` bagian proyek: letak permission, aturan dua jam, helper tes FMS, skill `port-api-module`.
- `docs/DOCS-MAP.md`: baris `apps/api/src/auth/**`, `apps/api/src/http/**`, `apps/api/src/realtime/**`, `apps/api/src/fms-testing/**` -> `docs/api.md`; `.claude/skills/port-api-module/**` -> `CLAUDE.md`.
- `docs/TODO.md`: "move to template": edit file milik template oleh `remove-example`, pola `live` opsional di `buildApp`, folder helper tes proyek, skill `port-api-module`; utang: job hapus session kedaluwarsa (worker), outbox untuk `breakdown_reported` kalau XADD hilang jadi masalah (D5), `AUTH_DEV_SESSIONS` tidak dipakai be-fms.
- Jalankan agen `docs-sync` (`.claude/agents/docs-sync.md`) dengan daftar dari `git diff --name-only dev...HEAD`; perbaiki temuannya.

- [ ] **Step 3: Contract log**

Isi `docs/CONTRACT-LOG.md` (Write):

```markdown
# Contract log

One line per published contract: `<YYYY-MM-DD> <short-sha> <sync point or module> <path...>`. The fe-fms session runs `make contract-sync` once a new line is on `dev` (master plan 8.3).

<YYYY-MM-DD> <sha langkah 1> S1 <semua path openapi.json yang diawali /api/, urut, dipisah koma>
```

Commit `docs(contract): publish the s1 contract`.

- [ ] **Step 4: Gerbang**

Run satu per satu: `fnm exec --using=26.12.1 make check`, `fnm exec --using=26.12.1 make test-integration`, `fnm exec --using=26.12.1 make coverage`, `fnm exec --using=26.12.1 make db-check`.
Expected: semua exit 0 (`coverage`: tiap `apps/api/src/modules/**/*.service.ts` minimal 80% lines dan 75% branches).

- [ ] **Step 5: Cek manual gerbang** (`make dev-fms` jalan, master plan 8.1 "SSE kirim snapshot + event simulator")

Ulangi tugas 6 langkah 5, tugas 7 langkah 5, tugas 12 langkah 5, tugas 14 langkah 5. Expected: sama dengan tugas itu.

- [ ] **Step 6: Progress, commit, merge**

`docs/PROGRESS.md`: entri P3 (format template, isi tabel tes dari langkah 4, bagian "Decisions" = daftar Asumsi di bawah). Centang kotak di file rencana ini.

```bash
git add -A
git commit -m "docs: describe the p3 api core, sessions, sse and contract"
git checkout dev
git merge --no-ff feat/p3-api-core -m "chore: merge p3 api core"
```

Laporan akhir ke Abel (format 4 bagian) memuat pesan untuk sesi FE dalam satu blok kode:

```text
S1 terbit di be-fms (baris S1 di ../be-fms/docs/CONTRACT-LOG.md, commit <sha>). Jalankan make contract-sync lalu lanjut tugas P4 yang butuh kontrak. Catatan: login/me balikin { user, access, permissions, expiresAt } (halaman awal dihitung FE dari access), error cuma kode (tabel di ../be-fms/docs/api.md), cookie jenis lain = 401, SSE /api/stream dan /api/tablet/stream dengan tipe event di openapi.json content text/event-stream, POST wajib lewat proxy yang meneruskan origin dan sec-fetch-site.
```

---

## Interface baru untuk master plan

- **6.1 berubah:** `createSseHub(deps)` = `createSseHub({ bus, logger, clock, sessionsAlive })` -> `{ attach(reply, { channels, snapshot, filter, sessionId, closeAt }), close(), clientCount() }`; batas antrian jadi dua: socket > 1 MiB atau > 200 event tertahan selama snapshot (bukan "200 event"). `publishAfterCommit(bus, events, logger)` dapat parameter ketiga. `ROLE_PERMISSIONS` dihitung dari `PERMISSION_GRANTS` (22 permission + `tablet:use`, tabel tugas 1, nama P6).
- **be-fms baru:** `filterForTablet(unitId)`; `LiveDeps`, `createLiveDeps`, `offlineLiveDeps`, `wallSiteClock` (`apps/api/src/realtime/live-deps.ts`); `createLiveReader`, `runAfterCommit`, `AfterCommitEffects`, `uiTo` (`apps/api/src/realtime/`); `createOpsPublisher` (`packages/realtime/src/ops-publisher.ts`); `runIdempotent` + header (`apps/api/src/http/idempotent.ts`); `RetryAfterError`; `ControlSession`, `TabletSession`, `controlSessionOf`, `tabletSessionOf`, `SessionStore`; `assertSiteTenant`; `KEYS.loginUser`, `loginUserIp`, `pinOperator`, `pinUnit`; `FmsDeps`/`fmsRoutes`; helper tes `buildFmsTestApp`, `cookieFor`, `insertFixtures` (slot 1 sampai 20 dipakai P3, P6 slot 21 sampai 89), `probeRedis`, `openStream`, `sampleUnitLive`; kontrak `auth`, `geo`, `units`, `site`, `master`, `settings`, `tablet`, `chat`, `breakdowns`, `dispatch`, `stream`.
- **Butuh dari P1:** default config untuk `REDIS_URL`, `APP_PUBLIC_ORIGIN`, `SESSION_TTL_HOURS`, `TABLET_SESSION_TTL_HOURS` (file template memanggil `loadConfig` tanpa kunci itu); `createBus` mengembalikan juga `close()` dan semua `subscribe` memakai satu koneksi subscriber; `createSiteClock().start()` memasang timer refresh sebelum menunggu bacaan pertama; id di `opsEventSchema`/`simCommandSchema` (`operator_session.sessionId`, `breakdownId`, `orderId`) berupa uuid string (D12); `unitLiveSchema`, `kpiShiftSchema` diekspor dari `live.ts`; seed meng-hash password dan PIN dengan bcryptjs cost 12.
- **Untuk P4/P5:** proxy meneruskan `cookie`, `origin`, `sec-fetch-site`, `x-request-id`, menambah `x-forwarded-for`/`x-forwarded-proto`, dan mengembalikan `set-cookie` + `retry-after` apa adanya; 401 di route tablet = layar PIN, 401 di `/api/auth/me` = halaman login; tablet mengirim `Idempotency-Key` (UUID baru per aksi, sama saat kirim ulang) ke breakdown, pesan, ack; daftar P2H dan alasan status tablet dari `GET /api/tablet/state` (`p2hItems`, `statusReasons`).
- **Untuk P6:** session tablet di route control room = 401 (bukan 403 seperti tes IDOR P6 tertulis); `asRole(role)` P6 = `{ cookie: await t.cookieFor({ kind: "control_room", role }) }`; `breakdownsService.report` dan `dispatchService.ackOrder` menerima `trx` sebagai argumen pertama.
- **Untuk P8:** `TRUST_PROXY` api = jumlah proxy di depannya termasuk `fe-fms` (jalur nginx -> web -> api = 2).

## Asumsi

- `Secure` dari `APP_ENV` (staging/prod), bukan dari protokol request: demo LAN lewat http harus `APP_ENV=local`.
- Rate limit login dan PIN terbuka (fail-open + warn) kalau Redis mati, sama dengan kode lama; lockout = jendela 300 detik dari gagal pertama, cuma percobaan gagal yang dihitung.
- Hash lama cost 10 tetap diterima dan diganti cost 12 saat login sukses pertama; selama belum diganti, waktu respons user lama lebih cepat dari user tidak dikenal (dummy cost 12).
- Tenant = kode site `site.json > site.code`; tabel FMS tanpa kolom tenant, jadi service memanggil `assertSiteTenant` (beda = 404).
- Daftar master (unit, fleet, geofence, rute, kode delay, operator, unit tablet, roster) berupa array, bukan cursor (data kecil, master plan 7.1); track dibatasi 24 jam + 20.000 titik.
- `/api/health` 503 memakai envelope `UNAVAILABLE` (PROD-1); dependency yang mati cuma di log.
- `AUTH_DEV_SESSIONS` tidak dipakai be-fms; Postman memakai cookie login.
- XADD/PUBLISH setelah login, logout, breakdown, dan pesan bersifat best effort (di-log), bukan outbox; status tablet dan ack (tanpa tulisan DB) gagal 503 kalau Redis gagal.
- Frame `clock` saat connect selalu dikirim dari `siteClock.state()`.
- P2H tetap tersimpan walau status `operating` ditolak karena unit breakdown (409), sama dengan lama.
- `filterForRole`: alert tanpa array `targetRoles` cuma ke admin.
- `GET /api/tablet/geofences` = properti yang sama dengan `/api/site/geofences`; kategori breakdown tablet dari tabel DB; quick messages tetap kunci file snake_case; event track tanpa `label`.
- Login tidak lagi mengirim `redirectTo`; login tablet mengirim `expiresAt`, bukan `sessionId`.
- `remove-example` langkah 1 diganti commit di branch fase; edit file milik template yang disuruh skill itu dicatat di `docs/TODO.md`.
