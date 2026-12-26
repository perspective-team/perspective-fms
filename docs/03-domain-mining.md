# 03. Domain tambang: istilah, rumus, angka

Dokumen ini jadi "kamus" dan sumber rumus. Kalau ada angka atau istilah di UI, harus konsisten dengan ini.
Semua rumus yang dipakai lebih dari satu tempat wajib ditulis sekali di `packages/domain` dan dites (Vitest).

## 1. Istilah (dipakai apa adanya di UI)

| Istilah                  | Arti singkat                                                                                                                                                                                                                          |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit                     | Satu alat: dump truck (DT), articulated dump truck (ADT), excavator (EX), wheel loader (WL), dozer (DZ), grader (GR), water truck (WT), fuel truck (FT), light vehicle (LV).                                                          |
| Fleet                    | Satu front loading (area muat) + hauler (dump truck atau ADT) yang dilayani di sana. Contoh: Fleet EX-01 (nama saja, excavator tidak dipantau sejak 9 Des).                                                                           |
| Front / loading point    | Lokasi excavator lagi menggali. Truk antri dan dimuat di sini.                                                                                                                                                                        |
| Disposal / dumping point | Tempat buang tanah penutup (OB). Batubara dibuang di ROM Stockpile.                                                                                                                                                                   |
| OB (overburden)          | Tanah/batuan penutup batubara. Satuan BCM.                                                                                                                                                                                            |
| BCM                      | Bank cubic meter, volume tanah dalam kondisi asli (sebelum digali).                                                                                                                                                                   |
| Ritase (rit)             | Satu siklus truk: muat, angkut, buang, kembali. Satuan "rit".                                                                                                                                                                         |
| Cycle time (CT)          | Waktu satu ritase, dari tiba di area muat sampai tiba lagi.                                                                                                                                                                           |
| Antri (queue)            | Truk nunggu giliran dimuat atau buang.                                                                                                                                                                                                |
| Hang / excavator nunggu  | Excavator nganggur karena truk belum datang.                                                                                                                                                                                          |
| Match factor (MF)        | Keseimbangan jumlah truk vs kemampuan excavator. 1 = pas.                                                                                                                                                                             |
| Payload                  | Muatan per rit dalam satuan material (BCM untuk OB, ton batubara; wbn: ton semua material). Nominal per model per material, lihat bagian 4.                                                                                           |
| Jenis material           | `waste` (tanah penutup, BCM atau TON) atau `product` (hasil tambang, TON/WMT). Dasar SR dan fuel ratio utama.                                                                                                                         |
| HM (hour meter)          | Jam jalan mesin.                                                                                                                                                                                                                      |
| P2H                      | Pemeriksaan dan Perawatan Harian sebelum unit jalan.                                                                                                                                                                                  |
| ISHOMA                   | Istirahat, sholat, makan (waktu standby resmi).                                                                                                                                                                                       |
| Breakdown (BD)           | Unit rusak, tidak bisa kerja.                                                                                                                                                                                                         |
| Standby                  | Unit siap tapi tidak dipakai (hujan, nunggu perintah, ISHOMA, dll).                                                                                                                                                                   |
| Delay                    | Unit siap dan dipakai tapi tertahan (antri, isi BBM, perbaikan jalan).                                                                                                                                                                |
| PA, UA, EU               | Indikator ketersediaan & pemakaian alat (rumus di bawah).                                                                                                                                                                             |
| Fuel rate                | Konsumsi BBM per jam (L/jam).                                                                                                                                                                                                         |
| Fuel ratio (FR)          | BBM per produksi (L/BCM untuk OB, L/ton untuk batubara; wbn: semua L/ton). FR utama KPI strip = material waste aktif pertama.                                                                                                         |
| Stripping ratio (SR)     | Total material waste (BCM, atau ton di wbn) dibagi total material product (ton), dikelompokkan dari `material.kind`. Demo: OB dibagi batubara (wbn: waste dibagi ore nikel).                                                          |
| Geofence                 | Pagar virtual di peta (area muat, buang, zona speed, area terlarang).                                                                                                                                                                 |
| KM                       | Penanda jarak di jalan hauling utama HR-01, KM 0 di ROM. Format UI: "KM 5,2".                                                                                                                                                         |
| STA                      | Chainage per jalan utuh dari titik nol jalannya (HR-01: ROM), menembus simpang. Format `STA 0+050` (km + meter, sama di semua bahasa). Otomatis tiap 50 m, tidak disimpan (`packages/domain/src/sta.ts`); STA manual di `road_point`. |
| RL                       | Reduced level, elevasi dalam meter. Dipakai di label jenjang pit: "RL 30".                                                                                                                                                            |
| Dispatcher / controller  | Orang di control room yang ngatur unit.                                                                                                                                                                                               |
| SIMPER                   | Surat izin mengemudi/mengoperasikan alat di area perusahaan.                                                                                                                                                                          |
| Crew A / B               | Regu operator. Crew A shift siang, Crew B shift malam (untuk demo).                                                                                                                                                                   |

## 2. Shift dan waktu

- Zona waktu site: ikut profil aktif (`site.json > site.timezone`): bka **WITA (Asia/Makassar, UTC+8)**, wbn **WIT (Asia/Jayapura, UTC+9)**. Simpan semua waktu di DB dalam UTC (timestamptz). Jam shift, tanggal shift, hari kalender laporan, dan Riwayat unit selalu dihitung dalam zona site itu. Tampilan jam dan tanggal juga selalu memakai zona site itu (`siteTimeZone()`) dengan labelnya lewat `tzLabel()` ("WITA" atau "WIT"); tidak ada pilihan zona lain.
- Jadwal awal: Shift Siang (DS) 06:00 sampai 18:00, Shift Malam (NS) 18:00 sampai 06:00. Jam ini bisa diubah developer di layar Jam shift (lihat "Jadwal shift berversi" di bawah).
- `shift_date` untuk shift malam = tanggal saat shift dimulai. Contoh: shift malam yang mulai 5 Nov 18:00 dan selesai 6 Nov 06:00 punya shift_date 5 Nov.
- Jadwal tetap di tiap shift (lihat `data/master/site.json`): serah terima 20 menit, P2H 15 menit, safety talk 10 menit, ISHOMA 60 menit bergilir 2 grup (jendela 120 menit, versi awal mulai 11:30 siang dan 23:30 malam). Jam mulai ISHOMA ikut versi jadwal; lebar jendela dan jumlah grup tetap dari `site.json`. Target jam efektif 9,5 jam per shift.

### Jadwal shift berversi

Aturan murni di `packages/domain/src/shift.ts` dan `shift-plan.ts`, disimpan di tabel `shift_schedule`.

