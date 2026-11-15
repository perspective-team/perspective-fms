# 05. Model data

Skema lengkap: semua file di `infra/db/migrations/` (`20261101000000_init.sql`, `20261102000000_unit_state_daily.sql`, `20261103000000_site_setting.sql`, `20261107000000_shift_end.sql`, `20261108000000_delay_codes_idle.sql` yang cuma menambah kode standby dan Idle tablet ke `delay_code` untuk server yang sudah jalan, migration fitur berikutnya `20261108*`, termasuk `20261108040000_material_master.sql` untuk master material dan `model_payload`, dan `20261108090000_master_crud.sql` untuk `delay_code.is_active` + tabel `quick_message`; `20261113130000_site_setting_display.sql` melebarkan CHECK `site_setting.key` untuk key `display`, `20261113140000_operator_photo.sql`, `20261114100000_corrective_action.sql` tabel `corrective_action` (Tindakan perbaikan dari pareto), `20261114120000_admin_access_shifts.sql` admin dapat kunci `access` + `shifts`, `20261114130000_breakdown_hm_source.sql` kolom `breakdown.hm_source`). Init sudah dites di PostGIS 3.4: migrate naik, turun, naik lagi aman; semua data `data/` sudah dicoba masuk tanpa error FK.

## 1. Kelompok tabel

| Kelompok            | Tabel                                                                                                                                              | Diisi oleh                  |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| Master              | `app_user`, `material`, `model_payload`, `equipment_model`, `unit`, `operator`, `unit_roster`, `delay_code`, `quick_message`, `breakdown_category` | seed, web (Master Data)     |
| Hak akses           | `role`, `role_access`                                                                                                                              | migration, seed, web (A17)  |
| Site & geo          | `road_node`, `road_segment`, `road_point`, `km_marker`, `geofence`, `route`, `camera`                                                              | seed, editor (A5)           |
| Operasi             | `fleet`, `fleet_assignment`, `operator_session`, `fit_check`, `dispatch_order`, `dispatch_suggestion`, `shift_target`, `loader_replacement`        | seed, web, worker           |
| Telemetri & turunan | `telemetry`, `unit_state_log`, `unit_state_daily`, `geofence_event`, `cycle`, `fuel_hourly`, `refuel_event`, `overspeed_event`                     | worker (live), seed histori |
| Kejadian            | `breakdown`, `alert`, `alert_activity`                                                                                                             | web, worker                 |
| Komunikasi          | `conversation`, `message`                                                                                                                          | web                         |
| Lain                | `weather_log`, `audit_log`, `site_setting`, `shift_schedule`                                                                                       | web, worker, simulator      |
| Analitik            | `corrective_action`                                                                                                                                | web (Ringkasan)             |

Konvensi:
- ID master pakai kode yang dibaca manusia (`DT-101`, `GF-LZ-01`, `F1`). ID kejadian pakai `bigint identity`.
- Waktu selalu `timestamptz` (UTC). `shift_date` + `shift_code` disimpan di tabel yang sering difilter per shift.
- Geometri SRID 4326. Geofence disimpan `MultiPolygon` (insert pakai `ST_Multi`).
- Angka hasil ukur pakai `numeric` (produksi, BBM) atau `real` (speed, flow).
- `sim_profile` di `operator` hanya buat simulator. Jangan pernah dikirim ke klien.
- Geofence buatan editor: ID berurutan per prefix tipe (`GF-RZ-01`), `props.source = 'editor'`, `props.shape` = `{kind:'polygon'}` atau `{kind:'circle', center, radiusM}` (lingkaran disimpan sebagai polygon 48 titik). Rute buatan editor: `R-C-01`, `kind = 'custom'`, `waypoints = [{nodeId}]`. Perintah `follow_route` mengisi kolom `dispatch_order.route_id`.
- `role (id PK, name, description, sort, full_access, home_key, updated_at, updated_by -> app_user)` berisi 6 role tetap (dispatcher, safety, manager, maintenance, admin, developer); `role_access (role_id -> role ON DELETE CASCADE, access_key, PK keduanya)` berisi kunci menu per role (50 baris bawaan + 4 baris `attendance` + 5 baris `units` + 2 baris `site_editor` + 4 baris `operators`, developer tanpa baris karena `full_access`). `app_user.role` FK ke `role(id)`. Default diisi migration `20261108010000_role_access.sql` (blok `access-defaults`) dan harus sama dengan `users.json > role_access` (dicek tes). Perubahan dari menu Hak akses dicatat di `audit_log` (entity `role`, action `access_update`, `data = { changes: [{ roleId, added, removed, homeFrom, homeTo }] }`); id baris terakhir itu = versi hak akses untuk cek bentrok.
- `operator_session` (login tablet) menyimpan juga cara sesi ditutup (migration `20261107000000_shift_end.sql`):
  - `end_reason`: `shift_end` (operator tekan Shift selesai), `replaced` (operator atau unit itu login lagi), `timeout` (worker menutup sesi yang ditinggal), `logout` (logout teknis lewat `/api/tablet/logout`), `repaired` (perbaikan breakdown selesai, operator login + P2H lagi; migration `20261111100000_tablet_event_report.sql`). Null = sesi masih terbuka.
  - `hm_login` cuma dari P2H (tidak ada HM sensor). `hm_logout` dari operator saat Shift selesai, atau dari HM awal P2H operator berikutnya di unit itu.
  - `hm_logout_source`: `operator` atau `next_operator`.
  - `summary` (jsonb, dibekukan saat sesi ditutup, dihitung satu fungsi di `packages/db` untuk web dan worker): `{ workSeconds, statusSeconds: { operating, standby, delay, breakdown, ... }, cycles, production: [{ material, qty, unit }], unitKind: hauler | loader | support, hmStart, hmEnd }`. `cycles` dan `production` null untuk unit support. `hmEnd` diisi ulang kalau HM akhir datang dari P2H operator berikutnya.
  - Rentang kerja sesi = `login_at` sampai `logout_at` untuk `shift_end`. Untuk `replaced`, `timeout`, `logout`: sampai yang paling awal antara `logout_at` dan terakhir tablet aktif (jam simulasi), supaya sesi yang lupa ditutup tidak dapat jam kerja tambahan.
  - `source text NOT NULL DEFAULT 'tablet' CHECK (source IN ('tablet','sim'))` (migration `20261108050000_attendance.sql`, bersama index `operator_session_shift_idx (shift_date, shift_code)` untuk layar Kehadiran). `sim` = operator simulasi, ditulis worker dari event `sim_operator_session` (`openSimSession`, `closeSimSession`, `closeEndedSimSessions` di `packages/db/src/repo/sessions.ts`): HM selalu null, P2H `{ items: {}, reasons: {}, hm: null, note: null, at, failed: [], source: 'sim' }`, logout `shift_end`. Sesi sim tidak dihitung untuk "unit dipegang tablet": `unitMaxHm`, `fillMissingHmEnd`, timeout, dan `openTruckSessions` cuma melihat `source = 'tablet'`.
