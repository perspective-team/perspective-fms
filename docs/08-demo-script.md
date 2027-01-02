# 08. Naskah demo, screenshot, dan video

Skrip ini untuk profil bka (35 unit, kode DT-/DZ-/GR-/FT-/WT-/LV-, tanpa excavator sejak 9 Des). Profil wbn punya kode unit lain (mis. `ADT 108`), 61 unit (cuma ADT; excavator bukan unit), dan tidak punya SCN-01; tur demo melewati langkah yang skenarionya tidak ada di profil aktif.

## 1. Persiapan

### H-1

- `make up` lalu `make seed` di MacBook (data satu site diisi ulang, site lebih dari satu: `make seed SITE=<id>`; jangan `make reset`, itu menghapus semua site). Pastikan Site Monitor jalan, 35 unit bergerak, Ringkasan & Laporan terisi histori.
- Tablet: buka `http://IP-LAPTOP:3200/bka/tablet` (IP laptop dari `make lan-ip`; `bka` = id site demo), pasang ke **DT-204**, login operator crew A, P2H (Semua aman, kolom HM awal sudah terisi HM sistem, cocokkan dengan HM meter, **Kirim P2H**), lalu form **Bugar selamat** (jawab Ya/Tidak, centang "Saya menjawab dengan jujur", **Kirim**; jawab "Siap bekerja? Tidak" kalau mau menunjukkan alert "operator belum fit" di control room). Tablet menulis "Menunggu approval P2H": di control room buka **Approval P2H**, tekan **Setujui** (admin, atau role yang diberi akses). QR P2H muncul di tablet, scan pakai HP untuk menunjukkan softcopy tanpa login, lalu **Tutup**. Unit jadi Standby "Menunggu perintah" dan layar utama membuka popup **Penugasan** (Fleet EX-02, titik muat ke titik buang, material, target); di papan Dispatch kartu DT-204 berlencana "Siap" dan "Belum diterima". Tekan **Mulai kerja** di popup, truk baru jalan dan lencana hilang. Lalu tekan tombol **Layar penuh** (Fullscreen API, jalan walau tanpa HTTPS). Fitur PWA install & wake lock butuh HTTPS, jadi untuk demo LAN tidak dipakai.
- Set layar tablet tidak mati otomatis minimal 30 menit, brightness tinggi, suara nyala.
- Kalau audiens berbahasa Inggris: tekan tombol EN di bar atas control room dan di Menu tablet.
- Coba semua skenario sekali, lalu **Reset ke kondisi awal** di Demo Panel.

### 30 menit sebelum

- Laptop & tablet di satu jaringan. Paling aman pakai **hotspot HP sendiri** (WiFi kantor klien sering memblokir koneksi antar perangkat).
- `make up`, cek indikator "Live" hijau di laptop & tablet.
- Login control room sebagai **Dispatcher** di laptop. Kalau yang terbuka halaman Semua site (akun demo punya lebih dari satu site), klik **Buka site** di Site Bukit Arang. Siapkan jendela kedua (atau HP) login sebagai **Safety** buat nunjukin notif overspeed nyampe ke tim safety. Dua akun demo ini cuma bisa masuk kalau saklar Masuk cepat menyala (Pengaturan > Umum, login developer).
- Kecepatan simulasi x1. Demo Panel ditutup (buka dengan `Ctrl+Shift+D`).

### Rencana cadangan

- Tablet bermasalah: buka `/bka/tablet` di jendela browser laptop ukuran 1280 x 800 (Chrome DevTools device mode), atau di HP posisi berdiri (susunan otomatis ganti).
- Jaringan bermasalah: semua jalan di laptop (`localhost`), tablet dipindah ke browser laptop.
- Halaman Kamera memutar video tambang lokal (`apps/web/public/media/cameras/`), jalan tanpa internet. Kamera yang file mp4-nya dihapus jatuh ke stream HLS CCTV tol publik (butuh internet).
- Simulasi aneh: Demo Panel, Reset ke kondisi awal.

## 2. Alur demo (10 sampai 12 menit)

Urutannya ngikutin bahasa Mas Yosa: Monitoring, Controlling, Reporting.

