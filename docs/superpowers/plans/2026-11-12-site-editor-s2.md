# Site Editor S2 (Geofence berpasangan + status otomatis) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tiap area kerja (front merah / processor ungu) punya kotak kuning destination di jalan masuk, dan worker menghitung Queue / Loading / Travel load / Queue dump / Dumping / Travel empty dari 2 kotak itu, 1 putaran = 1 rit.

**Architecture:** Satu rumus kotak di SQL (`fms_destination_box`) dipakai migration (backfill), seed, dan service editor. Di domain, `GeofenceIndex` tahu pasangan D ke W (`parentId`, `destinationOf`), interpreter memetakan D ke ZoneRef parent-nya, dan `CycleTracker` memakai jalur berpasangan kalau area kerjanya punya D; area tanpa D tetap jalur lama persis. Aturan "D milik fleet lain" ada di tracker lewat `ZoneRef.target` supaya status masuk/keluar tetap lengket tanpa state baru di interpreter.

**Tech Stack:** PostgreSQL 16 + PostGIS 3.4 (dbmate), `postgres` raw SQL, TypeScript strict, Vitest, Next.js App Router, MapLibre, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-12-site-editor-design.md` bagian 5.1 sampai 5.6, 10 (poin 1), 11 langkah 2. Konteks Abel: `docs/15-site-editor-meeting-12-nov.md` bagian A no. 6 dan E. Jawaban Abel Q3 (`questions.md`): truk menunggu di dalam area front = Loading; cuma kotak kuning yang dihitung antri.

## Global Constraints

- Branch `feat/site-editor-s2` (di atas S1). Tidak ada dependency baru.
- Migration baru saja: `infra/db/migrations/20261113100000_paired_geofence.sql` (urut setelah `20261112010000_site_editor_access.sql`). Jangan edit migration lama.
- Lapisan backend route -> controller -> service -> repository. SQL parameterized lewat tagged template `postgres`.
- Simulator cuma mengirim telemetri mentah; semua status/ritase dihitung worker (`packages/domain`).
- Teks UI dan pesan error lewat `tr()` / `localized()`, terjemahan di `apps/web/src/lib/i18n/en.ts`. Pesan error Bahasa Indonesia + saran tindakan.
- Warna hanya token: `--gf-loading`, `--gf-dumping` (ungu), `--gf-destination` (kuning), sudah ada di `tokens.css` + `theme-colors.ts`. Tidak ada hex di komponen.
- Label tipe: "Area front", "Processor", "Destination". Nama geofence yang ada ("Area Disposal ...") tidak diubah.
- ID kotak: `GF-DS-` + ekor ID parent (`GF-LZ-01` jadi `GF-DS-LZ-01`), nama `Destination ` + nama parent.
- Rumus kotak: ruas `road_segment` yang memotong batas area, 80 m jalan ke arah luar dari titik potong, buffer `width_m / 2 + 5` m ujung datar, dikurangi polygon area, digabung jadi `MultiPolygon`.
- Aturan simpan D: dipotong bagian yang menimpa W (`ST_Difference`), ditolak kalau lebih dari 30 m dari W atau menimpa area kerja lain.
- Nilai aktivitas tidak bertambah (`queue_load`, `loading`, `hauling`, `queue_dump`, `dumping`, `returning`). Dwell: `min_load_dwell_s` 60, `min_dump_dwell_s` 25, berhenti = < 3 km/jam.
- Tidak ada em dash / en dash di UI, komentar, docs.
- `pnpm typecheck && pnpm lint && pnpm test` hijau sebelum tiap commit. Commit conventional, Bahasa Inggris, tanpa baris atribusi Claude.

## Keputusan S2 (yang spec biarkan terbuka)

1. **Proyeksi meter** di `fms_destination_box`: `ST_Transform(.., 32750)` (UTM 50S, site di Kaltim). `::geography` dipakai untuk jarak/area di service.
2. **Kotak otomatis juga dikurangi area kerja aktif lain** dalam 200 m (bukan cuma parent), supaya hasil rumus tidak pernah melanggar aturan simpan D yang sama.
3. **Aturan fleet lain dipindah ke tracker**: `ZoneRef` dapat `paired?: boolean` dan `target?: boolean`. Masuk zona berpasangan (D atau W) hanya kalau `target !== false` atau truk berhenti; sesudah masuk, tetap dihitung sampai keluar. `UnitMeta.targets` tidak diisi (sim lama, tes lama) = semua D dihitung target.
4. **D cuma berlaku untuk muatan yang cocok**: D front hanya untuk truk kosong, D processor hanya untuk truk bermuatan. Truk bermuatan yang keluar front lewat D = `hauling`; truk kosong yang keluar processor lewat D = `returning` (sesuai catatan FigJam "balik lagi ke kuning ganti jadi travel empty").
5. **W berpasangan juga ikut aturan target** (bukan cuma D): truk kosong yang lewat front fleet lain tanpa berhenti tidak menutup siklus. Sama dengan perlindungan jalur lama (`stopped || atLoader`).
6. **Buang tanpa muat** (truk kosong di W processor) tetap butuh `atDumpPoint` seperti jalur lama, supaya truk kosong yang tertahan di disposal tidak jadi suspect palsu. Muat ulang saat bermuatan (`load_without_dump`) tetap butuh `atLoader`.
7. **Radius antri 160 m** (`nearestLoaderZone`) cuma dipakai kalau area front terdekat **tidak** punya D.
8. **D nonaktif atau parent nonaktif** = area kerja dianggap tanpa D (jalur lama). `GeofenceIndex.destinationOf` cuma mengembalikan D aktif dengan parent aktif.
9. **Worker tidak mem-publish event `zone`** untuk D (tablet/feed tidak banjir tiap putaran); `geofence_event` untuk D tetap ditulis.
10. **Ganti tipe W ke tipe non-kerja**: D-nya dinonaktifkan (bukan dihapus, karena `geofence_event` D tidak CASCADE). Geometri W diubah: D yang ada dipotong ulang dengan W baru, bentuknya tidak dibuat ulang.
11. **Hapus W**: `isReferenced` ikut memeriksa `geofence_event` milik D-nya (kalau tidak, DELETE kena FK 500).
12. **Endpoint baru** `POST /api/site/geofences/[id]/destination` = "Buat ulang dari jalan masuk" (kunci `site_editor` atau `master`). Gambar D manual lewat POST `/api/site/geofences` biasa dengan `type: 'destination'` + `parentId`.
13. **Simulator**: titik tunggu antrian digeser ke jalan masuk supaya Queue jatuh di kotak kuning: antri muat mulai 80 m dari titik muat (front radius 70 m), antri buang mulai 95 m dari titik buang (disposal radius 85 m, ROM 75 m). Truk yang langsung dilayani tidak berubah.
14. **`sim:check`** tetap dari file (tanpa D, jalur lama) sebagai `make sim-check`. Tambah flag `--paired` yang memasang kotak cincin tiruan (radius area + 80 m) di sekitar tiap area kerja untuk mengecek jalur berpasangan. Kotak cincin cuma fixture tes, bukan rumus kedua.
15. **Tanggal berlaku** aturan 2 kotak di docs 03: data mulai migration `20261113100000` (13 Nov 2026). Ritase sebelumnya tidak dihitung ulang.
16. `props.source` kotak otomatis = `'auto'`; kotak gambar manual = `'editor'`. Keduanya tidak bisa dihapus sendiri.

## Review Focus

1. **Snapshot worker lama di-restore** setelah deploy (field tracker baru tidak ada di snapshot): truk yang sedang antri/muat harus lanjut normal di jalur lama atau baru tanpa crash dan tanpa ritase ganda. Tes `restore snapshot lama tanpa field berpasangan` di Task 2.
2. **Truk fleet lain lewat kotak D atau area W orang lain tanpa berhenti** (jalan tembus disposal, D di jalan bersama): status tidak boleh jadi Queue/Loading dan siklusnya tidak boleh ditutup. Tes di Task 2 dan Task 3.
3. **DB lama yang belum punya jalan memotong area** (area editor jauh dari jalan): migration tidak gagal, area tanpa D tetap jalan dengan logika lama, editor menampilkan "Belum punya kotak destination". Tes `jauh dari jalan: tanpa kotak` di Task 1, `area tanpa D` di Task 2.
4. **Hapus area kerja yang kotak D-nya sudah punya `geofence_event`** harus 409 yang jelas, bukan 500 FK. Tes di Task 5.
5. **`migrate:down` di DB yang D-nya sudah dipakai worker** (ada `geofence_event`) harus bersih tanpa error FK. Langkah verifikasi down lalu up di Task 1 Step 6.

---

### Task 1: Migration, fungsi kotak, seed, repo DB

**Files:**
- Create: `infra/db/migrations/20261113100000_paired_geofence.sql`
- Modify: `packages/db/src/repo/site-geo.ts` (`GeofenceRow`, `loadGeofences`, helper baru)
- Modify: `packages/db/src/seed/master.ts:246-258` (setelah insert geofence)
- Modify: `packages/db/src/index.ts` kalau export repo tidak otomatis
- Test: `packages/db/src/repo/site-geo.test.ts`

**Interfaces:**
- Produces (SQL): `fms_destination_box(gf_id text) RETURNS geometry` (MultiPolygon 4326, NULL kalau tidak ada jalan memotong atau hasil kosong). Kolom `geofence.parent_id text`.
- Produces (TS, `@fms/db`):
  - `GeofenceRow.type` ditambah `'destination'`; field baru `parentId: string | null`.
  - `destinationIdFor(parentId: string): string` (`'GF-LZ-01'` -> `'GF-DS-LZ-01'`).
  - `upsertDestinationBox(sql: Db | DbTx, parentId: string): Promise<string | null>`: insert atau ganti `geom` kotak parent dari `fms_destination_box`; NULL = rumus tidak menghasilkan kotak (kotak lama dibiarkan). Kolom: `id` = `destinationIdFor`, `name` = `'Destination ' || parent.name`, `type 'destination'`, `parent_id`, `is_active true`, `props {"source":"auto"}`, `speed_limit_kmh/material_code/loader_unit_id/node_id` NULL. `ON CONFLICT (id) DO UPDATE SET geom, updated_at = now()`.

- [ ] **Step 1: Tulis tes yang gagal** di `site-geo.test.ts` (pola `withRollback` + `bufferAtNode` yang sudah ada):

```ts
it('destinationIdFor memakai ekor ID parent', () => {
  expect(destinationIdFor('GF-LZ-01')).toBe('GF-DS-LZ-01')
  expect(destinationIdFor('GF-DZ-ROM')).toBe('GF-DS-DZ-ROM')
})

