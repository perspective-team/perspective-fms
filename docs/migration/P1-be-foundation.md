# P1: Fondasi backend `be-fms` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `be-fms` punya skema FMS (35 tabel PostGIS, ID UUIDv7), paket `domain`, `site-data`, `db`, `realtime`, kontrak event live, kunci config FMS, dan `make seed` (master + 30 hari histori), semuanya teruji, sehingga P2 (simulator + worker) dan P3 (API) tinggal merakit.

**Architecture:** Enam paket baru di `packages/` dengan arah dependensi satu jalan: `domain` (murni, tanpa IO) di dasar, lalu `site-data`, `contracts`, `db`, `realtime`, dan `seed` paling atas. Skema lama pindah ke lima migrasi dbmate di atas migrasi template dengan ID `uuid DEFAULT uuidv7()` (D12); akses DB cuma lewat Kysely (builder untuk CRUD, tag `sql` untuk query berat dan PostGIS, D11) ditambah helper kecil untuk tipe yang dikembalikan `pg` berbeda dari postgres.js lama. Kode lama dipindah bersama tesnya; file di atas batas lint dipecah setelah tes karakterisasi mengunci perilakunya (resep 7.3).

**Tech Stack:** Node 26.12.1, pnpm 12.15.0, TypeScript 6.0.3, Kysely 0.29.7 + pg 8.23.1 (pg-types 2.2.0), dbmate 2.37.0, PostgreSQL 18 + PostGIS 3.6, ioredis 6.0.0, Zod 4.6.7, @turf/turf 7.4.0, @date-fns/tz 1.5.0, bcryptjs 3.0.3, Vitest 5.0.5.

**Spec:** `00-master-plan.md` bagian 2 (D4, D10 sampai D19), 2.1, 2.2, 4.1, 5, 6.1, 7.3, 8.1; `inventory-backend.md` bagian 3, 6, 7, 8, 12; kode lama `perspective-fms/packages/{domain,shared,db}`, `perspective-fms/infra/db/migrations/`, `perspective-fms/data/`; `perspective-fms/docs/05-data-model.md` bagian 4 (seed histori < 60 detik).

## Global Constraints

Semua baris di `00-master-plan.md` bagian 5 berlaku. Tambahan fase ini:

- Repo kerja `/Users/nexiomacbookpro/Desktop/Tools/Perspective/be-fms` (path di rencana ini relatif ke sini), branch `feat/p1-foundation` dari `dev` setelah P0 di-merge. `perspective-fms` cuma dibaca: "port" artinya salin ke `be-fms` lalu sesuaikan. Satu-satunya file `perspective-fms` yang boleh diubah sesi BE adalah kotak centang di file ini.
- Setiap perintah ditulis dan dijalankan persis `fnm exec --using=26.12.1 <perintah>`, termasuk `git`, `docker`, `cp` dan `diff` (hook husky ikut jalan di Node 26).
- Aturan shell Abel: baca file pakai Read/Grep/Glob; satu perintah sederhana per langkah, tanpa `$(...)`, backtick, `for`/`while`, subshell `( )`; ubah file pakai Edit/Write (pengecualian: `cp` untuk menyalin file data); jangan `rm -rf` (hapus satu file dengan `rm <file>`).
- Paket baru dibuat lewat skill `fms-package` (ditulis di tugas 2): nama `@be-fms/<nama>`, export `workspace-source` seperti `packages/core/package.json`, referensi di `tsconfig.json` root dan di tsconfig paket pemakai, proyek di `vitest.config.ts`, baris `docs/DOCS-MAP.md` ke `docs/fms-packages.md`.
- Versi persis (`saveExact`): `ioredis@6.0.0`, `@turf/turf@7.4.0`, `@date-fns/tz@1.5.0`, `@types/geojson@7946.0.16`, `bcryptjs@3.0.3`, `kysely@0.29.7`, `zod@4.6.7`, `@types/node@26.6.5`, `tsx@4.23.15`. Pasang dengan `fnm exec --using=26.12.1 pnpm --filter <paket> add <dep>@<versi>`; `pnpm-lock.yaml` ikut di-commit, tidak pernah diedit tangan.
- Arah dependensi (tanpa siklus, `tsc -b` menolak referensi melingkar): `domain` -> tidak ada; `site-data` -> domain; `contracts` -> domain; `db` -> core, domain (dev: site-data); `realtime` -> core, domain, contracts; `seed` -> core, db, domain, realtime, site-data.
- Tes integrasi Postgres membungkus tulisan dengan `withRollback` (`@be-fms/core/testing`); ID fixture diawali `T-` supaya tidak bentrok dengan data seed.
- Tes integrasi Redis memakai database logis sendiri: `testRedisUrl(config.REDIS_URL, TEST_REDIS_DB.<paket>)` (realtime 15, seed 14); database 0 milik `make dev`. Pub/sub Redis tidak terpisah per database, jadi tes bus cuma memakai channel unik `test:<newId()>`, tidak pernah `ui:events` atau `cmd:sim`. Tidak ada `FLUSHALL`/`FLUSHDB`.
- Komentar maksimal satu baris, bahasa Inggris (`scripts/check-comments.mjs` menolak komentar banyak baris); JSDoc lama yang panjang jadi satu baris atau hilang. Nama tes bahasa Inggris; nilai assertion tes lama tidak diubah.
- Teks Indonesia yang dihasilkan domain/seed (label lokasi, judul alert, nama shift) tetap Indonesia karena disimpan sebagai data (D18).
- Domain tidak membaca jam: waktu selalu argumen (`at: Date`, epoch ms, `ts` telemetri). Pemakai `Clock` di fase ini cuma seed (`clock.now()` sebagai jangkar histori) dan `createSiteClock`.
- File data `packages/site-data/{master,site}` salinan byte-per-byte `perspective-fms/data`, diabaikan Prettier dan jscpd.
- Tiap tugas: `fnm exec --using=26.12.1 make check` exit 0 sebelum commit.

## Review Focus

1. **Kolom `date` terbaca mundur sehari.** `pg` mengubah `date` jadi `Date` jam 00.00 waktu lokal proses; di MacBook (WIB) `2026-11-05` jadi `2026-11-04T17:00:00.000Z`, jadi laporan per `shift_date` dan target shift bergeser satu hari. Yang diharapkan: semua baca `date` lewat `dateText`, semua filter lewat `dateParam`. Tes: tugas 7 langkah 1.
2. **Batas shift dan hari produksi WITA.** Data tepat 06.00, 18.00, 00.00 WITA, dan Postgres yang `TimeZone`-nya bukan UTC. Yang diharapkan: shift, `shift_date` dan ringkasan harian sama persis. Tes: tugas 2 (batas `shiftAt`, `productionDayStart`, `siteDate`) dan tugas 8 (`SET LOCAL TimeZone = 'Asia/Jakarta'`).
3. **`make seed` diulang di atas data yang sudah ada.** Yang diharapkan: exit 0, jumlah baris master sama, tidak ada baris dobel, total di bawah 60 detik untuk 30 hari. Tes: tugas 13 (seed dua kali dalam satu transaksi), tugas 14 langkah 6 (waktu), tugas 15 langkah 2 (dua kali berturut-turut).
4. **Event live yang tidak lengkap** (bug lama: PATCH overspeed mengirim `alert_updated` cuma `{id, status}`, klien non-admin tidak pernah menerimanya). Yang diharapkan: payload itu ditolak sebelum masuk Redis. Tes: tugas 9 (skema) dan tugas 11 (`bus.publish` melempar).
5. **Simulator mati atau di-pause.** Yang diharapkan: jam site berhenti di `simTime` terakhir (paling jauh `2 x refreshMs x speed` di depannya), tidak terus berlari; tanpa `sim:clock` sama sekali jatuh ke jam sistem. Tes: tugas 12.

---

### Task 1: Kunci config FMS

**Files:**
- Modify: `packages/core/src/config/project-schema.ts` (file config milik proyek, pengecualian di `.template-owned`)
- Modify: `.env.example` (15 baris kunci di akhir)
- Modify: `README.md` (paragraf config di "Quick start")
- Modify: `docs/TODO.md` (bagian "Next")
- Test: `apps/api/src/project-config.test.ts`

**Interfaces:**
- Consumes: P0 `.env.example` (URL DB port 5434), `project.mk` (`REDIS_PORT=6381`).
- Produces: `AppConfig` dari `loadProcessConfig()` dengan kunci di tabel ini (master plan 6.1), dipakai api, worker, simulator, seed.

| Kunci                       | Skema (batas jadi konstanta bernama)                         | Default                 | `.env.example`           |
| --------------------------- | ------------------------------------------------------------ | ----------------------- | ------------------------ |
| `REDIS_URL`                 | `z.url({ protocol: /^rediss?$/ }).optional()`                | tidak ada               | `redis://127.0.0.1:6381` |
| `SESSION_TTL_HOURS`         | `z.coerce.number().int()` 1..24                              | 12                      | 12                       |
| `TABLET_SESSION_TTL_HOURS`  | int 1..24                                                    | 14                      | 14                       |
| `APP_PUBLIC_ORIGIN`         | `z.url({ protocol: /^https?$/ })`                            | `http://localhost:3000` | sama                     |
| `DEMO_PANEL_ENABLED`        | `z.stringbool({ truthy: ["true"], falsy: ["false"] })`       | `false`                 | `true`                   |
| `TELEMETRY_RETENTION_DAYS`  | int 1..90                                                    | 3                       | 3                        |
| `TELEMETRY_SAVE_INTERVAL_S` | int 1..60                                                    | 5                       | 5                        |
| `WORKER_CONSUMER`           | `z.string().regex(/^[a-z0-9-]{1,64}$/)`                      | `worker-1`              | `worker-1`               |
| `SIM_ENABLED`               | stringbool                                                   | `true`                  | `true`                   |
| `SIM_SPEED`                 | `z.coerce.number()` 0.25..60                                 | 1                       | 1                        |
| `SIM_START_TIME`            | `z.union([z.literal(""), z.iso.datetime({ offset: true })])` | `""`                    | kosong                   |
| `SIM_SEED`                  | int                                                          | 42                      | 42                       |
| `SIM_RANDOM_EVENTS`         | stringbool                                                   | `true`                  | `true`                   |
| `SIM_RANDOM_WEATHER`        | stringbool                                                   | `false`                 | `false`                  |
| `SIM_EMIT_INTERVAL_S`       | int 1..10                                                    | 2                       | 2                        |

Keputusan: tidak ada kunci proyek yang wajib. `packages/core/src/config/config.test.ts` (template, tes "parses a minimal local env" dan "prod refuses ...") dan `apps/api/src/openapi-document.ts` (dipakai `make api-docs` di `make check`) mem-parse env yang cuma berisi `APP_ENV` + dua URL DB, jadi kunci wajib langsung mematahkan `make check`. `REDIS_URL` diwajibkan oleh proses pemakainya lewat `requireRedisUrl(config)` (tugas 10, gagal cepat dengan `ConfigError`); kunci lain punya default aman (`DEMO_PANEL_ENABLED` default `false` karena endpoint demo termasuk reset). `HISTORY_DAYS` lama jadi flag seed `--days` (tugas 13). `SESSION_SECRET`, `COOKIE_SECURE`, `FMS_ROOT`, `SITE_CONFIG_PATH`, `APP_URL` tidak dibuat (D4: sesi di DB, `Secure` dari `APP_ENV`; D17: data di paket; `APP_URL` tidak pernah dibaca). Tesnya di `apps/api` karena file baru di `packages/core/**` milik template.

- [x] **Step 0: Prasyarat dan branch**

Run: `fnm exec --using=26.12.1 git log --oneline -3 dev` Expected: ada `chore: merge p0 bootstrap`. Kalau tidak ada, berhenti dan laporkan (P0 belum selesai).
Run: `fnm exec --using=26.12.1 git checkout dev`, lalu `fnm exec --using=26.12.1 git checkout -b feat/p1-foundation`.

- [x] **Step 1: Tulis tes yang gagal**

```ts
const DB = 'postgres://app:pw@localhost:5434/be-fms'
const BASE = { APP_ENV: 'local', DATABASE_URL: DB, MIGRATOR_DATABASE_URL: DB }
it('fills every FMS key from its default', () => {
  const config = loadConfig(BASE)
  expect(config.REDIS_URL).toBeUndefined()
  expect(config).toMatchObject({
    SESSION_TTL_HOURS: 12,
    TABLET_SESSION_TTL_HOURS: 14,
    APP_PUBLIC_ORIGIN: 'http://localhost:3000',
    DEMO_PANEL_ENABLED: false,
    TELEMETRY_RETENTION_DAYS: 3,
    TELEMETRY_SAVE_INTERVAL_S: 5,
    WORKER_CONSUMER: 'worker-1',
    SIM_ENABLED: true,
    SIM_SPEED: 1,
    SIM_START_TIME: '',
    SIM_SEED: 42,
    SIM_RANDOM_EVENTS: true,
    SIM_RANDOM_WEATHER: false,
    SIM_EMIT_INTERVAL_S: 2,
  })
})
it('rejects bad values by key name', () => {
  const bad = [
    ['SIM_SPEED', '0.1'],
    ['SIM_EMIT_INTERVAL_S', '11'],
    ['TELEMETRY_RETENTION_DAYS', '91'],
    ['SESSION_TTL_HOURS', '0'],
    ['REDIS_URL', 'http://127.0.0.1:6381'],
    ['SIM_START_TIME', '2026-11-05T06:00:00'],
    ['DEMO_PANEL_ENABLED', 'yes'],
  ]
  for (const [key, value] of bad) expect(configError({ ...BASE, [key]: value }).keys).toEqual([key])
})
it('prod refuses a placeholder Redis password', () => {
  const prod = {
    APP_ENV: 'prod',
    DATABASE_URL: 'postgres://app:real@db:5432/x',
    MIGRATOR_DATABASE_URL: 'postgres://migrator:real@db:5432/x',
  }
  expect(configError({ ...prod, REDIS_URL: 'redis://:change-me@redis:6379' }).keys).toEqual(['REDIS_URL'])
})
```

`configError` = helper lokal seperti di `packages/core/src/config/config.test.ts:22-30`.

