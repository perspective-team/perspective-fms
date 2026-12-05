# Import peta site (GeoPDF/GeoTIFF + DXF desain pit) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Client meng-upload GeoPDF/GeoTIFF (foto drone) jadi peta dasar tile, dan DXF desain pit jadi layer garis, tampil di semua peta control room dan tablet.

**Architecture:** Web menerima upload bertahap ke volume `site_maps`, menulis baris `site_basemap`, lalu `XADD mapconv:jobs`. Service `mapconv` (image worker + GDAL, container sendiri tanpa internet) mengubah file jadi MBTiles WebP. Web menyajikan tile dari MBTiles lewat `node:sqlite`. DXF diproses di web (dxf-parser + PostGIS) ke tabel `site_overlay`. Perubahan disiarkan lewat `site_changed` kind `basemap`/`overlay`.

**Tech Stack:** Next.js 16 route handler, Node 24 (`node:sqlite`, `node:child_process`), GDAL CLI (Alpine `gdal-tools gdal-driver-pdf gdal-driver-webp`), PostgreSQL/PostGIS, Redis stream, MapLibre v5, dxf-parser, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-03-import-peta-site-design.md`

## Global Constraints

- Tanpa dependency npm baru. GDAL hanya di image worker (`apk add --no-cache gdal-tools gdal-driver-pdf gdal-driver-webp`).
- Lapisan route, controller, service, repository; SQL tagged template parameterized; migration baru saja.
- Nama stream/group Redis hanya di `packages/shared/src/channels.ts`.
- Teks UI dan pesan error lewat `tr()` + terjemahan di `apps/web/src/lib/i18n/en.ts`; tanpa em/en dash; warna lewat token.
- Respon API `{ data }` / `{ error: { code, message } }`.
- Upload maks 1 GB total, potongan 8 MB (di bawah batas body default proxy Next 10 MB).
- Magic bytes: PDF `%PDF`, TIFF `II*\0` / `MM\0*` / BigTIFF `II+\0` / `MM\0+`.
- Wilayah: lon 94..142, lat -11..6 (`OUT_OF_REGION`); luas maks 50 km persegi (`AREA_TOO_LARGE`).
- Tile maks zoom 20; WebP quality 80; GDAL timeout 15 menit per langkah; `GDAL_PAM_ENABLED=NO`, `GDAL_CACHEMAX=256`.
- Satu peta dasar aktif global (bukan per profil). Peta upload tidak dihapus `make seed`.
- DXF: zona default EPSG:32752 (52S), pilihan 32750, 32751, 32752, 32753 + 32650..32653; maks 100.000 vertex; maks 20 MB.
- Shell untuk agen: Read/Grep/Glob untuk baca, satu perintah sederhana per Bash, tanpa `$(...)`, loop, subshell.

## Review Focus

1. PDF tanpa koordinat (scan biasa) atau PDF rusak: status `failed` + pesan saran export GeoPDF/GeoTIFF, peta aktif tidak berubah. Tes: Task 3 `convert rejects pdf without georef`.
2. Koneksi putus di tengah upload / potongan dikirim ulang: `PUT part n` idempoten, `complete` menolak kalau ada potongan hilang. Tes: Task 4 `complete fails when a part is missing`, `re-sending a part replaces it`.
3. Container mapconv mati di tengah konversi: job `processing` jadi `failed`/`INTERRUPTED` saat start, file sementara dibersihkan. Tes: Task 3 `recoverInterrupted marks processing rows failed`.
4. Peta aktif dihapus/file MBTiles hilang: tile 404, daftar menandai `MISSING_FILE`, peta jatuh ke bawaan tanpa crash. Tes: Task 4 `list marks missing file`; Task 6 `buildStyle falls back to image basemap`.
5. Tablet memuat tile dengan cookie `fms_tablet` saja (tanpa sesi control room), dan tanpa cookie ditolak 401. Tes: Task 4 `tile route accepts tablet cookie`, `tile route rejects anonymous`.

---

### Task 1: Skema, kontrak bersama, helper murni

**Files:**
- Create: `infra/db/migrations/20261204000000_site_map_import.sql`
- Modify: `packages/shared/src/channels.ts` (stream + group), `packages/shared/src/ui-events.ts:161-175` (kind baru)
- Create: `packages/shared/src/site-map.ts` (tipe + skema Zod job), export dari `packages/shared/src/index.ts`
- Create: `packages/domain/src/site-map.ts`, export dari `packages/domain/src/index.ts`
- Test: `packages/domain/src/site-map.test.ts`, `packages/shared/src/site-map.test.ts`

**Interfaces:**
- Produces (shared):
  - `STREAMS.mapconvJobs = 'mapconv:jobs'`, `CONSUMER_GROUPS.mapconv = 'mapconv'`, `STREAM_MAXLEN.mapconvJobs = 1000`
  - UiEvent `site_changed.kind` tambah `'basemap' | 'overlay'`
  - `type BasemapStatus = 'uploading' | 'queued' | 'processing' | 'ready' | 'failed'`
  - `type BasemapErrorCode = 'NO_GEOREF' | 'AREA_TOO_LARGE' | 'OUT_OF_REGION' | 'UNREADABLE' | 'TIMEOUT' | 'INTERRUPTED' | 'MISSING_FILE' | 'DISK_FULL'`
  - `mapconvJobSchema = z.object({ basemapId: z.string().regex(/^BM-\d{4,}$/) })`
  - `type ActiveBasemap = { id: string; bounds: [number, number, number, number]; minZoom: number; maxZoom: number }`
  - `type SiteMapData = { basemap: ActiveBasemap | null; overlays: OverlayFeatureCollection[] }` dengan `OverlayFeatureCollection = { id: string; name: string; data: GeoJSON.FeatureCollection<GeoJSON.LineString | GeoJSON.Point, { elev: number | null }> }`
- Produces (domain):
  - `sniffMapFile(head: Uint8Array): 'pdf' | 'tiff' | null`
  - `checkExtent(b: [number, number, number, number]): 'ok' | 'AREA_TOO_LARGE' | 'OUT_OF_REGION'`
  - `maxZoomFor(metersPerPixel: number, lat: number): number` (dibatasi 20, min 14)
  - `tmsRow(z: number, y: number): number` (= 2^z - 1 - y)
  - `unionBounds(a: Bounds, b: Bounds | null, pad: number): [[number, number], [number, number]]`

- [ ] **Step 1: Tes gagal** di `packages/domain/src/site-map.test.ts`:
  - `sniffMapFile(bytes('%PDF-1.7'))` = `'pdf'`; `[0x49,0x49,0x2a,0x00]` = `'tiff'`; `[0x4d,0x4d,0x00,0x2b]` = `'tiff'`; `bytes('PK..')` = `null`.
  - `checkExtent([116.82,-0.64,116.8775,-0.5973])` = `'ok'`; `[0,0,1,1]` = `'OUT_OF_REGION'`; `[126,-1,127,0]` = `'AREA_TOO_LARGE'`.
  - `maxZoomFor(0.05, -0.1)` = `20`; `maxZoomFor(1.2, -0.6)` = `17`; `maxZoomFor(50, 0)` = `14`.
  - `tmsRow(3, 0)` = `7`; `unionBounds([116.82,-0.64,116.88,-0.6], null, 0.01)` = `[[116.81,-0.65],[116.89,-0.59]]` (toleransi 1e-9).
- [ ] **Step 2:** `pnpm --filter @fms/domain test site-map` gagal (modul belum ada).
- [ ] **Step 3: Implement** helper di atas. `maxZoomFor`: z = log2(156543.03 * cos(lat) / mpp), dibulatkan ke atas, clamp 14..20. Luas pakai pendekatan meter lokal (`LocalProjection` dari `geo.ts`) di tengah bounds.
- [ ] **Step 4: Migration** `20261204000000_site_map_import.sql`:

  ```sql
  -- migrate:up
  CREATE TABLE site_basemap (
    id text PRIMARY KEY CHECK (id ~ '^BM-[0-9]{4,}$'),
    name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
    source_name text NOT NULL,
    source_kind text NOT NULL CHECK (source_kind IN ('pdf','tiff')),
    source_bytes bigint NOT NULL CHECK (source_bytes > 0 AND source_bytes <= 1073741824),
    parts_total int NOT NULL CHECK (parts_total BETWEEN 1 AND 128),
    status text NOT NULL CHECK (status IN ('uploading','queued','processing','ready','failed')),
    error_code text,
    bounds geometry(Polygon, 4326),
    min_zoom smallint, max_zoom smallint, tiles_bytes bigint,
    is_active boolean NOT NULL DEFAULT false,
    created_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
    processed_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (NOT is_active OR status = 'ready')
  );
  CREATE UNIQUE INDEX site_basemap_one_active ON site_basemap ((true)) WHERE is_active;
  CREATE SEQUENCE site_basemap_seq;
  CREATE TABLE site_overlay (
    id text PRIMARY KEY CHECK (id ~ '^OV-[0-9]{4,}$'),
    name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
    source_name text NOT NULL, epsg int NOT NULL,
    features jsonb NOT NULL, line_count int NOT NULL, point_count int NOT NULL,
    elev_min real, elev_max real,
    bounds geometry(Polygon, 4326) NOT NULL,
    is_visible boolean NOT NULL DEFAULT true,
    created_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE SEQUENCE site_overlay_seq;
  -- migrate:down
  DROP TABLE site_overlay; DROP SEQUENCE site_overlay_seq;
  DROP TABLE site_basemap; DROP SEQUENCE site_basemap_seq;
  ```
- [ ] **Step 5:** `make migrate` lalu `pnpm typecheck && pnpm --filter @fms/domain test && pnpm --filter @fms/shared test` lulus.
- [ ] **Step 6: Commit** `feat(site-map): schema, shared contracts, pure helpers`.

### Task 2: Image worker + service mapconv + volume

**Files:**
- Modify: `apps/worker/Dockerfile` (runtime stage: `RUN apk add --no-cache gdal-tools gdal-driver-pdf gdal-driver-webp`), `apps/worker/package.json` (build juga bundle `src/mapconv/main.ts` ke `dist/mapconv.js`)
- Modify: `docker-compose.yml` (service `mapconv`, volume `site_maps`, network), `apps/web/Dockerfile` tidak berubah (web cuma mount volume)
- Modify: `.env.example` (`SITE_MAPS_DIR`), `.gitignore` (`data/local/`), `Makefile` (target `mapconv`, `make dev` ikut menyalakan mapconv di Docker)
- Modify: `packages/shared/src/config.ts` atau loader env yang ada: `SITE_MAPS_DIR` default `<root>/data/local/site-maps`

**Interfaces:**
- Produces: env `SITE_MAPS_DIR` (web + mapconv); di Docker `/data/site-maps`. Subfolder `uploads/<id>/part-<n>`, `uploads/<id>.<pdf|tif>`, `tiles/<id>.mbtiles`, `tmp/`.
- Compose `mapconv`: image worker, `command: ["node","--enable-source-maps","dist/mapconv.js"]`, `mem_limit: 2g`, `cpus: 1`, `restart: unless-stopped`, volume `site_maps:/data/site-maps`, `networks: [internal]`; network `internal: { internal: true }` berisi db, redis, worker, web, mapconv, dan network default tetap untuk web (port publik). `web` dan `worker` mount `site_maps:/data/site-maps`.
- Mode `make dev` (web + worker jalan di Mac, Mac tanpa GDAL): `make dev` menjalankan `docker compose -f docker-compose.yml -f infra/compose.dev-mapconv.yml up -d mapconv`; file override itu me-mount `./data/local/site-maps:/data/site-maps` (sama dengan `SITE_MAPS_DIR` default web di Mac) dan memakai `DATABASE_URL`/`REDIS_URL` service `db`/`redis`.
- Volume `site_maps` dibuat dengan owner `node` (uid 1000): service `mapconv` menjalankan `mkdir -p` subfolder saat start; Dockerfile worker `RUN mkdir -p /data/site-maps && chown node:node /data/site-maps`, web Dockerfile sama.

- [ ] **Step 1:** Ubah Dockerfile, compose, Makefile, `.env.example`, `.gitignore`.
- [ ] **Step 2:** `docker compose --profile app build worker` sukses; `docker compose run --rm --no-deps --entrypoint gdalinfo worker --formats` memuat baris `PDF`, `WEBP`, `MBTiles`.
- [ ] **Step 3:** `docker compose config` valid; `docker compose --profile app up -d` lalu `docker compose exec mapconv wget -qO- -T 3 https://example.com` gagal (tanpa internet), `docker compose exec mapconv sh -c 'nc -z redis 6379'` sukses.
- [ ] **Step 4: Commit** `build(mapconv): gdal in worker image, mapconv service, site_maps volume`.

### Task 3: Konverter dan konsumen job (apps/worker/src/mapconv)

**Files:**
- Create: `apps/worker/src/mapconv/gdal.ts` (jalankan CLI), `apps/worker/src/mapconv/convert.ts`, `apps/worker/src/mapconv/jobs.ts` (DB + stream), `apps/worker/src/mapconv/main.ts`
- Create: `packages/db/src/repo/site-map.ts` (SQL dipakai mapconv; web punya repository sendiri), export dari `packages/db`
- Test: `apps/worker/src/mapconv/convert.test.ts` (`describe.skipIf(!hasGdal)`; jalan di Docker), `apps/worker/src/mapconv/jobs.test.ts` (DB tes seperti tes worker lain)
- Create: `scripts/make-map-fixtures.sh` (dijalankan di container worker: GeoTIFF + GeoPDF dari `data/site/basemap-light.webp` dengan `-a_ullr 116.82 -0.597268 116.877496 -0.64`, PDF tanpa georef dari `gdal_translate -of PDF` file PNG tanpa SRS, file rusak), output ke `e2e/fixtures/maps/` (di-commit, total < 15 MB; PDF diperkecil `-outsize 25% 25%`)

**Interfaces:**
- Consumes: Task 1 (`checkExtent`, `maxZoomFor`, `mapconvJobSchema`, `STREAMS.mapconvJobs`).
- Produces:
  - `runGdal(cmd: 'gdalinfo' | 'gdalwarp' | 'gdal_translate' | 'gdaladdo', args: string[], opts?: { timeoutMs?: number }): Promise<string>` (execFile, env dari Global Constraints + `CPL_VSIL_CURL_ALLOWED_EXTENSIONS=none`, `GDAL_HTTP_TIMEOUT=1`; timeout = `AppErrorLike` code `TIMEOUT`)
  - `convert(input: string, outMbtiles: string, tmpDir: string): Promise<{ bounds: Bounds; minZoom: number; maxZoom: number; bytes: number }>`; melempar `MapconvError(code: BasemapErrorCode)`
  - `processJob(sql, id): Promise<void>` (status `processing` -> `ready`/`failed`, publish `site_changed` basemap)
  - `recoverInterrupted(sql): Promise<number>` dan `cleanOrphans(sql, dir): Promise<number>`

- [ ] **Step 1: Tes gagal** `convert.test.ts` (fixture Task 3):
  - `convert accepts geopdf`: hasil `bounds` dalam 0,001 derajat dari `[116.82,-0.64,116.8775,-0.5973]`, `maxZoom` 17, file MBTiles ada, `SELECT count(*) FROM tiles` > 0 (via `node:sqlite`).
  - `convert accepts geotiff`: sama.
  - `convert rejects pdf without georef`: `MapconvError` code `NO_GEOREF`.
  - `convert rejects corrupt file`: code `UNREADABLE`.
  - `convert rejects far-away raster`: GeoTIFF `-a_ullr 0 1 0.01 0.99` = `OUT_OF_REGION`.
- [ ] **Step 2: Tes gagal** `jobs.test.ts`: `recoverInterrupted marks processing rows failed` (baris `processing` jadi `failed` + `INTERRUPTED`, `queued` tetap), `cleanOrphans deletes files without rows` (buat `tiles/BM-9999.mbtiles` tanpa baris, terhapus; file milik baris tetap).
- [ ] **Step 3: Implement** `convert`: (1) `gdalinfo -json` input; tidak ada `coordinateSystem.wkt` atau `geoTransform` = `NO_GEOREF`; exit non-0 = `UNREADABLE`; (2) bounds 4326 dari `wgs84Extent` -> `checkExtent`; (3) PDF: DPI = clamp(round(lebar halaman px@72 * (lebar meter / 0,25) / lebar px), 72, 600) lewat `--config GDAL_PDF_DPI`; (4) `gdalwarp -of VRT -t_srs EPSG:3857 -r bilinear -dstalpha`; (5) `gdal_translate -of MBTILES -co TILE_FORMAT=WEBP -co QUALITY=80 -co ZOOM_LEVEL_STRATEGY=UPPER` lalu kalau zoom > `maxZoomFor` pakai `-tr` sesuai zoom 20; (6) `gdaladdo -r average` dengan faktor 2,4,8,... sampai lebar < 512 px; (7) baca `metadata` MBTiles (`minzoom`, `maxzoom`, `bounds`). Semua di `tmpDir`, pindah atomik (`rename`) ke `tiles/<id>.mbtiles`.
- [ ] **Step 4: Implement** `main.ts`: `loadRootEnv`, `getDb({ max: 2, applicationName: 'fms-mapconv' })`, `createRedis`, `XGROUP CREATE ... MKSTREAM` (abaikan BUSYGROUP), `recoverInterrupted` + `cleanOrphans` saat start, loop `XREADGROUP COUNT 1 BLOCK 5000`, `processJob`, `XACK`; job untuk baris yang bukan `queued` di-ACK dan dilewati. Setelah sukses hapus `uploads/<id>.*`; gagal simpan file sumber, `cleanOrphans` menghapus sumber gagal > 7 hari. `installShutdown` dari `@fms/shared/runtime`.
- [ ] **Step 5:** `make mapconv-test` (target baru: build stage `build` worker + `apk add` paket GDAL, jalankan `pnpm --filter @fms/worker test mapconv` di container dengan akses db tes) -> 5 + 2 tes lulus. Di Mac `pnpm test` melewati `convert.test.ts` (skip) tanpa gagal.
- [ ] **Step 6: Commit** `feat(mapconv): gdal converter and job consumer`.

### Task 4: API peta dasar di web (upload bertahap, daftar, aktifkan, hapus, tile)

**Files:**
- Create: `apps/web/src/server/modules/site-map/basemap.schema.ts`, `basemap.repository.ts`, `basemap.service.ts`, `basemap.controller.ts`, `site-map.storage.ts` (path + tulis potongan), `tiles.ts` (cache koneksi `node:sqlite`)
- Create routes:
  - `apps/web/src/app/api/site/basemaps/route.ts` (GET daftar, POST buat sesi upload)
  - `apps/web/src/app/api/site/basemaps/[id]/parts/[n]/route.ts` (PUT)
  - `apps/web/src/app/api/site/basemaps/[id]/complete/route.ts` (POST)
  - `apps/web/src/app/api/site/basemaps/[id]/activate/route.ts` (POST), `.../deactivate/route.ts` (POST: kembali ke peta bawaan), `.../[id]/route.ts` (DELETE)
  - `apps/web/src/app/api/site/map/route.ts` (GET `SiteMapData`, control room), `apps/web/src/app/api/tablet/map/route.ts` (GET, `requireTablet`)
  - `apps/web/src/app/api/map/tiles/[id]/[z]/[x]/[y]/route.ts` (GET)
- Modify: `apps/web/src/proxy.ts` (`PUBLIC_PREFIXES` tambah `'/api/map/tiles'`; route tile cek cookie sendiri)
- Test: `basemap.service.test.ts`, `tiles.test.ts`

**Interfaces:**
- Consumes: Task 1, Task 2 (`SITE_MAPS_DIR`).
- Produces (HTTP, semua `{ data }`):
  - `POST /api/site/basemaps` body `{ name, fileName, bytes, kind? }` -> `{ id, partSize: 8388608, partsTotal }` (akses `site_editor`; tolak > 1 GB `FILE_TOO_BIG` 413; sisa disk < 3x bytes `DISK_FULL` 507)
  - `PUT /api/site/basemaps/:id/parts/:n` body biner (`application/octet-stream`, maks 8 MB, n 1..partsTotal) -> `{ received: number[] }`; potongan 1 dicek `sniffMapFile` (`FILE_TYPE` 415)
  - `POST /api/site/basemaps/:id/complete` -> gabung potongan berurutan ke `uploads/<id>.<ext>`, cek ukuran = `bytes`, status `queued`, `XADD mapconv:jobs`; potongan kurang = 409 `PARTS_MISSING` dengan daftar nomor
  - `GET /api/site/basemaps` -> `BasemapRow[]` (`id,name,sourceName,sourceKind,status,errorCode,errorMessage,bounds,minZoom,maxZoom,tilesBytes,isActive,createdBy,createdAt,processedAt,outsideSite: boolean`)
  - `POST .../activate` (status `ready`, transaksi: nonaktifkan yang lain lalu aktifkan), `POST .../deactivate`, `DELETE .../:id` (aktif = 409 `BASEMAP_ACTIVE`; hapus baris + file)
  - Tiap aksi tulis `audit_log` (`action`: `basemap.upload`, `basemap.activate`, `basemap.deactivate`, `basemap.delete`; `entity` `site_basemap`) dan `publishUi({ type:'site_changed', data:{ kind:'basemap', id } })`
  - `GET /api/map/tiles/:id/:z/:x/:y` -> `image/webp` + `Cache-Control: public, max-age=31536000, immutable`; tile kosong 204; id/file tidak ada 404; tanpa cookie `fms_session` atau `fms_tablet` yang valid (unseal iron-session, tanpa query DB) 401
  - `errorMessage` dari `errorCode` lewat `tr()`: `NO_GEOREF` "PDF/TIFF ini tidak punya koordinat. Export ulang dari software drone/GIS sebagai GeoPDF atau GeoTIFF.", `AREA_TOO_LARGE` "Area peta lebih dari 50 km persegi. Potong peta ke area site saja.", `OUT_OF_REGION` "Koordinat peta di luar Indonesia. Cek sistem koordinat saat export.", `UNREADABLE` "File tidak bisa dibaca. Simpan ulang lalu upload lagi.", `TIMEOUT` "Proses terlalu lama (lebih dari 15 menit). Perkecil resolusi peta lalu upload lagi.", `INTERRUPTED` "Proses terhenti karena server restart. Upload ulang file ini.", `MISSING_FILE` "File peta hilang dari server. Upload ulang file ini.", `DISK_FULL` "Ruang penyimpanan server tidak cukup. Hapus peta lama atau hubungi admin."

- [ ] **Step 1: Tes gagal** `basemap.service.test.ts` (DB tes + direktori `mkdtemp`, Redis di-mock seperti tes service lain):
  - `create rejects files over 1 GB` (413 `FILE_TOO_BIG`), `first part must be pdf or tiff` (415 `FILE_TYPE`)
  - `re-sending a part replaces it`, `complete fails when a part is missing` (409, `missing: [2]`)
  - `complete queues job and writes audit_log` (status `queued`, `xadd` dipanggil dengan `STREAMS.mapconvJobs`)
  - `activate requires ready`, `only one active basemap`, `delete active basemap is refused`
  - `list marks missing file` (baris `ready` tanpa file -> status `failed`, `errorCode` `MISSING_FILE`, kalau aktif dinonaktifkan)
- [ ] **Step 2: Tes gagal** `tiles.test.ts`: buat MBTiles kecil dengan `node:sqlite` (tabel `tiles(zoom_level,tile_column,tile_row,tile_data)`), `readTile(id,z,x,y)` membalik baris TMS (`tmsRow`), tile tidak ada = `null`; `tile route accepts tablet cookie` dan `tile route rejects anonymous` (panggil handler dengan header cookie hasil `sealData`).
- [ ] **Step 3: Implement** modul + route sesuai Interfaces. `tiles.ts`: `DatabaseSync(path, { readOnly: true })`, LRU 8 koneksi, tutup saat id dihapus. Route PUT membaca `req.arrayBuffer()` (<= 8 MB) lalu `writeFile` ke `uploads/<id>/part-<n>`. `complete` menggabung pakai stream (`createReadStream` -> `createWriteStream`), tidak memuat file utuh ke memori.
- [ ] **Step 4:** `pnpm --filter @fms/web test site-map` lulus; `pnpm typecheck && pnpm lint` lulus.
- [ ] **Step 5: Commit** `feat(site-map): basemap upload, activation and tile API`.

### Task 5: API layer desain pit dari DXF

**Files:**
- Modify: `apps/web/src/server/modules/roads/dxf-import.ts` (tambah `parseDxfDesign`; jangan ubah `parseDxf`)
- Create: `apps/web/src/server/modules/site-map/overlay.schema.ts`, `overlay.repository.ts`, `overlay.service.ts`, `overlay.controller.ts`
- Create routes: `apps/web/src/app/api/site/overlays/route.ts` (GET daftar, POST simpan), `.../overlays/preview/route.ts` (POST multipart), `.../overlays/[id]/route.ts` (PATCH `{ isVisible }`, DELETE)
- Create: `scripts/make-design-dxf.ts` -> `e2e/fixtures/maps/design-sample.dxf` (sintetis, EPSG:32750, di area Bukit Arang: 3 POLYLINE 3D bench, 2 LWPOLYLINE + elevation, 1 LINE, 5 POINT dengan z)
- Test: `apps/web/src/server/modules/roads/dxf-design.test.ts`, `apps/web/src/server/modules/site-map/overlay.service.test.ts`

**Interfaces:**
- Produces:
  - `parseDxfDesign(text: string): { lines: { layer: string; coords: [number, number][]; elev: number | null; closed: boolean }[]; points: { layer: string; x: number; y: number; elev: number | null }[] }` (POLYLINE: `vertices[].z`, elev = rata-rata jika semua sama, kalau tidak null dan tiap vertex tetap 2D; LWPOLYLINE: `elevation`; LINE: 2 titik; POINT: `position.z`; entitas lain dihitung `skipped`). Error: `DXF_INVALID`, `DXF_EMPTY` ("Tidak ada garis atau titik di file ini."), `DXF_TOO_MANY` (> 100.000 vertex).
  - `POST /api/site/overlays/preview` (multipart `file` <= 20 MB, `epsg`) -> `{ name, epsg, lineCount, pointCount, elevMin, elevMax, layers: string[], bounds, outsideSite: boolean, data: FeatureCollection }`; `OUT_OF_REGION` 400 "Koordinat di luar Indonesia. Cek zona UTM (mis. 52S) lalu pratinjau lagi."
  - `POST /api/site/overlays` body `{ name, epsg, fileName, data }` (data dari pratinjau, divalidasi ulang: jumlah vertex, rentang koordinat Indonesia) -> `OverlayRow`; PATCH/DELETE; audit `overlay.create|show|hide|delete`; `site_changed` kind `overlay`
  - `GET /api/site/map` dan `/api/tablet/map` (Task 4) mengisi `overlays` dari baris `is_visible`
  - Skema `overlayEpsgSchema`: `z.coerce.number().int().refine(n => [32650,32651,32652,32653,32750,32751,32752,32753].includes(n)).default(32752)`
- Transform: satu query PostGIS untuk semua vertex (perluas pola `toWgs84` jadi `toWgs84Many` di `overlay.repository.ts`, `unnest` x/y), dibulatkan 7 desimal.

- [ ] **Step 1: Tes gagal** `dxf-design.test.ts` pakai `design-sample.dxf`: 6 garis, 5 titik, elevasi bench sesuai skrip; file tanpa garis/titik = `DXF_EMPTY`; teks acak = `DXF_INVALID`.
- [ ] **Step 2: Tes gagal** `overlay.service.test.ts`: `preview transforms with epsg` (titik pertama dalam 1 m dari koordinat yang diharapkan skrip), `preview rejects out of region` (EPSG 32652 untuk file 50S, hasil di luar Indonesia? kalau masih di dalam, pakai file sintetis dengan easting 900000 northing 500000 = `OUT_OF_REGION`), `save validates vertex limit`, `hidden overlay not in site map`.
- [ ] **Step 3: Implement.** Tes manual: `opd_esball_r3f1.dxf` dari `~/Downloads` (tidak di-commit) zona 52S -> 23 garis, 222 titik, elevasi 275..318.
- [ ] **Step 4:** `pnpm --filter @fms/web test dxf-design overlay` lulus; `pnpm typecheck && pnpm lint`.
- [ ] **Step 5: Commit** `feat(site-map): DXF pit design overlay API`.

### Task 6: Peta: sumber raster tile, layer desain, kamera, realtime

**Files:**
- Modify: `apps/web/src/components/map/style.ts` (`buildStyle` param baru), `apps/web/src/lib/queries.ts` (`useSiteMap`, `useTabletSiteMap`), `apps/web/src/lib/live/connector.tsx` (kind `basemap`/`overlay` invalidate `['site-map']`)
- Create: `apps/web/src/components/map/site-map-layers.ts` (`applySiteMap(map, data, theme)` ganti source tanpa rebuild style; `cameraBounds(meta, basemap)`)
- Modify (pakai `useSiteMap` + `applySiteMap` + `cameraBounds`): `site-map.tsx`, `editor-map.tsx`, `points-map.tsx`, `playback-view.tsx`, `fleet-route-map.tsx`, `tablet-map.tsx` (tablet pakai `useTabletSiteMap`)
- Modify: `apps/web/src/components/geofences/map-layers.tsx` (sakelar "Desain pit"), `LAYER_GROUPS` tambah `design: ['design-line', 'design-point', 'design-label']`
- Modify: `apps/web/src/app/globals.css` (token `--map-design` terang/gelap) dan `readThemeColors`
- Test: `apps/web/src/components/map/site-map-layers.test.ts`

**Interfaces:**
- Consumes: `SiteMapData`, `ActiveBasemap` (Task 1), `GET /api/site/map`, `/api/tablet/map` (Task 4/5).
- Produces:
  - `buildStyle(meta, c, theme, hiDpi, unitsMaxzoom = 12, site: SiteMapData | null = null)`: kalau `site?.basemap` ada, source `basemap` = `{ type:'raster', tiles:['/api/map/tiles/<id>/{z}/{x}/{y}'], tileSize:256, bounds, minzoom, maxzoom }`, layer `basemap` paint tambah `raster-brightness-max: theme === 'dark' ? 0.75 : 1`; kalau null, sumber gambar lama (perilaku sekarang). Source `design` GeoJSON (gabungan overlay) + layer `design-line` (`line-color` token design, lebar 1..2), `design-point` (circle 2 px), `design-label` (`text-field` `elev` + " m", minzoom 16).
  - `applySiteMap(map: MlMap, data: SiteMapData, theme: MapTheme): void` (hapus/tambah source `basemap` di posisi layer yang sama: `map.addLayer(layer, beforeId)` dengan `beforeId` = layer sesudah `basemap` di style; update `design` lewat `setData`)
  - `cameraBounds(meta: SiteMetaLite, basemap: ActiveBasemap | null): [[number, number], [number, number]]` = `unionBounds(meta.bounds, basemap?.bounds ?? null, 0.01)`; dipasang lewat `map.setMaxBounds` setiap data berubah. `minZoom` peta = min(meta.view.min_zoom, basemap ? basemap.minZoom : meta.view.min_zoom).

- [ ] **Step 1: Tes gagal** `site-map-layers.test.ts`: `buildStyle falls back to image basemap` (site null = source `type:'image'`), `buildStyle uses raster tiles for active basemap` (url, bounds, maxzoom), `cameraBounds unions site and basemap`, `dark theme dims basemap`.
- [ ] **Step 2: Implement** dan pasang di 6 komponen peta. Peta yang sudah ada tidak dibangun ulang saat data berubah: `useEffect` pada `data` memanggil `applySiteMap` setelah `style.load`.
- [ ] **Step 3:** `pnpm --filter @fms/web test site-map-layers` + `pnpm typecheck && pnpm lint` lulus.
- [ ] **Step 4: Commit** `feat(map): active basemap tiles, pit design layer, camera bounds`.

### Task 7: Site Editor tab Peta + log aktivitas + kamus

**Files:**
- Create: `apps/web/src/components/geofences/basemap-panel.tsx`, `apps/web/src/components/geofences/overlay-panel.tsx`, `apps/web/src/lib/upload.ts` (`uploadInParts`)
- Modify: `apps/web/src/components/geofences/editor-view.tsx:476-496` (tab ke-5 `['map', tr('Peta'), MapIcon]`, `grid-cols-[repeat(5,auto)]`, render dua panel), `apps/web/src/lib/activity.ts` (label aksi `basemap.*`, `overlay.*`), `apps/web/src/lib/i18n/en.ts`
- Test: `apps/web/src/lib/upload.test.ts`, `e2e/site-map-import.spec.ts`

**Interfaces:**
- Consumes: API Task 4/5, `applySiteMap` (pratinjau DXF di `editor-map` sebagai source `design-preview`).
- Produces: `uploadInParts(file: File, opts: { name: string; onProgress(pct: number): void; signal?: AbortSignal }): Promise<string>` (buat sesi, PUT 8 MB berurutan, ulang 3x per potongan dengan jeda 1/2/4 detik, lalu `complete`; return id)

UI (copy persis, sentence case):
- Bagian "Peta dasar": tombol "Upload peta (PDF/GeoTIFF)", isian "Nama peta" wajib (`Label required`), progres "Mengunggah {n}%", lalu daftar: status "Menunggu" / "Diproses" / "Siap" / "Gagal" + `errorMessage`; aksi "Lihat", "Pakai", "Hapus"; lencana "Aktif"; tombol "Kembali ke peta bawaan" kalau ada yang aktif. "Pakai" pada `outsideSite` membuka `ConfirmDialog`: "Peta ini di luar area site sekarang. Unit, jalan, dan geofence tetap di lokasi lama sampai lokasi site dipindah."
- Bagian "Desain pit (DXF)": "Upload DXF", pilihan "Zona UTM" (52S default; 50S, 51S, 53S, 50N..53N), "Pratinjau" menampilkan ringkasan "{n} garis, {m} titik, elevasi {a} sampai {b} m" + peringatan `outsideSite`, "Simpan"; daftar layer dengan sakelar tampil, "Lihat", "Hapus".
- Empty state, loading, error untuk kedua daftar. Status `queued`/`processing` di-refresh lewat event `site_changed` (tanpa polling).

- [ ] **Step 1: Tes gagal** `upload.test.ts` (fetch di-mock): file 20 MB = 3 PUT dengan ukuran 8/8/4 MB, potongan 2 gagal sekali lalu sukses, progres berakhir 100, `complete` dipanggil sekali.
- [ ] **Step 2: Implement** panel + tab + kamus + label aktivitas.
- [ ] **Step 3: E2E** `e2e/site-map-import.spec.ts` (stack Docker `make up` dengan mapconv): upload `e2e/fixtures/maps/test-bka.pdf` -> tunggu "Siap" (maks 120 detik) -> "Pakai" -> buka Peta Live, tunggu request `/api/map/tiles/` 200; upload `design-sample.dxf` zona 50S -> pratinjau "6 garis, 5 titik" -> Simpan -> sakelar "Desain pit" ada di Lapisan peta; "Kembali ke peta bawaan" -> request tile berhenti, sumber gambar lama; upload PDF tanpa georef -> "Gagal" + teks "tidak punya koordinat".
- [ ] **Step 4:** `make check` lulus; `pnpm e2e e2e/site-map-import.spec.ts` lulus; cek manual di browser: tablet (`/tablet`) memuat tile, tema malam lebih redup, FPS Peta Live tidak turun (DevTools Performance 10 detik, tanpa long task > 50 ms baru).
- [ ] **Step 5: Commit** `feat(site-editor): map tab for basemap and pit design import`.

### Task 8: Docs dan tes beban

**Files:**
- Modify: `docs/02-features.md` (Site Editor tab Peta), `docs/04-architecture.md` (service mapconv, volume, stream `mapconv:jobs`, endpoint), `docs/05-data-model.md` (2 tabel), `docs/09-deploy.md` (migration, image worker lebih besar ~390 MB, service + volume baru, backup volume `site_maps`, RAM +2 GB), `docs/12-tes-manual-flow-v2.md` (baris tes manual), `README.md`, `PROGRESS.md` (catatan sesi), `CLAUDE.md` (perintah `make mapconv-test`)

- [ ] **Step 1:** Tes beban di Docker: GeoTIFF sintetis 20.000 x 20.000 px (`gdal_translate -outsize` dari basemap) lewat mapconv; catat waktu (< 10 menit) dan RAM puncak (`docker stats`, < 2 GB) di `PROGRESS.md`.
- [ ] **Step 2:** Update docs di atas; jalankan agen `docs-sweep` dengan daftar file yang berubah, betulkan temuannya.
- [ ] **Step 3: Commit** `docs(site-map): map import feature, deploy notes`.