- Form bugar selamat (migration `20261108142208_fit_check.sql`): tabel `fit_check (session_id PK -> operator_session ON DELETE CASCADE, operator_id, unit_id, slept_6h, on_medication, has_problem, ready, risks text[], submitted_at)`, satu baris per sesi tablet setelah P2H lolos. `risks` = kunci jawaban berisiko (`slept6h`, `medication`, `problem`, `ready`), kosong = fit. Ada risiko: alert tipe `fit_to_work` (migration yang sama menambahkannya ke `alert_type_check`). Laci Kehadiran membaca `risks` per sesi.
- Migration `20261111100000_tablet_event_report.sql`: kode S14 "Standby due to Ready", `delay_code.pinned` (selalu paling atas di lembar Laporan Event tablet, diatur di Master Data), `end_reason` `repaired`.
- HM breakdown (migration `20261111100100_breakdown_hm.sql`): `breakdown.hm_at_report`, `hm_at_resolve` (numeric 10,1), `engine_seconds` (detik mesin hidup selama breakdown, ditulis worker tiap menit dan final saat selesai). Seed histori mengisinya lewat `backfillHistoryHm` (`packages/db/src/seed/history.ts`), sekalian `refuel_event.hm`: HM di waktu x = HM telemetri pertama unit (kalau belum ada, `unit.hm_start`) dikurangi jam mesin `fuel_hourly` dari x sampai waktu itu. Cuma kolom yang masih NULL yang diisi. DB lama tanpa seed ulang: `pnpm --filter @fms/db backfill:hm`. `breakdown.hm_source` (`auto` | `manual`, migration `20261114130000_breakdown_hm_source.sql`): `manual` setelah dispatcher/mekanik mengisi atau mengoreksi HM di kartu Breakdown.
- Estimasi unit ready breakdown (migration `20261108142223_breakdown_eta.sql`): `breakdown.ready_eta_at`, `ready_eta_by -> app_user(id)`, `ready_eta_set_at`. Kosong = kartu memakai perkiraan MTTR kategori. Tiap perubahan dicatat `audit_log` (entity `breakdown`, action `breakdown.eta`, `data = { from, to }`).
- Kunci akses `attendance` (menu Kehadiran) untuk dispatcher, safety, manager, admin: migration `20261108060000_attendance_access.sql` (blok `access-defaults`, sama dengan `users.json`).
- Kunci akses `units` (menu Unit) untuk dispatcher, safety, manager, maintenance, admin (role yang punya `live`; developer full_access): migration `20261112000000_units_access.sql` (blok `access-defaults`, sama dengan `users.json`). Tidak ada tabel baru: daftar dan detail unit membaca tabel yang sudah ada.
- Menu Operator (migration `20261113140000_operator_photo.sql`): `operator.photo bytea` (maks 200 KB, CHECK), `photo_mime` (`image/jpeg|png|webp`), `photo_updated_at timestamptz` (dipakai sebagai versi cache URL foto). NIK = kolom lama `employee_no`, sekarang unik lewat index parsial `operator_employee_no_key` (kosong boleh banyak). Seed tetap mengisi NIK dari `operators.json` (`BKA-xxxxxx`), foto tidak di-seed (tampil inisial). Ubah nama/NIK/foto dicatat `audit_log` entity `operator`, action `operator_profile_update`, `operator_photo_update`, `operator_photo_delete`. Migration yang sama menambah kunci akses `operators` untuk dispatcher, safety, manager, admin (blok `access-defaults`, sama dengan `users.json`).
- Kunci akses `site_editor` (menu Site Editor) untuk dispatcher dan admin: migration `20261112010000_site_editor_access.sql` (blok `access-defaults`, sama dengan `users.json`). Di luar blok itu migration yang sama menyalin `site_editor` ke setiap role yang sudah punya `geofences` (termasuk role buatan menu Hak akses), supaya tetap boleh mengedit. Kunci `geofences` tetap, sekarang berarti Site Monitoring (lihat saja). Tidak ada tabel baru.
- `shift_schedule` (migration `20261108020000_shift_schedule.sql`) = jadwal shift berversi dari menu Jam shift. Kolom: `id`, `effective_from` (mulai berlaku), `transition_start` (mulai shift transisi), `ds_start`, `ns_start`, `ds_ishoma_start`, `ns_ishoma_start` (`time`, WITA), `created_by`/`cancelled_by` (FK `app_user`), `created_at`/`cancelled_at` (jam site, bisa jam simulasi). Versi awal `effective_from = '-infinity'` + `transition_start` null (06:00 / 18:00, ISHOMA 11:30 / 23:30), jadi data lama dihitung dengan jam lama; driver `postgres` mem-parse `-infinity` jadi Invalid Date, jadi query memakai `CASE WHEN isfinite(effective_from)`. CHECK: `-infinity` hanya bersama `transition_start` null, `transition_start < effective_from`, `ds_start < ns_start`, kelipatan 15 menit. Unique index **parsial** `effective_from WHERE cancelled_at IS NULL` (bukan `UNIQUE` kolom): baris yang dibatalkan tetap disimpan untuk riwayat, dan jam yang sama boleh disimpan lagi. Simpan/batal tercatat di `audit_log` (entity `shift_schedule`, action `shift_schedule_update` dengan `{ version, replacedId, transition }`, atau `shift_schedule_cancel`). Seed mengosongkan tabel (`ALL_TABLES`) lalu mengisi ulang versi awal.
- Penugasan diterima operator (migration `20261108030000_assignment_ack.sql`, kartu Arahan penugasan di tablet):
  - `fleet_assignment.acknowledged_at timestamptz` dan `fleet_assignment.acknowledged_by text -> operator(id)`: kapan dan oleh siapa penugasan fleet terbuka diterima. Diisi web saat operator menekan Mulai kerja, memilih Operasi dari tablet, atau Terima "Lanjut kerja"; diisi worker langsung saat Terima perintah pindah fleet (baris `fleet_assignment` baru). Semua penulisan lewat `acknowledgeAssignment` (`packages/db/src/repo/assignments.ts`).
  - "Diterima" dihitung **per sesi operator**: `acknowledged_at >= operator_session.login_at` (baris penugasan bisa bertahan beberapa shift, jadi operator shift berikutnya harus menerima lagi). Penulisan idempoten per sesi: jam terima cuma diganti kalau kosong atau lebih awal dari login sesi ini, jadi ketuk dua kali tidak menggeser jamnya.
  - `fleet.updated_by text -> app_user(id)`: siapa yang terakhir mengaktifkan/menonaktifkan atau mengubah fleet (dipakai baris "Dari" kartu alat muat bersama `fleet.updated_at`, jam site). Demo reset mengosongkannya.
