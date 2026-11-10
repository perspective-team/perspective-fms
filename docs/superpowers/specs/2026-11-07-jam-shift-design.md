# Rancangan: Setting jam shift (developer)

Tanggal: 7 Nov 2026. Branch: `feat/flow-v2-next`. Dibuat malam hari saat Abel tidur ("eksekusi sisanya semua, proper, best practice, user friendly"). Keputusan yang bukan dari Abel ditandai (keputusan Claude).

Bergantung pada: `2026-11-07-hak-akses-developer-design.md` (kunci akses `shifts`, role developer).

## Kenapa

Abel: "buat saat ini shift dibuat dinamis dulu aja, tapi kita siapin menu / config untuk setting jam shift supaya ga bongkar2 codingan lagi, masukin ke developer role aja". Jam shift sekarang ditulis mati di `packages/domain/src/shift.ts` (`DEFAULT_SHIFTS` DS 06:00 sampai 18:00, NS 18:00 sampai 06:00). Isi `site.json > shifts` (start/end) tidak dibaca siapa pun. Semua pemanggil `shiftAt`/`shiftByDate` (web server, browser, worker, simulator, seed) memakai default itu, dan beberapa tempat menulis jam 06:00/18:00 atau +8 jam langsung.

## Tujuan

1. Developer bisa mengubah jam mulai Shift Siang dan Shift Malam (dan jam ISHOMA) dari layar.
2. Perubahan berlaku mulai shift berikutnya, tidak mengubah shift yang sedang berjalan dan tidak mengubah arti data lama.
3. Semua proses (web, browser, worker, simulator, laporan) memakai jadwal yang sama tanpa restart.

## Bukan bagian langkah ini

- Menambah shift ketiga atau mengganti kode DS/NS (CHECK di banyak tabel). Tetap dua shift bergantian.
- Mengubah pemetaan crew (DS = crew A, NS = crew B tetap).
- Prorata target produksi untuk shift transisi yang lebih panjang/pendek (target tetap per shift).

## Anti-goal

- Data histori (ritase, status, laporan 30 hari) bergeser arti setelah jam shift diubah.
- Shift yang sedang berjalan tiba-tiba berubah jam selesainya.
- Ada jam yang tidak masuk shift mana pun, atau masuk dua shift.
- Proses lain masih memakai jam lama sampai di-restart.

## Model jadwal (keputusan Claude)

Jadwal = daftar versi berurutan. Satu versi: `effectiveFrom` (instan mulai berlaku), `dsStart` dan `nsStart` (jam WITA `HH:MM`), jam ISHOMA per shift. DS berakhir saat NS mulai dan sebaliknya, jadi tidak pernah ada celah atau tumpang tindih.

Perpindahan antar versi lewat satu **shift transisi**:

- Shift transisi = shift berikutnya setelah shift yang sedang berjalan saat perubahan disimpan. Jam mulainya tetap jam lama, jam selesainya = `effectiveFrom`.
- `effectiveFrom` = batas pertama jadwal baru (jenis shift sesudah shift transisi) yang jatuh setelah jam mulai shift transisi.
- Contoh: sekarang Sabtu 8 Nov 10:00 (DS lama 06:00 sampai 18:00), jadwal baru DS 07:00 / NS 19:00. Shift transisi = NS Sabtu 18:00 sampai Minggu 07:00 (13 jam). Mulai Minggu 07:00 semuanya jadwal baru.
- Contoh: sekarang Sabtu 22:00 (NS berjalan). Shift transisi = DS Minggu 06:00 sampai 19:00 (13 jam). Mulai Minggu 19:00 jadwal baru.
- Hari produksi = dari mulai DS sampai mulai DS berikutnya, jadi panjangnya bisa 23 atau 25 jam di hari transisi.
- Batasan: Shift Siang mulai lebih awal dari Shift Malam di hari kalender yang sama (DS tidak pernah melewati tengah malam, NS selalu melewati atau berakhir tepat tengah malam), karena `shift_date` = tanggal kalender WITA saat shift mulai dan laporan, target, KPI, serta ringkasan harian mengandaikan DS dan NS satu hari produksi punya tanggal yang sama. Tiap shift pada jadwal baru 8 sampai 16 jam, shift transisi 6 sampai 18 jam, jam di kelipatan 15 menit. Di luar itu ditolak dengan pesan jelas ("Geser jam shift maksimal 6 jam sekali ubah"). Hanya boleh ada satu perubahan terjadwal (belum berlaku); menyimpan lagi menggantikan yang terjadwal, dan yang terjadwal bisa dibatalkan selama shift transisinya belum mulai.
- Versi awal (dari migration) berlaku sejak awal waktu: DS 06:00, NS 18:00, ISHOMA dari `site.json` (DS 11:30, NS 23:30, 2 grup x 60 menit). Data lama dihitung dengan versi ini, jadi artinya tidak berubah.

