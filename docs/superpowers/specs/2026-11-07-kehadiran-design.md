# Rancangan: Kehadiran operator (absen)

Tanggal: 7 Nov 2026. Branch: `feat/flow-v2-next`. Dibuat malam hari saat Abel tidur ("eksekusi sisanya semua, proper, best practice, user friendly"). Keputusan yang bukan dari Abel ditandai (keputusan Claude).

Bergantung pada: Shift selesai (sesi operator dengan `end_reason`, `summary`, `shiftForLogin`), Hak akses (kunci baru), Jam shift (jam mulai shift dari jadwal).

## Kenapa

Flowchart v2 dimulai dari "absen". Login tablet (nama + PIN) sudah tercatat di `operator_session`, tapi control room tidak punya daftar hadir / belum hadir / terlambat per shift dan crew, tidak ada laporan absen, login tidak dicek terhadap jadwal crew, dan operator yang login tidak sampai live ke control room (cuma di snapshot SSE awal). Simulator dan seed tidak membuat sesi, jadi di demo hampir semua operator akan tampil belum hadir.

## Tujuan

1. Layar Kehadiran per tanggal + shift: siapa terjadwal, hadir tepat waktu, terlambat, belum hadir, tidak hadir, sudah pulang, pengganti.
2. Rincian per operator: unit, jam masuk/pulang, P2H, HM, durasi kerja, ringkasan shift.
3. Login tablet memberi tahu kalau operator di luar jadwal crew-nya.
4. Operator yang login/pulang langsung terlihat di control room (Kehadiran, detail unit, kartu Dispatch).
5. Data demo terasa nyata: operator simulasi ikut "absen" saat shift mulai, histori 30 hari punya data kehadiran.

## Bukan bagian langkah ini

- Mengatur jadwal/roster operator dari layar (roster tetap dari `unit_roster`).
- Cuti, izin, sakit (alasan tidak hadir). Dicatat sebagai pengembangan berikutnya.
- Integrasi mesin absen fisik.

## Anti-goal

- Angka produksi demo berubah karena operator simulasi tidak hadir (kalibrasi `make sim-check` harus tetap).
- Sesi simulasi mengganggu alur tablet asli (login operator asli harus tetap bisa mengambil alih unit).
- Status kehadiran berbeda antara layar dan Excel.

## Perilaku

### Aturan status (keputusan Claude)

Operator terjadwal = operator di `unit_roster` untuk crew shift itu (DS crew A, NS crew B).

| Status         | Aturan                                                                                                      |
| -------------- | ----------------------------------------------------------------------------------------------------------- |
| Tepat waktu    | login pertama di shift itu paling lambat jam mulai shift + 15 menit                                         |
| Terlambat      | login pertama lebih dari jam mulai + 15 menit (tampil "+23 mnt")                                            |
| Belum hadir    | belum login dan shift masih berjalan                                                                        |
| Tidak hadir    | belum login dan shift sudah selesai                                                                         |
| Di luar jadwal | login di shift itu tapi tidak terjadwal (crew lain atau cadangan), tampil terpisah dengan unit yang dipakai |

- Batas 15 menit = konstanta bernama di `packages/domain` (nanti bisa pindah ke Pengaturan).
- "Pulang" bukan status terpisah, tapi keterangan tambahan: "Pulang 18:05" (sesi ditutup Shift selesai), "Diganti {nama} 19:20" (replaced; jam lewat `fmtTime`, jadi di bahasa Indonesia tampil "18.05" dan "19.20"), "Ditutup otomatis" (timeout), "Masih bekerja".
- Login sebelum shift mulai (maks 60 menit, aturan `shiftForLogin` Shift selesai) masuk ke shift itu dan tepat waktu.

### Layar Kehadiran (`/attendance`)

