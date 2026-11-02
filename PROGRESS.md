# PROGRESS.md

File serah terima antar sesi Claude Code. **Baca ini pertama, update ini terakhir.**

- Fase aktif: **Fase 6**
- Terakhir diupdate: 2 Nov 2026 siang, peta & grafik lebih ringan + tablet bisa dipakai di HP (branch `perf/live-render`)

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

- [x] Tablet (B1 sampai B7): pairing unit, login operator + P2H, layar navigasi, speed & rambu, status, lapor breakdown, chat dengan blokir ketik saat jalan, kartu perintah, peringatan overspeed/zona, tombol layar penuh.
- [x] Control room: toast + suara alert, Alert Center (A7), Komunikasi + broadcast (A6), papan Breakdown (A11) dengan penugasan mekanik (LV-02 jalan ke lokasi).
- [x] Role Safety dapat notif overspeed real-time.
- **Selesai kalau**: alur SCN-01 bisa dilakukan manual dari tablet sampai breakdown "selesai", chat 2 arah lancar, tablet siang/malam rapi.

## Fase 3: Controlling

- [x] Papan Dispatch (A4): drag kartu antar fleet + dialog efek, perintah ke tablet, status perintah.
- [x] Saran dispatch otomatis (worker) + kartu saran (setujui/abaikan) dengan angka sebelum/sesudah.
- [x] Aktifkan/nonaktifkan fleet (EX-05), perintah per unit (standby, lanjut, workshop, isi BBM, ke titik).
- [x] Editor geofence & rute (A5) [S].
- **Selesai kalau**: SCN-05 dan SCN-06 jalan dari UI asli, truk benar-benar pindah dan ritasenya tercatat di fleet baru, angka MF berubah sesuai perkiraan.

## Fase 4: Reporting & histori

- [x] Seed histori 30 hari (statistik, lihat 05-data-model bagian 4).
- [x] Ringkasan (A3), Produksi & Ritase (A8), BBM (A9), Safety (A10), statistik Breakdown (A11).
- [x] Laporan + export Excel + halaman cetak/PDF (A14).
- [x] Playback (A12) [S], Master Data (A15) [S].
- **Selesai kalau**: semua halaman laporan terisi angka masuk akal, angka Ringkasan = Laporan untuk periode sama, Excel rapi dibuka.

## Fase 5: Demo Panel, kamera, polish

- [x] Demo Panel (C1): semua skenario SCN-01 sampai SCN-09, kecepatan sim, cuaca, reset ke kondisi awal.
- [x] Kamera (A13) dengan placeholder rapi + dukungan video lokal.
- [x] Polish visual menyeluruh: cek tiap halaman vs 06-design-system (spasi, tipografi, state kosong/error, kontras, fokus keyboard, reduced motion). Hapus sisa gaya default.
- [x] Performa: profil peta & SSE, perbaiki kalau di bawah anggaran (04-architecture bagian 11). Diukur 1 Nov di `make demo` (build production, load laptop ~10): API laporan 30 hari p50 13 sampai 45 ms, p95 14 sampai 66 ms (anggaran 300 ms); SSE total 7,7 KB/detik, `units` 6,6 KB/detik (anggaran 8); Peta Live 58 fps rata-rata, frame p95 17,7 ms (Chromium Playwright, 1600x900).
- **Selesai kalau**: alur demo di `docs/08-demo-script.md` bisa dijalankan 2x berturut-turut (dengan reset) tanpa error.

## Fase 6: Docker demo & capture

- [x] Dockerfile `apps/web`, `apps/worker`, `apps/simulator` (lihat 04-architecture bagian 10). `make demo` jalan dari nol.
- [ ] Akses tablet via LAN (`make lan-ip`), web bind `0.0.0.0`. Sebagian: alamat LAN jawab 200 dari laptop, belum dicoba di tablet asli.
- [x] Tur otomatis `?tour=1` (C2) dan mode capture `?capture=1` (C3).
- [x] `make capture`: semua screenshot di `docs/08-demo-script.md` bagian 3 tersimpan di `output/screenshots/`.
- [x] Smoke test E2E Playwright (`pnpm e2e`, 11 test, termasuk dua bahasa).
- **Selesai kalau**: dari repo bersih, `make demo` + `make seed` cukup buat pitching, screenshot lengkap.