- **Versi**: jadwal = daftar versi urut waktu berlaku. Satu versi = jam mulai DS, jam mulai NS, jam mulai ISHOMA DS dan NS (zona site, `HH:MM`). DS berakhir saat NS mulai dan sebaliknya, jadi tidak ada jam yang kosong atau masuk dua shift. Versi awal (06:00 / 18:00, ISHOMA 11:30 / 23:30) berlaku sejak awal waktu, jadi data lama tetap dihitung dengan jam lama.
- **Shift transisi**: perubahan berlaku lewat satu shift transisi = shift berikutnya setelah shift yang sedang berjalan saat disimpan. Mulainya tetap jam lama, selesainya = batas pertama jadwal baru. Shift yang sedang berjalan tidak pernah berubah.
- Contoh 1: Sabtu 7 Nov 2026 10:00 (DS berjalan), jadwal baru DS 07:00 / NS 19:00. Shift transisi = NS Sabtu 18:00 sampai Minggu 07:00 (13 jam). Mulai Minggu 07:00 semuanya jadwal baru.
- Contoh 2: Sabtu 7 Nov 2026 22:00 (NS berjalan), jadwal sama. Shift transisi = DS Minggu 06:00 sampai 19:00 (13 jam). Mulai Minggu 19:00 jadwal baru.
- **Hari produksi** = mulai DS sampai mulai DS berikutnya, jadi di hari transisi panjangnya bisa 23 atau 25 jam. Laporan (`today`, 7 hari, 30 hari, custom) dan ringkasan harian `unit_state_daily` memakai batas ini.
- **Batasan**: jam kelipatan 15 menit; DS mulai lebih awal dari NS di hari kalender yang sama (DS tidak lewat tengah malam, NS lewat atau berakhir tepat tengah malam); tiap shift jadwal baru 8 sampai 16 jam; shift transisi 6 sampai 18 jam ("Geser jam shift maksimal 6 jam sekali ubah"); shift transisi juga tidak boleh pindah tanggal (DS transisi tidak lewat tengah malam, NS transisi berakhir di tanggal berikutnya) supaya tiap `shift_date` tetap punya tepat satu DS lalu satu NS; seluruh jendela ISHOMA harus di dalam shift-nya (ISHOMA NS lewat tengah malam, mis. 00:30, boleh).
- **Satu perubahan terjadwal**: menyimpan lagi menggantikan yang terjadwal (baris lama ditandai batal, riwayat tetap), dan yang terjadwal bisa dibatalkan selama shift transisinya belum mulai.
- **Target produksi tetap per shift**, tidak diprorata untuk shift transisi yang lebih panjang atau pendek.
- Shift transisi memakai jam ISHOMA versi lama.
- Format UI: jam `10.42` (bahasa Indonesia pakai titik untuk jam), tanggal `5 Nov 2026`, durasi `6 mnt 30 dtk` atau `6,5 mnt` di tabel. Mode Inggris: `10:42`, `6 min 30 sec`, lihat bagian 9.

### Sesi operator, HM akhir, dan timeout

Semua angka menit dan jam ada di `packages/domain/src/session.ts` (jangan hardcode di tempat lain).

- **Shift milik sesi**: login boleh mulai 60 menit sebelum shift berikutnya (`EARLY_LOGIN_MIN`). Kalau login jatuh di jendela itu, sesi dihitung ke shift yang crew-nya cocok dengan operator (shift sekarang atau shift berikutnya). Contoh: operator crew B login 17.50 dapat sesi shift malam, bukan siang.
- **HM terisi sistem, operator boleh mengganti** (meeting 11 Des, diketik lagi sejak 20 Des): `systemHm(...)` = angka terbesar dari HM terakhir sesi lain unit itu dan HM live unit (telemetri). Angka itu jadi isian awal kolom HM awal (Kirim P2H) dan HM akhir (Shift selesai, ikut juga HM awal sesi ini); operator cukup mengganti kalau HM meter beda, tidak dikirim = angka sistem. HM awal di bawah HM terakhir unit ditolak. HM akhir dicek `checkHmEnd`: tidak boleh di bawah HM awal, selisih lebih dari jam kerja + `HM_GAP_TOLERANCE_H` (1 jam) butuh konfirmasi. Sumber `operator` kalau beda dari HM sistem, selain itu `system`. Kalau sistem belum punya angka HM dan operator tidak mengisi, HM akhir kosong lalu diisi HM awal P2H operator berikutnya (`next_operator`).
- **Timeout**: sesi yang tidak ditutup operator ditutup otomatis oleh worker kalau jam simulasi sudah lewat jam selesai shift + 2 jam (`SESSION_TIMEOUT_AFTER_SHIFT_MIN`) DAN tablet tidak aktif 30 menit jam dinding (`TABLET_IDLE_MIN`). Operator yang lembur dengan tablet menyala tidak ditutup paksa sampai batas umur login (akhir shift sesudah shift sesinya + 2 jam): lewat itu tablet minta PIN lagi dan sesi lama bisa ditutup otomatis.
- **Rentang kerja sesi** (`workSeconds`, lama per status, ritase): `login_at` sampai `logout_at` untuk Shift selesai. Untuk `replaced`, `timeout`, `logout`: dipotong di terakhir tablet aktif (jam simulasi) supaya sesi yang lupa ditutup tidak dapat jam kerja tambahan.
- **Sumber sesi**: `tablet` (login operator asli) atau `sim` (operator simulasi, ditulis worker, tanpa HM, P2H lolos). Semua cek "unit dipegang operator tablet" (timeout, lencana Siap/Belum diterima, sesi yang ditutup `repaired` saat breakdown selesai, batas bawah HM) cuma memakai sesi `tablet`. Pengecualian yang disengaja: nama operator alat muat di kartu Arahan penugasan (`packages/db/src/repo/assignments.ts`) diambil dari sesi terbuka apa pun termasuk `sim`, karena yang penting buat operator truk cuma siapa yang sedang memegang alat muat.

### Kehadiran operator

Aturan murni di `packages/domain/src/attendance.ts` (dipakai layar, Excel, simulator, seed).

