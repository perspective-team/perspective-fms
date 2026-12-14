# Gap flowchart v2 (tablet + dispatcher)

Audit 6 Nov 2026 terhadap FigJam "FMS user flow" v2. Alur operator: absen, P2H (selesai), ready, arahan penugasan, kerja, Shift selesai, konfirmasi, HM akhir. Alur dispatcher: master fleet, setting fleet, dispatcher config, pop up notif ke tablet. Nama file dan fungsi di bawah per working tree 6 Nov.

## 1. Absen (selesai 7 Nov 2026)

Selesai (spec `docs/superpowers/specs/2026-11-07-kehadiran-design.md`): layar Kehadiran `/attendance` per tanggal + shift (tepat waktu, terlambat, belum/tidak hadir, di luar jadwal, keterangan pulang/diganti/pindah, laci rincian, Excel); event `operator_changed` sehingga login/pulang langsung terlihat di Kehadiran, detail unit, dan kartu Dispatch (operator roster ditandai "terjadwal"); kotak cari "Operator lain crew ini" di tablet (label Pindah unit); operator simulasi ikut absen lewat `sim_operator_session` (worker menulis sesi `source = 'sim'` tanpa HM) dan seed histori 30 hari membuat sesi yang sama; semua cek "dipegang tablet" memakai `source = 'tablet'`; unit yang ditahan dilepas ke simulator di awal shift berikutnya. Sisa: login lewat API dari crew lain tidak ditolak (tampil "Di luar jadwal"), cuti/izin/sakit belum ada.

Kondisi sebelum (audit 6 Nov), untuk riwayat:

Ada:

- Login tablet (pilih nama + PIN) adalah satu-satunya catatan hadir: baris `operator_session` (unit, operator, shift, `login_at`, `hm_login` dari P2H, `logout_at`, `end_reason`, `summary`). Lihat `tablet.service.ts` (login) dan `tablet.repository.ts`.
- Crew tetap: DS = crew A, NS = crew B (`site.json`). `unit_roster` = operator default per unit per crew. Worker memakai operator sesi, kalau tidak ada pakai operator roster.

Belum ada:

- Layar control room hadir / belum hadir / telat per shift dan crew, dan laporan absen.
- Cek crew saat login: roster sudah menyaring crew (dua crew di 60 menit sebelum shift berikutnya), tapi login tidak menolak operator crew lain yang dipaksa lewat API. Login kedua menutup sesi lain sebagai `replaced` (sejak 7 Nov), tapi tanpa pemberitahuan ke operator lama.
- Login tidak sampai live ke control room: `operatorId` cuma ada di snapshot SSE, event `units` per detik tidak membawanya. Kriteria B1 baru kelihatan setelah muat ulang.
- Kode S07 "Tidak ada operator" sekarang dipakai untuk unit yang ditahan setelah Shift selesai, timeout, atau operator pindah unit (sejak 7 Nov).

Catatan: simulator dan seed tidak membuat `operator_session`, jadi di demo hampir semua unit akan tampil "belum hadir" kalau simulator tidak ikut membuat sesi.

## 2. Database material (selesai 7 Nov 2026, kecuali material di perintah dispatch)

Ada:

- Tabel `material` (OB Overburden BCM, COAL Batubara TON dari profil `coal` di `commodity-profiles.json`), sejak 7 Nov dengan jenis waste/product, aktif, urutan, dan warna (migration `20261108040000_material_master.sql`).
- FK material di `geofence`, `fleet` (wajib), `cycle` (tiap ritase membawa material), target per material, laporan produksi per material.
- API `/api/materials` (daftar, tambah, ubah, hapus dengan cek pemakaian), worker membaca material dari DB, laporan dan rasio per material, target Pengaturan untuk material mana pun, dispatch dan tablet tanpa OB/COAL mati.
- Payload truk per material sudah terisi: tabel `model_payload` (migration menyalin `equipment_model.specs->'payload'`, seed juga mengisinya).

- Tab Material di Master Data (tambah, ubah, aktif/nonaktif, hapus kalau belum dipakai, payload per model dump truck, gembok + alasan untuk jenis/satuan yang terkunci).
- Semua layar membaca daftar material: KPI strip (maksimal 3 kotak material + fuel ratio waste utama), Ringkasan, Produksi, BBM, kartu unit, feed kejadian, target Pengaturan, editor geofence, papan Dispatch. Palet grafik material `chart-1` sampai `chart-6`.

Belum ada:

