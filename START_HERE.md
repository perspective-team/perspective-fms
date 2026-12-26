# Mulai di sini

Panduan masuk repo **Perspective FMS** (demo). Repo: `github.com/perspective-team/perspective-fms` (public, jangan commit file klien atau rahasia). Cara jalanin singkat ada di `README.md`. Isi repo:

- **Spesifikasi lengkap** di `docs/` (fitur + kriteria selesai, rumus tambang, arsitektur, data model, design system, simulator, naskah demo).
- **Aturan buat Claude Code** di `CLAUDE.md` dan **checklist per fase** di `PROGRESS.md`.
- **Peta site tambang custom** di `data/site/` (terrain, pit berjenjang, disposal, jalan hauling + KM, geofence, rute). Liat `data/site/preview.jpg`.
- **Master data** di `data/master/` (35 unit, 84 operator, fleet, kode delay, pesan cepat, skenario demo). Angkanya udah dikalibrasi dari jarak rute asli di peta.
- **Skema database** di `infra/db/migrations/` (tabel tiap site) dan `infra/db/core/` (akun, role, daftar site) (udah dites di PostGIS 3.4, semua data udah dicoba masuk).
- **Docker + Makefile**, merek (nama + logo) di `data/brands/<merek>/` (ganti pakai `make brand`), dan **prompt siap paste** di `prompts/`.

## Yang perlu ada di MacBook

- Docker Desktop (atau OrbStack)
- Node 24 LTS + pnpm 12 (lewat `corepack enable`)
- Claude Code
- Python 3.11+ (opsional, cuma kalau mau generate ulang peta / master data)

## Langkah

### 1. Clone repo

MacBook (Terminal):
```bash
git clone git@github.com:perspective-team/perspective-fms.git
cd perspective-fms
corepack enable
pnpm install
```

### 2. Pasang MCP (opsional, tapi disaranin)

MacBook (Terminal):
```bash
claude mcp add --transport http context7 https://mcp.context7.com/mcp
claude mcp add playwright -- npx @playwright/mcp@latest
```

Context7 biar Claude Code baca docs library versi terbaru. Playwright biar dia bisa buka browser dan liat UI hasil kerjanya sendiri.

### 3. Nyalain database

MacBook (Terminal):
```bash
make infra
```

Postgres + PostGIS jalan di port **5433**, Redis di **6380** (sengaja beda dari default biar nggak bentrok sama yang udah ada di laptop lu). Semua site ada di satu database `fms_app`; kalau belum ada site, dibuatkan `bka` yang masih kosong. Masih ada data dari versi lama? Perintah ini berhenti dan mencetak perintah `make site-import` yang harus dijalanin (`docs/09-deploy.md`, bagian Pindahkan data dari versi lama). Ketik `make` buat liat semua perintah.

### 4. Mulai Claude Code

MacBook (Terminal):
```bash
claude
```

Fase 0 sampai 5 selesai, Fase 6 hampir selesai (sisanya di `PROGRESS.md`). Buat lanjut kerja, paste `prompts/01-continue.md` (baca `PROGRESS.md` dulu). `prompts/00-kickoff.md` cuma riwayat, dipakai kalau mau bangun ulang dari nol.

### 5. Kalau sesi putus atau mau lanjut besok

`claude --continue` buat lanjut sesi terakhir, atau buka sesi baru lalu paste `prompts/01-continue.md`. `PROGRESS.md` jadi pegangan posisi terakhir.

Urutan fase:
0. Fondasi
1. Mesin live + Site Monitor
2. Tablet + breakdown + chat
3. Dispatch (bagian Controlling)
4. Laporan + histori 30 hari
5. Demo Panel, kamera, polish
6. Docker demo + screenshot otomatis

Terakhir pakai `prompts/02-polish-and-capture.md` buat gladi demo dan ambil screenshot.

## Tips pakai Claude Code

- Sebelum kerjaan gede, tekan `Shift+Tab` sampai muncul "plan mode on". Dia bikin rencana dulu, nggak langsung ngubah file.
- Kalau sesi udah panjang, `/compact`. `PROGRESS.md` jadi pegangan antar sesi.
- Tiap akhir fase, cek sendiri di browser. Jangan cuma percaya kata "selesai".
- Desain kurang sreg: pakai `prompts/03-design-review.md`.
- Udah tau komoditas & armada Mas Yosa: pakai `prompts/04-ganti-komoditas.md`.

## Pas mau demo ke Mas Yosa

MacBook (Terminal):
```bash
make up        # semua di Docker, sekalian menampilkan alamat Control room & Tablet (sama dengan make lan-ip)
make seed      # sekali saja kalau site masih kosong (site lebih dari satu: make seed SITE=<id>), worker dan simulator di-restart otomatis
```

Buka alamat "Control room" di laptop, alamat "Tablet" di tablet (harus satu WiFi, paling aman hotspot HP sendiri). Demo Panel: `Ctrl+Shift+D` (tekan Reset sebelum mulai). Tur otomatis buat rekam video: `/live?tour=1`. Screenshot otomatis: `make capture`. Matikan: `make down`. Naskah lengkap, daftar screenshot, dan storyboard video ada di `docs/08-demo-script.md`.

## Yang bisa lu ganti sendiri

| Mau ganti                        | Caranya                                                                                                                                                       |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Logo                             | ganti file di `data/brands/<merek>/`, lalu `make brand BRAND=<merek>` (lihat `data/brands/README.md`)                                                         |
| Nama site / target produksi      | `data/master/site.json` (bka) atau `data/profiles/<site>/site.json`; target & aturan juga bisa diubah di Pengaturan (`make seed` mengembalikan ke default)    |
| Komoditas (batubara, nikel, dll) | `prompts/04-ganti-komoditas.md`                                                                                                                               |
| Video kamera di halaman Kamera   | taruh file `.mp4` di `apps/web/public/media/cameras/` (tanpa mp4 dipakai stream dummy HLS, lihat `DEMO_STREAMS` di `apps/web/src/app/(app)/cameras/page.tsx`) |
| Layout peta                      | ubah `tools/site/generate_site.py`, lalu `make site-data`                                                                                                     |

## Isi folder

```
perspective-fms/
  README.md              cara jalanin singkat
  START_HERE.md          file ini
  CLAUDE.md              aturan buat Claude Code
  PROGRESS.md            checklist fase + catatan antar sesi
  apps/                  web (Next.js), worker, simulator
  packages/              domain (rumus), shared (tipe & channel), db (client & seed)
  docs/                  spesifikasi (01 sampai 17)
  prompts/               prompt siap paste
  data/site/             peta: basemap WebP, GeoJSON, rute, glyph label, preview.jpg
  data/master/           master data JSON
  data/profiles/         profil site wbn dan mbma (data klien)
  data/brands/           merek: nama + logo per folder (make brand)
  infra/db/migrations/   skema tabel tiap site (SQL)
  infra/db/core/         skema core: akun, role, daftar site
  assets/brand/          sumber asli logo BTP (app memakai data/brands/)
  tools/                 generator peta & master data (Python)
  scripts/               capture screenshot, bundle Docker, render PDF docs, cctv.sh (video kamera demo)
  e2e/                   smoke test Playwright (pnpm e2e, config di playwright.config.ts)
  docs/internal/         ringkasan untuk tim (HTML + PDF, pnpm docs:pdf)
  .github/workflows/     build image ke GHCR (docker.yml)
  docker-compose.yml, Makefile, .env.example
```