- **Terjadwal** = operator roster (`unit_roster`) crew shift itu (DS crew A, NS crew B) di unit aktif yang punya tablet, operator aktif: 33 per shift di bka (sejak excavator dibuang 9 Des, dulu 38; LV-01/LV-02 tanpa tablet tidak ikut).
- **Tepat waktu**: login pertama paling lambat jam mulai shift + 15 menit (`LATE_GRACE_MIN`). Login sebelum shift (jendela 60 menit `EARLY_LOGIN_MIN`) masuk shift itu dan tepat waktu.
- **Terlambat**: login pertama lewat batas, menit dibulatkan ke atas (06.15.01 jadi "+16 mnt").
- **Belum hadir** (shift masih berjalan) / **Tidak hadir** (shift sudah selesai): terjadwal tanpa login.
- **Di luar jadwal**: login di shift itu tapi tidak terjadwal. Label: cadangan crew yang sama = Pengganti, crew lain = Di luar jadwal. Terjadwal yang memakai unit lain = Pindah unit.
- Banyak sesi satu shift: satu baris, status dari login paling awal, unit dipakai, P2H, HM, dan keterangan dari sesi terakhir, durasi dijumlah.
- **Keterangan** (bukan status): Masih bekerja, Pulang {jam} (Shift selesai), Keluar {jam} (logout teknis), Ditutup otomatis (timeout), Diganti {nama} {jam} (replaced oleh operator lain), Pindah ke {unit} {jam} (ditutup login operator itu sendiri di unit lain).
- **Jeda login simulasi** (`simLoginDelayMs`): 85% login 2 sampai 15 menit sesudah shift mulai, 15% (`SIM_LATE_SHARE`) 15.01 sampai 28 menit. Tidak ada operator simulasi yang absen, jadi angka produksi demo tidak berubah.

## 3. Model waktu unit (dasar PA, UA, EU)

Setiap detik, unit pasti ada di salah satu status ini (tabel `unit_state_log`):

| Status        | Masuk hitungan           | Contoh                                                      |
| ------------- | ------------------------ | ----------------------------------------------------------- |
| `operating`   | W (jam kerja)            | Loading, Travel load, Dumping, Travel empty (manuver ikut)  |
| `delay`       | W (jam kerja)            | antri muat (D01), isi BBM (D03), idle front licin (F02)     |
| `standby`     | S                        | hujan (S01), ISHOMA (S03), nunggu perintah (S06)            |
| `breakdown`   | R (perbaikan)            | ban pecah (B01), mesin (B02)                                |
| `maintenance` | R (perbaikan)            | servis berkala (M01)                                        |
| `offline`     | tidak dihitung, ditandai | data GPS putus, nanti diisi ulang kalau buffer device masuk |

Rumus (W = operating + delay, S = standby, R = breakdown + maintenance, T = W + S + R):

- **PA** (Physical Availability) = (W + S) / T
- **UA** (Use of Availability) = W / (W + S). Standby yang jatuh di jam hujan tidak dihitung (UA = W / (W + S - S_hujan), lihat Hujan di bawah).
- **EU** (Effective Utilization) = W / T
- **EWH** (Effective Working Hours) per unit = jam `operating` saja (W tanpa delay; standby dan perbaikan memang di luar W). EWH fleet/site = jumlah EWH unit produksi: hauler (dump truck + ADT) + alat muat (excavator + wheel loader), lewat `isHauler`/`isLoader` di `packages/shared/src/domain-enums.ts`. Ritase, fleet, dispatch, MF, dan PA/UA/EU memakai dua kelompok kelas yang sama. Bukan lagi dasar produktivitas per jam fleet: itu memakai jam kerja tanpa hujan (`prodPerWorkHour`, lihat Hujan di bawah). Field `EWH` (detik) di `computeTimeModel`. Tampil di kartu Ringkasan (total + rata-rata per unit, rincian per unit) dan tab Kinerja detail unit.

Target demo: PA 90%, UA 80%, EU 72%. Tampilkan juga "Delay" terpisah karena antrian adalah hal yang paling bisa diperbaiki lewat dispatch.

### Hujan, EWH, dan produktivitas

Dispatcher (role berhak Dispatch) mencatat cuaca lewat menu cuaca di topbar (Hujan/Cerah, dengan konfirmasi), `POST /api/weather`. Tiap perubahan menutup catatan lama dan membuka yang baru di `weather_log` (jam mulai/selesai, waktu site). Jam hujan per periode = irisan catatan `hujan_*` dengan jendela periode (`rainWindows`, `rainSeconds`); catatan yang belum ditutup dihitung sampai sekarang. Rumus di `packages/domain/src/weather.ts` dan `time-model.ts`, query di `packages/db/src/repo/weather.ts` (`rainTime`):

- **Standby hujan** (`S_hujan`, field `SRain` di `computeTimeModel(s, rainStandbyS)`) = detik standby unit yang jatuh di dalam jam hujan (status `standby` apa pun alasannya), maksimal S.
- **UA** = W / (W + S - S_hujan). Hujan di luar kendali operasi, jadi standby saat hujan tidak menurunkan UA. PA, EU, dan EWH model waktu tidak berubah.
- **Jam kerja tanpa hujan** fleet (`effectiveWorkingHours`) = jam shift berjalan dikurangi jam hujan. Bukan EWH model waktu di atas.
- **Produktivitas fleet** (BCM/jam atau ton/jam, `prodPerWorkHour`) = produksi fleet shift ini / jam kerja tanpa hujan (minimal 0,1 jam).

Dipakai di: KPI shift berjalan yang dihitung worker (UA di strip KPI Site Monitor, `prodPerHour` per fleet di papan Dispatch), Ringkasan dan Laporan/export yang memakai data Ringkasan (UA gabungan, per kelas, per unit; kartu UA menulis "hujan X jam" kalau ada hujan di periode), dan tab Kinerja detail unit (UA unit itu). Jam hujan dan jam kerja tanpa hujan shift ini tampil di menu cuaca topbar. Laporan per fleet (Plan vs Actual per jam) belum memakai koreksi hujan.

### Pareto kendala dan produktivitas per jam (Ringkasan, Laporan)

Rumus di `packages/domain/src/report.ts`:

- **Pareto kendala** = jam unit per kategori: breakdown per kategori (dipotong di batas periode) + Standby/Delay per alasan (`delay_code`), tanpa S03, S04, S12, S13 (ISHOMA, ganti shift & P2H, istirahat, sholat). Antri muat/buang sudah tercatat worker sebagai Delay beralasan, jadi tidak dihitung lagi dari cycle. Urut terbesar, maks 8 batang (sisanya "Kendala lain"), garis = persen kumulatif dari total.
- **Batang grafik per jam** (`chartSlots`) = jam ke-n sejak awal hari produksi, bukan jam dinding, jadi benar juga untuk shift yang mulai di menit :15/:30/:45. Dikenali dari urutannya karena hari ganti jadwal (25 jam) mengulang satu label jam. BBM per jam tetap per jam penuh, jadi di batas seperti itu bisa bergeser maksimal 1 jam.
- **Plan per jam fleet** = `fleet.calibration.productivity_per_hour` (angka perencanaan Setting fleet, sudah memasukkan JOB_EFF 0,83).
- **Actual per jam ke-i shift** = volume ritase fleet yang dump di jam ke-i shift / jumlah shift (kode sama, mulai di periode) yang jam ke-i-nya sudah selesai. Jam yang sedang berjalan tidak dihitung. Kolom jam ikut shift terakhir di periode.
- **Kunci kendala** tiap batang pareto: `bd:<kode kategori breakdown>` atau `dc:<kode delay>` ("Kendala lain" tanpa kunci). Dipakai tindakan perbaikan.
- **Peningkatan** tindakan perbaikan (`improvement` di `report.ts`): baseline = jam kendala di periode Ringkasan saat tindakan dibuat (`baseline_hours` dalam `baseline_window_h` jam). Sesudah = jam kendala yang sama dari tindakan dibuat sampai sekarang (atau sampai ditandai selesai). Dibandingkan per 24 jam karena panjang jendelanya beda: `sebelum = baseline / jendela x 24`, `sesudah = jam sesudah / jendela sesudah x 24`, delta = (sesudah - sebelum) / sebelum. Turun = membaik. Jendela sesudah di bawah 1 jam = belum ada angka.
- **Problem productivity fleet** = alasan Standby/Delay dengan jam terbanyak di unit fleet itu (truk ikut fleet tempat ritasenya paling banyak di periode, excavator ikut fleet yang paling banyak dia muat di periode, kalau tidak memuat apa pun fleet aktifnya; aturan yang sama dipakai BBM per fleet, jadi excavator pengganti tidak terhitung dobel; bagian excavator tidak terpakai sejak 9 Des karena excavator bukan unit).