- Material di perintah dispatch. Penugasan fleet baru dengan material pilihan sudah ada sejak 8 Nov lewat Setting fleet (bagian 3).

Catatan: material baru tidak butuh migration selama satuannya BCM/TON/WMT. Sejak 8 Nov volume ritase material baru sudah akurat, karena simulator membaca fleet dan `model_payload` dari DB.

## 3. Penugasan dispatcher ke operator (Setting fleet selesai 8 Nov 2026)

Selesai 8 Nov:

- Dispatcher membuat, mengubah, dan menghapus fleet di Dispatch > Setting fleet (pilih excavator, truk, titik buang, material; rute otomatis lewat graf jalan + angka perencanaan). Fleet disimpan di DB.
- Simulator membaca fleet dan `model_payload` dari DB (`apps/simulator/src/fleet-source.ts`, koneksi baca saja). File JSON cuma cadangan kalau `DATABASE_URL` kosong atau DB mati saat start.
- Cari pengganti untuk dump truck breakdown: truk rusak dikeluarkan dari fleet, pengganti dapat perintah `assign_fleet`.
- Volume ritase material baru sekarang akurat (payload per model dari DB).
- Jawaban Abel 8 Nov (spec `docs/superpowers/specs/2026-11-08-breakdown-replacement-design.md`): truk Breakdown/Maintenance tidak dihitung di MF dan saran dispatch (penanda di papan), Cari pengganti juga untuk excavator (ganti alat muat fleet + Kembalikan), satu titik muat/buang per fleet untuk sekarang.

Masih terbuka: material di perintah dispatch, beberapa titik muat/buang per penugasan, penugasan unit support dari layar, cek ritase di titik yang ditugaskan.

Kondisi sebelum (audit 6 Nov), untuk riwayat:

Ada:

- Fleet = 1 alat muat + 1 material + 1 titik muat + 1 titik buang + rute haul/return + kalibrasi, diisi dari `fleets.json` lewat seed.
- Di runtime dispatcher cuma bisa aktifkan fleet dan pindah truk antar fleet (drag di papan dispatch = order `assign_fleet`).
- Order lain: Standby S06, Lanjut kerja, isi BBM, ke workshop, `follow_route` (dari editor rute). `go_to` ada API tanpa tombol.
- Order sampai tablet lewat SSE `ui:unit:{id}`: kartu perintah + bunyi, Terima = ack. Saran dispatch dari worker tiap 60 detik.

Sesuai flow? Sebagian. Master fleet (seed), dispatcher config (drag truk), dan pop up notif (kartu perintah) sudah ada. Yang belum:

- "Setting fleet" di layar: pilih excavator, DT, titik muat, titik buang, material. Selesai 8 Nov.
- Penugasan dengan beberapa titik muat/buang.
- Penugasan untuk excavator dan unit support: sudah tampil di tablet (bagian 4), tapi belum bisa diubah dari layar. Excavator sejak 8 Nov lewat Setting fleet, unit support belum.
- Cek ritase benar terjadi di titik yang ditugaskan (sekarang alat muat dan material diambil dari geofence yang dilewati truk).

Catatan: waktu audit simulator membaca fleet dari `fleets.json`, bukan dari DB (`world.ts`, `engine.ts`); sejak 8 Nov dari DB (lihat di atas). Jenis order atau kolom baru = migration (CHECK `dispatch_order.kind`) + `ORDER_KINDS` + skema `cmd:sim`. Skenario SCN-05/06 dan langkah demo 7 bergantung pada `assign_fleet`.

## 4. Arahan penugasan di tablet (selesai 7 Nov 2026)

Selesai di branch `feat/flow-v2-next`. Rancangan: `docs/superpowers/specs/2026-11-07-arahan-penugasan-design.md`. Ringkas:

- Ready = Standby S06 tanpa status baru: login = Standby S04 (truk diam selama P2H), P2H lolos = Standby S06, tombol P2H jadi "Kirim P2H", kerja dimulai dari tombol Mulai kerja (`POST /api/tablet/start-work`).
- Kartu Arahan penugasan (8 Nov di panel kanan di atas Shift selesai, HP di bawah Ritase/Status; sejak meeting 11 Des unit yang punya penugasan melihatnya sebagai popup besar di tengah, cuma "Menunggu arahan dispatcher" yang tetap di panel kanan) lalu kartu yang sama jadi "Penugasan aktif": truk (fleet, alat muat + operatornya, titik muat ke buang, material, target rit, dari siapa + jam), excavator (truk yang ditugaskan, target produksi), unit support (tugas tetap dari `unit.role`), tanpa penugasan ("Menunggu arahan dispatcher"). Toast "Penugasan baru" saat fleet berubah.
- Penugasan diterima per sesi operator (`fleet_assignment.acknowledged_at/by`, migration `20261108030000_assignment_ack.sql`); papan Dispatch berlencana Siap + Belum diterima.
- Status saat Terima diperbaiki (pindah fleet, ikuti rute, ke titik, lanjut kerja = Operasi); ke titik/ikuti rute selesai saat unit tiba (deteksi worker). Simulator tidak menggerakkan atau mengganti status unit bertablet sendiri. Alasan status ikut event `units` (`rs`), jadi detail unit dan Armada di control room live.