it('seed: area front dan disposal punya kotak destination di luar area, menempel jalan masuk', async () => {
  await withRollback(async (sql) => {
    const rows = await sql<{ id: string; parentId: string; inside: number; gap: number }[]>`
      SELECT d.id, d.parent_id,
             ST_Area(ST_Intersection(d.geom, w.geom)::geography) AS inside,
             ST_Distance(d.geom::geography, w.geom::geography) AS gap
      FROM geofence d JOIN geofence w ON w.id = d.parent_id WHERE d.type = 'destination'`
    expect(rows.map((r) => r.parentId)).toEqual(expect.arrayContaining(['GF-LZ-01', 'GF-DZ-T1', 'GF-DZ-ROM']))
    for (const r of rows) {
      expect(r.id).toBe(destinationIdFor(r.parentId))
      expect(r.inside).toBeLessThan(1)
      expect(r.gap).toBeLessThan(1)
    }
  })
})

it('upsertDestinationBox: jauh dari jalan = null, tidak ada baris', async () => {
  // area loading di (116.81, -0.649) radius 30 m, sama dengan tes "jauh dari jalan"
  // expect(await upsertDestinationBox(sql, 'GF-LZ-JAUH')).toBeNull()
  // expect(count destination WHERE parent_id = 'GF-LZ-JAUH').toBe(0)
})