- [x] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project api apps/api/src/project-config.test.ts` Expected: FAIL, kunci FMS `undefined`.

- [x] **Step 3: Implementasi `projectEnvSchema` di `packages/core/src/config/project-schema.ts`**

Isi persis tabel di atas, batas dan default sebagai konstanta bernama (pola `packages/core/src/config/schema.ts:4-6`). `.env.example`: 15 kunci di urutan tabel dengan komentar satu baris di atas `REDIS_URL` (Redis untuk stream telemetri dan event live), `APP_PUBLIC_ORIGIN` (origin browser `fe-fms`), `DEMO_PANEL_ENABLED` (endpoint demo termasuk reset; `false` di luar demo) dan `SIM_START_TIME` (kosong = awal shift berjalan, selain itu ISO dengan offset). README "Quick start": satu paragraf daftar kunci FMS dan bahwa `REDIS_URL` dicek oleh proses yang memakainya. `docs/TODO.md` bagian Next: "Move to template: per-process config schemas (the simulator has no database but `loadProcessConfig()` needs both DB URLs)".

- [x] **Step 4: Jalankan, pastikan lulus**

Run: perintah langkah 2. Expected: PASS (3 tes).
Run: `fnm exec --using=26.12.1 make check-env-example` Expected: `check-env-example: ok (27 keys)`.
Run: `fnm exec --using=26.12.1 make check` Expected: exit 0.

- [x] **Step 5: Commit**

```bash
fnm exec --using=26.12.1 git add packages/core/src/config/project-schema.ts .env.example README.md docs/TODO.md apps/api/src/project-config.test.ts
fnm exec --using=26.12.1 git commit -m "feat(config): add the FMS env keys"
```

### Task 2: `packages/domain` bagian 1: enum, waktu, rumus

**Files:**
- Create: `.claude/skills/fms-package/SKILL.md`
- Create: `packages/domain/package.json`, `packages/domain/tsconfig.json`, `packages/domain/src/index.ts`
- Create: `packages/domain/src/enums.ts`, `telemetry.ts`, `time-units.ts`, `rng.ts`, `shift.ts`, `time-model.ts`, `match-factor.ts`, `fuel.ts`, `overspeed.ts`, `format.ts`, `geo.ts`, plus `<nama>.constants.ts` di sebelah file yang butuh konstanta
- Create: `docs/fms-packages.md` (judul, satu paragraf, bagian "domain")
- Modify: `tsconfig.json`, `vitest.config.ts`, `docs/DOCS-MAP.md`, `docs/TODO.md`, `pnpm-lock.yaml` (lewat pnpm)
- Test: `packages/domain/src/rng.test.ts`, `shift.test.ts`, `time-model.test.ts`, `match-factor.test.ts`, `fuel-overspeed.test.ts`, `format.test.ts`

**Interfaces:**
- Consumes: tidak ada (paket dasar).
- Produces (`@be-fms/domain`):
  - `enums.ts`: `UNIT_STATUSES`, `UNIT_ACTIVITIES`, `UNIT_CLASSES`, `SHIFT_CODES`, `ALERT_TYPES`, `ALERT_SEVERITIES`, `WEATHER_CONDITIONS`, `ORDER_KINDS` (isi `perspective-fms/packages/shared/src/domain-enums.ts:1-63` tanpa `ROLES`, yang pindah ke `site-data`), plus `ALERT_STATUSES` (`open, acknowledged, in_progress, resolved, dismissed`), `DISPATCH_ORDER_STATUSES` (`sent, acknowledged, in_progress, completed, cancelled, expired`), `BREAKDOWN_STATUSES` (`reported, acknowledged, mechanic_dispatched, in_repair, resolved`), `CYCLE_STATUSES` (`valid, suspect, manual`), `SUGGESTION_STATUSES` (`open, approved, rejected, expired`), `MESSAGE_SENDER_KINDS` (`dispatcher, operator, system`); tiap konstanta dengan tipe `(typeof X)[number]` (`UnitStatus`, `UnitActivity`, `UnitClass`, `ShiftCode`, `AlertType`, `AlertSeverity`, `WeatherCondition`, `OrderKind`, `AlertStatus`, `DispatchOrderStatus`, `BreakdownStatus`, `CycleStatus`, `SuggestionStatus`, `MessageSenderKind`). Nama `DISPATCH_ORDER_STATUSES` (bukan `ORDER_STATUSES`) karena `@be-fms/contracts` sudah mengekspor `ORDER_STATUSES` milik contoh `orders`. Nilai = CHECK di DB (dites tugas 6).
  - `telemetry.ts`: `type TelemetryV1` (field `perspective-fms/packages/shared/src/telemetry.ts:4-21`); skema Zod-nya di `realtime` (tugas 10) supaya domain tidak bergantung pada paket Redis.
  - `time-units.ts`: `MS_PER_SECOND`, `MS_PER_MINUTE`, `MS_PER_HOUR`, `MS_PER_DAY`, `SECONDS_PER_MINUTE`, `SECONDS_PER_HOUR`, `KMH_PER_MPS` (3.6).
  - `rng.ts`: `class Rng` (`next`, `range`, `int`, `chance`, `normal`, `pick`, `weighted`, `static fromKey(seed, key)`), dipakai seed (tugas 14) dan simulator (P2).
  - `shift.ts`: `DEFAULT_SHIFTS`, `shiftAt`, `shiftByDate`, `previousShift`, `shiftProgress`, `siteDate`, `startOfSiteDay`, tipe `ShiftWindow`, `ShiftInfo`, plus `productionDayStart(at: Date): Date` (pindah dari `perspective-fms/packages/db/src/repo/state-daily.ts:10-12`, fungsi murni).
  - `format.ts`: `fmtNumber(n, decimals?, locale?)`, `fmtKm(km, locale?)`, `fmtDistance(meters, locale?)`, `fmtSpeed(kmh, locale?)`, `fmtTime(d, locale?)`, `fmtDate(d, locale?)`, `EMPTY`, `LOCALE`, `SITE_TZ`, `TZ_LABEL`, tipe `Locale`; `locale` default `"id"`.
  - Nama lain sama dengan repo lama: `computeTimeModel`, `sumStatusSeconds`, `timeBucket`, `JOB_EFF`, `MF_BAND`, `matchFactor`, `classifyMatchFactor`, `productivityPerHour`, `queueMinPerCycle`, `loaderHangMinPerCycle`, `fleetFigures`, `suggestRebalance`, `fuelRatio`, `fuelRateLph`, `refuelDeviationPct`, `standardDeviationPct`, `burnedLph`, `isTamperSuspect`, `OVERSPEED_LABEL`, `DEFAULT_OVERSPEED_RULES`, `overspeedSeverity`, `safetyScore`, `LocalProjection`, `SITE_ORIGIN`, `dist`, `headingDeg`, `pointInRing`, `distToSegment`, `bboxOf`, `inBBox` dan tipenya.

- [x] **Step 1: Skill `fms-package`, lalu paket `domain`**

Pakai skill `write-skill` untuk `.claude/skills/fms-package/SKILL.md` (tanpa efek samping, jadi tanpa `disable-model-invocation`; `description`: "Adds an @be-fms/* package the way this repo needs it. Use when a task creates a package under packages/."). Langkahnya, karena dipakai 5 kali lagi di fase ini: (1) skill `new-module <nama>`; (2) `package.json`: tambah `"workspace-source": "./src/index.ts"` di export `.` (template `new-module` belum punya, akibatnya Vitest dan `tsx` membaca `dist` basi); (3) tsconfig paket: `"types": ["node"]` kalau memakai API Node, `references` ke paket workspace yang dipakai; (4) dependency lewat `pnpm --filter @be-fms/<nama> add <dep>@<versi persis>` dan `@be-fms/<lain>@workspace:*`; (5) `unitProject("<nama>", "packages/<nama>")` dan, kalau ada `*.int.test.ts`, `integrationProject` di `vitest.config.ts`; (6) baris `packages/<nama>/**` -> `docs/fms-packages.md` di `docs/DOCS-MAP.md` + bagian paket di file itu; (7) placeholder template `src/<nama>.ts` dan `src/<nama>.test.ts` dihapus (`rm <file>`) begitu file dan tes nyata ada, `src/index.ts` ditulis ulang; (8) `make check`. Folder `packages/<nama>/` belum boleh ada sebelum langkah (1) (`new-module` berhenti kalau sudah ada). `docs/TODO.md` bagian Next: "Move to template: the new-module package template lacks the workspace-source export condition".
Lalu skill `fms-package` untuk `domain`, dependency `@date-fns/tz@1.5.0` (domain lama tidak mengimpor `date-fns`, jadi tidak dipasang).

- [x] **Step 2: Tulis tes yang gagal**

Port tes lama dengan nilai sama, cuma import (`./shift.js`) dan nama tes: `perspective-fms/packages/domain/src/shift.test.ts` (7), `time-model.test.ts` (4), `match-factor.test.ts` (7), `fuel-overspeed.test.ts` (5), `format.test.ts` (5 dari 7, lihat langkah 4). Tambahan:

```ts
// shift.test.ts
it.each([
  ["2026-11-05T09:59:59.999Z", "DS", "2026-11-05"],
  ["2026-11-05T10:00:00.000Z", "NS", "2026-11-05"],
  ["2026-11-05T16:00:00.000Z", "NS", "2026-11-05"],
  ["2026-11-05T21:59:59.999Z", "NS", "2026-11-05"],
])("shiftAt(%s) is %s of %s", (iso, code, date) => {
  const shift = shiftAt(new Date(iso));
  expect([shift.code, shift.shiftDate]).toEqual([code, date]);
});
it("a production day starts at 06:00 WITA", () => {
  expect(productionDayStart(new Date("2026-11-05T21:59:59.999Z")).toISOString()).toBe("2026-11-04T22:00:00.000Z");
  expect(productionDayStart(new Date("2026-11-05T22:00:00.000Z")).toISOString()).toBe("2026-11-05T22:00:00.000Z");
});
it("the site date flips at 00:00 WITA", () => {
  expect(siteDate(new Date("2026-11-05T15:59:59.999Z"))).toBe("2026-11-05");
  expect(siteDate(new Date("2026-11-05T16:00:00.000Z"))).toBe("2026-11-06");
});
// format.test.ts (dari 7 tes lama, tanpa "persen" dan "durasi")
expect([fmtNumber(12500), fmtNumber(null)]).toEqual(["12.500", "-"]);
expect([fmtKm(5), fmtKm(5.24), fmtSpeed(31.6), fmtDistance(604), fmtDistance(1240)]).toEqual(["KM 5,0", "KM 5,2", "32 km/jam", "600 m", "1,2 km"]);
expect([fmtTime(at), fmtDate(at)]).toEqual(["10.42", "5 Nov 2026"]);
expect([fmtNumber(undefined), fmtKm(null)].join("")).not.toMatch(new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`));
expect([fmtNumber(12500, 0, "en"), fmtKm(5, "en"), fmtSpeed(32, "en"), fmtTime(at, "en"), fmtDate(at, "en")]).toEqual(["12,500", "KM 5.0", "32 km/h", "10:42", "5 Nov 2026"]);
// rng.test.ts
it("replays the same sequence for the same seed", ...);           // dua Rng(42) memberi 3 next() yang sama
it("keeps the mulberry32 output", () => expect([r.next(), r.next(), r.next()]).toMatchInlineSnapshot()); // r = new Rng(42)
it("fromKey separates units", ...);                                // fromKey(42, "DT-101") != fromKey(42, "DT-102")
it("int is inclusive on both ends", ...);                          // 1.000 kali int(1, 2) cuma 1 dan 2, dua-duanya muncul
```

`at = new Date("2026-11-05T02:42:00Z")`.

- [x] **Step 3: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project domain` Expected: FAIL, modul belum ada.

- [x] **Step 4: Implementasi**

Port dari `perspective-fms/packages/domain/src/`: `shift.ts:1-126`, `time-model.ts:1-74`, `match-factor.ts:1-142`, `fuel.ts:1-36`, `overspeed.ts:1-40`, `geo.ts:1-83`, `format.ts:1-162`; `rng.ts` dari `perspective-fms/apps/simulator/src/rng.ts:1-55` (algoritma sama dengan `perspective-fms/packages/db/src/seed/history.ts:16-41`). Perubahan:
- Import tipe `@fms/shared` jadi `./enums.js`/`./telemetry.js`; semua import relatif pakai akhiran `.js` (NodeNext).
- Angka ajaib jadi konstanta bernama (`time-units.ts` untuk satuan waktu, `<nama>.constants.ts` untuk sisanya). Pengecualian satu: `rng.ts` baris pertama `/* eslint-disable @typescript-eslint/no-magic-numbers -- mulberry32 and FNV-1a constants are the algorithm */`.
- Fungsi > 50 baris atau complexity > 10 (misalnya `suggestRebalance`, `match-factor.ts:95-142`) dipecah jadi helper kecil di file yang sama tanpa mengubah urutan hitung; > 4 parameter jadi satu objek opsi.
- `format.ts`: cuma `fmtNumber`, `fmtKm`, `fmtDistance`, `fmtSpeed`, `fmtTime`, `fmtDate` + konstanta; resolver global (`setLocaleResolver`, `currentLocale`, `format.ts:8-17`) diganti parameter terakhir `locale: Locale = "id"`, karena bahasa per request di variabel global = state bersama di proses api (SCALE-1). Dipakai BE untuk teks yang disimpan (label lokasi, judul alert overspeed, alasan saran dispatch, pesan demo) dan judul/periode Excel P6 (`lang`). Yang cuma dipakai FE tidak di-port ke `be-fms`: `fmtQty`, `fmtRatio`, `fmtPct`, `fmtMinutes`, `fmtDuration`, `fmtTimeSec`, `fmtDateShort`, `fmtDateTime`, `localUnit` (jadi helper internal `fmtSpeed`); P4 memindahkannya dari repo lama ke `fe-fms/apps/web/src/lib/format/` (master plan 6.2) bersama 2 tes lama "persen" dan "durasi".
- `index.ts` mengekspor semua modul (subpath `./location` lama tidak dipakai lagi).
  `docs/fms-packages.md` bagian "domain": daftar modul, enum = cermin CHECK di DB, waktu selalu argumen, pembagian formatter BE/FE di atas, `Rng` satu sumber untuk seed dan simulator.

- [x] **Step 5: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project domain` Expected: PASS, 28 tes lama + tes baru; inline snapshot `rng` tertulis di file tes.
Run: `fnm exec --using=26.12.1 make check` Expected: exit 0.

- [x] **Step 6: Commit**

```bash
fnm exec --using=26.12.1 git add .claude/skills/fms-package packages/domain docs/fms-packages.md docs/DOCS-MAP.md docs/TODO.md tsconfig.json vitest.config.ts pnpm-lock.yaml
fnm exec --using=26.12.1 git commit -m "feat(domain): port enums, shifts, formulas and rng"
```

### Task 3: `packages/site-data` (D17)

**Files:**
- Create: `packages/site-data/master/` (11 file JSON), `packages/site-data/site/` (`cameras.geojson`, `geofences.geojson`, `km-markers.geojson`, `road-network.geojson`, `road-nodes.geojson`, `routes.json`, `site-meta.json`)
- Create: `packages/site-data/package.json` (tambah `"files": ["dist", "master", "site"]` supaya `pnpm deploy` membawa data ke image), `tsconfig.json` (`types: ["node"]`, reference `../domain`), `src/index.ts`, `src/schemas/master.ts`, `src/schemas/site-config.ts`, `src/schemas/geo.ts`, `src/settings.ts`, `src/roles.ts`, `src/load.ts`
- Modify: `.prettierignore`, `.jscpd.json` (keduanya tidak ada di `.template-owned`), `tsconfig.json`, `vitest.config.ts`, `docs/DOCS-MAP.md`, `docs/fms-packages.md`
- Test: `packages/site-data/src/load.test.ts`, `settings.test.ts`, `roles.test.ts`

**Interfaces:**
- Consumes: tugas 2 `UNIT_CLASSES`, `UNIT_STATUSES`, `SHIFT_CODES`.
- Produces: `loadSiteData(): SiteData` (master plan 6.1; file dibaca dan divalidasi sekali, panggilan berikut memberi objek yang sama), `type SiteData = { config: SiteConfig; users: UsersFile; commodityProfiles: Record<string, MaterialProfile>; equipmentModels: EquipmentModel[]; units: UnitMaster[]; operators: { operators: OperatorMaster[]; staff: OperatorMaster[] }; fleets: FleetMaster[]; delayCodes: DelayCode[]; breakdownCategories: BreakdownCategory[]; quickMessages: Record<string, QuickMessage[]>; demoScenarios: DemoScenario[]; meta: SiteMeta; routes: RouteMaster[]; geo: { roadNodes; roadNetwork; kmMarkers; geofences; cameras } }`; `ROLES`, `type Role`, `ACCESS_ALL = "*"`, `roleAccess(role: Role): readonly string[]` (dari `users.json > role_access`, admin = `["*"]`); `ruleOverridesSchema`, `targetOverridesSchema`, `type SiteSettings`, `EMPTY_SETTINGS`, `mergeRules`, `applySettings`, `assignRulesInPlace`; tipe `SiteConfig`, `SiteRules`, `ShiftDef`. Pemakai yang mengubah aturan di tempat (worker P2 dengan `assignRulesInPlace`) wajib `structuredClone(site.config.rules)` dulu, karena objeknya dipakai bersama.

- [x] **Step 1: Paket, data, dan pengecualian formatter**

