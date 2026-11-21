# Master plan: perspective-fms pindah ke `be-fms` + `fe-fms`

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** semua yang bisa dilakukan repo `perspective-fms` sekarang (control room, tablet, simulator 38 unit, worker telemetri, laporan) jalan di dua repo baru dari project-template: `be-fms` (api + worker + simulator) dan `fe-fms` (web), dengan standar template (lint ketat, tes, Docker, kontrak API bertipe).

**Architecture:** browser cuma bicara ke `fe-fms` (satu origin). `fe-fms` meneruskan `/api/*` ke `be-fms` lewat route handler pass-through, jadi tidak ada CORS dan cookie login tetap first-party. `be-fms` memakai Fastify (template) untuk REST + SSE, pg-boss (template) + konsumen Redis stream untuk worker, Postgres 18 + PostGIS, dan Redis 7 untuk telemetri dan event live. Kontrak API satu sumber: Zod di `be-fms/packages/contracts` jadi `openapi.json`, lalu `fe-fms` membuat client bertipe dari salinan file itu.

**Tech Stack:** Node 26.12.1, pnpm 12.15.0, TypeScript strict, Fastify + fastify-type-provider-zod, Kysely + dbmate, pg-boss, ioredis, Next.js (App Router) + React 19 + next-intl + openapi-fetch, Tailwind v4 + shadcn/ui, MapLibre GL v5, ECharts, Zustand, TanStack Query/Table, Vitest, Playwright.

**Spec:** perilaku yang harus sama ada di repo lama: `perspective-fms/docs/01-brief.md` sampai `09-deploy.md` (terutama `02-features.md`, `03-domain-mining.md`, `04-architecture.md`, `06-design-system.md`, `07-simulator.md`). Inventaris kode lama: `docs/migration/inventory-backend.md` dan `docs/migration/inventory-frontend.md`. Aturan kode baru: `docs/CODING-STANDARD.md` di repo hasil generate.

**Catatan 12 Nov 2026:** halaman Unit (`/units`, `/units/[id]`), kunci akses `units`, dan API `/api/units/summary|export|:id/performance|fuel|safety|maintenance` dibuat sesudah inventaris 4 Nov, jadi belum ada di dua inventaris itu (hanya ada catatan di bagian atasnya). Rinciannya di `02-features.md` bagian A2b dan `04-architecture.md`; perlu ikut dimigrasi ke `be-fms` dan `fe-fms` (P6 modul units, P7 halaman).

Status: rencana dibuat 4 Nov 2026 malam atas permintaan Abel ("langsung BE & FE dari tahap 0 sampai selesai"). Ini menggantikan urutan lama di `docs/10-migration-plan.md` (yang menunggu template dulu dan mulai setelah pitching). Repo `perspective-fms` tetap jadi demo pitching (November 2026; PoC Januari 2027, live awal Q2 2027) dan tidak diubah, selain folder `docs/migration/` ini.

---

## 1. Target pagi dan target selesai

- **Patokan pagi (akhir fase P5):** login control room, Peta Live dengan 38 unit bergerak dari simulator lewat worker dan SSE, KPI shift jalan, dan tablet bisa pairing + PIN + lihat peta navigasi. Semua lokal di MacBook, dua repo jalan berdampingan.
- **Selesai (akhir fase P8):** semua halaman dan endpoint di `04-architecture.md` bagian 6 ada, e2e smoke (11 skenario lama) lulus melawan image Docker, angka `sim-check` sama dengan repo lama, panduan server buat Bang Aldyn tertulis.
- Realistisnya P0 sampai P8 lebih dari satu malam. Urutan fase dibuat supaya tiap akhir fase sudah bisa dites, jadi berhenti di fase mana pun tetap meninggalkan sesuatu yang jalan.

## 2. Keputusan (default yang dipakai, Abel boleh ubah)

Tiap keputusan jadi ADR di repo yang bersangkutan pada fase P0 (`docs/adr/000N-<judul>.md`, pakai skill `write-adr`). Tanda **[cek Abel]** = default yang masuk akal tapi mahal kalau mau dibalik setelah P3.