Sisa dari bagian ini: tidak ada. Beberapa titik muat/buang per penugasan ada di bagian 3 (Setting fleet selesai 8 Nov).

## 5. Shift selesai + HM akhir (selesai 7 Nov 2026)

Selesai di branch `feat/tablet-p2h-breakdown`. Rancangan: `docs/superpowers/specs/2026-11-07-shift-selesai-toast-design.md`. Ringkas:

- Tombol Shift selesai di bar atas layar utama (merah + "Lewat n mnt" kalau lewat jam shift), lembar ringkasan + input HM akhir (cek di bawah HM awal, peringatan selisih besar + konfirmasi kedua), layar sukses. Menu > Keluar dihapus. Endpoint `GET /api/tablet/shift-summary` dan `POST /api/tablet/shift-end`.
- Sesi ditutup dengan `end_reason` (`shift_end`, `replaced`, `timeout`, `logout`), `summary` dibekukan, `hm_logout_source` (`operator` atau `next_operator`). Migration `20261107000000_shift_end.sql` (kolom baru + alert `hm_missing`).
- Operator lupa tutup: ditutup saat operator berikutnya login (`replaced`, HM akhir dari P2H berikutnya), atau oleh worker (`timeout`, shift selesai + 2 jam dan tablet sepi 30 menit) dengan alert "HM akhir belum diisi".
- Bug atribusi beres: setelah sesi ditutup unit ditahan tanpa operator (Standby S07), simulator menahan unit, worker tidak mencatat atas operator lama.
- Toast tablet untuk semua notifikasi (bagian "Permintaan Abel 7 Nov" di bawah).

Sisa dari bagian ini: tidak ada. HM sensor sengaja tidak dipakai (hm_login hanya dari P2H).

## Usulan urutan (satu per satu)

1. Selesai 7 Nov: Shift selesai + konfirmasi + HM akhir + tutup sesi otomatis (lihat bagian 5).
2. Selesai 7 Nov: Arahan penugasan di tablet + ready, pakai data yang sudah ada (lihat bagian 4).
3. Selesai 7 Nov: Material (tab Master material, payload per model, semua layar dan hitungan dari daftar material, lihat bagian 2). Sisa: material di perintah dispatch.
4. Selesai 7 Nov: Absen: layar Kehadiran di control room + sesi dari simulator dan seed (lihat bagian 1).
5. Selesai 8 Nov: Setting fleet oleh dispatcher + Cari pengganti, simulator membaca fleet dari DB (lihat bagian 3).

## Pertanyaan untuk Abel

- Ready: status baru, atau cukup Standby "Menunggu perintah" sampai perintah pertama diterima? Jawab Abel 7 Nov: cukup Standby S06.
- Satu penugasan perlu bisa beberapa titik muat/buang untuk demo? Jawab Abel 8 Nov: satu titik dulu.
- Setting fleet harus bisa diubah dispatcher di layar (simulator ikut diubah), atau cukup ditampilkan? Jawab Abel 7 Nov: bisa diubah, contoh kasus unit breakdown lalu dispatcher pilih pengganti yang standby. Selesai 8 Nov: Setting fleet + Cari pengganti (bagian 3).

Permintaan Abel 7 Nov untuk Shift selesai: tombol langsung di layar utama tablet (bukan di Menu), HM akhir diisi manual dulu, catat durasi jam kerja dan data shift lain, semua notifikasi yang masuk ke tablet tampil sebagai toast besar. Dikerjakan satu fitur per langkah. Shift selesai dan toast tablet selesai 7 Nov.

Catatan repo: proyek sedang dibangun ulang di `be-fms` / `fe-fms` (`docs/10-migration-plan.md`). Perubahan skema yang dibuat di repo demo ini harus ikut dicatat untuk repo baru.