it('upsertDestinationBox: area baru di simpul LP05 dapat kotak, panggilan kedua mengganti geom (tetap 1 baris)', async () => {
  // bufferAtNode(sql, 'GF-LZ-UJI', 'loading', 'LP05', 60) -> 'GF-DS-LZ-UJI', count = 1 setelah 2x panggil
})

it('CHECK: destination tanpa parent dan tipe lain dengan parent ditolak', async () => {
  // INSERT type 'destination' parent_id NULL -> rejects /geofence_destination_parent_check/
  // INSERT type 'restricted' parent_id 'GF-LZ-01' -> rejects
  // INSERT destination kedua untuk 'GF-LZ-01' -> rejects /geofence_destination_parent_key/
})
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `pnpm --filter @fms/db test -- site-geo`
Expected: FAIL (`destinationIdFor` belum ada, kolom `parent_id` tidak ada).

- [ ] **Step 3: Tulis migration** `20261113100000_paired_geofence.sql`

`-- migrate:up`:
1. `ALTER TABLE geofence DROP CONSTRAINT geofence_type_check;` lalu `ADD CONSTRAINT geofence_type_check CHECK (type IN ('loading','dumping','checkpoint','speed_zone','restricted','facility','destination'))`.
2. `ADD COLUMN parent_id text REFERENCES geofence(id) ON DELETE CASCADE`, `ADD CONSTRAINT geofence_destination_parent_check CHECK ((type = 'destination') = (parent_id IS NOT NULL))`, `CREATE UNIQUE INDEX geofence_destination_parent_key ON geofence (parent_id) WHERE type = 'destination'`.
3. `CREATE FUNCTION fms_destination_box(gf_id text) RETURNS geometry LANGUAGE sql STABLE`. Algoritma (semua di 32750):
   - `w` = geom area `gf_id` kalau tipenya `loading`/`dumping` (lainnya NULL).
   - Untuk tiap `road_segment` yang `ST_Intersects(seg.geom, ST_Boundary(w))`: titik potong = `ST_Dump(ST_Intersection(seg, ST_Boundary(w)))`; `f = ST_LineLocatePoint(seg, p)`, `len = ST_Length(seg)`.
   - Arah luar: kalau titik 1 m sesudah `f` ada di dalam `w`, potongan = `ST_LineSubstring(seg, greatest(f - 80/len, 0), f)`, kalau tidak `ST_LineSubstring(seg, f, least(f + 80/len, 1))`. Ruas pendek terpotong di ujung ruas (shortcut: tidak menyambung ke ruas berikutnya, cukup untuk jalan masuk site seed).
   - `ST_Buffer(potongan, coalesce(width_m, 20) / 2.0 + 5, 'endcap=flat')`, `ST_Union` semua, `ST_Difference` dengan union area `loading`/`dumping` aktif dalam 200 m (termasuk `w`), `ST_CollectionExtract(.., 3)`, `ST_Multi`, `ST_Transform(.., 4326)`. Hasil kosong = NULL (`NULLIF` lewat `CASE WHEN ST_IsEmpty`).
4. Backfill DB lama: `INSERT INTO geofence (id, name, type, parent_id, is_active, props, geom) SELECT 'GF-DS-' || substr(g.id, 4), 'Destination ' || g.name, 'destination', g.id, true, '{"source":"auto"}', b FROM geofence g, LATERAL fms_destination_box(g.id) b WHERE g.type IN ('loading','dumping') AND b IS NOT NULL`. (Pernyataan yang sama dengan `upsertDestinationBox`; rumusnya tetap satu, di fungsi.)

`-- migrate:down` (urutan): `DELETE FROM geofence_event WHERE geofence_id IN (SELECT id FROM geofence WHERE type = 'destination')`, `DELETE FROM geofence WHERE type = 'destination'`, `DROP INDEX geofence_destination_parent_key`, `DROP CONSTRAINT geofence_destination_parent_check`, `DROP COLUMN parent_id`, CHECK tipe dikembalikan ke 6 tipe, `DROP FUNCTION fms_destination_box(text)`.

- [ ] **Step 4: Implementasi repo + seed**
  - `loadGeofences` menambah `parent_id` di SELECT. `GeofenceRow` dapat `'destination'` + `parentId`.
  - `destinationIdFor`, `upsertDestinationBox` di `site-geo.ts`.
  - `master.ts`: sesudah loop insert geofence, `for (const f of gfs) if (type loading/dumping) await upsertDestinationBox(sql, id)`; `counts.destination` = jumlah yang tidak null. (`make reset` menjalankan migration saat tabel geofence kosong, jadi seed wajib memanggil ini.)

- [ ] **Step 5: Jalankan migration + seed + tes**

Run (MacBook): `make reset` lalu `pnpm --filter @fms/db test -- site-geo`
Expected: PASS. Output seed menyebut jumlah destination (harapan 9: 5 front + 4 disposal; kalau kurang, catat area mana dan kenapa di `PROGRESS.md > Asumsi`).

- [ ] **Step 6: Verifikasi down/up di DB berisi data worker**

Run (MacBook): `make dev` sebentar sampai ada `geofence_event` untuk `GF-DS-%`, lalu `docker compose run --rm migrate down` (service `migrate` yang sama dengan target `make migrate`, pakai file compose dari variabel `COMPOSE` di `Makefile`) dan `make migrate`.
Expected: down dan up sukses tanpa error FK; `SELECT count(*) FROM geofence WHERE type = 'destination'` kembali 9.

- [ ] **Step 7: Commit**

