# Site Monitoring, Site Editor, jalan, rambu, pemandu arah: rancangan

Tanggal: 12 Nov 2026. Sumber: `docs/15-site-editor-meeting-12-nov.md` (bagian A = hasil meeting, bagian E = jawaban Abel, mengikat), kode di branch `feat/demo-feedback-w2`.
Status: S1 selesai (`feat/site-editor-s1`), S2 geofence berpasangan selesai 13 Nov (`feat/site-editor-s2`, menunggu tes manual Abel), S3 machine trail selesai 12 Nov (`feat/site-editor-s3`, menunggu tes manual Abel), S4 jalan custom + STA selesai 13 Nov (`feat/site-editor-s4`, menunggu tes manual Abel), S5 rambu online + notifikasi tablet + import DXF selesai 13 Nov (`feat/site-editor-s5`, menunggu tes manual Abel), S6 pemandu arah tablet selesai 12 Nov (`feat/site-editor-s6`, menunggu tes manual Abel), S7 polish (kotak Lapisan peta, jejak kuning, STA 500/100/50 m, lengkung halus, dialog konfirmasi, blok arahan di panel kanan + kalimat baru, toast batas speed turun) selesai 13 Nov (`feat/site-editor-s7`, menunggu tes manual Abel). Daftar unit (U-3) dan hak akses CRUD punya rancangan sendiri.

Tanda: **[Abel]** = diputuskan Abel di `docs/15` bagian E. **[Claude]** = keputusan Claude, boleh dibalik Abel. Sisanya bebas untuk builder.

## 1. Maksud

Dispatcher perlu mengatur site seperti di lapangan: bentuk area kerja yang pas, jalan baru yang dibuka minggu ini, patok STA, dan rambu. Sekarang semua itu campur di satu halaman "Rute & Geofence", dan satu polygon per area tidak bisa membedakan truk yang antri dengan yang sedang muat/buang.

Hasil yang diinginkan:
- Orang yang cuma mau **melihat** site punya halaman bersih tanpa tombol edit.
- Dispatcher punya **satu tempat edit** dengan alat yang enak (geser, skala, ubah bentuk), jejak alat asli sebagai acuan, dan perubahan langsung dipakai worker.
- Status unit (antri, muat, buang, travel) dan ritase dihitung dari **2 kotak** yang meniru cara lapangan berpikir.
- Operator di tablet dapat **peringatan rambu** dan **arahan belok** tanpa melihat layar terus.

## 2. Tujuan, bukan tujuan, anti tujuan

Tujuan:
1. **Site Monitoring** = halaman Rute & Geofence mode lihat: peta site + geofence + rute + rambu + STA, tanpa edit, tanpa unit live. [Abel]
2. **Site Editor** halaman baru, semua edit pindah ke sini: geser utuh (sudah ada), skala, ubah bentuk polygon; warna per fungsi. [Abel]
3. **Geofence berpasangan**: tiap area kerja (ungu processor / merah front) punya kotak kuning destination; area lama dimigrasi; status dan ritase dihitung dari 2 kotak, 1 putaran = 1 rit, front = logika cermin. [Abel]
4. **Machine trail** di Site Editor: garis 1 / 8 / 24 jam, semua hauler, saring fleet, makin sering dilewati makin tebal. [Abel]
5. **Jalan custom** digambar dispatcher + **STA** otomatis tiap 50 m dari awal tiap ruas (format `STA 0+050`) + STA manual. [Abel]
6. **Rambu online** di jalan: set standar tambang + teks bebas, dipasang dispatcher, import DXF, notifikasi tablet 200 m sebelum rambu (toast + bunyi pendek), rambu batas speed mengganti angka batas di tablet. [Abel]
7. **Pemandu arah tablet**: teks + suara (Web Speech, Bahasa Indonesia), pengumuman 300 m, 100 m, sekarang; belokan dari graf jalan + rute. [Abel]

Bukan tujuan (rancangan ini):
- Undo/redo di editor (Esc batal tetap ada), rotasi polygon, edit geometri jalan bawaan site (cuma jalan buatan editor). [Claude]
- Hitung ulang ritase lama dengan aturan 2 kotak (histori tetap apa adanya, lihat bagian 5.4). [Claude]
- Reroute otomatis saat truk keluar rute; arahan untuk unit tanpa rute (support, LV). [Claude]
- Export DXF, rambu yang berlaku lintas simpang. [Claude]
- Heatmap raster untuk trail (pakai garis berbobot). [Abel memilih garis]