---

## Asumsi

- Penugasan mekanik: LV-02 jalan ke titik breakdown (lewat jaringan jalan lalu lurus ke titik). Saat tiba, simulator (sebagai mekanik) melapor "dalam perbaikan". Selesai tetap ditekan dispatcher. LV-02 kembali ke Workshop.
- Template pesan dispatcher: `{loader}` dipilih dari dropdown, `{lokasi}` diisi lokasi live unit, `{jam}` default 30 menit dari sekarang.
- Jenis ikon unit di tablet ditebak dari kode unit (DT-1xx HD785, DT-2xx HD465, DT-3xx FMX, EX, DZ, GR, WT, FT, LV).

- Kalibrasi simulator (`make sim-check`, shift siang, tanpa kejadian acak): OB ~12.600 BCM, batubara ~2.080 ton per shift, overspeed 5 sampai 10, idle 1 sampai 3, ritase suspect 0. Fuel ratio F1 0,75, F3 0,58 (kalibrasi 0,78 dan 0,59). Per fleet masih bisa beda sampai +-17% dari `fleets.json > calibration` (angka kalibrasi sudah memasukkan efisiensi 0,83 dan 9,5 jam efektif); total sesuai target.
- Label kode unit di peta pakai glyph Noto Sans (MapLibre butuh PBF), belum Archivo.
- PA/MA/UA/EU di KPI dihitung untuk dump truck + excavator saja (alat produksi).

- Login dibatasi 8 percobaan per 5 menit per username+IP (Redis). Kalau Redis mati, login tetap jalan.
- Menu "Rute & Geofence" ikut akses `dispatch` (tidak ada kunci sendiri di users.json).
- Editor geofence: geofence bawaan peta tidak bisa dihapus, cuma dinonaktifkan. Geofence buatan editor bisa dihapus selama belum punya riwayat (geofence_event, cycle, fleet).
- Waypoint rute dibatasi ke titik jaringan jalan (road node), karena simulator dan unit asli cuma bisa jalan di graf. Rute yang sudah pernah dikirim tidak bisa dihapus (riwayat perintah).
- Perintah `follow_route` dianggap selesai saat diterima operator (sama seperti `resume`). Unit standby di tujuan sampai dispatcher kirim Lanjut kerja.
- Tablet menampilkan rute `follow_route` selama perintah terakhir yang diterima unit adalah `follow_route` dan diterima kurang dari 12 jam lalu. Perintah lain yang diterima (mis. Lanjut kerja) mengembalikan rute fleet.
- Pengaturan (A16) yang bisa diubah: toleransi & durasi overspeed, ambang idle, deviasi BBM, selisih isi BBM, batas offline, target per shift. Aturan lain tetap di site.json. `make seed` mengembalikan semua ke default.

- Mode capture (C3) tidak membekukan jam lewat `SIM_START_TIME` (butuh restart simulator). `make capture` menjeda simulasi lewat Demo Panel saat memotret halaman laporan, lalu melanjutkan dan reset. Angka antar capture bisa beda tergantung jam saat dijalankan.
- Worker & simulator di Docker: di-bundle esbuild jadi satu file JS (`scripts/bundle-app.mjs`), paket `@fms/*` ikut di-bundle, dependency pihak ketiga dipasang lewat `pnpm deploy --prod --legacy`. `esbuild` jadi devDependency root (sudah ada di tree lewat tsx).
- SCN-07: LV-01 ditaruh 120 m di luar tepi lereng yang paling dekat jalan, lalu jalan lurus masuk 40 m (alert sekitar 30 detik). Rute lewat jalan butuh sampai 15 menit, terlalu lama buat demo.
- Bahasa: mode Inggris mempertahankan istilah lapangan yang sudah Inggris atau baku (Breakdown, Standby, Delay, Dispatch, Fleet, Payload, Fuel ratio, Overspeed, Idle, P2H, ISHOMA, KM, BCM). Ritase jadi Trips, BBM jadi Fuel. Nama tempat & geofence tidak diterjemahkan.
- Bahasa: angka di mode Inggris memakai format Inggris (`12,500 BCM`, `0.78 L/BCM`, jam `10:42`, `km/h`). Zona waktu tetap WITA. Rumus format Excel tetap, tampilannya ikut setelan Excel pembaca.
- Bahasa: teks yang disimpan DB (judul alert, catatan) tetap Indonesia dan diterjemahkan saat tampil. Teks bebas (chat, catatan yang diketik pengguna) tampil apa adanya. Pesan cepat yang dikirim di mode Inggris tersimpan dalam bahasa Inggris.
- Komoditas: batubara (profil `coal`). Mas Yosa belum konfirmasi. Ganti lewat `data/master/site.json > commodity_profile`.
- Site, unit, operator, angka produksi: fiktif tapi dikalibrasi masuk akal.
- Logo: sementara `assets/brand/perspective-mark.svg`, nanti diganti logo asli kalau ada.

