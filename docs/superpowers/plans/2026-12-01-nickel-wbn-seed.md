# Rencana: profil site nikel WBN dari data asli

Tanggal: 1 Des 2026. Branch: `feat/nickel-wbn-seed` (dari `dev`). Hasil akhir: PR ke `dev`, tidak di-merge, server demo tidak disentuh.

## Keputusan Abel (1 Des 2026)

- Demo pindah ke tambang nikel. Datanya data asli dari 4 file Excel klien, dan nama operator serta nama perusahaan boleh asli.
- Data batubara (Site Bukit Arang, 40 unit) tetap disimpan. Pilihan profil site cuma muncul untuk role developer.
- Semua unit muncul di peta, masing-masing bergerak sesuai jenisnya. Bebannya diukur dulu di lokal; kalau peta patah-patah, cari alternatif (urutannya di Fase 6).
- Histori memakai tanggal asli (29 Okt sampai 25 Nov 2026). Hari ini tetap diisi simulator. Tanggal 26 Nov sampai kemarin sengaja kosong.
- Zona waktu ikut lokasi: WIT (`Asia/Jayapura`). Shift 06:00 dan 18:00 WIT (asumsi, lihat `questions.md`).
- Boleh menambah jenis unit baru lewat migration.
- Template P2H per jenis unit dikerjakan juga. Fitur revenue belum.
- Semua dites di lokal (DB lokal boleh di-reset). Kalau aman, push dan PR ke `dev`, lalu update TODO dan semua docs.

## Sumber data

Excel mentah ada di `data/source/wbn/` (di-gitignore, karena data klien dan besar). Script pembersih menghasilkan JSON yang di-commit di `data/profiles/wbn/`.

| File                                                     | Sheet terpakai                                                                | Isi                                                                                                 |
| -------------------------------------------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `PRODUKSI MINING 29 OKTOBER - 27 NOVEMBER 2026 (3).xlsx` | `Daily Prod` (16.286 baris), `HM` (13.776), `Fuel` (5.739), `LIST UNIT` (280) | Ritase loader ke ADT per shift, HM/WH/BD/standby per unit per shift, isi BBM, master unit           |
| `1. FR.STM.MO-001 P2H ADT.xls`                           | `STM.FR.PROD-001ADT` (rev 003)                                                | P2H ADT: 32 item, seksi A/B/C, kode bahaya AA/A                                                     |
| `2. FR.STM.MO-002 P2H DTH WT FT ST MH.xls`               | `STM.FR.PROD-002DTH` (rev 003)                                                | P2H DT/WT/FT/ST/MH: 27 item, kode AA/A                                                              |
| kedua file P2H                                           | `STM.FR.MO.PROD-001/003/004` (2017)                                           | Pre start check lama: ADT, Excavator-Breaker, Bulldozer/MG/WL/VB, kode A/B/C                        |
| `Estimasi Revenue WBN November 2026.xlsx`                | `Outlook`, `MTD Outlook`                                                      | Faktor ton ke BCM dan plan volume bulanan (dipakai untuk target). Sisanya untuk fitur revenue nanti |

Tidak dipakai: `Sheet2` (pivot), `Rehandling LD_TF_006` (Juni sampai Juli, di luar periode).

### Fakta data yang sudah dicek