Anti tujuan (gagal walau jalan):
- Riwayat ritase, laporan produksi, atau fleet lama jadi rusak/hilang referensinya.
- Simulator menulis status atau ritase sendiri; jalan pintas ke tabel turunan.
- Rambu batas speed baru membanjiri overspeed palsu karena simulator tidak tahu rambunya.
- Suara pemandu cerewet (pengumuman sama berulang) atau telat sampai tidak berguna.
- Peta penuh label STA sampai jalan tidak terbaca.
- Edit migration lama; hex di komponen; browser polling DB tiap detik; em dash/en dash di teks.

## 3. Batasan

- Stack tetap (CLAUDE.md). Geometri pakai Turf (`@turf/turf` sudah terpasang: `transformScale`, `transformTranslate`, `along`, `lineSlice`) dan PostGIS (`ST_Transform`, `ST_LineSubstring`, `ST_Buffer`). Tidak ada dependency baru kecuali parser DXF, yang **butuh izin Abel** (bagian 9).
- Skema berubah lewat migration baru saja, setelah `20261111120000_rename_front_disposal_areas.sql`.
- Lapisan backend route -> controller -> service -> repository, modul `apps/web/src/server/modules/<domain>/`. Rumus murni (STA, belokan, posisi di rute, aturan 2 kotak) di `packages/domain` dengan Vitest.
- Channel/key Redis cuma dari `packages/shared/src/channels.ts`; event baru didaftarkan di `packages/shared/src/events.ts`.
- Semua teks lewat `tr()` + `apps/web/src/lib/i18n/en.ts`. Warna lewat token baru di `globals.css` + `docs/06-design-system.md`.

## 4. Halaman dan akses

### 4.1 Site Monitoring `/site`

- Menu "Site Monitoring" menggantikan "Rute & Geofence". `/geofences` dialihkan ke `/site` supaya bookmark lama tetap jalan. [Claude]
- Isi: peta (komponen `SiteMap` di `components/map/site-map.tsx` tanpa layer unit), panel kiri daftar geofence per tipe + daftar rute (`RouteList` dari `components/geofences/route-panel.tsx`, mode baca), panel kanan info fitur yang diklik (geofence: tipe, material, excavator, fleet pemakai; jalan: nama, panjang, batas; rambu: jenis, nilai; STA: label). [Abel isi, Claude tata letak]
- Saklar layer: Geofence, Jalan, STA, Rambu, Rute fleet. Legenda warna 4 fungsi. Tombol "Buka Site Editor" hanya kalau user punya `site_editor`.
- Data dari endpoint baca yang sama dengan editor; segar lewat SSE `site_changed` (sudah dipakai `publishUi` di `geofences.service.ts` dan `routes.service.ts`).

### 4.2 Site Editor `/site/editor`

- Pakai kerangka `EditorView` (`components/geofences/editor-view.tsx`: grid 300 px / peta / 340 px) dan `EditorMap` (`editor-map.tsx`), dipindah ke `components/site/`. Tab: **Geofence**, **Jalan**, **Rambu & STA**, **Rute** (rute custom pindah dari halaman lama). [Claude]
- Tidak menampilkan unit live. Kotak "Lapisan peta" kanan atas (S7): sakelar STA, Rambu, dan **Jejak**; Jejak on menampilkan periode (1 jam / 8 jam / 24 jam, default 8) + pilihan fleet. [Abel, bentuk sakelar S7]
- Teks atas tetap jujur: "Perubahan langsung dipakai worker untuk ritase, overspeed, dan zona."

### 4.3 Kunci akses [Claude]

- Kunci lama `geofences` tetap (id internal, tidak terlihat user), labelnya di `ACCESS_CATALOG` (`packages/shared/src/access.ts`) jadi "Site Monitoring", deskripsi "Lihat peta site, geofence, jalan, dan rambu". Tidak perlu migrasi `role_access`.
- Kunci baru `site_editor` (grup `controlling`, "Site Editor", "Ubah geofence, jalan, STA, rambu, dan rute"). Migration baru menambah `role_access` dispatcher dan admin (yang sekarang punya `geofences`); `data/master/users.json > role_access` ikut diubah karena dites sama (`packages/db/src/repo/access.test.ts`). `nav.ts` dapat entri `/site/editor`.
- API: semua GET `/api/site/*` butuh `geofences` atau `site_editor`; semua POST/PATCH/DELETE dan `/api/site/trail` butuh `site_editor`.
- Kalau rancangan hak akses CRUD selesai duluan: Site Monitoring = hak "lihat", Site Editor = menu sendiri dengan tambah/ubah/hapus. Kunci `site_editor` tetap dipakai.

