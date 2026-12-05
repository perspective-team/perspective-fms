# Import peta site: peta dasar dari GeoPDF/GeoTIFF + layer desain pit dari DXF (Lingkup 1)

Tanggal: 3 Des 2026. Disetujui arah oleh Abel: cara A (konversi di server jadi tile), bertahap, Lingkup 1 dulu.

## 1. Tujuan dan alasan

Dispatcher di control room dan operator di tablet harus bisa melihat **bentuk pit terbaru**, seperti di Avenza Maps.
Sumbernya dua jenis file dari tim survey/engineering klien:

- **PDF peta dari drone** (Geospatial PDF/GeoPDF: foto udara ortofoto + koordinat di dalamnya), atau GeoTIFF
  (format yang paling disarankan Avenza). Jadi **peta dasar** site.
- **DXF desain pit** dari software tambang (contoh asli: `opd_esball_r3f1.dxf`, garis bench 3D elevasi 275 sampai 310 m,
  222 titik, satu layer, UTM tanpa info zona). Jadi **layer garis** di atas peta dasar. Avenza sendiri tidak membaca DXF.

Yang memasukkan file nanti **client**, bukan tim kita. Fitur harus jalan untuk file apa pun yang valid, tanpa bantuan developer.

## 2. Sasaran, bukan sasaran, anti-sasaran

Sasaran:
- Upload GeoPDF atau GeoTIFF di Site Editor, diproses di server, jadi peta dasar tile yang tajam sampai zoom dekat.
- Upload DXF, pilih zona UTM (default 52S, EPSG:32752), garis dan titik tampil sebagai layer "Desain pit" dengan label elevasi.
- Peta dasar dan layer desain tampil di Peta Live, Site Monitoring, Site Editor, Playback, dan tablet; berubah tanpa reload
  manual (SSE `site_changed`).
- Riwayat versi: upload baru tidak menghapus yang lama, bisa kembali ke versi sebelumnya (rollback) atau ke peta bawaan.

Bukan sasaran (Lingkup 1):
- Memindah lokasi site (titik acuan simulator/worker, batas validasi geofence/jalan, tengah peta). Itu **Lingkup 2**.
  Akibatnya: peta di koordinat asli (mis. 52S) tampil di lokasinya sendiri, tapi menggambar jalan/geofence di sana
  masih ditolak validasi batas site. UI harus jujur soal ini (lihat 5.5).
- Georeferensi manual (PDF scan tanpa koordinat, pasang 3 titik). Ditolak dengan pesan jelas.
- JPG + world file, KML, Shapefile, layer vektor dari PDF.
- Mengubah garis DXF jadi jalan/geofence otomatis.
- Peta offline di tablet di luar cache browser biasa.

Anti-sasaran (gagal walau "jalan"):
- Peta Live atau tablet jadi berat/patah-patah (aturan: render <= 20 fps, jangan unduh gambar raksasa).
- Proses konversi membuat web atau worker telemetri lambat/mati (data live dan alert tertunda).
- File berbahaya dari upload bisa membaca file server atau menghubungi internet.
- Peta salah posisi tanpa peringatan (zona/EPSG salah diam-diam).

## 3. Batasan

- Stack tetap (CLAUDE.md). GDAL adalah tambahan besar di luar stack: **disetujui Abel** lewat pilihan cara A (3 Des).
  Paket Alpine `gdal-tools gdal-driver-pdf gdal-driver-webp` (image naik ~390 MB). Tanpa dependency npm baru:
  tile dibaca pakai `node:sqlite` bawaan Node 24.
- Raw SQL, migration baru (jangan edit lama), lapisan route, controller, service, repository.
- Nama stream/key Redis hanya dari `packages/shared/src/channels.ts`.
- Teks UI lewat `tr()` + `en.ts`, token warna, tanpa em/en dash.
- Server prod: Docker compose, image dari GHCR, deploy oleh Bang Aldyn (`make up-prod`).
- Spike 3 Des (Node 24 Alpine + GDAL 3.x, tanpa jaringan): GeoTIFF dari basemap Bukit Arang (5.359 x 3.983 px) jadi GeoPDF,
  GDAL membaca koordinat PDF dengan benar, lalu jadi MBTiles WebP zoom 13 sampai 17 dalam 27 detik, hasil 2,2 MB.

## 4. Pendekatan yang dipertimbangkan