```bash
git add infra/db/migrations/20261113100000_paired_geofence.sql packages/db/src
git commit -m "feat(db): paired destination geofence with fms_destination_box"
```

---

### Task 2: Domain, `GeofenceIndex` berpasangan + `CycleTracker` 2 kotak

**Files:**
- Modify: `packages/domain/src/geofence-index.ts`
- Modify: `packages/domain/src/detectors.ts:157-410`
- Test: `packages/domain/src/detectors.test.ts`, `packages/domain/src/geofence-index.test.ts` (baru, kecil)

**Interfaces:**
- Produces:
  - `GeofenceType` ditambah `'destination'`. `GeofenceInput.parentId?: string | null` (ikut ke `Geofence`).
  - `GeofenceIndex.destinationOf(parentId: string): Geofence | undefined`: D aktif yang parent-nya aktif; dibangun ulang di `load()`.
  - `ZoneRef = { id; materialCode; loaderUnitId?; paired?: boolean; target?: boolean }`.
  - `CycleSample.loadQueueZone?: ZoneRef | null` (ZoneRef parent dari D front tempat truk berada), `CycleSample.dumpQueueZone?: ZoneRef | null`. Opsional supaya pemanggil lama tetap kompilasi.

Perilaku tracker (jalur berpasangan sisi muat aktif kalau `s.loadQueueZone` ada atau `s.loadZone?.paired`; sisi buang sama dengan `dumpQueueZone` / `dumpZone?.paired`; selain itu kode lama persis):

| Keadaan                                                              | Kosong, sisi front                                              | Bermuatan, sisi processor                                    |
| -------------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------ |
| Masuk D atau W pertama kali (izin: `target !== false` atau berhenti) | tiba: tutup `openCycle` (`cycleEndAt` = ts), `queueLoadAt` = ts | `dumpArriveAt` = ts                                          |
| Di D saja                                                            | `queue_load`                                                    | `queue_dump`                                                 |
| Masuk W                                                              | `loadStartAt` = ts (sekali), `loading`                          | `dumpStartAt` = ts (sekali), `dumping`                       |
| Berhenti di mana pun di W                                            | `loadDwellS += dt`                                              | `dumpDwellS += dt`                                           |
| Keluar W, dwell >= batas                                             | bermuatan, `loadEndAt` = ts, `loadZone` = W                     | rekam ritase (valid / `cycle_too_long`), `openCycle`, kosong |
| Keluar W, dwell kurang                                               | `loadStartAt` null, dwell 0                                     | `dumpStartAt` null, dwell 0                                  |
| Keluar D dan W tanpa hasil                                           | tiba dibatalkan                                                 | `dumpArriveAt` null                                          |

D front diabaikan saat bermuatan, D processor diabaikan saat kosong. Field state baru diberi nilai awal di deklarasi class (`restore()` = `Object.assign`, snapshot lama aman).

- [ ] **Step 1: Tulis tes yang gagal** di `detectors.test.ts`, blok baru `describe('CycleTracker 2 kotak')`. Fixture:

```ts
const W_F = { id: 'GF-LZ-02', materialCode: 'OB', loaderUnitId: 'EX-02', paired: true, target: true }
const W_P = { id: 'GF-DZ-B1', materialCode: 'OB', paired: true, target: true }
// putaran: D front 90 dtk (berhenti) -> W front 150 dtk (berhenti, atLoader false) -> D front 10 dtk jalan
// -> angkut 500 dtk -> D proc 60 dtk -> W proc 40 dtk berhenti (atDumpPoint false) -> D proc 10 dtk -> kembali 400 dtk
```

Tes dan asersi:
- `putaran penuh: urutan aktivitas queue_load, loading, hauling, queue_dump, dumping, returning`: urutan unik aktivitas (tanpa duplikat berurutan) persis `['queue_load','loading','hauling','queue_dump','dumping','returning']`; tepat 1 `record` dengan `status 'valid'`, `queueLoadS` 90, `loadS` 150, `queueDumpS` 60, `dumpS` 40, `loadGeofenceId 'GF-LZ-02'`, `dumpGeofenceId 'GF-DZ-B1'`.
- `tiba lagi di D front menutup siklus`: sampel berikut dengan `loadQueueZone: W_F` memberi `close.cycleEndAt` = ts sampel itu dan `activity 'queue_load'`.
- `dwell di W tidak perlu dekat excavator / titik buang`: putaran di atas sudah `atLoader/atDumpPoint false`; tambahan asersi `tr.loaded` true setelah keluar W front.
- `lewat D fleet lain tanpa berhenti tidak dihitung`: truk kosong, `loadQueueZone: { ...W_F, id: 'GF-LZ-01', target: false }` speed 25 selama 60 dtk lalu keluar: activity tidak pernah `queue_load`, tidak ada `close`, `openCycle` tetap (sampel berikut di D target masih memberi `close`).
- `berhenti di D fleet lain dihitung antri`: sama tapi speed 0 selama 30 dtk: activity `queue_load`.
- `lewat W front fleet lain tanpa berhenti tidak menutup siklus` (Review Focus 2): `loadZone: { ...W_F, id: 'GF-LZ-01', target: false }` speed 20: tidak ada `close`, activity bukan `loading`.
- `truk bermuatan keluar front lewat D = hauling, truk kosong keluar processor lewat D = returning`.
- `area tanpa D: jalur lama tidak berubah`: `runCycle` lama dengan `loadZone/dumpZone` tanpa `paired` memberi record identik (deep equal) dengan hasil sebelum perubahan (tes lama tetap hijau, plus satu asersi deep equal terhadap literal yang diambil dari kode lama sebelum diubah).
- `buang tanpa muat di W berpasangan tetap butuh titik buang`: truk kosong, `dumpZone: W_P` berhenti 60 dtk `atDumpPoint false` lalu keluar: tidak ada record; dengan `atDumpPoint true`: record suspect `dump_without_load`.
- `restore snapshot lama tanpa field berpasangan` (Review Focus 1): snapshot dari tracker yang sedang di `loading` jalur lama, hapus key field baru dari JSON, `restore`, lanjut putaran berpasangan: tidak throw, tepat 1 record valid.

