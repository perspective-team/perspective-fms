# Tes manual flow v2 (branch `feat/flow-v2-next`)

Checklist buat dicoba tangan sebelum merge. Semua fitur ini sudah lulus tes otomatis (`make check`, `pnpm e2e`); yang dicek di sini rasa pakainya.

## Siapkan

- Di repo ini (MacBook): `make dev` (hot reload) atau `make up` (Docker; sesudah tarik kode baru pakai `make restart` supaya image dibangun ulang), buka `http://localhost:3200`. Cuma satu mode yang boleh jalan (dua-duanya pakai port 3200).
- Login control room: `dispatcher`, `admin`, `safety`, `manager`, `maintenance` dengan password `demo1234`. `developer` pakai `DEVELOPER_PASSWORD` di `.env`.
- Tablet: buka `http://<ip laptop>:3200/tablet` di tablet atau HP (`make lan-ip`), PIN operator `1234`.
- Kalau halaman aneh atau error "is not a function": ikuti skill `restart-dev` (proses Next lama bisa masih memegang port).

## Tablet operator

- [ ] Pasang unit (mis. DT-103), pilih operator, PIN. Kotak cari "Operator lain crew ini" menemukan operator unit lain.
- [ ] PIN salah berkali-kali: toast "PIN salah, sisa N kali" dari salah pertama, salah ke-5 jeda 30 detik dengan sisa detik, sesudah jeda PIN benar langsung masuk.
- [ ] P2H: semua aman + HM awal, lalu form Bugar selamat ("Selamat datang, nama", 4 pertanyaan Ya/Tidak + centang jujur, tombol Kirim terkunci sampai lengkap), lalu kartu Arahan penugasan (muat, buang, material) tampil di panel kanan (peta bebas), tombol Lapor kendala dan Mulai kerja.
- [ ] P2H dengan satu X + alasan: tidak bisa mulai kerja, unit jadi breakdown (tanpa form Bugar selamat).
- [ ] Bugar selamat dengan jawaban berisiko (mis. tidur 6 jam: Tidak): tablet tetap lanjut ke penugasan, control room dapat alert peringatan "DT-xxx: operator belum fit (tidur kurang dari 6 jam)", laci Kehadiran operator itu menampilkan risikonya.
- [ ] Papan Breakdown: setelah Terima laporan, "Isi estimasi ready", pilih jam (atau 1 jam): kartu jadi "Estimasi ready 14.30 (diubah nama)" dan ikut berubah di tab control room lain tanpa muat ulang. Jam yang sudah lewat hari ini = besok.
- [ ] Laporan Event (tombol merah, tanpa chip "Sekarang: ..."): satu kolom, "Status sekarang: ..." di atas, Lanjut operasi dan Lapor breakdown sebaris, alasan 4 per baris di tablet mendatar, tombol status aktif bercentang; ganti ke Delay/Standby/Idle, lalu Lanjut operasi. Kotak cari (mis. "licin"), urutan: yang disematkan dulu lalu paling sering dipakai unit itu 7 hari, ada Standby due to Ready (S14).
- [ ] Laporan Event > Lapor breakdown: tulis kerusakan tanpa pilih kategori, kirim; papan Breakdown menandai "Belum dikategorikan", pilih kategori di kartu. Selesaikan: tablet langsung balik ke layar login (toast "Perbaikan ... selesai. Silakan login lagi."), muat ulang halaman tetap di login, login + P2H + Bugar selamat lagi, unit Standby due to Ready sampai login. Kartu menampilkan HM lapor dan mesin hidup.
- [ ] Truk di tablet: blok BERMUATAN (kuning) / KOSONG (abu) terbaca jelas dari jarak 1 m.
- [ ] Menu Unit > klik unit > tab Riwayat: Shift ini, Hari ini, Kemarin, 7 hari, 30 hari (Kemarin = satu hari penuh kemarin), baris kartu mengisi penuh (jam, % dan berapa kali per status), bar status per hari, kejadian, breakdown, operator.
- [ ] Peta tablet: pencet unit lain, ikon berwarna status, kamera ikut unit itu, kartu info muncul tanpa nama operator; Kembali ke unit saya mengembalikan kamera ke unit sendiri.
- [ ] Jam bar atas, jam chat, dan jam kejadian (alert, breakdown, feed) tampil sampai detik.
- [ ] Chat saat unit diam: kotak Tulis pesan mengisi sisa kolom kanan, Enter kirim, Shift+Enter baris baru.
- [ ] Shift selesai: modal konfirmasi dulu, isi HM akhir, konfirmasi kalau selisih besar, layar ringkasan (nama material, bukan kode).
- [ ] Pesan dispatcher saat truk diam: modal pesan di tengah (Tutup / Buka Chat), Buka Chat membuka layar Chat. Saat truk jalan: toast, ketuk buka modal, X menutup. Cek juga di 393 px (HP).

## Cuaca dari bar atas (D-3)

- [ ] Login `dispatcher`, klik menu cuaca di bar atas, pilih Hujan: muncul konfirmasi "Catat hujan mulai sekarang?" dengan jam mulai. Batal: tidak ada yang berubah. Catat hujan: toast "Hujan mulai dicatat", label jadi "Hujan lebat sejak HH.MM", unit simulasi berhenti (S01).
- [ ] Buka menu lagi: jam hujan shift ini bertambah, daftar "HH.MM sampai sekarang". Pilih Cerah: konfirmasi menyebut jam mulai, jam tutup, dan durasi. Catat cerah: daftar jadi "HH.MM sampai HH.MM WITA".
- [ ] Login `safety` atau `manager`: menu cuaca bisa dibuka tapi tanpa pilihan Hujan/Cerah, ada catatan role Dispatch.
- [ ] Ringkasan periode Shift ini setelah hujan: kartu UA menulis "Target 80%, hujan X jam"; UA tidak turun karena standby saat hujan, PA tetap.
- [ ] Demo Panel Cuaca Hujan/Cerah dan SCN-04 tetap jalan, dan ikut mengubah menu cuaca bar atas.

