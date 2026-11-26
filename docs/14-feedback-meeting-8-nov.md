# Checklist feedback Wisnu + meeting 8 Nov 2026

Sumber: PDF `061126_Review FMS.pdf` (Wisnu, 6 Nov), catatan "Cycle Time Hauler" (Wisnu), notes meeting Minggu 8 Nov, dan FigJam "FMS user flow". Semua poin dicek ke kode `main` (e7cf225) tanggal 11 Nov 2026. Lanjutan dari `docs/13-feedback-tes-manual-1.md` (Grup D di sana = PDF Wisnu).

Tanda: `[x]` sudah ada di main dan dicek di kode. `[ ]` belum, atau baru sebagian (ditulis **Sebagian** kalau potongannya sudah ada). Kode di depan poin (T-1, G-3, ...) dipakai buat merujuk di chat atau commit.

## 1. PR #4 gelombang 1 (merged 10 Nov, CI hijau)

Isi PR sesuai notes: fase siklus, warna zona, kartu Dispatch, penanda muatan, geser polygon, lat/lon breakdown. Temuan waktu review:

- [ ] PR4-1. Tes geser polygon pakai mouse (Rute & Geofence, klik zona, Ubah bentuk, seret bagian dalam). Belum pernah dites.
- [x] PR4-2. Bug rit per truk di kartu Dispatch. **Selesai 11 Nov:** `liteUnits(shiftKey)` sekarang bawa `rit` tiap detik, jadi rit dan perkiraan produksi per truk naik live. Catatan awal: Angkanya cuma diisi dari snapshot SSE waktu halaman dibuka (`app/api/stream/route.ts`); update per detik dari worker (`liteUnits()`) tidak membawa `rit`. Jadi kalau halaman dibuka sebelum simulator selesai warm-up, rit per truk tetap 0 dan tidak naik tiap ritase baru, padahal total fleet (dari KPI) benar. Perkiraan produksi per truk ikut beku karena dihitung dari rit.
- [ ] PR4-3. Warna zona bentrok: front merah sama dengan area terlarang (kolam) dan status Breakdown; area disposal kuning sama dengan zona speed dan status Delay. Bedanya cuma garis putus-putus/arsir. Putuskan bareng warna baru di G-4.
- [ ] PR4-4. Label "Loading"/"Dumping" muncul selama truk bergerak di dalam area, termasuk saat merayap di antrian, jadi label bolak-balik Dumping dan Queue dump. Angka cycle time di laporan aman (dihitung dari jam tiba, mulai, selesai). Beres sendiri kalau G-3 jadi.

## 2. Sisa PDF Wisnu (Grup D di docs/13)