## Keputusan

- 31 Okt 2026: periode laporan pakai hari produksi tambang (06.00 sampai 06.00 besok). Shift ini, Hari ini, 7 hari, 30 hari, MTD. Target periode = jumlah target shift yang mulai di periode itu.
- 31 Okt 2026: grafik ECharts dimuat modular (`echarts/core`), tema dari token CSS (`lib/charts/theme.ts`). Canvas tidak mendukung `color-mix`, jadi variasi warna pakai opacity. Setiap grafik punya tombol "Lihat tabel".

- 31 Okt 2026: driver `postgres` v4: transform `postgres.camel` ikut mengubah key di dalam kolom JSON. Diganti transform kolom saja (`packages/db/src/client.ts`), ada test-nya. Key JSON (mis. `calibration.load_min`) tetap snake_case.
- 31 Okt 2026: alur perintah dispatch: web simpan `dispatch_order` (sent) + `evt:ops order_created` + event UI ke tablet + `cmd:sim order`. Tablet asli menekan Terima (`/api/tablet/orders/:id/ack`), unit tanpa tablet asli diterima operator tiruan simulator 4 sampai 10 detik. Worker memproses `order_acked`: ubah `fleet_assignment`, status in_progress, selesai saat ritase pertama di fleet baru (atau tiba di Workshop/Fuel Station).
- 31 Okt 2026: saran dispatch dihitung worker tiap 60 detik dengan angka perencanaan kalibrasi fleet (waktu muat & CT tanpa antri) + jumlah truk aktual. Hasil sama dengan SCN-05 (DT-208 & DT-209, +99 BCM/jam). Truk yang dipindah: kode terbesar dulu (konvensi). Saran lama yang tidak relevan jadi `expired`.
- 31 Okt 2026: tablet operator: SSE `/api/tablet/stream` (kanal `ui:unit:{id}` + posisi semua unit + jam). Hub web pakai `psubscribe ui:unit:*`. Login tablet mengirim `operator_session` (worker memakai operator ini untuk ritase/overspeed) dan `cmd:sim tablet attached` (operator tiruan berhenti).
- 31 Okt 2026: `tailwind-merge` dikonfigurasi untuk skala font & radius custom (`lib/utils.ts`). Tanpa ini `text-kpi`/`text-speed` dibuang saat digabung dengan kelas warna.

- 31 Okt 2026: **MapLibre turun ke v5 (5.24)**. v6 memisah worker ke file `.mjs` terpisah dan tidak jalan dengan bundler Next 16 (Turbopack): worker termuat tapi style tidak pernah selesai. v5 worker-nya terbundel, langsung jalan. Sesuai syarat persetujuan Abel.
- 31 Okt 2026: logika "telemetri mentah jadi turunan" ada di `packages/domain/src/interpreter.ts` (`TelemetryInterpreter`), dipakai worker dan `sim:check` supaya aturannya satu. Worker = interpreter + IO (DB, Redis).
- 31 Okt 2026: simulator tidak menulis DB. Breakdown & isi BBM dari operator tiruan dikirim sebagai `evt:ops` (`breakdown_reported` tanpa id, `refuel_recorded` lengkap), worker yang membuat baris DB (source tetap `tablet`).
- 31 Okt 2026: worker membaca `tlm:raw` dan `evt:ops` dalam satu XREADGROUP lalu mengurutkan per `ts`, supaya status operator berlaku sebelum sampel di waktu yang sama. Event UI per kejadian hanya dipublikasikan saat worker sudah mengejar (bukan saat memproses buffer warm-up).
- 31 Okt 2026: simulator & worker menyimpan snapshot ke Redis (`sim:state`, `worker:state`) tiap 30 detik dan saat shutdown, jadi restart melanjutkan, bukan mulai ulang. `make seed` ikut membersihkan Redis.
- 31 Okt 2026: ikon unit di peta digambar di canvas per status (warna dari token), bukan SDF. Hasilnya sama (warna per status) tapi bisa ada outline, isi/outline bak, dan lencana status.
- 31 Okt 2026: `site-layout.geojson` memakai tipe `LinearRing` (bukan GeoJSON standar). `scripts/sync-assets.mjs` mengubahnya jadi `LineString` saat disalin ke `public/map`. File asli di `data/` tidak diubah.

