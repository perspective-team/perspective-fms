# Tes manual flow v2 (branch `feat/flow-v2-next`)

Checklist buat dicoba tangan sebelum merge. Semua fitur ini sudah lulus tes otomatis (`make check`, `pnpm e2e`); yang dicek di sini rasa pakainya.

## Siapkan

- Di worktree `perspective-fms-next` (MacBook): `make dev`, buka `http://localhost:3400`.
- Login control room: `dispatcher`, `admin`, `safety`, `manager`, `maintenance` dengan password `demo1234`. `developer` pakai `DEVELOPER_PASSWORD` di `.env` worktree.
- Tablet: buka `http://<ip laptop>:3400/tablet` di tablet atau HP (`make lan-ip`), PIN operator `1234`.
- Kalau halaman aneh atau error "is not a function": ikuti skill `restart-dev` (proses Next lama bisa masih memegang port).

## Tablet operator

- [ ] Pasang unit (mis. DT-103), pilih operator, PIN. Kotak cari "Operator lain crew ini" menemukan operator unit lain.
- [ ] PIN salah berkali-kali: pesan "PIN salah" jelas, tidak pernah terkunci, PIN benar langsung masuk.
- [ ] P2H: semua aman + HM awal, lalu form Bugar selamat ("Selamat datang, nama", 4 pertanyaan Ya/Tidak + centang jujur, tombol Kirim terkunci sampai lengkap), lalu kartu Arahan penugasan (muat, buang, material) tampil di panel kanan (peta bebas), tombol Lapor kendala dan Mulai kerja.
- [ ] P2H dengan satu X + alasan: tidak bisa mulai kerja, unit jadi breakdown (tanpa form Bugar selamat).
- [ ] Bugar selamat dengan jawaban berisiko (mis. tidur 6 jam: Tidak): tablet tetap lanjut ke penugasan, control room dapat alert peringatan "DT-xxx: operator belum fit (tidur kurang dari 6 jam)", laci Kehadiran operator itu menampilkan risikonya.
- [ ] Papan Breakdown: setelah Terima laporan, "Isi estimasi ready", pilih jam (atau 1 jam): kartu jadi "Estimasi ready 14.30 (diubah nama)" dan ikut berubah di tab control room lain tanpa muat ulang. Jam yang sudah lewat hari ini = besok.
- [ ] Laporan Event (tombol merah, tanpa chip "Sekarang: ..."): satu kolom, "Status sekarang: ..." di atas, Breakdown paling bawah setelah Idle, alasan 4 per baris di tablet mendatar, tombol status aktif bercentang; ganti ke Delay/Standby/Idle, lalu Lanjut operasi. Kotak cari (mis. "licin"), urutan: yang disematkan dulu lalu paling sering dipakai unit itu 7 hari, ada Standby due to Ready (S14).
- [ ] Laporan Event > Breakdown: tulis kerusakan tanpa pilih kategori, kirim; papan Breakdown menandai "Belum dikategorikan", pilih kategori di kartu. Selesaikan: tablet tampil "Perbaikan selesai", login + P2H + Bugar selamat lagi, unit Standby due to Ready sampai login. Kartu menampilkan HM lapor dan mesin hidup.
- [ ] Truk di tablet: blok BERMUATAN (kuning) / KOSONG (abu) terbaca jelas dari jarak 1 m.
- [ ] Menu Unit > klik unit > tab Riwayat: Shift ini, Hari ini, Kemarin, 7 hari, 30 hari (Kemarin = satu hari penuh kemarin), baris kartu mengisi penuh (jam, % dan berapa kali per status), bar status per hari, kejadian, breakdown, operator.
- [ ] Peta tablet: pencet unit lain, ikon berwarna status, kamera ikut unit itu, kartu info muncul tanpa nama operator; Kembali ke unit saya mengembalikan kamera ke unit sendiri.
- [ ] Jam bar atas, jam chat, dan jam kejadian (alert, breakdown, feed) tampil sampai detik.
- [ ] Chat saat unit diam: kotak Tulis pesan mengisi sisa kolom kanan, Enter kirim, Shift+Enter baris baru.
- [ ] Shift selesai: modal konfirmasi dulu, isi HM akhir, konfirmasi kalau selisih besar, layar ringkasan (nama material, bukan kode).
- [ ] Pesan dispatcher saat truk diam: modal pesan di tengah (Tutup / Buka Chat), Buka Chat membuka layar Chat. Saat truk jalan: toast, ketuk buka modal, X menutup. Cek juga di 393 px (HP).