| #   | Keputusan                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Kenapa                                                                                                                                                                                                               |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Dua repo: `be-fms` (komponen `api, worker`, database `postgres`) dan `fe-fms` (komponen `web`, database `none`), lokasi `~/Desktop/Tools/Perspective/be-fms` dan `~/Desktop/Tools/Perspective/fe-fms`, nanti di GitHub `perspective-team/be-fms` dan `perspective-team/fe-fms` (private).                                                                                                                                                                                                                                           | Permintaan Abel 4 Nov. Ditaruh di sebelah repo lama supaya gampang dibandingkan.                                                                                                                                     |
| D2  | Template dikunci ke commit `2ae6feb71bc026c01c68fa798500dc31557b7e96` (branch `main` project-template, sudah ada plan 5 Docker dan plan 6 GHCR). Bukan tag `v0.4.0`.                                                                                                                                                                                                                                                                                                                                                                | `new-project` biasa mengambil tag terbaru (`v0.4.0`), yang belum punya Docker dan rilis GHCR. Nanti naik versi lewat `make template-update`.                                                                         |
| D3  | Satu origin. Browser cuma ke `fe-fms`. `fe-fms` punya `apps/web/src/app/api/[...path]/route.ts` yang meneruskan request (termasuk SSE) ke `be-fms` dengan `BE_API_URL` yang dibaca saat runtime. Semua route FMS di `be-fms` tetap di bawah `/api/...` sama seperti repo lama. Reverse proxy di server boleh langsung mengarahkan `/api/` ke `be-fms` (path sama, tidak perlu rewrite).                                                                                                                                             | Tidak perlu CORS, cookie tidak lintas situs, T9 di rencana lama jadi sederhana. Image web dibangun sekali untuk semua environment.                                                                                   |
| D4  | Login sendiri di `be-fms` (bukan Better Auth): session di database (token acak 32 byte di cookie `fms_session`, yang disimpan cuma hash SHA-256), password `bcryptjs` cost 12, cookie `httpOnly`, `SameSite=Lax`, `Secure` di luar lokal, `Path=/`. Tablet: cookie `fms_tablet` dengan session jenis `tablet` yang terikat ke unit + operator. Cek `Origin`/`Sec-Fetch-Site` untuk method yang mengubah data. Rate limit login + kunci sementara setelah gagal berulang. Audit log untuk login, logout, gagal login. **[cek Abel]** | Better Auth di template baru jalan di branch `feat/plan-auth` dan belum dirilis. FMS butuh login PIN tablet yang tidak ada di Better Auth. Session di DB bisa dicabut, beda dengan iron-session.                     |
| D5  | Event live adalah notifikasi, sumber kebenaran tetap database. Service menulis DB dalam transaksi, lalu publish ke Redis **setelah commit**. Klien selalu dapat snapshot saat (re)connect. Outbox template tetap dipakai untuk efek samping yang harus pasti terjadi (bukan untuk event UI).                                                                                                                                                                                                                                        | Outbox template lewat pg-boss bisa telat sampai sekitar 3 detik (relay 1 detik + polling job 2 detik). Terlalu lambat buat chat, dispatch, dan status.                                                               |
| D6  | PostGIS lewat `compose.fms.yml` (punya proyek) yang mengganti image postgres jadi image PostGIS multi-arch untuk Postgres 18 dan menambah Redis. `project.mk` meng-export `COMPOSE_FILE := compose.yml:compose.fms.yml`, jadi semua target `make` template ikut. Extension `postgis` dibuat superuser di `template1` lewat init proyek, supaya database lokal, test, dan scratch `db-check` ikut punya.                                                                                                                             | `compose.yml`, `db/init/**`, `Dockerfile`, `Makefile`, `make/**`, `.github/workflows/**`, `scripts/**`, `packages/core/**` adalah milik template (lihat `.template-owned`). Diubah = konflik tiap `template-update`. |
| D7  | Simulator jadi app milik proyek `be-fms/apps/simulator` dengan `apps/simulator/Dockerfile` sendiri dan target `make sim-build`. Image simulator belum ikut rilis GHCR template.                                                                                                                                                                                                                                                                                                                                                     | Target image template (`api`, `worker`, `migrator`) belum bisa ditambah proyek. Dicatat di `docs/TODO.md` sebagai "move to template: project image targets".                                                         |
| D8  | Kontrak: `be-fms` menghasilkan `packages/contracts/openapi.json` (`make api-docs`), termasuk skema event SSE sebagai respons `text/event-stream`. `fe-fms` menyimpan salinan di `contract/openapi.json` + `contract/VERSION` (commit `be-fms` atau tag), membuat `apps/web/src/lib/api/schema.gen.ts` dengan `openapi-typescript`, dan `make contract-check` gagal kalau tipe basi. Sinkron lewat `make contract-sync` (salin dari `../be-fms`).                                                                                    | Tanpa registry npm privat dan tanpa token lintas repo di CI. Versi terkunci jelas.                                                                                                                                   |
| D9  | Teks web pakai next-intl dengan dua bahasa `id` (default) dan `en`, bahasa disimpan di cookie `NEXT_LOCALE`, tanpa locale di URL. Semua `tr('teks')` lama diubah ke `t('kunci')` lewat codemod. Pesan error API: `be-fms` mengirim `code`, `fe-fms` yang menerjemahkan. Header Excel laporan diterjemahkan di `be-fms` dari parameter `lang`.                                                                                                                                                                                       | Aturan template (JSX tanpa teks literal, next-intl) plus kebutuhan dua bahasa FMS.                                                                                                                                   |
| D10 | Format angka (`12.500 BCM`, `0,78 L/BCM`, `KM 5,0`) dan tampilan waktu WITA pindah ke `fe-fms/apps/web/src/lib/format/`. Rumus tambang tetap di `be-fms/packages/domain`. API mengirim angka mentah + satuan.                                                                                                                                                                                                                                                                                                                       | Format = urusan tampilan. Tidak perlu paket bersama lintas repo.                                                                                                                                                     |
| D11 | Query berat (laporan, KPI, geometri PostGIS) pakai tag `sql` Kysely yang tetap berparameter. CRUD biasa pakai query builder Kysely.                                                                                                                                                                                                                                                                                                                                                                                                 | SEC-3 (SQL cuma lewat Kysely dengan parameter) terpenuhi, dan SQL lama bisa dipindah hampir apa adanya.                                                                                                              |
| D12 | ID: lihat bagian 2.1. **[cek Abel]**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | DATA-6 template: ID publik UUIDv7.                                                                                                                                                                                   |
| D13 | Tenant: satu site = satu tenant. `Session.tenantId` = ID site dari seed (`FMS_SITE_ID` tidak perlu, diambil dari user). Belum ada multi-site. **[cek Abel]**                                                                                                                                                                                                                                                                                                                                                                        | Template minta `tenantId` di session. FMS sekarang satu site.                                                                                                                                                        |
| D14 | Port lokal dibuat beda dari repo lama supaya dua-duanya bisa jalan bareng: `be-fms` api `4000`, Postgres `5434`, Redis `6381`; `fe-fms` web dev `3000`, web Docker `3001`. `project.mk` meng-export `API_PORT`, `DB_PORT`, `REDIS_PORT` supaya `docker compose` template ikut.                                                                                                                                                                                                                                                      | Repo lama memakai web `3200`, Postgres `5433`, Redis `6380`. Kalau repo lama sedang jalan, `fe-fms` dev pakai `PORT=3002`.                                                                                           |