- 1 Nov 2026: i18n tanpa library, teks Indonesia sebagai kunci (`tr()`), supaya kode tetap terbaca dan teks yang belum diterjemahkan jatuh ke Indonesia, bukan kosong. Bahasa aktif dibaca lewat `currentLocale()` di `@fms/domain`, bukan hook, supaya helper non-React dan format angka ikut. Ganti bahasa memuat ulang halaman. Klien: `Providers` memasang bahasa saat render. Route handler: AsyncLocalStorage per request (`server/i18n.ts`), disimpan di `globalThis` karena Next bisa memuat modul per route. Risiko yang diterima: dua request SSR berbeda bahasa yang berjalan bersamaan bisa berbagi nilai sesaat, paling buruk teks awal dikoreksi saat hidrasi. Tidak masalah untuk demo satu site.
- (catat keputusan teknis penting di sini, tanggal + alasan singkat)

## Pertanyaan untuk Abel

- (tulis di sini kalau ada yang butuh jawaban Abel, lanjut kerja dengan asumsi terbaik sambil menunggu)

## Catatan sesi

- **2 Nov 2026 sore, optimasi lanjutan (branch `perf/live-render`).** (1) Playback: grafik speed dibangun sekali per jejak; garis waktu sekarang elemen tipis di atas canvas lewat prop baru `marker` di `Chart` (posisi dari `convertToPixel`), jadi ECharts tidak memproses ulang data tiap geser (versi `markLine` + merge masih 200 ms/detik karena seri ikut diproses ulang). Jejak peta digabung per bucket speed (`components/playback/track.ts`, `trackLines`, tes `track.test.ts`), titik kejadian dicari biner (`nearestPoint`). Diukur di `make demo` (DT-204, 12 jam, 7.201 titik, putar x30 selama 10 detik, load laptop 11 sampai 23): JS 260 jadi 72 sampai 87 ms/detik, kerja main thread 310 jadi 107 sampai 128 ms/detik, heap 47 sampai 58 jadi 32 sampai 34 MB, 60 fps. Sisa beban dari MapLibre menggambar kursor. Skrip ukur ditulis ulang tiap sesi (Playwright + CDP `Performance.getMetrics`). (2+3) Papan Dispatch, daftar Armada, form breakdown: `applyLite` pakai ulang objek unit yang tidak berubah (tes baru di `store.test.ts`), komponen langganan field yang ditampilkan saja (`useUnitsField`, baris Armada jadi `UnitRow` ber-`memo`, kartu truk pilih `st`/`act`/`rit`). Diukur di `make demo` (15 detik, data live jalan): Dispatch JS 8 sampai 12 jadi 4 ms/detik. Profil Peta Live menunjukkan beban terbesar bukan React tapi MapLibre membuat & mengunggah atlas ikon per petak tiap `setData` (~75 unggahan/detik, 1,1 detik dari 10 detik dipakai premultiply). Perbaikan: source `units` `maxzoom` 12 (tablet 15) dan ikon unit 1,5x: unggahan 75 jadi 34/detik, atlas 392x426 jadi 296x370, JS Peta Live 310 sampai 340 jadi 211 sampai 233 ms/detik. Ikon dicek tetap tajam di layar 2x. (4) Gambar & file peta: membuka Peta Live dulu menggambar ~80 ikon di canvas (bayangan + `getImageData`), satu tugas panjang 230 sampai 300 ms. Sekarang ikon dibuat saat diminta layer (`styleimagemissing`) dan di-cache per tema selama sesi: tugas terpanjang saat buka Peta Live jadi di bawah 100 ms (layar 2x, `make demo`). File GeoJSON `/map/*` sudah di-cache 1 hari + gzip (kontur 480 jadi 107 KB), kontur cuma 18 ribu titik, jadi file khusus tablet tidak sepadan. Basemap 4096 px dipertahankan di layar 2x: unggah sekali ~57 ms, versi 2048 px buram di zoom awal.
- **2 Nov 2026 siang, peta & grafik lebih ringan (branch `perf/live-render`).** Peta Live dulu mengganti data unit 30x/detik terus, termasuk saat diam, karena nilai denyut breakdown ikut di data tiap unit. Sekarang: maksimal 20 fps dan cuma kalau ada unit bergerak, status berubah, atau pilihan berubah; denyut lewat `setPaintProperty` di layer `unit-pulse` (15 fps, hanya kalau ada breakdown); jejak cuma diganti saat ada titik baru. Diukur di dev (port 3005): `setData` turun dari 30 ke 17,4 per detik saat armada jalan. Gerak unit: simulator kirim posisi tiap 2 detik tapi interpolasi klien 1 detik, jadi unit jalan-berhenti; sekarang durasi interpolasi ikut jeda posisi baru (1,05 sampai 2,5 detik) dan posisi ulangan diabaikan (`lib/live/store.ts`, tes `store.test.ts`). Peta tablet: kamera digeser cuma kalau posisi/arah berubah, 20 fps, `pixelRatio` maks 1,5. Blur dibuang: panel atas peta tetap opasitas 95%, sheet tablet sekarang padat (`bg-bg`). `app/(app)/loading.tsx` baru supaya klik menu langsung pindah. ECharts dimuat lewat `lib/charts/echarts-setup.ts` (import bernama, jenis grafik lain ikut dibuang). Tablet di HP: layar pasang unit, login, P2H, layar utama, dan semua sheet sekarang punya susunan HP (`max-md:`), dicek dengan Playwright di 390 x 844, 393 x 852, 430 x 932, layout 1280 x 800 tetap sama; sheet tablet jadi padat karena blur dibuang. Dicek Abel di HP asli: lapor breakdown dari tablet sampai selesai dan chat jalan. Berikutnya (optimasi lanjutan, urut dampak): (1) Playback: opsi grafik dasar di-memo per `pts`, cuma `markLine` yang berubah, jejak jangan satu feature per segmen (`playback-view.tsx:158-272`, `chart.tsx` notMerge); (2) papan Dispatch: subscribe sempit, kartu truk di-`memo` (`dispatch-board.tsx:88,245`); (3) `applyLite` pakai ulang objek unit yang tidak berubah supaya daftar Armada & panel lain tidak render ulang tiap detik (`lib/live/store.ts`); (4) GeoJSON peta (~1 MB) & ikon di-cache sekali per sesi, tablet cuma kontur indeks (`components/map/icons.ts:323-342`), basemap 4096 px berat di layar Retina; (5) warm-up simulator 4,6 menit: kejar 30 sampai 60 menit terakhir saja, sisanya seed; (6) SSE abaikan backpressure (`server/realtime/sse.ts`); (7) Docker: cache mount pnpm & `.next/cache`, `mem_limit` per service. Ukur di `make demo` (build production), bukan `make dev`.
- **1 Nov 2026 sore, deploy lewat GHCR.** Build di VPS 2 vCPU 4 GB stuck sampai restart (dugaan kehabisan RAM, belum dicek di server; build web saja sekitar 1,5 GB di Mac). Sekarang GitHub Actions (`.github/workflows/docker.yml`) menjalankan `pnpm check`, lalu build 3 image ke GHCR; server cukup `make deploy`. Seed tanpa Node: `make seed-docker` memakai `dist/seed.js` di image worker. Dockerfile: `pnpm fetch` sebelum `COPY . .`. Dicek di Mac: ketiga image build (arm64), `seed.js` jalan sampai tahap konek DB, tanpa DB sungguhan. Satu build web pertama gagal saat barengan `make check` dan errornya tidak tertangkap; dua build berikutnya lulus, salah satunya tanpa cache. Panduan server: `docs/09-deploy.md`.
- **1 Nov 2026 siang, cek mode Inggris + ukur ulang performa.** Demo Panel mode Inggris: judul & ringkasan sudah diterjemahkan, tapi talking point (teks yang tampil di panel) belum, sekarang masuk `EN_DATA` + tes `i18n.test.ts` yang mewajibkan semua teks `demo-scenarios.json` punya terjemahan. Feed "Kejadian terbaru" mode Inggris masih "DT-105 keluar Area Muat EX-01" (teks dirangkai tanpa `tr()` di `lib/live/connector.tsx`), dibetulkan. Dua geofence uji (GF-RZ-01, GF-SZ-01) dihapus langsung di DB bersama riwayatnya (154 alert + aktivitasnya, 250 overspeed, 426 geofence_event), sisa 31 geofence bawaan. Performa diukur di mode pitching saat laptop lebih sepi, semua di bawah anggaran (lihat Fase 5). Belum: tablet asli via LAN (butuh tablet fisik, alamat `make lan-ip`).
- **1 Nov 2026 pagi, dua bahasa ID/EN.** Kamus `lib/i18n/en.ts` (UI, error server, laporan, data worker), tombol ID/EN di bar atas, login, pairing tablet, Menu tablet, tersimpan di cookie `fms_lang`. Default Indonesia. Format angka, satuan, jam, dan tanggal ikut bahasa (`packages/domain/src/format.ts`). Pesan validasi Zod bawaan dibuat ulang di mode Inggris. Excel: judul, nama sheet, kolom, nama file, dan isi data ikut bahasa. Penjaga: `i18n.test.ts` (kunci `tr()` wajib ada di kamus, placeholder cocok) dan `e2e/i18n.spec.ts` (telusuri 15 halaman mode Inggris, tablet sampai layar utama, error server, Excel). Masalah yang ketemu & beres: server jatuh ke Indonesia di sebagian route karena modul dimuat per route (store dipindah ke `globalThis`). Berikutnya: coba tablet asli via LAN, ukur ulang laporan saat laptop sepi.
- **1 Nov 2026 subuh, rute perintah di tablet + cek editor.** State tablet punya `orderRoute` (`activeOrderRoute` di `tablet.repository.ts`): garis rute, tujuan, jarak & ETA ikut rute perintah `follow_route`; tablet ambil ulang state saat perintah `completed` juga. Teks kartu perintah `follow_route` ditambah. Dicek dengan Playwright (ekstensi Chrome putus): DT-201 terima rute R-C-01 di tablet, garis kuning + tujuan Workshop tampil; setelah Lanjut kerja rute hilang. Editor `/geofences`: gambar lingkaran & polygon, simpan dan hapus lewat form, semua jalan, data uji sudah dihapus. Ketemu dan dibetulkan: toast menutupi tombol Simpan/Hapus di kanan bawah, sekarang toast editor di tengah bawah (`components/geofences/notify.ts`). Catatan: klik Terima pertama sempat menggantung di mode dev saat load laptop ~40 (route baru di-compile), percobaan berikutnya 0,2 detik. Berikutnya: ukur ulang laporan & profil peta/SSE saat laptop sepi, coba tablet asli via LAN.
- **1 Nov 2026, A5 editor rute & geofence + A16 Pengaturan.** `/geofences`: daftar per tipe + toggle, gambar polygon/lingkaran dan geser/sisip/hapus titik (event MapLibre sendiri, tanpa library draw), form tipe/nama/batas speed/material/excavator, validasi `ST_IsValid`. Tab Rute: klik asal, tujuan, waypoint di peta, `RoadGraph.routeVia` cari jalan tercepat, simpan, kirim ke unit/fleet (`follow_route`). `/settings`: aturan + target, disimpan di tabel baru `site_setting` (migration `20261103000000`), worker muat ulang lewat `rules_changed` dan mengubah objek aturan di tempat. Event UI baru `site_changed` supaya layar ambil ulang data. Pesan validasi Zod bawaan sekarang Bahasa Indonesia (`z.config(z.locales.id())`). Dicek di app (mode dev): zona terlarang baru langsung bikin alert `geofence_violation` tanpa restart, speed zone 20 km/jam bikin overspeed `zone_ref` baru, DT-201 jalan lewat rute ROM ke J2 ke Workshop lalu standby S06, ambang idle 2 menit langsung kepakai (alert "idle lebih dari 2 menit"), target OB berubah dari shift berjalan ke depan. `make seed` sekali: bersih, 30 hari `unit_state_daily`. Ukur ulang laporan: laptop tetap ramai, belum dicentang. `pnpm e2e` 6 lulus (2 baru); run pertama 3 gagal karena DB timeout saat load ~90, run kedua lulus semua. Belum dicek di browser: simpan dari form editor (ekstensi Chrome putus), lingkaran, tablet menampilkan garis rute order. Berikutnya: tablet tampilkan rute dari order `follow_route`, cek editor di layar demo, ukur ulang saat laptop sepi.