## 5. Geofence berpasangan dan status otomatis

### 5.1 Fungsi dan warna [Abel]

| Fungsi         | Tipe DB              | Token                          | Warna                                                   | Arti                       |
| -------------- | -------------------- | ------------------------------ | ------------------------------------------------------- | -------------------------- |
| Front          | `loading`            | `--gf-loading` (tetap)         | merah `#E5484D`                                         | area excavator memuat      |
| Processor      | `dumping`            | `--gf-dumping` (nilai diganti) | ungu (hue `chart-6`: `#9085E9` gelap, `#6250D6` terang) | disposal, ROM, crusher     |
| Destination    | `destination` (baru) | `--gf-destination` (baru)      | kuning `#F0C419` (nilai lama `--gf-dumping`)            | kotak antri di jalan masuk |
| Waypoint jalan | bukan geofence       | `--gf-waypoint` (baru)         | biru `--info`                                           | STA dan titik jalan        |

- Nama token lama dipertahankan supaya tidak ada rename massal; cuma nilai `--gf-dumping` yang berubah. [Claude]
- Label tipe: "Area front", "Processor", "Destination". Nama geofence yang ada ("Area Disposal ...") tidak diubah. [Claude]
- Layer peta di `components/map/style.ts`: `gf-fill` dan `gf-line` ditambah `destination` (isi 18%, garis 1,5 px). Tablet ikut karena memakai `buildStyle` yang sama.

### 5.2 Model data (migration `20261113100000_paired_geofence.sql`)

- `geofence.type` CHECK ditambah `'destination'` (drop + add `geofence_type_check`).
- Kolom baru `geofence.parent_id text REFERENCES geofence(id) ON DELETE CASCADE`. CHECK: `(type = 'destination') = (parent_id IS NOT NULL)`. Unique index `ON geofence(parent_id) WHERE type = 'destination'` (satu kotak per area). Parent wajib `loading` atau `dumping` (dicek service).
- ID kotak: `GF-DS-` + ekor ID parent (`GF-LZ-01` jadi `GF-DS-LZ-01`), nama "Destination " + nama parent. Tambah `destination: 'GF-DS'` di `ID_PREFIX` (`geofences.schema.ts`), `GEOFENCE_TYPES`, `GeofenceType` (`packages/domain/src/geofence-index.ts`), `GeofenceRow` (`packages/db/src/repo/site-geo.ts`), `GF_TYPES`/label (`components/geofences/labels.ts`).
- Fungsi SQL `fms_destination_box(gf_id text) RETURNS geometry` dibuat di migration yang sama, dipakai tiga tempat sehingga cuma ada satu rumus: (1) migration untuk DB yang sudah ada, (2) seed (`packages/db/src/seed/master.ts` setelah insert geofence, karena `make reset` menjalankan migration saat tabel geofence masih kosong), (3) service saat area kerja baru dibuat atau tombol "Buat ulang dari jalan masuk". [Claude]
- Rumus kotak: ruas jalan (`road_segment`) yang memotong batas area; dari titik potong, ambil 80 m jalan ke arah luar (`ST_LineSubstring`), buffer `width_m / 2 + 5` m dengan ujung datar, dikurangi polygon area (`ST_Difference`), digabung kalau ada beberapa jalan masuk (geom memang `MultiPolygon`). Tidak ada jalan yang memotong: tidak dibuat, editor memberi tanda "Belum punya kotak destination". [Claude]
- `migrate:down`: hapus `geofence_event` milik kotak, hapus baris destination, drop kolom, kembalikan CHECK, drop fungsi.

### 5.3 Aturan status dan ritase [Abel aturan, Claude detail]

Dua kotak per sisi: D = destination (kuning), W = area kerja (merah front / ungu processor).

| Kejadian                                                                          | Truk kosong, sisi front      | Truk bermuatan, sisi processor |
| --------------------------------------------------------------------------------- | ---------------------------- | ------------------------------ |
| masuk D                                                                           | `queue_load` (Queue loading) | `queue_dump` (Queue dump)      |
| masuk W                                                                           | `loading`                    | `dumping`                      |
| diam di W >= `min_load_dwell_s` (60 s) / `min_dump_dwell_s` (25 s), lalu keluar W | jadi bermuatan               | jadi kosong, **1 rit dicatat** |
| keluar W lewat D, lalu keluar D                                                   | `hauling` (Travel load)      | `returning` (Travel empty)     |