### Jenis hauling (tab Internal dan External di Ringkasan)

Material yang sama bisa diangkut dua kali: internal dari front ke stockpile, external dari stockpile itu ke luar tambang. Jenisnya ditentukan area dumping (`haul_type`), bukan fleet atau front.

- **Ritase dan produksi** ikut area dumping ritase itu (`cycle.dump_geofence_id`).
- **Jam dan BBM** (PA, UA, EWH, fuel ratio, pareto, distribusi waktu) tidak bisa dipecah per ritase, jadi satu truk dalam satu shift masuk utuh ke satu jenis: jenis yang ritasenya paling banyak di shift itu, seri = ritase terakhir. Truk tanpa ritase terklasifikasi di shift itu ikut area dumping tujuan fleet-nya di shift itu (tujuan dibaca dari setelan fleet sekarang, jadi mengubah tujuan fleet ikut menggeser shift lama yang tanpa ritase). Truk rusak yang dikeluarkan dari fleet karena diganti tetap ikut fleet terakhirnya sampai masuk fleet lagi. Alat muat ikut ritase yang dia muat. Unit tanpa ritase dan tanpa fleet cuma ada di tab Semua. Akibatnya truk yang pindah jenis di tengah shift bisa sedikit menggeser fuel ratio kedua tab. Tab Semua menghitung fuel ratio dari BBM truk yang terdaftar di fleet (sama dengan halaman Fuel), jadi truk yang membawa ritase tanpa terdaftar di fleet, seperti di riwayat contoh MBMA, membuat angkanya lebih rendah daripada kedua tab.
- **Semua** = total diangkut (internal + external + belum terklasifikasi). Bukan produksi tambang, karena tonase yang diangkut external umumnya sudah terhitung di internal.
- **Belum terklasifikasi** = ritase ke area dumping tanpa `haul_type`. Jumlahnya selalu ditulis, tidak pernah dibuang diam-diam.

### Plan hauling bulanan

Rumus di `packages/domain/src/haul-plan.ts`, data dari Excel klien (tabel `haul_plan`), ton, internal dan external terpisah:

- **Plan harian** = plan bulan / jumlah hari di bulan itu. **Plan per jam** = plan harian / 24.
- **Plan sampai sekarang** = plan harian x hari produksi yang sudah lewat. Hari produksi berjalan dihitung sebagian (18:00 di hari 06:00 sampai 06:00 = 0,5 hari). Bulan ikut `shift_date`: 1 Januari 03:00 masih Desember.
- **Plan untuk satu rentang** = plan sampai akhir rentang dikurangi plan sampai awal rentang, dijumlah per bulan yang tersentuh (`haulPlanBetween`). Satu bulan saja belum punya plan = tidak ada pembanding, bukan plan yang kekecilan. Dipakai sebagai target di tab Internal dan External, cuma kalau jenis itu mengangkut tepat satu material ton di periode itu (plan tidak menyebut material).
- **Capaian** = aktual / plan, **selisih** = aktual - plan. Aktual bulanan = `reported_ton` dari Excel klien, bukan ritase FMS. Belum ada aktual = tidak dihitung.

### Urutan status operator tablet

Unit yang dipegang operator tablet tidak pernah jalan atau ganti status sendiri; statusnya mengikuti langkah operator dan perintah yang diterima (aturan murni di `packages/domain/src/assignment.ts`):

| Langkah                                                            | Status                                                                                               |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| Login tablet                                                       | Standby S04 "Ganti shift & P2H", truk berhenti                                                       |
| P2H lolos                                                          | Standby S06 "Menunggu perintah" (siap)                                                               |
| Form Bugar selamat (setelah P2H lolos)                             | tetap Standby S06; jawaban berisiko = alert saja                                                     |
| P2H ada X                                                          | Breakdown (B09 Lainnya)                                                                              |
| Mulai kerja di kartu Arahan penugasan                              | Operasi                                                                                              |
| Terima pindah fleet (ke fleet), ikuti rute, ke titik, lanjut kerja | Operasi                                                                                              |
| Terima standby                                                     | Standby kode perintah (default S06)                                                                  |
| Terima pindah ke tanpa fleet, ke workshop, isi BBM                 | tidak berubah                                                                                        |
| Tiba di tujuan ke titik / ikuti rute (<= 30 m dan <= 5 km/jam)     | Standby S06, perintah selesai (sumber `auto`)                                                        |
| Breakdown selesai, ada sesi tablet                                 | sesi ditutup `repaired`, Standby S14 "Standby due to Ready"; operator login + P2H dari awal (11 Nov) |
| Breakdown selesai, unit ditahan tanpa operator                     | Standby S14 "Standby due to Ready" (unit siap, menunggu operator)                                    |
| Breakdown selesai, unit tanpa tablet                               | Operasi                                                                                              |

**HM breakdown** (otomatis, 11 Nov): `hm_at_report` = HM telemetri saat lapor, `hm_at_resolve` = HM saat selesai, `engine_seconds` = detik mesin hidup selama breakdown terbuka (selang telemetri berturut dengan ignition hidup, selang lebih dari 30 detik atau data telat dianggap 0, `engineSecondsBetween` di `packages/domain/src/time-model.ts`).

Waktu S04, S06, dan S14 tetap dihitung standby (memang waktu menunggu). Penugasan dihitung "diterima" per sesi operator: jam terima tidak lebih awal dari login sesi itu.

## 4. Ritase dan cycle time (tanpa checker)

Ritase dihitung otomatis dari geofence + kecepatan. Ini jawaban buat "gimana ngitung ritase tanpa checker".

Fase satu siklus truk:

```
Queue loading -> Loading -> Travel load -> Queue dump -> Dumping -> Travel empty -> (Queue loading ...)
```