- **1 Nov 2026 dini hari, optimasi API laporan.** Penyebab utama: statistik planner Postgres hilang setelah DB crash/ganti image (`unit_state_log` dikira 112 baris, aslinya 166 ribu), jadi rencana query jelek. Perbaikan: `ANALYZE` di akhir seed + worker (saat start & tiap jam); tabel baru `unit_state_daily` (ringkasan detik per unit/status/alasan/operator per hari produksi tutup, migration `20261102000000`) diisi `refreshStateDaily` (seed + worker tiap 5 menit), laporan baca lewat `stateSeconds` (hasil dicek identik dengan query lama, selisih 0 detik); index `unit_state_log (ended_at)` supaya KPI shift tiap 10 detik tidak scan seluruh tabel; `fuelByUnit` (GROUP BY jsonb) dan `cyclesByUnit` (array_agg) ditulis ulang, 3 sampai 6x lebih cepat, hasil sama. Hasil (load laptop ~27, banyak proyek lain jalan): production p50 0,17 / p95 0,39, overview 0,13 / 0,22, fuel 0,11 / 0,16, safety 0,05 / 0,09 detik. Ukur ulang saat laptop sepi sebelum centang. Berikutnya: editor geofence & rute (A5), lalu Pengaturan (A16).
- **31 Okt 2026, Fase 5 selesai, Fase 6 hampir selesai.** Baru: Demo Panel (9 skenario, speed, jeda, cuaca, reset), Playback (jejak berwarna per speed, titik kejadian, play x1/x10/x30, grafik speed), Kamera, Master Data (unit, operator, fleet, geofence aktif/batas), statistik breakdown dipasang di halaman Breakdown, bingkai merah overspeed tablet diperbaiki (dulu tertutup isi). Semua skenario dicek: SCN-01 KM 5,0, SCN-02 55 km/jam di batas 40, SCN-03 18,7%, SCN-04 32 unit S01 lalu lanjut, SCN-05 DT-208 & DT-209, SCN-06 DT-305/306 ke F5, SCN-07 alert 32 detik, SCN-08 offline lalu pulih di detik 90, SCN-09 18 unit S08 lalu lanjut, reset bersih. Fase 6: Dockerfile ketiga app, `make capture` (14 screenshot), `pnpm e2e` (4 lulus), tur `/live?tour=1`, mode `?capture=1`. Masalah: Postgres di Docker dua kali restart sendiri (backend exit code 2, tanpa pesan), pulih sendiri dan app nyambung lagi; `shm_size: 256mb` ditambahkan, belum terbukti penyebabnya.
- **31 Okt 2026 malam.** Penyebab Postgres restart ketemu: image `postgis/postgis` cuma amd64, di Mac M jalan lewat emulasi (lambat, CPU DB ~38%, crash tiap beberapa menit, ini yang bikin `make demo` terasa lag). Ganti ke `imresamu/postgis:16-3.4` (arm64 native), volume lama dipakai lagi setelah `REINDEX` + `REFRESH COLLATION VERSION`. CPU DB idle ~0%, API laporan 30 hari 0,27 sampai 0,42 detik. Rail bisa dibuka tutup (tombol di bawah, tersimpan per browser). README.md dibuat, repo di `perspective-team/perspective-fms` (private).