| Menit | Layar                                                                                                     | Yang ditunjukin                                                                                                                                                                                                                                                                                   | Kalimat kunci                                                                                               |
| ----- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| 0     | Site Monitor                                                                                              | Site, 35 unit gerak, warna status, panel Armada per fleet, strip KPI                                                                                                                                                                                                                              | "Ini kondisi tambang detik ini. Semua dari GPS yang sudah ada di unit."                                     |
| 1     | Detail unit DT-101                                                                                        | Operator, speed vs batas, lokasi KM, ritase, BBM, dashcam                                                                                                                                                                                                                                         | "Satu klik, semua info unit kelihatan."                                                                     |
| 2     | Ritase otomatis                                                                                           | Truk masuk area front, keluar area disposal, ritase bertambah sendiri                                                                                                                                                                                                                             | "Ini pengganti checker. Ritase dihitung dari geofence."                                                     |
| 3     | **Tablet DT-204**, tekan Laporan Event, tekan Lapor breakdown, tulis "Ban pecah", Kirim laporan breakdown | Pop-up + bunyi di laptop dengan lokasi HR-01 KM 5,0                                                                                                                                                                                                                                               | "Dulu lewat WA. Sekarang 2 tap, control room langsung tau unit mana, di titik mana."                        |
| 4     | Fleet Update, tugaskan mekanik LV-02                                                                      | LV-02 jalan ke lokasi, status di tablet berubah "Mekanik berangkat". Setelah breakdown selesai tablet DT-204 langsung kembali ke layar login dengan toast "Perbaikan DT-204 selesai" (unit Standby, unit siap), operator login, P2H dan Bugar selamat lagi, lalu Mulai kerja dari kartu penugasan | "Operator juga tau laporannya sudah ditangani. Truk baru jalan lagi kalau operatornya siap."                |
| 5     | Jalankan SCN-02                                                                                           | Tablet DT-103 (atau jendela Safety) bunyi peringatan, notif masuk ke Safety                                                                                                                                                                                                                       | "Overspeed langsung ke tim safety, lengkap siapa, di mana, berapa cepat."                                   |
| 6     | **Dispatch**: saran SCN-05                                                                                | Fleet EX-02 antri 6,8 mnt/rit, Fleet EX-04 nunggu truk. Setujui saran (DT-208 + DT-209, +99 BCM/jam). Kalau DT-204 belum selesai diperbaiki, kartunya bertanda Breakdown "di luar hitungan match factor", MF Fleet EX-02 1,20 "MF tanpa DT-204 (breakdown)", dan saran cuma DT-209 (+49 BCM/jam)  | "Ini yang vendor lain kurang: kontrol. Sistem kasih saran, dispatcher tinggal setujui."                     |
| 7     | Tablet DT-208 (atau lihat kartu perintah)                                                                 | Popup perintah muncul di tengah tablet dan menahan layar sampai operator menekan Terima. Perintah pindah fleet diterima: status langsung Operasi, toast "Penugasan baru", rute baru. Kalau saran cuma DT-209, tunjukkan kartu perintah DT-209 di papan                                            | "Perintah sampai ke operator, rute di layar berubah sendiri."                                               |
| 8     | Komunikasi                                                                                                | Broadcast hujan (SCN-04), semua tablet dapat popup broadcast di tengah layar (tertutup sendiri sesudah 10 detik)                                                                                                                                                                                  | "Satu pesan ke semua operator."                                                                             |
| 9     | Fuel (SCN-03)                                                                                             | Cek isi fuel vs pemakaian DT-106: isi 640 L, terbakar 520 L, selisih 18,8%                                                                                                                                                                                                                        | "Sensor baca aliran masuk & balik mesin. Tangki tidak dibolongin, garansi aman."                            |
| 10    | Ringkasan & Laporan                                                                                       | Produksi vs target, PA/UA, fuel ratio, P2H, export Excel/CSV                                                                                                                                                                                                                                      | "Laporan harian jadi otomatis, tinggal export."                                                             |
| 11    | Penutup                                                                                                   | Arsitektur adapter (gambar di 04-architecture)                                                                                                                                                                                                                                                    | "Demo ini pakai data simulasi. Di site Bapak, simulatornya diganti GPS, kamera, dan sensor yang sudah ada." |