Skill `fms-package` untuk `site-data` dulu (dependency `zod@4.6.7`, `@be-fms/domain@workspace:*`; dev `@types/node@26.6.5`), karena `new-module` berhenti kalau folder paket sudah ada. Lalu run satu per satu:
`fnm exec --using=26.12.1 mkdir -p packages/site-data/master packages/site-data/site`
`fnm exec --using=26.12.1 cp /Users/nexiomacbookpro/Desktop/Tools/Perspective/perspective-fms/data/master/*.json packages/site-data/master/`
`fnm exec --using=26.12.1 cp /Users/nexiomacbookpro/Desktop/Tools/Perspective/perspective-fms/data/site/cameras.geojson /Users/nexiomacbookpro/Desktop/Tools/Perspective/perspective-fms/data/site/geofences.geojson /Users/nexiomacbookpro/Desktop/Tools/Perspective/perspective-fms/data/site/km-markers.geojson /Users/nexiomacbookpro/Desktop/Tools/Perspective/perspective-fms/data/site/road-network.geojson /Users/nexiomacbookpro/Desktop/Tools/Perspective/perspective-fms/data/site/road-nodes.geojson /Users/nexiomacbookpro/Desktop/Tools/Perspective/perspective-fms/data/site/routes.json /Users/nexiomacbookpro/Desktop/Tools/Perspective/perspective-fms/data/site/site-meta.json packages/site-data/site/`
Basemap WebP, `contours.geojson`, `site-layout.geojson`, `preview.jpg`, `glyphs/` tidak disalin (cuma web, D17).
Tambah `packages/site-data/master/` dan `packages/site-data/site/` ke `.prettierignore` dan `"packages/site-data/master/**"`, `"packages/site-data/site/**"` ke `ignore` di `.jscpd.json`, dengan alasan satu baris: data hasil generator repo lama, dibiarkan sama byte-per-byte supaya `diff` dengan repo lama bersih (file GeoJSON-nya satu baris, Prettier akan menulis ulang ratusan KB).
Run: `fnm exec --using=26.12.1 diff -rq /Users/nexiomacbookpro/Desktop/Tools/Perspective/perspective-fms/data/master packages/site-data/master` Expected: tidak ada output.
Run: `fnm exec --using=26.12.1 diff -rq /Users/nexiomacbookpro/Desktop/Tools/Perspective/perspective-fms/data/site packages/site-data/site` Expected: cuma 8 baris `Only in .../data/site:` (4 basemap, `contours.geojson`, `glyphs`, `preview.jpg`, `site-layout.geojson`).

- [x] **Step 2: Tulis tes yang gagal**

```ts
// load.test.ts
const site = loadSiteData()
it('reads site.json', () => {
  expect(site.config.site.timezone).toBe('Asia/Makassar')
  expect(site.config.shifts.map((s) => s.code)).toEqual(['DS', 'NS'])
  expect(site.config.rules.overspeed.tolerance_kmh).toBe(3)
})
it('has the rows the seed expects', () => {
  expect({
    units: site.units.length,
    dumpTrucks: site.units.filter((u) => u.class === 'dump_truck').length,
    tablets: site.units.filter((u) => u.devices.tablet !== null).length,
    people: site.operators.operators.length + site.operators.staff.length,
    models: site.equipmentModels.length,
    fleets: site.fleets.length,
    delayCodes: site.delayCodes.length,
    categories: site.breakdownCategories.length,
    nodes: site.geo.roadNodes.features.length,
    segments: site.geo.roadNetwork.features.length,
    kmMarkers: site.geo.kmMarkers.features.length,
    geofences: site.geo.geofences.features.length,
    cameras: site.geo.cameras.features.length,
    routes: site.routes.length,
  }).toEqual({
    units: 38,
    dumpTrucks: 26,
    tablets: 36,
    people: 80,
    models: 12,
    fleets: 5,
    delayCodes: 18,
    categories: 9,
    nodes: 22,
    segments: 21,
    kmMarkers: 12,
    geofences: 31,
    cameras: 6,
    routes: 37,
  })
})
it('reads the files once', () => expect(loadSiteData()).toBe(site))
// roles.test.ts
expect(ROLES).toEqual(['dispatcher', 'safety', 'manager', 'maintenance', 'admin'])
expect(roleAccess('admin')).toEqual([ACCESS_ALL])
expect(ROLES.filter((role) => roleAccess(role).includes('live'))).toEqual([
  'dispatcher',
  'safety',
  'manager',
  'maintenance',
])
expect(ROLES.filter((role) => roleAccess(role).includes('dispatch'))).toEqual(['dispatcher'])
expect(ROLES.filter((role) => roleAccess(role).includes('settings'))).toEqual([])
```

`settings.test.ts`: port 4 tes `perspective-fms/packages/shared/src/site-settings.test.ts:1-35`, `loadSiteConfig()` diganti `loadSiteData().config`.

