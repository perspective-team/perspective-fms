# Checklist meeting 11 Des 2026

Sumber: catatan meeting Kamis 11 Des 2026 (tablet + dashboard). Dicek dan dikerjakan 15 Des 2026 di branch `feat/meeting-11-des-tablet` (dari `dev` `cb54d43`). Fokus web dulu: tablet produksi nanti memakai aplikasi Android `fms-android-tablet`, tapi demo tetap tablet browser `/tablet` (demo tidak selalu bawa tablet).

Tanda: `[x]` selesai dan dites. `[ ]` belum. Nomor sama dengan catatan meeting.

## Tablet

- [ ] 1. Login cukup PIN. **Ditahan** (keputusan Abel 15 Des, alurnya belum pasti). Sekarang tetap pilih nama + PIN.
- [ ] 2. Daftar P2H diubah. **Menunggu** daftar baru dari klien.
- [x] 3. HM diambil sistem. **Diubah 16 Des (Abel):** kolom HM ketik dikembalikan, tapi sudah terisi HM sistem (`systemHm()` = terbesar dari HM akhir sesi sebelumnya dan HM live unit), operator cukup mengganti kalau angka di HM meter berbeda. P2H: `state.p2h.lastHm` = isian awal, `state.p2h.prevHm` = batas bawah. Shift selesai: `shift-summary.hmEnd` = isian awal, validasi lama (`checkHmEnd`: tidak di bawah HM awal, selisih besar perlu konfirmasi) berlaku lagi untuk isian. `hm` di `POST /api/tablet/p2h` dan `POST /api/tablet/shift-end` opsional: tidak dikirim (atau body kosong) = HM sistem. Sumber tersimpan `operator` kalau isian beda dari HM sistem, `system` kalau sama atau tidak dikirim. Migration `20261214000000_session_hm_system.sql` tetap dipakai.
- [x] 4. Pesan chat masuk jadi popup yang menghalangi, besar di tengah layar, dengan template balasan. `ChatModal` (`tablet-toaster.tsx`): tidak bisa ditutup dengan klik luar atau Esc, tombol "Balas cepat" dari master Pesan cepat (sekali tekan = kirim, tandai dibaca, tutup), plus OK dan Buka Chat.
- [x] 4b. Arahan penugasan juga popup besar di tengah (tambahan Abel 15 Des) sampai operator menekan Mulai kerja atau Lapor kendala (`AssignmentModal`). Bar atas dan bar bawah tetap aktif supaya Menu > Keluar dari unit masih bisa kalau salah unit dan operator bisa Chat ke dispatcher dulu. Sesudah Mulai kerja, Penugasan aktif tetap di panel kanan. Unit tanpa penugasan ("Menunggu arahan dispatcher") tidak dipopup karena tidak ada yang diputuskan.
- [x] 4c. Perintah dari control room (kartu Terima) juga popup besar di tengah yang menghalangi sampai Terima (tambahan Abel 15 Des, `OrderCard`), bar atas dan bawah tetap aktif seperti 4b.
- [x] 4d. Broadcast control room juga popup penghalang di tengah (Abel 20 Des, `BroadcastModal`): garis waktu di atas popup terisi 10 detik (`BROADCAST_MS`), penuh = popup tertutup sendiri dan dianggap dibaca; Mengerti menutup lebih cepat.
- [x] 6. Ritase di tablet per operator, di dashboard tetap per unit, reset tiap shift. `operatorShiftRitase()` (ritase valid operator itu di shift sesinya), `GET /api/tablet/state` mengirim `ritase`, event `cycle` dari worker membawa `operatorId` + `operatorRit`. Asumsi: dihitung per shift milik sesi (bukan per login), jadi login ulang di shift yang sama tetap melihat angka shift itu, dan login lebih awal menghitung shift yang akan dikerjakan.
  - **Diubah 26 Des 2026** (permintaan klien 24 Des): reset sekali per hari produksi (06.00 sampai 06.00), bukan tiap shift. Angka besar = operator sehari, "Shift ini" dan "Unit hari ini" di bawahnya. `operatorShiftRitase()` diganti `tabletRitase()`; field lama (`ritase`, `operatorRit`) tetap per shift untuk tablet Android. Rincian: `docs/02-features.md` B2.

## Dashboard