Langkah tambahan (fitur checklist 20 Nov, sisipkan kalau waktunya cukup):

| Menit | Layar                       | Yang ditunjukin                                                                                                                                                                                             | Kalimat kunci                                                                |
| ----- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| +1    | Site Monitor, feed kejadian | Lencana prioritas tiap kejadian (Sangat penting, Penting, Normal, Aman), tekan chip **Sangat penting** supaya ritase dan keluar masuk area hilang dari daftar, lalu **Semua** lagi                          | "Kejadian penting tidak tenggelam di antara ratusan ritase."                 |
| +1    | Bar atas, menu cuaca        | Buka menu cuaca, tekan **Hujan**, konfirmasi **Catat hujan**. Menu menulis jam hujan dan jam kerja tanpa hujan shift ini; kartu UA Ringkasan menulis "hujan X jam". Tutup dengan **Cerah**, **Catat cerah** | "Hujan dicatat dispatcher, UA tidak turun karena standby saat hujan."        |
| +1    | Demo Panel, SCN-10          | Dashcam DT-205 mendeteksi operator mengantuk: toast Fatigue operator Kritis + bunyi di laptop (Dispatcher dan Safety), detail di Fleet Update, angka di Safety > Fatigue operator                           | "Dashcam memantau mata operator, control room tahu sebelum terjadi insiden." |

Opsional (1 menit, kalau audiens tanya "data satu unit ada di mana?"): buka menu **Unit**: 4 kotak hitungan status, cari atau saring Hauler / Support (chip Excavator kosong, excavator bukan unit), urutan baris tidak loncat walau status berubah. Klik DT-103: kolom kiri live + peta mini, lalu geser tab Performance, Fuel, Keselamatan, Perawatan (HMBD, MTBF, MTTR), Riwayat. Klik peta mini untuk loncat ke Site Monitor dengan unit itu diikuti. Kalimat kunci: "Semua tentang satu unit, dari kinerja sampai perawatan, di satu halaman."

Opsional (1 menit, kalau audiens tanya soal absen): buka **Kehadiran**: kartu Terjadwal / Tepat waktu / Terlambat / Belum hadir untuk shift berjalan, klik kartu Terlambat untuk menyaring, klik satu baris untuk laci rincian (sesi, P2H, ringkasan), Export Excel. Login tablet DT-305 lewat kotak "Operator lain crew ini" sebagai operator dari unit lain: baris operator itu langsung jadi "Pindah unit" tanpa muat ulang. Kalimat kunci: "Absen langsung dari login tablet, telat berapa menit kelihatan, tanpa mesin absen terpisah."

Opsional (1 menit, setelah langkah 4, kalau audiens tanya "truk rusak terus gimana?"): di papan Breakdown kartu DT-204 tekan **Cari pengganti**. Panel menunjukkan "Fleet EX-02 masih cukup truk tanpa DT-204, MF 1,20. Pengganti tidak wajib.", lalu kandidat dari fleet lain dengan dampak MF fleet asal ("F1 MF 0,94 jadi 0,80", tanda kurang truk) dan daftar "Tidak bisa dipakai" (DT-305/306 FMX: "Payload material belum diisi", FMX cuma punya payload batubara sedangkan Fleet EX-02 mengangkut OB). Tugaskan satu: DT-204 keluar dari fleet, pengganti dapat perintah di tablet, kartu tertulis "Diganti DT-xxx". Setelah breakdown selesai, kartu menyarankan "Kembalikan DT-204 ke Fleet EX-02". Kalimat kunci: "Unit rusak, pengganti yang paling masuk akal langsung kelihatan, satu klik."

Opsional (1 menit, kalau audiens tanya soal mengubah fleet): **Dispatch > Setting fleet**, Fleet baru: pilih front loading Area Front EX-05, Batubara, titik buang ROM, klik DT-305 dan DT-306 di daftar "Hauler tersedia". Rute muncul di peta kecil (3,59 km) bersama angka perencanaan (cycle time, MF, produksi per jam, fuel ratio). Simpan: kolom fleet muncul di Papan dan truk menerima perintah di tablet. Kalimat kunci: "Fleet baru dibuat dispatcher sendiri, rute dan target dihitung otomatis dari jalan." Fleet buatan tidak bisa dihapus setelah dipakai; **Reset ke kondisi awal** menonaktifkannya dan mengembalikan F1 sampai F5 persis seed. Kalau fleet sudah diubah, reset dulu sebelum SCN-01 (butuh F2) dan SCN-06 (butuh Area Front EX-05 bebas).

