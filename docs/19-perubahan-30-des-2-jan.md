# Yang dibuat 30 Des 2026 sampai 2 Jan 2027, dan cara tesnya

Semua di bawah ini ada di branch `dev`. Nomor 1 sampai 10 juga sudah masuk `main` lewat PR #79 (2 Jan 2027, 16:19). Sebelum deploy, baca dulu bagian "Sebelum naik ke server" di bawah.

| No  | Yang dibuat                                             | Menu                       | PR  |
| --- | ------------------------------------------------------- | -------------------------- | --- |
| 1   | Approval P2H                                            | Approval P2H (baru)        | #70 |
| 2   | QR dan softcopy P2H                                     | Tablet, HP                 | #70 |
| 3   | Export Unit tanpa batas jumlah (dulu gagal di atas 100) | Unit                       | #71 |
| 4   | Export Excel Fleet Update                               | Fleet Update               | #71 |
| 5   | Export Excel Operator                                   | Operator                   | #71 |
| 6   | Unit running (Operasi + Delay)                          | Semua site, Sites overview | #71 |
| 7   | Export Excel satu shift                                 | Koreksi & tutup shift      | #73 |
| 8   | Jam delay dan standby per unit per alasan               | Laporan, Jam kerja unit    | #74 |
| 9   | Export Excel Safety                                     | Safety                     | #75 |
| 10  | Export Excel Performance                                | Performance                | #75 |
| 11  | Export Excel Dispatch (Papan dan Setting fleet)         | Dispatch                   | #80 |
| 12  | Export Excel Master Data                                | Master Data                | #80 |
| 13  | Export Excel Detail Unit                                | Unit, lalu klik satu unit  | #80 |

## Persiapan

1. Di MacBook, di folder repo: `git switch dev`, `git pull`, lalu `make dev`. Perubahan database jalan sendiri.
2. Siapkan dua jendela browser: satu untuk control room (`http://localhost:3200`, masuk sebagai `admin`), satu jendela penyamaran untuk tablet (`http://localhost:3200/bka/tablet`).
3. Untuk scan QR, HP harus di WiFi yang sama dengan laptop. Jalankan `make lan-ip`, lalu buka tablet lewat alamat Tablet yang muncul. Untuk control room, ganti `localhost` dengan IP yang sama dan login lagi. Isi QR mengikuti alamat yang sedang dibuka, jadi QR dari `localhost` tidak bisa dibuka di HP.
4. Tes site MBMA butuh site itu di laptop. Kalau belum ada: `make site-add SITE=mbma`.

## 1. Approval P2H

- [ ] Di tablet: pilih unit, login operator, isi P2H dengan "Semua aman", kirim, lalu isi Bugar selamat. Hasil: muncul "Menunggu approval P2H" dan tidak ada tombol Mulai kerja.
- [ ] Di control room: angka di menu **Approval P2H** (di layar sempit tertulis P2H) bertambah sendiri tanpa muat ulang.
- [ ] Buka P2H unit itu, tekan **Tolak**. Hasil: tombolnya baru bisa ditekan setelah alasan diisi.
- [ ] Di tablet: form P2H muncul lagi beserta alasan ditolak. Isi ulang dan kirim. Bugar selamat tidak diminta lagi.
- [ ] Tekan **Setujui**. Hasil: tablet menampilkan QR, lalu kartu Penugasan, dan Mulai kerja bisa ditekan.
- [ ] Pakai unit lain untuk dua tes berikut, karena P2H cuma sekali per login. Kirim P2H dengan satu temuan ringan (bukan rem, kemudi, atau ban). Hasil: tidak ikut tombol "Setujui semua tanpa temuan", harus dibuka satu per satu.
- [ ] Di unit lain lagi, kirim P2H dengan rem ditandai rusak (temuan stop operasi). Hasil: unit langsung Breakdown, tidak masuk daftar Menunggu.
- [ ] Tab **Riwayat**: kiriman yang ditolak dan yang disetujui dua-duanya ada.
- [ ] Masuk dengan role tanpa akses Approval P2H. Hasil: menunya tidak ada.

## 2. QR dan softcopy P2H

- [ ] Scan QR dari tablet pakai HP yang tidak login. Hasil: softcopy terbuka dengan tulisan "Berlaku", tanpa NIK dan tanpa jawaban Bugar selamat.
- [ ] Di tablet, buka lagi QR lewat Menu.
- [ ] Shift selesai di tablet, lalu muat ulang softcopy di HP. Hasil: "Sudah tidak berlaku".
- [ ] Cetak softcopy dari browser. Hasil: terbaca jelas hitam putih.

## 3. Export Unit

- [ ] Menu Unit: saring jenis atau status, urutkan kolom, lalu Export Excel. Hasil: isi dan urutan file sama dengan semua baris yang lolos saringan, bukan cuma halaman yang tampil.
- [ ] Di site MBMA, export tanpa saringan. Hasil: semua unit ada di file, tanpa pesan gagal.

## 4. Export Fleet Update