|              | A. Server + GDAL jadi tile (dipilih) | B. Browser (pdf.js) jadi 1 gambar                                  | C. Hanya GeoTIFF         |
| ------------ | ------------------------------------ | ------------------------------------------------------------------ | ------------------------ |
| Ketajaman    | Sampai zoom 20 (~15 cm/px)           | Maks ~4.096 px untuk seluruh site                                  | Sama dengan A            |
| Beban tablet | Cuma tile yang terlihat              | 1 gambar besar di memori GPU                                       | Sama dengan A            |
| Risiko       | Dependency GDAL, isolasi proses      | Parser koordinat PDF buatan sendiri (2 standar: OGC dan ISO 32000) | Klien harus export ulang |

Dipilih A oleh Abel: satu-satunya yang tajam dan ringan sekaligus, GDAL membaca kedua standar GeoPDF.

Untuk penyimpanan tile dipertimbangkan: folder XYZ (ribuan file kecil, susah dihapus/diversikan), PMTiles (satu file,
butuh library klien `pmtiles` + range request), MBTiles (satu file SQLite, dibaca server lewat `node:sqlite`).
Dipilih **MBTiles**: satu file per versi (gampang rollback/hapus), tanpa dependency baru, URL tile biasa untuk MapLibre.

## 5. Desain

### 5.1 Komponen dan alur

```
Site Editor (upload) -> POST /api/site/basemaps (stream ke volume, baris DB status queued)
  -> XADD stream mapconv:jobs
  -> service mapconv (container sendiri, image worker + GDAL, tanpa internet)
       gdalinfo (cek koordinat) -> gdalwarp EPSG:3857 (VRT) -> gdal_translate MBTILES WEBP -> gdaladdo
       update DB status ready/failed + publish ui:events site_changed { kind: 'basemap' }
  -> UI: daftar versi, pratinjau, "Pakai" (aktifkan) -> site_changed -> semua peta ganti sumber raster
Peta: raster source tiles /api/site/basemaps/{id}/tiles/{z}/{x}/{y} (node:sqlite, cache immutable)
```

DXF tidak lewat mapconv: kecil (MB), cukup di web seperti import rambu sekarang (dxf-parser + PostGIS `ST_Transform`).

### 5.2 Penyimpanan

- Volume Docker baru `site_maps` (`/data/site-maps`): `uploads/<id>.<ext>` (file asli, dihapus setelah sukses supaya hemat
  disk; disimpan kalau gagal untuk diagnosa, dibersihkan 7 hari) dan `tiles/<id>.mbtiles`.
  Web mount baca-tulis (upload), mapconv baca-tulis. Mode `make dev`: folder lokal `data/local/site-maps` (gitignore).
- Tabel baru `site_basemap`: `id` (`BM-0001`), `name`, `source_name`, `source_kind` (`pdf`/`tiff`), `status`
  (`queued`/`processing`/`ready`/`failed`), `error_code`, `bounds` (geometry polygon 4326), `min_zoom`, `max_zoom`,
  `size_bytes`, `is_active` (paling banyak satu, partial unique index), `created_by`, `created_at`, `processed_at`.
- Tabel baru `site_overlay` (layer DXF): `id` (`OV-0001`), `name`, `source_name`, `epsg`, `features` jsonb
  (GeoJSON 4326, properti `elev`, `kind` line/point, `layer`), `bounds`, `is_visible`, `created_by`, `created_at`.
  Banyak layer boleh tampil bersamaan (mis. desain tahunan + bulanan).

### 5.3 Konversi (mapconv)

- Service compose baru `mapconv` memakai **image worker** (GDAL dipasang di image worker) dengan perintah lain
  (`node dist/mapconv.js`), jadi tidak ada image/CI baru. Container terpisah: crash/OOM di konversi tidak menyentuh worker
  telemetri. `mem_limit` 2 GB, `cpus` 1, network `internal` (cuma db + redis, tanpa internet), user `node`.
- Antrian: Redis stream `mapconv:jobs` + consumer group `mapconv`, satu job sekaligus. Saat start, job `processing`
  yatim (container mati di tengah) ditandai `failed` dengan kode `INTERRUPTED`, user bisa upload ulang.