Opsional (tablet DT-204, 1 menit, kalau audiens tanya soal data operator): tekan **Shift selesai** (tombol kuning di panel kanan), jawab **Ya, lanjut** di modal konfirmasi, lihat ringkasan shift (durasi kerja, ritase operator itu, produksi, HM awal dan HM akhir (kolom HM akhir terisi HM sistem, bisa diganti), lama per status), tekan Selesai shift. Unit jadi Standby "Tidak ada operator" sampai operator berikutnya login lagi atau shift berikutnya mulai (simulator melepas unit). Notifikasi yang masuk ke tablet (breakdown, ritase, zona) tampil sebagai modal di tengah; pesan dispatcher tampil sebagai popup besar dengan tombol Balas cepat.

Opsional (tablet truk F1 yang sedang jalan, 1 menit, kalau audiens tanya soal navigasi): tunjuk blok **Arahan** paling atas di panel kanan (panah, jarak, "Belok kiri ke HR-02", baris "Lalu lurus ...") dan biarkan tablet bicara "Dalam 300 meter belok kiri ke HR-02" lalu "Belok kiri sekarang ke HR-02". Pastikan tablet itu login di perangkatnya sendiri (tap login membuka suara; kalau halaman dimuat ulang, tap layar sekali) dan volume nyala; audiens Inggris: bahasa EN di Menu tablet, suara ikut Inggris. Kalimat kunci: "Operator baru tidak perlu hafal jalan tambang, tablet yang memandu dari jalan yang digambar dispatcher."

Setelah demo: Demo Panel, Reset ke kondisi awal.

## 3. Daftar screenshot (buat company profile & portofolio)

Ambil otomatis dengan `make capture` (Playwright). Butuh app jalan (`make dev` atau `make up`) dengan `DEMO_PANEL_ENABLED=true`. Saklar Masuk cepat harus menyala, karena skripnya masuk dengan akun demo. Simpan di `output/screenshots/`. Sebagian saja: `ONLY=01,05 make capture`. Site yang dipotret `bka` (site lain: `FMS_SITE=<id> pnpm capture`); skenario dan unit di skrip ini milik `bka`. Angka konsisten: isi `SIM_START_TIME` di `.env` lalu restart simulator (dibaca saat start).

| File                         | Viewport    | Tema   | Isi                                                       |
| ---------------------------- | ----------- | ------ | --------------------------------------------------------- |
| `01-live-map.png`            | 1920 x 1080 | gelap  | Site Monitor penuh, panel Armada terbuka, strip KPI       |
| `02-live-unit-detail.png`    | 1920 x 1080 | gelap  | DT-204 terpilih, panel detail                             |
| `03-breakdown-alert.png`     | 1920 x 1080 | gelap  | pop-up breakdown KM 5,0 + alert drawer                    |
| `04-dispatch-suggestion.png` | 1920 x 1080 | gelap  | papan dispatch dengan kartu saran                         |
| `05-overview.png`            | 1920 x 1080 | gelap  | Ringkasan manajemen                                       |
| `06-production.png`          | 1920 x 1080 | gelap  | Produksi & cycle time                                     |
| `07-fuel.png`                | 1920 x 1080 | gelap  | Fuel + Cek isi fuel vs pemakaian                          |
| `08-safety.png`              | 1920 x 1080 | gelap  | overspeed + peta titik rawan                              |
| `09-report-light.png`        | 1440 x 900  | terang | laporan produksi harian versi cetak                       |
| `10-tablet-day.png`          | 1280 x 800  | terang | tablet layar utama shift siang                            |
| `11-tablet-night.png`        | 1280 x 800  | gelap  | tablet shift malam                                        |
| `12-tablet-breakdown.png`    | 1280 x 800  | terang | Laporan Event (Lapor breakdown di samping Lanjut operasi) |
| `13-tablet-overspeed.png`    | 1280 x 800  | terang | peringatan overspeed                                      |
| `14-chat.png`                | 1920 x 1080 | gelap  | percakapan + broadcast                                    |
| `15-tablet-shift-end.png`    | 1280 x 800  | terang | tablet Shift selesai, kolom HM akhir terisi HM sistem     |
| `16-tablet-toast.png`        | 1280 x 800  | terang | tablet toast pesan dari dispatcher                        |
| `17-tablet-assignment.png`   | 1280 x 800  | terang | popup Penugasan setelah P2H + Bugar sel.                  |
| `18-attendance.png`          | 1920 x 1080 | gelap  | Kehadiran shift berjalan: kartu + tabel                   |

