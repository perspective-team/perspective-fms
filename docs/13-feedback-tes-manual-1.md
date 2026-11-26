# Feedback tes manual 1 (Abel, 8 Nov 2026)

Hasil tes tangan Abel atas `docs/12-tes-manual-flow-v2.md`. Nomor = nomor poin Abel. Centang kalau sudah dikerjakan dan dicek lewat Playwright.

## Keputusan Abel

- Poin 1: nama yang tidak muncul adalah hasil cari di kotak "Operator lain crew ini".
- Poin 7: tombol Shift selesai warna kuning (warna utama), hijau dipakai Mulai kerja, merah dipakai breakdown.
- Poin 14: Komunikasi jadi 3 tab: Terbaru | Chat | Broadcast.
- Poin 17: chat masuk langsung membuka layar chat kalau truk diam (speed 0). Kalau truk jalan, tampil kartu kecil dulu (keselamatan).
- Poin 22: search/filter di Breakdown, Alert Center, Kehadiran, Komunikasi, Master Data.
- Poin 25: CRUD lengkap lewat modal (tanda * untuk wajib, tipe input sesuai field) untuk Unit, Operator, Kode delay, Pesan cepat. Material sudah ada.
- Format status poin 6: "Sekarang: Delay: Isi BBM" (sama seperti panel Status).
- Warna toast poin 19: kritis merah, peringatan kuning, info biru, berhasil hijau, masing-masing dengan ikon.

## Grup A: bug + data sampah

- [x] Bersihkan fleet "Fleet E2E ..." sisa tes otomatis dari DB dev, dan buat tes e2e menghapus fleet yang dibuatnya (sekarang muncul 4 kolom EX-05 di Dispatch dan banyak kartu di Setting fleet/Peta Live). 22 fleet dihapus; `e2e/fleet-setting.spec.ts` membersihkan di `afterAll` (`e2e/db.ts`).
- [x] 1. Kotak cari "Operator lain crew ini" di tablet tidak menampilkan hasil. Tidak tereproduksi (pencarian mengembalikan hasil); hasil sekarang digulir ke tampilan karena di tablet tertutup keyboard/lipatan. Lihat `questions.md`.
- [x] 12. Lonceng notifikasi di navbar control room tidak bisa dipencet. Sekarang dropdown 5 alert terbuka terbaru + Buka Alert Center.
- [x] 18. Tablet, Problem productivity, kategori Idle (Front/Road/Disposal): tombol kembali sempat kuning 1 detik lalu abu-abu. Hilangkan flicker.
- [ ] 24. Setelah breakdown EX-02 selesai, EX-02 tidak bisa dikembalikan (tombol Kembalikan tidak berfungsi/tidak muncul) saat EX-05 jadi pengganti. Tidak tereproduksi 8 Nov malam: alur lengkap (lapor dari tablet, Cari pengganti EX-05, LV-02, Selesaikan, Kembalikan) jalan, dan kartu Breakdown #271 milik tes Abel bisa dikembalikan dengan tombol yang sama. Perlu dicek ulang Abel (lihat `questions.md`).
- [x] 13. Shift selesai di tablet: control room dapat toast "DT-103 shift selesai, <operator>".

## Grup B: tablet