- Langkah, tiap proses GDAL dengan batas waktu 15 menit dan env `GDAL_PAM_ENABLED=NO`, `GDAL_CACHEMAX=256`,
  `CPL_VSIL_CURL_ALLOWED_EXTENSIONS=none`, `GDAL_HTTP_*` mati, path file selalu dari server (bukan dari user):
  1. `gdalinfo -json`: wajib punya CRS + geotransform. Tidak ada = `NO_GEOREF`. PDF multi-halaman: pakai halaman
     pertama yang bergeoreferensi. Area lebih dari 50 km persegi atau di luar Indonesia (lon 94..142, lat -11..6) = tolak
     (`AREA_TOO_LARGE` / `OUT_OF_REGION`), mencegah salah EPSG diam-diam.
  2. `gdalwarp -of VRT -t_srs EPSG:3857 -dstalpha` (tanpa file antara raksasa).
  3. `gdal_translate -of MBTILES -co TILE_FORMAT=WEBP -co QUALITY=80`, resolusi dibatasi maks zoom 20
     (lebih halus dari ~15 cm/px di-downsample). PDF dirender pada DPI yang cocok dengan resolusi aslinya
     (`--config GDAL_PDF_DPI` dari ukuran halaman vs luas area, dibatasi ~25 cm/px minimum detail).
  4. `gdaladdo -r average` sampai zoom yang menutup site dalam 1 sampai 2 tile.
  5. Baca metadata (bounds, minzoom, maxzoom), tulis DB, publish.
- Batas upload: 1 GB, magic bytes `%PDF` atau `II*\0`/`MM\0*`/BigTIFF, ekstensi cocok. Kuota disk: tolak upload baru
  kalau sisa volume < 3 x ukuran file.

### 5.4 Penyajian tile

- `GET /api/site/basemaps/:id/tiles/:z/:x/:y` (MBTiles pakai skema TMS: `y` dibalik), buka file `node:sqlite` read-only,
  koneksi di-cache per id (LRU kecil), 204 kalau tile kosong, `Cache-Control: public, max-age=31536000, immutable`
  (versi = id, jadi aman di-cache selamanya). Akses: semua user yang login (control room + tablet).
- Upload memakai route yang dikecualikan dari batas body `proxy.ts` (default Next 10 MB) atau batasnya dinaikkan khusus
  route ini; body di-stream ke disk, tidak di-buffer di memori (web `mem_limit` 1 GB).

### 5.5 UI

- Site Editor: tab baru **Peta** (5 tab). Dua bagian:
  - **Peta dasar**: tombol Upload (PDF/GeoTIFF, nama), daftar versi (nama, ukuran, tanggal, pengunggah, status dengan
    progres "Menunggu" / "Diproses" / "Siap" / "Gagal: <alasan + saran>"), aksi Lihat (terbang ke bounds), Pakai,
    Kembali ke peta bawaan, Hapus (versi aktif tidak bisa dihapus). Konfirmasi lewat `ConfirmDialog`.
  - **Desain pit (DXF)**: Upload DXF + pilih zona (52S default, 50S/51S/53S, isian EPSG lain), pratinjau garis di peta +
    ringkasan (n garis, n titik, rentang elevasi, layer, peringatan kalau jauh dari peta dasar aktif/site), Simpan.
    Daftar layer: tampil/sembunyi, Lihat, Hapus.
- Peringatan Lingkup 1: kalau bounds peta/layer di luar batas site sekarang, tampilkan catatan
  "Peta ini di luar area site. Jalan dan geofence belum bisa digambar di sini sampai lokasi site dipindah."
- Semua peta: `buildStyle` memakai sumber raster tile kalau ada peta dasar aktif (bounds + min/max zoom diisi supaya tidak
  minta tile di luar area), kalau tidak gambar bawaan. Tema gelap tetap memakai foto yang sama (foto drone tidak punya
  versi gelap), diredupkan lewat `raster-brightness-max` di tema gelap/tablet malam.
  Layer Desain pit: garis tipis warna token baru `--map-design`, label elevasi dari zoom 16, sakelar di "Lapisan peta".
- Tablet: sama, tanpa kontrol upload. Hanya tile yang terlihat yang diunduh.
- Hak akses: upload/aktifkan/hapus = kunci `site_editor` (sudah ada). Lihat = semua.
- Log aktivitas: upload, aktifkan, kembali ke bawaan, hapus (peta dasar dan layer).

### 5.6 Realtime

`site_changed` dengan `kind: 'basemap'` (dan `'overlay'`) di skema event `packages/shared`. Connector meng-invalidate
query `['site-basemap']` / `['site-overlays']`; komponen peta mengganti sumber raster tanpa membangun ulang seluruh style
(hapus + tambah source/layer `basemap`, unit dan layer lain tetap).

### 5.7 Keamanan dan kegagalan

- File upload tidak pernah dieksekusi atau di-serve mentah. GDAL jalan di container tanpa internet, non-root, batas
  memori/waktu. Path selalu `/data/site-maps/uploads/<id>.<ext>` buatan server.
- Konversi gagal tidak mengubah peta aktif. Peta aktif dihapus dari disk = endpoint tile 404, peta jatuh ke bawaan
  (dicek saat `GET` daftar: file hilang = status `failed` + `MISSING_FILE`).
