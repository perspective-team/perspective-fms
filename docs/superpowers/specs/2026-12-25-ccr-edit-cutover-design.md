# CCR 24 Des: edit di Site Monitor dan Cutover shift

Asal: masukan klien 24 Des 2026, bagian CCR. Disetujui Abel 25 Des 2026. Dirilis bersama atau sesudah multi site.

## Yang diminta dan jawabannya

| Permintaan                                              | Hasil                                                                                                           |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Peta Live ganti nama                                    | Menu Site Monitor (`/live`)                                                                                     |
| Alert Center ganti nama                                 | Menu Fleet Update (`/alerts`)                                                                                   |
| Site monitoring dan site editor jadi satu               | Satu menu Site Editor, tombol View dan Editor view (`/site`, `/site/editor`), pilihan di peta tetap saat pindah |
| Kecepatan playback 1 sampai 100x                        | Slider                                                                                                          |
| Ganti status, operator, dan data di panel kanan         | Pensil di baris yang boleh diubah                                                                               |
| Satu tampilan untuk edit semua data (cutover per shift) | Menu Cutover shift (`/cutover`)                                                                                 |

"Cutover" diartikan: dispatcher merapikan data satu shift 12 jam lalu menutupnya, produksi per shift dan ritase per
login operator. Arti ini masih perlu dikonfirmasi Abel ke klien (`questions.md`).

## Edit di panel Site Monitor

| Baris                  | Hak akses  | Yang terjadi                                                                                                                                                                                                               |
| ---------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status                 | `dispatch` | Operasi (alasan opsional), Standby dan Delay (kode alasan), Breakdown lewat laporan breakdown biasa. Langsung berlaku, tercatat di `audit_log`, dan masuk ke tablet sebagai pesan                                           |
| Operator               | `dispatch` | Unit bertablet: sesi lama ditutup, unit ditahan, tablet menampilkan nama yang dipilih. PIN dan P2H tetap wajib. Unit simulasi: operator tiruan langsung berganti, ditolak kalau operator pilihan sedang login di unit lain |
| Front loading, dumping | `dispatch` | Dialog Assign yang sudah ada                                                                                                                                                                                               |
| Ritase dan payload     | `cutover`  | Daftar ritase unit shift ini: ubah, tambah, batalkan, pulihkan                                                                                                                                                             |
| Fuel shift ini         | `cutover`  | Total liter baru, jam-jam shift itu diskala sebanding                                                                                                                                                                      |
| HM                     | `cutover`  | Selisih HM disimpan di `unit.hm_offset`, dipakai worker untuk data berikutnya; `unit.hm_set` + `hm_set_at` jadi batas bawah baru dan HM awal sesi yang terbuka ikut turun                                                  |

Speed, lokasi, level BBM, fuel rate, overspeed, dan jam data terakhir tidak bisa diubah: itu bacaan alat.

Pengaman status Operasi dari control room: ditolak selama breakdown terbuka, kalau unit bertablet belum punya operator
yang login, dan kalau P2H sesi tablet belum dikirim. Standby yang diset dispatcher tidak berakhir sendiri. Kalau unit
bergerak di atas 5 km/jam selama 60 detik, muncul alert `standby_moving` satu kali per standby.

## Cutover shift

- Pilih tanggal dan shift. Tab: Per unit, Ritase per login, Ritase, Status, Riwayat koreksi.
- Alasan koreksi opsional (awalnya wajib, diubah Abel 26 Des). Nilai lama, nilai baru, orang, waktu, dan alasan masuk `audit_log` (`action` =
  `cutover_*`, `entity` = `shift`, `entity_id` = `<tanggal>:<kode>`). Tidak ada tabel riwayat baru.
- Ritase yang diubah, ditambah, atau diterima berstatus `manual` dan tetap dihitung. Ritase yang dibatalkan berstatus
  `suspect` dengan alasan `voided` dan tidak dihitung. Semua hitungan memakai `status <> 'suspect'`.
- Status diubah per rentang waktu yang sudah lewat, tidak menyentuh status yang sedang berjalan. Ringkasan
  `unit_state_daily` hari itu dihitung ulang. Papan Breakdown (MTTR) tidak ikut berubah.
- Tutup shift: hanya setelah jam shift selesai. Baris di `shift_close` mengunci koreksi, dicek di server di transaksi
  yang sama dengan koreksinya (`pg_advisory_xact_lock`). Buka lagi: admin, admin pusat, developer.
- Tutup shift ditolak selama masih ada operator tablet yang login dari shift itu: HM akhir dan ringkasannya baru ditulis
  saat keluar.
- Ritase alat yang datang telat ke shift yang sudah ditutup masuk sebagai `suspect` dengan alasan `shift_closed`. Yang
  jatuh dalam 2 menit dari ritase tambahan control room masuk sebagai `duplicate`.

## Batas yang disengaja

- Fuel dan status dari alat yang datang telat tetap menambah angka shift yang sudah ditutup. Ditambah kalau terjadi
  di lapangan.
- Kunci shift tidak menahan koreksi HM breakdown di papan Breakdown.
