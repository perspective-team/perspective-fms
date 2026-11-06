# Rancangan: Setting fleet oleh dispatcher + cari pengganti unit breakdown

Tanggal: 7 Nov 2026. Branch: `feat/flow-v2-next`. Dibuat malam hari saat Abel tidur ("eksekusi sisanya semua, proper, best practice, user friendly"). Keputusan yang bukan dari Abel ditandai (keputusan Claude).

Bergantung pada: Material (`useMaterials`, `model_payload`), Arahan penugasan (penugasan tampil di tablet, ack mengubah status), Hak akses (kunci `dispatch`).

## Kenapa

Abel (7 Nov): setting fleet harus bisa diubah dispatcher di layar, contoh kasus unit breakdown lalu dispatcher langsung mencari pengganti yang standby. Sekarang fleet cuma dari `data/master/fleets.json` lewat seed; di layar dispatcher hanya bisa mengaktifkan fleet dan memindah truk. Simulator membaca fleet dari file, bukan database, jadi fleet baru tidak akan pernah dijalankan.

## Tujuan

1. Dispatcher membuat dan mengubah fleet dari layar: nama, alat muat, material, titik muat, titik buang, truk. Rute dan angka perencanaan dihitung otomatis.
2. Dari unit breakdown, dispatcher membuka "Cari pengganti", melihat kandidat yang paling masuk akal, dan menugaskan satu klik.
3. Worker, simulator, tablet, dan laporan mengikuti fleet dari database tanpa restart.
4. Skenario demo yang ada (SCN-01, SCN-05, SCN-06, SCN-09) tetap jalan.

## Bukan bagian langkah ini

- Beberapa titik muat/buang dalam satu fleet. Struktur tetap satu titik muat + satu titik buang (kolom yang ada). Ini pertanyaan terbuka untuk Abel di pagi hari; menambahnya nanti cukup migration + perubahan simulator/worker. (keputusan Claude: tidak membangun struktur spekulatif sebelum Abel memutuskan)
- Menghapus fleet yang sudah punya ritase (cukup dinonaktifkan).
- Penjadwalan fleet per shift (fleet berlaku sampai diubah).

## Anti-goal

- Fleet tersimpan tapi simulator/worker masih memakai versi lama.
- Truk pengganti ditugaskan, tapi truk yang rusak masih dihitung di fleet itu (MF dan saran dispatch salah).
- Dispatcher bisa menyimpan fleet yang tidak bisa dijalankan (titik buang tidak terhubung ke jalan, model truk tidak cocok dengan alat muat, alat muat dipakai fleet aktif lain).

## Perilaku

### Daftar dan editor fleet

- Halaman Dispatch dapat tab "Setting fleet" di samping papan (kunci `dispatch`). Isi: kartu per fleet (aktif dulu): nama, alat muat, material, muat ke buang, jarak, jumlah truk, MF rencana, status aktif. Tombol "Fleet baru".
- Editor (panel samping lebar, bukan halaman baru, supaya papan tetap terlihat):
  - Nama fleet (wajib, unik). Kode `F{n}` dibuat otomatis (F6, F7, ...).
  - Alat muat: pilihan excavator dengan model; excavator yang sudah dipakai fleet aktif lain ditandai dan tidak bisa dipilih (kecuali fleet itu sedang diedit).
  - Material: material aktif (dari fitur Material).
  - Titik muat: geofence loading; default yang `loader_unit_id`-nya sama dengan alat muat terpilih.
  - Titik buang: geofence dumping yang materialnya cocok (atau tanpa material). Geofence yang belum terhubung ke jalan (tanpa `node_id`) tampil abu-abu dengan alasan.
  - Rute: dihitung otomatis lewat graf jalan (titik muat ke titik buang, lalu sebaliknya); tampil jarak angkut, waktu tempuh perkiraan, dan pratinjau garis di peta kecil.
  - Truk: daftar dump truck yang modelnya cocok dengan alat muat (`specs.passes`) dan punya payload untuk material ini; tiap truk menampilkan fleet sekarang dan status. Truk yang dipilih dari fleet lain dipindah lewat perintah `assign_fleet` biasa setelah simpan (operator tetap menerima perintah di tablet).
  - Angka perencanaan (baca saja, dihitung otomatis dengan rumus yang sama dengan `docs/03-domain-mining.md` dan kalibrasi sekarang): waktu muat, cycle time tanpa antri, MF, produktivitas per jam, perkiraan per shift, ritase per truk per shift, fuel ratio perkiraan.
  - Validasi langsung dengan pesan per field; tombol Simpan terkunci selama ada error.