- Nilai aktivitas tidak bertambah: `queue_load`, `loading`, `hauling`, `queue_dump`, `dumping`, `returning` sudah ada di `CycleActivity` (`detectors.ts`) dan `unit_state_log.activity`. Status delay D01/D02 dari `autoStatus` di `interpreter.ts` tetap.
- Waktu siklus: `queue_load_at` = masuk D front, `load_start_at` = masuk W front, `load_end_at` = keluar W front, `dump_arrive_at` = masuk D processor, `dump_start_at` = masuk W processor, `dump_end_at` = keluar W processor, `cycle_end_at` = masuk D front berikutnya (tetap arti "tiba lagi di area muat").
- Aturan suspect lama tetap: muat tanpa buang, buang tanpa muat, siklus > `max_cycle_min`.
- **D milik fleet lain**: kotak destination sering di jalan yang dilewati banyak fleet. D dihitung hanya kalau parent-nya target truk saat itu (kosong: `fleet.load_geofence_id`, bermuatan: `fleet.dump_geofence_id`) **atau** truk berhenti (< 3 km/jam) di dalamnya. `UnitMeta` di `interpreter.ts` ditambah `targets: { loadGeofenceId, dumpGeofenceId }`, diisi worker dari `ctx.fleets`. [Claude]
- **Syarat dekat excavator / titik buang dilepas** di mode berpasangan: dwell = diam di mana pun di dalam W (area disposal luas, truk buang tersebar). `atLoader` tetap dipakai untuk aktivitas excavator: `loadingAt` hanya diisi kalau truk `loading` **dan** `atLoader`, supaya excavator nganggur (hang) tetap terdeteksi. [Claude]
- **Cadangan**: area kerja tanpa kotak destination memakai logika lama apa adanya (radius antri 160 m, `atLoader`, `dumpPoints`). Ini menjaga `sim:check` (geofence dari file, tanpa kotak) dan DB yang belum dimigrasi. [Claude]
- Akibat yang perlu diketahui: truk yang menunggu **di dalam** area front sekarang terhitung Loading (aturan Abel), jadi `load_s` naik dan `queue_load_s` turun dibanding data lama. Masuk pertanyaan Abel no. 3.
- `excluded_geofence_types` idle (`site.json > rules.idle` dan `DEFAULT_INTERPRETER_RULES`) ditambah `destination`.

### 5.4 Perubahan kode worker

- `packages/domain/src/detectors.ts`: `CycleSample` dapat `loadQueueZone` dan `dumpQueueZone` (ZoneRef parent dari D yang berlaku). `CycleTracker` memakai keduanya untuk tiba/antri dan W untuk muat/buang; tanpa keduanya jalur lama. Field baru diberi nilai awal di deklarasi class, sehingga `restore()` dari snapshot lama (`Object.assign`) tetap aman.
- `packages/domain/src/interpreter.ts` `process()`: cari D di `zones` (`type === 'destination'`), petakan ke parent lewat `parentId`, terapkan aturan fleet lain, isi sampel.
- `apps/worker/src/context.ts`: `toGeofenceInputs` bawa `parentId`; `reloadGeofences` sudah dipanggil saat `geofence_changed`, tidak ada event baru.
- Tes Vitest di `detectors.test.ts`: putaran penuh front dan processor, lewat D fleet lain tanpa berhenti, berhenti di D fleet lain, area tanpa D (jalur lama tidak berubah), restore snapshot lama.

### 5.5 Histori tetap sah

- ID area kerja tidak berubah, jadi `cycle.load_geofence_id/dump_geofence_id`, `fleet.load_geofence_id/dump_geofence_id`, dan `geofence_event` lama tetap menunjuk baris yang sama. Fleet tidak boleh menunjuk kotak destination (Setting fleet cuma menampilkan `loading`/`dumping`; service menolak).
- Ritase lama tidak dihitung ulang; seed histori 30 hari (`packages/db/src/seed/history.ts`) menulis ID area kerja seperti sekarang. `docs/03-domain-mining.md` bagian 4 ditulis ulang dengan tanggal berlakunya aturan 2 kotak.
- Hapus geofence tetap ditolak kalau sudah punya riwayat (`isReferenced` di `geofences.service.ts`); kotak destination ikut terhapus bersama parent-nya (CASCADE), tidak bisa dihapus sendiri, tapi bisa dibuat ulang.