`geofence-index.test.ts`:
- `destinationOf: D aktif dengan parent aktif`; `D nonaktif atau parent nonaktif = undefined`; `containing` titik di D mengembalikan D dengan `parentId`.

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `pnpm --filter @fms/domain test -- detectors geofence-index`
Expected: FAIL (field `paired`/`loadQueueZone`/`destinationOf` belum ada).

- [ ] **Step 3: Implementasi** `GeofenceIndex` (Map `parentId -> Geofence` di `load()`) dan cabang berpasangan di `CycleTracker.update` + `computeActivity` sesuai tabel. Jalur lama tidak disentuh selain dibungkus kondisi.

- [ ] **Step 4: Jalankan tes**

Run: `pnpm --filter @fms/domain test`
Expected: PASS semua, termasuk tes `CycleTracker` lama.

- [ ] **Step 5: Commit**

```bash
git add packages/domain/src
git commit -m "feat(domain): two-box cycle detection for paired geofences"
```

---

### Task 3: Interpreter + worker

**Files:**
- Modify: `packages/domain/src/interpreter.ts` (`UnitMeta`, `DEFAULT_INTERPRETER_RULES`, `process()` bagian ritase, `nearestLoaderZone`)
- Modify: `data/master/site.json` (`rules.idle.excluded_geofence_types` + `"destination"`)
- Modify: `apps/worker/src/context.ts:101-114` (`toGeofenceInputs` bawa `parentId`)
- Modify: `apps/worker/src/processor.ts:323-328` (isi `targets`), `:456-485` (lewati publish `zone` untuk `destination`)
- Test: `packages/domain/src/interpreter.test.ts` (baru), `apps/worker/src/context.test.ts` (kalau sudah memeriksa input geofence)

**Interfaces:**
- Consumes: `GeofenceIndex.destinationOf`, `ZoneRef.paired/target`, `CycleSample.loadQueueZone/dumpQueueZone` (Task 2).
- Produces: `UnitMeta.targets?: { loadGeofenceId: string | null; dumpGeofenceId: string | null }`.

Aturan `process()` untuk truk:
- `dFront` = D di `zones` yang parent-nya `loading` aktif; `dDump` = D yang parent-nya `dumping` aktif. Kalau lebih dari satu, pilih yang parent-nya target.
- `target(parentId, side)` = `meta.targets ? parentId === meta.targets[side] : undefined`.
- `loadZone` (W) dapat `paired: destinationOf(id) !== undefined` + `target`; `loadQueueZone` = ZoneRef parent `dFront` (`paired: true`, `target`), sama untuk sisi buang.
- Radius 160 m `nearestLoaderZone` hanya kalau zona terdekat tidak punya D.
- `loadingAt` excavator: zona berpasangan hanya kalau `activity === 'loading' && atLoader`; jalur lama tetap seperti sekarang.
- `DEFAULT_INTERPRETER_RULES.idle.excluded_geofence_types` = `['loading', 'dumping', 'destination', 'facility']`.

- [ ] **Step 1: Tulis tes yang gagal** di `interpreter.test.ts`. Fixture: `LocalProjection(SITE_ORIGIN)`, W front = kotak 100x100 m di (0,0), D front = kotak 100x30 m tepat di selatan W dengan `parentId`, W processor + D processor 2 km ke timur, excavator `EX-01` di tengah W front (kirim telemetri excavator dulu). Bangun telemetri truk tiap 2 dtk lewat helper `tlm(unitId, x, y, speed, ts)` yang memakai `proj.toLonLat`.
  - `D dipetakan ke parent: truk kosong berhenti di D front = queue_load, delay D01`: `r.activity 'queue_load'`, `r.autoStatus` `{ status: 'delay', reason: 'D01' }`.
  - `targets fleet lain + jalan = bukan antri`: `meta.targets = { loadGeofenceId: 'GF-LZ-X', dumpGeofenceId: null }`, speed 25 di D front: `r.activity` `travel`.
  - `excavator loading hanya kalau truk atLoader`: truk berhenti di W front 60 m dari excavator: activity truk `loading`, excavator `idle`; truk di 10 m: excavator `loading`.
  - `idle tidak dihitung di dalam D`: truk diam 6 menit di D (`opStatus 'operating'`, targets fleet lain sehingga tidak antri) tidak memberi `idle_start`.
  - `area tanpa D tetap pakai radius antri`: hapus D dari index, truk berhenti 120 m dari excavator di luar W: `queue_load` (perilaku lama).

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `pnpm --filter @fms/domain test -- interpreter`
Expected: FAIL.

- [ ] **Step 3: Implementasi** interpreter, `site.json`, `toGeofenceInputs` (`parentId: g.parentId`), `processor.ts` (`targets` dari `this.ctx.fleets.get(info.fleetId)`; `zone` publish dilewati kalau `g.type === 'destination'`).

- [ ] **Step 4: Jalankan tes**

Run: `pnpm --filter @fms/domain test && pnpm --filter @fms/worker test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/domain/src data/master/site.json apps/worker/src
git commit -m "feat(worker): map destination boxes to work areas with fleet targets"
```

---

### Task 4: Simulator, antrian di jalan masuk + cek jalur berpasangan

**Files:**
- Modify: `apps/simulator/src/engine.ts:1119-1123,1154` (antri muat), `:1186-1199` (antri buang)
- Modify: `apps/simulator/src/world.ts:84-98` (ekstrak `geofenceInputsFromFiles()`)
- Modify: `apps/simulator/src/interpreter-factory.ts`
- Modify: `apps/simulator/src/check.ts` (flag `--paired`, isi `targets`)
- Test: `apps/simulator/src/engine.test.ts`