- Ubah fleet aktif yang punya truk: dialog konfirmasi menjelaskan efeknya ("6 truk akan menuju LZ-02 setelah dumping berikutnya. Operator menerima pemberitahuan penugasan baru.").
- Nonaktifkan: seperti sekarang (cuma kalau tidak ada truk), tapi aturan `F1` yang ditulis mati di `dispatch-board.tsx:339` diganti aturan umum.
- Hapus: cuma fleet yang belum pernah punya ritase dan tidak aktif; dialog konfirmasi.
- Kode fleet di skema Zod (`^F\d$` di `dispatch.schema.ts:5`, `routes.schema.ts:27`, `chat.schema.ts:5,25`) dilonggarkan jadi `^F\d{1,3}$`.

### Cari pengganti

- Pintu masuk: kartu unit breakdown di papan Breakdown, kartu truk breakdown di papan Dispatch, dan detail alert breakdown: tombol "Cari pengganti".
- Panel kandidat (urut dari yang paling cocok):
  1. Truk Standby tanpa fleet (contoh DT-305/306) dengan model cocok.
  2. Truk dari fleet yang kelebihan truk (MF > 1,15) dengan model cocok, menampilkan "F2 MF 1,36 jadi 1,21".
  - Tiap kandidat: kode, model, status, lokasi, perkiraan waktu tiba ke titik muat (jarak graf jalan / kecepatan rencana), ada operator atau tidak (sesi tablet/simulasi), MF fleet tujuan sesudahnya.
  - Truk breakdown/offline/maintenance dan model tidak cocok tidak muncul (atau muncul abu-abu dengan alasan di bagian "Tidak bisa dipakai", supaya dispatcher paham kenapa).
- Tombol "Tugaskan" per kandidat membuka konfirmasi ringkas lalu:
  - truk rusak dikeluarkan dari fleet (assignment ditutup, `fleet_id` null, alasan "Breakdown #96, diganti DT-305") lewat aksi administratif dispatcher (bukan perintah ke tablet, karena unit sedang rusak);
  - truk pengganti mendapat perintah `assign_fleet` biasa (tablet menampilkan penugasan baru, simulator menjalankan);
  - kartu breakdown mencatat penggantinya; setelah perbaikan selesai, papan menyarankan "Kembalikan DT-204 ke F2".
- Worker berhenti menghitung truk breakdown/offline/maintenance di saran dispatch dan MF fleet (dulu sempat dicoba lalu dibatalkan karena angka SCN-05 berubah; sekarang skrip demo dan angka harapan SCN-05 disesuaikan sekalian). (keputusan Claude)

### Simulator dan worker mengikuti database

- Simulator membaca fleet, rute fleet, `node_id` geofence, payload per model, dan assignment terbuka dari database (baca saja, lewat `@fms/db`) saat start, saat `cmd:sim fleets_changed`, dan saat reset. File `fleets.json` tetap jadi sumber seed. Simulator tetap tidak menulis database. (keputusan Claude: lebih sederhana dan lebih tahan dibanding mengirim definisi fleet lewat Redis)
- `setupFleets` jadi upsert: hitung ulang jalur angkut/kembali, posisi alat muat, kapasitas titik buang; truk yang sedang di jalur lama menyelesaikan siklusnya lalu memakai jalur baru (pola `pendingFleetId` yang sudah ada).
- Worker: `fleet_changed` memuat ulang fleet (yang dihapus ikut keluar dari memori) dan membangun ulang titik buang (`dumpPoints` sekarang dibangun sekali di `context.ts:173-177`).
- Editor geofence: geofence loading/dumping yang dibuat/diubah otomatis dapat `node_id` = simpul jalan terdekat di dalam/dekat polygon (sekarang tidak pernah diisi, akibatnya dumping di geofence baru tidak pernah terhitung). (keputusan Claude)