### 5.6 Editor geofence

- **Skala**: 4 pegangan di sudut kotak batas polygon terpilih; seret = skala seragam dari titik tengah (`transformScale`). Lingkaran tetap pakai pegangan jari-jari yang ada. Geser utuh sudah ada (`role: 'body'` di `editor-map.tsx`); helper baru di `components/geofences/draw.ts`: `scaleRing`, `translateRing`.
- **Ubah bentuk**: titik sudut + titik tengah (sudah ada: `midpoints`, `insertAt`, `removeAt`).
- Pilih area kerja = kotak D-nya ikut tersorot; D bisa dipilih dan diedit sendiri (tipe dan parent terkunci). Simpan D: server memotong bagian yang menimpa W (`ST_Difference`) dan menolak kalau D lebih dari 30 m dari W atau menimpa area kerja lain.
- Buat area kerja baru: server langsung membuat D dengan `fms_destination_box`; kalau gagal, form menampilkan tombol "Gambar kotak destination".

## 6. Machine trail

- Endpoint `GET /api/site/trail?hours=1|8|24&fleetId=F1` (akses `site_editor`), modul `server/modules/site/`.
- SQL (agregasi di DB, bukan di browser): titik `telemetry` unit `class = 'dump_truck'` dalam jendela waktu, dibulatkan ke grid 0,0001 derajat (sekitar 11 m di lintang site), pasangan titik berurutan per unit (`LAG`, jeda <= 30 s, sel berbeda) jadi ruas pendek, arah dinormalkan, `GROUP BY` ruas, hitung `n`. Saring fleet lewat `fleet_assignment` yang aktif pada `ts`. Pakai PK `(unit_id, ts)` + BRIN `ts` yang ada. [Claude]
- Respon GeoJSON garis dengan `n`; target < 15.000 fitur untuk 24 jam (cek di `make seed`, kalau lewat perbesar grid).
- Layer `trail` di bawah geofence: `line-width` dan `line-opacity` interpolasi dari `ln(n)`, warna token `--accent` kuning (S7, dulu `--ink-2`), legenda "kuning tipis = jarang dilewati, tebal = sering". Tidak live: TanStack Query `staleTime` 5 menit + tombol Muat ulang.
- Pola endpoint jejak per unit yang ada: `track()` di `server/modules/units/units.repository.ts`.

## 7. Jalan custom dan STA

### 7.1 Model data (migration `20261113110000_custom_roads.sql`)

- `road_segment` dan `road_node` ditambah `source text NOT NULL DEFAULT 'site' CHECK (source IN ('site','editor'))`, `is_active boolean NOT NULL DEFAULT true`, `created_by`, `created_at`, `updated_at`.
- Tabel baru `road_point` (STA manual dan rambu, satu tabel karena dua-duanya titik di jalan): `id text PK` (`STA-0001`, `RS-0001`), `kind text CHECK (kind IN ('sta','sign'))`, `segment_id text NOT NULL REFERENCES road_segment(id)`, `offset_m numeric(9,1)` (dari `from_node`), `direction text CHECK (direction IN ('forward','reverse','both'))`, `sign_type text` (null untuk STA), `speed_limit_kmh smallint`, `label text`, `source text CHECK (source IN ('editor','dxf'))`, `is_active`, `props jsonb` (batch import), `geom geometry(Point,4326)`, `created_by`, `created_at`, `updated_at`. CHECK: `sign_type = 'speed_limit'` wajib `speed_limit_kmh`.
- Tidak ada migrasi data; seed tetap mengisi jalan site dengan `source = 'site'`.

### 7.2 Menggambar jalan

- Tab Jalan: klik titik untuk polyline; ujung **menempel** ke simpul yang ada (radius 25 m), ke titik di tengah ruas yang ada (ruas dipecah), atau jadi simpul ujung baru. Isian: kode jalan, nama, jenis (`access` default), batas speed, lebar, dua arah.
- **Pecah ruas** (satu transaksi): ruas lama dipotong dua, potongan pertama tetap ID lama, potongan kedua ID baru; `route.edges` yang memuat ID lama ditulis ulang `{E05}` jadi `{E05},{E-xx}` (urutan dibalik untuk `reverse`); `route.geom` dan `length_m` dihitung ulang dengan `RoadGraph.buildPath` (`packages/domain/src/graph.ts`). [Claude]
- Nonaktif/hapus: ruas yang dipakai rute fleet aktif ditolak 409 (pola `GEOFENCE_IN_FLEET` di `geofences.service.ts`); ruas yang pernah dipakai rute apa pun cuma bisa dinonaktifkan. Jalan bawaan site tidak bisa diubah geometrinya.
- Setelah simpan: `publishOps` event baru `road_changed`, `publishUi` `site_changed` kind `road`, `cmd:sim` baru `roads_changed`.