### Aturan 2 kotak (berlaku mulai 13 Nov 2026)

Berlaku mulai 13 Nov 2026 (migration `20261113100000_paired_geofence.sql`). Ritase sebelumnya dihitung dengan aturan lama dan tidak dihitung ulang.

Tiap area kerja punya dua kotak: **W** = area kerja (front merah `loading`, Processor ungu `dumping`) dan **D** = kotak kuning `destination` di jalan masuk (ID `GF-DS-` + ekor ID area kerja, dibuat otomatis dari jalan yang memotong batas area).

| Kejadian                                                   | Truk kosong, sisi front      | Truk bermuatan, sisi processor |
| ---------------------------------------------------------- | ---------------------------- | ------------------------------ |
| masuk D                                                    | `queue_load` (Queue loading) | `queue_dump` (Queue dump)      |
| masuk W                                                    | `loading`                    | `dumping`                      |
| diam di W >= 60 dtk (front) / 25 dtk (processor), keluar W | jadi bermuatan               | jadi kosong, **1 rit dicatat** |
| keluar W lewat D, lalu keluar D                            | `hauling` (Travel load)      | `returning` (Travel empty)     |

- Arti waktu: `queue_load_at` = masuk D front, `load_start_at` = masuk W front, `load_end_at` = keluar W front, `dump_arrive_at` = masuk D processor, `dump_start_at` = masuk W processor, `dump_end_at` = keluar W processor, `cycle_end_at` = masuk D front berikutnya.
- Diam dihitung di mana pun di dalam W (berhenti = < 3 km/jam); tidak perlu dekat excavator atau titik buang. Excavator baru dihitung "loading" kalau truk diam di sampingnya (supaya excavator nganggur tetap terlihat; tidak terpakai sejak 9 Des karena excavator bukan unit).
- D front cuma berlaku untuk truk kosong, D processor cuma untuk truk bermuatan.
- **Fleet lain**: D dan W cuma dihitung kalau area itu target fleet truk (Setting fleet: area front / area buang) **atau** truk berhenti di dalamnya minimal 20 detik berturut-turut (berhenti sebentar memberi jalan tidak dihitung). Truk yang lewat kotak fleet lain tanpa berhenti tetap Travel, siklusnya tidak ditutup. Di Processor fleet lain (jalan tembus), buang tetap butuh titik buang.
- **Truk menunggu di dalam area front = Loading** (jawaban Abel Q3). Cuma kotak kuning yang dihitung antri. Akibatnya dibanding data lama: `load_s` naik, `queue_load_s` turun.
- Buang tanpa muat (truk kosong di W processor) dan muat ulang saat bermuatan tetap butuh titik buang / excavator, sama dengan aturan lama.
- **Cadangan**: area kerja tanpa D (belum ada jalan memotong, atau D/areanya nonaktif) memakai aturan lama di bawah apa adanya.

### Aturan lama (area tanpa kotak antrian, dan ritase sebelum 13 Nov 2026)

Angka di `site.json > rules`:

1. Truk masuk geofence `loading` dan berhenti (speed < 3 km/jam) di radius 160 m dari excavator saat excavator lagi memuat truk lain: **antri muat**.
2. Truk diam di dalam geofence loading minimal 60 detik dekat excavator: **muat**. Muat selesai saat truk keluar geofence loading.
3. Setelah muat, truk masuk geofence `dumping` yang materialnya cocok dan diam minimal 25 detik: **buang**. Satu ritase dicatat saat truk keluar geofence dumping.
4. Siklus ditutup saat truk tiba lagi di geofence loading mana pun (`cycle_end_at`).

Sejak 9 Des 2026 (excavator bukan unit, fleet dikunci front): "dekat excavator" berarti berhenti di dalam area front, dan radius antrian 160 m diukur dari area front terdekat (`rules.queue`, `nearestLoaderZone` di `packages/domain/src/interpreter.ts`).

Untuk kedua aturan: ritase ditandai `suspect` kalau muat tanpa buang, buang tanpa muat, dwell terlalu singkat, atau siklus > 120 menit. Ritase suspect tidak masuk total produksi, tapi tetap kelihatan di laporan supaya bisa dicek.

**Koreksi control room** (Cutover shift, 25 Des 2026):
- Yang dihitung di semua angka = `status <> 'suspect'`, jadi `valid` dan `manual` (ditambah atau dikoreksi orang).
- Ritase yang dibatalkan = `suspect` dengan alasan `voided`: tidak dihitung, tidak dihapus.
- Ritase yang datang telat ke shift yang sudah ditutup = `suspect` dengan alasan `shift_closed`. Yang jatuh dalam 2 menit dari ritase tambahan control room = `suspect` dengan alasan `duplicate`.
- Koreksi HM dari panel unit menyimpan selisihnya di `unit.hm_offset`, ditambahkan ke setiap HM dari alat sesudahnya. HM sesi yang dicatat sebelum koreksi terakhir (`unit.hm_set_at`) tidak lagi jadi batas bawah HM unit, gantinya angka koreksi itu (`unit.hm_set`).
- Operator unit simulasi yang dipilih control room menggantikan operator roster, cuma di shift itu.

**Keluar area buang masih bermuatan** (C-2, kedua aturan): truk bermuatan yang sudah mulai buang (W processor target fleet, atau titik buang di processor fleet lain / jalur lama) lalu keluar sebelum dwell buang 25 detik tidak mencatat ritase dan tetap bermuatan. `CycleTracker` mengeluarkan event `leftLoaded` (`{ dumpGeofenceId, dumpStartAt, exitedAt, dwellS }`); worker membuat alert `left_dump_loaded` (warning, dispatcher). Truk kosong dan truk yang cuma lewat processor fleet lain tanpa ke titik buang tidak memicu event. Kalau truk itu kemudian dimuat lagi tanpa buang, ritasenya tetap jadi suspect `load_without_dump`.

Payload per ritase:
- HD785-7 dan HD465-7R: dari payload meter OEM (Komatsu PLM), `payload_source = plm`.
- Volvo FMX (batubara): dari timbangan ROM, `payload_source = weighbridge`.
- Kalau tidak ada keduanya: nilai nominal model, `payload_source = nominal`. Nominal diambil dari tabel `model_payload` per model per material; kalau pasangan itu belum diisi, dipakai payload pertama model itu (`nominalPayload` di `packages/domain`), jadi produksi dan MF tidak jadi 0.

Penanda bermuatan live (`ld` di event `units`, ikon truk di peta, F-7): kalau sampel telemetri membawa `payload`, bermuatan = payload >= 1 (di bawahnya dianggap sisa material / drift sensor); kalau tidak ada `payload`, ikut aturan geofence di atas. Ritase dan durasinya tetap dihitung dari geofence.

Durasi yang disimpan per ritase: antri muat, muat, angkut, antri buang, buang, kembali, total (detik).

