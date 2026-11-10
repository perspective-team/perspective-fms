# Rancangan: Ready + Arahan penugasan di tablet

Tanggal: 7 Nov 2026. Branch: `feat/flow-v2-next`. Dibuat malam hari saat Abel tidur ("eksekusi sisanya semua, proper, best practice, user friendly"). Keputusan yang bukan dari Abel ditandai (keputusan Claude).

Bergantung pada: fitur Shift selesai (`2026-11-07-shift-selesai-toast-design.md`, sudah dikerjakan sesi lain): sesi operator, toast tablet, unit ditahan tanpa operator.

## Kenapa

Flowchart v2: absen (login), P2H, ready, arahan penugasan, kerja, Shift selesai. Sekarang P2H lolos langsung membuat unit Operasi, tablet cuma menampilkan "Menuju Area Muat X", alat muat dan material tidak tampil, excavator bertablet selalu "Menunggu perintah". Abel memutuskan (7 Nov): ready = Standby S06 "Menunggu perintah", tanpa status baru.

## Tujuan

1. Urutan status operator mengikuti flowchart: login = Standby S04 "Ganti shift & P2H", P2H lolos = Standby S06 "Menunggu perintah" (ready), operator menekan "Mulai kerja" di kartu penugasan = Operasi.
2. Panel "Arahan penugasan" yang selalu tampil di tablet: alat muat, titik muat ke titik buang, material, target, dari siapa dan jam berapa.
3. Excavator dan unit support juga punya penugasan yang jelas.
4. Dispatcher bisa melihat unit mana yang sudah siap dan apakah penugasannya sudah diterima operator.

## Bukan bagian langkah ini

- Mengubah susunan fleet dari layar (fitur Setting fleet).
- Beberapa titik muat/buang per penugasan (fitur Setting fleet).
- Status `ready` baru di database.

## Anti-goal

- Truk berhenti di tengah jalan tambang tanpa alasan, atau jalan sendiri saat operator belum menekan Mulai kerja.
- Status di control room berbeda dengan yang dilihat operator.
- Operator harus menebak harus ke mana setelah P2H.

## Perilaku

### Urutan status

| Langkah                                                           | Status                                         | Pemicu                                |
| ----------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------- |
| Login tablet                                                      | Standby S04 "Ganti shift & P2H", truk berhenti | `login`                               |
| P2H lolos                                                         | Standby S06 "Menunggu perintah"                | `p2h`                                 |
| P2H ada X                                                         | Breakdown (perilaku sekarang)                  | `p2h`                                 |
| Tekan Mulai kerja di kartu penugasan                              | Operasi, truk jalan ke tujuan penugasan        | endpoint baru `start-work`            |
| Terima perintah `assign_fleet`, `follow_route`, `go_to`, `resume` | Operasi                                        | ack perintah (perbaikan, lihat bawah) |
| Terima perintah `standby`                                         | Standby (kode di perintah, default S06)        | sudah ada                             |

- Perbaikan bug yang ditemukan audit: sekarang ack perintah cuma mengirim `status_set` untuk `standby` dan `resume`, dan perubahan status dari simulator untuk unit bertablet tidak pernah dikirim. Akibatnya truk yang menerima `assign_fleet` dari S06 jalan, tapi worker tetap mencatat Standby. Sekarang ack `assign_fleet` (dengan fleet), `follow_route`, `go_to`, `resume` mengirim `status_set operating` lewat jalur yang sama; `go_to_workshop` dan `refuel` tidak mengubah status (perilaku sekarang dipertahankan, dicatat di Asumsi). (keputusan Claude)
- Login membuat status S04 dan simulator menahan truk (`set_status standby S04`), supaya truk tidak jalan sendiri selama operator mengisi P2H. (keputusan Claude)
- Breakdown selesai untuk unit yang sedang dipegang operator tablet (sesi terbuka): status kembali ke Standby S06, bukan Operasi, dan simulator tidak menjalankan truk; operator menekan Mulai kerja lagi. Unit tanpa sesi tablet tetap seperti sekarang (kembali Operasi). (keputusan Claude)
- "Lanjut operasi" di Problem productivity dari S04/S06 memakai logika yang sama dengan Mulai kerja (mencatat penugasan diterima), jadi tidak ada jalan pintas yang melewati pencatatan.
- Syarat Mulai kerja: P2H sudah dikirim dan tidak ada breakdown terbuka. P2H yang ada X membuat breakdown; setelah breakdown itu diselesaikan mekanik, operator boleh mulai kerja tanpa P2H ulang. (keputusan Claude)

