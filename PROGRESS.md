# PROGRESS.md

File serah terima antar sesi Claude Code. **Baca ini pertama, update ini terakhir.**

- Fase aktif: **Fase 1**
- Terakhir diupdate: 31 Okt 2026, Fase 0 selesai

Prioritas fitur ada di `docs/02-features.md` ([W] wajib, [S] sebaiknya, [B] bonus). Satu sesi idealnya menyelesaikan satu fase atau sebagian besar fase. Jangan pindah fase sebelum kriteria selesai fase sekarang tercentang, kecuali Abel minta.

---

## Fase 0: Fondasi

- [x] Monorepo pnpm: `apps/web`, `apps/worker`, `apps/simulator`, `packages/domain`, `packages/shared`, `packages/db`. TS strict, Biome, Vitest.
- [x] Script root: `dev`, `build`, `seed`, `check`, `typecheck`, `lint`, `test`, `capture` (yang belum relevan boleh placeholder yang jelas pesannya).
- [x] `make up` jalan, migration masuk (skema sudah ada di `infra/db/migrations`).
- [x] `packages/db`: client postgres + seed master & peta dari `data/` (lihat `docs/05-data-model.md` bagian 2). `make seed` bisa diulang (idempotent: kosongkan tabel terkait lalu isi).
- [x] `packages/shared`: tipe `TelemetryV1`, skema event, `channels.ts`, loader `site.json`.
- [x] `packages/domain`: format id-ID, shift & WITA, model waktu (PA/MA/UA/EU), match factor + produktivitas, label lokasi (KM HR-01), semuanya dengan unit test.
- [x] Web: token warna (gelap/terang), font Archivo (sumbu wdth), kerangka app (rail, bar atas, routing per role), login + masuk cepat per role, halaman kosong per menu dengan empty state yang rapi.
- [x] Aset peta disajikan statis dari `apps/web/public/map/` (salin/symlink `data/site/*.webp`, `*.geojson`, `glyphs/`).
- **Selesai kalau**: `make up && make seed && make dev` jalan bersih, login sebagai dispatcher tampil kerangka app yang sudah sesuai design system, `make check` hijau.

## Fase 1: Mesin live + Peta Live

- [ ] Simulator: graf jalan, mesin keadaan truk/excavator/support, model speed & BBM, emit `tlm:raw`, jam simulasi, warm-up dari awal shift.
- [ ] Worker: konsumsi `tlm:raw`, status live di Redis, simpan telemetri, geofence enter/exit, ritase (cycle), model waktu, BBM per jam, overspeed, idle, offline, KPI shift, publish `ui:events`.
- [ ] SSE `/api/stream` + store live di klien (reconnect + indikator koneksi).
- [ ] Peta Live (A2): basemap + layer vektor + unit bergerak halus + panel Armada + detail unit + feed kejadian + strip KPI.
- [ ] Ikon alat (SVG top-down, SDF) + gaya geofence/jalan/rambu/KM sesuai 06-design-system bagian 6.
- [ ] `sim:check`: hasil 1 shift dekat dengan `fleets.json > calibration` (+-10%).
- **Selesai kalau**: 38 unit bergerak halus, ritase bertambah sendiri dari geofence, KPI live masuk akal, F2 terlihat antri dan F4 terlihat excavator nunggu.

## Fase 2: Tablet + alur breakdown & komunikasi

- [ ] Tablet (B1 sampai B7): pairing unit, login operator + P2H, layar navigasi, speed & rambu, status, lapor breakdown, chat dengan blokir ketik saat jalan, kartu perintah, peringatan overspeed/zona, tombol layar penuh.
- [ ] Control room: toast + suara alert, Alert Center (A7), Komunikasi + broadcast (A6), papan Breakdown (A11) dengan penugasan mekanik (LV-02 jalan ke lokasi).
- [ ] Role Safety dapat notif overspeed real-time.
- **Selesai kalau**: alur SCN-01 bisa dilakukan manual dari tablet sampai breakdown "selesai", chat 2 arah lancar, tablet siang/malam rapi.

