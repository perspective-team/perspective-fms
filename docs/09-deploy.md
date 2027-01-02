# Deploy ke server

> **Server yang datanya masih satu database per site (sebelum 24 Des 2026) tidak boleh langsung di-update.** Datanya dipindah
> dulu lewat [`docs/17-pindah-multi-site.md`](17-pindah-multi-site.md), satu per satu, sesudah Abel bilang boleh.
>
> **Sebelum versi ini di-merge ke `main`, kunci dulu versi server** (langkah A1 di panduan itu). Push ke `main` membuat image
> `latest` yang baru, dan server menarik `latest` setiap `make up-prod`. Kode di server masih versi lama, jadi aplikasinya gagal
> menyala, walaupun tidak ada yang menjalankan `git pull`.
>
> Kalau sudah telanjur gagal menyala: isi `FMS_IMAGE_TAG=sha-<versi lama>` di `.env`, lalu `make up-prod` lagi. Datanya tetap utuh.

Image dibuat GitHub Actions dan disimpan di GHCR. Server tidak build apa pun, cukup `make up-prod`.
Alur: push ke `main`, workflow `Build images` jalan (cek kode, lalu build), server `make up-prod`. Push yang cuma mengubah `docs/` atau file `.md` tidak memicu build; build manual bisa lewat tombol "Run workflow" (workflow_dispatch). PR ke `main` cuma menjalankan `pnpm check`, tanpa build image. `make site-db-test` tidak jalan di CI: jalankan sendiri di laptop sebelum merge yang menyentuh `infra/db` atau `scripts/site-db.sh`.
Server diurus Bang Aldyn. Repo ini cuma menyiapkan image di GHCR dan panduan ini.
Sejak 5 Nov 2026 `make deploy` berganti nama jadi `make up-prod`, dan `make seed-docker` jadi `make seed-prod`. Isinya sama dong.

## Pasang pertama kali

Server: Ubuntu 24.04 dengan Docker Engine 26 ke atas dan Docker Compose 2.25.0 ke atas (folder peta per site butuh `subpath`, Compose
2.24.7 menolak berkasnya; dicek 25 Des 2026 lewat `config --images worker`). Batas memori container: db, redis, dan web masing-masing 1 GB,
lalu tiap site 3,5 GB (worker 1, simulator 0,5, `mapconv` 2). Itu batas atas, bukan pemakaian biasa; kebutuhan nyatanya ikut hasil tes
beban di `docs/07-simulator.md` bagian 13. Semua perintah dijalankan di server.

```bash
sudo apt install -y make
git clone git@github.com:perspective-team/perspective-fms.git
cd perspective-fms
make .env
```

`make .env` menyalin `.env.example` dan langsung mengisi `SESSION_SECRET` acak. Web menolak start kalau `SESSION_SECRET` masih nilai contoh.

Ubah di `.env` sebelum lanjut:

| Key                                         | Isi                                                                                                                                                                                                           |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SESSION_SECRET`                            | sudah acak dari `make .env`; kalau isi manual, hasil `openssl rand -hex 32`                                                                                                                                   |
| `POSTGRES_PASSWORD`                         | password baru. Kalau DB sudah pernah dibuat di server ini, pakai password lama atau DB tidak bisa dibuka                                                                                                      |
| `DEMO_PANEL_ENABLED`                        | `false` kalau Demo Panel tidak boleh terbuka. Masuk cepat diatur terpisah (Pengaturan > Umum)                                                                                                                 |
| `SIM_ENABLED`                               | `false` kalau data datang dari alat asli, lalu `make up-prod`. Berlaku untuk simulator semua site di server itu                                                                                               |
| `TRUST_PROXY`                               | `true` hanya kalau web di belakang reverse proxy sendiri (baca `X-Forwarded-For`). `false` = IP di Log aktivitas "Tidak diketahui"                                                                            |
| `FMS_DB_PASSWORD_*`                         | jangan diisi manual: password acak tiap akun database, ditulis skrip. Daftar site ada di database (`core.site`), bukan di `.env`                                                                              |
| `FMS_DB_HOST`, `FMS_DB_PORT`, `FMS_DB_NAME` | biarkan seperti contoh (`localhost`, kosong, `fms_app`). `FMS_DB_NAME` tidak boleh nama database lama atau bawaan Postgres (`postgres`, `template0`, `template1`). Di dalam Docker diisi `docker-compose.yml` |
| `FMS_BRAND`                                 | opsional: ditulis `make brand BRAND=<id>` (nama + logo dari `data/brands`; kosong = `btp`)                                                                                                                    |
| `LEGACY_TABLET_SITE`                        | isi sebelum rilis kalau ada tablet Android yang alamat servernya tanpa nama site: id site untuk `/tablet`, `/api/tablet/*`, dan `/api/map/*` tanpa awalan. Kosong = 404, lihat Alamat per site                |
| `MCEASY_WEBHOOK_SECRET`                     | opsional, GPS McEasy: secret yang sama dengan di McEasy, untuk cek signature. Secret dan token dua-duanya kosong = penerima GPS (`ingest`) tidak menyala                                                      |
| `MCEASY_SIGNATURE_MODE`                     | kosong = signature wajib. `log` = cuma dicatat, untuk uji coba saja                                                                                                                                           |
| `MCEASY_WEBHOOK_TOKEN`                      | bagian rahasia di ujung alamat webhook, minimal 32 karakter. Wajib selama mode `log`                                                                                                                          |
| `INGEST_PORT`                               | port `ingest` di server ini. Kosong = 3210                                                                                                                                                                    |
| `SEED_GPS_UNITS`                            | opsional: unit ber-GPS asli yang dibuat seed, `<site>:<kode unit>:<imei>[:<id model>]`, dipisah koma. Data kendaraan asli cuma di `.env`, jangan di-commit                                                    |
| `GPS_ONLY_SITES`                            | opsional: site yang isinya cuma unit `SEED_GPS_UNITS`, tanpa unit demo dan simulator. Isi sebelum `make site-add`                                                                                             |

`DATABASE_URL`, `APP_DB`, `FMS_SITE`, dan `FMS_REDIS_DB` dari `.env` versi lama tidak dipakai lagi, boleh dihapus.

Opsional: `FMS_IMAGE_TAG` (kosong = `latest`, isi `sha-xxxxxxx` untuk balik ke versi lama) dan `FMS_IMAGE_PREFIX` (default `ghcr.io/perspective-team/perspective-fms`).

Login ke GHCR sekali saja. Token dibuat di GitHub: Settings, Developer settings, Personal access tokens (classic), izin `read:packages`. Akun harus punya akses ke repo.

```bash
docker login ghcr.io -u USERNAME-GITHUB
```

Siapkan akun developer dulu: isi `DEVELOPER_PASSWORD` di `.env` (12 karakter ke atas) sebelum `make site-add`, atau jalankan `make user-add-prod` sesudahnya (bagian Akun developer dan Admin pusat). Tanpa itu yang ada cuma akun demo, saklar Masuk cepat bawaannya mati, jadi tidak ada yang bisa masuk ke control room.

Unduh image, buat site pertama (sekalian diisi data awal), lalu jalankan aplikasi. Pilihan site: `bka`, `wbn`, `mbma`.

```bash
scripts/site-service.sh images pull   # sebelum site-add: data awal diisi lewat image worker
make site-add SITE=bka
make up-prod
```

`make up-prod` tidak pernah membuat site sendiri: kalau belum ada site dia berhenti dan mencetak perintah yang harus dijalankan. Kalau seed suatu site belum selesai atau belum ada unit, di akhir muncul "PERHATIAN" dengan perintah perbaikannya.

`make seed-prod SITE=<id>` mengisi ulang data satu site dari awal, jadi hanya untuk mengulang data demo, bukan update biasa. `SITE` wajib. Worker dan simulator site itu yang sedang jalan di-restart sendiri sesudahnya. Web tidak di-restart, cache-nya basi paling lama 10 detik. Data site lain, akun, dan password tidak berubah. Kode master baru (mis. kode standby S11 sampai S13 dan kode Idle F/R/P di 6 Nov) tidak butuh `make seed-prod`: kodenya ikut migration, lihat Update versi.

Web jalan di port 3200 (ganti lewat `WEB_DOCKER_PORT` di `.env` kalau bentrok; `WEB_PORT` cuma dipakai `make dev`). Buka port itu di firewall. Postgres dan Redis hanya terbuka di `127.0.0.1`. Aplikasi belum memakai HTTPS.

## Update versi

Server yang datanya masih di database lama: jangan pakai bagian ini, ikuti `docs/17-pindah-multi-site.md`.

Tunggu workflow `Build images` hijau di tab Actions, lalu:

```bash
git pull
make up-prod
```

Aturan update:

- **Web dan semua site selalu dari commit yang sama.** Update cuma lewat `make up-prod`, tidak pernah `docker compose pull` sendiri. `make up-prod` menarik semua image dulu, lalu berhenti sebelum migration kalau versi web, worker, dan simulator beda.
- **`make up-prod` menyalakan lagi site yang dimatikan dengan `make site-down`.** Site yang mau mati terus: `make psql`, lalu `UPDATE core.site SET is_active = false WHERE id = '<id>';`, dan `make site-down SITE=<id>`.
- **Migration baru tidak boleh membuang kolom yang masih dipakai versi sebelumnya.** Kolomnya dibuang di rilis berikutnya, supaya `FMS_IMAGE_TAG` bisa dimundurkan satu versi.
- **Migration `core` jalan tanpa web diganti** (`make migrate`, `make infra-base`, atau perintah lain yang memanggilnya): nyalakan ulang web, `docker compose --profile app restart web`. Web menyimpan daftar role, dan daftar yang lama membuat Admin pusat dapat 403. `make up-prod` ke versi baru sudah mengganti web sendiri.

Saklar Masuk cepat (25 Des 2026): bawaannya mati, jadi sesudah update ini akun demo (`demo1234`) tidak bisa masuk dan yang sedang masuk keluar. Menyalakannya: masuk sebagai `developer`, Pengaturan > Umum > Masuk cepat. Belum punya akun developer: buat dulu dengan `make user-add-prod` (bagian Akun developer dan Admin pusat). `make seed-prod` tidak mengubah saklar ini, `make seed` di laptop menyalakannya.

Sesudah update, jalankan `make up-prod` (laptop: `make up`) dulu sebelum seed apa pun. `make seed-prod` memakai image yang ada di server, dan sesudahnya cuma me-restart container yang sedang jalan dengan versi dan isi `.env` yang lama.

Cek versi yang jalan: login, klik nama di bar atas, menu profil menampilkan "Versi" + 7 huruf commit dan "Build" + jam build (dari build-arg `APP_VERSION`/`BUILD_TIME` workflow `Build images`). Huruf itu harus sama dengan hasil `git rev-parse --short origin/main` di server (atau commit terakhir `main` di GitHub). Masih versi lama = image belum tertarik: cek workflow sudah hijau, lalu ulangi `make up-prod`. Tulisan "Versi dev" berarti image dibangun lokal (`make up`), bukan dari GHCR.

`make up-prod` menjalankan migration schema `core`, lalu tiap site yang terdaftar. Image baru ditarik dan versinya dicek dulu, baru migration, baru web dan worker diganti. Kegagalan sebelum web diganti menghentikan perintahnya. Sesudah itu, site yang gagal dinyalakan dilewati, site lain tetap dinyalakan, dan perintahnya gagal di akhir dengan menyebut site itu. Jadi kode master baru yang wajib ada (contoh kode standby dan Idle tablet 6 Nov 2026, migration `20261108000000_delay_codes_idle.sql`) ikut masuk tanpa menghapus data. Jangan pakai `make seed-prod` untuk update biasa karena mengganti seluruh data site itu.

Catatan per tanggal di bawah ini riwayat. Yang sebelum 24 Des 2026 menulis "isi database", artinya sekarang: data satu site, `make seed-prod SITE=<id>`.

Batas hauler per fleet (25 Des 2026): migration `20261226050000_fleet_limit_setting.sql` menambah key `fleet_limit` ke `site_setting` tiap site. Tanpa seed, bawaan 60, diubah developer di Pengaturan > Umum. Migration `20261226060000_dispatch_order_open_indexes.sql` menambah dua index di `dispatch_order` supaya papan Dispatch tetap cepat dengan riwayat perintah yang panjang.

Satu database `fms_app` (24 Des 2026, multi-site tahap 1): akun, role, dan menu per role pindah ke schema `core` (`infra/db/core/20261224000000_core.sql`) dan berlaku untuk semua site. Role baru Admin pusat. Menu per role cuma bisa disimpan Admin pusat dan developer. Butuh pemindahan data: `docs/17-pindah-multi-site.md`.

Hak akses (7 Nov 2026): migration `20261108010000_role_access.sql` membuat tabel `role` + `role_access` dan mengisi hak akses bawaan semua role tanpa seed ulang. Admin tidak lagi `*`: admin dapat semua menu kecuali Hak akses dan Jam shift (sejak 14 Nov, migration `20261114120000_admin_access_shifts.sql`, admin juga dapat keduanya). Akun developer tidak ikut migration, buat sekali lewat bagian Akun developer di bawah.

Jam shift (7 Nov 2026): migration `20261108020000_shift_schedule.sql` membuat tabel `shift_schedule` dan mengisi versi awal (DS 06:00, NS 18:00, ISHOMA 11:30 / 23:30) tanpa seed ulang, jadi data lama tetap dihitung dengan jam lama. Menu Jam shift default developer dan admin (admin sejak 14 Nov). Worker menulis ulang `shift:schedule` di Redis saat start, jadi Redis restart tidak menghilangkan jadwal.

Master material (7 Nov 2026): migration `20261108040000_material_master.sql` menambah kolom material (jenis waste/product, aktif, urutan, warna, jejak ubah), lalu membuat tabel `model_payload` dan mengisinya dari payload lama di `equipment_model.specs`. Data lama ikut terisi, jadi tidak perlu `make seed-prod`.

Kehadiran (8 Nov 2026): migration `20261108050000_attendance.sql` menambah kolom `operator_session.source` (`tablet` atau `sim`) + index per shift, dan `20261108060000_attendance_access.sql` memberi menu Kehadiran ke dispatcher, safety, manager, dan admin. Tidak perlu seed ulang: sesi operator simulasi mulai tercatat sejak worker baru jalan. Riwayat kehadiran hari-hari sebelumnya baru ada setelah `make seed-prod` (yang mengganti seluruh isi database).

Operator (13 Nov 2026): migration `20261113140000_operator_photo.sql` menambah `operator.photo`, `photo_mime`, `photo_updated_at`, index unik NIK (`employee_no`), dan memberi menu Operator ke dispatcher, safety, manager, dan admin. Foto tidak ikut seed: `make seed-prod` mengganti seluruh isi database, jadi foto yang sudah diunggah hilang.

Setting fleet (8 Nov 2026): migration `20261108070000_fleet_setting.sql` menambah `fleet.created_at`, `created_by`, `updated_by`, index unik nama fleet (tanpa beda huruf besar/kecil), satu alat muat dan satu area muat per fleet aktif, serta `fleet_assignment.breakdown_id` (tautan pengganti breakdown). Tidak perlu seed. Migration gagal kalau database server sudah punya dua fleet dengan nama sama, atau dua fleet aktif dengan excavator atau area muat yang sama: rapikan dulu fleet itu, lalu ulangi `make up-prod`. Simulator sekarang membaca fleet dari database (koneksi baca saja, tidak pernah menulis), jalan sesudah `db` sehat, dan kalau database tetap tidak bisa dihubungi sekitar 30 detik dia pakai file seed.

Cari pengganti excavator (8 Nov 2026): migration `20261108080000_loader_replacement.sql` membuat tabel baru `loader_replacement` (masih kosong) + 2 index unik parsial (satu penggantian terbuka per breakdown dan per fleet). Tidak ada seed dan tidak menyentuh data lama, jadi cukup `make up-prod`. Demo reset menutup penggantian yang masih terbuka.

Menu Unit (12 Nov 2026): migration `20261112000000_units_access.sql` memberi kunci `units` ke dispatcher, safety, manager, maintenance, admin. Tidak perlu seed. Cache hak akses web dikunci versi Redis, jadi kalau menu belum muncul setelah `make up-prod`, naikkan versinya: `docker compose exec redis redis-cli -n 0 INCR access:version`.

Site Editor (12 Nov 2026): migration `20261112010000_site_editor_access.sql` memberi kunci `site_editor` ke dispatcher dan admin, serta ke role lain (termasuk role custom dari menu Hak akses) yang sudah punya `geofences`. Cabut lewat menu Hak akses kalau tidak diinginkan. Tidak perlu seed. Kalau menu Editor belum muncul setelah `make up-prod`, jalankan `docker compose exec redis redis-cli -n 0 INCR access:version`.

Laporan internal/eksternal (25 Des 2026): `make up-prod` menjalankan migration `20261225000000_haul_plan.sql`, lalu **sekali** `make haul-fill-prod SITE=mbma` untuk mengisi kelompok unit/fleet dan plan bulanan dari profil site itu. Cuma mengisi yang kosong, tidak menghapus apa pun, tidak perlu seed. Tanpa langkah kedua, tab internal/eksternal tidak muncul.

Menu Performance (26 Des 2026): `make up-prod` menjalankan migration `20261226000000_performance_access.sql` (schema site) dan core `20261226060000_performance_access.sql`; role yang boleh membuka Ringkasan otomatis dapat Performance. Data profil `mbma` juga berubah (trip internal 13 sampai 20 Des yang tadinya hilang), jadi data site MBMA perlu `make seed-prod SITE=mbma` sekali. Seed mengosongkan data site itu, termasuk plan hasil import dan perubahan manual.

Geofence berpasangan (13 Nov 2026, Site Editor S2): migration `20261113100000_paired_geofence.sql` menambah tipe `destination`, kolom `geofence.parent_id`, fungsi `fms_destination_box`, dan langsung membuat kotak kuning untuk tiap area front/Processor yang dipotong jalan (data seed: 9 kotak). Cukup `make up-prod`, tidak perlu `make seed-prod`. Worker dan simulator ikut image baru dari `up-prod` (aturan 2 kotak, antri di jalan masuk). Ritase sebelum 13 Nov tidak dihitung ulang.

Jalan custom + STA (13 Nov 2026, Site Editor S4): migration `20261113110000_custom_roads.sql` menambah kolom `source`, `is_active`, dan audit di `road_node`/`road_segment`, tabel `road_point` (STA manual dan rambu S5), dan mengganti `fms_destination_box` supaya cuma memakai ruas aktif. Cukup `make up-prod` (migration jalan sendiri), tidak perlu seed. Worker dan simulator dari image baru memuat jalan dari DB dan memuat ulang sendiri saat jalan diubah di Site Editor. Perhatian: `make seed` dan `make seed-prod` mengosongkan jalan buatan editor dan STA manual (ruas yang sudah dipecah kembali utuh seperti file site).

Rambu + import DXF (13 Nov 2026, Site Editor S5): tidak ada migration (rambu memakai tabel `road_point` dari S4). Cukup `make up-prod`; image web baru membawa dependency `dxf-parser`. Worker dan simulator dari image baru membaca rambu batas speed dan memuat ulang sendiri saat rambu diubah. Perhatian: `make seed` dan `make seed-prod` juga mengosongkan rambu dan hasil import DXF. Di laptop (`make dev`), worker dan simulator yang sudah jalan sebelum update harus di-restart sekali supaya rambu batas speed dipakai overspeed dan truk simulasi.

Feedback 14 Nov 2026: migration `20261114100000_corrective_action.sql` (Tindakan perbaikan), `20261114120000_admin_access_shifts.sql` (admin dapat Hak akses + Jam shift), dan `20261114130000_breakdown_hm_source.sql` (HM breakdown manual). Cukup `make up-prod`. Truk cadangan DT-108 + DT-214 dan 8 operator cadangan (40 unit, 84 operator; sejak 9 Des 35 unit karena excavator dibuang) baru masuk setelah `make seed-prod` (isi DB diganti). Tema terang control room tidak butuh langkah server (pilihan disimpan di browser).

Audit Tahap 1 dan 2 (15 Nov 2026): migration `20261115000000_worker_idempotency.sql` (kunci unik tabel turunan worker, baris kembar lama dibuang), `20261115010000_breakdown_one_open.sql` (satu breakdown terbuka per unit; breakdown kembar lama yang lebih tua otomatis ditutup `resolved`, `breakdown_open_idx` diganti) dan `20261115020000_message_client_id.sql` (kolom `message.client_id`). Cukup `make up-prod`. Audit Tahap 3 dan 4: `20261115200000_state_daily_rebuild.sql` (mengosongkan `unit_state_daily` sekali, worker mengisi ulang dalam beberapa menit), `20261115300000_master_updated_at.sql`, `20261115300100_trail_hourly.sql` (terisi sendiri oleh worker) dan `20261115400000_audit_indexes.sql` (10 index baru; membuang `unit_state_log_shift_idx`, `alert_roles_gin`, `overspeed_event_geom_gix`; di tabel besar CREATE INDEX mengunci tulis sebentar). Redis sekarang memakai AOF + volume `redis_data`; container Redis dibuat ulang sekali saat update, dan `make db-reset` (`down -v`) ikut menghapus volume itu. Audit bonus (17 Nov, PR #11): tanpa migration dan tanpa setelan baru, ikut naik di langkah yang sama.

Update fitur checklist (20 Nov 2026): migration `20261120100000_left_dump_loaded_alert.sql` (tipe alert `left_dump_loaded`). Cukup `make up-prod`, tidak perlu seed. Image worker dan simulator baru membawa alert fatigue dari dashcam dan alert "keluar area buang bermuatan".

Update kamera (26 Nov 2026): tanpa migration, cukup `make up-prod`. Image web bertambah ~12 MB karena 8 mp4 demo di `apps/web/public/media/cameras/` ikut ter-copy.

Log aktivitas (27 Nov 2026): migration `20261127010000_activity_log_indexes.sql` menambah 4 index (`audit_log_ts_idx`, `audit_log_auth_ts_idx`, `operator_session_login_idx`, `operator_session_logout_idx`), jalan sendiri di `make up-prod`. Tidak perlu seed dan tidak ada baris `role_access` baru: menu cuma untuk developer. Worker mulai menghapus log masuk/keluar/login gagal yang lebih dari 90 hari. Kolom IP di Log aktivitas cuma terisi kalau `TRUST_PROXY=true` (web di belakang reverse proxy); kalau tidak, tampil "Tidak diketahui".

Profil WBN semua ton (3 Des 2026): migration `20261203000000_waste_ton_unit.sql` jalan sendiri di `make up-prod` (waste boleh BCM atau TON), lalu `make seed-prod SITE=wbn` supaya data WBN pakai ton dan payload 35 t per rit (isi DB diganti).

Profil nikel WBN (1 Des 2026): tiga migration jalan sendiri di `make up-prod`: `20261201000000_nickel_profile.sql` (7 kelas unit baru `adt`, `wheel_loader`, `compactor`, `tower_light`, `genset`, `manhaul`, `support`; `operator_session.source` boleh `import`; `cycle.meta`, `refuel_event.location_name`; key `site_setting` `site_profile`), `20261201000100_p2h_template.sql` (tabel `p2h_template`, `p2h_item`) dan `20261201000200_p2h_danger_codes.sql` (kolom `p2h_template.danger_codes`). Template P2H cuma diisi seed, jadi sesudah migration saja tablet belum punya formulir P2H (unit cuma diminta HM awal) sampai `make seed-prod` (isi DB diganti). Env `SITE_TZ` dan `SITE_CONFIG_PATH` dihapus (tidak ada lagi di `.env.example`, boleh dibuang dari `.env` server); zona waktu ikut profil site. `data/source/` (Excel mentah klien) tidak ikut image karena dibuang `.dockerignore`. Simulator profil wbn menjalankan 122 unit (61 ADT + 61 excavator, sejak 2 Des; unit lain dibuang karena GPS klien cuma di dua jenis itu, perlu `make seed-prod` lagi supaya DB server ikut; sejak 9 Des tinggal 61 ADT): start stack minimal 10 menit sebelum demo dan cek log worker `live: true` (pemanasan ±2,5 menit di MacBook M2, bisa 2 sampai 3 kali lebih lama di server 2 vCPU).

Meeting 11 Des dan update tablet (15 Des 2026): dua migration jalan sendiri di `make up-prod`, `20261214000000_session_hm_system.sql` (HM Shift selesai diambil sistem, sumber `system`) dan `20261214000100_drop_display_setting.sql` (pilihan zona waktu tampilan dihapus, semua jam zona profil site). Tidak perlu seed, tidak ada env baru. Update 15 Des sesudahnya tanpa migration: perintah dispatch di tablet jadi popup di tengah yang menahan layar sampai Terima, peta tablet tidak goyang saat unit diam, semua dropdown jadi `SearchSelect` (kolom cari di atas), filter waktu seragam `PeriodRange` (Shift ini, Hari ini, Rentang tanggal) di semua halaman laporan, Alert, Log aktivitas, detail unit, dan Playback, plus versi aplikasi di menu profil (cek di Update versi). Tautan lama dengan `?period=7d`, `30d`, atau `mtd` tetap jalan. Web, worker, dan simulator naik bareng.

Fleet dikunci front (9 Des 2026): migration `20261209000000_fleet_front_key.sql` jalan sendiri di `make up-prod` (`fleet.loader_unit_id` boleh null, `load_geofence_id` wajib, index satu excavator per fleet aktif dibuang). Data juga berubah: unit excavator dibuang dari data demo (bka 5, WBN 61) dan area front membawa waktu muat per truk (`props.load_min`). Itu baru masuk lewat `make seed-prod` (`SITE=<id>` wajib), yang mengganti seluruh isi database: jalan dan area hasil Site Editor, foto operator, dan histori server ikut hilang. Tanpa seed, fleet lama di server masih menunjuk excavator dan EX tetap tampil di peta.
Assign dari detail unit (6 Des 2026): migration `20261206000000_unit_assign.sql` (kolom `fleet_assignment.dump_geofence_id`, CHECK `dispatch_order.kind` dapat `next_dump`, `next_load`, `load_now`, `dump_now`) jalan sendiri di `make up-prod`, tidak perlu seed, tidak ada env baru. Web, worker, dan simulator naik bareng (image dari commit yang sama). Rollback migration menghapus perintah 4 jenis itu.

Import peta site (4 Des 2026): migration `20261204000000_site_map_import.sql` (tabel `site_basemap` dan `site_overlay`) jalan sendiri di `make up-prod`, tidak perlu seed. Tidak ada image baru di GHCR dan tidak ada env wajib baru, tapi ada empat hal baru di server: (1) image worker naik ~390 MB karena membawa GDAL (`make up-prod` menarik lebih banyak sekali ini), (2) service baru `mapconv` memakai image worker yang sama dan jalan otomatis lewat `make up-prod`, `mem_limit` 2 GB dan 1 CPU, jadi siapkan RAM kosong sekitar 2 GB lagi (total batas semua service sekarang 6,5 GB) dan konversi file besar memakai 1 CPU penuh beberapa menit (server 2 vCPU: web dan worker tetap jalan di CPU satunya), (3) volume Docker baru `site_maps` (dibuat otomatis, isinya file peta upload), (4) network internal baru `internal` (tanpa internet) untuk `mapconv`. Detail, backup, dan batas ada di bagian Peta dasar upload di bawah. Peta dasar baru baru ada setelah client upload dari Site Editor tab Peta, jadi sebelum itu tampilan peta tidak berubah.

Koreksi data control room dan Koreksi & tutup shift (25 Des 2026): tiga migration, `20261227000000_ccr_corrections.sql` (per site: catatan tutup shift, `unit.hm_offset`, tipe alert `standby_moving`), `20261227010000_unit_hm_set.sql` (per site: `unit.hm_set`, `unit.hm_set_at`), dan `20261226050000_cutover_access.sql` (core: menu `cutover` untuk dispatcher, admin, dan central_admin). Jalan sendiri di `make up-prod`, tidak perlu seed, tidak ada env baru. Web, worker, dan simulator harus naik bareng. Menu belum muncul: naikkan versi cache hak akses seperti di bagian Menu Unit.

Approval P2H (30 Des 2026): dua migration, `20261230000000_p2h_submission.sql` (per site) dan `20261230000000_p2h_access.sql` (core, kunci `p2h` untuk admin dan central_admin). **Sesudah versi ini jalan, unit bertablet tidak bisa mulai kerja sampai P2H-nya disetujui.** Sebelum `make up-prod`:

1. Pastikan ada 1 orang per shift dengan akses **Approval P2H** (Hak akses, atau role buatan sendiri "Approval"). Admin dan admin pusat jadi cadangannya. Kalau tidak ada yang menyetujui, semua unit bertablet tertahan.
2. Aplikasi Android belum punya layar menunggu, QR, dan alasan ditolak: pakai tablet web, atau pasang APK barunya dulu.
3. Naikkan di pergantian shift. Operator yang sudah kerja tidak terpengaruh (sesi lama tidak punya baris approval).
4. QR memakai alamat yang dipakai tablet membuka aplikasi. Kalau tablet memakai alamat LAN, HP owner harus di jaringan yang sama.

Performance 12 bulan (27 Des 2026): migration `20261228030000_haul_plan_reported.sql` (per site, satu kolom `haul_plan.reported_ton`) dan `20261226060000_performance_access.sql` (core: menu `performance` untuk role yang punya Ringkasan). Jalan sendiri di `make up-prod`. Kolom aktualnya kosong sampai Excel klien diimport ulang di Pengaturan > Plan bulanan.

Tablet tanpa sinyal (26 Des 2026): satu migration `20261228020000_tablet_sync.sql` (per site: tabel `tablet_sync`), jalan sendiri di `make up-prod`, tidak perlu seed, tidak ada env baru. Web dan worker harus naik bareng: worker lama mengabaikan tanda `queued`, jadi status tablet yang telat bisa menimpa status control room.

Pintu akun dan password sementara: tanpa migration dan tanpa env baru. Isi cookie `fms_session` berubah, jadi sesudah `make up-prod` semua orang control room harus masuk sekali lagi (tablet tidak terpengaruh). Sejak itu mengganti password lewat `make user-add` langsung mengeluarkan semua sesi lama akun itu.

Service per site (25 Des 2026, multi-site tahap 4): worker, simulator, dan `mapconv` jalan satu set per site di project Docker sendiri (`docker-compose.site.yml`), semua site hidup bareng. `make site`, `make site-prod`, dan kartu Profil site di Pengaturan dihapus. Butuh Docker Engine 26 dan Compose 2.25.0 ke atas. Worker lama bersama dihapus `make up-prod` sendiri.

Langkah server untuk update audit (sekali, setelah `dev` masuk `main` dan `Build images` hijau):

1. Backup DB dulu, karena migration membuang baris kembar dan menutup breakdown dobel (perintahnya di bagian Backup dan restore database).
2. Cek `SESSION_SECRET` di `.env`. Kalau masih nilai contoh atau kosong, ganti dengan hasil `openssl rand -hex 32`. Sejak audit, web menolak start dengan nilai contoh. Semua orang perlu login ulang setelah secret diganti.
3. `git pull` lalu `make up-prod` (migration jalan sendiri, Redis dibuat ulang dengan volume baru, web dan worker naik bersamaan).
4. Cek: `make ps` semua `running`/`healthy`, buka web port 3200, login, dan Site Monitor bergerak.
5. Kalau ada yang masih buka halaman Jam shift dari versi lama, minta muat ulang halaman sebelum simpan jadwal (server sekarang minta data tambahan saat simpan).

## Akun developer dan Admin pusat

Dua role ini membuka semua site, tanpa didaftarkan per site:

| Role            | Menu                                 | Bisa mengubah menu per role (Hak akses) |
| --------------- | ------------------------------------ | --------------------------------------- |
| `developer`     | semua                                | ya                                      |
| `central_admin` | semua kecuali Log aktivitas (bawaan) | ya                                      |
| `admin`         | ikut Hak akses, cuma di site-nya     | tidak, cuma melihat                     |

Menu Hak akses cuma bisa dibuka tiga role itu dan tidak bisa diberikan ke role lain. Log aktivitas (`/activity`) cuma bisa dibuka `developer`. Akun `developer` tidak punya password bawaan di repo dan tidak muncul di Masuk cepat. Akun Admin pusat tidak dibuat seed. Developer pertama dibuat (atau diganti password-nya) lewat perintah ini; sesudah itu akun lain, termasuk Admin pusat, bisa dibuat developer di halaman Pengguna (`/users`) (password diketik tanpa tampil, tidak tersimpan di history shell):

```bash
read -rs FMS_NEW_PASSWORD; export FMS_NEW_PASSWORD
make user-add-prod SITE=<id> USERNAME=developer ROLE=developer NAME="Developer"
# Admin pusat: make user-add-prod SITE=<id> USERNAME=<username> ROLE=central_admin NAME="<nama>"
unset FMS_NEW_PASSWORD
```

- Password 12 karakter ke atas, dan dianggap password tetap: akun yang tadinya wajib ganti password tidak diminta ganti lagi. Argumen salah atau kurang membuat perintah berhenti dengan cara pakai, database tidak tersentuh. Di laptop: `make user-add` dengan argumen sama.
- `SITE` boleh kosong kalau site aktif cuma satu. `developer` dan `central_admin` tetap membuka semua site, role lain (`dispatcher`, `admin`, dan seterusnya) cuma site yang disebut.
- `ROLE=owner` = cuma bisa melihat, semua perubahan ditolak server. Aksesnya per site: untuk site kedua dan seterusnya ulangi dengan `SITE=<id>` dan `SAME=1` (nama dan password ikut diganti untuk semua site).
- Username yang masih aktif di site lain ditolak. Orang lain: pakai username lain. Orangnya memang sama: ulangi dengan `SAME=1`; akses di site lain tetap, nama dan password berubah untuk semua site.
- `DEVELOPER_PASSWORD` di `.env` cuma dipakai seed waktu akun `developer` belum ada. Seed tidak pernah mengganti password akun yang sudah ada, jadi mengubah nilai itu tidak berpengaruh: pakai `make user-add`.

## Peta dasar upload (volume `site_maps`)

Client mengunggah GeoPDF/GeoTIFF (maks 1 GB) dan DXF desain pit dari Site Editor tab Peta. Metadata ada di tabel `site_basemap` / `site_overlay` (schema site), file di volume Docker `site_maps` (`/data/site-maps` di dalam container). Tiap site punya subfolder sendiri di volume itu (`wbn/`, `mbma/`), dan `uploads/` (file asli dan potongan upload, sementara), `tiles/<id>.mbtiles` (hasil konversi, ini yang dipakai peta), `tmp/` (kerja `mapconv`) ada di dalam subfolder itu. `web` dan `mapconv` memasang volume yang sama (`worker` tidak); `SITE_MAPS_DIR` diisi `docker-compose.yml`, jangan diubah di `.env`.

- **Env `mapconv`**: service `mapconv` (di `docker-compose.site.yml`, satu per site) sengaja tidak memuat `.env`, jadi `SESSION_SECRET`, akun `core`, dan password site lain tidak masuk ke container yang membuka file upload. Env-nya sama dengan worker site itu: alamat database dan Redis, `FMS_SITE`, `FMS_REDIS_DB`, satu `FMS_DB_PASSWORD_<ID>` milik site itu, `SITE_MAPS_DIR`, `TZ`, `LOG_LEVEL`, dan setelan `TELEMETRY_*` / `SIM_*`. Dia cuma memasang subfolder site-nya, jadi `mapconv` satu site tidak bisa membaca atau menghapus peta site lain. Proses GDAL di dalamnya jalan dengan env minimal (tanpa password DB/Redis) dan tanpa jaringan.
- **Seed tidak menghapus peta upload**: `make seed`, `make seed-prod`, dan `make up-prod` tidak menyentuh tabel `site_basemap` / `site_overlay` maupun volume `site_maps`. Peta yang sedang aktif tetap aktif sesudah seed. Tiap site punya schema database dan subfolder peta sendiri, jadi peta aktif per site.
- **Reset**: `make db-reset` dan `make reset` menjalankan `down -v`, yang menghapus semua volume project: database semua site, akun, dan `site_maps` (di laptop dengan Docker penuh). Di `make dev` file ada di `data/local/site-maps` (di luar volume), jadi tetap ada setelah reset dan dibersihkan `mapconv` sebagai file yatim. Kalau database dikosongkan tanpa menghapus volume `site_maps`, `mapconv` menghapus file yang tidak punya baris di database saat start dan tiap 24 jam; baris `ready` yang file tile-nya hilang tampil `Gagal` (`MISSING_FILE`) dan peta jatuh ke gambar bawaan. Jadi database dan volume harus selalu di-backup berpasangan.
- **Backup**: volume `site_maps` perlu masuk backup server bersama dump database. Yang penting cuma `tiles/` di subfolder tiap site (`wbn/tiles`, `mbma/tiles`), karena file asli dihapus setelah konversi berhasil. Nama volume biasanya `perspective-fms_site_maps` (`docker-compose.yml` mengatur `name: perspective-fms`, kecuali `COMPOSE_PROJECT_NAME` menimpanya; cek `docker volume ls`):
  `docker run --rm -v perspective-fms_site_maps:/data -v "$PWD":/backup alpine tar czf /backup/site-maps-wbn.tgz -C /data wbn/tiles` (ulangi per site)
  Restore ke volume kosong: `docker run --rm -v perspective-fms_site_maps:/data -v "$PWD":/backup alpine tar xzf /backup/site-maps-wbn.tgz -C /data`, lalu pulihkan dump `fms_app` dari waktu yang sama (bagian Backup dan restore database) dan `make up-prod`. Belum pernah dites di server.
- **Disk**: upload baru ditolak (`DISK_FULL`) kalau sisa ruang volume kurang dari 3 kali ukuran file. File asli yang gagal dikonversi disimpan 7 hari untuk diagnosa lalu dihapus `mapconv`. Ukuran tile hasil: 2,2 MB untuk peta Bukit Arang 5.359 x 3.983 px (zoom 13 sampai 17, spike 3 Des); peta 20.000 px belum diukur ukurannya.
- **Waktu dan RAM konversi** (benchmark 20.000 x 20.000 px, satu job, `scripts/bench-mapconv.sh`): GeoTIFF 568 detik dan 522 MiB puncak; GeoPDF raster JPEG 285 detik dan 1,16 GiB; GeoPDF raster DEFLATE 776 detik (render 617 detik). Batas 15 menit per langkah GDAL, di atasnya job gagal `TIMEOUT`; PDF dirender maksimal 20.000 px sisi terpanjang. Peta drone resolusi tinggi sebaiknya diminta sebagai GeoTIFF. Satu job sekaligus; upload berikutnya antre.
- **Reverse proxy**: web menerima upload dalam potongan 8 MB per request. Kalau web ada di belakang reverse proxy sendiri, batas body untuk `/<site>/api/site/*` 22 MB (potongan 8 MB, tapi desain DXF sampai 20 MB; nginx bawaan 1 MB menolak dengan 413). Batas per alamat: `docs/17-pindah-multi-site.md` langkah A9. Belum dicek di server.
- **Balik ke versi lama** (`FMS_IMAGE_TAG` sebelum 4 Des): web lama tidak tahu fitur ini, jadi peta kembali ke gambar bawaan, dan `mapconv` terus restart karena image worker lama tidak punya `dist/mapconv.js`. Riwayat: image dari sebelum 24 Des 2026 sekarang tidak bisa jalan dengan compose versi ini, lihat Balik ke versi lama. Tabel dan volume baru tidak mengganggu versi lama; data peta upload tetap ada dan tampil lagi saat naik ke versi baru.

Batas yang diketahui (Lingkup 1): satu peta dasar aktif per site; upload yang ditinggalkan (status "Upload belum selesai") otomatis jadi Gagal (`UPLOAD_ABANDONED`) setelah 24 jam dan potongannya di `uploads/<id>/` dihapus `mapconv`, sebelum itu bisa dihapus manual dari daftar versi; peta yang sedang dikonversi tidak bisa dihapus (`BASEMAP_PROCESSING`), tunggu sampai Siap/Gagal; tile di-cache browser setahun dengan `?v=<processed_at>` di URL, jadi peta yang diproses ulang dengan id sama (sesudah `make reset`) tetap tampil baru; peta di luar area site bisa dipakai, tapi unit, jalan, dan geofence tetap di lokasi lama sampai lokasi site dipindah (Lingkup 2).

## GPS McEasy

Service `ingest` menerima webhook lokasi dari McEasy dan meneruskannya ke site pemilik unitnya. Satu service untuk semua site, tanpa migration. Image-nya sama dengan worker.

1. `.env` server: isi `MCEASY_WEBHOOK_SECRET` dengan hasil `openssl rand -hex 32`, lalu `make up-prod`. Secret dan token dua-duanya kosong = service tidak dinyalakan. Signature McEasy belum terbukti cocok: lihat Mode signature di bawah.
2. Reverse proxy HTTPS: arahkan `/webhooks/mceasy` ke `127.0.0.1:3210` (port diganti lewat `INGEST_PORT`). Alamat lain tidak perlu dibuka. Nginx: `location ^~ /webhooks/mceasy { proxy_pass http://127.0.0.1:3210; access_log off; }` di blok `server` HTTPS, di atas `location /`. Log dimatikan karena alamatnya memuat token.
3. McEasy, Settings > Webhook: isi alamat `https://<domain>/webhooks/mceasy`, secret yang sama, dan event Location (`DVC-DU/L1`).
4. FMS, Master Data > Unit: isi GPS IMEI unit dengan `imei` di McEasy. Perubahan terbaca paling lama 15 detik. Supaya unitnya dibuat lagi tiap `make seed` atau `make seed-prod`, tulis juga di `.env`: `SEED_GPS_UNITS=<site>:<kode unit>:<imei>[:<id model>]` (MBMA dan WBN tidak punya model kendaraan ringan, jadi model wajib disebut). Jangan taruh unit ini di `units.json`: isinya digerakkan simulator.
   Site khusus uji GPS: `GPS_ONLY_SITES=bka` di `.env` sebelum `make site-add SITE=bka`. Isinya cuma unit `SEED_GPS_UNITS`, tanpa unit demo dan histori, batas offline langsung 180 detik, dan simulator site itu mati. Namanya jadi "Tes GPS Jabodetabek" (WIB) dengan peta jalan OpenFreeMap yang diambil browser langsung dari internet; tanpa internet latarnya kosong, unit tetap tampil (`data/profiles/gps/README.md`). Site yang sudah ada: `make seed SITE=bka`, di server `make seed-prod SITE=bka`, **menghapus semua isi site itu**. Site lain tidak berubah.
5. FMS, Pengaturan: naikkan batas offline jadi 180 detik. McEasy mengirim sekitar tiap 1 menit, jadi dengan bawaan 60 detik unit bolak-balik offline.

Mode signature, sementara sampai signature McEasy terbukti cocok:

1. `.env`: `MCEASY_SIGNATURE_MODE=log` dan `MCEASY_WEBHOOK_TOKEN` hasil `openssl rand -hex 32`, lalu `make up-prod`. Alamat di McEasy jadi `https://<domain>/webhooks/mceasy/<token>`. Kiriman tanpa signature diterima, jadi siapa pun yang tahu alamat itu bisa memasukkan posisi palsu: jangan dibagikan.
2. Pasang secret yang sama di McEasy dan `MCEASY_WEBHOOK_SECRET`, lalu cari "signature McEasy cocok" di log `ingest`.
3. Sudah muncul: kosongkan `MCEASY_SIGNATURE_MODE`, lalu `make up-prod`. Token boleh tetap dipakai.

- Unit dicari lewat GPS IMEI. Belum ada yang cocok: kode unit yang sama dengan nomor lambung (`hull_no`), lalu plat nomor di McEasy. IMEI yang dipakai dua unit ditolak.
- Unit data awal (`units.json`) digerakkan simulator. Jangan pasang GPS asli ke unit itu selagi simulator jalan, data asli dan simulasi tercampur: daftarkan unit baru, pakai `GPS_ONLY_SITES`, atau `SIM_ENABLED=false` (berlaku untuk semua site di server).
- Peta dikunci ke area site. Unit di luar area itu (mis. mobil uji di kota) kelihatan setelah dipilih di daftar unit: kamera pindah ke sana, tanpa gambar peta di bawahnya. Untuk uji di Jabodetabek pakai `GPS_ONLY_SITES`, petanya sudah ikut.
- Cek: `curl -s http://127.0.0.1:3210/health` dan `docker compose --profile app logs ingest`. "GPS belum terdaftar" = IMEI belum diisi, "signature McEasy tidak cocok" = secret beda atau belum dipasang di McEasy.
- Yang masuk cuma posisi, kecepatan, arah, dan mesin hidup. Event lain dilewati, dan data mentahnya tidak disimpan. BBM, HM, dan muatan tidak ada di event ini.
- Redis mati: titik ditahan di memori dan dikirim setelah hidup lagi. Service `ingest` yang mati mendadak kehilangan titik yang belum terkirim (biasanya 2 detik terakhir).
- Di laptop: `pnpm --filter @fms/worker ingest` selagi `make dev` jalan.

## Jejak hauler per unit (migration 11 Des)

`make up-prod` menjalankan `20261211000000_trail_hourly_unit.sql`: tabel ringkasan `trail_hourly` dikosongkan (TRUNCATE) lalu dapat kolom `unit_id`. Telemetri mentah tidak tersentuh. Worker baru mengisi ulang sendiri tiap 5 menit, tapi cuma jam yang telemetri mentahnya masih ada (retensi default 3 hari, `TELEMETRY_RETENTION_DAYS`). Akibatnya: beberapa menit setelah deploy jejak 1/8/24 jam bisa kosong atau sebagian, dan jejak 7 hari baru lengkap setelah sekitar 7 hari. Worker lama (sebelum update) tidak bisa menulis ke tabel baru, jadi update web dan worker bersamaan.

`20261211180000_trail_snap_road.sql` (jejak ditempel ke road) juga mengosongkan `trail_hourly` dengan akibat yang sama. Isi ulang pertama lebih berat dari biasa (sekitar 1 sampai 2 detik DB per jam data untuk 40 unit, jadi beberapa menit untuk 3 hari telemetri); worker tetap memproses telemetri selama itu.

## Alamat per site dan login pusat (multi-site tahap 3)

Tiap site punya alamat sendiri: control room `/<site>/live`, tablet `/<site>/tablet`, API `/<site>/api/...`. Login cuma
satu (`/login`) untuk semua site yang boleh dibuka akun itu; akun dengan lebih dari satu site mendarat di Semua site (`/sites`).

Sebelum dan sesudah rilis:

1. Isi `LEGACY_TABLET_SITE` di `.env` **sebelum** rilis kalau ada tablet Android yang alamat servernya tanpa nama site.
   `/tablet`, `/api/tablet/*`, dan file peta `/api/map/*` diteruskan ke site itu. File peta butuh cookie tablet: APK
   sebelum 27 Des 2026 tidak mengirimnya, jadi gambar petanya kosong. Pasang APK baru sebelum rilis, lihat
   `docs/17-pindah-multi-site.md` langkah A10.
2. Web harus mendengarkan di `0.0.0.0`; dengan `127.0.0.1` header site hilang. Image Docker sudah begitu
   (`HOSTNAME=0.0.0.0`), jangan ditimpa lewat `.env`.
3. Sesudah rilis, semua orang memuat ulang tab yang masih terbuka: JavaScript lama memanggil `/api/...` tanpa site dan
   dijawab 404. Tiap tablet memilih unit dan masuk sekali lagi.

Kalau web di belakang reverse proxy:

- Wajib menerima body 22 MB di `/<site>/api/site/*` (upload peta dasar per potongan 8 MB, desain DXF sampai 20 MB, rambu)
  dan 3 MB di `/<site>/api/fleets/import/preview` dan `/<site>/api/haul-plans/preview`.
- Path lain dibatasi kecil (mis. 1 MB): web menampung sampai 22 MB per request di memori.
- SSE (`/<site>/api/stream`, `/<site>/api/tablet/stream`) tidak boleh ditahan (buffering mati, batas waktu baca lebih
  dari 15 detik, jarak ping server).
- Path diteruskan apa adanya, awalan site jangan dibuang.

Balik satu langkah ke versi tahap 2 (database tetap `fms_app`): user control room harus login ulang, dan tablet dibuka lagi di `/tablet`.

## Menambah dan mematikan site

Pindah dari versi lama (satu database per site): `docs/17-pindah-multi-site.md`.

Semua site ada di satu database `fms_app` di container `db`. Schema itu seperti folder di dalam database:

| Schema               | Isi                                                                                   | Akun database   |
| -------------------- | ------------------------------------------------------------------------------------- | --------------- |
| `core`               | daftar site, akun, role, menu per role, log login dan perubahan akun untuk semua site | `fms_core`      |
| `bka`, `wbn`, `mbma` | data satu site: unit, ritase, laporan, pengaturan, peta                               | `fms_site_<id>` |

Tiap akun database cuma bisa membuka schema-nya sendiri; dari `core`, akun site cuma melihat role dan akun yang boleh
masuk ke site itu (tanpa password). Akun `fms` (superuser) cuma dipakai skrip. Web, db, dan Redis dipakai bersama. Tiap
site punya worker, simulator, dan `mapconv` sendiri di project Docker `fms-<id>`, dan semua site yang aktif di `core.site`
hidup bareng.

```bash
# server
make site-add SITE=mbma    # buat, isi data awal, lalu nyalakan kalau aplikasi sedang jalan
make site-down SITE=mbma   # matikan service satu site, site lain tetap jalan, data tetap
make site-up SITE=mbma     # nyalakan lagi
make logs SITE=mbma        # log satu site
```

- `make site-add` di server memakai image yang sudah ada. Unduh dulu lewat `make up-prod` (atau `scripts/site-service.sh images pull` kalau
  aplikasi belum jalan); image yang beda versi dengan web yang sedang jalan ditolak. Site baru butuh beberapa menit (seed
  histori 30 hari). Web dibuat ulang sebentar (sekitar 3 detik) supaya membaca password site baru, site lain tidak
  di-restart.
- `make site-add` untuk site yang sudah berisi aman diulang: tidak di-seed dan Redis-nya tidak dikosongkan. Data lama
  site itu belum diimpor: berhenti dan menunjuk `make site-import`.
- `make site-add` gagal dan pesannya menyebut Redis belum dikosongkan: bereskan sebabnya, `scripts/site-service.sh flush <id>`, lalu ulangi
  `make site-add`. Perintah `flush` menolak kalau worker site itu masih jalan.
- Data live tiap site (posisi, antrean telemetri, snapshot simulator) ada di nomor Redis miliknya
  (`core.site.redis_db`, 1 sampai 15). Site yang dinyalakan lagi melanjutkan snapshot simulatornya kalau umurnya di bawah 6
  jam, selain itu mulai dari awal shift.
- Semua perintah per site lewat `scripts/site-service.sh`. Jangan memanggil `docker compose -f docker-compose.site.yml` sendiri: skrip yang
  mengisi password dan nomor Redis.

Beda perintah laptop dan server: `make infra` (dipakai `make up`, `make dev`, `make seed`) membuat site kosong kalau
belum ada site sama sekali (`bka`). `make infra-base` (dipakai semua perintah server) tidak pernah
membuat site.

Catatan:

- `make seed-prod SITE=<id>` / `make seed SITE=<id>` menimpa **data satu site saja**. Di laptop `SITE` boleh kosong kalau site aktif cuma
  satu. Akun yang sudah ada tidak diubah.
- `make reset` dan `make db-reset` menghapus **semua site dan semua akun**. Sesudahnya `make reset` membuat dan mengisi `bka` saja, dan
  menolak `SITE=`. Perintahnya juga menolak jalan kalau masih ada database lama yang belum diimpor (`FORCE=1` melewati pemeriksaan
  ini, data lama itu ikut hilang).
- Worker, simulator, dan `mapconv` menolak menyala kalau `FMS_REDIS_DB` kosong atau bukan nomor milik `FMS_SITE`. Dua nilai itu
  dikirim skrip dari `core.site`, bukan dari `.env`.
- Dua worker untuk satu site berarti data diproses dua kali. `make dev` menolak kalau worker Docker masih jalan, dan
  sebaliknya.
- Kalau database mati saat simulator start, simulator cuma memperingatkan bahwa nomor Redis tidak dicek, jalan dengan
  data fleet dari file seed, lalu mengecek lagi tiap 30 detik; ternyata nomornya salah = simulator berhenti.
- `make redis-cli SITE=<id>` membuka nomor Redis site itu, tanpa `SITE` nomor 0. Hak akses dan hitungan percobaan login ada di nomor 0.
- Sesudah mengubah `core.site.redis_db` langsung di database, nyalakan ulang web. Nomor 15 dicadangkan untuk tes.
- `make psql SITE=<id>` masuk sebagai akun site itu, jadi cuma datanya yang terlihat. Tanpa `SITE`: superuser di schema `core`.
- `make migrate-status` menampilkan migration yang belum jalan di `core` dan tiap site.
- Peta (basemap, jalan, KM, kontur, meta) disajikan `/<site>/api/map/site/<file>` dari profil site di alamat, bukan lagi
  `/map/*` statis. APK tablet lama masih membaca `/map/` (selalu peta bka): pakai APK baru untuk site selain bka.
- Profil `mbma` dibuat dari data klien (191 dump truck, 4 fleet, histori produksi, HM, dan BBM 1 sampai 20 Des;
  operator karangan dengan PIN 1234). Petanya masih kerangka dari screenshot Google Earth, posisi bisa meleset
  ratusan meter. Lihat `data/profiles/mbma/README.md`.

## Pindahkan data dari versi lama (`make site-import`)

Sebelum 24 Des 2026 tiap site punya database sendiri (`fms`, `fms_wbn`, dan seterusnya). Isinya dipindah ke `fms_app`
sekali per site. Di server ikuti `docs/17-pindah-multi-site.md`. Langkah di bawah untuk laptop.

1. Matikan app: `make down`, dan Ctrl+C di `make dev`. Biarkan mati sampai impor selesai.
2. `make infra`. Kalau belum ada site, perintah ini mencetak perintah impor yang pas untuk database lama yang ditemukan.
3. Jalankan, misalnya:

   ```bash
   # MacBook
   make site-import SITE=wbn FROM=fms_wbn
   ```

4. Site yang tadi aktif: teruskan jam simulasinya dulu (`docs/17-pindah-multi-site.md` bagian B6a, isi `s=<id site>` sendiri).
   Tanpa ini data shift berjalan terhitung dua kali.
5. Nyalakan app lagi (`make dev` atau `make up`), lalu coba login dengan akun lama.

Kalau impor ditolak karena database lama ketinggalan migrasi, jalankan perintah yang dicetak (pindah sebentar ke kode
versi lama, `make migrate APP_DB=<db lama>`, lalu balik), kemudian ulangi impornya.

Site yang data lamanya belum diimpor tidak bisa dibuat kosong, juga dengan `SEED=0`: sesudah site terdaftar, data lama itu
tidak ditawarkan lagi dan file peta upload-nya bisa terhapus.

`SITE` harus sama dengan profil di dalam database lama. Jumlah baris tiap tabel dicocokkan; ada yang beda, semuanya
dibatalkan. Database lama tidak diubah dan tidak dihapus. Sesudah berhasil, nomor Redis site itu dikosongkan. Kalau perintah terputus, ikuti pesan
terakhirnya.

Impor bisa berhenti dan meminta keputusan:

- **Username sudah ada di `core`** (dari site lain). Orangnya memang sama: ulangi dengan `SAME="budi sari"` (daftar
  username, pisah spasi). Dia jadi bisa login ke kedua site, dengan password yang sudah ada di `core`. Orangnya beda:
  jangan pakai `SAME`; impor baru bisa lanjut sesudah username salah satunya diganti. Akun demo dan akun developer yang sama di dua sisi tidak
  ditanyakan.
- **Menu per role beda** dengan yang sudah ada di `core`. `ROLES=core` berarti site ini ikut menu di `core`. Site pertama
  yang diimpor tidak ditanya: menunya jadi isi `core`, dan riwayat perubahan
  menunya pindah dari log site ke `core`, supaya tetap tampil di halaman Hak akses.
- **Dua database lama berisi site yang sama**: impor satu saja, yang datanya dipakai.

Di akhir tercetak daftar akun demo. Cek satu per satu kalau site itu pernah memberi mereka password sendiri: akun baru
dengan username demo (`dispatcher`, `safety`, `manager`, `maintenance`, `admin`) selalu jadi akun demo, jadi orangnya tidak
bisa masuk selama saklar Masuk cepat mati. `make user-add` (server: `make user-add-prod`) dengan username itu menjadikannya
akun biasa dengan password baru, dan aksesnya di site selain `SITE` dimatikan.

Tes database memakai site `bka`. Kalau yang diimpor bukan `bka`, jalankan juga `make site-add SITE=bka`.

## Backup dan restore database

```bash
# server
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -Fc fms_app' > fms_app.dump
```

Satu file ini berisi semua site dan akun. Simpan bersama `.env` (password akun database ada di sana) di tempat yang cuma
bisa dibuka pengurus server, dan ambil backup volume `site_maps` di waktu yang sama (bagian Peta dasar upload).

Pulihkan ke mesin kosong. Dites di laptop 25 Des 2026 dengan data tiruan, belum pernah di server. Kode dan `.env` (dengan `FMS_DB_PASSWORD_*` lama) sudah di tempatnya, aplikasi belum dinyalakan.
Akun database tidak ikut di dalam dump, jadi dibuat dulu; `make infra-base` lalu memasang password-nya dari `.env`. Sebut
`fms_site_<id>` untuk **setiap** site di dalam dump:

```bash
# server
docker compose up -d --wait db redis
# volume baru: tunggu Postgres selesai menyiapkan diri. Diam lebih dari 5 menit: Ctrl+C, lihat `docker compose logs db`
until docker compose exec -T db pg_isready -q -h 127.0.0.1; do sleep 1; done
for r in fms_core fms_site_mbma fms_site_wbn; do docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d postgres -c "CREATE ROLE $0 LOGIN"' $r; done
docker compose exec -T db sh -c 'createdb -U "$POSTGRES_USER" fms_app'
docker compose exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d fms_app --exit-on-error' < fms_app.dump
make infra-base
```

Redis di mesin kosong tidak punya jam simulasi, jadi simulator mengirim ulang data dari awal shift yang sedang berjalan,
lalu BBM dan ritase shift itu terhitung dua kali. Sebelum `make up-prod`, untuk **setiap** site jalankan dua baris ini, lalu
blok "cuma kalau jamnya kosong" di `docs/17-pindah-multi-site.md` langkah B6a:

```bash
# server, ulangi per site
s=<id>
n=$(scripts/site-service.sh one "$s" | cut -d' ' -f2); echo "site $s, nomor Redis $n"
```

Lalu pulihkan volume `site_maps` dari waktu yang sama (bagian Peta dasar upload), dan `make up-prod`. Cocokkan jumlah baris tiap site
dengan `infra/db/count-rows.sql`, dijalankan sebagai `fms_site_<id>` (contoh di `docs/17-pindah-multi-site.md` langkah B6).

## Perintah harian

| Perintah                                             | Fungsi                                                           |
| ---------------------------------------------------- | ---------------------------------------------------------------- |
| `make ps`                                            | status container bersama dan tiap site                           |
| `make logs`, `make logs SITE=<id>`                   | log semua service, atau satu site. Ctrl+C untuk keluar           |
| `make site-down SITE=<id>`, `make site-up SITE=<id>` | matikan atau nyalakan satu site                                  |
| `make down`                                          | matikan semua, data DB dan stream Redis tetap aman (volume)      |
| `make up-prod`                                       | nyalakan lagi atau update ke image terbaru, semua site sekaligus |

## Balik ke versi lama

Tag `sha-xxxxxxx` (7 huruf awal commit) ada di halaman package GHCR. Isi di `.env`, lalu `make up-prod`:

```bash
FMS_IMAGE_TAG=sha-xxxxxxx
```

Kosongkan lagi baris itu untuk kembali ke versi terbaru. Kalau versi lama butuh skema DB lama, restore dulu dari backup. Image dari sebelum 24 Des 2026 tidak bisa jalan dengan `docker-compose.yml` versi ini, karena cara masuk ke database-nya beda: kode di server harus ikut balik ke versi lama. Jalankan `make down` dengan versi baru **dulu**, baru `git checkout` ke versi lama: versi lama tidak mengenal container per site dan membiarkannya jalan. Langkahnya di `docs/17-pindah-multi-site.md` bagian C.

## Ganti merek (nama + logo), 22 Des 2026

Nama dan logo di web (bar atas, login, tablet, kop laporan, judul tab, favicon, ikon PWA) dari folder
`data/brands/<merek>`. Bawaan `btp` (Beyond The Pit). Tersedia juga `enigma`.

Di server, satu merek untuk semua site:

```
# server
make brand BRAND=enigma
```

Command ini menulis `FMS_BRAND` di `.env` lalu membuat ulang container web (sekitar 10 detik). Balik ke BTP:
`make brand BRAND=btp`. Tidak perlu seed, data tidak berubah. Di laptop (`make dev`): sesudah `make brand`,
Ctrl+C lalu `make dev` lagi. Format
folder merek: `data/brands/README.md`. APK Android punya nama dan ikon sendiri (belum ikut).
