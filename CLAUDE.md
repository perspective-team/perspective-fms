# CLAUDE.md: Perspective FMS (demo)

Fleet Management System tambang untuk pitching ke Mas Yosa dan portofolio Abel. Timeline: pitching November 2026, PoC Januari 2027, live awal Q2 2027.
Dua layar yang nyambung real-time: **Control Room** (web, laptop/TV) dan **Tablet Operator** (`/<site>/tablet`),
ditambah **simulator** 35 unit di site fiktif "Site Bukit Arang" (tambang batubara, Kaltim).
Target: terlihat dan bekerja seperti produk asli. Bedanya cuma sumber data (simulator, nanti alat asli).

Repo: `github.com/perspective-team/perspective-fms`. Dicek 23 Des 2026: **public** (dulu private, menunggu keputusan Abel di `questions.md`), jadi jangan commit file klien mentah atau rahasia. Cara jalanin singkat: `README.md`.
Status: Fase 0 sampai 5 selesai, Fase 6 hampir selesai (lihat `PROGRESS.md`). Sejak 4 Nov 2026 proyek dibangun ulang di repo `be-fms` dan `fe-fms` (`docs/migration/00-master-plan.md`); repo ini tetap demo pitching sampai repo baru bisa semuanya.

## Wajib dibaca sebelum kerja

0. `README.md` kalau baru pertama buka repo: isi aplikasi dan cara menjalankan.
1. `PROGRESS.md`: posisi terakhir, fase aktif, catatan sesi sebelumnya. **Selalu baca pertama.**
2. Dokumen sesuai fase (jangan baca semua kalau tidak perlu, hemat konteks):
   - `docs/01-brief.md` konteks & kebutuhan klien
   - `docs/02-features.md` fitur + kriteria selesai (prioritas [W]/[S]/[B])
   - `docs/03-domain-mining.md` istilah & rumus tambang (sumber kebenaran angka)
   - `docs/04-architecture.md` arsitektur, format pesan, Redis, API, stack
   - `docs/05-data-model.md` tabel, seed, query
   - `docs/06-design-system.md` warna, tipografi, layout, peta, copy
   - `docs/07-simulator.md` perilaku simulator & skenario demo
   - `docs/08-demo-script.md` alur demo, screenshot, video
   - `docs/09-deploy.md` deploy ke server lewat image GHCR
   - `docs/17-pindah-multi-site.md` panduan memindahkan server lama ke multi-site
   - `docs/10-migration-plan.md` dan `docs/migration/` rencana pindah ke repo baru `be-fms` + `fe-fms` dari project-template
3. Data siap pakai: `data/site/` (peta, GeoJSON, rute, glyph), `data/master/` (unit, operator, fleet, aturan), `infra/db/migrations/` (skema SQL per site, sudah dites), `infra/db/core/` (skema `core`: akun, role, daftar site), `data/profiles/wbn/` (profil nikel hasil `tools/wbn/build_wbn.py`, format di `data/profiles/wbn/README.md`), `data/profiles/mbma/` (hauling saprolite MBMA hasil `tools/mbma/build_mbma.py`, peta masih kerangka, lihat README-nya); Excel mentah `data/source/` di-gitignore. Satu database `fms_app`, satu schema per site, semua site hidup bareng (`make site-add SITE=<id>`, `docs/09-deploy.md` bagian Menambah dan mematikan site). Merek (nama + logo) di `data/brands/` (`make brand`).

Kalau dokumen bertentangan atau ada yang ambigu: pilih yang paling masuk akal, catat asumsinya di `PROGRESS.md > Asumsi`, lanjut kerja. Tanya Abel hanya kalau keputusannya mahal dibalik.

## Stack (sudah fix, jangan diganti tanpa izin Abel)

Node 24 LTS + TypeScript strict, pnpm 12 workspaces, Next.js (App Router, versi stabil terbaru) + React 19, Tailwind v4 + shadcn/ui,
MapLibre GL JS v5, Turf.js, Apache ECharts, Zustand, TanStack Query/Table, Zod, PostgreSQL 16 + PostGIS 3.4,
driver `postgres` (porsager) **raw SQL tanpa ORM**, dbmate (migration), Redis 7 + ioredis, iron-session + bcryptjs,
date-fns v4 + @date-fns/tz, exceljs, pino, Vitest, Playwright, Biome. Detail & alasan: `docs/04-architecture.md` bagian 3.

Kalau tersedia, pakai Context7 MCP untuk cek API library versi terbaru sebelum menulis kode yang bergantung pada API spesifik.

## Struktur