- [x] 1b. Daftar operator di layar pilih operator: satu nama satu baris, lebar penuh (roster dan hasil cari).
- [x] 2. PIN salah tidak mengunci lagi (hapus batas 5x/5 menit). Server, kunci Redis `tablet:pinfail`, tes, dan docs dihapus; dicek 7x salah tetap 401, lalu PIN benar masuk. (Diganti 15 Nov, audit #4: 5x salah per operator lalu jeda 30 detik, 429 `PIN_COOLDOWN`, kunci `tablet:pin_fail:<operator>`; lihat docs/02 dan docs/12.)
- [x] 3. Broadcast "Kondisi aman" tampil hijau tanpa ikon peringatan kuning (dikenali dari pesan cepat BC06; teks bebas tetap kuning).
- [x] 4. Kartu Arahan penugasan: Mulai kerja hijau, Lapor kendala kuning.
- [x] 5. Setelah Mulai kerja, arahan penugasan tetap tampil di panel kanan di bawah Status.
- [x] 6. Tombol Problem productivity: "Sekarang: <kategori>: <detail>", contoh "Sekarang: Delay: Isi BBM".
- [x] 7. Shift selesai jadi tombol kuning dan masuk satu bagian dengan arahan penugasan di panel kanan (panel 380 jadi 440 px). Di HP tombol tetap di bar atas.
- [x] 8. Penugasan aktif dirapikan: tiap field ada label jelas (Alat muat, Titik muat, Titik buang, Material, Target). Di HP Material dan Target disembunyikan supaya peta kelihatan.
- [x] 9. Pakai ikon di field/bagian panel kanan.
- [x] 10. Shift selesai minta konfirmasi lewat modal sebelum ke form HM akhir.
- [x] 17. Chat masuk: kalau truk diam langsung buka layar chat; kalau jalan kartu kecil dulu (lihat keputusan). Juga toast kalau operator sedang membuka lembar lain (Menu, Problem productivity, dll).

## Grup C1: notifikasi control room

- [x] 11. Sidebar: hover menu menampilkan tooltip singkat isi menu. Nama + deskripsi katalog hak akses, rail sempit dan lebar, ID/EN.
- [x] 14. Komunikasi: tab Terbaru | Chat | Broadcast. Terbaru = yang punya pesan, campur, terbaru di atas (default).
- [x] 15. Chat masuk dari tablet berbunyi (ikut tombol Aktifkan suara). Sudah ada sebelumnya (`alert-toaster`), dicek: bunyi keluar setelah Aktifkan suara. Muat ulang halaman = klik Aktifkan suara lagi (aturan browser).
- [x] 16. Badge merah berisi angka di sidebar untuk yang baru (Komunikasi = chat belum dibaca, Alert = alert terbuka, Breakdown = belum selesai), live lewat event SSE.
- [x] 19. Toast control room punya ikon dan warna sesuai level (kritis, peringatan, info, berhasil). Diatur sekali di `providers.tsx`; toast sebelumnya ternyata putih di tema gelap, sekarang ikut token.

## Grup C2: peta, dispatch, master data, pengaturan

- [x] 20. Peta Live: hover unit menampilkan nama operator dan durasi kerja live, tanpa elipsis. Durasi jam:menit:detik berdetak, sejak login operator (kalau terlihat sejak halaman dibuka) atau awal shift; kartu melebar ikut isi.
- [x] 21. Peta Live: unit terpilih punya penanda jelas (cincin), dan marker dibedakan per status (Operasi, Delay, Standby, Breakdown) dengan warna + ikon. Cincin status tebal di bawah truk, lencana penuh warna (jam pasir, jeda, kunci pas), unit terpilih cincin tebal + halo dan digambar paling atas; Legenda pakai ikon yang sama.
- [x] 23. Dispatch: kartu truk breakdown (badge "Breakdown di luar MF" + tombol Cari pengganti) dirapikan, dan semua kartu truk tingginya konsisten. Semua kartu 88 px: status breakdown jadi satu baris merah, tombol Cari pengganti di baris aksi.
- [x] 26. Setting fleet jadi modal di tengah layar, lebih besar. Dua kolom di layar lebar: form kiri, peta rute besar + angka kanan.
- [x] 27. Pengaturan (administrator/developer) pakai tab. Tab Aturan alert, Target produksi (`?tab=targets`), Jam shift, Hak akses (sesuai hak akses); rail cuma menampilkan Pengaturan, URL `/shifts` dan `/access` tetap jalan.
- [x] 22. Search/filter di Breakdown, Alert Center, Kehadiran, Komunikasi, Master Data. Kehadiran dan Komunikasi sudah punya; ditambah kotak cari seragam (`SearchInput`) di Breakdown (+ filter kategori), Alert Center, dan tiap tab Master Data; Komunikasi pakai kotak yang sama.
- [x] 25. CRUD Master Data lewat modal: Unit, Operator, Kode delay, Pesan cepat. Modal tambah/ubah (tanda * merah, select/tanggal/PIN), Zod sama di dialog dan server, akses `master`, audit. Hapus data bawaan atau yang punya riwayat ditolak dengan pesan jelas, dialog menawarkan Nonaktifkan. Pesan cepat pindah ke tabel `quick_message` (migration `20261108090000_master_crud.sql`).

## Belum dites Abel (dari checklist 12)

- P2H dengan satu item X (unit jadi breakdown).
- Kehadiran dan Export Excel.
- Lencana Siap / belum diakui di kartu truk Dispatch.
- SCN-05 saat DT-204 masih rusak (saran cuma DT-209).
- Ambil excavator pengganti dari fleet lain (EX-04).
- Material ketiga + target, jam shift, hak akses, mode EN, reset Demo Panel.
- Tablet di layar HP (393 px).

## Grup B2: tablet, feedback kedua (8 Nov malam)

- [x] B2-1. Kartu Arahan penugasan sebelum Mulai kerja menutupi peta. Pindahkan ke panel kanan (tempat yang sama dengan Penugasan aktif), tombol Mulai kerja dan Lapor kendala ikut di sana. Peta bebas. Speed dan Menuju disembunyikan selama kartu tampil supaya muat 1280 x 800; HP: kartu di bawah Ritase/Status.
- [x] B2-3. Penugasan aktif di panel kanan diberi border (kartu), supaya rapi.
- [x] B2-4. Layar Problem productivity menampilkan status sekarang di atas (mis. "Status sekarang: Delay: Isi BBM") dan tombol status yang aktif ditandai (cincin + centang, juga grup Idle).
- [x] B2-5. Semua jam/timestamp tampil sampai detik (jam di bar atas tablet, waktu chat, waktu kejadian di control room). Tanggal saja dan laporan tetap. Jadwal shift, kehadiran, dan Jam mulai di ringkasan Shift selesai juga tetap jam:menit.
- [x] B2-6. Chat tablet: kotak Tulis pesan mengisi sisa tinggi kolom kanan. Enter kirim, Shift+Enter baris baru; HP tetap sebaris.
- [x] B3-1. Chat dari control room, diganti dari keputusan poin 17: truk jalan = kartu kecil (seperti sekarang); truk diam = modal di tengah yang memblok layar (Buka Chat / Tutup), bukan langsung membuka layar chat.
- [x] B3-2. Form HM awal (P2H) dan HM akhir (Shift selesai): tombol "Pakai HM terakhir" yang mengisi kolom dengan angka HM terakhir yang diketahui sistem (HM unit dari telemetri), operator tinggal cek/ubah. Asumsi: kalau HM telemetri lebih kecil dari HM patokan (HM terakhir tercatat / HM awal shift), tombol memakai HM patokan supaya tetap lolos cek.
- Jawaban B2-2: Penugasan aktif per unit. Truk melihat excavator, titik muat/buang, material, target; excavator melihat fleet-nya termasuk daftar truk.
- Jawaban B2-7: ya, chat dari control room langsung membuka layar chat kalau unit diam dan tidak ada layar lain terbuka; kalau jalan muncul kartu kecil. Diganti B3-1: unit diam sekarang modal pesan dulu.

## Grup D: review PDF teman Abel (061126_Review FMS.pdf)

Status terbaru Grup D dan feedback meeting 8 Nov: `docs/14-feedback-meeting-8-nov.md`.

Keputusan: istilah Inggris dipakai juga di mode Indonesia; kolom per jam laporan ikut shift terpilih; bugar selamat berisiko tetap boleh kerja + alert ke control room (sementara, lihat questions.md).

Teks/istilah:
- [x] D-2. "BBM" jadi "Fuel" di menu, judul halaman, alert "Anomali Fuel", "Fuel shift ini", "Fuel idle", Pengaturan "Fuel", deskripsi Ringkasan, laporan "Fuel & fuel ratio" + header Excel. Nama status/delay "Isi BBM" tetap.
- [x] D-10. MF di bawah 1: "Excavator nunggu" jadi "Gantung (kurang truk)".
- [x] D-14. "Rekonsiliasi isi ulang" jadi "Reconcile Refueling Unit".
- [x] D-15. "Jam mesin" jadi "Hour Meter (HM)" (halaman Fuel + Excel).
- [x] D-8. Tahap cycle time/status: Antri muat jadi Queueing at Loading Point, Muat jadi Loading, Angkut jadi Hauling, Antri buang jadi Queueing at Dumping Point, Buang jadi Dumping, Kembali jadi Returning to front. Excavator: Loading. (Diubah lagi sesudah demo 8 Nov: Queue loading, Loading, Travel load, Queue dump, Dumping, Travel empty. Selesai di PR #4.)
- [x] D-11/12. "Area Muat" jadi "Area Front", "Area Dumping/buang" jadi "Area Disposal" (nama geofence di data + semua label).

Fitur:
- [ ] D-1. Tablet: form bugar selamat setelah P2H (tidur >= 6 jam, minum obat, ada masalah, siap bekerja; Ya/Tidak). Jawaban berisiko: tetap boleh kerja, alert ke control room. Kode + unit test selesai 8 Nov malam, cek di app live menunggu.
- [x] D-3. Dispatcher input cuaca Hujan/Cerah (tombol cuaca topbar) dengan jam mulai/selesai tercatat; total jam hujan per shift dipakai di UA, EWH, produktivitas. Selesai 20 Nov, lihat docs/14 D-3.
- [x] D-4. Fuel consumption total semua unit + per unit (Ringkasan + halaman Fuel).
- [x] D-5. Ringkasan: klik kartu PA/MA/UA/EU membuka detail per unit, diurut dari yang paling jelek.
- [x] D-6. Ringkasan: "5 kendala teratas" jadi diagram pareto (batang jam + garis kumulatif %).
- [x] D-7. Ringkasan: Ritase per fleet per jam (nilai realistis, maks sekitar 25).
- [x] D-9. Dispatch: lokasi front excavator (mis. "Pit Utara") di header kolom.
- [ ] D-13. Breakdown: dispatcher bisa edit estimasi unit ready (jam) setelah info mekanik. Kode + unit test selesai 8 Nov malam, cek di app live menunggu.
- [x] D-16. Alert fatigue dari dashcam (contoh dari simulator). Selesai 20 Nov: field `dms` di telemetri, simulator mengirim event dashcam acak + SCN-10 (DT-205 mengantuk), worker membuat alert Fatigue operator dengan `operatorId`.
- [x] D-17. Safety: bagian event fatigue per operator. Selesai 20 Nov: Safety > Fatigue operator terisi dari alert D-16.
- [x] D-18..21. Laporan per fleet: tabel OB dan Coal dipisah; kolom Plan + Actual produktivitas per jam (ikut shift), lalu Produksi, lalu Problem productivity terbesar per fleet; hapus Ritase, CT rata-rata, Antri muat; Actual hijau kalau >= plan, merah kalau di bawah.
