# PROGRESS.md

File serah terima antar sesi Claude Code. **Baca ini pertama, update ini terakhir.**

- Fase aktif: **Fase 2**
- Terakhir diupdate: 31 Okt 2026, Fase 1 selesai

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

- [x] Simulator: graf jalan, mesin keadaan truk/excavator/support, model speed & BBM, emit `tlm:raw`, jam simulasi, warm-up dari awal shift.
- [x] Worker: konsumsi `tlm:raw`, status live di Redis, simpan telemetri, geofence enter/exit, ritase (cycle), model waktu, BBM per jam, overspeed, idle, offline, KPI shift, publish `ui:events`.
- [x] SSE `/api/stream` + store live di klien (reconnect + indikator koneksi).
- [x] Peta Live (A2): basemap + layer vektor + unit bergerak halus + panel Armada + detail unit + feed kejadian + strip KPI.
- [x] Ikon alat (SVG top-down, SDF) + gaya geofence/jalan/rambu/KM sesuai 06-design-system bagian 6.
- [x] `sim:check`: hasil 1 shift dekat dengan `fleets.json > calibration` (+-10%).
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

- Kalibrasi simulator (`make sim-check`, shift siang, tanpa kejadian acak): OB ~12.600 BCM, batubara ~2.080 ton per shift, overspeed 5 sampai 10, idle 1 sampai 3, ritase suspect 0. Fuel ratio F1 0,75, F3 0,58 (kalibrasi 0,78 dan 0,59). Per fleet masih bisa beda sampai +-17% dari `fleets.json > calibration` (angka kalibrasi sudah memasukkan efisiensi 0,83 dan 9,5 jam efektif); total sesuai target.
- Label kode unit di peta pakai glyph Noto Sans (MapLibre butuh PBF), belum Archivo.
- PA/MA/UA/EU di KPI dihitung untuk dump truck + excavator saja (alat produksi).

- Login dibatasi 8 percobaan per 5 menit per username+IP (Redis). Kalau Redis mati, login tetap jalan.
- Menu "Rute & Geofence" ikut akses `dispatch` (tidak ada kunci sendiri di users.json).

- Komoditas: batubara (profil `coal`). Mas Yosa belum konfirmasi. Ganti lewat `data/master/site.json > commodity_profile`.
- Site, unit, operator, angka produksi: fiktif tapi dikalibrasi masuk akal.
- Logo: sementara `assets/brand/perspective-mark.svg`, nanti diganti logo asli kalau ada.

## Keputusan

- 31 Okt 2026: **MapLibre turun ke v5 (5.24)**. v6 memisah worker ke file `.mjs` terpisah dan tidak jalan dengan bundler Next 16 (Turbopack): worker termuat tapi style tidak pernah selesai. v5 worker-nya terbundel, langsung jalan. Sesuai syarat persetujuan Abel.
- 31 Okt 2026: logika "telemetri mentah jadi turunan" ada di `packages/domain/src/interpreter.ts` (`TelemetryInterpreter`), dipakai worker dan `sim:check` supaya aturannya satu. Worker = interpreter + IO (DB, Redis).
- 31 Okt 2026: simulator tidak menulis DB. Breakdown & isi BBM dari operator tiruan dikirim sebagai `evt:ops` (`breakdown_reported` tanpa id, `refuel_recorded` lengkap), worker yang membuat baris DB (source tetap `tablet`).
- 31 Okt 2026: worker membaca `tlm:raw` dan `evt:ops` dalam satu XREADGROUP lalu mengurutkan per `ts`, supaya status operator berlaku sebelum sampel di waktu yang sama. Event UI per kejadian hanya dipublikasikan saat worker sudah mengejar (bukan saat memproses buffer warm-up).
- 31 Okt 2026: simulator & worker menyimpan snapshot ke Redis (`sim:state`, `worker:state`) tiap 30 detik dan saat shutdown, jadi restart melanjutkan, bukan mulai ulang. `make seed` ikut membersihkan Redis.
- 31 Okt 2026: ikon unit di peta digambar di canvas per status (warna dari token), bukan SDF. Hasilnya sama (warna per status) tapi bisa ada outline, isi/outline bak, dan lencana status.
- 31 Okt 2026: `site-layout.geojson` memakai tipe `LinearRing` (bukan GeoJSON standar). `scripts/sync-assets.mjs` mengubahnya jadi `LineString` saat disalin ke `public/map`. File asli di `data/` tidak diubah.

- (catat keputusan teknis penting di sini, tanggal + alasan singkat)

## Pertanyaan untuk Abel

- (tulis di sini kalau ada yang butuh jawaban Abel, lanjut kerja dengan asumsi terbaik sambil menunggu)

## Catatan sesi

- **31 Okt 2026, Fase 1 selesai.** Simulator (mesin keadaan truk/excavator/support, speed dari grade + rambu + kepatuhan operator, antrian muat & buang, ISHOMA bergilir, isi BBM, breakdown & idle acak, perintah `cmd:sim`, snapshot, warm-up dengan backpressure). Worker (status jam kerja, zona, ritase dari geofence, overspeed, idle, offline, BBM per jam, isi ulang, alert, KPI tiap 10 detik, posisi tiap detik). SSE `/api/stream` + store klien + reconnect. Peta Live: basemap + kontur + jenjang + jalan + rambu + KM + geofence + unit bergerak halus 30 fps + panel Armada + detail unit + feed + strip KPI + layer & legenda. Warm-up 11 jam shift butuh ~4,6 menit (worker ~2.600 pesan/detik). Masalah yang ketemu & beres: dev server Next yang basi bikin halaman reload terus (restart `next dev` menyelesaikan), MapLibre v6 tidak cocok (turun ke v5), CSS MapLibre menimpa `position:absolute` kontainer peta. Berikutnya: Fase 2 (tablet, breakdown, chat, alert center).

- (sesi terbaru di paling atas: tanggal, yang selesai, masalah, langkah berikutnya)