## Feedback 14 Nov

### Tablet: layar selain pemandu arah

- [ ] Layar pilih nama: tiap operator (roster, cadangan, dan hasil cari "Operator lain crew ini") punya foto bulat (inisial kalau belum ada foto) dan "NIK ...". Foto yang baru diganti di menu Operator ikut berganti setelah muat ulang.
- [ ] Bar atas tablet: NIK kecil abu di bawah nama operator; jam ada di kanan, tepat sebelum "Connected".
- [ ] Keluar dari unit di layar P2H dan Bugar selamat: modal konfirmasi (Batal tetap di layar), Keluar dari unit kembali ke layar pilih nama; Kehadiran mencatat Keluar dan unit ditahan.
- [ ] Kartu Arahan penugasan (sebelum Mulai kerja): Menu punya "Keluar dari unit". Setelah Mulai kerja Menu cuma punya Shift selesai + catatan "Kerja sudah dimulai: keluar dari unit lewat Shift selesai."
- [ ] Laporan Event di tablet 1024 x 768: Lapor breakdown (merah) kelihatan tanpa gulir di samping Lanjut operasi; ditekan membuka lembar Lapor breakdown (Kembali, kotak tulis langsung aktif).
- [ ] Breakdown dari tablet, lalu control room Terima, Kirim mekanik, Mulai perbaikan: tiap tahap tablet berbunyi + toast. Lembar Status breakdown tidak menyisakan ruang kosong besar di kartu kiri.

## Control room