- Setting fleet (migration `20261108070000_fleet_setting.sql`, SQL bersama di `packages/db/src/repo/fleets.ts`):
  - `fleet.created_at timestamptz NOT NULL DEFAULT now()`, `fleet.created_by text -> app_user(id)`.
  - Index unik `fleet_name_key (lower(btrim(name)))`, index unik parsial `fleet_active_loader_key (loader_unit_id) WHERE is_active` dan `fleet_active_load_area_key (load_geofence_id) WHERE is_active AND load_geofence_id IS NOT NULL`: satu excavator dan satu area muat per fleet aktif, juga saat dua dispatcher menyimpan bersamaan.
  - `fleet_assignment.breakdown_id bigint -> breakdown(id)` (+ index parsial): baris `fleet_id` null yang dibuat Cari pengganti (`reason` "Breakdown #96, diganti DT-305"). Kartu breakdown membaca pengganti dari `dispatch_order` `assign_fleet` dengan `target.breakdownId` dan fleet asal dari baris assignment sebelum baris ini (saran Kembalikan).
  - Fleet baru: kode `F{n}` (`nextFleetId`, advisory lock), rute `R-{id}-HAUL`/`R-{id}-RETURN` (`route.kind` haul/return, geometri dari graf jalan) disimpan sebelum baris fleet (FK `fleet.haul_route_id` langsung), percakapan `broadcast:{id}` (judul ikut nama). Hapus: percakapan, fleet, lalu rute; cuma fleet buatan, nonaktif, tanpa riwayat (ritase, assignment, perintah, saran, pesan).
  - `rebuildRouteGeom` membangun `route.geom` dari ruas jalan; seed memakainya dan gagal kalau ada rute yang tidak jadi LineString utuh.
  - Cari pengganti excavator (migration `20261108080000_loader_replacement.sql`): tabel `loader_replacement` (`breakdown_id`, `fleet_id`, `broken_unit_id`, `replacement_unit_id`, `donor_fleet_id` fleet aktif asal pengganti yang dinonaktifkan, `freed_area_ids` area muat milik pengganti yang `loader_unit_id`-nya dikosongkan sementara, `prev_calibration` jsonb, `created_at/by`, `returned_at/by`). Index unik parsial `(breakdown_id)` dan `(fleet_id)` `WHERE returned_at IS NULL`: satu penggantian terbuka per breakdown dan per fleet. Selama terbuka `fleet.loader_unit_id` dan `geofence.loader_unit_id` area muat fleet = pengganti, kalibrasi dihitung ulang; Kembalikan memulihkan semuanya lalu mengisi `returned_at`. Kartu breakdown membaca pengganti dan fleet Kembalikan dari tabel ini kalau bukan truk.
  - Demo reset (`restoreSeedFleets`): penggantian excavator yang masih terbuka ditutup, semua fleet dinonaktifkan, fleet buatan yang memakai nama bawaan diberi akhiran ` (F6)`, rute fleet seed + F1 sampai F5 dikembalikan persis `fleets.json`/`routes.json` (kalibrasi, area muat/buang, aktif), material + excavator area muat dari `geofences.geojson`, judul percakapan broadcast seed. Assignment ke fleet buatan ditutup (truk kembali ke fleet `units.json`).