### 2.1 ID (D12)

Dari inventaris (`inventory-backend.md` bagian 7.2: 36 tabel, 16 PK kode teks, 15 PK `bigint identity`, 4 PK komposit, 1 tanpa PK):

| Kelompok          | Tabel                                                                                                                                                                                                                             | Keputusan                                                                                                                                                                                                                                   |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kode bisnis teks  | `app_user`, `material`, `equipment_model`, `unit`, `operator`, `delay_code`, `breakdown_category`, `road_node`, `road_segment`, `km_marker`, `geofence`, `route`, `camera`, `fleet`, `conversation`, `site_setting`               | PK teks tetap. Kode dipakai alat, simulator, dan tampil di UI; bukan angka berurutan rahasia, akses tetap dicek di server (SEC-2). Kode geofence buatan editor (dulu `max()+1`, rawan balapan) dibuat dari sequence atau UUID pendek di P6. |
| `bigint identity` | `fleet_assignment`, `operator_session`, `unit_state_log`, `geofence_event`, `cycle`, `refuel_event`, `overspeed_event`, `breakdown`, `alert`, `alert_activity`, `message`, `dispatch_suggestion`, `dispatch_order`, `weather_log` | Jadi `uuid` dengan `DEFAULT uuidv7()` (bawaan Postgres 18). FK ikut `uuid`. Urutan waktu tetap terjaga karena UUIDv7 berurutan waktu.                                                                                                       |
| `audit_log` FMS   | `audit_log`                                                                                                                                                                                                                       | Tidak dibuat. Pakai tabel `audit_log` + `writeAudit` dari template (DATA-8).                                                                                                                                                                |
| Komposit          | `unit_roster`, `telemetry`, `fuel_hourly`, `shift_target`                                                                                                                                                                         | Tetap.                                                                                                                                                                                                                                      |
| Tanpa PK          | `unit_state_daily`                                                                                                                                                                                                                | Tetap (`UNIQUE NULLS NOT DISTINCT`).                                                                                                                                                                                                        |
| View tak terpakai | `v_unit_last_position`, `v_production_shift`                                                                                                                                                                                      | Tidak dibuat.                                                                                                                                                                                                                               |

### 2.2 Keputusan tambahan dari inventaris (4 Nov 23:20)

| #   | Keputusan                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Kenapa                                                                                                                                           |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| D15 | "Jam site" (waktu simulasi dari Redis `sim:clock`) jadi `Clock` template yang disuntik: `createSiteClock({ redis, clock, refreshMs })` di `packages/realtime` membaca `sim:clock` tiap detik dan menyimpan hasilnya, jadi `now()` tetap sinkron. Service yang menulis waktu kejadian (alert, breakdown, sesi tablet, laporan) memakai `siteClock`; infra (kedaluwarsa session, log, rate limit) memakai `systemClock`.                                                                                                                                                | Kode lama memanggil `siteNow()` dari Redis di hampir semua tulisan. Template melarang `new Date()` (DATA-5).                                     |
| D16 | Pipeline telemetri di `apps/worker/src/telemetry/` adalah konsumen stateful satu instance (detektor per unit + dedupe di memori, snapshot ke `worker:state`). Loop 1 detik sampai 30 detik tetap timer di proses itu. pg-boss dipakai untuk jadwal per menit ke atas (5 menit, 1 jam, harian) dan job tertunda (langkah skenario demo yang dulu `setTimeout` 180/240 detik di proses web). ACK Redis cuma setelah tulisan DB commit; upsert `fuel_hourly` dibuat aman diulang (dedupe `unit_id + ts` sebelum menambah); error tidak ditelan (retry lalu dead letter). | Worker lama menelan error lalu tetap ACK, dan replay menghitung BBM dua kali. Proses api harus stateless (SCALE-1). Cron pg-boss cuma per menit. |
| D17 | Data master + GeoJSON site pindah ke paket `packages/site-data` (`@be-fms/site-data`) yang berisi `master/*.json` dan `site/*.geojson` + loader bertipe Zod. Image api, worker, simulator ikut membawanya lewat `pnpm deploy` tanpa mengubah `Dockerfile` template. Aset peta besar (basemap WebP, glyph, sprite) cuma dibutuhkan web: disalin ke `fe-fms/apps/web/public/map/` oleh `tools/sync-map-assets.mjs`.                                                                                                                                                     | API lama membaca `data/master/*.json` saat runtime. `Dockerfile` milik template cuma menyalin hasil `pnpm deploy` per app.                       |
| D18 | Data backend yang dulu diterjemahkan di browser (`localizeData` + `EN_DATA` + 16 pola regex) dipindah sebagai `apps/web/src/lib/i18n/localize-data.ts` yang membaca bagian `data` di `messages/<locale>.json`. Event dan alert baru membawa `code` + parameter supaya teksnya dari messages. Sisa teks bebas dicatat di `docs/TODO.md` sebagai utang.                                                                                                                                                                                                                 | next-intl tidak punya padanan `localizeData`. Menulis ulang semua data jadi kode terlalu besar untuk fase awal.                                  |
| D19 | Fungsi domain murni yang dipakai browser (`shiftAt`, `fleetFigures`, `classifyMatchFactor`, formatter) disalin ke `fe-fms/apps/web/src/lib/domain/` beserta tesnya, dengan baris pertama `// copied from be-fms packages/domain at <commit>`. `tools/check-vendored-domain.mjs` membandingkan isinya dengan `../be-fms` kalau folder itu ada.                                                                                                                                                                                                                         | Dua repo tanpa registry paket privat. Fungsi kecil, murni, dan jarang berubah.                                                                   |
| D20 | Bus event `window` (`fms:*`) dan `window.__fmsMap` diganti store Zustand/React context. Data domain yang di-hardcode di UI (payload truk, loader, kode standby/delay, item P2H, kamera) diambil dari endpoint master `be-fms`; pemetaan ikon per jenis unit tetap di web.                                                                                                                                                                                                                                                                                             | Global `window` susah dites dan bocor antar halaman. Data master harus satu sumber (MAINT-10).                                                   |

