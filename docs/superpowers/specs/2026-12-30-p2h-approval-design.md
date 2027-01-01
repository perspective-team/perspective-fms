# Approval P2H dan QR softcopy

Disetujui Abel 30 Des 2026. Asal: meeting klien 28 Des. Form P2H klien menulis "JANGAN DI OPERASIKAN SEBELUM PENGAWAS TANDA TANGAN" (`data/profiles/mbma/p2h-templates.json`).

## Tujuan

- Unit tidak bisa Operasi sebelum P2H disetujui control room.
- P2H yang disetujui punya QR. Siapa pun yang scan melihat softcopy-nya tanpa login (owner cek acak di lapangan).
- Setiap P2H yang dikirim tersimpan, termasuk yang ditolak.

Tidak termasuk: file PDF (halaman softcopy bisa dicetak), tanda tangan gambar, foto temuan, aplikasi Android, `be-fms`/`fe-fms`.

## Alur

1. Operator kirim P2H, lalu form bugar. Unit tetap Standby S04 "Ganti shift & P2H", tablet menampilkan "Menunggu approval".
2. Menu **Approval P2H** (`/p2h`) menampilkan antrean. Setujui satu, setujui semua yang tanpa temuan, atau tolak dengan alasan.
3. Disetujui: unit jadi Standby S06, tablet menampilkan QR, Mulai kerja terbuka. QR bisa dibuka lagi dari Menu tablet.
4. Ditolak: tablet kembali ke P2H dengan alasannya, sesi tetap. HM awal kiriman yang ditolak tidak lagi menjadi HM akhir operator sebelumnya.
5. Temuan kode stop: tetap langsung breakdown, disimpan sebagai `failed`, tidak masuk antrean dan tidak punya QR.

## Pendekatan

| Cara                                                         | Untung rugi                                                                 |
| ------------------------------------------------------------ | --------------------------------------------------------------------------- |
| **Tabel `p2h_submission`, satu baris per kiriman (dipilih)** | Kiriman yang ditolak tersimpan, isi beku walau formulir diedit              |
| Kolom approval di `operator_session`                         | Lebih sedikit kode, tapi cuma muat satu P2H per sesi: yang ditolak tertimpa |
| File PDF per P2H                                             | Mirip kertas, tapi butuh mesin PDF, tempat simpan, dan backup               |

## Aturan

- Kunci ada di server, di semua jalan menuju Operasi dari orang: Mulai kerja / Lanjut operasi tablet, ubah status dari control room, dan Terima perintah dispatch.
- Keputusan baru bisa diambil setelah form bugar terisi, dan cuma selama sesi operatornya masih terbuka.
- Setujui massal ditolak server untuk P2H yang punya temuan atau jawaban bugar berisiko: itu harus dibuka satu per satu.
- Hak akses baru `p2h`, bawaan cuma Admin dan Admin pusat. Role "Approval" dibuat dari menu Hak akses.
- Token QR 128 bit acak, dibuat saat disetujui. Yang disimpan token, gambar QR dibuat ulang dari token. Alamat QR ikut alamat yang dipakai membuka tablet.
- Halaman `/<site>/p2h-doc/<token>`: unit, tanggal, shift, "Berlaku" atau "Sudah tidak berlaku", operator, yang menyetujui, jam, isi checklist. NIK dan form bugar tidak ditampilkan. `noindex`.
- Sesi simulator dan sesi yang P2H-nya sudah terkirim sebelum fitur ini tidak punya baris: tidak ditahan. Unit tanpa formulir P2H (alat diam) juga tidak.

## Risiko

- Tidak ada orang yang punya akses `p2h` di shift itu = semua unit bertablet tertahan. Satu orang per shift cukup, admin dan admin pusat jadi cadangan.
- Sistem menahan status, bukan mesinnya. Truk yang tetap jalan saat Standby memicu alert `standby_moving` yang sudah ada.
- Aplikasi Android lama belum punya layar tunggu: Mulai kerja ditolak server dengan pesan. Naikkan APK sebelum server.