- [ ] Peta Live: detail unit menampilkan operator login atau operator "terjadwal".
- [ ] C-1 Kejadian terbaru: tiap baris punya lencana prioritas (Sangat penting merah, Penting oranye, Normal biru, Aman hijau) di atas jam. Alert critical (mis. Demo Panel SCN-01) = Sangat penting, overspeed warning = Penting, pesan operator = Penting, ritase dan keluar masuk area muat/buang = Aman. Chip Semua / Sangat penting / Penting / Normal / Aman (dengan jumlah) menyaring daftar; muat ulang halaman: pilihan chip diingat. Chip tanpa kejadian: pesan kosong "Pilih Semua". Cek tema gelap dan terang, mode EN (Very important, Important, Normal, Safe).
- [ ] Peta Live, arahkan kursor ke unit: kartu hover menampilkan operator (nama penuh) dan durasi kerja jam:menit:detik yang berdetak. Operator "terjadwal" tanpa durasi.
- [ ] Peta Live: status terbaca dari cincin warna di bawah truk + lencana (jam pasir Delay, jeda Standby, kunci pas Breakdown), unit terpilih bercincin tebal + halo walau truk bergerombol. Legenda cocok.
- [ ] Kehadiran (`/attendance`): kartu tepat waktu/telat/absen, filter, laci per operator ikut berubah saat operator login atau keluar, Export Excel.
- [ ] Operator (`/operators`, `make migrate` atau `make restart` dulu kalau DB sudah ada): kartu dengan inisial; login admin, klik kartu, unggah foto dari HP/laptop (JPG/PNG/WebP, dipotong persegi), foto tampil di kartu dan di baris Operator detail unit saat operator login; NIK ganda ditolak dengan pesan jelas, NIK 3 karakter ditolak; hapus foto kembali ke inisial; login safety: kartu tidak bisa diklik.
- [ ] Dispatch: lencana Siap / belum diakui di kartu truk.
- [ ] Dispatch > Setting fleet (editor = dialog besar di tengah, peta rute di kanan): buat fleet baru (pilih excavator di Front loading, material, Dumping point), peta rute + angka perencanaan muncul, simpan, truk pindah. Kartu memuat Front loading (excavator + area muat), Operator, Dumping point, Material, Jarak angkut, Hauler (jumlah truk + muatan per rit), Produksi shift (tanpa Rute). Ubah fleet lama: Front loading terkunci, truk dipindah lewat dua daftar "Hauler tersedia" dan "Di fleet ini".
- [ ] Breakdown satu truk (Demo Panel SCN-01), lalu Cari pengganti dari papan Breakdown: pilih truk, fleet asal ikut berubah, tombol Kembalikan setelah perbaikan.
- [ ] Truk breakdown di papan Dispatch: kartu tetap di kolom fleet (semua kartu sama tinggi) dengan baris merah "Breakdown, di luar MF" + tombol Cari pengganti, MF EX-02 jadi 1,20 dan tertulis "MF tanpa DT-204 (breakdown)" (juga di panel Armada Peta Live). SCN-05 saat DT-204 masih rusak: saran cuma DT-209.
- [ ] Lapor breakdown EX-02 (papan Breakdown): kolom EX-02 di Dispatch "Alat muat breakdown", MF 0, tombol Cari pengganti di header. Panel: EX-05 di Excavator bebas, EX-03/EX-04 di Dari fleet lain dengan peringatan fleet asal berhenti, EX-01 tidak bisa dipakai.
- [ ] Site Monitoring (`/site`): cuma lihat, klik geofence muncul info di kanan, legenda di panel "Lapisan & legenda" tepi kiri peta, tanpa tombol edit. Tombol "Buka Site Editor" cuma untuk dispatcher/admin. `/geofences` lama pindah ke `/site`.
- [ ] Site Editor (`/site/editor`): pilih Area Front EX-01, Ubah bentuk, seret pegangan di luar sudut kotak putus-putus: bentuk membesar/mengecil dari tengah, luas di form berubah, Simpan berhasil. Gambar persegi, seret titik sudutnya: cuma titik itu yang pindah. Login safety: menu Site dan Editor tidak ada.
- [ ] S2 kotak kuning (`/site`): tiap Area front dan Processor punya kotak kuning "Destination ..." di jalan masuk, grup Destination 9 kotak, panel info area kerja menyebut kotaknya. Label tipe disposal sekarang "Processor".
- [ ] S2 Site Editor: klik Area Front EX-01, kotak kuningnya ikut tersorot, tombol "Buat ulang dari road masuk" minta konfirmasi lalu toast "GF-DS-LZ-01 dibuat ulang". Klik kotak Destination: Tipe abu-abu terkunci, "Area kerja: Area Front EX-01", tanpa Hapus. Ubah bentuk kotak lalu geser sebagian ke dalam area merah, Simpan: bagian yang masuk area hilang. GF-DS-LZ-01 punya dua kotak: saat Ubah bentuk, kotak kedua tampil putus-putus; seret kotak kedua (jadi aktif, titiknya bisa digeser), Simpan: kedua kotak tetap ada di posisi baru. Geser kotak jauh (> 30 m) dari area: ditolak dengan pesan jelas.
- [ ] S2 area baru: gambar lingkaran Area front baru di atas jalan, Simpan: kotak kuning langsung muncul. Gambar area front di tempat tanpa jalan: toast kuning "Gambar kotak destination manual", tombol "Gambar kotak destination" di form bekerja.
- [ ] S2 status truk (Peta Live, ikuti satu truk F1): Queue loading saat berhenti di kotak kuning front, Loading di dalam area merah (termasuk menunggu di dalam), Travel load, Queue dump di kotak kuning disposal kalau ada antrian, Dumping, Travel empty. Ritase fleet bertambah 1 di akhir Dumping. Truk fleet lain yang cuma lewat kotak kuning tetap Travel.
- [ ] S3 Jejak (`/site/editor`): buka "Lapisan & legenda" di tepi kiri peta, nyalakan sakelar Jejak (periode default 8 jam), lalu pilih "24 jam": dalam 2 detik garis kuning muncul di jalan yang dilewati truk, jalan haul utama paling tebal, legenda "kuning tipis = jarang dilewati, tebal = sering". Zoom ke jalan haul: dua lajur terlihat. Pilih satu fleet: cuma jalur fleet itu. Tombol muat ulang menyegarkan, sakelar off menghapus garis (on lagi kembali ke 24 jam). `/site`: Lapisan & legenda cuma Patok STA dan Rambu.
- [ ] S4 Jalan (`/site/editor`, tab Road): "Road baru", klik dekat simpul Workshop lalu 2 titik ke selatan, klik dua kali. Isi Kode road (saran `JC-01`), Nama road, Simpan: toast "JC-01 disimpan, langsung dipakai worker dan simulator", jalan baru tampil, ujung awal menempel ke simpul Workshop (cincin 25 m terlihat saat menggambar).
- [ ] S4 Pecah ruas (permanen sampai `make seed`): gambar jalan yang ujungnya di tengah HR-01 (mis. di antara simpang J3 dan atas Pit Utara). Toast "Ruas E05 dipecah di titik sambungan", daftar HR-01 dapat ruas `E-00x`. Zoom 17 di HR-01 sekitar titik pecah: label STA (mis. `STA 3+050`) sama dengan sebelum dipecah, tidak bergeser.
- [ ] S4 Setting fleet: fleet yang alat muat atau titik buangnya dekat jalan baru: simpan, rute fleet lewat jalan baru kalau lebih cepat. Peta Live: truk simulasi melewati jalan baru dalam satu putaran (worker dan simulator perlu versi baru jalan, `make restart` kalau stack lama).
- [ ] S4 Nonaktif: matikan switch ruas yang dipakai fleet aktif (mis. E05): ditolak "Ruas E05 dipakai rute fleet aktif ...". Matikan ruas jalan baru yang belum dipakai fleet: garis jadi putus abu di editor, hilang di Peta Live dan tablet.
- [ ] S4 Tablet: dengan tablet terbuka, gambar jalan baru di editor: peta tablet menampilkan jalan baru tanpa muat ulang.
- [ ] S4 STA: `/site` zoom ke HR-01: zoom 15 cuma label kelipatan 500 m, zoom 16 kelipatan 100 m, zoom 17 tiap 50 m, di bawah 15 tidak ada; label searah jalan, tidak menutup jalan atau patok KM (patok KM sudah tampil dari zoom 13). Sakelar "Patok STA" di Lapisan & legenda menyembunyikan. Tab Rambu & STA: "Tambah STA", klik di jalan, label "STA Pos Jaga", Simpan, lalu hapus.
- [ ] S4 Demo reset setelah jalan baru dan pecah ruas: berhasil, fleet F1 sampai F5 jalan normal.
- [ ] S5 Rambu tiap jenis (`/site/editor`, tab Rambu & STA): "Tambah rambu", klik di HR-01, coba semua 10 jenis (Batas speed butuh angka 5 sampai 80, Teks bebas butuh teks, Arah "Dua arah" / "Searah ruas (A ke B)" / "Berlawanan"). Zoom 17: ikon terbaca dan tidak menutup jalan (batas speed lingkaran merah + angka, Stop segi delapan, lainnya belah ketupat kuning). Klik rambu di peta: form terbuka; ubah lalu "Hapus rambu". `/site` dan Peta Live: rambu tampil, sakelar "Rambu" di Lapisan & legenda / layer Peta Live "Rambu jalan (zoom dekat)" menyembunyikan.
- [ ] S5 Rambu batas speed sebagai batas resmi: restart worker + simulator dulu kalau stack jalan sebelum update (`make restart` atau `make dev` ulang). Pasang rambu Batas speed 20 searah haul di jalan haul F1 (mis. E05 arah ke Disposal Timur). Tablet truk F1 di ruas itu menampilkan batas 20, truk simulasi melambat ke sekitar 20, dan Safety tidak kebanjiran overspeed (paling banyak 1 sampai 2 dalam 1 jam). Rambu otomatis di ruas itu hilang. Hapus rambunya setelah tes.
- [ ] S5 Toast rambu di tablet: tablet truk yang jalan di rutenya, pasang rambu (mis. Tikungan tajam) sekitar 300 m di depannya: sekitar 200 m sebelum rambu muncul toast kuning "Rambu 200 m: Tikungan tajam" dengan nada pendek, sekali saja; trip berikutnya (setelah muat/buang) muncul lagi. Rambu di jalan lain atau arah lawan tidak memunculkan toast.
- [ ] S5 Import DXF: tab Rambu & STA, "Import DXF", pilih `data/site/sample-import.dxf`, sistem koordinat UTM 50S (EPSG:32750), Pratinjau: 14 baris, 1 "Lebih dari 30 m dari road", 1 "Blok belum dipetakan" (LOGO_KONTRAKTOR), titik biru/merah di peta di samping jalan. Petakan LOGO_KONTRAKTOR ke "Area kerja alat" (status jadi Oke), Simpan: toast "10 rambu dan 2 STA diimport (batch DXF-...)". Pratinjau ulang: LOGO_KONTRAKTOR otomatis "Area kerja alat". Hapus rambu dan STA hasil import satu per satu (atau `make seed` di laptop).
- [ ] S5 EPSG salah: pratinjau file yang sama dengan UTM 50N (EPSG:32650): peringatan "Koordinat file jauh dari site. Cek sistem koordinat (EPSG) lalu pratinjau ulang.", tidak ada baris Oke, tombol Simpan mati.
- [ ] S5 Akses: login `safety`: Site Monitoring tab Rambu & STA cuma daftar + info rambu, tanpa tombol Tambah rambu / Import DXF.
- [ ] S6 Blok Arahan: login tablet truk F1 (mis. DT-103) di perangkat itu (tap login membuka suara; muat ulang halaman lalu tap layar sekali: suara harus kembali). Blok "Arahan" ada paling atas di panel kanan (lebar 560 px; HP: baris pertama di bawah peta), peta bebas: panah, jarak, aksi ("Belok kiri ke HR-02" atau "Tiba di Area Front EX-01"), dan baris kedua "Lalu lurus 50 m, belok kiri". Selama kartu Arahan penugasan tampil dan selama unit breakdown blok ini disembunyikan. Blok Arahan punya latar kuning tipis + garis kiri, terpisah dari blok speed. Kiri atas peta cuma banner pelanggaran (kalau ada) dan tombol Ikut arah. Cek tema siang dan malam, dan HP (lebar 393): blok tidak menutup speed/tombol, angka jarak terbaca, panel kanan tablet muat tanpa gulir.
- [ ] S6 Suara arahan: Mulai kerja, ikuti truk satu trip penuh (muat sampai buang). Tiap simpang terdengar "Dalam 300 meter belok ... ke HR-xx", "Dalam 100 meter ...", lalu "Belok ... sekarang ke HR-xx", masing-masing sekali (simpang yang kurang dari 300 m dari awal rute cuma "Dalam 100 meter" dan/atau "sekarang"); di ujung "Tiba di ...". Sesudah belok, kalau simpang berikutnya lebih dari 150 m: sekali "Lurus terus N meter". Dua simpang yang jaraknya kurang dari 100 m: satu kalimat "..., lalu belok kiri". Setelah muat/buang (trip baru) pengumuman mulai lagi. Ganti bahasa ke EN di Menu: kalimat berikutnya bahasa Inggris ("In 300 meters, turn left onto ...", "Turn left now onto ...").
- [ ] S7 Kamera Ikut arah: truk diam atau merayap (< 3 km/jam): peta tidak berputar-putar sendiri; truk jalan lurus: peta tenang, cuma berputar saat benar-benar belok.
- [ ] S6 Bisu: tombol speaker di blok arahan di panel kanan mematikan suara (ikon coret), muat ulang halaman tetap bisu; nyalakan lagi. Perangkat tanpa suara Indonesia (cek di HP Android tanpa paket suara ID): muncul sekali "Suara arahan tidak tersedia di perangkat ini..." dan tiap pengumuman jadi nada pendek.
- [ ] S6 Di luar rute: lewat Demo Panel atau dispatch, buat truk keluar jalur lebih dari 40 m sambil jalan (mis. perintah ikuti rute lain lalu biarkan truk di rute lama): setelah sekitar 10 detik blok arahan di panel kanan jadi kuning "Keluar dari rute" (detail suara: bagian Feedback 14 Nov). Truk diam di titik muat dalam front: blok tidak tampil (bukan "Keluar dari rute").
- [ ] S7 Lapisan peta dan navigasi (`/site/editor`): "Lapisan & legenda" di tepi kiri peta berisi sakelar Patok STA, Rambu, Jejak. Klik ruas, rambu, STA, atau rute di daftar kiri: peta terbang ke item itu dan item diberi sorotan cyan berdenyut. Klik garis jalan di peta dari tab Rambu & STA atau Rute: pindah ke tab Road dengan ruas itu terbuka, peta tidak bergeser; di tab Geofence, klik di dalam geofence tetap memilih geofence. `/site` juga punya sorotan berdenyut. Peta Live: halo unit terpilih berdenyut.
- [ ] S7 Gambar jalan: tab Road, "Road baru": bar petunjuk di kiri atas peta ("Klik untuk tambah titik.", jumlah "{n} titik", sakelar "Lengkung halus", Batal / Selesai). Klik 4 titik zig-zag: garis jadi tikungan halus, ujung tetap di titik klik (tempel ke simpul tidak bergeser). Matikan Lengkung halus: garis kembali patah. Selesai: garis tetap tampil sampai Simpan atau Batal. Enter saat fokus di sakelar tidak menyelesaikan gambar.
- [ ] S7 Dialog konfirmasi: hapus ruas jalan, STA, rambu, rute, geofence, dan "Buat ulang dari road masuk" membuka dialog bertema (bukan pop-up browser) dengan kalimat akibat + "Tindakan ini tidak bisa dibatalkan."; tombol hapus merah memuat sampai selesai, Batal/Esc menutup tanpa mengubah apa-apa. Jenis rambu dipilih dari daftar dengan kolom cari dan ikon rambu.
- [ ] S7 Banner pelanggaran tablet: buat truk overspeed (atau kirim truk ke titik di dalam zona terlarang lewat perintah Ke titik): bingkai merah + banner di kiri atas peta "Overspeed 45 / 40 km/jam" atau "Masuk zona terlarang: {nama}"; keluar zona / speed turun = banner hilang. Peta di bawah banner tetap bisa disentuh.
- [ ] S7 Toast batas speed turun: truk jalan dari ruas batas 40 ke ruas atau zona batas lebih rendah (mis. 20): sekitar 200 m sebelumnya toast "Batas speed 20 km/jam dalam 200 m" + nada, sekali per trip. Batas naik tidak memunculkan toast; ruas dengan rambu batas speed manual cuma toast rambu (bukan dua kali).
- [ ] S7 Tablet lain-lain: cincin cahaya kuning berdenyut di bawah unit sendiri (diam kalau mode kurangi gerak aktif di perangkat). Bar atas "Connected" (hijau) / "Terputus" (merah) saat WiFi dimatikan sebentar.
- [ ] Foto operator di tablet: login tablet sebagai operator tanpa foto, bar atas menampilkan inisial bulat di kiri nama. Di control room menu Operator, unggah foto operator itu, muat ulang tablet: foto bulat muncul. Di HP (393 px) foto tampil tanpa nama. Hapus foto lagi: kembali ke inisial.
- [ ] Tugaskan EX-05: kolom berjudul EX-05 status Operasi, di Peta Live EX-05 pindah ke Area Front EX-02 dan memuat, EX-02 bergeser ke samping. Selesaikan breakdown EX-02, tekan "Kembalikan EX-02 ke Fleet EX-02": EX-02 memuat lagi, EX-05 kembali ke areanya dan Standby. Coba juga pengganti dari fleet lain (EX-04): Fleet EX-04 nonaktif dan truknya menerima perintah ke tanpa fleet.
- [ ] Master Data > Material: tambah material (kode huruf kecil jadi besar), payload per model, nonaktifkan, hapus. OB terkunci dengan gembok + alasan.
- [ ] Master Data > Unit, Operator, Kode delay, Pesan cepat: tambah, ubah, hapus lewat modal (isian * wajib). Data bawaan (mis. DT-101) ditolak dengan pesan jelas lalu ditawari Nonaktifkan. Kode delay nonaktif hilang dari lembar Laporan Event tablet, "Paling atas di tablet" = Ya membuat kode itu tampil paling atas, pesan cepat nonaktif hilang dari tablet dan Komunikasi. Kotak cari di Alert Center, Breakdown, Master Data, Komunikasi.
- [ ] Pengaturan pakai tab: Aturan alert, Target produksi (`/settings?tab=targets`), Umum (`/settings?tab=general`), Jam shift, Hak akses (dua ini admin + developer), Demo (`/settings?tab=demo`, cuma kalau Demo Panel aktif dan role punya Pengaturan + Dispatch); menu kiri cuma Pengaturan.
- [ ] Material ketiga dengan target di Pengaturan > Target produksi: strip KPI Live tetap rapi di 1280 px, Ringkasan menampilkan kartunya.
- [ ] Jam shift (`/shifts`, admin + developer): ubah jam, pratinjau, simpan. Pita ISHOMA shift malam benar setelah lewat tengah malam.
- [ ] Hak akses (admin + developer): beri/cabut menu untuk satu role, berlaku tanpa muat ulang di tab role itu. Role tanpa akses Chat tidak menerima pesan chat.
- [ ] Menu Unit (`/units`): 4 kotak hitungan (klik menyaring, klik lagi melepas; Maintenance ikut Breakdown), cari kode atau nama operator, chip Hauler / Excavator / Support, pilihan fleet. Baris lega dengan belang tipis, tidak berdempet, hover terang, kepala tabel tetap saat digulir.
- [ ] Menu Unit, urutan beku: klik header Rit lalu tunggu status unit berubah, baris tidak loncat, cuma isi sel yang berubah. Ganti saringan atau klik header lagi = urutan dihitung ulang.
- [ ] Menu Unit > Export Excel: isi file sama dengan tabel (urutan dan saringan). Login `manager` atau role tanpa Produksi / Fuel: kolom itu hilang di tabel dan di Excel.
- [ ] Detail unit (klik DT-103): kolom kiri live (status, operator + jam login, speed, fuel), peta mini; klik peta mini membuka Peta Live dengan DT-103 terpilih dan diikuti (`/live?unit=DT-103`). Tombol Kembali browser normal, `/units/XX-999` = halaman tidak ditemukan dengan link balik.
- [ ] Detail unit, tiap tab (Kinerja, Fuel, Keselamatan, Perawatan, Riwayat) dengan tiap periode: tidak ada angka aneh, tab kosong menampilkan pesan, Perawatan menampilkan kolom "HM saat breakdown dilaporkan" + MTBF + MTTR ("Belum ada breakdown" kalau kosong).
- [ ] Hak akses menu Unit: `safety` cuma melihat tab yang kuncinya dimiliki (cabut Fuel di Hak akses, tab Fuel hilang tanpa muat ulang). Peta Live punya tombol "Buka detail" cuma untuk role yang boleh Unit.
- [ ] S7 Menu Unit, chip "Diam saat operasi" (dengan angka): menyaring unit Operasi/Delay yang speed-nya 0. Sel Status menambah alasan (mis. "Loading", "Queue loading", atau "Diam tanpa alasan" kuning) + ikon timer dan lama diam ("< 1 mnt", lalu menit). Unit mulai jalan = keluar dari daftar tanpa klik ulang. Saringan tanpa hasil: pesan kosong di tengah area tabel.
- [ ] S7 Detail unit: peta mini memakai ikon unit asli (jenis, warna status, muatan, arah), baris "HM saat breakdown terakhir" di kolom kiri (angka + jam lapor, atau "-"), kolom kiri menempel setinggi layar (gulir halaman: kolom kiri diam, cuma kolom kanan yang bergerak; isi kolom kiri menggulir sendiri kalau layar pendek), grafik fase siklus di tab Kinerja selebar penuh.
- [ ] S7 Playback: pilih truk 8 jam: pita tipis berwarna di bawah grafik speed (Loading, Antri, Dumping, Jalan, Delay, Lainnya + legenda). Speed turun ke 0 di Loading/Antri cocok dengan warna pitanya; tooltip grafik menyebut aktivitas, baris kontrol menampilkan aktivitas di posisi scrubber.
- [ ] S7 Safety: kotak cari "Cari operator, unit, atau lokasi", chip tingkat, Tindak lanjut (Belum ditindak / Sudah dibina / Ditutup), Unit, Hapus filter. Tabel event, titik peta, dan header "{n} dari {total} event" ikut berubah; tabel skor operator ikut kotak cari saja. Filter tanpa hasil: pesan kosong + Hapus filter.
- [ ] S7 Pengaturan > Aturan alert: navigasi kiri Overspeed / Idle / Fuel / Offline, satu bagian tampil. Ubah angka di Idle lalu pindah ke Fuel: tombol Idle bertanda "Diubah"; isi angka salah: "Cek isian" merah. Simpan sekali menyimpan semua bagian.
- [ ] S7 Zona waktu (jalankan `make migrate` atau `make restart` dulu kalau DB sudah ada sebelum update): Pengaturan > Umum, ganti "Zona waktu" ke WIB, Simpan. Tanpa muat ulang: jam bar atas jadi WIB (1 jam lebih awal dari WITA), jam di Alert, Breakdown, Kamera, Riwayat unit, dan tablet yang terbuka ikut WIB. Chip shift dan jam ganti shift tetap sama (shift ikut WITA). Isi estimasi ready Breakdown jam 14.30: tampil 14.30 (WIB). Kembalikan ke WITA.
- [ ] S7 Tab Demo: login `admin` (role bawaan yang punya Pengaturan + Dispatch; dispatcher tidak punya menu Pengaturan), Pengaturan > Demo, "Buka Demo Panel" membuka panel; `Ctrl+Shift+D` tetap membuka/menutup dari halaman mana pun. Cabut Dispatch dari admin di Hak akses (login developer): tab Demo hilang.
- [ ] S7 Bintang wajib: isian wajib bertanda bintang merah di login, dialog Master Data dan Material, Pengaturan, editor fleet, breakdown, form geofence/jalan/rambu/rute/import DXF, Jam shift, tablet P2H, HM akhir, Bugar selamat. Isian tanpa bintang boleh dikosongkan dan tetap tersimpan.
- [ ] S7 Master Data: tombol Ubah garis biru dan Hapus garis merah di semua tab (termasuk Material).
- [ ] S7 Jarak tepi halaman: Unit, Ringkasan, Alert, Kehadiran, Dispatch, Breakdown, Laporan, Master Data, Pengaturan, Playback: jarak dari rail dan atas sama di semua halaman, isi rata kiri dan selebar layar (tidak ada tengah dengan pinggir kosong di layar lebar). Laporan: teks pratinjau lebih tebal dan terbaca. Pengaturan dan Jam shift selebar layar, tab Pengaturan membagi lebar penuh rata.
- [ ] S7 Tombol nonaktif: arahkan kursor ke tombol nonaktif (mis. Simpan di Pengaturan sebelum ada perubahan): kursor berbentuk larangan, tombol tetap redup dan tidak bisa diklik.
- [ ] Tablet, kamera peta mengikuti unit: pindah mulus sekitar 0,9 detik tanpa tersendat.
- [ ] Mode EN (tombol bahasa): tidak ada teks Indonesia tersisa di layar baru.
- [ ] Demo Panel: reset mengembalikan fleet bawaan, skenario SCN-05/06/09 tetap jalan.