## 3. Alur data

```
[apps/simulator] --XADD--> Redis stream tlm:raw --XREADGROUP--> [apps/worker: telemetry pipeline]
       ^                                                          | tulis Postgres+PostGIS (turunan)
       | cmd:sim (pub/sub)                                        | tulis live:* (Redis hash/string)
       |                                                          | PUBLISH ui:events, ui:unit:{id}
[apps/api: Fastify] --evt:ops (stream)--> worker                  v
   REST /api/*  <---------------------------------------  Redis pub/sub
   SSE  /api/stream, /api/tablet/stream  (hub per proses api, snapshot saat connect)
       ^
       | http://be-fms:4000/api/*  (server ke server, cookie diteruskan)
[fe-fms apps/web: Next.js]  route handler /api/[...path] (pass-through, streaming)
       ^
       | satu origin (cookie fms_session / fms_tablet, SameSite=Lax)
   browser control room + tablet
```

## 4. Struktur repo

### 4.1 `be-fms`

```
apps/api/            Fastify (template). Modul FMS di src/modules/<domain>/
  src/auth/          session.ts (milik proyek): resolver cookie; roles.ts: role -> permission
  src/realtime/      sse-hub.ts, stream routes (control room + tablet)
  src/http/          origin-check.ts, cookies.ts (plugin milik proyek; src/plugins/** milik template)
apps/worker/         pg-boss (template runtime) + src/telemetry/** (konsumen tlm:raw dan evt:ops) + src/jobs/**
apps/simulator/      emulator alat + skenario demo + Dockerfile sendiri
packages/core/       template (config, logger, db, outbox, idempotency, audit, http). Jangan diubah.
packages/contracts/  Zod REST + SSE -> openapi.json + api-types.gen.ts
packages/domain/     rumus & detektor murni (dari repo lama, dirapikan sesuai lint)
packages/realtime/   ioredis factory, nama channel/key, skema pesan Redis (telemetri, evt:ops, cmd:sim), bus publish/subscribe
packages/site-data/  master/*.json + site/*.geojson dari repo lama + loader Zod (D17)
packages/seed/       CLI seed (master, peta, histori 30 hari) dari @be-fms/site-data
db/migrations/       base template + migrasi FMS (dbmate)
db/init-fms/         init proyek: PostGIS di template1, lalu menjalankan init template
compose.fms.yml      PostGIS + Redis + simulator (profile full)
project.mk           target proyek (infra-up, dev-fms, seed, reset, sim-check, sim-build, ...)
tools/               script proyek (scripts/** milik template)
```

### 4.2 `fe-fms`

```
apps/web/src/app/(control)/     halaman control room (live, dispatch, alerts, breakdowns, chat, playback, reports, master, editor, settings, demo)
apps/web/src/app/login/         login control room
apps/web/src/app/tablet/        tablet operator
apps/web/src/app/api/[...path]/ pass-through ke be-fms
apps/web/src/components/<fitur>/
apps/web/src/lib/api/           client.ts (browser, baseUrl origin sendiri), server-client.ts (RSC, BE_API_URL + cookie), schema.gen.ts, error-message.ts
apps/web/src/lib/live/          store Zustand, klien SSE, interpolasi
apps/web/src/lib/map/           MapLibre (worker CSP), layer, sumber
apps/web/src/lib/charts/        echarts-setup.ts
apps/web/src/lib/format/        format angka & waktu WITA (dari packages/domain lama)
apps/web/src/i18n/              request.ts (locale dari cookie), locales.ts
apps/web/messages/              id.json, en.json
apps/web/public/                aset peta statis (basemap, glyph, sprite), worker MapLibre CSP
contract/                       openapi.json + VERSION (salinan dari be-fms)
packages/core/                  template (config web). Jangan diubah.
tools/                          codemod i18n, sync kontrak
e2e/                            Playwright (fixtures.ts milik template)
```

## 5. Global Constraints

Berlaku untuk semua tugas di semua fase.