## Data

Migration `20261108060000_fleet_setting.sql`:

- `fleet`: tambah `created_at timestamptz NOT NULL DEFAULT now()`, `created_by text REFERENCES app_user(id)`, `updated_by` (kalau belum ditambah fitur Arahan penugasan), `name` unik.
- `fleet_assignment.reason` dipakai untuk catatan pengganti; tambah `breakdown_id bigint REFERENCES breakdown(id)` (opsional, untuk menautkan pengganti dengan breakdown).
- Rute fleet disimpan sebagai `route` kind `haul`/`return` dengan id `R-{fleetId}-HAUL/RETURN` (pola seed sekarang).

API (kunci `dispatch`):

- `GET /api/fleets/setting`: fleet lengkap + pilihan (excavator, geofence, truk) untuk editor.
- `POST /api/fleets/preview`: hitung rute + angka perencanaan tanpa menyimpan.
- `POST /api/fleets`, `PATCH /api/fleets/:id`, `DELETE /api/fleets/:id`: simpan dalam satu transaksi (fleet + rute), audit_log, publish ops `fleet_changed`, `cmd:sim fleets_changed`, UI `site_changed { kind: 'fleets' }`, lalu perintah `assign_fleet` untuk truk yang dipindah.
- `GET /api/dispatch/replacements?unitId=`: kandidat pengganti.
- `POST /api/dispatch/replace { brokenUnitId, replacementUnitId }`.

## Dampak ke yang sudah ada

- `demo.service.ts` reset: mengembalikan fleet ke isi `fleets.json` (termasuk menghapus fleet buatan dispatcher dan rutenya, menutup assignment ke fleet itu) lalu simulator memuat ulang dari database.
- SCN-05: angka harapan di `demo-scenarios.json` dan `docs/08-demo-script.md` dicek ulang setelah worker tidak menghitung truk breakdown.
- `unit-detail.tsx:134`, `unit-hover.tsx:51` (satuan dari id fleet) sudah dibereskan fitur Material.
- `engine.test.ts:47-48`, e2e smoke (SCN-01, SCN-05) tetap hijau.

## Kualitas

- Unit test domain: angka perencanaan fleet (rumus vs kalibrasi F1 sampai F4 sekarang, selisih kecil), urutan kandidat pengganti, validasi editor (alat muat dipakai fleet lain, model tidak cocok, titik buang tanpa simpul).
- Integration test (DB): simpan fleet baru menulis fleet + 2 rute; ubah fleet memperbarui rute; replace menutup assignment truk rusak dan membuat perintah untuk pengganti; hapus fleet terpakai ditolak.
- Simulator test: fleet baru dari database dijalankan (truk mencapai titik muat baru dan dumping di titik buang baru); fleet diubah saat truk di tengah siklus, truk pindah jalur setelah dumping.
- Worker test: saran dispatch tidak menghitung truk breakdown.
- E2E: buat fleet F6 (EX-05, COAL, LZ-05, ROM, DT-305 + DT-306), aktif, kartu muncul di papan, truk menerima perintah; buat breakdown DT-204 lewat Demo Panel, "Cari pengganti" menampilkan kandidat, tugaskan, DT-204 keluar dari F2 dan pengganti masuk; reset demo membersihkan F6. Screenshot 1280 px editor dan panel kandidat.

## Pertanyaan terbuka untuk Abel (tidak memblokir)

- Satu fleet perlu beberapa titik muat/buang? Kalau iya, dikerjakan sebagai langkah lanjutan.

## Ringkasan keputusan Claude

1. Satu titik muat + satu titik buang per fleet (struktur sekarang), multi titik menunggu Abel.
2. Simulator membaca fleet dari database (baca saja).
3. Truk rusak dikeluarkan dari fleet saat diganti, dan worker berhenti menghitung truk breakdown/offline di MF dan saran.
4. Geofence loading/dumping otomatis dapat simpul jalan terdekat.
5. Editor fleet di tab Dispatch dengan panel samping.
6. Angka perencanaan fleet dihitung otomatis, tidak diketik.
