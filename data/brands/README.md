# Merek (brand) aplikasi

Nama dan logo yang tampil di web (bar atas, login, tablet, laporan, judul tab, favicon, ikon PWA) diambil dari
satu folder di sini. Bawaan `btp` (Beyond The Pit).

Ganti merek: `make brand BRAND=enigma` (balik: `make brand BRAND=btp`), menulis `FMS_BRAND` di `.env` dan
membuat ulang web Docker yang jalan. `make dev`: restart sendiri.

Urutan pilihan: env `FMS_BRAND` di `.env` (berlaku untuk server itu, semua site) > `brand.profile` di `site.json`
profil site aktif > `btp`. Folder yang tidak ada jatuh ke `btp`.

`brand.json`:

- `name`, `short`: nama di judul tab, kop laporan, label aksesibilitas, nama PWA, pembuat file Excel.
- `mark`: logo kecil di samping nama (kop laporan, layar penutup demo).
- `logo`: logo bar atas control room dan halaman 404.
- `full`: logo besar halaman login dan tablet.
- tiap logo: `on_dark` (tema gelap), `on_light` (tema terang dan cetak), `ratio` (lebar / tinggi viewBox).
- `favicon` (SVG), `app_icon` (PNG 512 x 512).
- `intro` (opsional): animasi pembuka di /login dan /tablet, sekali per tab browser (logout tidak memutar
  lagi). `kind` = komponen di `apps/web/src/components/brand/intro.tsx` (sekarang `enigma`), `colors` dipakai
  komponen itu. BTP tanpa animasi.

Merek baru: salin folder `btp`, ganti file dan isi `brand.json`, lalu `make brand BRAND=<folder>`.
Aplikasi Android punya nama dan ikon sendiri di APK (belum ikut config ini).