- Material Daily Prod: WASTE 8.655 baris, SAP 3.794, LIM 2.732, LAM 1.015, TOPSOIL 89, BIOMASS 1. Kolom `Remarks` memecah lagi: HGS, BRK, QUARRY, LIM, BOULDER, SAP, INPIT, TPSL.
- Payload per trip: `Ton` = trip x 33,984; `Ton (WBN)` = trip x 32,5 (dipakai untuk penagihan). Pakai 32,5.
- Faktor BCM dari sheet `Outlook` (dihitung balik): WASTE dan QUARRY ton / 2,11; LIM / 1,64; SAP / 1,86 (= ton x 5/6 / 1,55); TOPSOIL / 1,4.
- Pit: BLB12, TF5, BLB10, BLB05, BLB09, TF9, BLB5 (BLB5 = BLB05). Area besar: TOFU (pit TF*), BLB, LIMBER.
- 76 nama dump area. Ada ejaan ganda: `AKSES_LOADING_ POINT`, `TOS_TF_PP_07` vs `TOS_TF_PPP_07`, `REKLAMASI_AREA23` vs `REKLAMASI_AREA_23`.
- Loader: 30 EXC di produksi; hauler: 54 ADT. Semuanya ada di `LIST UNIT`.
- HM: 267 unit. 11 unit tidak ada di `LIST UNIT` (BD 5007, BD 5008, EXC 71, EXC 79, FT 09, GN 28, GN 87, LV 8147, MH 23, TS 11, WT 32). Fuel: 14 unit tidak ada di `LIST UNIT`. Unit ini ikut ditambahkan ke master, jenisnya ditebak dari prefix.
- Operator: 7.031 baris HM ada namanya. 1.310 baris berisi lebih dari satu nama (`A / B`). Setelah dipecah dan spasi dirapikan ada 667 nama unik.
- WH + BD + standby = 12 jam per shift, kecuali 12 baris (ADT 117/118 di 2 Nov dan 23 Nov punya 2 baris per shift).
- Standby minimal -0,04 (pembulatan): di-clamp ke 0.
- Fuel rate genset GN 29 sampai 4.762: biarkan liter-nya, buang fuel rate-nya (dihitung ulang sendiri).
- Lokasi isi BBM sangat beragam (119 nilai). Dinormalisasi: `JL 9`/`JL 09`/`JLN 9`/`JALAN 09` jadi `JL 09`, dan seterusnya.
- `LIST UNIT`: `ADT 140` dobel, 1 baris tanpa jenis.

## Fase

Setiap fase selesai dengan `pnpm typecheck && pnpm lint && pnpm test` hijau dan commit sendiri.

### Fase 1: script bersih-bersih (`tools/wbn/`)

- Python `tools/wbn/build_wbn.py`, jalan lewat `uv run --with openpyxl --with xlrd python -I tools/wbn/build_wbn.py` (target `make wbn-data`).
- Output di `data/profiles/wbn/`: `units.json`, `equipment-models.json`, `operators.json`, `production.json` (baris Daily Prod bersih), `hour-meter.json`, `fuel.json`, `p2h-templates.json`, `site.json`, `fleets.json`, plus `report.md` (jumlah baris, apa yang dibuang dan kenapa).
- Ada self-check (assert) untuk total trip, ton, dan liter sebelum dan sesudah dibersihkan.

### Fase 2: profil site yang bisa dipilih developer

- Data batubara tetap di `data/master` + `data/site`. Profil nikel ada di `data/profiles/wbn` (master) dan peta di `data/profiles/wbn/site/`.
- Profil aktif disimpan di DB (setelan), default `bka`. Seed membaca `SITE_PROFILE` (env) atau setelan itu.
- Pengaturan: bagian "Profil site", cuma tampil untuk role developer. Mengganti profil berarti seed ulang (data diganti). Ada dialog konfirmasi dan status proses. Seed dijalankan worker, bukan web.
- Zona waktu dan label (WITA/WIT) diambil dari profil, bukan hardcode `Asia/Makassar`. Logika shift ikut zona profil.

### Fase 3: skema

Migration baru (tidak mengubah migration lama):