- Menu "Kehadiran" di grup Monitoring, kunci akses baru `attendance`. Default: dispatcher, safety, manager, admin, developer (full). (keputusan Claude)
- Atas: pemilih tanggal + shift (default shift berjalan), label crew otomatis ("Crew A"), kotak cari nama/NIK, tombol Export Excel.
- Kartu ringkasan: Terjadwal, Tepat waktu, Terlambat, Belum/Tidak hadir, Di luar jadwal. Tiap kartu bisa diklik untuk menyaring tabel (chip aktif terlihat jelas, bisa dihapus).
- Tabel: Operator (nama + NIK), Unit terjadwal, Unit dipakai, Masuk, Status (ikon + teks + warna token), P2H (Lolos / Tidak lolos / Belum), HM awal, Pulang, HM akhir, Durasi, Keterangan. Kolom angka `tabular-nums`, format lewat helper domain.
- Klik baris membuka laci rincian: semua sesi operator di shift itu (bisa lebih dari satu unit), poin P2H yang X + alasannya, ringkasan shift dari `summary` (ritase, produksi, lama per status), HM dan sumber HM akhir (operator / operator berikutnya).
- Live: login, Shift selesai, sesi diganti, dan sesi ditutup otomatis langsung memperbarui layar lewat SSE.
- State memuat, kosong ("Belum ada jadwal untuk shift ini"), error dengan coba lagi.
- Excel: satu sheet per shift untuk tanggal yang dipilih (DS dan NS), kolom sama dengan tabel, judul dan nama file ikut bahasa.

### Tablet: daftar login (keputusan Claude, direvisi setelah cek kode)

- Sekarang daftar login berisi operator roster unit itu + cadangan crew yang sama, dan operator crew berikutnya otomatis masuk shift mereka sendiri di 60 menit sebelum shift (aturan Shift selesai `sessionShiftFor`). Jadi "crew lain" tidak bisa login lewat layar, dan layar konfirmasi "di luar jadwal" tidak dibangun.
- Tambahan: di bawah roster + cadangan ada kotak cari "Operator lain crew ini" (operator crew shift berjalan yang terjadwal di unit lain), untuk kasus operator dipindah unit karena unitnya rusak.
- Label di layar Kehadiran: operator roster di unitnya = biasa; cadangan = "Pengganti"; operator crew yang sama di unit lain = "Pindah unit" (unit terjadwal dan unit dipakai dua-duanya tampil). Login lewat API dari crew lain = "Di luar jadwal".

### Live ke control room

- Event UI baru `operator_changed { unitId, operatorId, operatorName, sessionId, at }` dipublikasikan web saat login/Shift selesai/logout teknis dan worker saat timeout/sesi simulasi. Store live klien memperbarui `operatorId` unit (sekarang basi sampai reconnect).
- Detail unit dan kartu truk Dispatch menampilkan operator yang sedang login (kalau tidak ada, operator roster dengan label "terjadwal").

### Data demo (keputusan Claude)

- Simulator mengirim event ops `sim_operator_session { unitId, operatorId, action: 'login' | 'logout', ts, actor }` (tanpa HM, lihat di bawah) (pola sama dengan `refuel_recorded`: data yang di dunia nyata diinput manusia). Worker menulis baris `operator_session` dengan `source = 'sim'`.
  - Logout operator lama tepat di pergantian shift; login operator baru di dalam jeda serah terima 30 menit yang sudah ada (acak 2 sampai 28 menit, kira-kira 15% lewat 15 menit = terlambat). Tidak ada operator simulasi yang absen, jadi produksi demo tidak berubah.
  - Unit yang dipegang tablet asli dilewati. Login tablet asli menutup sesi simulasi di unit itu (`end_reason = 'replaced'`).
  - P2H simulasi tersimpan lolos semua.
  - Sesi simulasi **tidak membawa HM** (`hm_login`/`hm_logout` null). HM adalah ketikan operator; simulator mengulang HM dari `hm_start` setiap mulai baru, jadi HM simulasi akan membuat batas bawah HM P2H salah. Laci rincian menampilkan "-" untuk HM sesi simulasi. (keputusan Claude)
  - Worker menutup sesi simulasi yang masih terbuka di jam selesai shift-nya (`end_reason = 'shift_end'`), supaya sesi yang tertinggal saat simulator berhenti tidak tampil "Masih bekerja" selamanya.