- Template: project-template `2ae6feb71bc026c01c68fa798500dc31557b7e96`, Node `26.12.1`, pnpm `12.15.0`.
- Node: shell default MacBook ini Node 24, jadi setiap perintah `make`, `pnpm`, `node`, `npx` di `be-fms`/`fe-fms` dijalankan sebagai `fnm exec --using=26.12.1 <perintah>` (contoh `fnm exec --using=26.12.1 make check`). Repo lama `perspective-fms` tetap Node 24.
- Lint template: maks 300 baris per file, 50 baris per fungsi, complexity 10, maks 4 parameter, tanpa angka ajaib selain 0, 1, -1 (pakai konstanta bernama), tanpa `process.env` di luar loader config, tanpa `new Date()`/`Date.now()` di luar `packages/core/src/clock.ts` (suntik `Clock`), tanpa `console`, tanpa `fetch` di `apps/api` (pakai `createHttpClient`), di `apps/web` tanpa teks literal di JSX dan tanpa `dangerouslySetInnerHTML`, lapisan modul `routes -> controller -> service -> repository` (cuma boleh impor satu lapis di bawahnya, service modul lain boleh, repository modul lain tidak).
- File milik template (daftar di `.template-owned`) tidak diedit. Kalau benar-benar perlu, tulis di `docs/TODO.md` bagian "move to template" dan cari jalan lewat kode proyek.
- Tes web hanya file `.test.ts` (bukan `.test.tsx`). Tes integrasi `*.int.test.ts` pakai database test asli, tulisan dibungkus `withRollback`.
- Waktu disimpan UTC (`timestamptz`), ditampilkan WITA (`Asia/Makassar`).
- Copy: Bahasa Indonesia default, Inggris kedua, sentence case, istilah lapangan tetap (Breakdown, Standby, Dispatch, Ritase), tanpa em dash (U+2014) dan en dash (U+2013), tanpa panah di teks tombol, warna cuma lewat token (tanpa hex di komponen), status unit selalu ikon/label + warna.
- Peta: render maksimal 20 fps dan cuma kalau ada perubahan, komponen langganan field yang ditampilkan saja (selector Zustand), tanpa `backdrop-blur` di atas peta.
- Simulator cuma menghasilkan data mentah (`tlm:raw`) + data yang di dunia nyata diinput manusia. Semua turunan dihitung worker. Nama channel/key Redis cuma dari `packages/realtime/src/channels.ts`. `operator.sim_profile` tidak pernah keluar ke klien.
- Commit: Conventional Commits bahasa Inggris, tanpa atribusi AI (`Co-Authored-By: Claude`, "Generated with Claude Code" dilarang). Branch `<type>/<kebab>`.
- Tidak ada `git push`, pembuatan repo GitHub, deploy, atau `ssh`. Itu dikerjakan Abel.
- Perintah shell (aturan Abel, wajib juga di brief subagent): baca file pakai Read/Grep/Glob; satu perintah sederhana per panggilan, tanpa `$(...)`, backtick, `for`/`while`, subshell `( )`; ubah file pakai Edit/Write, bukan sed/heredoc; jangan `rm -rf`.
- Laporan akhir ke Abel: Bahasa Indonesia santai, format 4 bagian (Hasil, Tes, Butuh dari lu, Next), tanpa em dash.

## 6. Interface lintas fase

Nama-nama ini dipakai lebih dari satu fase. Fase yang membuatnya wajib memakai nama persis ini. Fase lain cuma memakai.

### 6.1 `be-fms`