- `geofence.node_id` area muat/buang diisi otomatis saat dibuat/diubah di editor (`fillGeofenceNode`): simpul jalan di dalam polygon atau <= 20 m darinya (di dalam dulu, jenis cocok, jarak ke polygon, jarak ke centroid), tidak ada = NULL ("Belum terhubung ke jalan").
- Geofence berpasangan (migration `20261113100000_paired_geofence.sql`): tipe baru `destination` (CHECK `geofence_type_check` ditambah), kolom `geofence.parent_id text REFERENCES geofence(id) ON DELETE CASCADE`, CHECK `geofence_destination_parent_check` `(type = 'destination') = (parent_id IS NOT NULL)`, index unik parsial `geofence_destination_parent_key (parent_id) WHERE type = 'destination'` (satu kotak per area kerja). ID kotak `GF-DS-` + ekor ID parent (`GF-LZ-01` jadi `GF-DS-LZ-01`), nama `Destination ` + nama parent, `props.source` `auto` (dari jalan) atau `editor` (digambar). Fungsi SQL `fms_destination_box(gf_id)` = satu-satunya rumus kotak (ruas `road_segment` yang memotong batas area, 80 m jalan ke luar, buffer lebar jalan / 2 + 5 m ujung datar, dikurangi area kerja aktif dalam 200 m, hitungan di UTM 50S); dipakai migration (backfill DB lama), seed (`upsertDestinationBox` sesudah insert geofence, seed lokal menghasilkan 9 kotak), dan editor. `migrate:down` menghapus `geofence_event` kotak dulu lalu barisnya. `geofence_event` kotak tidak ikut CASCADE, jadi hapus area kerja ikut cek riwayat kotaknya.
- Jalan custom + STA (migration `20261113110000_custom_roads.sql`, S4): `road_node` dan `road_segment` dapat `source` (`site` dari seed, `editor` digambar di Site Editor), `is_active`, `created_by`, `created_at`, `updated_at`. ID editor: ruas `E-001`, simpul `N-001`, STA `STA-0001` (berurutan di bawah `pg_advisory_xact_lock(hashtext('road_id'))`). Ruas dipecah: potongan awal tetap ID lama (`to_node` + geom + `length_m` baru), potongan akhir ID baru dengan kode jalan dan `source` sama; `route.edges` yang memuat ruas itu ditulis ulang (`{E05}` jadi `{E05},{E-001}`, dibalik untuk `reverse`), `node_ids` dan `length_m` dihitung ulang, `geom` lewat `rebuildRouteGeom`. Tabel baru `road_point` (STA manual sekarang, rambu S5): `id`, `kind` (`sta`/`sign`), `segment_id` (FK ruas), `offset_m` dari `from_node`, `direction` (default `both`), `sign_type` (null untuk STA, CHECK `(kind = 'sta') = (sign_type IS NULL)`), `speed_limit_kmh` (wajib kalau `sign_type = 'speed_limit'`), `label`, `source` (`editor`/`dxf`), `is_active`, `props`, `geom` Point, audit. Titik yang lewat titik potong pindah ke potongan baru (`offset_m - potongan`). STA otomatis tidak disimpan (dihitung dari geometri, `packages/domain/src/sta.ts`). `fms_destination_box` diganti (`CREATE OR REPLACE`) supaya cuma memakai ruas aktif; `migrate:down` mengembalikan rumus S2. `make seed` / `seed-prod` mengosongkan jalan editor, STA manual, dan rambu (`road_point` ikut di daftar truncate).
- Rambu (S5, tanpa migration baru): baris `road_point` `kind = 'sign'`, ID `RS-0001`, `sign_type` salah satu `speed_limit`, `uphill`, `downhill`, `sharp_curve`, `intersection`, `stop`, `equipment_area`, `dust`, `no_overtaking`, `text` (`SIGN_TYPES` di `packages/shared/src/road-signs.ts`), `speed_limit_kmh` 5..80 cuma untuk `speed_limit`, `label` wajib untuk `text`, `direction` `forward`/`reverse`/`both` terhadap arah ruas. Import DXF: `source = 'dxf'`, `props = { batch: 'DXF-yyyyMMddHHmmss', block: '<nama blok CAD>' }` (STA hasil import juga); pemetaan blok ke jenis rambu diingat dari baris `dxf` sebelumnya. Ruas dipecah: rambu batas speed yang berlaku di titik potong diteruskan dengan salinan di simpul baru (searah: potongan baru offset 0; berlawanan: potongan lama offset potong), `props.carried_from` = ID rambu asal, supaya batas tidak hilang di sebagian jalan. Rambu dihapus permanen; `overspeed_event.zone_ref` bisa berisi `RS-xxxx` (teks biasa, tidak di-join).
- Master material (migration `20261108040000_material_master.sql`, API `/api/materials`):
  - `material` dapat kolom `kind` (`waste` atau `product`), `is_active`, `sort` (urutan tampil), `color` (token grafik `chart-1` sampai `chart-6`), `updated_at`, `updated_by -> app_user(id)`. CHECK `material_unit_kind_check`: `waste` wajib `BCM`, `product` wajib `TON` atau `WMT`. Migration mengisi data lama: BCM jadi `waste`, urutan waste dulu lalu kode (OB 1, COAL 2), warna ikut urutan.
  - `model_payload (model_id -> equipment_model, material_code -> material, payload numeric(8,2) CHECK > 0, PK keduanya)` = payload nominal truk per material, dalam satuan material. Dulu di `equipment_model.specs->'payload'`; migration menyalin isinya ke tabel ini.
  - Pembaca (worker, dispatch, tablet) memakai `model_payload`; pasangan model + material yang belum diisi memakai payload pertama model itu (`nominalPayload`), jadi tidak pernah 0. Web menolak perubahan yang membuat model kehilangan semua payload (409 `PAYLOAD_LAST`).
  - Stripping ratio dihitung dari `kind`: total waste dibagi total product (`stripRatio`), bukan dari kode OB/COAL.
  - Seed mengosongkan `model_payload` bersama tabel master lain (`ALL_TABLES` di `packages/db/src/seed/master.ts`) lalu mengisinya ulang dari `equipment-models.json` (3 baris di data demo: HD785-7 OB 40, HD465-7R OB 24, FMX440-8x4 COAL 30).
  - Tambah, ubah, hapus material tercatat di `audit_log` (`material_create`, `material_update`, `material_delete`).