- Volume `site_maps` perlu masuk backup server (catat di `docs/09-deploy.md`).
- `make seed` tidak menyentuh `site_basemap`/`site_overlay` dan volume `site_maps`. `make reset` mengosongkan DB, jadi
  baris tabel hilang: file yatim di volume dibersihkan mapconv saat start (file tanpa baris DB dihapus).

## 6. Pengujian

- Unit (Vitest): parser DXF garis/titik (POLYLINE 3D, LWPOLYLINE + elevation, LINE, POINT, batas jumlah vertex),
  validasi upload (magic bytes, ukuran), pembalik `y` TMS, pemilihan DPI/zoom, mapping kode error ke pesan.
- Integrasi di Docker (perlu GDAL, tidak ada di Mac): fixture kecil GeoPDF + GeoTIFF dibuat dari basemap Bukit Arang
  (seperti spike), PDF tanpa koordinat, file rusak. Jalankan job mapconv, cek status, bounds, dan tile 200/204.
- E2E Playwright: upload GeoPDF fixture, tunggu Siap, Pakai, Peta Live memuat tile `/api/site/basemaps/.../tiles/...`;
  upload `opd_esball_r3f1.dxf` (zona 52S), layer muncul, Lihat terbang ke Maluku, peringatan "di luar area site" tampil.
- Manual: ukur waktu dan RAM konversi file besar (target: ortofoto 20.000 x 20.000 px < 10 menit, mapconv < 2 GB),
  cek FPS Peta Live dan tablet tidak turun.

## 7. Keputusan setelah review builder (3 Des)

- **Repo**: dibangun di repo demo ini (keputusan Abel 3 Des), bukan be-fms/fe-fms. GDAL container, format MBTiles, dan
  skema tabel sengaja dibuat bisa dipindah ke stack baru.
- **Satu peta untuk semua profil** (keputusan Abel 3 Des): `site_basemap` dan `site_overlay` tidak punya kolom profil.
  Paling banyak satu peta dasar aktif (partial unique index). Ganti profil site (bka/wbn) tidak mengganti peta.
- **Kamera peta** (keputusan Claude): `maxBounds` Peta Live, Site Monitoring, Playback, dan tablet = gabungan batas site
  dan batas peta dasar aktif (+ kelonggaran), bukan batas site saja. "Pakai" boleh untuk peta di luar site, tapi dengan
  konfirmasi "Peta ini di luar area site sekarang. Unit, jalan, dan geofence tetap di lokasi lama sampai lokasi site
  dipindah (tahap 2)." Layer bawaan fiktif (kontur, jalan bka, patok KM) tetap seperti sekarang di Lingkup 1.
- **Upload bertahap (chunk)** (keputusan Claude): file dikirim potongan 8 MB (di bawah batas body default proxy Next 10 MB) (`POST .../uploads` buat sesi, `PUT
  .../uploads/:id/parts/:n`, `POST .../uploads/:id/complete`), jadi lolos batas body `proxy.ts`, nginx, atau Cloudflare
  tanpa ubah config server, dan bisa dilanjut kalau koneksi putus. Batas total tetap 1 GB.
- **Cek wilayah DXF** (keputusan Claude): DXF juga ditolak kalau hasil transformasi di luar Indonesia
  (`OUT_OF_REGION`), dan pratinjau di peta wajib dilihat sebelum Simpan. Catatan: northing ~9.988.000 hanya masuk akal
  di belahan selatan (di utara = dekat kutub), jadi file contoh memang zona "S"; 52S jatuh di sekitar 126,9 BT, -0,10.
- **Fixture tes** (keputusan Claude): DXF klien tidak di-commit (data klien). Fixture DXF sintetis dibuat skrip (mirip
  `scripts/make-sample-dxf.ts`): bench 3D + LWPOLYLINE + POINT. File asli dipakai untuk tes manual saja.
- **Tile di tablet**: endpoint tile menerima sesi control room atau cookie tablet `fms_tablet`.

## 8. Diserahkan ke pembuat (builder)

- Nama komponen/file UI, urutan langkah implementasi, bentuk persis skema Zod dan pesan error (ikut gaya `tr()` yang ada).
- Cara stream upload di route handler Next 16 dan pengecualian `proxy.ts`.
- Detail LRU koneksi `node:sqlite` dan cara ganti source MapLibre tanpa kedip.
- Penyederhanaan garis DXF kalau vertex sangat banyak (batas awal 100.000 vertex per file, tolak di atasnya).