| Nama                                                      | Tempat                                       | Dibuat di | Bentuk                                                                                                                                                                                                 |
| --------------------------------------------------------- | -------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `projectEnvSchema` keys                                   | `packages/core/src/config/project-schema.ts` | P0/P1     | `REDIS_URL` (url), `SESSION_TTL_HOURS` (int, default 12), `TABLET_SESSION_TTL_HOURS` (int, default 14), `APP_PUBLIC_ORIGIN` (url), `DEMO_PANEL_ENABLED` (bool), `SIM_*` dan `WORKER_*` dari inventaris |
| `CHANNELS`, `KEYS`                                        | `packages/realtime/src/channels.ts`          | P1        | konstanta sama persis dengan `perspective-fms/packages/shared/src/channels.ts`                                                                                                                         |
| `createRedis(url, { name, logger })`                      | `packages/realtime/src/redis.ts`             | P1        | `Redis` ioredis, `lazyConnect: false`, log error, `quit()` di shutdown                                                                                                                                 |
| `createBus(redis)`                                        | `packages/realtime/src/bus.ts`               | P1        | `{ publish(channel: string, event: UiEvent): Promise<void>; subscribe(channels: string[], onEvent: (channel, event) => void): Promise<() => Promise<void>> }`, subscriber koneksi terpisah             |
| `createSiteClock({ redis, clock, refreshMs })`            | `packages/realtime/src/site-clock.ts`        | P1        | `Clock & { start(): Promise<void>; stop(): void; state(): { simTime: Date; speed: number; paused: boolean } }`; tanpa data `sim:clock` jatuh ke `clock` (D15)                                          |
| `loadSiteData()`                                          | `packages/site-data/src/index.ts`            | P1        | `SiteData` bertipe Zod (users, role_access, units, operators, fleets, rules, site config, geofence/route GeoJSON), dibaca sekali dan disimpan                                                          |
| `ROLES`, `roleAccess(role)`                               | `packages/site-data/src/roles.ts`            | P1        | 5 role (`dispatcher`, `safety`, `manager`, `maintenance`, `admin`), akses = daftar menu key dari `users.json > role_access` (`admin` = `*`)                                                            |
| `filterForRole(event, role)`                              | `apps/api/src/realtime/filter.ts`            | P3        | port `apps/web/src/lib/live/filter.ts` lama; tidak boleh melempar error untuk event yang tidak lengkap (bug `alert_updated` overspeed)                                                                 |
| `telemetryV1Schema`, `opsEventSchema`, `simCommandSchema` | `packages/realtime/src/messages/*.ts`        | P1        | Zod, sama dengan `packages/shared` lama                                                                                                                                                                |
| `uiEventSchema`, `tabletEventSchema`                      | `packages/contracts/src/live.ts`             | P1        | union diskriminasi `type` (bagian 4.4 `04-architecture.md`)                                                                                                                                            |
| `publishAfterCommit`                                      | `apps/api/src/realtime/publish.ts`           | P3        | `(bus, events: Array<{ channel; event }>) => Promise<void>`, dipanggil service setelah `withTransaction` selesai, gagal publish cuma di-log                                                            |
| `createSseHub(deps)`                                      | `apps/api/src/realtime/sse-hub.ts`           | P3        | `{ attach(reply, { channels, snapshot, filter }) }`, heartbeat 15 detik, antrian per klien maks 200 event (lebih = putus, klien reconnect), lepas langganan saat klien pergi                           |
| `cookieSessionResolver(deps)`                             | `apps/api/src/auth/session.ts`               | P3        | `SessionResolver` template; baca `fms_session` atau `fms_tablet`                                                                                                                                       |
| `ROLE_PERMISSIONS`                                        | `apps/api/src/auth/roles.ts`                 | P3        | `Record<Role, readonly Permission[]>` dari `data/master/users.json > role_access`                                                                                                                      |
| Modul API                                                 | `apps/api/src/modules/<domain>/`             | P3, P6    | `<domain>.routes.ts`, `.controller.ts`, `.service.ts`, `.repository.ts`, `.constants.ts`, tes `.service.test.ts`, `.int.test.ts`, `.idor.int.test.ts`                                                  |
| Skema kontrak per modul                                   | `packages/contracts/src/<domain>.ts`         | P3, P6    | `<thing>Schema` + `type <Thing>`; diekspor dari `index.ts`                                                                                                                                             |

### 6.2 `fe-fms`

| Nama                                                                    | Tempat                                       | Dibuat di | Bentuk                                                                                                  |
| ----------------------------------------------------------------------- | -------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------- |
| `BE_API_URL`                                                            | `packages/core/src/config/project-schema.ts` | P4        | url, default `.env.example` `http://127.0.0.1:4000`                                                     |
| `apiClient()`                                                           | `apps/web/src/lib/api/client.ts`             | P4        | openapi-fetch `createClient<paths>({ baseUrl: "" })` + header `x-request-id`, dipakai di komponen klien |
| `serverApiClient()`                                                     | `apps/web/src/lib/api/server-client.ts`      | P4        | sama, `baseUrl: BE_API_URL`, meneruskan cookie request; `import "server-only"`                          |
| `errorMessageKey(code)`                                                 | `apps/web/src/lib/api/error-message.ts`      | P4        | kode error API -> kunci pesan `errors.*`                                                                |
| `connectStream(path, handlers)`                                         | `apps/web/src/lib/live/sse.ts`               | P4        | EventSource ke origin sendiri, backoff 1, 2, 5, 10 detik, `onSnapshot`, `onEvent`, `onStatus`           |
| `useLiveStore`                                                          | `apps/web/src/lib/live/store.ts`             | P4        | port store lama + selector per field (`useUnitsField`)                                                  |
| `formatNumber`, `formatVolume`, `formatRatio`, `formatKm`, `formatWita` | `apps/web/src/lib/format/*.ts`               | P4        | port dari `packages/domain` lama, ikut locale aktif                                                     |

## 7. Resep porting (dipakai berulang)

### 7.1 Resep modul API (`be-fms`)

Untuk tiap modul di `inventory-backend.md` bagian 1. Satu modul = satu tugas (modul besar boleh dipecah per kelompok endpoint).

1. Skema: pindahkan skema request/response ke `packages/contracts/src/<domain>.ts`. Body respons langsung resource (tanpa bungkus `{ data }`), list yang bisa panjang pakai pagination cursor template (`pagination.ts`), list master kecil boleh array.
2. Tes service dulu (`<domain>.service.test.ts`): kasus utama + kasus gagal dari kode lama.
3. Repository: query lama dipindah ke Kysely (`sql` bertemplate untuk query berat/geo, query builder untuk CRUD). Tidak ada logika di repository.
4. Service: logika lama, transaksi `withTransaction`, idempotency (`createIdempotencyStore`) untuk POST penting (dispatch order, breakdown, ack order, kirim pesan), `writeAudit` untuk aksi sensitif, `publishAfterCommit` untuk event live.
5. Controller: session -> argumen service, tenant dari session.
6. Routes: tiap route punya `policy` (`auth` + permission, atau `public` + `rateLimit`), skema Zod untuk params/query/body/response.
7. Tes integrasi (`.int.test.ts`): tiap endpoint jalan melawan DB test. Tes IDOR/role (`.idor.int.test.ts`): role yang tidak berhak dapat 403, data tenant lain 404.
8. `make api-docs`, lalu `make check` dan `make test-integration` hijau. Commit.

### 7.2 Resep halaman web (`fe-fms`)