```
apps/web        Next.js: UI control room + tablet + API route + SSE
apps/worker     proses telemetri -> turunan (ritase, overspeed, idle, BBM, status, saran dispatch); src/mapconv = konversi peta dasar GeoPDF/GeoTIFF (GDAL), service compose sendiri
apps/simulator  emulator alat (cuma data mentah) + skenario demo
packages/domain rumus & logika murni + unit test (tanpa IO)
packages/shared tipe/skema pesan, nama channel Redis, loader config
packages/db     client postgres, helper SQL, seed (master, peta, histori)
```

## Aturan backend

- Lapisan: **route handler -> controller -> service -> repository**. Route cuma parsing. Controller: Zod + cek role + bentuk respon. Service: logika + transaksi + publish Redis. Repository: SQL saja.
- Satu modul per domain di `apps/web/src/server/modules/<domain>/` (`*.controller.ts`, `*.service.ts`, `*.repository.ts`, `*.schema.ts`).
- SQL pakai tagged template `postgres`, selalu parameterized. Agregasi berat dikerjakan di SQL, rumus bisnis di `packages/domain`.
- Perubahan skema = file migration baru (`make migrate-new name=...` untuk tabel site, tambah `SCHEMA=core` untuk schema `core`). **Jangan edit migration yang sudah ada.**
- Migration site tidak boleh menyentuh `app_user`, `role`, `role_access` (di schema site itu cuma view ke `core`). Foreign key baru ke `core.account` ditambah di `infra/db/site-link.sql`. Menu baru = migration core + `data/master/users.json`.
- Koneksi: `db()` = schema site dari request, `core()` = schema `core` (akun, role, log login). Akun database site tidak bisa membaca tabel `core` langsung, jadi jangan gabungkan keduanya dalam satu query atau transaksi.
- Unit bertablet tidak boleh Operasi sebelum P2H disetujui: jalur baru yang membuat unit Operasi wajib lewat `requireP2h` (`tablet.service.ts`). Halaman tanpa login cuma `/tablet` dan `/p2h-doc/<token>`, jangan tambah data pribadi di softcopy itu.
- Respon API: `{ data }` atau `{ error: { code, message } }` dengan HTTP status yang benar. Pesan error ditulis Bahasa Indonesia lewat `tr()`, jelas, ada saran tindakan, dan terjemahannya masuk kamus `lib/i18n/en.ts`.
- Waktu disimpan UTC (`timestamptz`), ditampilkan di zona waktu profil site (`siteTimeZone()`, bka WITA, wbn WIT, mbma WITA, satu format tanpa pilihan konversi sejak meeting 11 Des); logika shift tetap WITA. Pakai helper shift/waktu di `packages/domain` (`fmtTime`, `tzLabel()`, jangan tulis "WITA" manual).

## Aturan data & realtime