Sudah: D-2 Fuel, D-4 fuel consumption, D-5 drill-down PA/MA/UA/EU, D-6 pareto, D-7 ritase per jam, D-8 nama fase (PR #4), D-10 Gantung, D-14 Reconcile Refueling Unit, D-15 Hour Meter (HM), D-18..21 laporan per fleet.

- [ ] D-1. Form bugar selamat. Kode sudah di main, belum dites di app yang jalan.
- [ ] D-13. Dispatcher ubah estimasi unit ready. Kode sudah di main, belum dites di app yang jalan.
- [x] D-3. Dispatcher input cuaca Hujan/Cerah dengan jam mulai/selesai; jam hujan per shift dipakai di UA, EWH, produktivitas. **Selesai 20 Nov:** menu cuaca topbar dengan konfirmasi, `GET/POST /api/weather` (akses Dispatch), service sama dengan Demo Panel; UA tanpa standby di jam hujan (KPI live, Ringkasan, Laporan, tab Kinerja unit), produktivitas fleet per jam kerja tanpa hujan. EWH model waktu (jam operasi) memang tidak berubah oleh hujan. Rumus di 03-domain bagian 3.
- [x] D-9. Lokasi front (mis. "Front Pit Utara") di header kolom Dispatch. **Selesai 11 Nov malam:** `board()` mengisi `pitName` dari pit yang memuat titik tengah area muat (F1 sampai F3 Pit Utara, F4 dan F5 Pit Selatan). Catatan awal: tempatnya di UI ada (`pitName`) dan `packages/domain/src/pit.ts` ada, tapi server tidak pernah mengisi, jadi tidak pernah tampil.
- [x] D-11/12. "Area Muat" jadi "Area Front", "Area Dumping/buang" jadi "Area Disposal". **Selesai 12 Nov dini hari:** migration `20261111120000_rename_front_disposal_areas.sql` (UPDATE nama geofence, DB lama tidak perlu seed ulang), `data/site/geofences.geojson`, label tipe "Area front"/"Area disposal" (Rute & Geofence, Master Data, tablet, Setting fleet, laporan) + kamus EN (Front area, Disposal area). "Area Dumping ROM" ikut jadi "Area Disposal ROM" (lihat `questions.md`).
- [x] D-16. Alert fatigue dari dashcam (contoh dari simulator). **Selesai 20 Nov:** field `dms` (`drowsy`/`fatigue`) di telemetri, simulator mengirim event dashcam acak di unit berdashcam + skenario SCN-10 (DT-205 mengantuk), worker membuat alert Fatigue operator (mengantuk Kritis, lelah Peringatan) dengan `operatorId`, maks 1 per unit per tingkat per 10 menit. Lihat 02-features A7.
- [x] D-17. Safety: bagian fatigue per operator. **Selesai 20 Nov:** Safety > Fatigue operator terisi dari alert D-16 (per operator lewat `operatorId`).

## 3. Tablet operator

Sudah: P2H + HM awal, bugar selamat, Arahan penugasan, Shift selesai + HM akhir, Idle Front/Road/Disposal, riwayat jam masuk/pulang + HM di Kehadiran, chat (operator melihat "Control room", control room melihat nama operator).

- [x] T-1. Tombol merah "Lapor breakdown" jadi "Laporan Event" (11 Nov: satu lembar berisi Lanjut operasi, Breakdown, Standby, Delay, Idle).
- [x] T-2. Problem productivity bisa dicari (11 Nov: kotak cari; urutan disematkan dulu lalu paling sering dipakai unit itu 7 hari terakhir; sematkan di Master Data > Kode delay).
- [x] T-3. Breakdown masuk daftar Problem productivity tanpa sub-kategori (11 Nov: tulis kerusakan, tersimpan B09; kategori dipilih di papan Breakdown).
- [x] T-4. Standby: tambah "Standby due to Ready" (11 Nov: kode S14, juga status otomatis unit setelah perbaikan selesai sampai operator login).
- [x] T-5. Setelah breakdown selesai, operator isi P2H lagi (11 Nov: sesi tablet ditutup `repaired`, 13 Nov layar perantara dihapus, tablet langsung logout ke login dengan toast, lalu login + P2H dari awal).
- [x] T-6. HMBD (11 Nov: otomatis, bukan diisi operator: HM saat lapor, HM saat selesai, dan jam mesin hidup selama breakdown; tampil di papan Breakdown dan Riwayat unit).
- [x] T-7. "Muatan control di operator" (11 Nov: blok Menuju di tablet jadi penanda besar BERMUATAN (kuning) / KOSONG (abu, ikon garis putus) dengan tulisan).

## 4. Geofence, jalan, rambu

- [x] G-1. Polygon bisa digeser utuh (PR #4, tes mouse di PR4-1).
- [ ] G-2. Polygon bisa diperbesar/diperkecil utuh. Sekarang cuma geser titik sudut atau radius lingkaran.
- [ ] G-3. Dua kotak per area (konfirmasi 2x): Destination di luar (antri) + Processor di dalam (titik buang). Masuk destination = Queue dump, masuk processor = Dumping, keluar = Travel empty. Front kebalikannya: Queue loading, Loading, Travel load. 1 siklus = 1 rit. **Sebagian:** logika sekarang satu kotak + "berhenti di titik".
- [ ] G-4. Warna: ungu processor, kuning destination, biru waypoint jalan, merah front. **Sebagian:** front merah dan area disposal kuning sudah (PR #4); area terlarang dan zona speed perlu warna lain (PR4-3, Q-6).
- [ ] G-5. Waypoint jalan (biru) selain polygon, dengan STA tiap 50 m (STA 0+050, 0+100, 0+150, ...). **Sebagian:** STA otomatis tiap 50 m + STA manual sudah ada (Site Editor S4, menunggu tes manual Abel); rambu: lihat G-6.
- [ ] G-6. Rambu online di waypoint jalan: dispatcher pasang/ubah rambu, notif masuk tablet, bisa import file "dsf" (dugaan DXF, Q-5). **Kode selesai 13 Nov (Site Editor S5: tab Rambu & STA + Import DXF, toast tablet 200 m sebelum rambu), menunggu tes manual Abel.**
- [ ] G-7. Gambar jalan sendiri di peta. Kode selesai 13 Nov (Site Editor S4, tab Road), menunggu tes manual Abel.
- [ ] G-8. Dua halaman terpisah: Site monitoring (live, ada DT) dan Site editor (tanpa DT, ada jejak truk buat menentukan titik muat dan processor). Jejak sekarang cuma di Peta Live (10 menit unit terpilih) dan Playback.
- [x] G-9. Titik tujuan penugasan (titik biru di FigJam, mis. EX-01 ke Dumping Timur 2 diarahkan ke titik ini) bisa dipilih/digeser manual. **Selesai 20 Nov:** form area front/Processor di Site Editor punya pilihan "Titik henti truk" (otomatis atau satu simpul road di dalam area / paling jauh 20 m), `PATCH /api/site/geofences/:id` dengan `nodeId`; rute fleet aktif yang memakai area itu dihitung ulang (dengan konfirmasi kalau ada truk). Lihat 02-features A5.

## 5. Dispatch dan Setting fleet

- [x] F-1. Papan Dispatch: Front loading, operator excavator, produksi shift, Hauler (n), perkiraan produksi per truk, Bermuatan/Kosong (PR #4). Rit per truk beres di PR4-2.
- [x] F-2. Setting fleet. **Selesai 11 Nov malam:** kartu "Alat muat" digabung ke Front loading (excavator + area muat), "Truk" jadi Hauler dengan muatan per rit; dialog pakai Front loading, Dumping point, Hauler, "Hauler tersedia". Judul bagian "Rute" di dialog dibiarkan (belum ada padanan dari klien). Catatan awal: Kartu sudah (11 Nov): 3 per baris, Operator (crew shift), Front loading, Dumping point, Material, Jarak angkut, Produksi shift live; baris Rute dihapus. Sisa: label "Alat muat"/"Truk" di kartu dan "Alat muat"/"Titik buang"/"Truk"/"Rute" di dialog belum jadi Front loading/Dumping point/Hauler; muatan truk belum ada di kartu.
- [ ] F-3. Sudah (11 Nov): fleet lama terkunci ke excavatornya, truk dua daftar "Hauler tersedia" dan "Di fleet ini" (klik baris untuk memindah, tanpa centang), judul bagian "Hauler". Sisa: "Hauler tersedia" masih memuat truk cocok milik fleet lain ("pindah dari").
- [x] F-4. Template import fleet pakai Excel (unduh template, isi, upload). **Selesai 20 Nov:** tombol "Import Excel" di Setting fleet: unduh template, pratinjau per baris (baru, sudah ada dilewati, salah), import baris baru dalam satu transaksi lewat jalur Fleet baru (`GET /api/fleets/import/template`, `POST /api/fleets/import/preview`, `POST /api/fleets/import`). Lihat 02-features A4.
- [ ] F-5. Master view semua fleet (FigJam "Dashboard fleet update"): unit, penugasan, operator, fuel terpakai. **Sebagian:** Dispatch + panel Armada sudah menampilkan fleet, unit, operator, produksi; fuel per unit belum.
- [ ] F-6. Unit ADT (Bell, Komatsu, Volvo): model, ikon, unit demo, kalibrasi simulator. Sekarang cuma truk rigid HD785-7, HD465-7R, FMX 440. Ditunda dari PR #4.
- [x] F-7. Penanda muatan dari data truk (sensor payload) kalau tersedia. **Selesai 20 Nov:** worker memakai `payload` sampel telemetri kalau ada (bermuatan = payload >= 1), kalau tidak tetap dari geofence; ritase tetap dari geofence. Lihat 03-domain bagian 4.

## 6. Control room: event, laporan, breakdown, analytics

- [x] C-1. Kejadian terbaru: label prioritas per event (mis. Very important, Important, Normal, Safe) + warna + filter. **Selesai 20 Nov:** lencana Sangat penting / Penting / Normal / Aman di feed kejadian Peta Live + chip filter dengan jumlah (pilihan diingat per browser). Lihat 02-features A2.
- [x] C-2. Event penting "masuk area buang tapi keluar masih bermuatan". **Selesai 20 Nov:** alert baru `left_dump_loaded` (Peringatan, ke dispatcher, migration `20261120100000_left_dump_loaded_alert.sql`, `insertAlertOnce` supaya replay tidak dobel), muncul di Alert Center, toast, dan feed kejadian. Lihat 03-domain bagian 4.
- [ ] C-3. Laporan bisa diedit: export Excel, edit, import lagi.
- [x] C-4. Lat/lon di kartu Breakdown & Maintenance (PR #4).
- [ ] C-5. Alur mekanik (FigJam): base control planner + executor, work order/tiket (tanggal, HMBD, keterangan, lat/lon), tiket open, proses perbaikan, notif ready. **Sebagian:** papan Breakdown 5 tahap, role Maintenance, ETA ready (D-13), lat/lon; 11 Nov: kategori breakdown bisa diubah di papan, HM breakdown otomatis, Riwayat unit (tombol Riwayat di detail unit Peta Live).
- [x] C-6. EWH tampil di Ringkasan (14 Nov): EWH = jam operasi unit produksi (03-domain bagian 3), kartu + rincian per unit + tab Kinerja unit. Tidak menunggu D-3 lagi; koreksi hujan tetap bagian D-3.
- [x] C-7. "Tindakan perbaikan" dari pareto masalah (FigJam lajur Analytics), 14 Nov: tambah dari baris pareto Ringkasan, PIC, jatuh tempo, status, peningkatan sebelum vs sesudah.
- [ ] C-8. VNC/remote tablet. Keputusan dulu (Q-7).

## 7. Pitching dan bisnis (bukan kode)

- [x] P-1. Timeline baru: pitching November 2026, PoC Januari 2027, live awal Q2 2027. **Selesai 20 Nov:** `CLAUDE.md`, `README.md`, `docs/01-brief.md`, dan rencana migrasi sudah menulis timeline baru.
- [ ] P-2. Demo live saat pitching: server (`docs/09-deploy.md`), tablet fisik lewat LAN (Fase 6 belum), update `docs/08-demo-script.md` dengan fitur baru, latihan 2x berturut-turut.
- [x] P-3. Jawaban siap buat "data cycle time diinput dari mana" (PDF hal. 5): otomatis dari GPS + geofence (antri, muat, angkut, antri buang, buang, kembali), operator tidak input manual. **Selesai 20 Nov:** masuk tabel pertanyaan di `docs/08-demo-script.md` bagian 5.
- [ ] P-4. PR bisnis (FigJam): rincian invoice breakdown, skema 2 tahun lalu jadi hak milik.
- Lajur OOS di FigJam (management, realtime data, decision, revenue) = di luar scope.

## 7b. Tes manual Abel 12 Nov dini hari

- [x] U-1. Laporan Event kembali satu kolom, Breakdown di bawah Idle.
- [x] U-2. Pencet unit lain di peta tablet: kartu info + kamera ikut unit itu + tombol Kembali ke unit saya (kartu, bukan modal, supaya peta tetap kelihatan).
- [x] U-2.1. Chip "Sekarang: Operasi" di tombol Laporan Event dihapus.
- [x] U-3. Menu baru daftar semua unit + halaman detail per unit + riwayatnya: `/units` dan `/units/[id]` (12 Nov, kunci akses `units`, tab Kinerja / Fuel / Keselamatan / Perawatan / Riwayat ikut hak menu asli). Rancangan `docs/superpowers/specs/2026-11-12-daftar-unit-detail-design.md`, fitur di `docs/02-features.md` A2b. Commit lokal di branch `feat/demo-feedback-w2`, belum di-push; menunggu tes manual Abel (`docs/12-tes-manual-flow-v2.md`). Detail lain: `docs/15-site-editor-meeting-12-nov.md`.
- [x] U-4. Riwayat unit (sekarang tab Riwayat di detail unit): baris kartu mengisi penuh, lebih detail (berapa kali per status, ritase per jam operasi, jumlah breakdown, operator login), filter Hari ini dan Kemarin.
- [ ] U-5. Tablet jadi pemandu arah ala Google Maps ("100 m lagi belok kiri", realtime). Butuh rancangan dulu (graf jalan + simpul simpang sudah ada di `data/site/`). Bagian dari Site Editor (jalan custom, waypoint STA, rambu online): `docs/15-site-editor-meeting-12-nov.md`.
- [x] U-2b. Pindah kamera antar unit di peta tablet meluncur halus 0,9 detik (sebelumnya lompat). 12 Nov: masih patah, sekarang digambar tiap frame layar selama meluncur dan arah putar ikut kurva yang sama.

## 8. Perlu keputusan Abel / Mas Yosa

Q-1 sampai Q-4 dijawab 11 Nov (lihat `questions.md > Sudah dijawab > 11 Nov 2026`).

- Q-1. "Muatan control di operator" maksudnya apa? Usul: tombol Bermuatan/Kosong di tablet buat truk tanpa sensor payload.
- Q-2. "Laporan Event" dan "Problem productivity" jadi satu lembar atau tetap dua tombol? Usul: satu lembar "Laporan Event" berisi Breakdown, Standby, Delay, Idle, dengan kotak cari.
- Q-3. Breakdown tanpa kategori: kategori (Ban, Mesin, Hidrolik, ...) dihapus dari tablet? Pareto breakdown per kategori di Ringkasan butuh kategori. Usul: dispatcher/mekanik yang isi kategori di papan Breakdown.
- Q-4. "Standby due to Ready" menggantikan S06 Menunggu perintah, atau kode baru di sampingnya?
- Q-5. File "dsf" itu DXF (file CAD dari survey)?
- Q-6. Warna baru area terlarang dan zona speed, karena front sekarang merah dan destination kuning.
- Q-7. VNC: bikin sendiri di web atau pakai aplikasi remote jadi (AnyDesk/RustDesk/MDM di Android)? Usul: aplikasi jadi, versi web berat dan bukan inti FMS.
- Q-8. ADT: model dan jumlah (contoh Bell B40E, Volvo A40G, Komatsu HM400-5), tambah unit atau ganti sebagian truk lama?
- Q-9. STA: titik nol per jalan di mana, dan jaraknya tetap 50 m?

## 9. Sisa tes manual lama

- [ ] TM-1. Poin 24 docs/13 (Kembalikan EX-02) tidak tereproduksi, cek ulang.
- [ ] TM-2. P2H dengan satu item X (unit jadi breakdown).
- [ ] TM-3. Kehadiran dan Export Excel.
- [ ] TM-4. Lencana Siap / belum diakui di kartu truk Dispatch.
- [ ] TM-5. SCN-05 saat DT-204 masih rusak (saran cuma DT-209).
- [ ] TM-6. Ambil excavator pengganti dari fleet lain (EX-04).
- [ ] TM-7. Material ketiga + target, jam shift, hak akses, mode EN, reset Demo Panel.
- [ ] TM-8. Tablet di layar HP (393 px).

## 10. Urutan yang disarankan

Pitching bulan ini, jadi yang kelihatan di demo duluan:

1. Gelombang 2 (kecil, tablet + label): PR4-2, T-1 sampai T-6, F-2, D-9, D-11/12.
2. Gelombang 3 (selesaikan worktree): D-3 + C-6, D-16/17, tes D-1 dan D-13.
3. Gelombang 4 (geofence besar): G-3 + G-4 (sekalian PR4-3, PR4-4), G-2, G-5, G-6, G-8, G-7, G-9.
4. Gelombang 5: F-3, F-4, C-3, F-5, F-6, F-7, C-1, C-2, C-5, C-7.
5. Tes manual: PR4-1, TM-1 sampai TM-8.
6. Nunggu keputusan / di luar kode: Q-1 sampai Q-9, T-7, C-8, P-1 sampai P-4.

Versi halaman yang bisa dicentang tim: artifact [Checklist Perspective FMS](https://claude.ai/artifact/8wRroMTgctmZvw4ThReoUu) (centang tersimpan di database artifact, bukan di file ini).