- Tindakan perbaikan (migration `20261114100000_corrective_action.sql`): tabel `corrective_action` (`id`, `problem_key` CHECK `^(dc|bd):[A-Z0-9]{2,8}$`, `problem_label` nama kendala saat dibuat, `title` 3..120, `description` maks 1000, `pic` teks 2..80, `due_date date`, `status` `open`/`in_progress`/`done`, `baseline_hours` + `baseline_window_h` numeric, `created_by -> app_user`, `created_at`, `updated_at`, `done_at`; CHECK `done_at` terisi tepat saat `done`), index `problem_key`. Waktu ditulis jam site (bisa jam simulasi). Akses lewat kunci `overview` yang sudah ada, jadi tidak ada baris `role_access` baru. Ikut `ALL_TABLES` (dikosongkan `make seed`); seed histori mengisi 3 contoh.
- `site_setting` (key `rules`, `targets`, `display`) menimpa sebagian `site.json` dari halaman Pengaturan. `display` = `{ timezone: 'Asia/Jakarta' | 'Asia/Makassar' | 'Asia/Jayapura' }` (zona waktu tampilan WIB/WITA/WIT dari Pengaturan > Umum, `{}` atau tidak ada = WITA; key ini ditambah migration `20261113130000_site_setting_display.sql`, server lama perlu `make migrate`). Nilai rusak diabaikan saat dibaca. Kosong = default. `make seed` mengosongkannya. Worker mengisi `shift_target` untuk shift baru dari target efektif (hanya material aktif dengan target > 0, lewat `shiftTargetsToEnsure`).

## 2. Pemetaan file data ke tabel (seed)