- **31 Okt 2026, Fase 4 (wajib) selesai.** `pnpm seed` sekarang juga mengisi histori 30 hari (~22 detik): 31 ribu ritase, 160 ribu interval status, 25 ribu baris BBM per jam, 840 isi ulang (8 selisih), 88 breakdown, 148 overspeed, 244 alert, hujan 7 sampai 10 hari. Histori berhenti di awal shift berjalan, shift berjalan diisi simulator. Satu sumber query di `server/modules/reports/reports.repository.ts` untuk Ringkasan, halaman analitik, dan Laporan/Excel. Halaman: Ringkasan (hero produksi, SR, FR, PA/MA/UA/EU, produksi per jam + garis target, CT bertumpuk per fleet, ritase per fleet, distribusi waktu per kelas, 5 kendala), Produksi (tren 30 hari, tabel per unit + drill-down ritase, produktivitas excavator, suspect), BBM (FR per fleet, fuel rate per jam vs standar, paling boros, rekonsiliasi merah > 5%), Safety (peta titik rawan, skor operator, Sudah dibina + catatan, area terlarang), Breakdown (+ statistik 30 hari MTTR/MTBF/respon/kategori/PA), Laporan (6 jenis, pratinjau, Export Excel rapi, Cetak/PDF tema terang). Belum: Playback (A12) & Master Data (A15), keduanya [S]. Berikutnya: Fase 5 (Demo Panel).