- [ ] Pilih status Selesai atau Semua (pilihan periode cuma muncul di situ), pilih periode, ketik di kotak cari, lalu Export Excel. Hasil: isinya sama dengan yang dicari, terbaru di atas. Batasnya 5.000 baris, dan file menulis catatan kalau terpotong.

## 5. Export Operator

- [ ] Pilih satu crew, lalu Export Excel. Hasil: cuma operator crew itu, urutannya sama dengan layar, tanpa foto dan PIN.

## 6. Unit running

- [ ] Masuk dengan akun yang punya lebih dari satu site, buka **Semua site** dan **Sites overview**. Hasil: angka running sama dengan jumlah unit Operasi ditambah Delay.
- [ ] Angkanya berubah terus karena simulator jalan, jadi bandingkan di saat yang sama dalam satu kartu.

## 7. Export Koreksi & tutup shift

- [ ] Pilih satu shift yang ada ritasenya, lalu Export Excel. Hasil: satu file berisi 5 sheet, sama dengan 5 tab di layar.
- [ ] Cocokkan jumlah ritase di sheet Per unit dengan kotak Ritase di layar.
- [ ] Koreksi satu ritase, export lagi. Hasil: nilai sebelum dan sesudahnya ada di sheet Riwayat koreksi.
- [ ] Tutup shiftnya, export lagi. Hasil: baris di bawah judul menulis kapan dan oleh siapa shift ditutup.

## 8. Jam delay per unit per alasan

- [ ] Laporan, pilih **Jam kerja unit**, periode 7 hari. Hasil: tabel "Delay dan standby per unit" berisi unit, status, alasan, dan total jam.
- [ ] Cari satu kode unit di kotak cari tabel. Hasil: cuma baris unit itu.
- [ ] Jumlahkan jam Delay satu jenis unit. Hasil: sama dengan kolom Delay di tabel "Model waktu per kelas", beda sedikit karena pembulatan.
- [ ] Export Excel dan CSV. Hasil: tabel yang sama ikut di file.

## 9. Export Safety

- [ ] Pilih tingkat Ringan, ketik satu kode unit di kotak cari, lalu Export Excel. Hasil: sheet Kejadian overspeed sama dengan tabel di layar, termasuk catatan pembinaan.
- [ ] Buka sheet lain di file yang sama. Hasil: ada Skor operator (ikut kotak cari), Fatigue operator, dan Masuk area terlarang (dua ini selalu satu periode penuh).

## 10. Export Performance

- [ ] Site bka: Export Excel, lalu cocokkan sheet KPI dengan kartu di layar. Angka hari ini terus bertambah karena simulator jalan, jadi pakai rentang tanggal yang sudah lewat.
- [ ] Site MBMA: pilih tahun 2026 di tabel 12 bulan, lalu pindah ke tab Hauling eksternal. Hasil: tahunnya tetap 2026.
- [ ] Export Excel dari tab itu. Hasil: sheet Plan vs aktual 12 bulan berisi Hauling eksternal 2026.

## 11. Export Dispatch

- [ ] Tab Papan: ketik satu nama operator di kotak cari, lalu Export Excel. Hasil: sheet Truk cuma berisi truk yang tampil, sheet Fleet cuma fleet-nya.
- [ ] Kosongkan kotak cari, export lagi. Hasil: semua truk ada, termasuk yang Tanpa fleet. Cocokkan MF satu fleet dengan kartunya.
- [ ] Kirim satu perintah ke truk, lalu export. Hasil: perintahnya ada di sheet Status perintah.
- [ ] Tab Setting fleet: Export Excel. Hasil: satu baris per fleet, lengkap dengan daftar truknya.

## 12. Export Master Data

- [ ] Export Excel dari tab mana pun. Hasil: satu file berisi 7 sheet, sama dengan 7 tab di layar, semua baris walau kotak cari terisi.
- [ ] Buka sheet Operator. Hasil: ada NIK dan SIMPER, tidak ada PIN.

## 13. Export Detail Unit

- [ ] Buka satu unit, pilih Kemarin, lalu Export Excel. Hasil: angka di sheet Ringkasan sama dengan kartu di tiap tab.
- [ ] Masuk dengan role yang tidak boleh membuka Fuel, lalu export unit yang sama. Hasil: tidak ada sheet dan angka fuel di file.

## Sebelum naik ke server

- Aplikasi tablet Android belum punya layar menunggu approval, QR, dan alasan ditolak. Kalau versi ini naik duluan, unit yang memakai aplikasi itu tertahan tanpa penjelasan di tabletnya.
- Harus ada minimal satu orang per shift yang bisa menyetujui P2H. Admin jadi cadangan.
- Langkah lengkapnya di `docs/09-deploy.md`, bagian Approval P2H.

## Yang diketahui belum beres

- Tabel Plan vs aktual 12 bulan di Performance kosong untuk 2027 sampai plan 2027 diimpor di Pengaturan, tab Plan bulanan. Tahun 2026 masih bisa dipilih.
- Siapa pun yang punya link QR bisa membuka softcopy P2H, dan link yang sudah tersebar tidak bisa dicabut.
- Export untuk Breakdown belum dibuat, menunggu statusnya jadi tiga.
- Semua ini belum dipindah ke `fms-be` dan `fms-fe`.
