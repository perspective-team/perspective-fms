# Perspective FMS

Fleet Management System untuk tambang batubara, versi demo. Dipakai untuk pitching ke klien (target Januari 2027) dan portofolio.
Tampil dan bekerja seperti produk asli. Bedanya cuma sumber data: sekarang dari simulator, nanti dari alat di unit.

Ringkasan 2 halaman untuk tim: [`docs/internal/perspective-fms-ringkasan-tim.pdf`](docs/internal/perspective-fms-ringkasan-tim.pdf).

## Isinya apa

| Bagian                          | Fungsi                                                                                                                                                                                                     |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Control Room** (`/`)          | Web untuk dispatcher, safety, maintenance, manajer: Peta Live, Ringkasan KPI, Alert, Dispatch, Chat, Breakdown, laporan Produksi, BBM, Safety, Playback, Kamera, Rute & Geofence, Master Data, Pengaturan. |
| **Tablet Operator** (`/tablet`) | Layar di kabin unit: speed, rute, status, lapor breakdown, chat, perintah dari dispatcher.                                                                                                                 |
| **Simulator**                   | 38 unit bergerak di site fiktif "Site Bukit Arang" (Kaltim), plus 9 skenario demo (ban pecah, overspeed, hujan, antri, dll).                                                                               |

Alur data: simulator kirim data mentah (GPS, speed, BBM) ke Redis, worker mengolah jadi ritase, status, alert, KPI, lalu web dan tablet menerima live lewat SSE.
Simulator tidak pernah menulis hasil olahan, jadi saat alat asli dipasang cukup ganti sumber datanya.

## Cara jalanin

Yang perlu terpasang: Docker Desktop (atau OrbStack) dan Node 24 LTS. Lalu sekali saja: `corepack enable`.

```bash
pnpm install
make up        # Postgres + PostGIS dan Redis di Docker, migrasi otomatis (.env dibuat sendiri)
make seed      # data master, peta, histori 30 hari (sekitar 30 detik)
```

Pilih satu mode (jangan dua-duanya, port 3000 bentrok):

```bash
make dev       # mode develop, hot reload
make demo      # mode pitching: semua di Docker, versi produksi. Matikan: make demo-down
```

Deploy ke server pakai image siap jadi dari GitHub Actions: lihat `docs/09-deploy.md`.

Buka:

- Control Room: http://localhost:3000, pilih "Masuk cepat". Password demo: `demo1234`.
- Tablet: `http://<IP laptop>:3000/tablet` (satu WiFi; IP dari `make lan-ip`). Pilih unit, operator, PIN `1234`.
- Bahasa: default Indonesia, ganti ke Inggris lewat tombol ID/EN (bar atas, login, tablet). Pilihan tersimpan per perangkat.
- Demo Panel: `Ctrl+Shift+D` di Control Room. Tekan "Reset" sebelum demo. Tur otomatis untuk rekam video: `/live?tour=1`.

Saat pertama start, simulator mengejar jam shift dulu 2 sampai 3 menit sebelum angka live stabil.

## Perintah lain

| Perintah       | Fungsi                                          |
| -------------- | ----------------------------------------------- |
| `make check`   | typecheck, lint, unit test                      |
| `pnpm e2e`     | tes alur utama di browser (app harus jalan)     |
| `make capture` | 14 screenshot otomatis ke `output/screenshots/` |
| `make reset`   | kosongkan database, migrate, seed ulang         |
| `make logs`    | log mode pitching                               |
| `make`         | daftar semua perintah                           |

## Struktur

```
apps/web         Next.js: Control Room, Tablet, API, SSE
apps/worker      olah telemetri: ritase, status, overspeed, idle, BBM, saran dispatch
apps/simulator   emulator alat + skenario demo
packages/domain  rumus tambang murni + unit test
packages/shared  tipe pesan, nama channel Redis, loader config
packages/db      client Postgres, seed
data/            peta site (GeoJSON, basemap) dan master data (unit, operator, fleet)
infra/db/        migrasi SQL (dbmate)
docs/            spesifikasi 01 sampai 09 + docs/internal (ringkasan tim)
```

Stack: Node 24, TypeScript, Next.js 16, React 19, Tailwind 4, MapLibre, ECharts, PostgreSQL 16 + PostGIS 3.4 (raw SQL, tanpa ORM), Redis 7, Docker.

## Mau ikut ngoding

1. Baca `CLAUDE.md` (aturan kode, juga dipakai Claude Code) dan `PROGRESS.md` (posisi terakhir).
2. Spesifikasi ada di `docs/`: fitur di `02`, rumus tambang di `03`, arsitektur di `04`, desain di `06`.
3. Sebelum push: `make check`.

## Kalau ada masalah

- Halaman error atau angka kosong: pastikan `make seed` sudah jalan, lalu cek http://localhost:3000/api/health (harus `ok`).
- Halaman reload terus di mode develop: matikan `make dev`, hapus `apps/web/.next`, jalankan lagi.
- Tablet tidak bisa buka alamat: cek satu WiFi dan firewall Mac mengizinkan koneksi masuk.
