# Rencana pindah ke repo baru (FE & BE dari project-template)

Status: rencana, belum dikerjakan. Dibuat 2 Nov 2026. Mulai **setelah pitching Januari 2027**. Repo ini tetap jadi demo sampai repo baru bisa semua yang repo ini bisa.

## 1. Keputusan dasar

- Dua repo baru, keduanya dibuat dengan `new-project` dari `~/Desktop/project-template` (keputusan Abel, 2 Nov 2026):
  - `be-fms`: komponen `api + worker`, database `postgres`, plus `apps/simulator` milik proyek.
  - `fe-fms`: komponen `web` saja, database `none`. Semua data lewat API dan SSE dari `be-fms`.
- Kontrak API satu sumber: `be-fms` membuat file OpenAPI dari `contracts` dan menerbitkannya per versi. `fe-fms` membuat client bertipe dari file itu, jadi FE tidak bisa memanggil endpoint yang tidak ada.
- Repo ini tidak di-restruktur. Perbaikan di sini tetap kecil dan aman sampai pitching.
- Pindah fitur per modul, bukan sekaligus. Tiap modul selesai = tes lulus + tampil sama seperti di repo lama.

## 2. Yang dikerjakan di project-template dulu

Repo baru baru dibuat setelah semua ini masuk template, supaya bagian-bagian ini ikut standar template dan bisa diperbarui lewat `template-update`.

| #   | Pekerjaan                                                                                                                                                                                                                            | Kenapa FMS butuh                                                                                                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| T1  | Selesaikan rencana 5 (Docker, supply chain), tag `v0.5.0`                                                                                                                                                                            | Image, migrator, compose full profile                                                                             |
| T2  | Komponen opsional `realtime`: Redis 7 + ioredis di `core` (config, health, shutdown), service Redis di compose                                                                                                                       | Spec 6.3 bilang "no Redis in v1"; FMS butuh pub/sub dan stream (`tlm:raw` sekitar 4.500 pesan/detik saat warm-up) |
| T3  | Helper SSE di `apps/api` (Fastify): heartbeat, snapshot saat sambung ulang, batas antrian per klien, lepas langganan saat klien pergi, tes                                                                                           | Pola sudah terbukti di `apps/web/src/server/realtime/sse.ts` repo ini                                             |
| T4  | Outbox relay bisa publish ke Redis setelah commit                                                                                                                                                                                    | Ganti publish langsung di service FMS sekarang                                                                    |
| T5  | Opsi `postgis` di copier: image arm64 (`imresamu/postgis`), extension di migration awal, tipe geometry di Kysely                                                                                                                     | Geofence, rute, `ST_*`                                                                                            |
| T6  | Contoh login sungguhan (password + bcrypt) di atas session resolver template                                                                                                                                                         | Template v1 cuma kerangka auth (spec 6.6)                                                                         |
| T7  | Alur rilis sampai jadi image saja: push ke `dev` tidak bikin image, push ke `staging` dan `main` bikin image ke GHCR. Deploy ke server bukan bagian rencana ini                                                                      | Sesuai fase 1 template yang sekarang dikerjakan                                                                   |
| T7b | Panduan server untuk Bang Aldyn di tiap repo: cara pull image dari GHCR dan menjalankannya, env/secret yang wajib diisi, kebutuhan khusus (Postgres + PostGIS arm64/amd64, Redis, port, volume, migrator jalan duluan, batas memori) | Server diurus Bang Aldyn; kita cuma sampai image di GHCR. Contoh yang sudah ada: `docs/09-deploy.md`              |
| T8  | Proyek `web` saja bisa pakai API dari repo lain: client bertipe dibuat dari file OpenAPI yang diterbitkan repo BE (versi dikunci), cek CI kalau kontrak berubah                                                                      | Template sekarang cuma punya client bertipe kalau `api` ada di repo yang sama                                     |
| T9  | Login lintas repo: cookie session dari `be-fms` dipakai `fe-fms` (domain induk sama, CORS ketat, CSRF)                                                                                                                               | FE dan BE beda origin                                                                                             |

T2 sampai T5 sebaiknya jadi satu rencana template baru ("realtime + PostGIS") dengan render test, seperti aturan template.

## 3. Repo `be-fms` (`apps/api`, `apps/worker`, `apps/simulator`, `packages/*`)