## Feedback 14 Nov: Analytics (EWH, tindakan perbaikan)

Jalankan `make migrate` dulu (tabel `corrective_action`).

- [ ] Ringkasan: kartu EWH ada di baris KPI (jam + "Rata-rata x jam per unit"). Arahkan kursor ke PA/MA/UA/EU/EWH: muncul definisinya. Klik EWH: dialog jam per unit dari yang paling rendah. Detail unit > Kinerja: kotak EWH sama dengan jam Operasi di "Jam per status".
- [ ] Ringkasan > Pareto kendala: di bawah grafik ada daftar kendala (tanpa "Kendala lain") dengan jam, "0 tindakan" (mati), dan tombol tambah. Tambah untuk kendala teratas: dialog menyebut kendala + baseline jam + periode, jatuh tempo terisi +7 hari, Simpan mati sampai Judul (min 3) dan PIC (min 2) terisi. Simpan: toast, baris "1 tindakan" aktif, bagian Tindakan perbaikan berisi baris baru (Terbuka, Peningkatan "belum cukup data").
- [ ] Klik "1 tindakan": halaman menggulir ke Tindakan perbaikan, tersaring ke kendala itu, chip "Kendala: ..." melepas saringan.
- [ ] Ubah: ganti status ke Dikerjakan lalu Selesai (badge ikon + warna berubah, tombol Selesai hilang). Jatuh tempo kemarin + belum selesai: tanggal merah + "Lewat tempo". Tombol Selesai di baris = status Selesai tanpa dialog.
- [ ] Peningkatan: sesudah 1 jam lebih (jam simulasi), kolom menampilkan "Sebelum x jam/hari" dan "Sesudah y jam/hari (+/-z%)": hijau ikon turun kalau turun, merah ikon naik kalau naik.
- [ ] Tanpa koneksi API (matikan server sebentar): bagian Tindakan perbaikan menampilkan pesan gagal + Coba lagi. Layar 1280, 1920, dan tablet 1024: tabel tindakan menggulir ke samping, tidak memotong halaman. Mode EN: semua teks baru berbahasa Inggris.