- **Simulator hanya menghasilkan data mentah** (`tlm:raw`) + data yang di dunia nyata diinput manusia (catatan isi BBM). Semua turunan dihitung worker. Jangan pernah bikin jalan pintas simulator menulis ke tabel turunan.
- Worker pakai `ts` dari pesan, tahan data telat/duplikat.
- Nama channel & key Redis hanya dari `packages/shared/src/channels.ts`. Channel berawalan id site lewat `channelsFor(siteId)`.
- Redis: satu nomor database per site (`core.site.redis_db`, 1 sampai 15; 15 dicadangkan untuk tes). Nomor 0 cuma untuk yang berlaku di semua site: `access:version` dan pembatas login (`coreRedis()` di web). `REDIS_URL` tanpa nomor database.
- Web tidak menyimpan state per proses yang bergantung site: pakai `perSite` (`server/site-context.ts`). Route lewat `handle()`, server component yang membaca data site memanggil `applyRequestSite()` di baris pertama.
- Alamat halaman dan API per site (`/<site>/...`, `proxy.ts`). Kode klien menulis alamat tanpa awalan dan memasangnya lewat helper: `api()`, `sitePath()` / `siteKey()`, `useSitePath()`, `useSiteRouter()`, `useSitePathname()`, `SiteLink`. Jangan pakai `next/link`, `useRouter`, `usePathname`, atau `fetch('/api/...')` langsung untuk alamat per site (`lib/site-links.test.ts`).
- Browser terima data live lewat SSE (`/api/stream`, `/api/tablet/stream`). Jangan polling DB tiap detik dari browser.
- Skenario demo berjalan lewat jalur yang sama dengan aksi asli (API/service/evt:ops/cmd:sim).
- `operator.sim_profile` tidak boleh keluar ke klien.
- Satu database `fms_app`: schema `core` (daftar site, akun, role, log login) dan satu schema per site (`bka`, `wbn`, `mbma`), masing-masing dengan akun database sendiri. `FMS_DB_PASSWORD_*` di `.env` ditulis skrip, jangan diisi manual. `FMS_SITE` dan `FMS_REDIS_DB` tidak ada di `.env`: skrip mengirimnya ke tiap proses worker, simulator, `mapconv`, dan seed dari `core.site`. `DATABASE_URL` dan `APP_DB` tidak dipakai lagi.
- Tidak ada "site aktif" yang dipindah: web melayani semua site, dan tiap site di `core.site` yang `is_active` punya worker, simulator, dan `mapconv` sendiri di project compose `fms-<id>` (`docker-compose.site.yml`). Panggil cuma lewat `make` atau `scripts/site-service.sh`, jangan `docker compose -f docker-compose.site.yml` langsung. Satu site tidak boleh punya dua worker: `make dev` dan worker Docker saling menolak. Web dan semua site selalu dari commit yang sama. Site baru: `make site-add SITE=<id>`. `make seed SITE=<id>` cuma mengisi ulang satu site. **`make reset` dan `make db-reset` menghapus SEMUA site** (menolak jalan kalau ada database lama yang belum diimpor, kecuali `FORCE=1`).
- Akun dan role berlaku untuk semua site. `make seed` cuma menambah akun yang belum ada, tidak pernah mengganti password; ganti password lewat `make user-add` atau halaman Pengguna (`/users`). Akun demo cuma bisa masuk selama saklar Masuk cepat menyala (Pengaturan > Umum, developer; bawaan mati, `make seed` menyalakan, `make seed-prod` tidak). Menu per role cuma bisa disimpan Admin pusat dan developer. Role `owner` cuma melihat: `requireUser()` menolak selain GET dan HEAD, jadi route baru wajib lewat `handle()`/`handleGlobal()` dan GET tidak boleh mengubah data (satu pengecualian lama: `GET /api/site/basemaps` menandai peta yang filenya hilang sebagai gagal). Cek "cookie ini masih akun yang sah" cuma lewat `activeAccount()` (`server/sites.ts`); API global yang butuh akun memakai `requireAccount()`, atau `requireAccountSites()` kalau juga butuh daftar site-nya.
- Nama dan logo produk di web dari merek aktif (`data/brands/`, `FMS_BRAND`, `make brand`), dibaca lewat `useBrand()`. Jangan tulis nama produk langsung di komponen.
- Peta dasar upload: file diproses cuma oleh service `mapconv` (container sendiri per site, cuma melihat folder site itu, tanpa internet, antrean `mapconv:jobs`), jangan menjalankan CLI GDAL dari web atau worker telemetri. Baris `site_basemap` dibuat sebelum file apa pun ditulis ke volume `site_maps`. Tile disajikan `/<site>/api/map/tiles/...` (cookie dicek controller; `proxy.ts` cuma memastikan site ada). Seed tidak menyentuh `site_basemap`/`site_overlay`.

## Aturan UI

- Ikuti `docs/06-design-system.md`. Warna hanya lewat token (CSS variables + Tailwind `@theme`). **Tidak ada hex di komponen.**
- Control room default tema gelap, laporan/cetak terang, tablet siang terang & malam gelap.
- Status unit selalu ikon/label + warna, tidak pernah warna saja.
- Angka pakai helper format `packages/domain` (`12.500 BCM`, `0,78 L/BCM`, `KM 5,0`, ikut bahasa aktif), angka live pakai `tabular-nums`.
- Dua bahasa ID/EN tanpa library: teks tampil lewat `tr('teks Indonesia')`, konstanta modul lewat `localized(...)`, terjemahan di `apps/web/src/lib/i18n/en.ts`. Aturan lengkap: `docs/06-design-system.md` bagian 9.
- Copy Bahasa Indonesia, sentence case, istilah lapangan tetap (Breakdown, Standby, Dispatch, Ritase). **Jangan pakai em dash (U+2014) atau en dash (U+2013)** di UI, komentar yang tampil, atau dokumen. Jangan gabung meta pakai titik tengah. Jangan tempel panah di teks tombol.
- Setiap tampilan data punya state memuat, kosong, dan error.
- Peta: render maksimal 20 fps dan cuma kalau ada yang berubah, interpolasi di klien, jangan re-render seluruh halaman tiap tick (Zustand selector/ref).
- Komponen langganan field yang ditampilkan saja (`useUnitsField`, bukan seluruh `s.units`). Jenis grafik ECharts baru didaftarkan di `lib/charts/echarts-setup.ts`. Jangan pakai `backdrop-blur` di atas peta.
- Setiap dropdown pakai `SearchSelect` (kolom cari di baris pertama), bukan `<select>` native atau Radix `Select`. Isian tanggal pakai `DateField`, jam pakai `TimeField`, bukan kalender atau jam bawaan browser. E2E memilih opsi lewat `pickOption` di `e2e/helpers.ts`.
- Jangan biarkan tampilan default shadcn. Sesuaikan dengan token & tipografi Archivo.

