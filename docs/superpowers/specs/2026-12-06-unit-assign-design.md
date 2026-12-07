# Assign dari detail unit (6 Des 2026)

Tombol "Assign" di detail dump truck (`/units/[id]`) membuka dialog "Penugasan baru" dengan empat pilihan. Unit non-hauler tetap memakai tautan Dispatch.

| Jenis                         | Isi                                                | Kapan berlaku                                                                                                                        | Ditolak (409)                                                                 |
| ----------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| `next_dump` (Next to dump)    | area dumping aktif bersimpul jalan                 | kartu langsung di tablet, rute berubah saat loading berikutnya selesai; cuma satu muatan, sesudah buang kembali ke titik buang fleet | titik buang yang sedang berlaku                                               |
| `next_load` (Next to load)    | fleet aktif lain (excavator, nama fleet, material) | sesudah dumping berikutnya; pindah fleet mengembalikan titik buang ke titik buang fleet                                              | fleet sekarang                                                                |
| `load_now` (Loading langsung) | fleet aktif lain                                   | langsung, sama dengan `assign_fleet`                                                                                                 | truk bermuatan: "Unit masih bermuatan. Dumping dulu atau pakai Next to load." |
| `dump_now` (Dumping langsung) | area dumping                                       | langsung belok, muatan sekarang saja                                                                                                 | truk kosong, titik buang yang sedang berlaku                                  |

Semua jenis: catatan opsional (maks 300), unit Breakdown ditolak, area tidak ada 404, area nonaktif/tanpa simpul 409, fleet nonaktif 409.

## Aturan

- Perintah terbaru yang menang. Perintah baru apa pun membatalkan perintah `sent` dan `next_dump`/`next_load` `in_progress` unit itu (`insertOrder`, dikembalikan di `replaced` lalu diumumkan batal). Dialog menampilkan penugasan yang menunggu dan minta konfirmasi sebelum mengganti.
- Baris "Menunggu selesai loading: dumping ke {area}" / "Menunggu selesai dumping: pindah ke {excavator}" tampil di detail unit, panel unit Live Map, dan kartu Arahan penugasan tablet. "Batalkan" memanggil `POST /api/dispatch/orders/:id/cancel` (kunci `dispatch`), cuma untuk `next_dump`/`next_load` yang `sent`/`in_progress`.
- Buat dan batal dicatat di `audit_log` (`unit_assign`, `unit_assign_cancel`, entity `dispatch_order`).

## Data

- `fleet_assignment.dump_geofence_id` (migration `20261206000000_unit_assign.sql`): titik buang khusus truk. Null = titik buang fleet. Baris assignment baru (pindah fleet) mulai null. Reset demo mengosongkannya.
- `dispatch_order.target`: dump `{dumpGeofenceId, dumpName, dumpNode}`, load `{loaderUnitId, label: nama fleet}`.
- CHECK `dispatch_order_kind_check` mendapat empat jenis baru.

## Alur

- Web: `prepareOrder` memvalidasi (`assignTarget`), `createOrder` menyimpan perintah + audit dalam satu transaksi, `announceOrder` mengirim `dumpNode` ke simulator. Batal: UPDATE bersyarat + audit, lalu ops `order_cancelled`, UI `order_updated cancelled`, sim `cancel_order`.
- Worker (pemilik transisi): saat diterima, `next_*` jadi `in_progress` dan dipantau (dimuat ulang di `init`). `next_dump` berlaku di perubahan muatan kosong ke bermuatan sesudah diterima (sampel pertama sesudah restart cuma dicatat). `next_load` berlaku di ritase berikutnya sesudah diterima. Keduanya diterapkan dalam transaksi, hanya kalau perintah masih `in_progress` (Batalkan di DB selalu menang). `dump_now` memasang titik buang saat diterima dan selesai di ritase di area itu. Titik buang yang berlaku (`unit.dumpGeofenceId ?? fleet.dumpGeofenceId`) dipakai interpreter.
- Simulator: `next_dump` = `pendingDump` dipasang saat loading selesai; `next_load` = `pendingFleetId` (jalur pindah fleet sesudah buang); `load_now` = jalur `assign_fleet`; `dump_now` = belok dari posisi sekarang ke simpul area baru. Titik buang khusus per truk, dibuang sesudah buang (satu muatan) atau saat pindah fleet, dimuat dari DB saat start (`FleetWorldData.dumpOverrides`), dikosongkan `reset()`.
- Tablet: `state()` menghitung ulang garis angkut/kembali dan pemandu arah lewat jalan terpendek kalau ada titik buang khusus. Kartu menampilkan "(diubah)" dan baris menunggu; tablet mengambil ulang state saat perintah dibatalkan.

## Keputusan

- Validasi Assign ada di `prepareOrder`, jadi `POST /api/dispatch/orders` biasa ikut tervalidasi (tidak ada endpoint buat kedua).
- `GET /api/dispatch/assign/:unitId` (semua pengguna control room) memberi `assignment` (fleet, excavator, titik buang berlaku, `dumpOverridden`, `pending`) dan pilihan dialog. Diambil ulang dari event SSE `order`/`order_updated`, bukan polling.
- `dump_now` yang sudah diterima tidak dibatalkan perintah baru: titik buangnya sudah berlaku.
- Pilih lagi titik buang yang sedang berlaku sambil ada Next to dump lain yang menunggu ditolak 409; pakai Batalkan.