### 7.3 Siapa yang memuat ulang graf

- Web: cache `roadGraph()` di `server/modules/routes/road-graph.ts` sekarang sekali per proses ("jaringan jalan tidak diubah saat app jalan"). Tambah `resetRoadGraph()` dipanggil service jalan. Graf hanya dari ruas aktif.
- Peta: sumber `roads` di `buildStyle` (`style.ts`, sekarang file statis `/map/road-network.geojson`) diganti `GET /api/site/roads` (GeoJSON ruas aktif dari DB, plus properti `has_speed_sign`).
- Worker: `road_changed` memuat ulang `prepareRoads` + `createLocator` + `road_point` di `context.ts` (pola `reloadGeofences`).
- Simulator: lihat bagian 10.

### 7.4 STA [Abel aturan, Claude tampilan]

- STA otomatis **tidak disimpan**: dihitung dari geometri ruas, tiap 50 m dari `from_node`. Helper murni di `packages/domain/src/format.ts`: `formatSta(m)` -> `STA 0+050`, `STA 1+250`; dan `staOffsets(lengthM, 50)`.
- **Dijawab Abel 12 Nov: per jalan utuh.** STA dihitung sepanjang satu jalan (kode jalan, mis. HR-01) dari titik nolnya, menembus simpang, sama dengan patok KM yang ada. Ruas (`road_segment`) cuma potongan penyusunnya.
- Tampilan (titik biru `--gf-waypoint`, diubah S7): zoom >= 17 semua tiap 50 m, zoom 16 sampai 17 kelipatan 100 m, zoom 15 sampai 16 kelipatan 500 m, di bawah 15 disembunyikan. Patok KM HR-01 yang ada (`km_marker`) tetap.
- STA manual: `road_point kind = 'sta'`, label bebas (default STA di posisi itu), selalu tampil mulai zoom 15.

## 8. Rambu online

### 8.1 Jenis dan pemasangan [Abel]

- `sign_type`: `speed_limit` (pakai angka), `uphill` (tanjakan), `downhill` (turunan), `sharp_curve` (tikungan tajam), `intersection` (simpang), `stop`, `equipment_area` (area kerja alat), `dust` (debu/jarak pandang), `no_overtaking` (larangan menyalip), `text` (teks bebas di `label`).
- Tab Rambu & STA: pilih jenis, klik jalan; titik menempel ke ruas terdekat (maks 30 m), arah default searah ruas, bisa diganti "dua arah". Ikon digambar di `components/map/icons.ts` (pola ikon `sign` yang ada), layer `rp-sign`.
- Rambu speed otomatis yang berulang (`road-sign` di `style.ts`, isi dari `speed_limit_kmh` ruas) disembunyikan di ruas yang punya rambu `speed_limit` dari editor (`has_speed_sign`). [Claude]

### 8.2 Efek batas speed [Claude, pertanyaan no. 1]

- Rambu `speed_limit` berlaku dari titik rambu sampai ujung ruas searah rambu (tidak lewat simpang). Dihitung di `TelemetryInterpreter.roadLimit()`: posisi + arah unit di ruas -> batas dari rambu terakhir yang sudah dilewati, kalau tidak ada pakai `speed_limit_kmh` ruas. `limitRef` = ID rambu.
- Karena `u.limit` worker sudah dikirim ke tablet (`me.lim` di `tablet-main.tsx`), angka batas di tablet ikut berubah tanpa kode tablet tambahan, dan laporan overspeed memakai batas yang sama dengan yang dilihat operator.

### 8.3 Notifikasi tablet 200 m [Abel]