## Control room

- [ ] Peta Live: detail unit menampilkan operator login atau operator "terjadwal".
- [ ] Peta Live, arahkan kursor ke unit: kartu hover menampilkan operator (nama penuh) dan durasi kerja jam:menit:detik yang berdetak. Operator "terjadwal" tanpa durasi.
- [ ] Peta Live: status terbaca dari cincin warna di bawah truk + lencana (jam pasir Delay, jeda Standby, kunci pas Breakdown), unit terpilih bercincin tebal + halo walau truk bergerombol. Legenda cocok.
- [ ] Kehadiran (`/attendance`): kartu tepat waktu/telat/absen, filter, laci per operator ikut berubah saat operator login atau keluar, Export Excel.
- [ ] Dispatch: lencana Siap / belum diakui di kartu truk.
- [ ] Dispatch > Setting fleet (editor = dialog besar di tengah, peta rute di kanan): buat fleet baru (pilih excavator di Front loading, material, Dumping point), peta rute + angka perencanaan muncul, simpan, truk pindah. Kartu memuat Front loading (excavator + area muat), Operator, Dumping point, Material, Jarak angkut, Hauler (jumlah truk + muatan per rit), Produksi shift (tanpa Rute). Ubah fleet lama: Front loading terkunci, truk dipindah lewat dua daftar "Hauler tersedia" dan "Di fleet ini".
- [ ] Breakdown satu truk (Demo Panel SCN-01), lalu Cari pengganti dari papan Breakdown: pilih truk, fleet asal ikut berubah, tombol Kembalikan setelah perbaikan.
- [ ] Truk breakdown di papan Dispatch: kartu tetap di kolom fleet (semua kartu sama tinggi) dengan baris merah "Breakdown, di luar MF" + tombol Cari pengganti, MF EX-02 jadi 1,20 dan tertulis "MF tanpa DT-204 (breakdown)" (juga di panel Armada Peta Live). SCN-05 saat DT-204 masih rusak: saran cuma DT-209.
- [ ] Lapor breakdown EX-02 (papan Breakdown): kolom EX-02 di Dispatch "Alat muat breakdown", MF 0, tombol Cari pengganti di header. Panel: EX-05 di Excavator bebas, EX-03/EX-04 di Dari fleet lain dengan peringatan fleet asal berhenti, EX-01 tidak bisa dipakai.
- [ ] Site Monitoring (`/site`): cuma lihat, klik geofence muncul info di kanan, legenda 4 warna, tanpa tombol edit. Tombol "Buka Site Editor" cuma untuk dispatcher/admin. `/geofences` lama pindah ke `/site`.
- [ ] Site Editor (`/site/editor`): pilih Area Front EX-01, Ubah bentuk, seret pegangan di luar sudut kotak putus-putus: bentuk membesar/mengecil dari tengah, luas di form berubah, Simpan berhasil. Gambar persegi, seret titik sudutnya: cuma titik itu yang pindah. Login safety: menu Site dan Editor tidak ada.
- [ ] S2 kotak kuning (`/site`): tiap Area front dan Processor punya kotak kuning "Destination ..." di jalan masuk, grup Destination 9 kotak, panel info area kerja menyebut kotaknya. Label tipe disposal sekarang "Processor".
- [ ] S2 Site Editor: klik Area Front EX-01, kotak kuningnya ikut tersorot, tombol "Buat ulang dari jalan masuk" minta konfirmasi lalu toast "GF-DS-LZ-01 dibuat ulang". Klik kotak Destination: Tipe abu-abu terkunci, "Area kerja: Area Front EX-01", tanpa Hapus. Ubah bentuk kotak lalu geser sebagian ke dalam area merah, Simpan: bagian yang masuk area hilang. Geser kotak jauh (> 30 m) dari area: ditolak dengan pesan jelas.
- [ ] S2 area baru: gambar lingkaran Area front baru di atas jalan, Simpan: kotak kuning langsung muncul. Gambar area front di tempat tanpa jalan: toast kuning "Gambar kotak destination manual", tombol "Gambar kotak destination" di form bekerja.
- [ ] S2 status truk (Peta Live, ikuti satu truk F1): Queue loading saat berhenti di kotak kuning front, Loading di dalam area merah (termasuk menunggu di dalam), Travel load, Queue dump di kotak kuning disposal kalau ada antrian, Dumping, Travel empty. Ritase fleet bertambah 1 di akhir Dumping. Truk fleet lain yang cuma lewat kotak kuning tetap Travel.
- [ ] S3 Jejak (`/site/editor`): pilih Jejak "24 jam": dalam 2 detik garis abu muncul di jalan yang dilewati truk, jalan haul utama paling tebal, legenda "tipis = jarang dilewati, tebal = sering". Zoom ke jalan haul: dua lajur terlihat. Pilih satu fleet: cuma jalur fleet itu. Muat ulang menyegarkan, Mati menghapus garis. `/site` tidak punya toolbar Jejak.
- [ ] S4 Jalan (`/site/editor`, tab Jalan): "Jalan baru", klik dekat simpul Workshop lalu 2 titik ke selatan, klik dua kali. Isi Kode jalan (saran `JC-01`), Nama, Simpan: toast "JC-01 disimpan, langsung dipakai worker dan simulator", jalan baru tampil, ujung awal menempel ke simpul Workshop (cincin 25 m terlihat saat menggambar).
- [ ] S4 Pecah ruas (permanen sampai `make seed`): gambar jalan yang ujungnya di tengah HR-01 (mis. di antara simpang J3 dan atas Pit Utara). Toast "Ruas E05 dipecah di titik sambungan", daftar HR-01 dapat ruas `E-00x`. Zoom 17 di HR-01 sekitar titik pecah: label STA (mis. `STA 3+050`) sama dengan sebelum dipecah, tidak bergeser.
- [ ] S4 Setting fleet: fleet yang alat muat atau titik buangnya dekat jalan baru: simpan, rute fleet lewat jalan baru kalau lebih cepat. Peta Live: truk simulasi melewati jalan baru dalam satu putaran (worker dan simulator perlu versi baru jalan, `make restart` kalau stack lama).
- [ ] S4 Nonaktif: matikan switch ruas yang dipakai fleet aktif (mis. E05): ditolak "Ruas E05 dipakai rute fleet aktif ...". Matikan ruas jalan baru yang belum dipakai fleet: garis jadi putus abu di editor, hilang di Peta Live dan tablet.
- [ ] S4 Tablet: dengan tablet terbuka, gambar jalan baru di editor: peta tablet menampilkan jalan baru tanpa muat ulang.
- [ ] S4 STA: `/site` zoom ke HR-01: zoom 16 cuma label kelipatan 100 m, zoom 17 tiap 50 m, zoom 15 tidak ada; label searah jalan, tidak menutup jalan atau patok KM. Tombol "STA tampil" menyembunyikan. Tab Rambu & STA: "Tambah STA", klik di jalan, label "STA Pos Jaga", Simpan, lalu hapus.
- [ ] S4 Demo reset setelah jalan baru dan pecah ruas: berhasil, fleet F1 sampai F5 jalan normal.
- [ ] S5 Rambu tiap jenis (`/site/editor`, tab Rambu & STA): "Tambah rambu", klik di HR-01, coba semua 10 jenis (Batas speed butuh angka 5 sampai 80, Teks bebas butuh teks, Arah "Dua arah" / "Searah ruas (A ke B)" / "Berlawanan"). Zoom 17: ikon terbaca dan tidak menutup jalan (batas speed lingkaran merah + angka, Stop segi delapan, lainnya belah ketupat kuning). Klik rambu di peta: form terbuka; ubah lalu "Hapus rambu". `/site` dan Peta Live: rambu tampil, tombol "Rambu tampil" / layer "Rambu jalan (zoom dekat)" menyembunyikan.
- [ ] S5 Rambu batas speed sebagai batas resmi: restart worker + simulator dulu kalau stack jalan sebelum update (`make restart` atau `make dev` ulang). Pasang rambu Batas speed 20 searah haul di jalan haul F1 (mis. E05 arah ke Disposal Timur). Tablet truk F1 di ruas itu menampilkan batas 20, truk simulasi melambat ke sekitar 20, dan Safety tidak kebanjiran overspeed (paling banyak 1 sampai 2 dalam 1 jam). Rambu otomatis di ruas itu hilang. Hapus rambunya setelah tes.
- [ ] S5 Toast rambu di tablet: tablet truk yang jalan di rutenya, pasang rambu (mis. Tikungan tajam) sekitar 300 m di depannya: sekitar 200 m sebelum rambu muncul toast kuning "Rambu 200 m: Tikungan tajam" dengan nada pendek, sekali saja; trip berikutnya (setelah muat/buang) muncul lagi. Rambu di jalan lain atau arah lawan tidak memunculkan toast.
- [ ] S5 Import DXF: tab Rambu & STA, "Import DXF", pilih `data/site/sample-import.dxf`, sistem koordinat UTM 50S (EPSG:32750), Pratinjau: 14 baris, 1 "Lebih dari 30 m dari jalan", 1 "Blok belum dipetakan" (LOGO_KONTRAKTOR), titik biru/merah di peta di samping jalan. Petakan LOGO_KONTRAKTOR ke "Area kerja alat" (status jadi Oke), Simpan: toast "10 rambu dan 2 STA diimport (batch DXF-...)". Pratinjau ulang: LOGO_KONTRAKTOR otomatis "Area kerja alat". Hapus rambu dan STA hasil import satu per satu (atau `make seed` di laptop).
- [ ] S5 EPSG salah: pratinjau file yang sama dengan UTM 50N (EPSG:32650): peringatan "Koordinat file jauh dari site. Cek sistem koordinat (EPSG) lalu pratinjau ulang.", tidak ada baris Oke, tombol Simpan mati.
- [ ] S5 Akses: login `safety`: Site Monitoring tab Rambu & STA cuma daftar + info rambu, tanpa tombol Tambah rambu / Import DXF.
- [ ] S6 Kartu Arahan: login tablet truk F1 (mis. DT-103) di perangkat itu (tap login membuka suara; jangan muat ulang halaman sesudahnya, kalau dimuat ulang suara terkunci sampai login ulang). Kiri atas peta ada kartu "Arahan": panah, jarak, dan aksi ("Belok kiri ke HR-02" atau "Tiba di Area Front EX-01"); tombol Ikut arah di bawahnya. Cek tema siang dan malam, dan HP (lebar 393): kartu tidak menutup speed/tombol, angka jarak terbaca.
- [ ] S6 Suara arahan: Mulai kerja, ikuti truk satu trip penuh (muat sampai buang). Tiap simpang terdengar "300 meter lagi belok ... ke HR-xx", "100 meter lagi ...", lalu "Belok ... sekarang", masing-masing sekali (simpang yang kurang dari 300 m dari awal rute cuma "100 meter lagi" dan/atau "sekarang"); di ujung "Tiba di ...". Setelah muat/buang (trip baru) pengumuman mulai lagi. Ganti bahasa ke EN di Menu: kalimat berikutnya bahasa Inggris ("In 300 meters, turn left onto ...").
- [ ] S6 Bisu: tombol speaker di kartu mematikan suara (ikon coret), muat ulang halaman tetap bisu; nyalakan lagi. Perangkat tanpa suara Indonesia (cek di HP Android tanpa paket suara ID): muncul sekali "Suara arahan tidak tersedia di perangkat ini..." dan tiap pengumuman jadi nada pendek.
- [ ] S6 Di luar rute: lewat Demo Panel atau dispatch, buat truk keluar jalur lebih dari 40 m sambil jalan (mis. perintah ikuti rute lain lalu biarkan truk di rute lama): setelah sekitar 10 detik kartu kuning "Di luar rute", tanpa suara. Truk diam di titik muat dalam front: kartu tidak tampil (bukan "Di luar rute").
- [ ] Tugaskan EX-05: kolom berjudul EX-05 status Operasi, di Peta Live EX-05 pindah ke Area Front EX-02 dan memuat, EX-02 bergeser ke samping. Selesaikan breakdown EX-02, tekan "Kembalikan EX-02 ke Fleet EX-02": EX-02 memuat lagi, EX-05 kembali ke areanya dan Standby. Coba juga pengganti dari fleet lain (EX-04): Fleet EX-04 nonaktif dan truknya menerima perintah ke tanpa fleet.
- [ ] Master Data > Material: tambah material (kode huruf kecil jadi besar), payload per model, nonaktifkan, hapus. OB terkunci dengan gembok + alasan.
- [ ] Master Data > Unit, Operator, Kode delay, Pesan cepat: tambah, ubah, hapus lewat modal (isian * wajib). Data bawaan (mis. DT-101) ditolak dengan pesan jelas lalu ditawari Nonaktifkan. Kode delay nonaktif hilang dari lembar Laporan Event tablet, "Paling atas di tablet" = Ya membuat kode itu tampil paling atas, pesan cepat nonaktif hilang dari tablet dan Komunikasi. Kotak cari di Alert Center, Breakdown, Master Data, Komunikasi.
- [ ] Pengaturan pakai tab: Aturan alert, Target produksi (`/settings?tab=targets`), Jam shift, Hak akses (dua terakhir developer saja; menu kiri cuma Pengaturan).
- [ ] Material ketiga dengan target di Pengaturan > Target produksi: strip KPI Live tetap rapi di 1280 px, Ringkasan menampilkan kartunya.
- [ ] Jam shift (`/shifts`, developer): ubah jam, pratinjau, simpan. Pita ISHOMA shift malam benar setelah lewat tengah malam.
- [ ] Hak akses (developer): beri/cabut menu untuk satu role, berlaku tanpa muat ulang di tab role itu. Role tanpa akses Chat tidak menerima pesan chat.
- [ ] Menu Unit (`/units`): 4 kotak hitungan (klik menyaring, klik lagi melepas; Maintenance ikut Breakdown), cari kode atau nama operator, chip Hauler / Excavator / Support, pilihan fleet. Baris lega dengan belang tipis, tidak berdempet, hover terang, kepala tabel tetap saat digulir.
- [ ] Menu Unit, urutan beku: klik header Rit lalu tunggu status unit berubah, baris tidak loncat, cuma isi sel yang berubah. Ganti saringan atau klik header lagi = urutan dihitung ulang.
- [ ] Menu Unit > Export Excel: isi file sama dengan tabel (urutan dan saringan). Login `manager` atau role tanpa Produksi / Fuel: kolom itu hilang di tabel dan di Excel.
- [ ] Detail unit (klik DT-103): kolom kiri live (status, operator + jam login, speed, fuel), peta mini; klik peta mini membuka Peta Live dengan DT-103 terpilih dan diikuti (`/live?unit=DT-103`). Tombol Kembali browser normal, `/units/XX-999` = halaman tidak ditemukan dengan link balik.
- [ ] Detail unit, tiap tab (Kinerja, Fuel, Keselamatan, Perawatan, Riwayat) dengan tiap periode: tidak ada angka aneh, tab kosong menampilkan pesan, Perawatan menampilkan HMBD + MTBF + MTTR ("Belum ada breakdown" kalau kosong).
- [ ] Hak akses menu Unit: `safety` cuma melihat tab yang kuncinya dimiliki (cabut Fuel di Hak akses, tab Fuel hilang tanpa muat ulang). Peta Live punya tombol "Buka detail" cuma untuk role yang boleh Unit.
- [ ] Tablet, kamera peta mengikuti unit: pindah mulus sekitar 0,9 detik tanpa tersendat.
- [ ] Mode EN (tombol bahasa): tidak ada teks Indonesia tersisa di layar baru.
- [ ] Demo Panel: reset mengembalikan fleet bawaan, skenario SCN-05/06/09 tetap jalan.

## Keputusan yang masih menunggu

Lihat `PROGRESS.md > Pertanyaan untuk Abel`.