**Interfaces:**
- Consumes: `GeofenceInput.parentId`, `UnitMeta.targets` (Task 2, 3).
- Produces:
  - `geofenceInputsFromFiles(): GeofenceInput[]` (dipakai `loadWorld`).
  - `ringDestinations(world: World, inputs: GeofenceInput[]): GeofenceInput[]`: untuk tiap area `loading`/`dumping` bersimpul dengan `props.radius_m`, D tiruan `GF-DS-<ekor>` = polygon cincin 48 titik (luar `radius_m + 80`, lubang `radius_m`) di sekitar simpulnya. Komentar: `shortcut: fixture tes, bukan fms_destination_box; cincin juga menutup jalan lain di sekitar area`.
  - `interpreterFromWorld(world: World, geofences: GeofenceIndex = world.geofences): TelemetryInterpreter`.

Perubahan engine (konstanta bernama di atas file, komentar satu baris kenapa):
- `QUEUE_LOAD_FIRST_M = 80`: `u.stopAt = u.path.lengthM - QUEUE_LOAD_FIRST_M - 17 * k`. Masuk fase `queue_load` tetap di `remain < 160` (k sampai 4 masih di depan truk).
- `QUEUE_DUMP_FIRST_M = 95`, `DUMP_JOIN_M = 200`: gabung antrian buang di `remain < DUMP_JOIN_M` (sekarang 120, harus lebih jauh dari titik tunggu terjauh), `u.stopAt = u.path.lengthM - QUEUE_DUMP_FIRST_M - 30 * k`, fase label `queue_dump` kalau `remain < DUMP_JOIN_M`.
- Truk yang langsung dilayani (`k === 0`, loader bebas / slot buang kosong) tidak berubah.

- [ ] **Step 1: Tulis tes yang gagal** di `engine.test.ts`, `describe('simulator + interpreter 2 kotak')`:

```ts
it('3 jam: tiap truk 1 putaran = 1 rit, antri jatuh di kotak kuning', () => {
  const world = loadWorld()
  const inputs = geofenceInputsFromFiles()
  const index = new GeofenceIndex(world.proj, [...inputs, ...ringDestinations(world, inputs)])
  const interp = interpreterFromWorld(world, index)
  // loop seperti tes 3 jam yang ada; meta.targets dari world.fleets (loadGeofenceId/dumpGeofenceId)
  // catat per truk: urutan aktivitas (tanpa duplikat berurutan), jumlah record valid,
  // jumlah transisi 'dumping' -> 'returning', dan apakah sampel queue_load/queue_dump berada di dalam GF-DS-*
  // expect: tiap truk record valid === transisi dumping->returning
  // expect: total suspect 0; tiap fleet aktif F1..F4 > 8 rit
  // expect: ada sampel queue_load dan queue_dump, dan semuanya (100%) di dalam kotak GF-DS-*
  // expect: urutan aktivitas truk DT-201 memuat subsequence loading, hauling, dumping, returning berulang
}, 60_000)
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `pnpm --filter @fms/simulator test -- engine`
Expected: FAIL (`ringDestinations` belum ada).

- [ ] **Step 3: Implementasi** engine, `world.ts`, `interpreter-factory.ts`, `check.ts` (`--paired` membangun index dengan `ringDestinations`; `targets` dari `world.fleets` di kedua mode).

- [ ] **Step 4: Jalankan tes + kalibrasi**

Run: `pnpm --filter @fms/simulator test`
Expected: PASS (tes 3 jam lama juga).

Run: `make sim-check` lalu `pnpm sim:check -- --paired`
Expected: kolom Rit/truk, CT, Produksi tanpa tanda `!` (dalam +-10%) di kedua mode. Kolom Antri di mode `--paired` boleh turun (Q3: menunggu di dalam front = Loading). Kalau di luar +-10%, perbaiki konstanta antrian dulu, jangan kalibrasi.

- [ ] **Step 5: Commit**

```bash
git add apps/simulator/src
git commit -m "feat(sim): queue on the access road so it lands in the destination box"
```

---

### Task 5: API editor untuk kotak destination

**Files:**
- Modify: `apps/web/src/server/modules/geofences/geofences.schema.ts`
- Modify: `apps/web/src/server/modules/geofences/geofences.repository.ts`
- Modify: `apps/web/src/server/modules/geofences/geofences.service.ts`
- Modify: `apps/web/src/server/modules/geofences/geofences.controller.ts`
- Create: `apps/web/src/app/api/site/geofences/[id]/destination/route.ts`
- Modify: `apps/web/src/lib/i18n/en.ts`
- Test: `apps/web/src/server/modules/geofences/geofences.service.test.ts`

**Interfaces:**
- Consumes: `upsertDestinationBox`, `destinationIdFor` (Task 1).
- Produces:
  - `GEOFENCE_TYPES` + `'destination'`; `ID_PREFIX.destination = 'GF-DS'`. `createGeofenceSchema` dapat `parentId: geofenceIdSchema.nullable().default(null)` + refine `(type === 'destination') === (parentId !== null)` ("Kotak destination wajib punya area kerja"). `updateGeofenceSchema.type` = enum tanpa `destination`.
  - `service.create(...)` -> `{ id: string; destinationId?: string | null }` (`destinationId` hanya untuk area kerja baru: hasil `upsertDestinationBox`).
  - `service.rebuildDestination(parentId: string, actor: string): Promise<{ id: string }>`.
  - Repo: `fitDestination(tx, geometry, parentId): Promise<{ geometry: object | null; gapM: number; overlaps: boolean }>` (satu query: `ST_Multi(ST_CollectionExtract(ST_Difference(new, parent.geom), 3))`, `ST_Distance(..::geography)`, `EXISTS` area kerja aktif lain dengan `ST_Area(ST_Intersection(..)::geography) > 1`); `reclipDestination(tx, parentId)`; `deactivateDestination(tx, parentId)`; `isReferenced` ikut memeriksa `geofence_event` D-nya; `findOne` + `insert` membawa `parent_id`; `parentOf(tx, id): Promise<{ id; type; name } | null>`.
  - Controller list: `properties.parentId`. `rebuildController(rawId)` (`requireAccess('site_editor', 'master')`).
  - Route `POST /api/site/geofences/[id]/destination` -> `rebuildController`.

Error (kode, status, pesan Indonesia):
- `DESTINATION_PARENT` 400 "Kotak destination cuma untuk area front atau processor. Pilih area kerja dulu."
- `DESTINATION_EXISTS` 409 "Area ini sudah punya kotak destination. Ubah bentuknya atau buat ulang dari jalan masuk."
- `DESTINATION_EMPTY` 400 "Kotak destination habis tertimpa area kerja. Gambar kotak di jalan masuk, di luar area."
- `DESTINATION_TOO_FAR` 400 "Kotak destination lebih dari 30 m dari area kerjanya. Geser kotak sampai menempel area."
- `DESTINATION_OVERLAP` 400 "Kotak destination menimpa area kerja lain. Perkecil atau geser kotak."
- `DESTINATION_LOCKED` 400 "Tipe, area kerja, material, dan excavator kotak destination tidak bisa diubah."
- `DESTINATION_DELETE` 409 "Kotak destination ikut area kerjanya, tidak bisa dihapus sendiri. Buat ulang dari jalan masuk atau ubah bentuknya."
- `DESTINATION_NO_ROAD` 422 "Belum ada jalan yang memotong batas area ini. Gambar kotak destination manual."

- [ ] **Step 1: Tulis tes yang gagal** di `geofences.service.test.ts`, `describe('kotak destination')` (pola `open()` + `fail()` yang ada):
  - `buat area front baru di jalan masuk: destination dibuat otomatis`: lingkaran 60 m di simpul `LP05` lewat `service.create` -> `destinationId` = `destinationIdFor(id)`, baris D ada.
  - `buat area kerja jauh dari jalan: destinationId null` (SQUARE yang ada).
  - `simpan D yang menimpa W: bagian dalam dipotong`: PATCH geometri `GF-DS-LZ-01` = kotak yang separuhnya di dalam `GF-LZ-01` -> sukses, `ST_Area(ST_Intersection(d, w)::geography) < 1`.
  - `D lebih dari 30 m dari W ditolak` -> `DESTINATION_TOO_FAR`.
  - `D menimpa area kerja lain ditolak` -> `DESTINATION_OVERLAP` (kotak yang memotong `GF-LZ-02`).
  - `tipe D tidak bisa diubah` (`{ materialCode: 'OB' }` pada D) -> `DESTINATION_LOCKED`; `{ type: 'destination' }` pada W ditolak Zod.
  - `hapus D sendiri 409` -> `DESTINATION_DELETE`.
  - `hapus area kerja editor yang D-nya punya geofence_event 409, bukan 500` (Review Focus 4): buat W di `LP05`, insert `geofence_event` untuk D-nya, `service.remove(W)` -> `status 409`.
  - `buat ulang dari jalan masuk mengganti geom D`: ubah geom D manual, `rebuildDestination('GF-LZ-01')` -> geom sama dengan `fms_destination_box('GF-LZ-01')` (`ST_Equals`).
  - `buat ulang tanpa jalan` -> `DESTINATION_NO_ROAD`.
  - `ganti tipe W ke restricted: D dinonaktifkan`.
  - `gambar D manual untuk area tanpa D`: create `{ type: 'destination', parentId }` -> id `destinationIdFor(parentId)`; kedua kalinya `DESTINATION_EXISTS`.

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `pnpm --filter @fms/web test -- geofences.service`
Expected: FAIL.

- [ ] **Step 3: Implementasi** schema, repo, service, controller, route, kamus `en.ts` (semua pesan di atas). Semua dalam `db().begin`, `announce(id)` untuk W dan D yang berubah (worker memuat ulang lewat `geofence_changed` yang sudah ada).

- [ ] **Step 4: Jalankan tes**

Run: `pnpm --filter @fms/web test -- geofences fleets`
Expected: PASS (tes fleets memastikan Setting fleet tetap cuma memakai `loading`/`dumping`; filter tipe di `fleets.repository.ts:87,104,163` sudah menolak D, tidak perlu kode baru).

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/server/modules/geofences apps/web/src/app/api/site/geofences apps/web/src/lib/i18n/en.ts
git commit -m "feat(site): destination box API with clip, distance and overlap checks"
```

---

### Task 6: UI peta + editor

**Files:**
- Modify: `apps/web/src/components/geofences/labels.ts`
- Modify: `apps/web/src/components/map/style.ts:204-243`
- Modify: `apps/web/src/components/geofences/editor-map.tsx:150-190,470-477`
- Modify: `apps/web/src/components/geofences/editor-view.tsx`, `geofence-form.tsx`, `geofence-info.tsx`
- Modify: `apps/web/src/components/tablet/tablet-app.tsx:48-59`, `apps/web/src/components/master/master-view.tsx:78-89` (label "Area disposal" -> "Processor")
- Modify: `apps/web/src/lib/i18n/en.ts`
- Test: `e2e/site.spec.ts`

**Interfaces:**
- Consumes: `properties.parentId`, POST `/api/site/geofences/[id]/destination`, `create` -> `destinationId` (Task 5).
- Produces: `GF_TYPES = ['loading', 'dumping', 'destination', 'speed_zone', 'restricted', 'checkpoint', 'facility']`; `GF_TYPE_LABEL.dumping = 'Processor'`, `.destination = 'Destination'`; `GF_TYPE_ICON.destination = SquareDashed` (lucide); `GF_TYPE_DOT.destination = 'bg-gf-destination'`; `GfProps.parentId: string | null`.