## Feedback 14 Nov: pemandu arah tablet

- [ ] Pemandu arah lebih besar: tablet 1280x800 truk F1 sesudah Mulai kerja: blok arahan (panah besar, jarak besar, aksi) dan kolom rambu + speed di kanannya jelas terbaca dari jarak 1 m; Penugasan aktif dan Shift selesai tetap kelihatan tanpa gulir. Cek tema siang dan malam, dan HP 393 (arahan lalu baris speed).
- [ ] Baris langkah berikutnya punya panah kecil yang sama dengan jenis manuvernya ("Lalu lurus 930 m, belok kanan" dengan panah belok kanan).
- [ ] Cabang: truk F1 bermuatan (R-F1-HAUL) di simpang ke RMP-DT1: arahan "Ambil kiri ke RMP-DT1" dengan panah serong kiri, suara "Dalam 300 meter ambil kiri ke RMP-DT1". Truk F3 kembali (R-F3-RETURN): "Ambil kanan, tetap di HR-01". Mode EN: "Keep left onto ...", "Keep right to stay on ...".
- [ ] Keluar rute: buat truk keluar jalur lebih dari 40 m sambil jalan selama 10 detik: sekali nada peringatan + suara "Keluar dari rute. Kembali ke HR-02", blok kuning menampilkan jarak ke rute + "Kembali ke ..." + "KELUAR DARI RUTE". Tidak berulang selama masih di luar. Masuk garis lagi: sekali "Kembali di rute", arahan biasa lanjut.