| File                                                                    | Tabel                                                          | Catatan                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------------------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `data/master/users.json`                                                | `app_user`, `role`, `role_access`                              | password demo `demo1234`, hash bcrypt saat seed. `quick_login: false` = tidak tampil di Masuk cepat. `password_env` = password diambil dari variabel env itu (`DEVELOPER_PASSWORD` untuk akun developer; kosong = akun dilewati dengan pesan di log). `role_access`: `{ "<role>": { "home": "live", "keys": [...] } }`, developer `{ "full_access": true, "home": "live" }` |
| `data/master/commodity-profiles.json` + `site.json > commodity_profile` | `material`                                                     | profil aktif saja; `kind` dari `waste_material` / `product_materials` (sisanya BCM = waste), `sort` = posisi + 1, `color` ikut urutan                                                                                                                                                                                                                                       |
| `data/master/equipment-models.json`                                     | `equipment_model`, `model_payload`                             | seluruh objek model masuk `specs` (jsonb), `cls` ke kolom `class`; `payload` per material (> 0, material yang ada) juga jadi baris `model_payload`                                                                                                                                                                                                                          |
| `data/master/units.json`                                                | `unit`, `unit_roster`                                          | `operators: {A, B}` jadi baris roster                                                                                                                                                                                                                                                                                                                                       |
| `data/master/operators.json`                                            | `operator`                                                     | `operators[]` + `staff[]`, PIN demo `1234` di-hash                                                                                                                                                                                                                                                                                                                          |
| `data/master/delay-codes.json`                                          | `delay_code`                                                   | kode baru yang dipakai server juga ditambah lewat migration data (`INSERT ... ON CONFLICT DO NOTHING`, nama sama persis dengan JSON); ganti nama kode lama tidak sampai ke server lewat cara ini; sesudah seed kode bisa ditambah, diubah, dinonaktifkan (`is_active`) di Master Data                                                                                       |
| `data/master/quick-messages.json`                                       | `quick_message` (`kind` = kunci JSON, `sort` = urutan di JSON) | isi awal juga lewat migration `20261108090000_master_crud.sql`; sesudahnya diatur di Master Data > Pesan cepat. Skenario demo masih membaca teks dari JSON                                                                                                                                                                                                                  |
| `data/master/breakdown-categories.json`                                 | `breakdown_category`                                           | `mttr_min [a,b]` jadi `int4range(a,b,'[]')`                                                                                                                                                                                                                                                                                                                                 |
| `data/site/road-nodes.geojson`                                          | `road_node`                                                    | properti selain id/kind/name/elev masuk `props`                                                                                                                                                                                                                                                                                                                             |
| `data/site/road-network.geojson`                                        | `road_segment`                                                 | `road` ke `road_code`                                                                                                                                                                                                                                                                                                                                                       |
| `data/site/km-markers.geojson`                                          | `km_marker`                                                    |                                                                                                                                                                                                                                                                                                                                                                             |
| `data/site/geofences.geojson`                                           | `geofence`                                                     | `material` ke `material_code`, `node` ke `node_id`, `active` ke `is_active`, sisanya `props`                                                                                                                                                                                                                                                                                |
| `data/site/routes.json`                                                 | `route`                                                        | `fleet` ke `fleet_id` (FK deferrable), geom dibangun dari segmen (query di bawah)                                                                                                                                                                                                                                                                                           |
| `data/site/cameras.geojson`                                             | `camera`                                                       |                                                                                                                                                                                                                                                                                                                                                                             |
| `data/master/fleets.json`                                               | `fleet`, `fleet_assignment`                                    | truk di `initial_trucks` dapat assignment terbuka                                                                                                                                                                                                                                                                                                                           |
| `site.json > targets.per_shift`                                         | `shift_target`                                                 | dibuat untuk 30 hari histori + hari ini                                                                                                                                                                                                                                                                                                                                     |

Layer visual peta (`site-layout.geojson`, `contours.geojson`, basemap WebP) **tidak** masuk DB. Disajikan sebagai file statis (salin/symlink ke `apps/web/public/map/`).

Query membangun garis rute dari segmen (sudah dites, semua 37 rute jadi LineString utuh):

```sql
UPDATE route r SET geom = sub.g FROM (
  SELECT r2.id,
         ST_LineMerge(ST_Collect(
           CASE WHEN e->>'dir' = 'forward' THEN s.geom ELSE ST_Reverse(s.geom) END
           ORDER BY ord)) AS g
  FROM route r2,
       jsonb_array_elements(r2.edges) WITH ORDINALITY AS x(e, ord)
       JOIN road_segment s ON s.id = x.e->>'edge'
  GROUP BY r2.id
) sub WHERE sub.id = r.id;
```

## 3. Query penting (pola, bukan harus persis)

KM di HR-01 untuk satu titik (linear referencing). Pola untuk data seed: kode memakai rantai ruas lewat simpul (`chainRoad`, `packages/domain/src/sta.ts`), bukan urut ID, karena potongan ruas dari Site Editor bernama `E-001`; di SQL tambahkan `AND is_active`.

```sql
WITH hr AS (
  SELECT ST_LineMerge(ST_Collect(geom ORDER BY id)) AS g FROM road_segment WHERE road_code = 'HR-01'
)
SELECT round((ST_LineLocatePoint(hr.g, ST_SetSRID(ST_MakePoint($1, $2), 4326))
              * ST_Length(hr.g::geography) / 1000)::numeric, 1) AS km,
       ST_Distance(hr.g::geography, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography) AS jarak_ke_jalan_m
FROM hr;
```