**Profil nikel (wbn).** Material WASTE, QUARRY, TOPSOIL (waste) dan ore LIM, LAM, SAP (product), semua dalam ton (sejak 3 Des 2026; waste boleh BCM atau ton, WMT khusus product). Urutan di profil menentukan `sort` dan 3 kotak KPI Site Monitor: WASTE, LIM, SAP, TOPSOIL, QUARRY, LAM (berlaku setelah seed ulang). Faktor ton ke BCM (`density_t_per_bcm`): WASTE dan QUARRY 2,11; LIM 1,64; LAM 1,64 (kepanjangan LAM belum diketahui, diasumsikan sama dengan LIM); SAP 1,86; TOPSOIL 1,4. Faktor dihitung balik dari sheet Outlook estimasi revenue klien, ada di `data/profiles/wbn/commodity-profiles.json`. Payload nominal semua hauler 35 ton per rit, jadi produksi = ritase x 35 t (histori impor juga; kolom Ton WBN klien 32,5 t/rit cuma disimpan di `meta.ton_wbn`). Stripping ratio ton/ton, fuel ratio L/ton. Kelas hauler = `dump_truck` + `adt`, alat muat = `excavator` + `wheel_loader` (`HAULER_CLASSES`, `LOADER_CLASSES` di `packages/shared`).

## 5. Match factor dan saran dispatch

```
MF = (jumlah truk x waktu muat per truk) / cycle time truk tanpa antri (satu front per fleet)
```

- MF sekitar 1,0 (0,85 sampai 1,15): seimbang.
- MF > 1,15: kelebihan truk, truk antri. Perkiraan antri per rit = jumlah truk x waktu muat - cycle time.
- MF < 0,85: kekurangan truk, excavator nunggu (hang).

Produktivitas per jam (dipakai buat saran dispatch, JOB_EFF = 0,83):
- Kalau MF >= 1 (excavator jadi batas): `60 / waktu_muat x payload x 0,83`
- Kalau MF < 1 (truk jadi batas): `jumlah_truk x 60 / CT x payload x 0,83`

Saran dispatch dibuat kalau ada satu fleet MF > 1,15 dan fleet lain MF < 0,85 dengan kelas truk yang cocok. Sistem coba pindahkan 1 sampai 3 truk, pilih kombinasi dengan kenaikan produksi total paling besar, dan tampilkan angka sebelum/sesudah.
Angka kalibrasi dari peta (lihat `data/master/fleets.json > calibration`):

| Fleet          | Truk            | Jarak angkut | Muat    | CT tanpa antri | MF   | Produksi/jam | Fuel ratio  |
| -------------- | --------------- | ------------ | ------- | -------------- | ---- | ------------ | ----------- |
| F1 Fleet EX-01 | 7 x HD785       | 3,33 km      | 3,1 mnt | 23,2 mnt       | 0,93 | ~601 BCM     | ~0,78 L/BCM |
| F2 Fleet EX-02 | 9 x HD465       | 2,34 km      | 2,8 mnt | 18,7 mnt       | 1,36 | ~422 BCM     | ~0,92 L/BCM |
| F3 Fleet EX-03 | 4 x FMX         | 4,96 km      | 4,0 mnt | 28,6 mnt       | 0,57 | ~209 ton     | ~0,59 L/ton |
| F4 Fleet EX-04 | 4 x HD465       | 3,94 km      | 2,8 mnt | 24,2 mnt       | 0,47 | ~197 BCM     | ~0,98 L/BCM |
| F5 Fleet EX-05 | 0 (belum aktif) | 3,59 km      | 4,0 mnt | 23,4 mnt       | 0    | 0            |             |

Kode EX di nama fleet cuma nama: excavator (dulu PC2000, PC1250, PC850) tidak jadi unit sejak 9 Des. Kolom Muat = `props.load_min` area front. Kolom Fuel ratio = angka lama `fleets.json` yang masih memasukkan BBM excavator (tes `fleet-plan.test.ts` sengaja tidak membandingkannya).

Cerita demo yang sengaja dibangun: F2 kelebihan truk (antri ~6,8 mnt per rit), F4 kekurangan truk. Saran sistem: pindahkan DT-208 dan DT-209 dari F2 ke F4. Hasil: F2 MF 1,06 (antri ~1,1 mnt), F4 MF 0,70, total naik **~99 BCM/jam (~940 BCM per shift)**. Angka ini ada di `data/master/demo-scenarios.json > SCN-05.expected`. Kalau DT-204 masih breakdown saat saran dihitung, saran jadi cuma DT-209 (lihat "Unit breakdown di MF" di bawah).

### Angka perencanaan fleet (Setting fleet)

Dihitung otomatis dari rute graf jalan (`packages/domain/src/fleet-plan.ts`, port 1:1 `tools/master/generate_master.py`; tes memastikan F1 sampai F4 sama dengan `fleets.json` setelah pembulatan):

- Kecepatan rencana per ruas = `min(kecepatan truk di grade itu, batas speed ruas) x 0,86`. Kecepatan di tanjakan > 1,5%: interpolasi datar ke `up8` (grade dibatasi 10%); turunan < -1,5%: `min(datar, down_max)`; minimal 8 km/jam. Grade dibalik untuk ruas arah `reverse`.
- Waktu muat = `props.load_min` area front (menit, diisi di Site Editor; kosong = 3,5 `DEFAULT_LOAD_MIN`), waktu buang = `(dump_s + 25) / 60`, CT tanpa antri = muat + angkut bermuatan + buang + kembali kosong.
- MF, produktivitas, antri: rumus di atas. Hang = `max(0, CT - truk x waktu muat)`. Per shift = produktivitas x 9,5 jam. Ritase per truk = produktivitas / payload / truk x 9,5. BBM per jam = `truk x working_lph truk` (excavator tidak dipantau, Setting fleet memberi suku alat muat `fleetPlanFigures` nilai 0); fuel ratio kosong kalau produktivitas 0.
- Model truk = model terbanyak di antara truk fleet (seri: kode terkecil). Tanpa truk: model pertama (urut kode) yang punya payload material itu. Fleet model campur memakai model dominan untuk semua truk.
- Rute dan kalibrasi disimpan cuma saat titik muat (front), titik buang, atau simpul hentinya berubah (juga rute yang lewat ruas nonaktif); waktu muat front yang diubah di Site Editor menghitung ulang kalibrasi tanpa mengubah rute. Jumlah truk di angka tersimpan = truk saat itu, papan dispatch menghitung ulang MF dengan truk sebenarnya.

### Cari pengganti (kandidat)