- Tablet ambil `GET /api/tablet/road-points` (rambu aktif) sekali + saat `site_changed`, pola `/api/tablet/geofences`.
- "Di jalurnya" = rute aktif yang sudah dipakai `tablet-main.tsx` (`orderRoute.geom`, kalau tidak `fleet.haul`/`fleet.ret` sesuai muatan). Rambu dihitung ada di rute kalau <= 15 m dari garis dan arahnya cocok.
- Helper murni baru `alongRoute(coords, lon, lat)` -> `{ atM, offM }` di `packages/domain` (proyeksi `LocalProjection`), dites. Tiap update posisi: rambu dengan `0 < atM_rambu - atM_unit <= 200` dan belum diumumkan di perjalanan ini -> toast.
- Toast jenis baru `sign` di `components/tablet/toasts.ts` (`useTabletToasts`), judul "Rambu 200 m: Tikungan tajam" / "Batas 20 km/jam dalam 200 m", + `play('sign')` nada pendek baru di `lib/sound.ts`. Kunci sekali-umum: ID rambu + ID rute + status muatan.
- Catatan: toast "Mendekati area" di brief sebenarnya adalah toast **masuk** zona (`case 'zone'` di `tablet-app.tsx`); itu tidak diubah.

### 8.4 Import DXF [Abel format, Claude cara]

- Parser: **`dxf-parser`** (npm, MIT, JavaScript murni, tanpa dependency). Dependency baru: **perlu izin Abel** (pertanyaan no. 2). Kalau ditolak: import GeoJSON/CSV tanpa library.
- Alur: unggah `.dxf` (maks 5 MB) -> `POST /api/site/road-points/import/preview` -> tabel pratinjau -> `POST .../import` simpan. Parse di server.
- Entitas: `INSERT` (blok rambu; dispatcher memetakan nama blok ke `sign_type` di pratinjau, pemetaan diingat di `props`), `TEXT`/`MTEXT` terdekat <= 10 m jadi label atau angka batas speed, `POINT` jadi STA manual.
- Koordinat: DXF tambang biasanya UTM meter. Pilihan sistem koordinat di dialog, default **EPSG:32750 (UTM 50S, Kaltim)**; konversi lewat PostGIS `ST_Transform`, tanpa proj4.
- Pratinjau per baris: jenis, posisi, ruas tujuan, jarak ke jalan, status (oke / lebih dari 30 m dari jalan / blok belum dipetakan). Simpan cuma baris oke, `source = 'dxf'`, ID batch di `props`.

## 9. Pemandu arah tablet

- Belokan dihitung **server** dari graf: fungsi murni `routeManeuvers(graph, edges, fromNode)` di `packages/domain/src/graph.ts`. Simpang = simpul dengan >= 3 ruas aktif. Arah dari selisih bearing 25 m sebelum dan sesudah simpang: < 25 derajat lurus, 25 sampai 150 kiri/kanan, > 150 putar balik. Plus manuver akhir "tiba di {tujuan}". [Claude]
- Data ke tablet: `TabletState.fleet` dapat `haulSteps`/`retSteps`, `orderRoute` dapat `steps` (`components/tablet/types.ts`); tiap langkah `{ atM, kind, road, lon, lat }`.
- Klien: posisi di rute pakai `alongRoute` (bagian 8.3). Pengumuman per manuver per perjalanan: <= 300 m (lewati kalau pertama terlihat sudah < 120 m), <= 100 m, <= 25 m "sekarang". Contoh (kalimat S7): "Dalam 300 meter belok kiri ke HR-02", "Dalam 100 meter ...", "Belok kiri sekarang ke HR-02", "Tiba di Area Front EX-01"; jarak dibulatkan 50 m. Sesudah belok, kalau manuver berikutnya > 150 m: sekali "Lurus terus N meter" (menggantikan "Dalam 300 meter" kalau manuver itu sudah dalam 300 m). Dua manuver < 100 m digabung: "Belok kanan sekarang ke HR-02, lalu belok kiri".
- Tampilan (dipindah S7): blok arahan paling atas di panel kanan tablet (HP: baris pertama di bawah peta), jadi peta tidak tertutup. Panah + jarak + aksi, baris kedua langkah berikutnya ("Lalu lurus 50 m, belok kiri"), angka `tabular-nums`, terlihat terus selama rute aktif (kecuali unit diam di luar garis rute, mis. titik muat di dalam front: blok disembunyikan; keputusan rencana S6) dan disembunyikan selama kartu Arahan penugasan tampil. Kiri atas peta tinggal banner pelanggaran dan tombol Ikut arah.
- Suara: `speechSynthesis` + `SpeechSynthesisUtterance`, `lang = 'id-ID'` (atau `en-US` kalau bahasa aktif EN), dibuka dengan tap yang sama dengan `unlock()` di `lib/sound.ts`. Tidak ada suara Indonesia di perangkat: teks + nada saja, ditandai sekali di layar. Tombol bisu di tablet, disimpan `localStorage` per perangkat (try/catch, pola `tablet-app.tsx`).
- Keluar rute (> 40 m dari garis selama 10 s): arahan berhenti, blok "Di luar rute", tanpa reroute.