- [x] 5. Label dropdown di tengah. Sudah di `main` (11 Des).
- [x] 7. Popup breakdown menempel. Sudah di `main`.
- [x] 8. EU dihapus dari Ringkasan. Sudah di `main`.
- [x] 9. Accordion geofence default tertutup. Sudah di `main`.
- [ ] 10. Manual book. **Ditahan** (Abel 15 Des): dikerjakan paling akhir setelah fitur lain beres.
- [ ] 11. Filter laporan per shift + rentang tanggal dengan jam. **Ditahan** (Abel 15 Des): maksud "6 shift jadi 1 shift 06.00 sampai 06.00" dipastikan Abel dulu.
- [x] 12. Satu format waktu tanpa konversi. Pilihan WIB/WITA/WIT di Pengaturan > Umum dihapus; semua jam tampil di zona profil site (`siteTimeZone()`, bka WITA, wbn WIT, mbma WITA), Pengaturan > Umum cuma menampilkannya. Baris `site_setting` kunci `display` dihapus (migration `20261214000100_drop_display_setting.sql`).

Prod: dua migration di atas perlu `make migrate` (di `make up-prod` sudah termasuk; server sudah jalan versi sesudahnya per 23 Des). Sejak HM ketik 16 Des (PR #53, 20 Des), `hm` yang dikirim tablet (web, Android, atau versi lama) dipakai lagi oleh server: isian yang beda dari HM sistem tersimpan dengan sumber `operator`. Tablet yang tidak mengirim `hm` memakai HM sistem.

## Kekurangan aplikasi Android dibanding tablet web

Dicek di `fms-android-tablet` `main` `992a27b` (14 Des). **16 Des: semua baris kecuali Peta (sengaja) dan Login PIN (ditahan) dikerjakan di branch Android `feat/meeting-11-des`** (17 Des: compile dan unit test lulus, lint dan emulator belum; detail di `PROGRESS.md` repo Android). **23 Des: branch itu belum ada di GitHub**, jadi kolom kanan masih berlaku untuk APK dari `main`. Server sudah mengirim `shift.timeZone`/`tzLabel` di `GET /api/tablet/state` dan roster sejak PR #53 (20 Des).

| Hal                           | Web (`/tablet`)                                                                            | Android `main` (`992a27b`)                                                                     |
| ----------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| HM P2H dan Shift selesai      | Diketik, sudah terisi HM sistem (16 Des), batas bawah P2H `prevHm`                         | Diketik (`HmField`) tanpa isian awal; `hm`/`confirmLargeGap` dipakai server lagi sejak 20 Des  |
| Arahan penugasan              | Popup besar di tengah sampai Mulai kerja / Lapor kendala                                   | Belum dicek                                                                                    |
| Popup chat                    | Modal besar menghalangi + Balas cepat                                                      | Modal tengah tanpa Balas cepat                                                                 |
| Broadcast                     | Popup penghalang di tengah, tertutup sendiri sesudah 10 detik (`BroadcastModal`)           | Banner di atas sampai Mengerti (`BroadcastBanner`)                                             |
| Ritase                        | Per operator per shift (`state.ritase`, event `cycle.operatorRit` saat `operatorId` cocok) | Memakai `event.rit` (per unit)                                                                 |
| Zona waktu                    | Zona profil site                                                                           | Dikunci WITA (`Format.SITE_TZ` Asia/Makassar); benar untuk bka dan mbma, salah untuk wbn (WIT) |
| Assign (6 Des)                | `dumpOverridden`, baris "menunggu", ambil ulang saat perintah dibatalkan                   | Belum ada                                                                                      |
| Sumber peta                   | `/<site>/api/map/site/<file>`, ikut site di alamat                                         | `/map/*` statis, selalu peta bka; salah untuk server sekarang (site MBMA)                      |
| Peta                          | Semua unit sekitar, road, rambu, zona                                                      | Cuma unit sendiri, tanpa rambu/zona                                                            |
| Font                          | Archivo                                                                                    | Font bawaan                                                                                    |
| Teks konfirmasi Shift selesai | "Ya, isi HM akhir", lalu "Ya, HM sudah benar"                                              | Sama                                                                                           |
| Login PIN saja                | Ditahan                                                                                    | Ditahan (sama)                                                                                 |