Keputusan UI:
- `style.ts`: `gf-fill` dan `gf-line` ditambah `destination` (warna `c['gf-destination']`), `fill-opacity` `['match', type, 'destination', 0.18, 0.12]`, garis 1,5 px. Tablet ikut lewat `buildStyle`.
- `editor-map.tsx`: `typeColor` dapat `destination`; opacity dasar D 0,18; efek seleksi juga memberi `selected` ke D yang `parentId === selectedId`.
- Panel kiri: grup "Destination" sesudah Processor.
- Form W: kalau tidak ada D, teks "Belum punya kotak destination" + tombol "Buat ulang dari jalan masuk" dan "Gambar kotak destination"; kalau ada D, tombol "Buat ulang dari jalan masuk" (konfirmasi "Bentuk kotak sekarang diganti hasil jalan masuk. Lanjut?"). "Gambar kotak destination" = mulai polygon baru dengan form `type 'destination'` + `parentId`.
- Form D: select tipe dinonaktifkan, baris "Area kerja: <nama parent>", material/excavator/batas speed disembunyikan, tombol Hapus disembunyikan. Opsi `destination` tidak muncul di select tipe untuk geofence lain.
- Simpan W baru dengan `destinationId === null`: `notify.warning(tr('Belum ada jalan yang memotong area ini. Gambar kotak destination manual.'))`.
- Mode lihat `/site`: D tampil, tanpa tombol.

- [ ] **Step 1: Tulis tes e2e yang gagal** di `e2e/site.spec.ts`:
  - `Site Editor: grup Destination dan kotak terkunci`: login dispatcher, `/site/editor`, grup "Destination" berisi "Destination Area Front EX-01"; klik -> select tipe `disabled`, teks "Area kerja: Area Front EX-01", tidak ada tombol "Hapus".
  - `Site Editor: area front punya tombol buat ulang`: klik "Area Front EX-01" -> tombol "Buat ulang dari jalan masuk" terlihat, label tipe "Processor" ada di grup area disposal.
  - `Site Monitoring: kotak destination tampil tanpa tombol`.

- [ ] **Step 2: Jalankan, pastikan gagal**

Run (MacBook, app jalan): `pnpm e2e -- site`
Expected: FAIL.

- [ ] **Step 3: Implementasi** sesuai keputusan UI + kamus `en.ts`.

- [ ] **Step 4: Jalankan tes + cek visual**

Run: `pnpm typecheck && pnpm lint && pnpm test && pnpm e2e -- site`
Expected: PASS. Lalu buka `/site/editor` dan `/tablet` (Playwright MCP / screenshot): kotak kuning terbaca di tema gelap dan terang, pilih area front ikut menyorot kotaknya.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/components apps/web/src/lib/i18n/en.ts e2e/site.spec.ts
git commit -m "feat(site): destination boxes on the map and in the editor"
```

---

### Task 7: Docs + verifikasi akhir

**Files:**
- Modify: `docs/03-domain-mining.md` bagian 4 (ditulis ulang)
- Modify: `docs/02-features.md`, `docs/04-architecture.md`, `docs/05-data-model.md`, `docs/06-design-system.md`, `docs/07-simulator.md`, `PROGRESS.md`, `README.md` (kalau menyebut "Area disposal" sebagai label tipe)

Isi wajib:
- 03 bagian 4: aturan 2 kotak (tabel 5.3 spec), arti tiap waktu siklus, aturan fleet lain, dwell di mana pun di W, cadangan tanpa D, "berlaku mulai 13 Nov 2026 (migration `20261113100000_paired_geofence.sql`); ritase sebelumnya dihitung dengan aturan lama dan tidak dihitung ulang". Akibat: `load_s` naik, `queue_load_s` turun (Q3 Abel).
- 02: kriteria selesai S2. 04: endpoint `POST /api/site/geofences/[id]/destination`, worker tidak publish `zone` untuk D. 05: kolom `parent_id`, CHECK, index unik, fungsi `fms_destination_box`, ID `GF-DS-*`, seed. 06: layer destination 18% / 1,5 px, label Processor. 07: titik antri 80 m / 95 m, `sim:check --paired`.
- `PROGRESS.md`: centang S2, catatan sesi, asumsi (keputusan 1 sampai 16 di atas yang menyimpang dari spec).

- [ ] **Step 1: Tulis docs** di atas. Cek tidak ada em/en dash: `rg -n "[\x{2013}\x{2014}]" docs PROGRESS.md` kosong.

- [ ] **Step 2: Jalankan agen `docs-sweep`** dengan daftar file yang berubah di Task 1 sampai 6; betulkan temuannya.

- [ ] **Step 3: Verifikasi "laporan histori tidak berubah"**

Run (MacBook): sebelum Task 1 di DB dev catat `SELECT count(*), sum(payload), sum(total_s) FROM cycle WHERE dump_end_at < '2026-11-13'` (simpan angkanya di catatan sesi); sesudah `make migrate` jalankan query yang sama.
Expected: angka identik. Buka laporan produksi tanggal 10 Nov di UI: angka sama dengan sebelum migration.

- [ ] **Step 4: Verifikasi putaran simulasi live**

Run (MacBook): `make reset && make dev`, buka `/live`, ikuti satu truk F1 satu putaran penuh.
Expected: status berganti Queue loading (di kotak kuning) -> Loading -> Travel load -> Queue dump (kalau ada antrian) -> Dumping -> Travel empty, Ritase fleet bertambah 1 di akhir Dumping.

- [ ] **Step 5: Cek penuh + commit**

Run: `pnpm typecheck && pnpm lint && pnpm test && make sim-check`
Expected: PASS, sim-check tanpa `!`.

```bash
git add docs PROGRESS.md README.md
git commit -m "docs: paired geofence rule and S2 progress"
```