## Kualitas & alur kerja per sesi

1. Baca `PROGRESS.md`, tentukan tugas sesi ini (satu fase atau sebagian fase).
2. Untuk pekerjaan besar: bikin rencana singkat dulu (plan mode), baru eksekusi.
3. Kerjakan sedikit-sedikit, jalankan `pnpm typecheck && pnpm lint && pnpm test` sebelum menandai selesai.
4. Untuk UI: jalankan app dan lihat hasilnya (Playwright MCP / screenshot kalau tersedia). Bandingkan dengan 06-design-system. Perbaiki yang jelek sebelum lanjut.
5. Update `PROGRESS.md`: centang item, tulis catatan sesi (apa yang selesai, keputusan, masalah, langkah berikutnya).
6. Commit per langkah berarti (conventional commits, Bahasa Inggris singkat). Jangan commit `.env`.

## Yang harus minta izin Abel dulu

Menambah dependency besar di luar stack, mengubah konvensi skema, menghapus data/fitur yang sudah jalan, memakai layanan eksternal/API key berbayar.

## Komunikasi ke Abel

Bahasa Indonesia santai, singkat, langsung ke inti. Jelaskan keputusan teknis pakai bahasa sederhana. Kalau kasih perintah terminal, kasih label di mana dijalankan (MacBook atau server). Jangan pakai em dash.

## Perintah

```
make up          # semua di Docker, build lokal (mode pitching) + tampilkan alamat tablet
make dev         # infra + mapconv (Docker) + web + worker dan simulator tiap site di laptop (hot reload), [SITE=x] satu site saja
make infra       # laptop: PostGIS + Redis (Docker) + migration, buat site kosong kalau belum ada site
make infra-base  # sama tanpa membuat site, dipakai semua perintah server
make migrate     # migration yang belum jalan: core, lalu tiap site (status: make migrate-status)
make mapconv     # cuma service konversi peta dasar (GDAL) di Docker, folder data/local/site-maps
make mapconv-test # tes konverter peta dasar di container (GDAL tidak ada di Mac)
make down        # matikan semua container (data DB aman)
make restart     # down lalu up (build lokal)
make site-up SITE=mbma   # nyalakan worker, simulator, mapconv satu site
make site-down SITE=mbma # matikan service satu site, site lain tetap jalan
make site-add SITE=mbma # buat site baru, isi datanya, nyalakan kalau app Docker jalan
make site-import SITE=wbn FROM=fms_wbn # pindahkan database lama ke fms_app, sekali saja (docs/09-deploy.md)
make user-add USERNAME=.. ROLE=.. NAME=".." # buat akun atau ganti password, [SITE=x] wajib kalau site lebih dari satu; server: make user-add-prod
make brand BRAND=enigma  # ganti nama + logo web (data/brands, bawaan btp), tanpa seed
make seed SITE=x # master data + peta + histori 30 hari satu site, lalu restart worker dan simulator Docker site itu. SITE boleh kosong kalau site cuma satu
make reset       # HAPUS semua site dan akun, migrate, lalu buat dan seed bka saja (volume peta upload `site_maps` ikut terhapus)
make up-prod     # server: pull image GHCR, migrate, jalankan (tanpa build)
make seed-prod SITE=x # server: seed satu site lewat image worker, data site itu diganti. Sesudah make up-prod, bukan sebelum
make haul-fill SITE=x # isi kelompok internal/eksternal + plan bulanan yang kosong di satu site, tanpa seed (server: haul-fill-prod)
make lan-ip      # alamat tablet di WiFi yang sama
make sim-check   # 1 shift simulasi di memori vs kalibrasi
make wbn-data    # bersihkan Excel klien WBN di data/source/wbn jadi JSON di data/profiles/wbn (butuh uv)
make capture     # screenshot otomatis
make check       # typecheck + lint + test
make psql SITE=x # masuk DB sebagai akun site itu, tanpa SITE: schema core. Redis: make redis-cli [SITE=x]
make logs        # log semua container, [SITE=x] satu site. Status: make ps
pnpm e2e         # smoke test Playwright (app harus jalan)
pnpm docs:pdf    # render docs/internal/*.html jadi PDF
```

Script root `package.json` yang wajib ada (dipanggil Makefile): `dev`, `build`, `seed`, `check`, `typecheck`, `lint`, `test`, `capture`. Tambahan: `e2e`, `sim:check`, `docs:pdf`.