1. Data: pakai `apiClient()`/`serverApiClient()` + TanStack Query (kunci query `[domain, ...]`). Tidak ada impor dari kode server lama.
2. Teks: semua lewat `t()` dari namespace halaman; tambahkan kunci di `messages/id.json` dan `messages/en.json` (tes paritas template harus lulus).
3. Komponen dipecah sampai tiap file < 300 baris dan tiap fungsi < 50 baris; logika murni dipindah ke file `.ts` dengan tes `.test.ts`.
4. Tiap tampilan data punya state memuat, kosong, dan error.
5. Cek di browser (Playwright MCP atau `make e2e`) di desktop dan HP; bandingkan dengan halaman yang sama di repo lama (screenshot).
6. `make check` hijau. Commit.

### 7.3 Resep memecah file besar

Pecah per tanggung jawab (bukan per baris): tipe + konstanta, fungsi murni, efek samping (IO), orkestrasi. Angka ajaib jadi konstanta bernama di `<nama>.constants.ts` dekat pemakainya. Perilaku dijaga tes yang ditulis **sebelum** dipecah (karakterisasi output lama, misalnya snapshot JSON dari urutan telemetri sintetis).

## 8. Fase dan dua jalur kerja

Pekerjaan dibagi dua jalur yang dijalankan **dua sesi Claude terpisah** (permintaan Abel 4 Nov): sesi BE di folder `be-fms`, sesi FE di folder `fe-fms`. Tiap sesi cuma mengubah repo-nya sendiri. Repo lain dan `perspective-fms` cuma dibaca.

### 8.1 Jalur BE (sesi BE, repo `be-fms`)

| Fase                                   | Isi                                                                                                                                                                                                      | Gerbang selesai                                                                          |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| [P0](P0-bootstrap.md) bagian `be-fms`  | generate, Node 26, `compose.fms.yml` (PostGIS + Redis), `project.mk`, docs proyek, ADR                                                                                                                   | `make check`, `make db-check`, `make test-integration` hijau                             |
| [P1](P1-be-foundation.md)              | migrasi skema FMS, tipe Kysely, `packages/domain`, `packages/realtime` (Redis, channel, pesan, bus, site clock), `packages/site-data`, `packages/contracts/src/live.ts`, config, `packages/seed`         | `make db-check`, `make test-integration`, `make seed` jalan, tes domain lama lulus       |
| [P2](P2-be-telemetry.md)               | simulator, worker telemetri (konsumen `tlm:raw` + `evt:ops`), job pg-boss, `make sim-check`, `make dev-fms`                                                                                              | `make sim-check` dalam toleransi, worker tahan data telat/dobel dan restart              |
| [P3](P3-be-api-core.md)                | auth (control room + tablet), SSE hub + `/api/stream` + `/api/tablet/stream`, modul `units`, `site`, `master`, `settings` (baca), `tablet` (semua endpoint tablet), `/api/health`, buang contoh `orders` | tes integrasi + IDOR lulus, SSE kirim snapshot + event simulator, **S1: kontrak terbit** |
| [P6](P6-be-modules.md)                 | modul sisa: dispatch, alerts, breakdowns, chat, production, fuel, safety, reports (+ Excel), editor geofence/rute, settings tulis, demo                                                                  | semua endpoint `04-architecture.md` bagian 6 ada + tes, **S2: kontrak per modul**        |
| [P8](P8-parity-ops.md) bagian `be-fms` | image simulator, `make up` stack lengkap, panduan server Bang Aldyn, sapu docs                                                                                                                           | semua gerbang lulus                                                                      |

### 8.2 Jalur FE (sesi FE, repo `fe-fms`)

| Fase                                   | Isi                                                                                                                                                                                                                           | Gerbang selesai                                                      |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| [P0](P0-bootstrap.md) bagian `fe-fms`  | generate, Node 26, docs proyek, ADR                                                                                                                                                                                           | `make check` hijau                                                   |
| [P4](P4-fe-foundation.md)              | token desain + font + tema, next-intl 2 bahasa + codemod, salinan domain (D19), proxy `/api`, aset peta + MapLibre (worker CSP), app shell, lalu (setelah S1) kontrak + client bertipe, login + guard, store live + klien SSE | proxy + login + SSE jalan melawan `be-fms` lokal, `make check` hijau |
| [P5](P5-fe-live-tablet.md)             | Peta Live, KPI, feed kejadian, toast, suara; tablet (pairing, PIN, P2H, status, peta navigasi, pesan, layout HP)                                                                                                              | **patokan pagi**, e2e live + tablet lulus                            |
| [P7](P7-fe-pages.md)                   | halaman sisa: Overview, Dispatch, Alert Center, Breakdown/Maintenance, Komunikasi, Produksi, BBM, Safety, Playback, Laporan, Master Data, editor geofence & rute, Pengaturan, Kamera, Demo Panel                              | semua halaman ada, state lengkap, cek browser                        |
| [P8](P8-parity-ops.md) bagian `fe-fms` | e2e 11 skenario melawan image `be-fms`, perbandingan screenshot dengan repo lama                                                                                                                                              | semua gerbang lulus                                                  |

### 8.3 Titik sinkron