Fungsi domain (murni, `packages/domain/src/shift.ts`, tes lengkap):

- `type ShiftScheduleVersion = { effectiveFrom: Date; transitionStart: Date | null; dsStart: string; nsStart: string; dsIshomaStart: string; nsIshomaStart: string }`
- `shiftAtIn(schedule, at)`, `shiftByDateIn(schedule, date, code)`, `previousShiftIn`, `productionDayIn(schedule, date) -> { start, end }`, `planShiftChange(schedule, now, input) -> { ok, version, transition } | { ok: false, code, message }`.
- Penahan jadwal aktif per proses: `setShiftSchedule(schedule)` dan `currentShiftSchedule()`, dipakai sebagai default oleh `shiftAt`/`shiftByDate`/`previousShift` yang sudah ada, supaya semua pemanggil lama tidak perlu diubah (pola yang sama dengan `currentLocale()` untuk bahasa). Tanpa `setShiftSchedule`, default = versi awal (perilaku sama dengan sekarang).

## Distribusi ke semua proses

- Sumber kebenaran: tabel `shift_schedule` di database.
- Web: memuat jadwal saat pertama dipakai, cache per proses dengan versi di Redis (`KEYS.shiftScheduleVersion`), sama seperti cache hak akses. Setelah simpan: tulis DB, naikkan versi, tulis salinan JSON ke `KEYS.shiftSchedule`, publish ops `shift_schedule_changed`, `cmd:sim shift_schedule`, UI `site_changed { kind: 'shifts' }`.
- Worker: memuat dari DB saat start dan saat `shift_schedule_changed`, lalu `setShiftSchedule`. Worker juga menulis `KEYS.shiftSchedule` saat start supaya simulator punya salinan.
- Simulator: membaca `KEYS.shiftSchedule` dari Redis saat start (kosong = versi awal) dan saat `cmd:sim shift_schedule`. Jadwal ikut snapshot `sim:state`.
- Browser: `GET /api/site/shift-schedule` lewat React Query, `setShiftSchedule` di klien, dimuat ulang saat `site_changed { kind: 'shifts' }`. Tablet: info shift sudah dihitung server di `state`.

## Yang ikut diubah (dari audit kode 7 Nov)

- `apps/web/src/server/modules/reports/reports.repository.ts:21-22` menghitung jam mulai shift target dengan `CASE WHEN 'DS' THEN '06:00' ELSE '18:00'`; diganti jam mulai dari jadwal (dihitung di service dengan `shiftByDate`).
- `apps/web/src/server/modules/reports/period.ts`: preset 7/30 hari dan custom memakai langkah 24 jam tetap; diganti batas hari produksi dari `productionDayIn`.
- `packages/db/src/repo/state-daily.ts`: `date_bin('24 hours', ...)` dan `last + 24h` mengandaikan hari produksi 24 jam; diganti batas hari produksi eksplisit dari jadwal (daftar `[start, end)` per hari dikirim ke SQL).
- `apps/simulator/src/engine.ts:451-476`: ISHOMA dan jam cuaca memakai `t + 8*H` dan jam string dari `site.json`; diganti helper zona waktu domain + jam ISHOMA dari versi jadwal yang berlaku.
- `packages/db/src/seed/history.ts`: tetap memakai versi awal (histori sebelum perubahan apa pun); seed mengisi `shift_schedule` dengan versi awal.
- `apps/worker/src/dispatch.ts:205` (9,5 jam efektif) dan jeda 30 menit awal shift di simulator tetap (tidak terkait jam mulai).
- `kpi.ts:53` (overspeed hari ini dari tengah malam kalender) tidak diubah di langkah ini; dicatat di Asumsi.
- Shift selesai (fitur sesi operator) memakai `shiftAt`/`shiftByDate`, jadi otomatis ikut jadwal.

## Layar Jam shift (`/shifts`)

