# Gap flowchart v2 (tablet + dispatcher)

Audit 6 Nov 2026 terhadap FigJam "FMS user flow" v2. Alur operator: absen, P2H (selesai), ready, arahan penugasan, kerja, Shift selesai, konfirmasi, HM akhir. Alur dispatcher: master fleet, setting fleet, dispatcher config, pop up notif ke tablet. Nama file dan fungsi di bawah per working tree 6 Nov.

## 1. Absen

Ada:

- Login tablet (pilih nama + PIN) adalah satu-satunya catatan hadir: baris `operator_session` (unit, operator, shift, `login_at`, `hm_login`). Lihat `tablet.service.ts` (login) dan `tablet.repository.ts`.
- Crew tetap: DS = crew A, NS = crew B (`site.json`). `unit_roster` = operator default per unit per crew. Worker memakai operator sesi, kalau tidak ada pakai operator roster.

Belum ada:

- Layar control room hadir / belum hadir / telat per shift dan crew, dan laporan absen.
- Cek crew/shift saat login (sekarang cuma operator aktif + PIN). Login kedua menutup sesi lain tanpa pemberitahuan.
- Login tidak sampai live ke control room: `operatorId` cuma ada di snapshot SSE, event `units` per detik tidak membawanya. Kriteria B1 baru kelihatan setelah muat ulang.
- Kode S07 "Tidak ada operator" tidak dipakai di mana pun.

Catatan: simulator dan seed tidak membuat `operator_session`, jadi di demo hampir semua unit akan tampil "belum hadir" kalau simulator tidak ikut membuat sesi.

## 2. Database material

Ada:

- Tabel `material` (OB Overburden BCM, COAL Batubara TON dari profil `coal` di `commodity-profiles.json`).
- FK material di `geofence`, `fleet` (wajib), `cycle` (tiap ritase membawa material), target per material, laporan produksi per material.

Belum ada:

- API, CRUD, dan tab Master untuk material.
- Material di perintah dispatch dan di tablet.
- OB/COAL ditulis mati di layar laporan (`production-view`, `overview-view`, `fuel-view`, `reports.controller`), dispatch (`dispatch.service`, `worker/dispatch`), dan live (`unit-detail`, `connector`).

Catatan: material baru tidak butuh migration selama satuannya BCM/TON/WMT, tapi layar yang menulis mati OB/COAL harus dibereskan dulu, dan payload truk per material perlu diisi.

## 3. Penugasan dispatcher ke operator

Ada:

- Fleet = 1 alat muat + 1 material + 1 titik muat + 1 titik buang + rute haul/return + kalibrasi, diisi dari `fleets.json` lewat seed.
- Di runtime dispatcher cuma bisa aktifkan fleet dan pindah truk antar fleet (drag di papan dispatch = order `assign_fleet`).
- Order lain: Standby S06, Lanjut kerja, isi BBM, ke workshop, `follow_route` (dari editor rute). `go_to` ada API tanpa tombol.
- Order sampai tablet lewat SSE `ui:unit:{id}`: kartu perintah + bunyi, Terima = ack. Saran dispatch dari worker tiap 60 detik.

Sesuai flow? Sebagian. Master fleet (seed), dispatcher config (drag truk), dan pop up notif (kartu perintah) sudah ada. Yang belum:

- "Setting fleet" di layar: pilih excavator, DT, titik muat, titik buang, material.
- Penugasan dengan beberapa titik muat/buang.
- Penugasan untuk excavator dan unit support.
- Cek ritase benar terjadi di titik yang ditugaskan (sekarang alat muat dan material diambil dari geofence yang dilewati truk).

Catatan: simulator membaca fleet dari `fleets.json`, bukan dari DB (`world.ts`, `engine.ts`). Jenis order atau kolom baru = migration (CHECK `dispatch_order.kind`) + `ORDER_KINDS` + skema `cmd:sim`. Skenario SCN-05/06 dan langkah demo 7 bergantung pada `assign_fleet`.

## 4. Arahan penugasan di tablet

Ada:

- Panel kanan "Menuju" (titik muat atau buang tergantung muatan, atau tujuan `follow_route`), jarak + ETA, Ritase x / target kalibrasi.
- Kartu perintah hilang setelah Terima.
- State tablet sudah membawa `loaderUnitId`, `materialCode`, `loadName`, `dumpName`, tapi alat muat dan material tidak ditampilkan.

Belum ada:

- Langkah atau status ready (sekarang "Mulai kerja" di P2H langsung membuat unit Operasi).
- Panel "Arahan penugasan" yang tetap tampil: alat muat, muat ke buang, material, target, dari siapa dan jam berapa.
- Excavator bertablet selalu "Menunggu perintah" karena tidak punya `fleet_assignment`.

Catatan: status `ready` baru = migration (CHECK `unit_state_log.status`) + mengubah model waktu. Alternatif murah: Standby S06 "Menunggu perintah" sampai perintah pertama diterima. `e2e/i18n.spec.ts` dan `scripts/capture.mjs` melewati login dan P2H, jadi ikut diubah.

## 5. Shift selesai + HM akhir

Ada:

- Menu > Keluar langsung logout tanpa konfirmasi. `hm_logout` diisi HM sensor (atau null). Simulator mengambil alih unit.
- Di pergantian shift simulator memakai operator roster dan menahan unit 30 menit Standby S04.

Belum ada:

- Tombol Shift selesai, modal konfirmasi, input HM akhir, cek HM akhir >= HM awal, ringkasan shift, status unit setelah selesai.

Bug: sesi operator tidak pernah ditutup di pergantian shift dan worker tetap memakai operator sesi, jadi ritase shift berikutnya tercatat atas operator shift sebelumnya. Sesi yang ditutup paksa oleh login lain tidak punya `hm_logout`.

Catatan: HM akhir dasar tidak butuh migration (kolom `hm_logout` sudah ada). Menyimpan HM ketikan terpisah dari HM sensor, atau alasan selesai, butuh migration.

## Usulan urutan (satu per satu)

1. Shift selesai + konfirmasi + HM akhir + tutup sesi otomatis di pergantian shift. Kecil, tanpa migration, sekalian membereskan bug di atas.
2. Arahan penugasan di tablet + ready, pakai data yang sudah ada.
3. Material: tampil di penugasan + tab Master material, buang OB/COAL yang ditulis mati.
4. Absen: layar hadir / belum hadir di control room + sesi dari simulator.
5. Setting fleet oleh dispatcher. Paling besar karena simulator harus membaca fleet dari DB.

## Pertanyaan untuk Abel

- Ready: status baru, atau cukup Standby "Menunggu perintah" sampai perintah pertama diterima? Jawab Abel 7 Nov: cukup Standby S06.
- Satu penugasan perlu bisa beberapa titik muat/buang untuk demo? Belum dijawab.
- Setting fleet harus bisa diubah dispatcher di layar (simulator ikut diubah), atau cukup ditampilkan? Jawab Abel 7 Nov: bisa diubah, contoh kasus unit breakdown lalu dispatcher pilih pengganti yang standby.

Permintaan Abel 7 Nov untuk Shift selesai: tombol langsung di layar utama tablet (bukan di Menu), HM akhir diisi manual dulu, catat durasi jam kerja dan data shift lain, semua notifikasi yang masuk ke tablet tampil sebagai toast besar. Dikerjakan satu fitur per langkah.

Catatan repo: proyek sedang dibangun ulang di `be-fms` / `fe-fms` (`docs/10-migration-plan.md`). Perubahan skema yang dibuat di repo demo ini harus ikut dicatat untuk repo baru.