- **S1 (akhir P3):** sesi BE menjalankan `make api-docs`, commit `packages/contracts/openapi.json`, lalu menulis satu baris di `be-fms/docs/CONTRACT-LOG.md` (`<tanggal> <commit> <path baru>`). Sesi FE mengecek file itu; setelah ada, `make contract-sync` lalu lanjut tugas P4 yang butuh kontrak.
- **S2 (tiap modul P6):** sama, satu baris per modul. Sesi FE mengerjakan halaman P7 yang modulnya sudah tercatat.
- **Sebelum S1** sesi FE mengerjakan tugas P4 yang tidak butuh kontrak (urutan di `P4-fe-foundation.md`). Kalau semua tugas yang tersisa menunggu BE, sesi FE berhenti dan menulis status di `fe-fms/docs/PROGRESS.md`, bukan menebak bentuk API.
- Butuh endpoint atau field baru dari BE? Sesi FE menulis permintaan di `fe-fms/docs/TODO.md` bagian "needs from be-fms" (path, method, bentuk data). Sesi BE membaca file itu di awal tiap fase.

## 9. Protokol eksekusi

- Dua sesi paralel (bagian 8). Tiap sesi dibuka dari folder repo-nya (`claude` dijalankan di dalam `be-fms` atau `fe-fms`) supaya `CLAUDE.md`, skill, dan guard repo itu aktif.
- Tiap fase dikerjakan di branch `feat/<fase>-<slug>` di repo yang bersangkutan (misalnya `feat/p1-foundation`), satu commit per tugas. Gerbang fase lulus -> merge `--no-ff` ke `dev` lokal. Tidak ada push.
- Tiap tugas: subagent implementer (brief berisi teks tugas lengkap, Global Constraints, dan aturan shell Abel), lalu subagent reviewer yang membaca diff melawan tugas dan `docs/CODING-STANDARD.md`. Temuan penting diperbaiki sebelum tugas berikutnya.
- Tugas gagal dua kali -> tandai `BLOCKED` di `docs/PROGRESS.md` repo itu dengan alasan, lanjut tugas lain yang tidak bergantung. Jangan menebak perilaku: kalau kode lama ambigu, ikuti kode lama dan catat di `docs/PROGRESS.md > Asumsi`.
- Progress dicatat di `docs/PROGRESS.md` repo masing-masing (format template) dan kotak centang di file fase. File ini (`00-master-plan.md`) cuma diubah kalau keputusan berubah.
- Docs ikut kode: tiap fase memperbarui `README.md`, `CLAUDE.md` bagian proyek, `docs/api.md`, `docs/DOCS-MAP.md` repo itu. Akhir fase jalankan agen `docs-sync` (kalau ada di repo) atau `docs-sweep`.
- Langkah yang berulang dijadikan skill proyek (`.claude/skills/<nama>/SKILL.md`, lewat skill `write-skill`), misalnya `port-api-module` dan `port-web-page`.

## 10. Review Focus

Lima hal yang paling mungkin bikin Abel kecewa tapi tidak tertangkap tes biasa. Tiap baris punya tes di tugas pemiliknya.

1. **SSE lewat proxy `fe-fms`:** event harus sampai < 1 detik, tidak ditahan buffer atau kompresi; setelah `be-fms` restart klien reconnect dengan backoff lalu dapat snapshot baru. Tes: P4 tugas proxy (tes integrasi streaming + header `cache-control: no-transform`, `x-accel-buffering: no`) dan P5 e2e "api restart".
2. **Session lewat proxy:** `Set-Cookie` diteruskan apa adanya, `Secure` benar di belakang TLS (`TRUST_PROXY`), logout menghapus cookie, session kedaluwarsa saat SSE terbuka menutup stream dan UI pindah ke login. Tes: P3 tugas auth + P4 tugas login.
3. **Batas shift WITA:** shift dan laporan harian dihitung WITA walau DB UTC, termasuk data tepat di jam ganti shift dan tengah malam. Tes: P1 tugas domain (kasus batas) + P6 laporan.
4. **Telemetri telat, dobel, dan worker restart:** pesan pending di consumer group diambil ulang, angka turunan tetap sama dengan repo lama. Tes: P2 `sim-check` + tes restart.
5. **Tablet di HP:** sinyal putus lalu nyambung lagi, PIN salah berulang (kunci sementara), pairing dipakai ulang setelah reload, layout iPhone 14/15. Tes: P5 tugas tablet + e2e mobile.

## 11. Di luar rencana ini

- Deploy server, domain, TLS: urusan Bang Aldyn. Kita berhenti di image + panduan (P8).
- Integrasi alat asli (GPS, MDVR, flow meter): adapter nanti tetap XADD ke `tlm:raw`.
- Multi-site/multi-tenant, Better Auth, rilis GHCR image simulator: dicatat di `docs/TODO.md` repo masing-masing.

## 12. Risiko

- Lint ketat (300 baris, angka ajaib) bikin port simulator dan worker makan waktu paling lama. Mitigasi: tes karakterisasi dulu (resep 7.3), pecah per tanggung jawab.
- Shell default MacBook ini Node 24 (fnm), repo baru butuh Node 26. Tanpa `fnm exec --using=26.12.1`, tes `ssrf` template gagal dan hasil lain bisa beda. Semua perintah di repo baru wajib lewat prefix itu (Global Constraints).
- Throughput telemetri Fastify/Kysely bisa lebih lambat dari repo lama. Ukur di P2 (target: worker mengejar 38 unit x 1 pesan / 2 detik waktu simulasi pada kecepatan simulasi tertinggi yang dipakai demo).
- Dua repo = perubahan API harus sinkron. Mitigasi: `make contract-check` di `fe-fms` dan `VERSION` kontrak.