## Feedback 14 Nov: Site Editor

- [ ] Site Editor dan `/site`, tab: Geofence, Road, Rambu & STA, Rute ada di atas kolom kiri (ikon + label). Ganti tab: daftar kiri dan panel kanan ikut berganti.
- [ ] Grup daftar bisa dilipat: klik judul "Area front" (chevron berputar, jumlah tetap tampil), muat ulang halaman: grup itu tetap tertutup. Ketik nama di Cari: grup yang cocok terbuka sendiri. Klik geofence di peta yang grupnya tertutup: grup itu terbuka. Sama untuk tab Road (per kode road) dan rambu di tab Rambu & STA.
- [ ] Lapisan & legenda: tidak ada kotak apa pun di atas peta selain alat gambar dan zoom. Di tepi kiri peta ada strip tegak "Lapisan & legenda"; klik: panel ~240 px menempel di samping peta (peta menyempit, tidak tertutup) berisi sakelar Patok STA (titik biru), Rambu, Jejak (Site Editor saja), lalu legenda tipe geofence yang ada, Road, Road nonaktif (kalau ada), Terpilih. Tidak ada lagi "Waypoint road". Tab Rute dengan rute terpilih: baris Rute muncul. Tombol Sembunyikan (ikon panel) kembali ke strip dan peta melebar lagi; muat ulang halaman: buka/tutup diingat. Cek di 1280 px (`/site/editor` dan `/site`): form kanan tetap utuh.
- [ ] Sorotan terpilih: tab Road, pilih ruas yang lewat dekat kotak destination kuning: garis cyan bertepi putih + pendar berdenyut terlihat jelas di citra satelit dan di samping kuning. Pilih geofence, rambu, dan STA: sorotan cyan yang sama. Sistem dengan kurangi gerak: sorotan tetap tampil, tanpa denyut.