## 10. Dampak simulator

Simulator tetap cuma mengirim telemetri mentah (`tlm:raw`); status, ritase, overspeed tetap dihitung worker.
- **2 kotak**: tidak ada perubahan logika. Cek visual: kalau antrian FIFO truk (`docs/07-simulator.md` bagian 4.1) jatuh di dalam polygon front, status Queue jarang terlihat; rapikan polygon/kotak di seed atau geser titik antri ke jalan masuk. `make sim-check` harus tetap lolos.
- **Jalan custom**: simulator sekarang membaca graf dari file (`siteFiles.roadNetwork()` di `apps/simulator/src/world.ts`), padahal rute fleet dari DB. Rute yang memakai ruas baru akan error "Edge ... tidak ada di graf". Jadi `loadFleetWorld` (`packages/db`, dipakai `apps/simulator/src/fleet-source.ts`, koneksi baca saja) ikut memuat ruas dan simpul aktif; dimuat ulang saat `cmd:sim roads_changed`; truk yang edge-nya berubah dirutekan ulang seperti `applyFleetData`. File tetap cadangan tanpa DB.
- **Rambu speed**: simulator membaca `road_point` rambu `speed_limit` (baca saja) dan memperlakukannya seperti batas zona x `speed_compliance`. Tanpa ini setiap rambu baru langsung jadi overspeed palsu.
- Pemandu arah dan trail: tidak ada dampak.

## 11. Pembagian sub proyek (urut, masing-masing bisa dirilis sendiri)

Urutan Abel (`docs/15` bagian D) dipertahankan; langkah 2 dan 3 dipecah karena risikonya beda; trail dimajukan karena kecil dan membantu dispatcher menaruh kotak destination di titik yang benar. [Claude]

1. **S1 Site Monitoring + Site Editor dasar**: `/site` baca saja, `/site/editor`, kunci `site_editor`, skala + ubah bentuk, warna 4 fungsi (token). Tanpa perubahan worker. Selesai: dispatcher bisa geser/skala/simpan; role tanpa `site_editor` tidak melihat tombol edit dan API menolak.
2. **S2 Geofence berpasangan + status otomatis**: migration + `fms_destination_box`, seed, editor kotak D, `CycleTracker`/interpreter, tes, docs 03. Selesai: putaran simulasi menampilkan Queue/Loading/Travel load/Queue dump/Dumping/Travel empty berurutan, 1 putaran = 1 rit, `sim-check` lolos, laporan histori tidak berubah.
3. **S3 Machine trail**: endpoint + layer + saringan. Selesai: 24 jam semua hauler tampil < 2 s di data seed.
4. **S4 Jalan custom + STA**: migration jalan, gambar/pecah ruas, graf web/worker/simulator dari DB, STA otomatis + manual. Selesai: ruas baru bisa dipakai Setting fleet dan dilewati truk simulasi.
5. **S5 Rambu online + notifikasi tablet**: rambu di editor, efek batas speed di worker dan simulator, toast 200 m + bunyi, lalu import DXF (setelah izin). Selesai: rambu 20 km/jam mengubah angka di tablet tanpa banjir overspeed.
6. **S6 Pemandu arah tablet**: `routeManeuvers`, `alongRoute`, kartu arahan, suara. Selesai: perjalanan haul penuh di simulasi memberi pengumuman 300/100/sekarang tepat sekali per simpang.

Tiap sub proyek: `pnpm typecheck && pnpm lint && pnpm test`, cek UI di app jalan, update `PROGRESS.md` dan docs terkait (02, 03, 04, 05, 06, 07, README menu).

## 12. Pertanyaan untuk Abel (urut paling penting)

1. Rambu batas speed jadi batas **resmi** overspeed juga (saran Claude: ya, satu sumber dengan angka di tablet), atau cuma angka di tablet?
2. Boleh tambah dependency `dxf-parser` untuk import DXF? Sistem koordinat file DXF klien UTM 50S (EPSG:32750)?
3. Truk yang menunggu di dalam area front dihitung Loading (sesuai aturan 2 kotak), jadi waktu muat di laporan naik dan antri turun. Oke, atau antri di dalam front tetap dihitung Queue?
4. STA dihitung dari awal tiap ruas antar simpang (E01, E02, ...) atau dari awal satu nama jalan utuh (HR-01)?