- Seed histori 30 hari membuat `operator_session` `source = 'sim'` untuk tiap operator roster tiap shift dengan aturan jitter yang sama, tanpa HM, `summary` dihitung dari data histori, `end_reason = 'shift_end'`.
- Semua pemeriksaan "unit dipegang operator tablet" memakai `source = 'tablet'` saja: job timeout, lencana Siap/Belum diterima, aturan breakdown selesai kembali ke S06, batas bawah HM (`unitMaxHm`), dan `holdUnit` saat login. Kalau operator yang login punya sesi simulasi di unit lain, sesi itu ditutup tanpa menahan unitnya (simulator tetap menjalankan unit itu). (keputusan Claude)
- Perubahan kecil pada perilaku Shift selesai: unit yang ditahan S07 (setelah Shift selesai, timeout, atau logout teknis) dilepas ke simulator saat shift berikutnya mulai, dan operator crew berikutnya login seperti biasa. Tanpa ini unit bekas demo/e2e diam selamanya dan operatornya selalu "Tidak hadir". (keputusan Claude)

## Data

Migration `20261108050000_attendance.sql`:

- `operator_session.source text NOT NULL DEFAULT 'tablet' CHECK (source IN ('tablet','sim'))`.
- Index `operator_session (shift_date, shift_code)` untuk query layar.

Migration `20261108060000_attendance_access.sql` (terpisah, mendarat bersama halaman `/attendance` karena tiap kunci katalog harus punya halaman):

- Kunci akses `attendance` + default role (dispatcher, safety, manager, admin; developer lolos lewat `full_access`).

API:

- `GET /api/attendance?date=YYYY-MM-DD&shift=DS|NS` (kunci `attendance`): `{ shift: { code, name, start, end, crew }, now, summary: { scheduled, onTime, late, notYet, absent, offSchedule }, rows: [...] }`. Query satu kali (roster + sesi shift itu + P2H), status dihitung fungsi domain murni `attendanceStatus(...)` supaya layar, Excel, dan tes memakai aturan yang sama.
- `GET /api/attendance/export?date=YYYY-MM-DD` (kunci `attendance`): Excel.
- `GET /api/attendance/operator/:id?date&shift` untuk laci rincian.
- Tablet: `GET /api/tablet/roster` tambah daftar `others` (operator crew shift berjalan yang terjadwal di unit lain) untuk kotak cari.

## Kualitas

- Unit test `attendanceStatus` (tepat di 15 menit, login sebelum shift, belum/tidak hadir di batas jam selesai, di luar jadwal, banyak sesi), jitter simulasi (sebaran, tidak ada yang lewat 30 menit).
- Integration test (DB): query layar untuk shift dengan campuran sesi tablet/sim/replaced/timeout; Excel berisi baris yang sama; seed histori membuat sesi per operator per shift.
- Simulator test: pergantian shift mengirim logout + login dengan jitter, unit bertablet dilewati; `make sim-check` tetap dalam kalibrasi.
- E2E: buka Kehadiran (shift berjalan) tampil ringkasan dan tabel; login tablet DT-305 lewat kotak cari sebagai operator crew yang sama dari unit lain; baris operator itu berubah jadi "Pindah unit" tanpa reload; Shift selesai mengubah keterangan jadi "Pulang". Pelepasan unit ditahan di shift berikutnya diuji di `apps/simulator/src/engine.test.ts` (e2e tidak bisa memajukan jam ke shift berikutnya). Tangkapan layar e2e (`output/screenshots/e2e-attendance-*.png`): layar, saringan, dan laci rincian 1280 px, hasil cari tablet 393 px dan 1280 px, baris Pindah unit 1280 px. `capture.mjs` cuma menambah shot `18-attendance` (kartu + tabel shift berjalan).

## Ringkasan keputusan Claude

1. Batas terlambat 15 menit dari jam mulai shift.
2. Tidak ada layar konfirmasi "di luar jadwal"; daftar login ditambah kotak cari operator crew yang sama, label Pengganti/Pindah unit di Kehadiran.
3. Operator simulasi ikut absen lewat event ops dan worker yang menulis sesi (`source = 'sim'`, tanpa HM), tanpa ada yang absen supaya produksi demo tetap; semua pemeriksaan "dipegang tablet" memakai `source = 'tablet'`; unit yang ditahan dilepas di shift berikutnya.
4. Seed histori 30 hari membuat data kehadiran.
5. Kunci akses `attendance` default dispatcher, safety, manager, admin.
6. Event `operator_changed` supaya operator yang login langsung tampil di control room.