## Feedback 14 Nov: control room lain

Halaman control room lain (jalankan `make seed` dulu supaya truk cadangan DT-108 dan DT-214 ada):

- [ ] Kehadiran, klik operator: "Ringkasan sesi" berupa daftar tegak, satu baris per status (lencana kiri, batang proporsi tipis, durasi rata kanan). Jumlah batang terasa sebanding dengan durasinya.
- [ ] Lencana status sama lebar dan sejajar di kolom: Unit, Kehadiran (Status dan P2H), Alert, Dispatch (kartu truk dan alat muat). Lencana di teks biasa (header detail unit, hover peta) tetap ringkas.
- [ ] Semua dropdown `<select>` (Alert, Breakdown, Playback, Laporan, Master Data, Site Editor, editor fleet, Komunikasi, Operator): panah berjarak dari tepi kanan sama dengan jarak teks dari tepi kiri, panah terlihat di tema gelap dan terang, teks panjang tidak menabrak panah.
- [ ] Operator: di samping kotak cari ada filter Crew, Peran, Foto (Ada foto / Belum ada foto) dan urutan Nama A-Z, Nama Z-A, Terakhir diubah. Ganti foto satu operator, pilih "Terakhir diubah": operator itu paling atas, kartunya menulis "Diubah {tanggal}". Filter tanpa hasil: tombol "Hapus pencarian dan filter".
- [ ] Setting fleet: kartu fleet menampilkan disposal area (Dumping point). Tombol "Tambah disposal area" di editor fleet dibatalkan (Abel 14 Nov: poin 11 cuma info, sudah ada di kartu).
- [ ] Komunikasi, chat unit truk: isian "Alat muat untuk pesan cepat" berisi alat muat fleet aktif, bawaan = alat muat fleet unit itu (ditandai "fleet unit ini"); template "Setelah dumping, pindah ke ..." ikut berubah. Kanal broadcast: isian "Jam untuk pesan cepat" (kosong = 30 menit dari sekarang). Isian tidak tampil kalau tidak ada template yang memakainya.
- [ ] Detail unit yang pernah breakdown: baris "HM saat breakdown terakhir" + jam lapor + "Mesin hidup saat breakdown" (kalau tercatat). Tab Perawatan: kolom "HM saat breakdown dilaporkan".
- [ ] Unit: 40 unit. DT-108 (HD785-7) dan DT-214 (HD465-7R) Standby di parkiran tanpa fleet; DT-107 breakdown, Cari pengganti menawarkan DT-108.
- [ ] Tablet, login unit mana pun: di bawah roster ada "Operator cadangan" 4 orang crew shift itu (crew A: Edi Wahyono, Firman Syah, Teddy Gunadi, Rudi Harsono; crew B: Gilang Permana, Junaidi, Agung Wibisono, Samsul Bahri), dan kotak "Operator lain crew ini" memberi hasil saat diketik.