Untuk mockup company profile: screenshot laptop bisa ditaruh di frame laptop, tablet di frame tablet (frame dibuat terpisah, jangan pakai mockup bermerek dagang).

## 4. Video (60 sampai 90 detik)

Storyboard:
1. (0 sampai 8 dtk) Logo Perspective di layar gelap, lalu peta site muncul dari zoom jauh ke Pit Utara.
2. (8 sampai 20) Unit bergerak, kamera mengikuti satu truk dari front ke disposal, ritase bertambah.
3. (20 sampai 35) Potong ke tablet: operator tekan Laporan Event, lalu Lapor breakdown, dan tulis kerusakannya, kembali ke laptop: pop-up KM 5,0, mekanik ditugaskan.
4. (35 sampai 50) Papan dispatch: saran muncul, disetujui, kartu truk pindah kolom, angka MF berubah.
5. (50 sampai 65) Overspeed: tablet bingkai merah, notif Safety.
6. (65 sampai 80) Ringkasan & laporan, export Excel.
7. (80 sampai 90) Penutup: "Perspective. Pantau, kendalikan, dan laporkan armada tambang dalam satu layar." + kontak.

Cara rekam:
- Tur otomatis: buka `/bka/live?tour=1` (urutan langkah 2 sampai 6 jalan sendiri, kursor disembunyikan).
- Rekam pakai OBS (1920 x 1080, 60 fps) atau `Cmd+Shift+5` di Mac. Tablet direkam terpisah (screen record bawaan Android/iPad), lalu digabung saat editing.
- Musik latar bebas royalti, pelan. Teks overlay pakai Archivo.

## 5. Kemungkinan pertanyaan Mas Yosa (jawaban jujur)

| Pertanyaan                           | Arah jawaban                                                                                                                                                                                  |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GPS kami sudah ada, bisa dipakai?    | Bisa, lewat adapter. Perlu cek merek & cara aksesnya (API vendor atau diarahkan ke server kita). Itu langkah survei pertama.                                                                  |
| Area pit sering tidak ada sinyal?    | Device menyimpan data saat offline dan mengirim ulang saat sinyal ada. Sistem sudah dirancang menerima data telat. Perlu cek juga infrastruktur jaringan site.                                |
| Data cycle time dari mana?           | Otomatis dari GPS + geofence: antri, muat, angkut, antri buang, buang, kembali (plus sensor payload kalau ada). Operator tidak input manual.                                                  |
| Sensor BBM tanpa ngebolongin tangki? | Flow meter di jalur masuk & balik mesin, atau baca dari ECU lewat CAN bus. Jenis pastinya ditentukan saat survei unit. Level BBM (persen tangki) dari sensor level tangki terpisah, opsional. |
| Kamera tambang & dashcam bisa masuk? | Bisa lewat RTSP/ONVIF atau platform MDVR-nya. Di demo tile memutar rekaman contoh berlabel CCTV (bukan rekaman site asli).                                                                    |
| Bisa jalan di server lokal site?     | Bisa, semuanya container (Docker).                                                                                                                                                            |
| Harga & timeline?                    | Jangan dijawab di tempat. Bilang akan dikirim setelah survei kebutuhan (jumlah unit, jenis perangkat, jaringan).                                                                              |

Hindari klaim yang belum dites di lapangan (contoh akurasi sensor tertentu).