- **31 Okt 2026, Fase 2 & 3 (wajib) selesai.** Tablet `/tablet`: pairing unit (localStorage), login roster + keypad PIN, P2H 8 item, peta navigasi course-up dengan rute tugas, rambu batas + speed besar, tujuan + jarak + ETA, ritase/target, status, lapor breakdown 2 tap + pelacak status, chat (ketik diblokir saat > 5 km/jam), banner broadcast & zona, bingkai merah + bip overspeed, kartu perintah + Terima, tema siang/malam otomatis per shift, layar penuh, PWA manifest. Control room: toast + suara (Web Audio, tombol Aktifkan suara), Alert Center (filter, laci detail, terima/tugaskan/catatan/selesaikan, waktu respon, timeline), Komunikasi (thread, dibaca/terkirim, template, broadcast semua/per fleet), papan Breakdown (5 kolom, tugaskan LV-02, mulai perbaikan, selesai), papan Dispatch (gauge MF, kartu magnet drag & drop + dialog efek, saran Setujui/Abaikan, aktifkan fleet, perintah per unit, status perintah + tanda > 60 detik). Diuji: SCN-01 manual (tablet lapor, terima, LV-02 berangkat), SCN-05 (setujui saran, assignment pindah), SCN-06 (aktifkan EX-05 + DT-305/306), kartu perintah tablet. Belum: editor geofence/rute (A5, [S]). Berikutnya: Fase 4 (histori 30 hari + laporan).

- **31 Okt 2026, Fase 1 selesai.** Simulator (mesin keadaan truk/excavator/support, speed dari grade + rambu + kepatuhan operator, antrian muat & buang, ISHOMA bergilir, isi BBM, breakdown & idle acak, perintah `cmd:sim`, snapshot, warm-up dengan backpressure). Worker (status jam kerja, zona, ritase dari geofence, overspeed, idle, offline, BBM per jam, isi ulang, alert, KPI tiap 10 detik, posisi tiap detik). SSE `/api/stream` + store klien + reconnect. Peta Live: basemap + kontur + jenjang + jalan + rambu + KM + geofence + unit bergerak halus 30 fps + panel Armada + detail unit + feed + strip KPI + layer & legenda. Warm-up 11 jam shift butuh ~4,6 menit (worker ~2.600 pesan/detik). Masalah yang ketemu & beres: dev server Next yang basi bikin halaman reload terus (restart `next dev` menyelesaikan), MapLibre v6 tidak cocok (turun ke v5), CSS MapLibre menimpa `position:absolute` kontainer peta. Berikutnya: Fase 2 (tablet, breakdown, chat, alert center).

- (sesi terbaru di paling atas: tanggal, yang selesai, masalah, langkah berikutnya)