Catatan: urutan segmen HR-01 dari ROM adalah E01, E02, E03, E04, E05, E06, E07 dan arahnya sudah dari ROM. Untuk performa, worker sebaiknya pakai versi in-memory (Turf) dari `packages/domain`, query di atas buat validasi.

Geofence yang memuat posisi:

```sql
SELECT id, type, name, speed_limit_kmh FROM geofence
WHERE is_active AND ST_Intersects(geom, ST_SetSRID(ST_MakePoint($1, $2), 4326));
```

Model waktu per unit untuk satu periode (potong interval di batas periode):

```sql
SELECT unit_id, status,
       sum(EXTRACT(EPOCH FROM (LEAST(coalesce(ended_at, $2), $2) - GREATEST(started_at, $1)))) AS detik
FROM unit_state_log
WHERE started_at < $2 AND coalesce(ended_at, $2) > $1
GROUP BY unit_id, status;
```

Lalu PA/MA/UA/EU dihitung di `packages/domain/src/time-model.ts` (bukan di SQL), supaya rumusnya satu.

Untuk periode panjang (7/30 hari, MTD, custom) laporan tidak scan seluruh `unit_state_log`. Tabel `unit_state_daily`
menyimpan detik per unit, status, alasan, dan operator untuk tiap hari produksi yang sudah tutup (mulai DS sampai mulai DS
berikutnya menurut `shift_schedule`, versi awal 06.00 sampai 06.00 WITA; di hari transisi 23 atau 25 jam). Batas tiap hari
dihitung di domain (`productionDaysBetween`) lalu dikirim ke SQL sebagai daftar `[start, end)`.
`stateSeconds()` di `packages/db/src/repo/state-daily.ts` menggabungkan ringkasan itu dengan interval mentah hari berjalan
(hasilnya sama persis dengan query di atas). Ringkasan diisi `refreshStateDaily()`: oleh seed, dan worker tiap 5 menit (dan
saat backlog stream habis) untuk hari yang tutup lebih dari 1 jam lalu menurut data yang sudah diproses (`proc.now`). Tiap
run menghitung ulang 2 hari tutup terakhir (DELETE + INSERT satu transaksi), jadi data telat atau backlog setelah worker
restart ikut masuk. Tabel ini boleh dikosongkan, nanti diisi ulang otomatis.

Produksi per jam shift berjalan:

```sql
SELECT date_trunc('hour', dump_end_at) AS jam, material_code, count(*) AS ritase, sum(payload) AS volume
FROM cycle
WHERE shift_date = $1 AND shift_code = $2 AND status <> 'suspect'
GROUP BY 1, 2 ORDER BY 1;
```

Fuel ratio per fleet (periode):

```sql
WITH prod AS (
  SELECT fleet_id, sum(payload) AS volume FROM cycle
  WHERE dump_end_at >= $1 AND dump_end_at < $2 AND status <> 'suspect' GROUP BY fleet_id
), fuel AS (
  SELECT fa.fleet_id, sum(fh.fuel_used_l) AS liter
  FROM fuel_hourly fh
  JOIN fleet_assignment fa ON fa.unit_id = fh.unit_id
   AND fh.hour_start >= fa.started_at AND fh.hour_start < coalesce(fa.ended_at, 'infinity')
  WHERE fh.hour_start >= $1 AND fh.hour_start < $2 GROUP BY fa.fleet_id
), loader AS (
  SELECT f.id AS fleet_id, sum(fh.fuel_used_l) AS liter
  FROM fleet f JOIN fuel_hourly fh ON fh.unit_id = f.loader_unit_id
  WHERE fh.hour_start >= $1 AND fh.hour_start < $2 GROUP BY f.id
)
SELECT p.fleet_id, p.volume, coalesce(fu.liter, 0) + coalesce(l.liter, 0) AS liter,
       (coalesce(fu.liter, 0) + coalesce(l.liter, 0)) / nullif(p.volume, 0) AS fuel_ratio
FROM prod p LEFT JOIN fuel fu USING (fleet_id) LEFT JOIN loader l USING (fleet_id);
```

## 4. Histori 30 hari (seed:history)

Tujuannya: laporan, tren, dan Ringkasan langsung terisi saat demo. Pendekatan:

- **Hari D-30 sampai D-1**: generator statistik (cepat) di `packages/db/src/seed/history.ts`, pakai angka `fleets.json > calibration` + variasi acak (seed tetap). Isi `cycle` (durasi per fase), `unit_state_log` (lalu diringkas ke `unit_state_daily` di akhir seed), `fuel_hourly`, `refuel_event`, `overspeed_event`, `breakdown` (resolved), `alert` (resolved/dismissed) + `alert_activity`, `weather_log`, `shift_target`.
  - Variasi realistis: 35% shift siang hujan sore dan 15% shift malam hujan (ringan 45 sampai 105 menit, lebat 2 sampai 4 jam, standby S01), 2 sampai 4 breakdown truk per hari (kategori sesuai `weight_truck`, sebagian dengan keterangan operator), 3 sampai 8 overspeed per hari (lebih sering dari operator `agresif`), 1 sampai 2 selisih BBM per minggu. Antri muat turun 30% sejak tindakan perbaikan contoh dibuat (9 hari lalu) dan ban bocor makin jarang sejak 12 hari lalu; baseline 3 contoh tindakan dihitung dari histori 7 hari sebelum dibuat.
  - Aktivitas manusia (`seed/activity.ts`): chat unit + broadcast 2 hari terakhir (sudah dibaca), 22 perintah dispatch 3 hari terakhir (selesai/batal/kedaluwarsa, tidak ada yang aktif), alert idle, sinyal hilang, HM akhir belum diisi, zona terlarang, dan operator belum fit dengan status beragam (terbuka, diterima, ditangani, selesai, diabaikan).
  - Achievement produksi harian 85 sampai 105% target, hari hujan lebih rendah.
  - Sumber `backfill` di kolom `source`.
  - `operator_session` `source = 'sim'`: tiap shift histori, satu sesi per operator roster unit bertablet (38 per shift), login = mulai shift + `simLoginDelayMs` (RNG terpisah `seed * 7919 + 101`, jadi data histori lain tidak bergeser), logout = akhir shift `shift_end`, tanpa HM, `summary` dihitung di JS dari array interval dan ritase yang sama dengan aturan `sessionSummary` (dijaga `history.test.ts`). Dengan ini layar Kehadiran tanggal lama terisi (sekitar 15% terlambat).
- **Hari ini dari awal shift sampai sekarang**: simulator jalan fast-forward (warm-up) dan datanya diproses worker lewat jalur normal (`tlm:raw`), jadi konsisten dengan data live. `telemetry` cuma ada untuk periode ini (buat Playback).

Ukuran kira-kira: ~31 ribu baris `cycle` (sekitar 1.000 ritase per hari), 150 sampai 250 ribu baris `unit_state_log`, ~25 ribu baris `fuel_hourly`. Seed histori harus selesai < 60 detik.

## 5. Yang dihitung worker (live)

| Turunan                 | Tabel                                                                                                    | Pemicu                                                                                                                                    |
| ----------------------- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| status & aktivitas unit | `unit_state_log` (+ `live:unit:{id}`)                                                                    | tiap telemetri + event `evt:ops`                                                                                                          |
| masuk/keluar geofence   | `geofence_event`                                                                                         | perubahan zona                                                                                                                            |
| ritase                  | `cycle`                                                                                                  | keluar geofence dumping setelah muat                                                                                                      |
| overspeed               | `overspeed_event` + `alert`                                                                              | aturan 03-domain bagian 7                                                                                                                 |
| idle                    | `alert` tipe `idle` (opsional, jangan spam: maks 1 per unit per jam)                                     | aturan idle                                                                                                                               |
| BBM per jam             | `fuel_hourly` (upsert)                                                                                   | tiap telemetri                                                                                                                            |
| rekonsiliasi isi ulang  | `refuel_event.deviation_pct` + `alert`                                                                   | event isi ulang                                                                                                                           |
| offline                 | `unit_state_log` status `offline` + `alert`                                                              | tidak ada data > 60 detik                                                                                                                 |
| saran dispatch          | `dispatch_suggestion` + `alert` tipe `dispatch_suggestion`                                               | dievaluasi tiap 60 detik, jangan bikin saran sama berulang                                                                                |
| Operator belum fit      | `alert` tipe `fit_to_work` (warning, dispatcher + safety, `ref_table operator_session`)                  | dibuat web (bukan worker) saat form bugar selamat dijawab berisiko, judul "{unit}: operator belum fit ({risiko})"; tidak selesai otomatis |
| HM akhir belum diisi    | `alert` tipe `hm_missing` (info, dispatcher, `ref_table operator_session`)                               | sesi ditutup `timeout`, judul "HM akhir {unit} belum diisi"; selesai otomatis saat event `session_hm_filled`                              |
| fatigue operator        | `alert` tipe `fatigue` (`drowsy` critical, `fatigue` warning, safety + dispatcher, `payload.operatorId`) | event `dms` di telemetri dashcam, maks 1 per unit per 10 menit; Safety > Fatigue operator membaca alert ini                               |
| cuaca                   | `weather_log` (tutup catatan terbuka, buka yang baru)                                                    | event `weather_changed` (input dispatcher di topbar, Demo Panel, SCN-04)                                                                  |
| KPI shift               | `live:kpi:shift` + event `kpi`                                                                           | tiap 10 detik; UA tanpa standby di jam hujan, `prodPerHour` per EWH (03-domain bagian 3)                                                  |
| ringkasan status harian | `unit_state_daily`                                                                                       | tiap 5 menit (hari produksi yang sudah tutup)                                                                                             |
| statistik planner       | `ANALYZE` seluruh DB                                                                                     | saat worker start + tiap 1 jam, juga di akhir seed                                                                                        |