- Kelas unit baru: `adt`, `wheel_loader`, `compactor`, `tower_light`, `genset`, `manhaul`, `support` (service/tyre/crane/lowboy/forklift/telehandler/mesin las/pompa/kompresor/truk barang/water fill). DTH 30T masuk `dump_truck`. Update `UNIT_CLASSES`, ikon peta, label i18n.
- Material WBN: WASTE (BCM, waste), TOPSOIL (BCM, waste), QUARRY (BCM, waste), LIM, SAP, LAM (WMT, product). Waste tetap BCM: ton dari Excel dikonversi pakai faktor di atas, ton aslinya disimpan juga.
- `operator_session.source` ditambah `import`.
- Tabel P2H: `p2h_template` (id, kode dokumen, revisi, judul, kelas unit), `p2h_item` (template, seksi, urutan, label, kode bahaya, PIC). Jawaban tetap di `operator_session.p2h`.
- Kolom asal data untuk histori impor (blok, kategori EXPIT/INPIT, remarks) disimpan di `cycle.meta` jsonb kalau belum ada kolom yang cocok.

### Fase 4: master + peta WBN

- Unit 291 (280 + 11 dari HM/Fuel), model per jenis, operator 667 (crew A/B per unit dari operator yang paling sering di shift DS/NS).
- Fleet: pasangan EXC ke ADT dari Daily Prod tanggal terakhir (25 Nov).
- Peta: pakai peta fiktif yang ada (tidak ada koordinat asli). Pit dan dump diberi nama asli: 7 pit, dump teratas menurut jumlah trip. Nama site: "Site Tofu - BLB (WBN)".
- Target per shift dari plan bulanan sheet `MTD Outlook` dibagi jumlah shift.

### Fase 5: histori asli 28 hari

- `cycle`: setiap baris Daily Prod dipecah jadi N trip. Jamnya disebar rata dalam shift WIT, `source='backfill'`.
- `unit_state_log` dari HM: WH jadi operasi, BD jadi breakdown, standby jadi standby (alasan dipetakan ke `delay_code`). Urutan dalam shift dikarang, karena tidak ada jam mulai.
- `breakdown` dari `Justifikasi Breakdown`; `refuel_event` dari Fuel; `operator_session` dari HM (`source='import'`, HM login/logout asli).
- `unit_state_daily` lewat `refreshStateDaily`. Target: seed di bawah 2 menit.

### Fase 6: simulator semua unit + uji beban

- Perilaku per kelas: produksi (EXC/ADT/DTH) ikut fleet; support jalan ke titik kerja; tower light/genset/pompa diam di pit atau dump (tower light nyala malam); unit breakdown/scrap/demob diam di workshop.
- Ukur di lokal: KB/detik SSE, CPU dan RAM worker/simulator/web, FPS peta di browser (Playwright). Batas sekarang: SSE di bawah 8 KB/detik, peta 20 fps.
- Kalau lewat batas, coba berurutan: (1) unit diam tidak kirim update, (2) unit support update tiap 5 detik, (3) SSE kirim unit yang berubah saja, (4) unit support cuma tampil saat zoom dekat. Hasil ukur ditulis di `docs/07-simulator.md`.

### Fase 7: template P2H

- Seed template dari Excel: ADT (FR.STM.MO-001 rev 003), DT/WT/FT/ST/MH (FR.STM.MO-002 rev 003), Excavator dan Dozer/MG/WL/VB (form 2017). Profil batubara: checklist lama jadi template juga.
- Tablet: P2H memakai template sesuai kelas unit. Item kode AA rusak: unit tidak boleh jalan (stop operasi) dan breakdown otomatis. Item kode A rusak: boleh jalan dengan peringatan perbaikan 1 x 24 jam.

### Fase 8: verifikasi + docs + PR

- `make reset` dengan profil wbn dan bka, `make check`, `pnpm e2e` (kedua profil kalau sempat; minimal bka hijau seperti sebelumnya, wbn smoke).
- Cek manual lewat screenshot: peta, dashboard, laporan, tablet P2H.
- Docs: `docs/05-data-model.md`, `docs/07-simulator.md`, `docs/03-domain-mining.md` (faktor nikel), `docs/09-deploy.md`, `README.md`, `PROGRESS.md`, `questions.md`; jalankan agen `docs-sweep`.
- Push dan PR ke `dev` (assignee `marcoabelz`).