## Fase 3: Controlling

- [ ] Papan Dispatch (A4): drag kartu antar fleet + dialog efek, perintah ke tablet, status perintah.
- [ ] Saran dispatch otomatis (worker) + kartu saran (setujui/abaikan) dengan angka sebelum/sesudah.
- [ ] Aktifkan/nonaktifkan fleet (EX-05), perintah per unit (standby, lanjut, workshop, isi BBM, ke titik).
- [ ] Editor geofence & rute (A5) [S].
- **Selesai kalau**: SCN-05 dan SCN-06 jalan dari UI asli, truk benar-benar pindah dan ritasenya tercatat di fleet baru, angka MF berubah sesuai perkiraan.

## Fase 4: Reporting & histori

- [ ] Seed histori 30 hari (statistik, lihat 05-data-model bagian 4).
- [ ] Ringkasan (A3), Produksi & Ritase (A8), BBM (A9), Safety (A10), statistik Breakdown (A11).
- [ ] Laporan + export Excel + halaman cetak/PDF (A14).
- [ ] Playback (A12) [S], Master Data (A15) [S].
- **Selesai kalau**: semua halaman laporan terisi angka masuk akal, angka Ringkasan = Laporan untuk periode sama, Excel rapi dibuka.

## Fase 5: Demo Panel, kamera, polish

- [ ] Demo Panel (C1): semua skenario SCN-01 sampai SCN-09, kecepatan sim, cuaca, reset ke kondisi awal.
- [ ] Kamera (A13) dengan placeholder rapi + dukungan video lokal.
- [ ] Polish visual menyeluruh: cek tiap halaman vs 06-design-system (spasi, tipografi, state kosong/error, kontras, fokus keyboard, reduced motion). Hapus sisa gaya default.
- [ ] Performa: profil peta & SSE, perbaiki kalau di bawah anggaran (04-architecture bagian 11).
- **Selesai kalau**: alur demo di `docs/08-demo-script.md` bisa dijalankan 2x berturut-turut (dengan reset) tanpa error.

## Fase 6: Docker demo & capture

- [ ] Dockerfile `apps/web`, `apps/worker`, `apps/simulator` (lihat 04-architecture bagian 10). `make demo` jalan dari nol.
- [ ] Akses tablet via LAN (`make lan-ip`), web bind `0.0.0.0`.
- [ ] Tur otomatis `?tour=1` (C2) dan mode capture `?capture=1` (C3).
- [ ] `make capture`: semua screenshot di `docs/08-demo-script.md` bagian 3 tersimpan di `output/screenshots/`.
- [ ] Smoke test E2E Playwright.
- **Selesai kalau**: dari repo bersih, `make demo` + `make seed` cukup buat pitching, screenshot lengkap.

---

## Asumsi

- Login dibatasi 8 percobaan per 5 menit per username+IP (Redis). Kalau Redis mati, login tetap jalan.
- Menu "Rute & Geofence" ikut akses `dispatch` (tidak ada kunci sendiri di users.json).

- Komoditas: batubara (profil `coal`). Mas Yosa belum konfirmasi. Ganti lewat `data/master/site.json > commodity_profile`.
- Site, unit, operator, angka produksi: fiktif tapi dikalibrasi masuk akal.
- Logo: sementara `assets/brand/perspective-mark.svg`, nanti diganti logo asli kalau ada.

## Keputusan

- (catat keputusan teknis penting di sini, tanggal + alasan singkat)

## Pertanyaan untuk Abel

- (tulis di sini kalau ada yang butuh jawaban Abel, lanjut kerja dengan asumsi terbaik sambil menunggu)

## Catatan sesi

- (sesi terbaru di paling atas: tanggal, yang selesai, masalah, langkah berikutnya)