- [x] **Step 3: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project site-data` Expected: FAIL, modul belum ada.

- [x] **Step 4: Implementasi**

- `schemas/master.ts`: skema `perspective-fms/packages/shared/src/master.ts:9-176` (tanpa loader), `ROLES` diimpor dari `../roles.js`, enum lain dari `@be-fms/domain`.
- `schemas/site-config.ts`: `perspective-fms/packages/shared/src/site-config.ts:1-92`.
- `schemas/geo.ts`: satu skema fitur bertipe per koleksi (`master.ts:176` lama memakai `z.any()`, yang membocorkan `any` ke pemakai dan ditolak lint bertipe): properti yang dibaca seed lama (`perspective-fms/packages/db/src/seed/master.ts:176-266`) wajib, sisanya `looseObject`; geometri `Point` (node, km marker, kamera), `LineString` (ruas jalan), `Polygon | MultiPolygon` (geofence).
- `settings.ts`: `perspective-fms/packages/shared/src/site-settings.ts:8-73`, batas angka jadi konstanta bernama.
- `roles.ts`: `ROLES` (`domain-enums.ts:30-31` lama), `ACCESS_ALL`, `roleAccess`.
- `load.ts`: pengganti `masterFiles`/`siteFiles` lama (`master.ts:178-223`): baca `new URL("../master/<file>", import.meta.url)` dan `../site/<file>` dengan `readFileSync` + `JSON.parse` + `schema.parse`; pesan error menyebut nama file; hasil disimpan di variabel modul. Path relatif sama dari `src/` maupun `dist/`.
  `docs/fms-packages.md` bagian "site-data": isi folder, `loadSiteData()` dipanggil sekali di composition root lalu disuntik, aturan clone sebelum mutasi, data besar peta tinggal di web.

- [x] **Step 5: Jalankan, pastikan lulus**

Run: perintah langkah 3. Expected: PASS (1 tes config lama + 4 tes settings lama + tes baru; tes `resolveRepoPath` lama hilang bersama fungsinya).
Run: `fnm exec --using=26.12.1 make check` Expected: exit 0 (`check-format` dan `dup-check` tidak menyentuh file data).

- [x] **Step 6: Commit**

```bash
fnm exec --using=26.12.1 git add packages/site-data .prettierignore .jscpd.json tsconfig.json vitest.config.ts docs/DOCS-MAP.md docs/fms-packages.md pnpm-lock.yaml
fnm exec --using=26.12.1 git commit -m "feat(site-data): ship master data and site GeoJSON with a typed loader"
```

Kalau hook gitleaks menandai `password_demo` atau `pin_demo` di data, berhenti dan laporkan (jangan edit `.gitleaks.toml`, milik template).

### Task 4: `packages/domain` bagian 2: geofence, graf jalan, lokasi

**Files:**
- Create: `packages/domain/src/geofence-index.ts`, `graph.ts`, `location.ts`, `location-types.ts`, `main-road.ts`, `location.constants.ts`, `graph.constants.ts`
- Modify: `packages/domain/src/index.ts`, `packages/domain/package.json` (lewat pnpm)
- Test: `packages/domain/src/graph.test.ts`, `packages/domain/src/location.test.ts`

**Interfaces:**
- Consumes: tugas 2 `geo.ts`, `format.ts`; tugas 3 file `packages/site-data/site/*` (dibaca lewat path di tes saja).
- Produces: `GeofenceIndex` (`load`, `all`, `get`, `containing`, `zoneLimit`), tipe `Geofence`, `GeofenceInput`; `RoadGraph` (`shortestEdges`, `buildPath`, `route`, `routeVia`, `nodeSequence`, `nearestNode`), `pointAt`, `nextCorner`, tipe `EdgeInput`, `NodeInput`, `EdgeRef`, `Path`, `PathPoint`; `createLocator(geo: SiteGeo): Locator`, `MAIN_ROAD`, tipe `SiteGeo`, `RoadSegmentProps`, `RoadNodeProps`, `GeofenceProps`. Dipakai seed (tugas 14), worker dan simulator (P2), editor rute (P6).

- [x] **Step 1: Tulis tes yang gagal**

Port `perspective-fms/packages/domain/src/graph.test.ts` (6) dan `location.test.ts` (6) dengan nilai sama. Satu perubahan: folder data `new URL("../../../data/site/", import.meta.url)` jadi `new URL("../../site-data/site/", import.meta.url)`. Tes membaca file lewat path, sama seperti tes lama, karena impor paket `@be-fms/site-data` dari `domain` membuat siklus `domain <-> site-data`.

- [x] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project domain` Expected: FAIL di `graph.test.ts` dan `location.test.ts` (modul belum ada).

- [x] **Step 3: Implementasi**

Dependency: `@turf/turf@7.4.0`, dev `@types/geojson@7946.0.16`. Port `geofence-index.ts:1-81`, `graph.ts:1-265`, `location.ts:1-215`. `createLocator` lama (`location.ts:89-215`, sekitar 125 baris) dipecah: tipe dan `MAIN_ROAD` ke `location-types.ts`, `buildMainRoad` + hitung KM ke `main-road.ts`, `createLocator` merakit fungsi kecil (label di dalam geofence, label HR-01 KM, label jalan lain, fallback node terdekat), tiap fungsi <= 50 baris. Angka ajaib (radius, toleransi, pembulatan) ke `*.constants.ts`. Label tetap Indonesia (`dari`, `KM`).

- [x] **Step 4: Jalankan, pastikan lulus**

Run: perintah langkah 2. Expected: PASS, 40 tes lama (28 + 12) + tes baru tugas 2.
Run: `fnm exec --using=26.12.1 make check` Expected: exit 0.

- [x] **Step 5: Commit**

```bash
fnm exec --using=26.12.1 git add packages/domain pnpm-lock.yaml
fnm exec --using=26.12.1 git commit -m "feat(domain): port the geofence index, road graph and locator"
```

### Task 5: `packages/domain` bagian 3: detektor dan interpreter telemetri

**Files:**
- Create: `packages/domain/src/overspeed-detector.ts`, `idle-detector.ts`, `cycle-types.ts`, `cycle-tracker.ts`, `roads.ts`, `interpreter-types.ts`, `interpreter-steps.ts`, `interpreter.ts`
- Modify: `packages/domain/src/index.ts`, `docs/fms-packages.md` (bagian "domain")
- Test: `packages/domain/src/overspeed-detector.test.ts`, `idle-detector.test.ts`, `cycle-tracker.test.ts`, `interpreter.test.ts`, `packages/domain/src/__snapshots__/interpreter.test.ts.snap`

**Interfaces:**
- Consumes: tugas 2 `enums.ts`, `telemetry.ts`, `geo.ts`, `overspeed.ts`; tugas 4 `GeofenceIndex`.
- Produces: `OverspeedDetector`, `IdleDetector`, `CycleTracker` (`update`, `snapshot`, `restore`, `loaded`, `activity`), `DEFAULT_CYCLE_RULES`, tipe `SpeedSample`, `OverspeedEvent`, `IdleRules`, `IdleSample`, `IdleSignal`, `CycleRules`, `ZoneRef`, `CycleSample`, `CycleActivity`, `CycleRecord`, `CycleClose`, `CycleOutput`; `prepareRoads(proj, segments)`, `roadLimit(roads, p)`; `new TelemetryInterpreter({ proj, geofences, roads, dumpPoints, rules? })` dengan `setRules`, `lastTs`, `roadLimit(p)`, `process(t: TelemetryV1, meta: UnitMeta): Interpretation | null`, `snapshot()`, `restore(s)`; `DEFAULT_INTERPRETER_RULES`, tipe `UnitMeta`, `InterpreterRules`, `FuelDelta`, `ZoneExit`, `Interpretation`, `RoadSegmentGeo`. Konstruktor jadi satu objek opsi karena konstruktor lama punya 5 parameter (`interpreter.ts:139-146`, lint maks 4); P2 (worker, `sim-check`) memakai bentuk baru ini.

- [x] **Step 1: Kunci perilaku lama dulu (resep 7.3)**

Salin `perspective-fms/packages/domain/src/detectors.ts` dan `interpreter.ts` apa adanya ke `packages/domain/src/` (cuma import: tipe `@fms/shared` jadi `./enums.js` dan `./telemetry.js`, akhiran `.js`). File salinan ini boleh melanggar lint sampai langkah 2 selesai; jangan di-commit sebelum langkah 3 hijau.
Port `detectors.test.ts` (10 tes) dipecah ke `overspeed-detector.test.ts` (2), `idle-detector.test.ts` (2), `cycle-tracker.test.ts` (6), sementara mengimpor dari `./detectors.js`.
Tulis `interpreter.test.ts` (karakterisasi, belum pernah ada tes langsung untuk interpreter):
- Site sintetis di file tes (bukan data site, supaya tes berdiri sendiri): proyeksi `SITE_ORIGIN`; geofence `T-LZ` (persegi 120 m di sekitar lon 116.8500, lat -0.6200, `loading`, `loaderUnitId: "T-EX"`, material `OB`); geofence `T-DZ` (persegi 120 m di sekitar 116.8600, -0.6200, `dumping`, titik buang di tengahnya); jalan `T-R1` lurus di antara dua pusat, batas 30 km/jam, lebar 20 m.
- Jejak sampel tiap 2 detik: excavator `T-EX` diam di pusat `T-LZ` (ignition hidup, sampel tiap 10 detik); truk `T-DT` mendekat, berhenti 2 m dari excavator 180 detik, angkut 25 km/jam dengan 20 detik di 40 km/jam, berhenti di titik buang 60 detik, kembali 30 km/jam, berhenti lagi di excavator (menutup siklus); `fuelTotalL` naik 0,01 L per sampel; plus satu sampel dobel dan satu sampel telat truk (harus `null`).
- Assertion 1: `expect(outputs).toMatchSnapshot()`, `outputs` = tiap hasil non-null dipetakan ke `{ unit, ts, activity, autoStatus, loaded, entered: ids, exited: ids, limitKmh, cycle: status + suspectReason + loadS + haulS + dumpS, cycleClose: totalS, overspeed: durationS + maxSpeedKmh, overspeedActive, idle: kind, fuel: usedL dibulatkan 3 desimal }`.
- Assertion 2 (aman restart, D16): proses separuh jejak, `snapshot()` -> `JSON.parse(JSON.stringify(...))` -> interpreter baru `restore()` -> separuh sisanya; hasil sama dengan jalan tanpa putus.
  Interpreter dibuat lewat satu fungsi `build()` di tes; cuma fungsi ini yang berubah saat konstruktor jadi objek opsi.
  Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project domain` Expected: PASS, file snapshot `__snapshots__/interpreter.test.ts.snap` tertulis dari kode lama.

- [x] **Step 2: Pecah sesuai lint**

- `detectors.ts` (409 baris) jadi `overspeed-detector.ts` (`detectors.ts:11-106`), `idle-detector.ts` (`110-145`), `cycle-types.ts` (tipe, `DEFAULT_CYCLE_RULES`, `STOP_KMH`, `149-216`), `cycle-tracker.ts` (`220-409`; `update` sekitar 100 baris dipecah jadi metode privat per tahap: area muat masuk/keluar, dwell muat, muat ulang, area buang, dwell buang, aktivitas). `snapshot`/`restore` tetap menyalin semua field instance.
- `interpreter.ts` (414 baris) jadi `roads.ts` (`prepareRoads` `23-53`, `roadLimit` `176-187` sebagai fungsi murni), `interpreter-types.ts` (tipe dan konstanta `55-130`, `AT_LOADER_M`, `AT_DUMP_M`, `MAX_GAP_S`), `interpreter-steps.ts` (fungsi murni dari `process` `189-371`: transisi zona, batas speed, langkah ritase truk, aktivitas per kelas, input idle, delta BBM, status otomatis), `interpreter.ts` (kelas: state per unit, `process` merakit langkah di <= 50 baris, `nearestLoaderZone`, `snapshot`, `restore`).
- Hapus `detectors.ts` lama, arahkan import tes ke file baru, `build()` memakai konstruktor objek opsi. Angka ajaib (`1000`, `3600`, `3_600_000`, `10`, `4`, `15`, `20`) ke konstanta bernama; urutan operasi dan pembulatan tidak diubah.

- [x] **Step 3: Jalankan, pastikan lulus dengan snapshot yang sama**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project domain` Expected: PASS, 50 tes lama + tes baru, snapshot tidak berubah (Vitest gagal kalau beda; jangan pakai `-u`).
Run: `fnm exec --using=26.12.1 make check` Expected: exit 0.

- [x] **Step 4: Commit**

`docs/fms-packages.md` bagian "domain": interpreter + detektor, konstruktor objek opsi, `snapshot`/`restore` untuk `worker:state`.

```bash
fnm exec --using=26.12.1 git add packages/domain docs/fms-packages.md
fnm exec --using=26.12.1 git commit -m "refactor(domain): split the detectors and the telemetry interpreter"
```

### Task 6: Migrasi skema FMS dan paket `db`

**Files:**
- Create (lewat `make db-new-migration`, urutan ini): `db/migrations/<ts>_fms_master.sql`, `<ts>_fms_site.sql`, `<ts>_fms_unit_state.sql`, `<ts>_fms_telemetry.sql`, `<ts>_fms_events.sql`
- Create: `packages/db/package.json`, `packages/db/tsconfig.json`, `packages/db/src/index.ts`, `packages/db/src/tables.ts`
- Modify: `db/schema.sql` (`make db-migrate`), `packages/core/src/db/schema.gen.ts` (`make db-types`, file proyek), `db/README.md` (bagian FMS di akhir), `tsconfig.json`, `vitest.config.ts`, `docs/DOCS-MAP.md`, `docs/fms-packages.md`
- Test: `packages/db/src/schema.int.test.ts`

**Interfaces:**
- Consumes: P0 PostGIS di `template1` (dibuat superuser lewat `db/init-fms/00-fms-init.sh`), default privileges di `db/migrations/20261027000000_base.sql:4-8`; tugas 2 enum; tugas 3 `ROLES` (dev dependency).
- Produces: 35 tabel FMS; tipe `DB` (core) berisi tabel itu; `FMS_TABLES` di `@be-fms/db` (35 nama, urutan anak dulu, `as const satisfies readonly (keyof DB)[]`), dipakai seed (hapus + `ANALYZE`) dan tes skema.

| File (`NAME=`)   | Isi (sumber `perspective-fms/infra/db/migrations/`)                                                                                                                                                                                                                                           | Perubahan                                                                                                                                                                                                                                                                                                                                      |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fms_master`     | guard PostGIS; `20261101000000_init.sql:10-81` (app_user, material, equipment_model, unit, operator, unit_roster, delay_code, breakdown_category); `20261103000000_site_setting.sql:6-11`                                                                                                     | tanpa `CREATE EXTENSION`; `GRANT MAINTAIN` ke `app` untuk 9 tabel                                                                                                                                                                                                                                                                              |
| `fms_site`       | `init.sql:84-175` (road_node, road_segment + GiST, km_marker, geofence + GiST, route, camera, fleet, `route_fleet_fk DEFERRABLE INITIALLY DEFERRED`), `init.sql:445-451` (shift_target)                                                                                                       | `GRANT MAINTAIN` 8 tabel                                                                                                                                                                                                                                                                                                                       |
| `fms_unit_state` | `init.sql:177-217` (fleet_assignment + `fleet_assignment_one_open`, operator_session, unit_state_log + 2 index + `unit_state_log_one_open`), `20261102000000_unit_state_daily.sql:5-16` (unit_state_daily `NULLS NOT DISTINCT`, `unit_state_log_ended_idx`), `init.sql:453-459` (weather_log) | `id` 4 tabel jadi `uuid PRIMARY KEY DEFAULT uuidv7()`; `GRANT MAINTAIN` 5 tabel                                                                                                                                                                                                                                                                |
| `fms_telemetry`  | `init.sql:219-334` (telemetry + BRIN, geofence_event, cycle + 3 index, fuel_hourly, refuel_event, overspeed_event + GiST)                                                                                                                                                                     | `id` 4 tabel jadi uuid; `GRANT MAINTAIN` 6 tabel                                                                                                                                                                                                                                                                                               |
| `fms_events`     | `init.sql:336-443` (breakdown + 2 index, alert + 2 index, alert_activity, conversation, message, dispatch_suggestion, dispatch_order)                                                                                                                                                         | `id` 6 tabel jadi uuid; `alert.ref_id`, `alert_activity.alert_id`, `dispatch_order.suggestion_id` jadi `uuid`; `DEFAULT now()` dibuang dari `alert.created_at`, `alert_activity.ts`, `message.created_at`, `dispatch_suggestion.created_at`, `dispatch_order.created_at`; `GRANT MAINTAIN` 7 tabel; `REVOKE UPDATE ON alert_activity FROM app` |

Keputusan per baris (D12 dan aturan template):
- 14 tabel `bigint identity` lama jadi `uuid DEFAULT uuidv7()`; 16 tabel kode teks, 4 komposit, `unit_state_daily` (tanpa PK) tetap; `audit_log` FMS (`init.sql:461-469`) dan dua view (`init.sql:472-485`) tidak dibuat; semua CHECK, geometri SRID 4326, GiST, BRIN, GIN, index parsial dan unik parsial tetap.
- Guard di awal `fms_master` menggantikan `CREATE EXTENSION postgis` (butuh superuser; migrator bukan superuser):

```sql
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'postgis') THEN
    RAISE EXCEPTION 'postgis is missing: a superuser must run CREATE EXTENSION postgis first (db/README.md)';
  END IF;
END $$;
```

- Kolom waktu kejadian site (lima kolom di atas) tanpa default: service menulis `siteClock.now()` (D15), insert yang lupa gagal keras, bukan diam-diam menulis jam dinding. `DEFAULT now()` tetap di kolom catatan (`app_user.created_at`, `unit.created_at`, `geofence.created_at`/`updated_at`, `route.created_at`, `fleet.updated_at`, `site_setting.updated_at`), sama seperti `audit_log`/`outbox` template.
- Grant: `app` memakai default template (SELECT, INSERT, UPDATE, DELETE, tanpa TRUNCATE) karena seed (jalan sebagai `app`) menghapus dan mengisi semua tabel FMS, api menulis master saat runtime (editor geofence/rute, pengaturan, reset demo) dan worker menghapus telemetri lama. Tambahan `MAINTAIN` (Postgres 17+) di tabel FMS supaya seed dan worker bisa `ANALYZE` (repo lama perlu `ANALYZE` setelah seed, lihat `perspective-fms/PROGRESS.md` 1 Nov). Satu-satunya pencabutan: `UPDATE` di `alert_activity` (jejak aktivitas cuma bertambah; `DELETE` tetap untuk seed).
- Tidak ada `tenant_id` di tabel FMS (D13, satu site); `-- migrate:down` kosong (aturan template); komentar SQL lama diganti satu baris bahasa Inggris seperlunya.

- [x] **Step 1: Paket `db` dan tes yang gagal**

Skill `fms-package` untuk `db` (dependency `kysely@0.29.7`, `@be-fms/core@workspace:*`, `@be-fms/domain@workspace:*`; dev `@be-fms/site-data@workspace:*`, `@types/node@26.6.5`; `unitProject` dan `integrationProject`). `src/tables.ts` berisi `FMS_TABLES` dengan urutan hapus anak dulu (`perspective-fms/packages/db/src/seed/master.ts:32-69` tanpa `audit_log`). Tes:

```ts
const UUID_TABLES = ["fleet_assignment", "operator_session", "unit_state_log", "geofence_event", "cycle", "refuel_event", "overspeed_event", "breakdown", "alert", "alert_activity", "message", "dispatch_suggestion", "dispatch_order", "weather_log"];
const ENUM_CHECKS = [["unit_state_log", "status", UNIT_STATUSES], ["unit_state_log", "shift_code", SHIFT_CODES], ["equipment_model", "class", UNIT_CLASSES], ["alert", "type", ALERT_TYPES], ["alert", "severity", ALERT_SEVERITIES], ["alert", "status", ALERT_STATUSES], ["weather_log", "condition", WEATHER_CONDITIONS], ["dispatch_order", "kind", ORDER_KINDS], ["dispatch_order", "status", DISPATCH_ORDER_STATUSES], ["breakdown", "status", BREAKDOWN_STATUSES], ["cycle", "status", CYCLE_STATUSES], ["dispatch_suggestion", "status", SUGGESTION_STATUSES], ["message", "sender_kind", MESSAGE_SENDER_KINDS], ["app_user", "role", ROLES]] as const;
it("creates the 35 FMS tables, no FMS audit_log and no views", ...);        // information_schema.tables; audit_log tanpa kolom entity; pg_views public 0 baris
it("uses uuid DEFAULT uuidv7() for the 14 former identity tables", ...);    // data_type 'uuid', column_default 'uuidv7()'; alert.ref_id, alert_activity.alert_id, dispatch_order.suggestion_id uuid
it("keeps text codes as primary keys", ...);                               // unit.id, geofence.id, route.id, conversation.id = text
it("keeps geometry and every special index", ...);                         // geometry_columns 12 baris SRID 4326; indexdef: 'USING gist' x3, 'USING brin' telemetry_ts_brin, 'USING gin' alert_roles_gin, 'WHERE (ended_at IS NULL)' x2, 'NULLS NOT DISTINCT' unit_state_daily_key
it("has no default on site-time columns", ...);                            // column_default null untuk 5 kolom di tabel
it("every enum constant matches its CHECK constraint", async () => {
  for (const [table, column, values] of ENUM_CHECKS) {
    const { rows } = await sql<{ def: string }>`select pg_get_constraintdef(oid) as def from pg_constraint where conname = ${`${table}_${column}_check`}`.execute(db);
    expect([...(rows[0]?.def ?? "").matchAll(/'([^']+)'::text/g)].map((m) => m[1]).sort()).toEqual([...values].sort());
  }
});
it("app has DML and MAINTAIN, no TRUNCATE, no UPDATE on alert_activity", ...); // has_table_privilege(current_user, t, p) satu privilege per panggilan (daftar dengan koma berarti "salah satu")
```

- [x] **Step 2: Jalankan, pastikan gagal**

Buat lima file kosong dengan `fnm exec --using=26.12.1 make db-new-migration NAME=fms_master`, lalu `NAME=fms_site`, `NAME=fms_unit_state`, `NAME=fms_telemetry`, `NAME=fms_events` (urutan ini, supaya timestamp berurutan).
Run: `fnm exec --using=26.12.1 make test-integration` Expected: FAIL di `db-int` (tabel FMS belum ada).

- [x] **Step 3: Tulis SQL sesuai tabel di atas**

- [x] **Step 4: Migrasi dan tipe**

Run: `fnm exec --using=26.12.1 make db-migrate` Expected: exit 0; `db/schema.sql` berisi 35 tabel baru dan 5 versi baru di `INSERT INTO public.schema_migrations`.
Run: `fnm exec --using=26.12.1 make db-types` Expected: exit 0; `schema.gen.ts` punya interface 35 tabel FMS, `id: Generated<string>` di 14 tabel uuid, kolom `date` bertipe `Timestamp`, `numeric` bertipe `Numeric`, `geometry` bertipe `string`, plus `SpatialRefSys`, `GeographyColumns`, `GeometryColumns` dari PostGIS (target template tidak bisa mengecualikannya; catat di `docs/TODO.md` sebagai "move to template: let db-types exclude extension tables").
Run: `fnm exec --using=26.12.1 make test-integration` Expected: PASS (semua proyek `*-int`, termasuk `db-int`).
Kalau SQL perlu diubah setelah `db-migrate`: ubah file (belum di-commit), lalu `fnm exec --using=26.12.1 make db-reset` (DB lokal) dan `fnm exec --using=26.12.1 node scripts/db-env.mjs --database-suffix=_test pnpm exec dbmate --env MIGRATOR_DATABASE_URL drop` (DB test), lalu ulangi langkah ini. Setelah commit, file migrasi tidak bisa diedit (file guard): perbaikan = migrasi baru.

- [x] **Step 5: Commit**

`db/README.md` bagian FMS: lima migrasi dan isinya, guard PostGIS, grant (`app`: DML default + `MAINTAIN`, tanpa `UPDATE` di `alert_activity`), kolom waktu site tanpa default. `docs/fms-packages.md` bagian "db": `FMS_TABLES`.

```bash
fnm exec --using=26.12.1 git add db/migrations db/schema.sql db/README.md packages/core/src/db/schema.gen.ts packages/db tsconfig.json vitest.config.ts docs/DOCS-MAP.md docs/fms-packages.md docs/TODO.md pnpm-lock.yaml
fnm exec --using=26.12.1 git commit -m "feat(db): add the FMS schema with UUIDv7 ids"
```

- [x] **Step 6: Drift check**

Run: `fnm exec --using=26.12.1 make db-check` Expected: exit 0 (scratch DB dari nol sama dengan `db/schema.sql` di `HEAD`).

### Task 7: Pola akses Kysely dan helper PostGIS

**Files:**
- Create: `packages/db/src/geo.ts`, `packages/db/src/values.ts`, `packages/db/src/chunks.ts`
- Modify: `packages/db/src/index.ts`, `packages/db/package.json` (dev `@types/geojson@7946.0.16`), `docs/fms-packages.md` (bagian "db: pola query")
- Test: `packages/db/src/types.int.test.ts`, `packages/db/src/chunks.test.ts`

**Interfaces:**
- Consumes: tugas 6 skema dan `DB`; `createDatabase` dari core (`packages/core/src/db/database.ts:31-33`, tanpa pengaturan parser tipe atau `TimeZone`).
- Produces (`@be-fms/db`), dipakai seed, worker, api:
  - `geo.ts`: `SRID = 4326`, `GEOJSON_DECIMALS = 9`, `pointGeom(lon, lat): RawBuilder<string>`, `geomFromGeoJson(geometry: Geometry): RawBuilder<string>`, `multiPolygonFromGeoJson(geometry: Polygon | MultiPolygon): RawBuilder<string>`, `asGeoJson<G extends Geometry>(geom: Expression<unknown>, maxDecimals?: number): RawBuilder<G>` (`ST_AsGeoJSON(geom, $n::int)::json`), `lon(geom)`, `lat(geom): RawBuilder<number>` (`ST_X`/`ST_Y` `::float8`). Tipe tulisan `string` karena kysely-codegen mengetik kolom `geometry` sebagai `string`.
  - `values.ts`: `jsonb<T extends JsonValue>(value: T): RawBuilder<T>` (`cast($1 as jsonb)` dari `JSON.stringify`), `dateText(date: Expression<unknown>): RawBuilder<string>` (`to_char(date, 'YYYY-MM-DD')`), `dateParam(ymd: string): RawBuilder<Date>` (`cast($1 as date)`, untuk `where`), `num(value: Expression<unknown>): RawBuilder<number>` (`::float8`), `countInt(): RawBuilder<number>` (`count(*)::int`), tipe `JsonValue`.
  - `chunks.ts`: `MAX_BIND_PARAMS = 65_535`, `chunkSizeFor(columns: number): number`, `chunks<T>(items: readonly T[], size: number): T[][]`.

Isi `docs/fms-packages.md` bagian "db: pola query" (keputusan untuk semua fase berikutnya):

| Postgres                                   | Yang dikembalikan `pg` 8.23.1 (pg-types 2.2.0)                                                                         | Aturan                                                                                                                                                                          |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `timestamptz`                              | `Date` (instan benar)                                                                                                  | baca/tulis `Date`, waktu tulis dari `Clock`                                                                                                                                     |
| `date`                                     | `Date` jam 00.00 waktu lokal proses (postgres-date 1.0.7); di MacBook WIB `2026-11-05` jadi `2026-11-04T17:00:00.000Z` | baca lewat `dateText`, tulis string `YYYY-MM-DD` (insert) atau `dateParam` (where)                                                                                              |
| `numeric`                                  | `string`                                                                                                               | `num()` di builder, `::float8` di tag `sql`; tulis `number`                                                                                                                     |
| `int8`, `count(*)`, `sum(int)`             | `string`                                                                                                               | `countInt()` atau `::int`/`::float8`; kolom `bigint` (tidak ada di FMS setelah D12) lewat `Number()` di mapper seperti `apps/api/src/modules/orders/orders.repository.ts:42-43` |
| `int2`, `int4`, `real`, `double precision` | `number`                                                                                                               | langsung                                                                                                                                                                        |
| `jsonb`                                    | nilai hasil `JSON.parse`                                                                                               | tulis selalu lewat `jsonb()`: `pg` mengubah array JS jadi array Postgres, bukan array JSON                                                                                      |
| `text[]`                                   | `string[]`                                                                                                             | tulis array JS; di tag `sql`: `= ANY(${ids}::text[])`                                                                                                                           |
| `uuid`                                     | `string`                                                                                                               | ID baru dari `DEFAULT uuidv7()` atau `newId()` (core)                                                                                                                           |
| `int4range`                                | `string` seperti `'[30,121)'`                                                                                          | tulis `int4range(lo, hi, '[]')` di tag `sql`                                                                                                                                    |
| `geometry`                                 | `string` hex EWKB                                                                                                      | jangan pernah select mentah: `asGeoJson`, `lon`/`lat`; tulis `pointGeom`, `geomFromGeoJson`, `multiPolygonFromGeoJson`                                                          |

| Fitur postgres.js lama (`inventory-backend.md` 12.4)                                                    | Pengganti                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| camelCase otomatis di driver                                                                            | query dan `schema.gen.ts` tetap snake_case, tanpa `CamelCasePlugin` (helper core sendiri, misalnya idempotency dan outbox, membaca `response_status`/`request_id` lewat instance Kysely yang sama dan akan rusak); repository memetakan baris ke objek camelCase seperti `toRecord` di `orders.repository.ts:37-48`; query tag `sql` boleh alias `AS "unitId"` |
| numeric/int8 jadi number, date jadi string di driver                                                    | baris tabel tipe di atas                                                                                                                                                                                                                                                                                                                                       |
| `sql(rows)` bulk insert, `jsonb_to_recordset`                                                           | `insertInto(t).values(part)` untuk tiap `part` dari `chunks(rows, chunkSizeFor(jumlahKolom))` (batas protokol 65.535 parameter per statement), bertipe `Insertable`                                                                                                                                                                                            |
| `sql.json(x)`                                                                                           | `jsonb(x)`                                                                                                                                                                                                                                                                                                                                                     |
| `sql.unsafe` daftar kolom (`ALERT_COLUMNS`, `ORDER_COLS`)                                               | array kolom `as const` ke `.select()`/`.returning()` (pola `COLUMNS` di `orders.repository.ts:25-35`), geometri lewat `lon`/`lat`/`asGeoJson`; di tag `sql`: `sql.join(COLUMNS.map((c) => sql.ref(c)))`                                                                                                                                                        |
| fragmen bersarang (bisa di-await, jadi dibungkus objek)                                                 | `RawBuilder` Kysely bukan thenable: fungsi mengembalikan fragmen langsung, digabung `${fragment}` atau ``sql.join(parts, sql` UNION ALL `)``                                                                                                                                                                                                                   |
| `tx as unknown as typeof sql`                                                                           | `withTransaction(db, (trx) => ...)`; fungsi menerima `Kysely<DB>` (`Transaction<DB>` termasuk)                                                                                                                                                                                                                                                                 |
| `undefined` jadi `null`                                                                                 | Kysely mengabaikan properti `undefined` di `.values()`/`.set()`; tulis `null` eksplisit                                                                                                                                                                                                                                                                        |
| `DISTINCT ON`, `percentile_cont`, `FILTER`, `date_bin`, `generate_series LATERAL`, `NULLS NOT DISTINCT` | tetap, di tag `sql`                                                                                                                                                                                                                                                                                                                                            |

Aturan tambahan: tidak ada `selectAll()`/`returningAll()` di tabel yang punya kolom `numeric`, `date` atau `geometry`; pool template tidak mengatur `TimeZone` sesi, jadi SQL yang memotong hari memakai `date_bin` dengan origin eksplisit atau `AT TIME ZONE 'Asia/Makassar'`, tidak pernah `date_trunc` dengan zona sesi; urutkan menurut kolom waktu dengan `id` sebagai pemecah seri, tidak pernah `ORDER BY id` saja untuk arti "terbaru"; builder `where(col, "in", [])` menghasilkan SQL rusak, jadi kembalikan lebih awal untuk daftar kosong; identifier cuma dari konstanta lewat `sql.ref`/`sql.table`, `sql.raw`/`sql.lit` cuma untuk literal di kode (SEC-3); query panjang (seed, rollup) memberi `statementTimeoutMs` ke `createDatabase` atau `SET LOCAL statement_timeout` (default template 15 detik).

- [x] **Step 1: Tulis tes yang gagal**

```ts
// types.int.test.ts
it("pg returns numeric, int8 and count as strings", async () => {
  const { rows } = await sql`select 12.5::numeric as n, 3::int8 as b, count(*) as c from (values (1), (2)) v(x)`.execute(db);
  expect(rows[0]).toEqual({ n: "12.5", b: "3", c: "2" });
});
it("num and countInt return numbers", ...);                       // { n: 12.5, c: 2 }
it("a date arrives as local midnight, dateText keeps the day", async () => {
  const { rows } = await sql<{ d: Date; t: string }>`select '2026-11-05'::date as d, ${dateText(sql`'2026-11-05'::date`)} as t`.execute(db);
  expect([rows[0]?.d.getFullYear(), rows[0]?.d.getMonth(), rows[0]?.d.getDate()]).toEqual([2026, 10, 5]);
  expect(rows[0]?.t).toBe("2026-11-05");
});
it("jsonb keeps an array as JSON, a raw JS array is refused", ...); // jsonb([1, 2]) -> [1, 2]; sql`select ${[1, 2]}::jsonb` rejects { code: "22P02" }
it("geometry: raw is hex, helpers give GeoJSON and numbers", ...); // pointGeom(116.85, -0.62) mentah diawali "0101000020E6100000"; asGeoJson -> { type: "Point", coordinates: [116.85, -0.62] }; lon/lat -> 116.85/-0.62; ST_GeometryType(multiPolygonFromGeoJson(persegi)) = "ST_MultiPolygon", ST_SRID 4326
it("builder: num on a numeric column, dateParam in where", ...);   // withRollback: material T-M density 1.234 + shift_target 2026-11-05; select num(eb.ref("density_t_per_bcm")) = 1.234 (tanpa helper "1.234"); where("shift_date", "=", dateParam("2026-11-05")) 1 baris; dateText(eb.ref("shift_date")) = "2026-11-05"
// chunks.test.ts
expect([chunkSizeFor(31), chunkSizeFor(10)]).toEqual([2114, 6553]);
expect(chunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
expect(chunks([], 3)).toEqual([]);
expect(() => chunks([1], 0)).toThrow();
```

- [x] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project db` Expected: FAIL (`chunks` belum ada).
Run: `fnm exec --using=26.12.1 make test-integration` Expected: FAIL di `types.int.test.ts` (helper belum ada; tes "pg returns ... as strings" sudah lulus).

- [x] **Step 3: Implementasi helper di `geo.ts`, `values.ts`, `chunks.ts`**

Sumber `perspective-fms/packages/db/src/sql-helpers.ts:3-11` (`geomFromGeoJson`, `pointGeom`) dan cara baca lama `perspective-fms/packages/db/src/repo/site-geo.ts:40-57`, `repo/alerts.ts:54-55`; konversi tipe lama `perspective-fms/packages/db/src/client.ts:7-53` digantikan helper ini. Tulis tabel di atas ke `docs/fms-packages.md`.

- [x] **Step 4: Jalankan, pastikan lulus**

Run: dua perintah langkah 2. Expected: PASS.
Run: `fnm exec --using=26.12.1 make check` Expected: exit 0.

- [x] **Step 5: Commit**

```bash
fnm exec --using=26.12.1 git add packages/db docs/fms-packages.md pnpm-lock.yaml
fnm exec --using=26.12.1 git commit -m "feat(db): add Kysely helpers for PostGIS, jsonb, dates and numbers"
```

### Task 8: Ringkasan status harian (`unit_state_daily`)

**Files:**
- Create: `packages/db/src/state-daily.ts`
- Modify: `packages/db/src/index.ts`, `docs/fms-packages.md`
- Test: `packages/db/src/state-daily.int.test.ts`

**Interfaces:**
- Consumes: tugas 2 `productionDayStart`, `MS_PER_DAY`, `MS_PER_HOUR`; tugas 7 helper.
- Produces: `refreshStateDaily(db: Kysely<DB>, now: Date): Promise<number>` (jumlah hari baru, aman diulang), `stateSeconds(db: Kysely<DB>, from: Date, to: Date): Promise<RawBuilder<StateSecondsRow>>` (fragmen untuk `FROM (${fragment}) s`), `type StateSecondsRow = { unit_id: string; status: string; reason_code: string | null; operator_id: string | null; seconds: number }`. Dipakai seed (tugas 14), job 5 menit worker (P2), laporan (P6).

- [x] **Step 1: Tulis tes yang gagal**

Fixture di `withRollback`: `equipment_model` `T-MODEL` (`dump_truck`), `unit` `T-01`; `unit_state_log` A `operating` 2026-11-02T21:00Z sampai 2026-11-02T23:00Z (05.00 sampai 07.00 WITA 3 Nov, melewati batas hari produksi), B `standby` mulai 2026-11-04T02:00Z, terbuka; `shift_date`/`shift_code` dari `shiftAt`, `reason_code` dan `operator_id` null.

```ts
const NOW = new Date("2026-11-05T02:42:00.000Z");
it("rolls closed production days up once", ...);
// refreshStateDaily(trx, NOW) = 3; baris (day_start, seconds): 2026-11-01T22:00Z 3600, 2026-11-02T22:00Z 3600, 2026-11-03T22:00Z 72000; panggilan kedua = 0
it("gives the same rows when the session TimeZone is Asia/Jakarta", ...);
// sql`SET LOCAL TimeZone = 'Asia/Jakarta'` di trx yang sama sebelum refresh, hasil sama persis
it("stateSeconds joins daily rows and raw intervals", ...);
// sum(seconds) dari stateSeconds(trx, 2026-11-02T22:00Z, NOW) per status: operating 3600, standby 88920 (72000 harian + 16920 mentah); hasil sama setelah unit_state_daily dikosongkan (jalur mentah saja)
```

- [x] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 make test-integration` Expected: FAIL di `state-daily.int.test.ts` (fungsi belum ada).

- [x] **Step 3: Implementasi di `packages/db/src/state-daily.ts`**

Port `perspective-fms/packages/db/src/repo/state-daily.ts:14-62` ke tag `sql` Kysely: parameter `Date` lewat `${until}::timestamptz` seperti lama, `GRACE_MS` jadi `STATE_DAILY_GRACE_MS` (1 jam), `productionDayStart` dari domain. `stateSeconds` mengembalikan `RawBuilder` langsung (tanpa bungkus `{ query }`, `state-daily.ts:43-45` lama), gabungan bagian lewat ``sql.join(parts, sql` UNION ALL `)``.

- [x] **Step 4: Jalankan, pastikan lulus**

Run: perintah langkah 2. Expected: PASS.
Run: `fnm exec --using=26.12.1 make check` Expected: exit 0.

- [x] **Step 5: Commit**

```bash
fnm exec --using=26.12.1 git add packages/db docs/fms-packages.md
fnm exec --using=26.12.1 git commit -m "feat(db): port the daily unit state rollup"
```

### Task 9: Kontrak event live (`packages/contracts/src/live.ts`)

**Files:**
- Create: `packages/contracts/src/live-payloads.ts`, `packages/contracts/src/live.ts`
- Modify: `packages/contracts/src/index.ts`, `packages/contracts/package.json` (`@be-fms/domain@workspace:*`), `packages/contracts/tsconfig.json` (reference `../domain`), `docs/api.md` (bagian baru "Live events")
- Test: `packages/contracts/src/live.test.ts`

**Interfaces:**
- Consumes: tugas 2 enum.
- Produces: `uiEventSchema` (union diskriminasi `type`: 13 tipe bus + `snapshot`), `tabletEventSchema` (`snapshot`, `units`, `clock`, `cycle`, `zone`, `message`, `order`, `order_updated`, `breakdown_updated`), tipe `UiEvent`, `UiEventType`, `TabletEvent`; skema dan tipe payload di bawah. Dipakai `createBus` (tugas 11), SSE dan `filterForRole` (P3), `openapi.json` (P3, D8).

Payload (`z.strictObject`; waktu `z.iso.datetime()`; ID baris `z.uuid()` karena D12, dulu angka). Sumber bentuk: `perspective-fms/packages/shared/src/ui-events.ts:1-130` dan publisher lama (`apps/worker/src/processor.ts:491-500`, `apps/worker/src/dispatch.ts:29-40,189,226-237`, `apps/web/src/server/modules/chat/chat.repository.ts:5-16`, `chat.service.ts:95-99`, `apps/web/src/lib/orders.ts:3-14`, `dispatch.service.ts:177`, `demo.service.ts:196`):

| Skema                    | Field                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `unitLiteSchema`         | `id`, `lat`, `lon`, `spd`, `hdg` (number), `st` (`UNIT_STATUSES`), `act` (`UNIT_ACTIVITIES` nullable), `ld` (bool), `fl` (string nullable), `loc?` (string), `lim?` (number nullable), `ovs?` (bool)                                                                                                                                                                                                            |
| `unitLiveSchema`         | `unitLite` + `cls`, `modelId`, `reason` dan `operatorId` (string nullable), `limit`, `payload`, `fuelLph`, `hm` (number nullable), `ovs`, `ign` (bool), `zones` (string[]), `since`, `ts` (waktu), `rit` (int >= 0)                                                                                                                                                                                             |
| `clockEventSchema`       | `simTime` (waktu), `speed` (number > 0), `paused` (bool), `weather?` (`WEATHER_CONDITIONS`)                                                                                                                                                                                                                                                                                                                     |
| `fleetLiveSchema`        | `id`, `name`, `loaderId`, `material` (string), `active` (bool), `trucks` (string[]), `loadMin`, `cycleMinNoQueue`, `mf`, `queueMin`, `hangMin`, `ritase`, `volume`, `prodPerHour` (number)                                                                                                                                                                                                                      |
| `kpiShiftSchema`         | `shiftDate` (`z.iso.date()`), `shiftCode` (`SHIFT_CODES`), `shiftName`, `start`, `end`, `updatedAt` (waktu), `production` (record material -> `{ actual, target, unit, label }`), `ritase`, `fuelUsedL`, `overspeedToday`, `openAlerts` (number), `units` (`z.record(z.enum(UNIT_STATUSES), int)`), `pa`, `ma`, `ua`, `eu` (number nullable), `fuelRatio` (record -> number nullable), `fleets` (`fleetLive[]`) |
| `alertLiteSchema`        | `id` (uuid), `type`, `severity`, `status` (`ALERT_*`), `unitId`, `message`, `locationLabel` (string nullable), `title` (string), `createdAt` (waktu), `targetRoles` (string[]), `lat`, `lon` (number nullable)                                                                                                                                                                                                  |
| `cycleEventSchema`       | `id` (uuid nullable), `unitId`, `material` (string), `fleetId` (nullable), `payload` (number), `status` (`CYCLE_STATUSES`), `ts` (waktu), `rit` (int)                                                                                                                                                                                                                                                           |
| `zoneEventSchema`        | `unitId` (string, boleh kosong untuk toggle zona demo), `geofenceId`, `kind` (`enter`/`exit`), `ts`                                                                                                                                                                                                                                                                                                             |
| `messageDtoSchema`       | `id` (uuid), `conversationId`, `senderKind` (`MESSAGE_SENDER_KINDS`), `senderUserId`, `senderUnitId`, `senderName`, `quickCode` (nullable), `body`, `createdAt`, `readAt` (waktu nullable)                                                                                                                                                                                                                      |
| `messageReadSchema`      | `kind: "read"`, `conversationId`, `ids` (uuid[]), `readAt`, `reader` (`dispatcher`/`operator`)                                                                                                                                                                                                                                                                                                                  |
| `orderLiteSchema`        | `id` (uuid), `unitId`, `kind` (`ORDER_KINDS`), `fleetId` (nullable), `status` (`DISPATCH_ORDER_STATUSES`), `createdAt`, `acknowledgedAt`, `completedAt` (waktu nullable), `note?` (nullable), `target?` (`{ nodeId?, label?, reasonCode?, routeId?, lon?, lat? }` nullable)                                                                                                                                     |
| `order_updated` data     | `z.union([orderLiteSchema, { kind: "fleet", fleetId, active }, { kind: "reset" }])`                                                                                                                                                                                                                                                                                                                             |
| `suggestion` data        | `z.union([{ id, status: approved/rejected/expired }, { id, status: "open", reason, unitIds, fromFleetId, toFleetId, expected: record }])`                                                                                                                                                                                                                                                                       |
| `breakdownUpdatedSchema` | `id` (uuid), `unitId`, `status` (`BREAKDOWN_STATUSES`)                                                                                                                                                                                                                                                                                                                                                          |
| `siteChangedSchema`      | `kind` (`geofence`/`route`/`rules`), `id?`                                                                                                                                                                                                                                                                                                                                                                      |
| `snapshotSchema`         | `units` (`unitLive[]`), `kpi` (`kpiShift` nullable)                                                                                                                                                                                                                                                                                                                                                             |

Event: `{ type, data }`; `alert` dan `alert_updated` sama-sama `alertLiteSchema` lengkap. `tabletEventSchema` cuma 9 tipe yang ditangani tablet (`inventory-frontend.md` bagian tablet): P3 membuang tipe lain dari stream tablet; `alert` membawa `targetRoles` yang tidak perlu dilihat operator.

- [x] **Step 1: Tulis tes yang gagal**

```ts
const SAMPLES: Record<UiEventType, unknown> = { units: ..., clock: ..., kpi: ..., cycle: ..., zone: ..., alert: ..., alert_updated: ..., message: ..., order: ..., order_updated: ..., suggestion: ..., breakdown_updated: ..., site_changed: ..., snapshot: ... };
it("accepts one valid sample of each of the 14 types", () => {
  expect(Object.keys(SAMPLES)).toHaveLength(14);
  for (const sample of Object.values(SAMPLES)) expect(uiEventSchema.safeParse(sample).success).toBe(true);
});
it("refuses alert_updated with only id and status", () => expect(uiEventSchema.safeParse({ type: "alert_updated", data: { id: ALERT_ID, status: "resolved" } }).success).toBe(false));
it("refuses unknown keys and numeric ids", ...);           // unit lite + { x: 1 }; alert id 123
it("tablet stream carries 9 types", ...);                   // 9 sampel lulus; kpi, alert, alert_updated, suggestion, site_changed ditolak
it("order_updated has three shapes and message has two", ...);
```

- [x] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project contracts` Expected: FAIL, `./live.js` belum ada.

- [x] **Step 3: Implementasi**

Payload di `live-payloads.ts`, union + tipe di `live.ts` (tiap anggota event didefinisikan sekali, dipakai dua union), ekspor dari `index.ts`. `docs/api.md` "Live events": letak skema, 14 tipe, 9 tipe tablet, event cuma notifikasi dan klien selalu dapat `snapshot` saat connect (D5).

- [x] **Step 4: Jalankan, pastikan lulus**

Run: perintah langkah 2. Expected: PASS.
Run: `fnm exec --using=26.12.1 make check` Expected: exit 0; `make check-api-docs` tanpa perubahan `openapi.json` (belum ada route yang memakai skema ini).

- [x] **Step 5: Commit**

```bash
fnm exec --using=26.12.1 git add packages/contracts docs/api.md pnpm-lock.yaml
fnm exec --using=26.12.1 git commit -m "feat(contracts): add the live event schemas"
```

### Task 10: `packages/realtime` bagian 1: nama Redis, skema pesan, koneksi

**Files:**
- Create: `packages/realtime/package.json` (export `.` dan `./testing`), `packages/realtime/tsconfig.json`, `src/index.ts`, `src/channels.ts`, `src/messages/telemetry.ts`, `src/messages/ops-events.ts`, `src/messages/sim-commands.ts`, `src/messages/limits.ts`, `src/redis.ts`, `src/testing.ts`
- Modify: `tsconfig.json`, `vitest.config.ts`, `docs/DOCS-MAP.md`, `docs/fms-packages.md` (bagian "realtime")
- Test: `packages/realtime/src/channels.test.ts`, `messages.test.ts`, `redis.test.ts`, `redis.int.test.ts`

**Interfaces:**
- Consumes: tugas 1 `REDIS_URL`; tugas 2 enum dan `TelemetryV1`; core `ConfigError`, `Logger`, `AppConfig`.
- Produces (`@be-fms/realtime`):
  - `channels.ts`: `STREAMS`, `STREAM_MAXLEN`, `CONSUMER_GROUPS`, `CHANNELS`, `KEYS` sama persis dengan `perspective-fms/packages/shared/src/channels.ts:5-34`, ditambah `KEYS.loginAttempts(username)` = `rl:login:{username}` dan `KEYS.loginAttemptsIp(username, ip)` = `rl:login:{username}:{ip}` (dulu tertulis di `auth.service.ts`), dan `STREAM_DATA_FIELD = "d"` (dulu di `telemetry.ts:26`).
  - `telemetryV1Schema` (`satisfies` tipe domain `TelemetryV1`), `opsEventSchema` + `OpsEvent`, `OpsEventType` (14 tipe), `simCommandSchema` + `SimCommand` (15 perintah).
  - `createRedis(url, { name, logger, failFast? }): Redis` (master plan 6.1 + opsi `failFast` untuk CLI), `requireRedisUrl(config: Pick<AppConfig, "REDIS_URL">): string` (melempar `new ConfigError(["REDIS_URL"])`), re-export `type Redis`.
  - `@be-fms/realtime/testing`: `testRedisUrl(url: string, db: number): string`, `TEST_REDIS_DB = { realtime: 15, seed: 14 }`.

- [x] **Step 1: Paket dan tes yang gagal**

Skill `fms-package` untuk `realtime` (dependency `ioredis@6.0.0`, `zod@4.6.7`, `@be-fms/core`, `@be-fms/domain`, `@be-fms/contracts` (`workspace:*`); dev `@types/node@26.6.5`; unit + integration). Tes:

```ts
// channels.test.ts
expect(STREAMS).toEqual({ telemetryRaw: "tlm:raw", ops: "evt:ops" });
expect(STREAM_MAXLEN).toEqual({ telemetryRaw: 200_000, ops: 50_000 });
expect(CONSUMER_GROUPS).toEqual({ worker: "worker" });
expect([CHANNELS.simCommand, CHANNELS.uiEvents, CHANNELS.uiUnit("DT-204")]).toEqual(["cmd:sim", "ui:events", "ui:unit:DT-204"]);
expect([KEYS.liveUnit("DT-204"), KEYS.liveSnapshot, KEYS.liveKpiShift, KEYS.simClock, KEYS.simState, KEYS.workerState]).toEqual(["live:unit:DT-204", "live:snapshot", "live:kpi:shift", "sim:clock", "sim:state", "worker:state"]);
expect([KEYS.loginAttempts("dispatcher"), KEYS.loginAttemptsIp("dispatcher", "10.0.0.5"), STREAM_DATA_FIELD]).toEqual(["rl:login:dispatcher", "rl:login:dispatcher:10.0.0.5", "d"]);
// messages.test.ts: port 2 tes "skema pesan" dari perspective-fms/packages/shared/src/channels.test.ts:13-40, plus
expect([opsEventSchema.options.length, simCommandSchema.options.length]).toEqual([14, 15]);
expect(opsEventSchema.safeParse({ type: "breakdown_reported", ts: TS, actor: "dispatcher", unitId: "DT-101", breakdownId: 7, categoryCode: "B01" }).success).toBe(false);
expect(opsEventSchema.safeParse({ ..., breakdownId: newId() }).success).toBe(true);
expectTypeOf<z.infer<typeof telemetryV1Schema>>().toEqualTypeOf<TelemetryV1>();
// redis.test.ts
expect(() => requireRedisUrl({ REDIS_URL: undefined })).toThrow(ConfigError);
expect(testRedisUrl("redis://127.0.0.1:6381", 15)).toBe("redis://127.0.0.1:6381/15");
expect(testRedisUrl("redis://127.0.0.1:6381/0", 14)).toBe("redis://127.0.0.1:6381/14");
it("failFast rejects quickly and logs the error with the name", ...); // createRedis("redis://127.0.0.1:1", { name: "t", logger, failFast: true }): ping() rejects < 2 s, logger.warn dipanggil dengan { redis: "t" }
// redis.int.test.ts
it("connects with the fms-<name> connection name", ...);          // ping() = "PONG", client("GETNAME") = "fms-test-redis", lalu quit()
```

- [x] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project realtime` Expected: FAIL, modul belum ada.

- [x] **Step 3: Implementasi**

Port `channels.ts:5-34`, `telemetry.ts:4-26`, `events.ts:8-80` (`ops-events.ts`) dan `86-140` (`sim-commands.ts`); batas angka (`500`, `5000`, `0.25`, `60`, `5`, `3600`, `90`, `180`, `250`, `360`) ke `messages/limits.ts`. Perubahan D12: `breakdownId`, `orderId`, `sessionId` (ops) dan `breakdownId`, `orderId` (sim) jadi `z.uuid()`. `redis.ts` dari `perspective-fms/packages/shared/src/redis.ts:4-14`: URL dari argumen (bukan `process.env`), `connectionName: fms-<name>`, `maxRetriesPerRequest: null`, `enableReadyCheck: true`, `lazyConnect: false`, backoff 200 ms x 2^min(n, 6) maks 10 detik (konstanta bernama), `on("error")` -> `logger.warn({ err, redis: name }, "redis connection error")`; `failFast: true` = `maxRetriesPerRequest: 1` + tanpa reconnect (nilai seed lama `seed/run.ts:64`). Pemanggil menutup dengan `quit()` di `installShutdownSteps`. `docs/fms-packages.md` "realtime": nama cuma dari `channels.ts`, ID UUID, aturan DB logis tes.

- [x] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project realtime` Expected: PASS (3 tes lama + tes baru).
Run: `fnm exec --using=26.12.1 make test-integration` Expected: PASS, termasuk `realtime-int`.
Run: `fnm exec --using=26.12.1 make check` Expected: exit 0.

- [x] **Step 5: Commit**

```bash
fnm exec --using=26.12.1 git add packages/realtime tsconfig.json vitest.config.ts docs/DOCS-MAP.md docs/fms-packages.md pnpm-lock.yaml
fnm exec --using=26.12.1 git commit -m "feat(realtime): add Redis names, message schemas and the connection factory"
```

### Task 11: `packages/realtime` bagian 2: bus event dan stream

**Files:**
- Create: `packages/realtime/src/bus.ts`, `packages/realtime/src/streams.ts`
- Modify: `packages/realtime/src/index.ts`, `docs/fms-packages.md`
- Test: `packages/realtime/src/bus.int.test.ts`, `packages/realtime/src/streams.int.test.ts`

**Interfaces:**
- Consumes: tugas 9 `uiEventSchema`, `UiEvent`; tugas 10 `STREAMS`, `STREAM_MAXLEN`, `STREAM_DATA_FIELD`, `createRedis`.
- Produces:
  - `createBus(redis, { onError }): Bus` dengan `publish(channel: string, event: UiEvent): Promise<void>`, `subscribe(channels: string[], onEvent: (channel: string, event: UiEvent) => void): Promise<() => Promise<void>>`, `close(): Promise<void>`; `onError: (error: unknown, channel: string) => void` wajib (pesan rusak dan error handler dilaporkan, tidak ditelan). Dipakai `publishAfterCommit` dan `createSseHub` (P3), worker (P2).
  - `TELEMETRY_STREAM`, `OPS_STREAM` (`{ name, maxLen }` dari `channels.ts`), `type StreamEntry = { stream: string; id: string; data: unknown }`, `appendEntries(redis, stream: { name: string; maxLen: number }, payloads: readonly unknown[]): Promise<string[]>`, `ensureGroup(redis, stream: string, group: string): Promise<void>`, `readGroup(redis, read: { group; consumer; streams: readonly string[]; count; blockMs; from: "pending" | "new" }): Promise<StreamEntry[]>`, `ackEntries(redis, ack: { stream; group; ids: readonly string[] }): Promise<number>`, `claimStale(redis, claim: { stream; group; consumer; minIdleMs; count }): Promise<StreamEntry[]>`. Dipakai simulator (XADD) dan worker (konsumen) di P2.

Perilaku: `publish` = `uiEventSchema.parse(event)` lalu `PUBLISH channel JSON`; `subscribe` membuat satu koneksi subscriber (`redis.duplicate({ connectionName: <nama>-sub })`) saat pertama dipakai, `SUBSCRIBE` tiap channel sekali walau handler-nya banyak (hitung referensi), `UNSUBSCRIBE` saat handler terakhir pergi, pesan di-`JSON.parse` + `uiEventSchema.safeParse`, gagal -> `onError`, error handler ditangkap -> `onError`; `close` cuma menutup subscriber (koneksi utama milik pemanggil). `appendEntries`: `XADD <name> MAXLEN ~ <maxLen> * d <json>` di pipeline per 1.000 (batch simulator lama). `ensureGroup`: `XGROUP CREATE <stream> <group> $ MKSTREAM`, `BUSYGROUP` diabaikan. `readGroup`: `XREADGROUP GROUP g c COUNT n [BLOCK ms] STREAMS ... 0|>` (blocking butuh koneksi sendiri, seperti `worker-reader` lama), `NOGROUP` -> `ensureGroup` tiap stream lalu coba sekali lagi; field `d` di-`JSON.parse`, gagal atau tidak ada -> `data: undefined`. `ackEntries`: `XACK` per 1.000 id. `claimStale`: `XAUTOCLAIM` dari `0-0` sampai cursor `0-0` atau `count` tercapai. Balasan ioredis dibaca lewat type guard kecil, tanpa `as any`.

- [x] **Step 1: Tulis tes yang gagal**

Koneksi tes: `createRedis(testRedisUrl(requireRedisUrl(config), TEST_REDIS_DB.realtime), ...)`; channel `test:<newId()>`, stream `test:<newId()>:s`.

```ts
// bus.int.test.ts
it("delivers a valid event parsed", ...);                          // publish units -> handler dapat (channel, event) yang sama
it("refuses an incomplete alert_updated before Redis", async () => {
  await expect(bus.publish(channel, { type: "alert_updated", data: { id: newId(), status: "resolved" } } as never)).rejects.toThrow();
});
it("reports a malformed message and skips the handlers", ...);     // redis.publish(channel, "{bad") -> onError(error, channel), handler tidak dipanggil
it("shares one SUBSCRIBE between handlers", ...);                  // 2 handler: PUBSUB NUMSUB = 1; satu berhenti, yang lain tetap dapat; dua-duanya berhenti: 0
it("close quits the subscriber", ...);                             // CLIENT LIST tidak lagi memuat <nama>-sub
// streams.int.test.ts
it("appends with the d field", ...);                               // 3 payload -> XLEN 3, XRANGE field ["d", JSON]
it("trims to about maxLen", ...);                                  // 1.000 entri, maxLen 100 -> 100 <= XLEN < 300
it("ensureGroup creates the stream and can run twice", ...);
it("reads new, then pending, then nothing after ack", ...);
it("recreates a deleted group instead of throwing NOGROUP", ...);  // DEL stream lalu readGroup -> [] tanpa error
it("claimStale hands idle entries to another consumer", ...);      // minIdleMs 0; XPENDING pemilik jadi konsumen B
it("returns data undefined for a broken entry", ...);              // XADD field d = "{bad"
it("leaves database 0 alone", ...);                                // koneksi ke DB 0: EXISTS stream tes = 0
```

- [x] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 make test-integration` Expected: FAIL di dua file ini (modul belum ada).

- [x] **Step 3: Implementasi `bus.ts` dan `streams.ts`** sesuai "Perilaku" di atas (sumber: `perspective-fms/apps/simulator/src/publisher.ts:1-82`, `apps/worker/src/main.ts` loop baca `XREADGROUP`/`XACK`, `apps/web/src/server/realtime/hub.ts:1-58`).

- [x] **Step 4: Jalankan, pastikan lulus**

Run: perintah langkah 2. Expected: PASS.
Run: `fnm exec --using=26.12.1 make check` Expected: exit 0.

- [x] **Step 5: Commit**

```bash
fnm exec --using=26.12.1 git add packages/realtime docs/fms-packages.md
fnm exec --using=26.12.1 git commit -m "feat(realtime): add the event bus and stream helpers"
```

### Task 12: `packages/realtime` bagian 3: jam site (D15)

**Files:**
- Create: `packages/realtime/src/site-clock.ts`
- Modify: `packages/realtime/src/index.ts`, `docs/fms-packages.md`
- Test: `packages/realtime/src/site-clock.test.ts`, `packages/realtime/src/site-clock.int.test.ts`

**Interfaces:**
- Consumes: tugas 10 `KEYS.simClock`; core `Clock`.
- Produces: `createSiteClock({ redis, clock, refreshMs, onError? }): SiteClock` dengan `type SiteClock = Clock & { start(): Promise<void>; stop(): void; state(): { simTime: Date; speed: number; paused: boolean } }` (master plan 6.1 + `onError` opsional untuk hash rusak atau Redis gagal); `type SimClockState = { simTime: Date; speed: number; paused: boolean; weather?: WeatherCondition }`, `parseSimClock(hash: Record<string, string>): SimClockState | null`, `simClockFields(state: SimClockState): Record<string, string>` (satu sumber format hash `sim:clock`; simulator P2 menulis dengan ini). Service yang menulis waktu kejadian memakai `SiteClock`, infra memakai `systemClock` (D15).

Perilaku: `start()` membaca `HGETALL sim:clock` sekali (resolve setelah bacaan pertama), lalu tiap `refreshMs`; `observedAt` = `clock.now()` saat nilai `simTime` berubah. `now()`: tanpa data -> `clock.now()`; `paused` -> `simTime`; selain itu `simTime + min(clock.now() - observedAt, 2 x refreshMs) x speed` (batas ini yang membuat jam berhenti saat simulator mati, bukan terus berlari). Hash rusak atau Redis gagal: `onError(error)`, state terakhir dipakai terus (tanpa state = jatuh ke `clock`). `stop()` menghentikan interval. Hash: `simTime` ISO, `speed` angka, `paused` `"0"`/`"1"`, `weather` opsional (`perspective-fms/apps/simulator/src/publisher.ts` dan pembacaan `units.controller.siteNow()` lama).

- [x] **Step 1: Tulis tes yang gagal**

Jam tes bisa digeser: `let current = Date.parse("2026-11-05T02:00:00.000Z"); const clock = { now: () => new Date(current) };`. Redis DB 15.

```ts
// site-clock.test.ts
expect(simClockFields({ simTime: new Date("2026-11-05T02:00:00.000Z"), speed: 10, paused: true, weather: "cerah" })).toEqual({ simTime: "2026-11-05T02:00:00.000Z", speed: "10", paused: "1", weather: "cerah" });
expect(parseSimClock({})).toBeNull();
expect(parseSimClock({ simTime: "nope", speed: "1", paused: "0" })).toBeNull();
// site-clock.int.test.ts
it("falls back to the injected clock without sim:clock", ...);    // DEL; now() = clock.now(); state() speed 1, paused false
it("extrapolates by speed between reads", ...);                   // simTime 02:00:00Z, speed 10, refreshMs 1000; current += 500 -> now() 02:00:05.000Z
it("holds simTime while paused", ...);                            // paused 1; current += 5000 -> now() = simTime
it("stops running when sim:clock stops changing", ...);           // refreshMs 20, speed 10; current += 10_000 -> now() = simTime + 400 ms
it("picks up a new value on the next refresh", ...);              // HSET simTime baru -> vi.waitFor(state().simTime baru)
it("reports a malformed hash and keeps the fallback", ...);       // onError dipanggil, now() = clock.now()
it("stop ends the refresh", ...);                                 // setelah stop, HSET baru tidak terbaca dalam 5 x refreshMs
```

- [x] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project realtime` lalu `fnm exec --using=26.12.1 make test-integration` Expected: FAIL (modul belum ada).

- [x] **Step 3: Implementasi `createSiteClock`, `parseSimClock`, `simClockFields` di `site-clock.ts`** sesuai "Perilaku"; parse hash dengan Zod (`speed` positif, `paused` `"0"`/`"1"`, `simTime` ISO), `new Date(iso)` boleh (lint cuma melarang `new Date()` tanpa argumen).

- [x] **Step 4: Jalankan, pastikan lulus**

Run: dua perintah langkah 2. Expected: PASS.
Run: `fnm exec --using=26.12.1 make check` Expected: exit 0.

- [x] **Step 5: Commit**

```bash
fnm exec --using=26.12.1 git add packages/realtime docs/fms-packages.md
fnm exec --using=26.12.1 git commit -m "feat(realtime): add the site clock backed by sim:clock"
```

### Task 13: `packages/seed` bagian 1: master, CLI, `make seed`/`make reset`

**Files:**
- Create: `packages/seed/package.json` (script `seed`: `tsx --conditions=workspace-source src/cli.ts`, `start`: `node --enable-source-maps dist/cli.js`), `packages/seed/tsconfig.json`, `src/index.ts`, `src/cli.ts`, `src/args.ts`, `src/run.ts`, `src/seed-database.ts`, `src/clear.ts`, `src/hash.ts`, `src/seed.constants.ts`, `src/master/index.ts`, `src/master/people.ts`, `src/master/equipment.ts`, `src/master/site-geo.ts`, `src/master/routes.ts`, `src/master/fleets.ts`
- Modify: `project.mk` (target `seed`, `reset`, variabel `SEED_ARGS`), `tsconfig.json`, `vitest.config.ts`, `docs/DOCS-MAP.md` (baris `packages/seed/**` -> `docs/fms-packages.md`, `README.md`), `docs/fms-packages.md`, `README.md` (bagian "Database")
- Test: `packages/seed/src/args.test.ts`, `packages/seed/src/clear.int.test.ts`, `packages/seed/src/master/master.int.test.ts`

**Interfaces:**
- Consumes: tugas 1 config (`SIM_SEED`, `APP_ENV`), tugas 3 `loadSiteData`, tugas 6 `FMS_TABLES`, tugas 7 helper, tugas 8 `refreshStateDaily`, tugas 10 `createRedis`, `requireRedisUrl`, `KEYS`, `STREAMS`; core `createDatabase`, `withTransaction`, `systemClock`, `createLogger`.
- Produces: `parseSeedArgs(argv: readonly string[]): SeedArgs` (`{ only?: "master"; days: number; force: boolean }`), `runSeed(deps: SeedDeps, args: SeedArgs): Promise<SeedReport>` (`SeedDeps = { db; redis; clock; logger; site; appEnv; seed }`, `SeedReport = { counts: Record<string, number>; stateDays: number; durationMs: number }`), `seedDatabase(trx: Transaction<DB>, input: SeedInput): Promise<Record<string, number>>` (`SeedInput = { site: SiteData; now: Date; days: number; seed: number; only?: "master"; hashes: Map<string, string> }`), `clearLiveState(redis): Promise<void>`, `hashSecrets(site): Promise<Map<string, string>>`; target `make seed` (`SEED_ARGS`), `make reset`. CLI jalan dari `dist/cli.js` dengan `DATABASE_URL` + `REDIS_URL` saja, untuk `make seed-docker` P8.

Keputusan:
- Seed tersambung sebagai `app` (`DATABASE_URL`, `scripts/db-safety.mjs DATABASE_URL` menolak host non-lokal) dan mengosongkan tabel dengan `DELETE FROM` urutan `FMS_TABLES` di dalam transaksi seed (tidak ada hak `TRUNCATE`; siklus FK `fleet` <-> `route` aman karena `route_fleet_fk` deferred sampai commit). `audit_log`, `outbox`, `idempotency_keys` dan pg-boss tidak disentuh.
- Satu transaksi untuk hapus + master + histori: seed yang gagal di tengah meninggalkan data lama utuh. Setelah commit: `clearLiveState`, `refreshStateDaily(db, now)`, `ANALYZE` tabel `FMS_TABLES` (hak `MAINTAIN`, tugas 6).
- Pool seed: `createDatabase(DATABASE_URL, { max: 2, statementTimeoutMs: 120_000 })` (konstanta bernama), karena `DELETE` telemetri hasil `make dev` berhari-hari bisa lewat 15 detik.
- Hash bcrypt cost 12 (D4; seed lama 10), dihitung sebelum transaksi dibuka, sekali per teks (`users.password_demo`, `pin_demo ?? "1234"`).
- `APP_ENV=prod` ditolak tanpa `--force` (seed menghapus semua baris FMS); P8 memutuskan pemakaian di server.
- `--days` 1..60, default 30 (dulu env `HISTORY_DAYS`); `--only=master` melewati histori; seed PRNG dari `config.SIM_SEED`.
- `clearLiveState`: `DEL tlm:raw evt:ops sim:state sim:clock worker:state` + `SCAN MATCH live:* COUNT 100` lalu `DEL` (seed lama memakai `KEYS`, yang memblokir Redis).
- Logger: `createLogger({ config, source: "worker" }).child({ component: "seed" })` (`LogSource` template tidak punya nilai untuk CLI); baris akhir `seed finished` dengan `counts` dan `durationMs` (selisih `clock.now()`).

```make
.PHONY: infra-up infra-down seed reset
# Extra seed flags, for example make seed SEED_ARGS="--only=master" or SEED_ARGS="--days=7".
SEED_ARGS ?=

seed: infra-up ## Seed the local DB (master data, site map, 30 days of history) and clear live Redis keys; stop make dev first
	@$(DB_ENV) bash -c 'node scripts/db-safety.mjs DATABASE_URL && pnpm --filter @be-fms/seed run seed $(SEED_ARGS)'

reset: db-reset ## Drop and rebuild the local DB from the migrations, then seed it; stop make dev first
	@$(MAKE) --no-print-directory seed
```

(Baris resep diawali tab. Baris `.PHONY` lama diganti baris ini.)

- [x] **Step 1: Paket dan tes yang gagal**

Skill `fms-package` untuk `seed` (dependency `bcryptjs@3.0.3`, `kysely@0.29.7`, `zod@4.6.7`, `@be-fms/core`, `@be-fms/db`, `@be-fms/domain`, `@be-fms/realtime`, `@be-fms/site-data` (`workspace:*`); dev `tsx@4.23.15`, `@types/node@26.6.5`; unit + integration). Tes:

```ts
// args.test.ts
expect(parseSeedArgs([])).toEqual({ days: 30, force: false });
expect(parseSeedArgs(["--only=master", "--days=7"])).toEqual({ only: "master", days: 7, force: false });
for (const bad of [["--days=0"], ["--days=61"], ["--only=history"], ["--bogus"]]) expect(() => parseSeedArgs(bad)).toThrow();
// master.int.test.ts (withRollback, now = 2026-11-05T02:42:00.000Z, days 1, only "master")
expect(counts).toEqual({ app_user: 5, material: 2, equipment_model: 12, unit: 38, operator: 80, unit_roster: 76, delay_code: 18, breakdown_category: 9, road_node: 22, road_segment: 21, km_marker: 12, geofence: 31, route: 37, camera: 6, fleet: 5, fleet_assignment: 26, shift_target: 16, conversation: 42 });
it("builds every route as one LineString and geofences as MultiPolygon 4326", ...);
it("hashes the demo password with cost 12", ...);              // hash dispatcher cocok /^\$2[ab]\$12\$/ dan bcrypt.compare("demo1234") true
it("seeding twice in one transaction gives the same counts", ...);
// clear.int.test.ts (Redis DB 14)
it("removes streams, sim and worker state and every live:* key, nothing else", ...); // keep:me tetap ada
```

`shift_target` 16 = (1 hari + 3) x 2 shift x 2 material (`master.ts:296-307` lama: dari `-days-1` sampai `+1`); untuk 30 hari jadi 132.

- [x] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project seed` lalu `fnm exec --using=26.12.1 make test-integration` Expected: FAIL (modul belum ada).

- [x] **Step 3: Implementasi**

Port `perspective-fms/packages/db/src/seed/master.ts:75-328` dipecah per kelompok tabel: `people.ts` (app_user, operator, unit_roster: `79-90`, `134-160`), `equipment.ts` (material, equipment_model, unit, delay_code, breakdown_category: `92-132`, `162-173`, `mttr_min` lewat `int4range(lo, hi, '[]')`), `site-geo.ts` (road_node, road_segment, km_marker, geofence, camera: `175-223`, `256-266`; satu helper untuk properti fitur supaya `dup-check` tidak menemukan klon), `routes.ts` (`225-254`: insert, `UPDATE ... ST_LineMerge(ST_Collect(...))` di tag `sql` apa adanya, cek rute rusak dengan `countInt()`), `fleets.ts` (fleet, fleet_assignment, shift_target, conversation: `268-327`). Insert lewat builder Kysely dengan `jsonb()`, `geomFromGeoJson()`, `multiPolygonFromGeoJson()`; `run.ts` dan `cli.ts` dari `perspective-fms/packages/db/src/seed/run.ts:16-81` dengan keputusan di atas; `cli.ts` memakai `node:util` `parseArgs` lewat `parseSeedArgs`, menutup DB dan Redis di `finally`, `process.exitCode = 1` saat gagal. README "Database": `make seed`, `make seed SEED_ARGS=...`, `make reset`, hentikan `make dev` dulu. `docs/fms-packages.md` "seed": urutan kerja, keputusan di atas.

- [x] **Step 4: Jalankan, pastikan lulus**

Run: dua perintah langkah 2. Expected: PASS.
Run: `fnm exec --using=26.12.1 make seed SEED_ARGS=--only=master` Expected: exit 0, log `seed finished` dengan hitungan sama dengan tes, kecuali `shift_target` = 132 (default 30 hari).
Run: `fnm exec --using=26.12.1 make check` Expected: exit 0.

- [x] **Step 5: Commit**

```bash
fnm exec --using=26.12.1 git add packages/seed project.mk tsconfig.json vitest.config.ts docs/DOCS-MAP.md docs/fms-packages.md README.md pnpm-lock.yaml
fnm exec --using=26.12.1 git commit -m "feat(seed): seed master data and the site map with make seed"
```

### Task 14: `packages/seed` bagian 2: histori 30 hari

**Files:**
- Create (sementara, dihapus sebelum commit): `packages/seed/src/history/legacy.ts`
- Create: `packages/seed/src/history/types.ts`, `history.constants.ts`, `fuel.ts`, `shift-plan.ts`, `trucks.ts`, `breakdowns.ts`, `loaders.ts`, `overspeed.ts`, `support.ts`, `generate.ts`, `write.ts`
- Create: `.claude/skills/port-large-file/SKILL.md`
- Modify: `packages/seed/src/seed-database.ts`, `packages/seed/src/index.ts`, `docs/fms-packages.md`
- Test: `packages/seed/src/history/generate.test.ts` (+ `__snapshots__/generate.test.ts.snap`), `packages/seed/src/history/history.int.test.ts`

**Interfaces:**
- Consumes: tugas 2 `Rng`, `shiftAt`, `shiftByDate`, `siteDate`; tugas 4 `createLocator`; tugas 3 `SiteData`; tugas 7 `chunks`, `chunkSizeFor`, `pointGeom`, `jsonb`; core `newId`.
- Produces: `generateHistory(input: { site: SiteData; now: Date; days: number; seed: number; newId: () => string }): HistoryRows` (murni, deterministik untuk input sama kecuali ID), `writeHistory(trx: Transaction<DB>, rows: HistoryRows): Promise<Record<string, number>>`; `seedDatabase` memanggil keduanya kecuali `only: "master"`.

Keputusan: ID `breakdown`, `overspeed_event`, `refuel_event` dan `alert` dibuat di JS (`newId`) supaya `alert.ref_id` dan `alert_activity.alert_id` terisi langsung (seed lama mencari ulang dengan subquery per alert, `history.ts:730-747`); tabel lain memakai `DEFAULT uuidv7()`. ID tidak memakai `Rng` supaya urutan angka acak sama dengan kode lama.

- [x] **Step 1: Kunci perilaku lama dulu**

Buat `history/legacy.ts` = `perspective-fms/packages/db/src/seed/history.ts` dengan dua ubahan saja: import ke `@be-fms/domain` dan nilai dari `loadSiteData()` (pengganti `masterFiles`/`siteFiles`/`loadSiteConfig`); bagian tulis `history.ts:622-758` diganti `return` array yang akan ditulis (`stateRows` dan `fuelRows` tetap dipetakan seperti `624-640` dan `669-686`, plus `cycles`, `refuels`, `breakdowns`, `overspeeds`, `alerts`, `weather`). Tulis `generate.test.ts` dengan `summarize(rows)`: jumlah per array, `sum(cycles.payload)` dan `sum(fuelRows.fuel_used_l)` dibulatkan 2 desimal, jumlah alert per `type`, baris pertama `stateRows`, baris terakhir `cycles` (tanpa ID), untuk `now = 2026-11-05T02:42:00.000Z`, `days = 2`, `seed = 42`.
Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project seed` Expected: PASS, snapshot tertulis dari kode lama.

- [x] **Step 2: Pecah dan sambungkan**

`generate.ts` merakit loop shift `history.ts:143-589`; helper per tanggung jawab: `fuel.ts` (`addFuel` `110-136`), `shift-plan.ts` (efisiensi, hujan, ISHOMA, truk breakdown `144-178`), `trucks.ts` (siklus truk, isi BBM + alert selisih `180-380`), `breakdowns.ts` (`381-429`), `loaders.ts` (`432-499`), `overspeed.ts` (`502-587`), `support.ts` (`591-620`), konstanta peluang dan rentang ke `history.constants.ts`, `Rng` dari domain (`seed * 7919 + 13` jadi konstanta bernama). Urutan panggilan `Rng` tidak boleh berubah. `write.ts` menggantikan `622-758`: insert builder per tabel lewat `chunks(rows, chunkSizeFor(kolom))`, `geom` dari `pointGeom(lon, lat)`, `alert_activity` dengan `alert_id` dari baris alert. Ubah `generate.test.ts` memanggil `generateHistory` (adaptor `summarize` untuk bentuk baru); tambah tes "same input, same summary" dan "different seed, different summary".

- [x] **Step 3: Tes integrasi**

```ts
// history.int.test.ts (withRollback: seedMaster lalu writeHistory, now 2026-11-05T02:42:00.000Z, days 1)
it("writes every generated row", ...);                 // count per tabel = panjang array HistoryRows
it("links every alert to its source row", ...);        // alert dengan ref_table breakdown/overspeed_event/refuel_event: join ke tabelnya = jumlah alert itu
it("rolls the history up per production day", ...);   // refreshStateDaily(trx, now) = 1
```

- [x] **Step 4: Jalankan, pastikan lulus**

Hapus salinan: `fnm exec --using=26.12.1 rm packages/seed/src/history/legacy.ts`.
Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project seed` Expected: PASS, snapshot tidak berubah (tanpa `-u`).
Run: `fnm exec --using=26.12.1 make test-integration` Expected: PASS.

- [x] **Step 5: Skill `port-large-file`**

Pakai skill `write-skill` untuk `.claude/skills/port-large-file/SKILL.md` (tanpa efek samping): salinan lama sementara dengan ubahan import saja, tes karakterisasi + snapshot dari salinan itu, pecah per resep 7.3 (`00-master-plan.md`), snapshot harus sama tanpa `-u`, salinan dihapus sebelum commit. Ini kedua kalinya (tugas 5, tugas ini) dan P2 memakainya untuk `engine.ts` (1.712 baris) dan `processor.ts` (849 baris).

- [x] **Step 6: Seed penuh dan waktunya**

Run: `fnm exec --using=26.12.1 make seed` Expected: exit 0; baris `seed finished` dengan `durationMs` <= 60000 (README lama: sekitar 30 detik; `05-data-model.md`: histori < 60 detik) dan hitungan sekitar run lama 31 Okt (31 ribu `cycle`, 150 sampai 250 ribu `unit_state_log`, 25 ribu `fuel_hourly`). Catat angka persisnya untuk PROGRESS.
Run: `fnm exec --using=26.12.1 pnpm exec tsc -b packages/seed` lalu `fnm exec --using=26.12.1 node scripts/db-env.mjs node packages/seed/dist/cli.js --only=master` Expected: exit 0 (jalur `dist` untuk image P8).
Run: `fnm exec --using=26.12.1 make check` Expected: exit 0.

- [x] **Step 7: Commit**

`docs/fms-packages.md` "seed": histori (isi, deterministik, waktu terukur).

```bash
fnm exec --using=26.12.1 git add packages/seed .claude/skills/port-large-file docs/fms-packages.md
fnm exec --using=26.12.1 git commit -m "feat(seed): generate 30 days of history with bulk inserts"
```

### Task 15: Gerbang P1

**Files:**
- Modify: `docs/PROGRESS.md` (entri P1, format template), `docs/TODO.md` (P1 keluar, P2 masuk "Now", butir "move to template"), `CLAUDE.md` (bagian proyek "10. FMS" dari P0: paket baru, `make seed`/`make reset`, DB logis Redis untuk tes, tautan `docs/fms-packages.md`), `README.md`, `docs/DOCS-MAP.md` (cek baris lima paket)
- Modify: `/Users/nexiomacbookpro/Desktop/Tools/Perspective/perspective-fms/docs/migration/P1-be-foundation.md` (kotak centang file ini saja)

**Interfaces:**
- Consumes: tugas 1 sampai 14.
- Produces: `dev` lokal dengan merge `feat/p1-foundation`; P2 dan P3 mulai dari sini.

- [x] **Step 1: Gerbang (master plan 8.1)**

Run satu per satu:
`fnm exec --using=26.12.1 make check` Expected: exit 0.
`fnm exec --using=26.12.1 make db-check` Expected: exit 0.
`fnm exec --using=26.12.1 make test-integration` Expected: exit 0, proyek `core-int`, `api-int`, `worker-int`, `db-int`, `realtime-int`, `seed-int` lulus.
`fnm exec --using=26.12.1 pnpm exec vitest run --project domain` Expected: 0 gagal; 50 tes lama (52 dikurangi 2 tes format khusus FE) + tes baru.
`fnm exec --using=26.12.1 pnpm exec vitest run --project realtime --project site-data` Expected: 0 gagal; 8 dari 9 tes lama `packages/shared` ada di sini (tes `resolveRepoPath` hilang bersama fungsinya).

- [x] **Step 2: Seed dua kali dan reset**

Run: `fnm exec --using=26.12.1 make seed` dua kali berturut-turut. Expected: dua-duanya exit 0, `durationMs` <= 60000, hitungan master sama.
Run: `fnm exec --using=26.12.1 docker compose exec -T postgres psql -U postgres -d be-fms -Atc "select count(*) from unit"` Expected: `38`.
Run: `fnm exec --using=26.12.1 make reset` Expected: exit 0.

- [x] **Step 3: Docs**

`docs/PROGRESS.md`: entri `<tanggal kerja> · be · P1 foundation` di paling atas (Hasil, Tes dengan angka dari langkah 1 dan 2, Butuh dari lu, Next: P2 dan P3, Decisions: ringkasan bagian "Asumsi" di bawah). `docs/TODO.md` bagian Next berisi butir "move to template" yang ditambah fase ini (workspace-source di `new-module`, config per proses, `db-types` mengecualikan tabel extension). Jalankan agen `docs-sync` dengan daftar file yang berubah sejak `dev`; perbaiki temuannya.

```bash
fnm exec --using=26.12.1 git add docs/PROGRESS.md docs/TODO.md CLAUDE.md README.md docs/DOCS-MAP.md docs/fms-packages.md
fnm exec --using=26.12.1 git commit -m "docs: record the P1 foundation"
```

- [ ] **Step 4: Merge**

```bash
fnm exec --using=26.12.1 git checkout dev
fnm exec --using=26.12.1 git merge --no-ff feat/p1-foundation -m "chore: merge p1 foundation"
```

Expected: `fnm exec --using=26.12.1 make check` di `dev` exit 0. Tidak ada push.

- [x] **Step 5: Laporan**

Centang kotak file ini; laporan akhir ke Abel format 4 bagian (Hasil, Tes, Butuh dari lu, Next), sebut skill baru `fms-package` dan `port-large-file`.

---

## Interface baru untuk master plan

- `@be-fms/db` (`packages/db`, tidak ada di bagian 4.1): helper Kysely `pointGeom`, `geomFromGeoJson`, `multiPolygonFromGeoJson`, `asGeoJson`, `lon`, `lat`, `jsonb`, `dateText`, `dateParam`, `num`, `countInt`, `chunks`, `chunkSizeFor`, `FMS_TABLES`; query bersama `refreshStateDaily(db, now)`, `stateSeconds(db, from, to)`. Rumah SQL yang dipakai lebih dari satu app (padanan `perspective-fms/packages/db/src/repo/*`): P2/P3 memindahkan `alerts.ts`, `breakdowns.ts`, `settings.ts`, `site-geo.ts` ke sini. Pola tipe dan query di `be-fms/docs/fms-packages.md` bagian "db: pola query" berlaku untuk semua fase.
- `@be-fms/domain`: enum (`UNIT_STATUSES` ... `MESSAGE_SENDER_KINDS`, nama `DISPATCH_ORDER_STATUSES`), `type TelemetryV1`, `Rng`, `productionDayStart`, formatter BE dengan parameter `locale`; `new TelemetryInterpreter({ proj, geofences, roads, dumpPoints, rules? })` (objek opsi).
- `@be-fms/realtime`: `requireRedisUrl(config)`, `createRedis(url, { name, logger, failFast? })`, `createBus(redis, { onError })` (parameter kedua wajib dan metode `close()` ditambahkan pada bentuk 6.1), `appendEntries`, `ensureGroup`, `readGroup`, `ackEntries`, `claimStale`, `TELEMETRY_STREAM`, `OPS_STREAM`, `createSiteClock({ redis, clock, refreshMs, onError? })`, `parseSimClock`, `simClockFields`, `KEYS.loginAttempts`, `KEYS.loginAttemptsIp`, `STREAM_DATA_FIELD` di `channels.ts`; `@be-fms/realtime/testing` (`testRedisUrl`, `TEST_REDIS_DB`).
- `@be-fms/site-data`: bentuk `SiteData` (field `config` = `site.json`), `ACCESS_ALL`, helper pengaturan (`ruleOverridesSchema`, `mergeRules`, ...).
- `@be-fms/contracts`: skema payload live (`unitLiteSchema`, `unitLiveSchema`, `clockEventSchema`, `kpiShiftSchema`, `fleetLiveSchema`, `alertLiteSchema`, `orderLiteSchema`, `messageDtoSchema`, ...), `uiEventSchema` termasuk `snapshot`, `tabletEventSchema` 9 tipe.
- `@be-fms/seed`: `seedDatabase`, `runSeed`, `clearLiveState`, CLI (`--only=master`, `--days`, `--force`) dari `dist/cli.js`; `make seed` (`SEED_ARGS`), `make reset`.
- Semua ID baris di pesan Redis dan event live (`breakdownId`, `orderId`, `sessionId`, ID alert/pesan/order) adalah UUID string (akibat D12).
- Catatan D19: formatter FE dipindah P4 dari repo lama (6.2); `be-fms/packages/domain` cuma menyimpan formatter yang dipakai BE.

## Asumsi

1. Semua kunci config proyek punya default atau opsional, karena tes config template dan `openapi-document.ts` mem-parse env tanpa kunci proyek; `REDIS_URL` dicek di proses pemakai. `DEMO_PANEL_ENABLED` default `false` (lama `true`), `.env.example` lokal `true`.
2. Simulator (P2) tetap butuh `DATABASE_URL`/`MIGRATOR_DATABASE_URL` di env karena `loadProcessConfig()` mem-parse seluruh skema; dicatat "move to template".
3. `DEFAULT now()` dibuang dari lima kolom waktu kejadian site; tetap di kolom catatan master.
4. Tabel FMS tanpa `tenant_id` (D13).
5. `app` memegang DML default + `MAINTAIN`, tanpa `TRUNCATE`; cuma `UPDATE` di `alert_activity` yang dicabut; seed jalan sebagai `app` dan mengosongkan tabel dengan `DELETE`.
6. Guard PostGIS di migrasi pertama menggantikan `CREATE EXTENSION`.
7. Formatter dibagi BE/FE (tugas 2); 2 tes format lama pindah ke P4, jadi `be-fms` memegang 50 dari 52 tes domain lama.
8. `tabletEventSchema` 9 tipe; P3 membuang `alert`, `alert_updated`, `kpi`, `suggestion`, `site_changed` dari stream tablet.
9. Seed: bcrypt cost 12 (D4), ID JS untuk baris yang dirujuk alert, `SCAN` pengganti `KEYS`, satu transaksi untuk hapus + master + histori, tolak `APP_ENV=prod` tanpa `--force`.
10. Tes graf dan lokasi domain membaca file `packages/site-data/site` lewat path (tanpa dependensi paket) supaya tidak ada siklus `domain <-> site-data`.
11. `loadSiteData()` memberi satu objek bersama; pemakai yang mengubah aturan meng-clone dulu.
12. Jam site mengekstrapolasi paling jauh `2 x refreshMs` waktu nyata setelah `simTime` terakhir berubah.
13. File data site disimpan byte-per-byte dan dikecualikan dari Prettier dan jscpd.
