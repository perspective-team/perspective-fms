# Rancangan: unit breakdown di MF + Cari pengganti excavator

Tanggal: 8 Nov 2026. Branch: `feat/flow-v2-next`. Dibuat saat Abel tidur, dari jawaban Abel di `questions.md` (8 Nov) nomor 2, 3, 4. Keputusan Claude ditandai dan dicatat di `questions.md > Terbuka`.

## Kenapa

- Jawaban 2: truk breakdown harus dikeluarkan dari hitungan MF / saran dispatch atau diberi penanda, supaya dispatcher tahu dan bisa cari pengganti.
- Jawaban 3: Cari pengganti juga untuk excavator.
- Jawaban 4: endpoint demo tetap boleh dipakai dispatcher (tidak ada perubahan).

## Perilaku

### Truk breakdown di MF dan saran dispatch

- Satu aturan di `packages/domain` (`splitWorkingTrucks`): truk berstatus **Breakdown** atau **Maintenance** tidak dihitung di MF, antri, produktivitas, dan saran dispatch. Offline tetap dihitung (sinyal hilang, truk biasanya masih kerja; SCN-08). (keputusan Claude)
- Dipakai di: worker saran dispatch (`Dispatch.snapshots`), KPI live per fleet (`FleetLive.mf`, field baru `outTrucks`), papan Dispatch (gauge MF), panel Armada Peta Live, Cari pengganti (MF fleet target dan fleet asal).
- Truk rusak tidak pernah jadi truk yang disarankan pindah.
- Fleet yang excavatornya Breakdown/Maintenance tidak ikut saran dispatch (tidak dikirimi truk, tidak dijadikan asal). (keputusan Claude)
- Papan Dispatch: kartu truk breakdown tetap di kolom fleetnya dengan garis kiri merah, ikon kunci pas + label "Breakdown" (token `st-breakdown`), tombol "Cari pengganti". Di bawah MF: "MF tanpa DT-204 (breakdown)". Excavator breakdown: header kolom memberi tanda yang sama + tombol "Cari pengganti".
- SCN-05 setelah SCN-01 (DT-204 masih rusak): saran cuma DT-209. Tanpa truk rusak: tetap DT-208 + DT-209. Angka di `docs/08`.

### Cari pengganti excavator

- Pintu masuk sama dengan truk: kartu papan Breakdown, papan Dispatch (header kolom fleet), detail alert breakdown.
- Syarat: excavator punya breakdown terbuka dan jadi alat muat fleet aktif.
- Kandidat (domain `planLoaderReplacement`): excavator aktif, bukan yang rusak, bisa memuat semua model truk di fleet itu (`specs.passes`), tidak Breakdown/Maintenance/Offline.
  1. **Excavator bebas** (tidak memuat fleet aktif), didahulukan.
  2. **Dari fleet lain**: dampak "F4 berhenti, 4 truk jadi tanpa fleet" (tanda peringatan). (keputusan Claude: fleet asal dinonaktifkan, truknya dapat perintah pindah ke tanpa fleet)
  - Tiap kandidat: kode, model, status, lokasi, MF fleet sesudah ganti (waktu muat dihitung ulang dari passes + cycle excavator baru).
  - "Tidak bisa dipakai" dengan alasan.
- Tugaskan (satu transaksi di service fleet, advisory lock per fleet + index unik "satu penggantian terbuka per breakdown/fleet"):
  - `fleet.loader_unit_id` = pengganti, kalibrasi: waktu muat + cycle time dihitung ulang, rute dan titik muat/buang tetap.
  - Area muat fleet (`geofence.loader_unit_id`) = pengganti; area muat lama milik pengganti dilepas sementara (`loader_unit_id` null) supaya worker tidak salah mengenali area.
  - Fleet asal (kalau ada) dinonaktifkan; truknya dapat perintah `assign_fleet` ke tanpa fleet.
  - Baris `loader_replacement` (breakdown, fleet, rusak, pengganti, fleet asal, area yang dilepas, kalibrasi lama).
  - Sesudah commit: ops `fleet_changed`, `cmd:sim fleets_changed` (simulator memindah excavator pengganti ke titik muat dan menjalankannya), UI `site_changed`.
- Kembalikan (setelah breakdown selesai, tombol di kartu breakdown): kebalikan persis, kalibrasi lama dipulihkan; fleet asal tetap nonaktif (dispatcher mengaktifkan lagi dari papan). (keputusan Claude)
- 409: `REPLACE_NOT_BREAKDOWN`, `REPLACE_NO_FLEET`, `REPLACE_NOT_ELIGIBLE`, `REPLACE_ALREADY` (sudah ada penggantian terbuka), `REPLACE_RETURN_NOT_READY` (masih rusak), `REPLACE_RETURN_CHANGED` (fleet sudah diubah lewat Setting fleet).
- Demo reset menutup penggantian terbuka (fleet dan area muat kembali seed lewat `restoreSeedFleets`).

### PIN lock

- `recordPinFail`: `INCR` + `EXPIRE NX` dalam satu `MULTI`, jadi counter tidak pernah tanpa TTL (dulu crash di antara dua perintah = terkunci selamanya). Tes Redis sungguhan.

## Data

Migration baru `20261108080000_loader_replacement.sql`: tabel `loader_replacement` + index unik parsial `(breakdown_id) WHERE returned_at IS NULL` dan `(fleet_id) WHERE returned_at IS NULL`.

API: `GET /api/dispatch/replacements` dapat `kind: 'loader'` berisi rencana; `POST /api/dispatch/replace` menerima excavator; baru `POST /api/dispatch/replace/return { breakdownId }`. Semua `requireAccess('dispatch')`.

## Tes

Domain (split truk, rencana excavator, kalibrasi ganti excavator, SCN-05 dengan/tanpa truk rusak), worker (snapshot saran), DB (ganti + kembalikan + 409, demo reset), Redis (PIN), e2e `e2e/breakdown-replacement.spec.ts` (penanda truk + MF, excavator ganti + kembalikan).