### Simulator untuk unit yang dipegang operator tablet (keputusan Claude)

Prinsip: unit dengan tablet terpasang tidak pernah berubah gerak atau status sendiri; geraknya mengikuti status dari operator dan perintah yang diterima.

- Dilewati untuk unit bertablet terpasang: jeda awal shift (`shift_start`), ISHOMA otomatis, berhenti saat hujan, `fleet_active`/`assign_fleet` yang menyalakan alat muat sendiri, `reset()` yang menjalankan ulang unit S04/S06, perbaikan otomatis.
- Operator yang mau istirahat/hujan memakai tombol Standby yang sudah ada (S01, S12, S13).
- Sampai di tujuan `go_to`/`follow_route`: worker yang mendeteksi kedatangan (posisi dalam radius titik tujuan perintah) lalu menandai perintah selesai dan mengubah status jadi Standby S06 (sumber `auto`), untuk semua unit. Simulator tidak perlu mengirim status itu lagi. Ini juga menutup celah perintah `go_to` yang sekarang tidak pernah selesai.

### Penugasan per jenis unit

| Jenis                                            | Sumber penugasan                                 | Isi kartu                                                                                                                                              |
| ------------------------------------------------ | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Dump truck                                       | `fleet_assignment` terbuka                       | fleet, alat muat (kode + nama operatornya kalau ada sesi), muat (geofence), buang (geofence), material + satuan, target ritase/shift, dari siapa + jam |
| Excavator / loader                               | fleet aktif dengan `fleet.loader_unit_id` = unit | fleet, area muat, titik buang, material, jumlah + kode truk yang ditugaskan, target produksi shift (dari kalibrasi fleet)                              |
| Support (dozer, grader, water truck, fuel truck) | `unit.role` (`support:road_maintenance`, dll.)   | tugas tetap dengan label manusiawi ("Perawatan jalan", "Dozing disposal timur", "Penyiraman debu", "Isi BBM lapangan")                                 |
| Tidak ada penugasan                              |                                                  | "Menunggu arahan dispatcher" + penjelasan singkat; tombol Mulai kerja tidak ada                                                                        |

- "Dari siapa": `fleet_assignment.assigned_by` (nama pengguna control room) + `started_at`. Kalau kosong (seed/sistem): "Penugasan awal shift". Untuk excavator: perubahan terakhir fleet (`fleet.updated_at`/`updated_by` kalau ada, kalau tidak "Penugasan awal shift").
- Fleet nonaktif (contoh EX-05 sebelum SCN-06): excavator tampil "Menunggu arahan dispatcher".

### Tablet

- Setelah P2H lolos, layar utama membuka **kartu Arahan penugasan** besar di atas peta (bukan sheet yang menutupi seluruh layar): judul "Arahan penugasan", isi sesuai tabel, tombol utama besar "Mulai kerja". Tombol kedua "Lapor kendala" membuka Problem productivity (operator bisa langsung lapor kalau ada masalah sebelum mulai).
- Setelah Mulai kerja: kartu mengecil jadi panel tetap di kolom kanan (di atas "Menuju"): fleet, alat muat, muat ke buang, material, target. Panel "Menuju" (tujuan, jarak, ETA) tetap.
- Penugasan berubah (perintah `assign_fleet` diterima atau excavator dipindah fleet): panel memperbarui isinya + toast "Penugasan baru: {fleet}".
- Status di kolom kanan menampilkan alasan juga ("Standby: Menunggu perintah"), jadi operator tahu kenapa unit belum jalan.
- Tombol P2H berganti nama dari "Mulai kerja" jadi "Kirim P2H" (karena kerja dimulai dari kartu penugasan). (keputusan Claude)
- Semua di 1280 px dan 393 px; kartu di HP mengisi lebar penuh di bawah peta.

### Control room

- Papan Dispatch: kartu truk yang sedang dipegang operator tablet (ada sesi `operator_session` terbuka) menampilkan lencana "Siap" (status S06) dan "Belum diterima" (penugasan terbuka belum diakui operator sesi ini: `acknowledged_at` kosong atau lebih awal dari `login_at` sesi, karena baris penugasan bisa melewati beberapa shift). Unit yang dijalankan simulator tanpa sesi tidak diberi lencana. Lencana pakai ikon + teks, bukan warna saja.
- Daftar Armada / detail unit: alasan status tampil live (perlu alasan di event `units`, lihat Data).

