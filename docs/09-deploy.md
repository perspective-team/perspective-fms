# Deploy ke server

Image dibuat GitHub Actions dan disimpan di GHCR. Server tidak build apa pun, cukup `make deploy`.
Alur: push ke `main`, workflow `Build images` jalan (cek kode, lalu build), server `make deploy`. Push yang cuma mengubah `docs/` atau file `.md` tidak memicu build; build manual bisa lewat tombol "Run workflow" (workflow_dispatch). PR ke `main` cuma menjalankan `pnpm check`, tanpa build image.
Server diurus Bang Aldyn. Repo ini cuma menyiapkan image di GHCR dan panduan ini.

## Pasang pertama kali

Server: Ubuntu 24.04 dengan Docker dan plugin Compose. Semua perintah dijalankan di server.

```bash
sudo apt install -y make
git clone git@github.com:perspective-team/perspective-fms.git
cd perspective-fms
cp .env.example .env
```

Ubah di `.env` sebelum lanjut:

| Key                  | Isi                                                                                                      |
| -------------------- | -------------------------------------------------------------------------------------------------------- |
| `SESSION_SECRET`     | hasil `openssl rand -hex 32`                                                                             |
| `POSTGRES_PASSWORD`  | password baru. Kalau DB sudah pernah dibuat di server ini, pakai password lama atau DB tidak bisa dibuka |
| `DEMO_PANEL_ENABLED` | `false` kalau Demo Panel tidak boleh terbuka                                                             |
| `TRUST_PROXY`        | `true` hanya kalau web di belakang reverse proxy sendiri (baca `X-Forwarded-For`)                        |

Opsional: `FMS_IMAGE_TAG` (kosong = `latest`, isi `sha-xxxxxxx` untuk balik ke versi lama) dan `FMS_IMAGE_PREFIX` (default `ghcr.io/perspective-team/perspective-fms`).

Login ke GHCR sekali saja. Token dibuat di GitHub: Settings, Developer settings, Personal access tokens (classic), izin `read:packages`. Akun harus punya akses ke repo.

```bash
docker login ghcr.io -u USERNAME-GITHUB
```

Jalankan aplikasi, lalu isi data awal:

```bash
make deploy
make seed-docker
docker compose --profile app restart worker simulator
```

`make seed-docker` mengganti seluruh isi database, jadi hanya untuk pemasangan pertama atau reset.

Buka port 3000 di firewall. Postgres dan Redis hanya terbuka di `127.0.0.1`. Aplikasi belum memakai HTTPS.

## Update versi

Tunggu workflow `Build images` hijau di tab Actions, lalu:

```bash
git pull
make deploy
```

Migration database ikut jalan otomatis.

## Perintah harian

| Perintah      | Fungsi                                     |
| ------------- | ------------------------------------------ |
| `make ps`     | status container                           |
| `make logs`   | log semua service, Ctrl+C untuk keluar     |
| `make down`   | matikan semua, data DB tetap aman          |
| `make deploy` | nyalakan lagi atau update ke image terbaru |

## Balik ke versi lama

Tag `sha-xxxxxxx` (7 huruf awal commit) ada di halaman package GHCR. Isi di `.env`, lalu deploy:

```bash
FMS_IMAGE_TAG=sha-xxxxxxx
```

Kosongkan lagi baris itu untuk kembali ke versi terbaru. Kalau versi lama butuh skema DB lama, restore dulu dari backup.