- Kandidat = hauler (dump truck/ADT) yang punya payload material fleet target dan tidak breakdown/offline/maintenance (cek model di `passes` excavator cuma untuk fleet lama yang masih punya excavator). Truk rusak sendiri dan truk di fleet target dilewati.
- Urutan: truk tanpa fleet (standby) dulu, urut perkiraan tiba lalu kode; lalu truk dari fleet lain, urut MF fleet asal tertinggi, lalu tiba, lalu kode. Dampak ke fleet asal: MF sekarang jadi MF dengan satu truk lebih sedikit, ditandai kurang truk kalau di bawah 1.
- Konteks panel: MF fleet target tanpa truk rusak (`enough` kalau >= 1). MF selalu `matchFactor` dengan angka kalibrasi fleet. Perkiraan tiba = waktu tempuh kosong dari simpul jalan terdekat posisi live ke simpul muat fleet target (rumus kecepatan rencana di atas).
- MF fleet target dan fleet asal dihitung tanpa truk lain yang sedang Breakdown/Maintenance (aturan di bawah).

### Unit breakdown di MF dan saran dispatch (8 Nov 2026)

- Truk berstatus **Breakdown** atau **Maintenance** tidak dihitung di MF, antri, produktivitas perkiraan, dan saran dispatch (`splitWorkingTrucks`, `packages/domain/src/match-factor.ts`). Offline tetap dihitung (sinyal hilang, unit biasanya masih kerja). Truknya tetap tercantum di fleet (`FleetLive.outTrucks`) dan tidak pernah disarankan pindah.
- Excavator Breakdown/Maintenance: MF fleetnya 0 (fleet tidak memuat) dan fleet itu tidak ikut saran dispatch. Tidak terpakai sejak 9 Des: fleet tidak punya unit excavator, jadi front selalu dianggap siap.
- SCN-05 dengan DT-204 masih rusak (SCN-01 belum selesai): F2 dihitung 8 truk (MF 1,20, antri ~3,7 mnt), saran cuma **DT-209** ke F4: F2 MF 1,05 (antri ~0,9), F4 MF 0,58, naik **~49 BCM/jam (~469 BCM per shift)**. Tanpa truk rusak tetap DT-208 + DT-209 (+99).

### Cari pengganti excavator

Tidak terpakai sejak 9 Des: kodenya masih ada, tapi data sekarang tidak punya unit excavator atau wheel loader, jadi tidak bisa dipicu.

- Kandidat = alat muat (excavator/wheel loader) aktif yang `passes`-nya memuat **semua** model truk di fleet itu, tidak Breakdown/Maintenance/Offline. Excavator bebas (tidak memuat fleet aktif) dulu, lalu dari fleet lain (truk fleet asal paling sedikit dulu, lalu kode). Dampak fleet asal: berhenti, truknya jadi tanpa fleet.
- Selama diganti, rute dan titik muat/buang tetap; kalibrasi dihitung ulang dengan waktu muat excavator pengganti (`loaderSwapCalibration`): waktu muat = `(passes x cycle_s + 35) / 60`, CT = CT tersimpan - waktu muat lama + waktu muat baru. Contoh F2 dengan EX-05 (PC850, 6 pass HD465, 26 dtk): waktu muat 3,2 mnt, CT 19,1 mnt, MF 9 truk 1,50. Kembalikan memulihkan kalibrasi lama persis.

## 6. BBM (tanpa ngebolongin tangki)

Sensor yang diasumsikan: **flow meter diferensial** di jalur BBM masuk mesin dan jalur balik ke tangki (tidak menyentuh tangki, garansi aman). Alternatif lain yang bisa disebut di pitching: baca fuel rate dari ECU lewat CAN bus (J1939). Untuk Level BBM di panel unit diasumsikan juga sensor level tangki (fuel sender) yang terpasang di tangki; sensor ini terpisah dan opsional, bukan dasar hitungan fuel rate. Kalau klien tidak mau ada sensor di tangki, Level BBM tampil `-` dan hitungan lain tidak terpengaruh.

- Aliran masuk `fuel_in_lph` dan aliran balik `fuel_out_lph` dibaca tiap 10 detik.
- BBM yang benar-benar terbakar = masuk - balik. Totalizer kumulatif `fuel_total_l` disimpan di telemetri.
- **Fuel rate** (L/jam) = BBM terbakar / jam mesin hidup.
- **Fuel ratio** = total BBM fleet (truk saja, excavator tidak dipantau sejak 9 Des) / produksi pada periode yang sama.
- BBM per shift memakai bucket per jam penuh (`fuel_hourly`): satu bucket masuk ke shift tempat `hour_start`-nya jatuh, jadi batas shift di menit :15/:30/:45 bisa menggeser BBM maksimal 1 jam ke shift sebelah. Loader cuma dihitung dari fleet aktif yang masih punya `loader_unit_id` (fleet sejak 9 Des tidak punya).
- **Idle**: mesin hidup, speed < 1 km/jam, di luar area muat/buang/fasilitas, lebih dari 5 menit. Fuel selama idle dicatat sebagai "Fuel idle".

Deteksi anomali (alert `fuel_anomaly`):

1. **Deviasi dari standar**: fuel rate aktual vs standar model untuk aktivitas yang sama, beda > 15%.
2. **Rekonsiliasi isi ulang**: liter diisi (dari fuelman/fuel station) vs liter terbakar menurut flow meter sejak isi sebelumnya. Selisih > 5% ditandai. Rumus: `(liter_isi - liter_terbakar) / liter_isi x 100%`. Contoh SCN-03: isi 640 L, terbakar 520 L, selisih 18,8%.
3. **Sensor janggal**: aliran balik >= 98% dari aliran masuk saat mesin jelas bekerja (indikasi sensor dimanipulasi).

Angka standar per model ada di `equipment-models.json > fuel` (working_lph, idle_lph, return_ratio). Contoh HD785-7: kerja ~52 L/jam, idle ~11 L/jam, aliran balik ~55% dari aliran masuk.

**Level BBM** (panel unit): persen = bacaan sensor level yang sudah dihaluskan worker / `tank_l` model; di bawah 25% (`FUEL_LOW_PCT`, sama dengan pemicu isi ulang simulator) ditandai Rendah. Angka ini cuma tampilan, tidak dipakai untuk fuel rate, rekonsiliasi, atau alert.

## 7. Kecepatan dan overspeed

Batas kecepatan diambil dari yang paling ketat di posisi unit:
1. Geofence `speed_zone`, `loading`, `dumping`, `facility` yang punya `speed_limit_kmh`.
2. Kalau tidak ada, batas jalan di ruas `road_segment` aktif terdekat (ruas nonaktif diabaikan, jalan baru dari Site Editor langsung dipakai tanpa restart; HR 40, jalan lingkar pit 30, ramp disposal 25, ramp pit 20, akses fasilitas 20 sampai 30 km/jam).