## Data

Migration `20261108030000_assignment_ack.sql`:

- `fleet_assignment`: tambah `acknowledged_at timestamptz`, `acknowledged_by text REFERENCES operator(id)`.
- `fleet`: tambah `updated_at timestamptz`, `updated_by text REFERENCES app_user(id)` kalau belum ada (dipakai juga fitur Setting fleet).

Event dan state:

- `UnitLite` (event `units` per detik, dikirim penuh tiap detik tanpa delta) tambah `rs`: kode alasan status atau `null`, selalu dikirim (kalau dihilangkan saat null, klien yang menggabung `{...prev, ...u}` akan menyimpan alasan lama). Tambahan sekitar 0,4 KB/detik untuk 38 unit; ukur ulang SSE sebelum/sesudah terhadap anggaran 8 KB/detik (`docs/04-architecture.md` bagian 11). Klien memetakan kode ke nama seperti `unit-detail.tsx:42`. Ini juga membereskan alasan basi di control room.
- Tablet `state` tambah `assignment` dengan bentuk: `{ kind: 'fleet' | 'loader' | 'support' | 'none', fleetId, fleetName, loader: { unitId, operatorName } | null, load: { id, name } | null, dump: { id, name } | null, material: { code, name, unit } | null, target: { ritase?: number, production?: number, unit?: string } | null, trucks?: string[], task?: string, assignedBy: { id, name } | null, assignedAt: string | null, acknowledgedAt: string | null }`.
- Endpoint baru `POST /api/tablet/start-work`: cek P2H sudah lolos, tidak ada breakdown terbuka, status sekarang standby; catat `acknowledged_at`/`acknowledged_by` di `fleet_assignment` terbuka (truk), lalu `status_set operating` + `cmd:sim set_status operating`. Error jelas lewat `tr()`.
- Worker: saat `assign_fleet` di-ack dan worker membuat baris `fleet_assignment` baru, `acknowledged_at` langsung diisi (perintah itu sendiri sudah diterima operator).

## Dampak ke yang sudah ada

- `e2e/i18n.spec.ts` dan `scripts/capture.mjs`: setelah P2H klik "Kirim P2H", lalu "Mulai kerja" di kartu penugasan. `capture.mjs` memotret kartu penugasan (shot baru) sebelum mulai kerja.
- Simulator `reset()` membiarkan unit S06 tetap diam (perilaku sekarang); unit bertablet yang ditahan dilepas oleh Demo reset (fitur Shift selesai).
- Laporan: waktu S06 tetap dihitung sebagai standby (memang waktu menunggu).
- Skenario demo SCN-05/SCN-06 tidak berubah (unit tanpa tablet tetap dioperasikan simulator).

## Kualitas

- Unit test: pemetaan peran support ke label, penentuan `assignment.kind`, aturan ack mana yang mengubah status.
- Integration test (DB): query penugasan truk, excavator (fleet aktif/nonaktif), support; `start-work` mencatat `acknowledged_at`.
- Simulator test: unit bertablet dengan S04/S06 tidak bergerak, `operating` membuatnya jalan ke titik muat.
- E2E: login DT-305 (tanpa fleet) dan DT-103 (fleet F1) dan EX-01: setelah P2H status S06, kartu menampilkan isi yang benar, Mulai kerja membuat status Operasi (dicek lewat state dan papan Dispatch), lencana Siap hilang. Screenshot 1280 + 393 px.
- `pnpm e2e` lama tetap hijau setelah langkah klik disesuaikan.

## Ringkasan keputusan Claude

1. Login = S04 dan truk ditahan selama P2H.
2. Ack `assign_fleet`/`follow_route`/`go_to`/`resume` mengubah status jadi Operasi (perbaikan bug).
3. Tombol P2H jadi "Kirim P2H"; kerja dimulai dari kartu penugasan.
4. Unit support memakai `unit.role` sebagai tugas tetap.
5. Alasan status ikut event `units` (diukur terhadap anggaran SSE).
6. Kolom `acknowledged_at`/`acknowledged_by` di `fleet_assignment`; "diterima" dihitung per sesi operator (dibanding `login_at`).
7. Breakdown selesai untuk unit bertablet kembali ke S06, Mulai kerja cukup syarat P2H terkirim + tanpa breakdown terbuka.
8. Simulator tidak menggerakkan/mengubah status unit bertablet sendiri; kedatangan `go_to`/`follow_route` dideteksi worker.