| #   | Pekerjaan                                                                                                                                                                                                           | Dari repo lama                                                       |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| B1  | Migration: salin SQL `infra/db/migrations/` jadi migration awal, tambah role `migrator` dan `app`                                                                                                                   | Hampir apa adanya                                                    |
| B2  | `packages/domain` pindah utuh (rumus, format, shift)                                                                                                                                                                | Apa adanya                                                           |
| B3  | Skema Zod pesan & API pindah ke `packages/contracts`, file OpenAPI dibuat otomatis dan diterbitkan tiap rilis untuk `fe-fms`                                                                                        | `packages/shared`                                                    |
| B4  | 14 modul (`alerts`, `auth`, `breakdowns`, `chat`, `demo`, `dispatch`, `geofences`, `master`, `reports`, `routes`, `settings`, `site`, `tablet`, `units`) jadi modul Fastify: route, controller, service, repository | Logika service dipakai ulang, SQL `postgres` ditulis ulang ke Kysely |
| B5  | Tiap route punya policy (`public` + rate limit, atau `auth` + permission). Role control room, dispatcher, operator tablet                                                                                           | Cek role yang sekarang ada di controller                             |
| B6  | Idempotency key di aksi penting: dispatch, breakdown, terima perintah, chat                                                                                                                                         | Belum ada                                                            |
| B7  | Worker: dua bagian. (a) pemroses telemetri dari Redis stream (ritase, overspeed, idle, BBM, status), (b) job pg-boss untuk kerja terjadwal (`refreshStateDaily`, `ANALYZE`, KPI)                                    | `apps/worker`                                                        |
| B8  | Simulator jadi app milik proyek (`apps/simulator`), tetap cuma kirim data mentah                                                                                                                                    | Apa adanya, lalu dipecah                                             |
| B9  | Pecah file besar supaya lolos lint template (maks 300 baris per file, 50 per fungsi, complexity 10). Terbesar: `simulator/engine.ts` (57 KB), `worker/processor.ts` (30 KB)                                         | 23 file di `apps/` lebih dari 300 baris                              |
| B10 | Tes: unit, integrasi DB asli, keamanan (akses role lain, tenant lain 404), kontrak, Postman                                                                                                                         | Tes domain lama ikut                                                 |
| B11 | Profil worker saat warm-up (item 5 perf yang ditunda) sebelum dioptimasi                                                                                                                                            | Temuan di `PROGRESS.md`                                              |

## 4. Repo `fe-fms` (`apps/web`)

| #   | Pekerjaan                                                                                                                                                      | Dari repo lama                              |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| F1  | Token warna, font Archivo, tema gelap/terang sesuai `docs/06-design-system.md`                                                                                 | Salin token & `@theme`                      |
| F2  | Data cuma lewat client bertipe (dari OpenAPI `be-fms`) dan SSE `be-fms`. Tidak ada SQL atau logika server di web                                               | Sekarang route API ada di web               |
| F3  | Teks pindah dari `tr('...')` ke next-intl (file pesan ID/EN + tes paritas template)                                                                            | Kamus `lib/i18n/en.ts`                      |
| F4  | Halaman control room: Peta Live, Dispatch, Alert Center, Breakdown, Komunikasi, Playback, laporan, Master Data, editor geofence & rute, Pengaturan, Demo Panel | Komponen dipakai ulang, dipecah sesuai lint |
| F5  | Tablet `/tablet` (pairing, PIN, P2H, peta navigasi, layout HP)                                                                                                 | Termasuk optimasi perf sesi 2 Nov           |
| F6  | Store live (Zustand + interpolasi) dan peta MapLibre pindah dengan optimasi yang sudah ada                                                                     | `lib/live/store.ts`, `components/map`       |
| F7  | Halaman error generik + request ID, reporter error frontend, CSP                                                                                               | Bawaan template                             |
| F8  | E2E Playwright + cek aksesibilitas (axe) melawan `be-fms` yang jalan di Docker (image versi terkunci): 11 smoke test lama ditulis ulang                        | `e2e/`                                      |

## 5. Urutan

1. Template: T1, lalu rencana "realtime + PostGIS" (T2 sampai T5), lalu T6, T8, T9, T7.
2. Buat `be-fms` dan `fe-fms`, jalankan skill `kickoff` di masing-masing.
3. BE fondasi: B1, B2, B3, worker telemetri (B7a) + simulator (B8). Patokan: angka shift sama dengan repo lama (`make sim-check`).
4. Per modul, BE lalu FE: auth & master, Peta Live + SSE, tablet, dispatch, alert & breakdown & chat, laporan & Excel, Playback, editor & pengaturan, Demo Panel.
5. Bandingkan berdampingan dengan repo lama (screenshot `make capture`, e2e). Baru setelah semua lolos, repo lama diarsipkan.

## 6. Keputusan yang nunggu Abel

- ID publik UUIDv7 (aturan template) sambil tetap simpan kode unit seperti `DT-204`.
- Tenant: satu site = satu tenant, atau belum pakai tenant dulu.
- Domain FE & BE di server (harus satu domain induk supaya cookie login jalan).

## 7. Risiko

- Kysely + PostGIS: query geometry pakai `sql` bertemplate Kysely (tetap berparameter), perlu dicek lolos lint "raw SQL".
- Throughput telemetri: Fastify + Zod per pesan bisa lebih lambat. Ukur dari awal (B11).
- Dua repo: perubahan API harus rilis di `be-fms` dulu baru dipakai `fe-fms`. Butuh disiplin versi kontrak.
- Lint 300 baris bikin pemecahan file makan waktu, terutama simulator dan worker.