## Feedback 14 Nov: Breakdown dan Alert Center

- [ ] Breakdown kategori: dari tablet kirim breakdown "rem blong di turunan". Kartu Dilaporkan: "Belum dikategorikan" + chip "Saran: Rem"; klik chip, kategori jadi Rem dan chip hilang. Teks tanpa kata kunci (mis. "unit tidak mau jalan"): tidak ada chip.
- [ ] Kartu Breakdown: header unit + model + lencana lama breakdown; baris berlabel (Lokasi, Lapor, HM lapor, Mekanik, Ready); tombol aksi sama tinggi di footer dan membungkus rapi di layar 1280 (5 kolom) dan 1024 (3 kolom).
- [ ] Warna tahap: lencana kolom dan garis kartu Dilaporkan merah, Diterima oranye, Mekanik berangkat kuning, Dalam perbaikan biru, Selesai hijau.
- [ ] Kolom Breakdown: ikon cari membuka kotak cari kolom itu (Esc menutup dan menghapus), tombol urut mengganti terbaru dulu / terlama dulu. Filter kategori dan cari atas tetap berlaku.
- [ ] Klik lokasi di kartu aktif: Peta Live terbuka dan mengikuti unit itu di titik breakdown.
- [ ] Selesaikan: dialog konfirmasi menyebut HM selesai diambil otomatis dari HM live unit (angka sekarang). Kartu Selesai menampilkan HM selesai.
- [ ] HM manual: di kartu Breakdown klik "Isi HM"/"Ubah HM" di baris HM lapor, isian awal = nilai otomatis. Simpan 15780,2: kartu menampilkan angka + keterangan "manual". Kartu aktif cuma bisa isi HM lapor; kartu Selesai bisa isi HM lapor + HM selesai, HM selesai lebih kecil dari HM lapor ditolak.
- [ ] Ganti mekanik: Tugaskan LV-02, lalu di kolom Mekanik berangkat klik "Ganti mekanik", pilih Tim Workshop, Ganti. Kartu dan drawer alert menampilkan Tim Workshop, timeline alert "Mekanik diganti dari LV-02 ke Tim Workshop", LV-02 kembali ke workshop di peta. Setelah Mulai perbaikan, Ganti mekanik hilang.
- [ ] Drawer alert breakdown: Dilaporkan = "Terima laporan dulu, lalu tugaskan mekanik.", Diterima = pilihan LV-02 Mekanik / Tim Workshop saja (tanpa Tim Safety/Fuelman) + Tugaskan mekanik, Dalam perbaikan = "Mekanik sedang memperbaiki...". Alert overspeed: pilihan Tim Safety, Pengawas LV-01, Fuelman.
- [ ] Drawer alert: lencana status (mis. Ditangani) tidak menabrak tombol X di lebar 1280 dan HP; sama di drawer Kehadiran, Riwayat hak akses, Cari pengganti, Ritase.
- [ ] Alert Center: kolom Unit + tombol chat membuka Komunikasi di percakapan unit itu; Urutkan Terbaru dulu / Terlama dulu / Tingkat tertinggi; cari "DT-1" menampilkan "{n} dari {total} alert".
- [ ] Cari pengganti tanpa kandidat: kotak alasan, daftar "Tidak bisa dipakai" langsung terbuka, tombol "Buka Setting fleet" ke Dispatch > Setting fleet.

## Feedback 14 Nov: Dispatch board

- [ ] Dispatch > Papan, header kolom: klik lokasi "Front Pit Utara" (ikon pin): Peta Live terbuka dengan excavator itu terpilih dan diikuti (`/live?unit=EX-01`). Arahkan kursor: tooltip "Buka EX-01 di Peta Live".
- [ ] Header kolom berisi daftar berlabel: Material, Dumping point, Jarak angkut ("3,3 km"), Produksi shift ("3.202 BCM, 80 rit"); label abu, nilai tebal biasa. MF gauge di bawahnya dipisah garis tipis.
- [ ] Kartu truk tiga baris tetap: kode + "14 rit, ±560 BCM", nama operator (tooltip nama lengkap kalau terpotong), lalu chip muatan + status. Chip "Bermuatan" (ikon kotak centang, garis kuning tipis) dan "Kosong" (ikon kotak terbuka, garis abu) ukurannya sama, tidak ada lagi blok kuning penuh.
- [ ] Truk breakdown: "Cari pengganti", "Perintah: ..." dan "Belum diterima" tampil utuh, turun ke baris kedua kalau tidak muat (tidak ada lagi "Bel...").
- [ ] Lebar 1280, 1440, 1920: kolom 256 px, kolom Tanpa assignment 236 px, papan menggulir mendatar kalau kolom tidak muat; halaman tidak ikut menggulir mendatar.

## Keputusan yang masih menunggu

Lihat `PROGRESS.md > Pertanyaan untuk Abel`.