- Menu "Jam shift" di grup System, kunci akses `shifts` (default developer saja).
- Bagian "Jadwal sekarang": kartu DS dan NS (jam mulai sampai selesai, panjang shift, ISHOMA), garis waktu 24 jam berwarna token DS/NS.
- Bagian "Ubah jadwal": input jam mulai Shift Siang dan Shift Malam (pemilih jam 15 menit, ketik juga bisa), jam mulai ISHOMA tiap shift. Pratinjau langsung di bawahnya:
  - garis waktu lama vs baru dengan shift transisi disorot;
  - kalimat "Berlaku mulai Shift Malam Sabtu 8 Nov 18:00. Shift ini jadi 18:00 sampai Minggu 07:00 (13 jam). Mulai Minggu 9 Nov: Shift Siang 07:00 sampai 19:00, Shift Malam 19:00 sampai 07:00.";
  - pesan error di bawah input yang salah (aria-describedby), tombol Simpan terkunci selama ada error.
- Simpan membuka dialog konfirmasi berisi ringkasan yang sama + catatan "Target produksi tetap per shift. Data lama tidak berubah."
- Perubahan terjadwal tampil sebagai kartu "Terjadwal" dengan tombol "Batalkan perubahan" (dialog konfirmasi) selama shift transisi belum mulai.
- Riwayat: tabel versi (berlaku mulai, DS, NS, ISHOMA, oleh, kapan).
- State memuat, kosong, error. Teks lewat `tr()`, format jam/tanggal lewat helper domain (ikut bahasa).

## Data

Migration `20261108020000_shift_schedule.sql`:

- `shift_schedule (id bigint identity PK, effective_from timestamptz NOT NULL UNIQUE, transition_start timestamptz, ds_start time NOT NULL, ns_start time NOT NULL, ds_ishoma_start time NOT NULL, ns_ishoma_start time NOT NULL, created_by text REFERENCES app_user(id), created_at timestamptz NOT NULL DEFAULT now(), cancelled_at timestamptz, cancelled_by text REFERENCES app_user(id))`
- Isi versi awal: `effective_from = '-infinity'`, DS 06:00, NS 18:00, ISHOMA 11:30 / 23:30.
- Kunci akses `shifts` untuk developer sudah dari migration hak akses.
- `ALL_TABLES` seed ikut `shift_schedule` dan mengisi ulang versi awal.

API (kunci `shifts`, kecuali GET jadwal aktif yang cukup login):

- `GET /api/site/shift-schedule` (login apa pun): versi aktif + terjadwal, ringkas untuk klien.
- `GET /api/shifts`: semua versi + riwayat.
- `POST /api/shifts/preview`: hasil `planShiftChange` tanpa menyimpan (pratinjau dihitung server supaya sama persis dengan yang disimpan).
- `POST /api/shifts`: simpan perubahan (menggantikan yang terjadwal kalau ada), audit_log.
- `DELETE /api/shifts/scheduled`: batalkan yang terjadwal.

## Kualitas

- Unit test domain: tabel kasus `shiftAtIn` di sekitar transisi (tepat di batas, 1 ms sebelum/sesudah, transisi DS dan NS, maju dan mundur), `shiftByDateIn` untuk tanggal transisi, `productionDayIn` 23/25 jam, `planShiftChange` (batas 6/18 jam, kelipatan 15 menit, ISHOMA di luar shift, mengganti terjadwal), versi awal = perilaku lama (tes lama tetap lulus).
- Integration test: simpan versi baru, `state-daily` dan target laporan memakai batas baru untuk hari setelah transisi dan batas lama sebelumnya.
- Simulator test: pergantian shift dan ISHOMA mengikuti jadwal baru setelah `shift_schedule` diterima.
- E2E: developer membuka Jam shift, pratinjau muncul, simpan, kartu Terjadwal tampil, batalkan; role lain tidak melihat menu dan API 403. Screenshot 1280 px.

## Ringkasan keputusan Claude

1. Model versi + satu shift transisi supaya shift berjalan dan data lama tidak berubah.
2. Batasan 8 sampai 16 jam per shift, transisi 6 sampai 18 jam, kelipatan 15 menit, satu perubahan terjadwal, dan DS mulai sebelum NS di hari yang sama (arti `shift_date` tidak berubah).
3. Jam ISHOMA ikut diatur di layar yang sama karena terikat jam shift.
4. Penahan jadwal per proses (`setShiftSchedule`) supaya pemanggil lama tidak diubah satu per satu.
5. Simulator mendapat jadwal lewat Redis, bukan membaca database.
6. Target produksi tidak diprorata untuk shift transisi.