Batas jalan = **rambu batas speed** (S5, `road_point` jenis `speed_limit`) yang berlaku di posisi itu, kalau tidak ada baru `speed_limit_kmh` ruas. Rambu **menggantikan** batas ruas (rambu 40 di ruas 30 = 40). Rambu berlaku dari titiknya sampai ujung ruas (tidak menyeberang simpang), searah `direction` rambu: `forward` = dari `from_node` ke `to_node`, `reverse` = sebaliknya, `both` = dua arah, masing-masing mulai dari titik rambu. Dua rambu di ruas yang sama: rambu terakhir yang sudah dilewati menang. Arah unit di worker dari `headingDeg` telemetri dibanding arah potongan ruas terdekat (beda <= 90 derajat = searah); tanpa heading cuma batas ruas. Batas akhir tetap yang paling ketat antara batas jalan dan geofence di atas. `limitRef` event overspeed = ID rambu (`RS-0001`) kalau rambu yang dipakai. Rumus: `packages/domain/src/road-signs.ts` (`signLimit`), dipakai worker dan simulator.

Aturan (`site.json > rules.overspeed`):
- Peringatan di tablet langsung saat speed > batas (tanpa toleransi), supaya operator sempat ngerem.
- **Kejadian overspeed** tercatat kalau speed > batas + 3 km/jam selama minimal 5 detik.
- Tingkat: ringan (lebih <= 10 km/jam), sedang (10 sampai 20), berat (> 20).
- Notif ke role Safety dan Dispatcher. Event menyimpan titik speed tertinggi, jalur, durasi, operator, dan snapshot dashcam.
- Skor safety operator (0 sampai 100) = 100 - (3 x ringan + 8 x sedang + 20 x berat) per 100 jam kerja, minimal 0. Tampilkan sebagai indikator, bukan penilaian resmi.

## 8. Label lokasi

Setiap kejadian (breakdown, overspeed, alert) wajib punya label lokasi yang manusiawi:
- Di HR-01: linear referencing ke garis HR-01, contoh "HR-01 KM 5,0 (dekat Mulut Pit Utara Barat)". Garis HR-01 disusun dari rantai ruas lewat simpul (`chainRoad`), jadi tetap benar walau ruas dipecah di Site Editor.
- Di jalan lain: "HR-02, 600 m dari Simpang Tengah".
- Di dalam geofence: pakai nama geofence, contoh "Area Front EX-02".
- Fallback: nama node terdekat + jarak.

Fungsi ini satu (`createLocator(geo).describe()`, `packages/domain/src/location.ts`) di `packages/domain`, dipakai worker, web, dan tablet.

## 9. Format angka (default id-ID, ada mode Inggris)

- Ribuan pakai titik, desimal pakai koma: `12.500 BCM`, `0,78 L/BCM`, `KM 5,2`. Mode Inggris (cookie `fms_lang=en`): `12,500 BCM`, `0.78 L/BCM`, `KM 5.2`.
- Pengecualian: input dan petunjuk HM awal di tablet satu standar di semua bahasa, tanpa pemisah ribuan, desimal koma, maks 1 angka di belakang koma (`15780,2`). Pakai `parseHm` dan `fmtHmInput` di `packages/domain/src/format.ts`.
- Satuan selalu tampil: BCM, ton, L, L/jam, km/jam, mnt. Mode Inggris lewat `localUnit`: km/jam jadi km/h, mnt jadi min, dtk jadi sec, rit jadi trip.
- Persen tanpa desimal di kartu KPI (`92%`), 1 desimal di tabel (`91,6%`).
- Pakai helper `packages/domain/src/format.ts` (`fmtNumber`, `fmtQty`, `fmtTime`, dll), jangan format manual dan jangan panggil `Intl.NumberFormat` langsung. Jam live dan waktu kejadian pakai `fmtTimeSec`/`fmtDateTimeSec` (sampai detik); `fmtTime` (jam:menit) untuk jadwal shift, laporan, sumbu grafik, dan kehadiran.

## 10. Angka realistis (biar Mas Yosa nggak ngerasa aneh)

- Kecepatan truk: isi datar 32 sampai 38 km/jam, isi nanjak 8% 12 sampai 15 km/jam, kosong datar 42 sampai 50 km/jam, tapi tetap dibatasi rambu.
- Waktu muat HD785 oleh PC2000: 5 pass, sekitar 3 menit. HD465 oleh PC1250: 5 pass, sekitar 2,8 menit.
- Ritase per truk per shift: 16 sampai 24 rit.
- Breakdown truk: rata-rata tiap ~120 jam kerja (MTBF), perbaikan ban 45 sampai 110 menit.
- Hujan di Kaltim sering sore hari, 1 sampai 2 jam per hari di musim hujan (Okt sampai Mar).
- Stripping ratio demo sekitar 6 (rencana 6,25).

## 11. Hauling per kelompok (internal/eksternal)

Permintaan klien MBMA (24 Des 2026). Berlaku di site yang fleet atau unitnya punya `haul_group`; site lain (bka, wbn) tidak punya tab kelompok. Tab ada di Ringkasan (KPI shift), Performance, Produksi & Ritase, Fuel, dan Laporan; export Excel ikut tab yang dibuka. Overspeed dan P2H tidak dibagi.

- **Produksi dan ritase** ikut kelompok **fleet** ritase itu, bukan label truknya: di data klien 41% ritase internal dibawa truk berlabel eksternal. Ritase tanpa fleet ikut kelompok unitnya.
- **Waktu unit dan BBM** satu truk dibagi menurut jarak angkutnya di tiap kelompok selama periode (30 km internal + 10 km eksternal = 75% / 25%). Truk tanpa ritase ikut kelompok fleet yang sedang ditugaskan, lalu kelompok di Master Data. Jumlah kedua kelompok selalu sama dengan total.
- **Unit running / breakdown / standby** = rata-rata jumlah truk selama periode: jam unit di status itu dibagi panjang periode. Running = operasi + delay.
- **Fuel ratio** = liter truk hauling / (ton x jarak bermuatan dalam km), satuan **L/ton km**, sama dengan file klien. Halaman Performance, Fuel, dan Laporan Fuel memakai satuan dan plan yang sama; di site tanpa kelompok hauling tetap liter per ton/BCM vs `site.json`.
- **Plan** diisi per bulan per kelompok (import Excel). Plan hari = plan bulan / jumlah hari. Plan jam = plan hari / jam kerja; satu jam di tengah jendela ISHOMA tiap shift plannya nol (default jam 12 dan 00). Bulan tanpa plan = capaian kosong, tidak ditebak.
- Hari berjalan: persen capaian dibandingkan dengan plan **sampai saat ini**, plan penuh ditulis terpisah.
- Kolom `Plan PA` dan `Plan UA` di file klien berisi **jumlah unit**, bukan persen (Plan UA x Plan EWH / Unit = Plan EWH di semua bulan). Disimpan, tapi target PA/UA persen di layar tetap dari `site.json`.
