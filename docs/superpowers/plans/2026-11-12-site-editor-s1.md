# Site Editor S1 (Site Monitoring + Site Editor dasar) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pecah halaman "Rute & Geofence" jadi Site Monitoring (`/site`, baca saja) dan Site Editor (`/site/editor`, kunci akses baru `site_editor`), tambah skala polygon di editor, dan warna 4 fungsi lewat token.

**Architecture:** Satu komponen `EditorView` dipakai dua halaman lewat prop `readOnly`; `/site` menyembunyikan semua alat edit dan menampilkan panel info. Kunci `site_editor` mengikuti pola kunci `units` (commit `888bb7e`): katalog, migration `access-defaults`, `users.json`, ikon, nav. Skala = helper murni di `draw.ts` + pegangan sudut di `editor-map.tsx`. Tanpa perubahan worker atau skema geofence.

**Tech Stack:** Next.js App Router, React 19, MapLibre, Turf (`transformScale` tidak dipakai, lihat Task 3), Vitest, Playwright, dbmate.

**Spec:** `docs/superpowers/specs/2026-11-12-site-editor-design.md` (bagian 4, 5.1, 5.6 skala, 11 langkah 1). Konteks Abel: `docs/15-site-editor-meeting-12-nov.md` bagian E.

## Global Constraints

- Stack tetap; tidak ada dependency baru.
- Skema berubah lewat migration baru saja; jangan edit migration lama. Migration baru: `infra/db/migrations/20261112010000_site_editor_access.sql`.
- Semua teks lewat `tr()`, terjemahan di `apps/web/src/lib/i18n/en.ts`.
- Warna lewat token CSS (`apps/web/src/styles/tokens.css` + `@theme` di `globals.css`), tidak ada hex di komponen.
- Tidak ada em dash / en dash di UI, komentar, atau docs.
- Kunci lama `geofences` tetap sebagai id (tidak ada migrasi `role_access` untuk kunci lama); labelnya "Site Monitoring", deskripsi "Lihat peta site, geofence, jalan, dan rambu".
- Kunci baru `site_editor`: grup `controlling`, label "Site Editor", deskripsi "Ubah geofence, jalan, STA, rambu, dan rute"; default untuk role `dispatcher` dan `admin`.
- Teks atas editor tetap: "Perubahan langsung dipakai worker untuk ritase, overspeed, dan zona."
- `pnpm typecheck && pnpm lint && pnpm test` hijau sebelum tiap commit.

## Keputusan S1 (menyimpang dari spec, demi diff kecil)

- Komponen **tidak** dipindah ke `components/site/`; tetap di `components/geofences/`. Pindah folder cuma churn import.
- `/site` memakai `EditorMap` (sudah tanpa unit live, sudah menampilkan geofence + jalan), bukan `SiteMap`.
- Saklar layer (Jalan, STA, Rambu) dan tab Jalan / Rambu & STA ditunda ke S4/S5 karena datanya belum ada. Legenda 4 fungsi tetap ada.
- GET `/api/site/geofences` dan `/api/site/routes` tetap boleh semua yang login (dipakai Peta Live dan Dispatch). Yang dikunci cuma mutasi.
- Mutasi geofence tetap juga boleh untuk `master` (tab Geofence di Master Data memakainya).
- Panel info `/site` tidak menampilkan "fleet pemakai" (perlu join fleet; masuk S2 bersama kotak destination).

## Review Focus

1. `/site/editor` harus dijaga kunci `site_editor`, bukan `geofences`: `menuForPath('/site/editor')` mencocokkan href terpanjang. Tes di Task 1.
2. Role tanpa `site_editor` (mis. safety, manager) yang memanggil POST/PATCH/DELETE `/api/site/geofences` atau POST `/api/site/routes` dapat 403. Tes e2e di Task 4.
3. Bookmark lama `/geofences` masuk ke `/site`, dan `/geofences?x` tidak error. Tes e2e di Task 4.
4. Skala polygon tidak boleh membalik bentuk atau jadi titik saat pegangan diseret melewati titik tengah: faktor dibatasi minimal 0,05. Tes di Task 3.
5. Mode lihat tidak boleh punya jalan edit tersisa: tombol Esc/Enter/Delete dan klik peta tidak membuat draft. Tes e2e di Task 4 (tidak ada tombol "Gambar polygon", klik peta tidak membuka form).

---

### Task 1: Kunci akses `site_editor`, label Site Monitoring, menu `/site`

**Files:**
- Modify: `packages/shared/src/access.ts` (ACCESS_KEYS setelah `'geofences'`, ACCESS_CATALOG entri `geofences` diganti label/deskripsi, entri baru `site_editor` tepat setelahnya)
- Create: `infra/db/migrations/20261112010000_site_editor_access.sql`
- Modify: `data/master/users.json` (role_access `dispatcher` dan `admin`: tambah `"site_editor"` setelah `"geofences"`)
- Modify: `apps/web/src/lib/nav.ts` (NAV + `menuForPath`)
- Modify: `apps/web/src/components/shell/menu-icons.ts` (`geofences` tetap `RouteIcon`; tambah `site_editor: PencilRuler`)
- Modify: `apps/web/src/server/modules/geofences/geofences.controller.ts`, `apps/web/src/server/modules/routes/routes.controller.ts`
- Modify: `apps/web/src/lib/i18n/en.ts`
- Test: `packages/shared/src/access.test.ts`, `apps/web/src/lib/nav.test.ts`, `apps/web/src/server/modules/access/access.service.test.ts` (kalau daftar role yang diubah ada di sana), `packages/db/src/repo/access.test.ts` (tidak diubah, harus tetap hijau), `e2e/access.spec.ts` (label `geofences: 'Site Monitoring'`)

**Interfaces:**
- Produces: `AccessKey` punya `'site_editor'`. `MENU` punya item `geofences` href `/site` short `Site` dan `site_editor` href `/site/editor` short `Editor`. `menuForPath(pathname)` mengembalikan item dengan href terpanjang yang cocok.

- [ ] **Step 1: Tulis tes yang gagal**

`apps/web/src/lib/nav.test.ts`:
```ts
it('path site memakai menu paling spesifik', () => {
  expect(menuForPath('/site')?.key).toBe('geofences')
  expect(menuForPath('/site/editor')?.key).toBe('site_editor')
  expect(menuForPath('/site/editor/x')?.key).toBe('site_editor')
  expect(menuForPath('/sitex')).toBeUndefined()
  expect(menuForPath('/geofences')).toBeUndefined()
})
it('dispatcher punya Site Editor, safety tidak', () => {
  expect(menuFor(MAP, 'dispatcher').map((m) => m.key)).toContain('site_editor')
  expect(menuFor(MAP, 'safety').map((m) => m.key)).not.toContain('site_editor')
})
```
(`MAP` = peta akses yang sudah dipakai file tes ini; kalau dibangun dari `users.json`, pastikan sumbernya file itu.)

`packages/shared/src/access.test.ts`: di ekspektasi peta default, `dispatcher.keys` dan `admin.keys` dapat `'site_editor'` tepat setelah `'geofences'`; `expect(map.admin.keys).toHaveLength(18)`. Tambah:
```ts
expect(ACCESS_CATALOG.find((c) => c.key === 'geofences')?.label).toBe('Site Monitoring')
expect(ACCESS_CATALOG.find((c) => c.key === 'site_editor')).toMatchObject({
  group: 'controlling',
  label: 'Site Editor',
})
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `pnpm vitest run apps/web/src/lib/nav.test.ts packages/shared/src/access.test.ts`
Expected: FAIL (`site_editor` belum ada).

- [ ] **Step 3: Implementasi**

- `access.ts`: kunci + katalog sesuai Global Constraints.
- Migration (salin bentuk `20261112000000_units_access.sql`):
```sql
-- migrate:up
-- Kunci akses `site_editor` (menu Site Editor) untuk role yang sudah punya `geofences` dan boleh mengedit.
-- Developer full_access, jadi tidak punya baris. Isi harus sama dengan users.json > role_access.
-- access-defaults:start
INSERT INTO role_access (role_id, access_key) VALUES
  ('dispatcher', 'site_editor'),
  ('admin', 'site_editor')
ON CONFLICT DO NOTHING;
-- access-defaults:end

-- migrate:down
UPDATE role SET home_key = 'geofences' WHERE home_key = 'site_editor';
DELETE FROM role_access WHERE access_key = 'site_editor';
```

- `nav.ts`: `geofences: { href: '/site', short: 'Site' }`, `site_editor: { href: '/site/editor', short: 'Editor' }`. `menuForPath`: dari semua yang cocok (`pathname === href || startsWith(href + '/')`) ambil href terpanjang.
- `menu-icons.ts`: `site_editor: PencilRuler` (lucide-react).
- Controller: `geofences.controller.ts` create/update/remove `requireAccess('site_editor', 'master')`; `routes.controller.ts` preview/create/remove `requireAccess('site_editor')`. GET tidak diubah, `sendController` tetap `dispatch`.
- `en.ts`: `'Site Monitoring'`, `'Site Editor'`, `'Lihat peta site, geofence, jalan, dan rambu': 'View the site map, geofences, roads, and signs'`, `'Ubah geofence, jalan, STA, rambu, dan rute': 'Edit geofences, roads, STA, signs, and routes'`. Hapus entri deskripsi lama `'Ubah geofence dan buat rute'` kalau tidak dipakai lagi.

- [ ] **Step 4: Migrate DB dev dan jalankan semua tes**

Run: `make migrate` lalu `pnpm typecheck && pnpm lint && pnpm test`
Expected: PASS, termasuk `packages/db/src/repo/access.test.ts` (blok `access-defaults` = `users.json`).
Kalau `make migrate` tidak ada, pakai target migrate di `Makefile` (lihat `make infra`).

- [ ] **Step 5: Commit**

```bash
git add packages/shared apps/web/src/lib apps/web/src/components/shell apps/web/src/server/modules/geofences apps/web/src/server/modules/routes data/master/users.json infra/db/migrations/20261112010000_site_editor_access.sql e2e/access.spec.ts apps/web/src/server/modules/access
git commit -m "feat(access): site_editor key, Site Monitoring label, /site menu"
```

---

### Task 2: Warna 4 fungsi (token) + legenda

**Files:**
- Modify: `apps/web/src/styles/tokens.css` (tema gelap dan terang)
- Modify: `apps/web/src/app/globals.css` (`@theme`: `--color-gf-destination`, `--color-gf-waypoint`)
- Modify: `apps/web/src/lib/theme-colors.ts` (`TOKEN_NAMES` + `'gf-destination'`, `'gf-waypoint'`)
- Create: `apps/web/src/components/geofences/legend.tsx`
- Modify: `docs/06-design-system.md` (tabel warna geofence)

**Interfaces:**
- Produces: `<SiteLegend className?: string />` (4 baris: Front, Processor, Destination, Waypoint jalan; titik warna `bg-gf-loading`, `bg-gf-dumping`, `bg-gf-destination`, `bg-gf-waypoint` + label teks, jadi tidak warna saja). `ThemeColors['gf-destination' | 'gf-waypoint']`.

- [ ] **Step 1: Ubah token**

Gelap: `--gf-dumping: var(--chart-6);` (ungu `#9085e9`), `--gf-destination: #f0c419;`, `--gf-waypoint: var(--info);`.
Terang: `--gf-dumping: var(--chart-6);` (`#6250d6`), `--gf-destination: #b8920a;`, `--gf-waypoint: var(--info);`.
Nama token lama tidak di-rename. Layer peta yang sudah memakai `gf-dumping` otomatis ungu (Peta Live, tablet, event feed, fleet route map).

- [ ] **Step 2: `SiteLegend`**

Label lewat `tr()`: "Front", "Processor", "Destination", "Waypoint jalan". Judul kecil "Legenda". Teks `text-label text-ink-2`.

- [ ] **Step 3: docs/06**

Tabel geofence: dumping = processor ungu (`--gf-dumping`, nilai `chart-6`), baris baru destination kuning `--gf-destination` (dipakai mulai S2), waypoint biru `--gf-waypoint` (dipakai mulai S4).

- [ ] **Step 4: Verifikasi**

Run: `pnpm typecheck && pnpm lint && pnpm test`
Expected: PASS. Cek kontras: kalau ada tes validator warna/buta warna di repo yang membaca `tokens.css`, ia harus tetap hijau.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/styles/tokens.css apps/web/src/app/globals.css apps/web/src/lib/theme-colors.ts apps/web/src/components/geofences/legend.tsx docs/06-design-system.md apps/web/src/lib/i18n/en.ts
git commit -m "feat(site): processor purple, destination and waypoint tokens, legend"
```

---

### Task 3: Skala polygon di editor

**Files:**
- Modify: `apps/web/src/components/geofences/draw.ts`
- Create: `apps/web/src/components/geofences/draw.test.ts`
- Modify: `apps/web/src/components/geofences/editor-map.tsx` (`draftFeatures`, `drag` ref, handler `mousemove`/`mousedown`, layer pegangan)
- Modify: `apps/web/src/components/geofences/editor-view.tsx` (`MapHint` teks edit)

**Interfaces:**
- Produces (di `draw.ts`):
  - `translateRing(ring: LngLat[], dx: number, dy: number): LngLat[]`
  - `bboxCorners(ring: LngLat[]): LngLat[]` (4 titik: SW, SE, NE, NW)
  - `ringCenter(ring: LngLat[]): LngLat` (tengah kotak batas)
  - `scaleRing(ring: LngLat[], center: LngLat, factor: number): LngLat[]` (skala seragam dalam meter lokal: dx dikali `cos(lat0)` sebelum dan dibagi sesudah, supaya bentuk tidak gepeng; `factor` dibatasi `Math.max(0.05, factor)`)
  - `scaleFactor(center: LngLat, start: LngLat, now: LngLat): number` (= `distanceM(center, now) / distanceM(center, start)`, 1 kalau start = center)

Turf `transformScale` tidak dipakai: ia menskala dari centroid dengan faktor tetap per panggilan, sedangkan seret butuh faktor dari ring awal (tanpa akumulasi galat). Helper sendiri 10 baris.

- [ ] **Step 1: Tulis tes yang gagal** (`draw.test.ts`)

```ts
const sq: LngLat[] = [
  [117, -1],
  [117.001, -1],
  [117.001, -0.999],
  [117, -0.999],
]
it('translateRing menggeser semua titik', () => {
  expect(translateRing(sq, 0.001, 0)[0]).toEqual([117.001, -1])
})
it('bboxCorners dan ringCenter', () => {
  expect(bboxCorners(sq)).toEqual([
    [117, -1],
    [117.001, -1],
    [117.001, -0.999],
    [117, -0.999],
  ])
  expect(ringCenter(sq)).toEqual([117.0005, -0.9995])
})
it('scaleRing x2 menggandakan luas 4 kali, titik tengah tetap', () => {
  const c = ringCenter(sq)
  const big = scaleRing(sq, c, 2)
  const a0 = areaM2({ shape: 'polygon', ring: sq, closed: true })
  const a1 = areaM2({ shape: 'polygon', ring: big, closed: true })
  expect(a1 / a0).toBeCloseTo(4, 2)
  expect(ringCenter(big)[0]).toBeCloseTo(c[0], 9)
  expect(ringCenter(big)[1]).toBeCloseTo(c[1], 9)
})
it('scaleRing tidak membalik atau menghilangkan bentuk', () => {
  const tiny = scaleRing(sq, ringCenter(sq), -3)
  expect(areaM2({ shape: 'polygon', ring: tiny, closed: true })).toBeGreaterThan(0)
  expect(tiny[1]![0]).toBeGreaterThan(tiny[0]![0])
})
it('scaleFactor dari jarak ke titik tengah', () => {
  expect(scaleFactor([117, -1], [117.001, -1], [117.002, -1])).toBeCloseTo(2, 3)
  expect(scaleFactor([117, -1], [117, -1], [117.002, -1])).toBe(1)
})
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `pnpm vitest run apps/web/src/components/geofences/draw.test.ts`
Expected: FAIL (fungsi belum ada).

- [ ] **Step 3: Implementasi helper di `draw.ts`**, hasil dibulatkan `round()` yang sudah ada.

- [ ] **Step 4: Tes lulus**

Run: `pnpm vitest run apps/web/src/components/geofences/draw.test.ts`
Expected: PASS.

- [ ] **Step 5: Pegangan sudut di `editor-map.tsx`**

- `draftFeatures`: kalau `tool === 'edit'`, polygon tertutup, tambah 4 titik `role: 'corner'` dari `bboxCorners`, plus garis kotak batas `role: 'bbox'` (putus-putus, `--ink-3`).
- Layer `ed-draft-corner` (kotak kecil, warna `c.ink` isi `c.bg`) di atas `ed-draft-handle`; ikut daftar kursor di sekitar baris 383.
- `drag` ref dapat varian `{ role: 'corner'; center: LngLat; start: LngLat; ring: LngLat[] }`. `mousedown` di `ed-draft-corner`: simpan ring awal + `ringCenter(ring)`. `mousemove`: `setDraft({ ...d, ring: scaleRing(g.ring, g.center, scaleFactor(g.center, g.start, at(e))) })`.
- Badan (`role: 'body'`) memakai `translateRing(g.ring, dx, dy)` (hapus map inline di baris 315).
- Lingkaran tidak dapat pegangan sudut (pegangan jari-jari sudah ada).

- [ ] **Step 6: `MapHint`** saat `tool === 'edit'`: "Geser titik untuk mengubah bentuk, seret sudut kotak untuk mengubah ukuran, lalu Simpan" (+ `en.ts`: "Drag points to reshape, drag a box corner to resize, then Save"). Hapus entri lama dari `en.ts` kalau tidak dipakai.

- [ ] **Step 7: Cek di app jalan**

Buka `http://localhost:3200/geofences` (halaman lama masih ada sampai Task 4), pilih geofence polygon, seret sudut: bentuk membesar/mengecil dari tengah, Simpan berhasil dan toast "{ID} disimpan, langsung dipakai worker". Screenshot kalau Playwright MCP tersedia.

- [ ] **Step 8: Verifikasi + commit**

Run: `pnpm typecheck && pnpm lint && pnpm test` (PASS)
```bash
git add apps/web/src/components/geofences apps/web/src/lib/i18n/en.ts
git commit -m "feat(site): scale polygons from box corners in the geofence editor"
```

---

### Task 4: Halaman `/site` (lihat) dan `/site/editor`, alihkan `/geofences`

**Files:**
- Create: `apps/web/src/app/(app)/site/page.tsx`, `apps/web/src/app/(app)/site/editor/page.tsx`
- Modify: `apps/web/src/app/(app)/geofences/page.tsx` (jadi `redirect('/site')`)
- Modify: `apps/web/src/components/geofences/editor-view.tsx`
- Modify: `apps/web/src/components/geofences/route-panel.tsx` (`RouteList` prop `readOnly`)
- Create: `apps/web/src/components/geofences/geofence-info.tsx`
- Modify: `apps/web/src/lib/fleet-setting.ts` (3 pesan "di Rute & Geofence" jadi "di Site Editor") + `en.ts`
- Modify: `e2e/smoke.spec.ts`, `e2e/material.spec.ts`, `e2e/i18n.spec.ts` (`/geofences` jadi `/site/editor` untuk alur edit, tambah `/site` di daftar i18n)
- Test: `e2e/site.spec.ts` (baru)

**Interfaces:**
- Consumes: `SiteLegend` (Task 2), `currentKeys()` dari `@/server/auth/access`, menu Task 1.
- Produces: `EditorView({ readOnly?: boolean; canEdit?: boolean })`. `RouteList({ editor, readOnly?: boolean })`. `GeofenceInfo({ props: GfProps; materialName?: string })`.

- [ ] **Step 1: Tulis e2e yang gagal** (`e2e/site.spec.ts`, ikuti helper login di `e2e/access.spec.ts`)

```ts
test('dispatcher: /site mode lihat, tombol ke editor', async ({ page }) => {
  // login dispatcher
  await page.goto('/site')
  await expect(page.getByRole('heading', { name: 'Site Monitoring' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Gambar polygon' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Rute baru' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Buka Site Editor' }).click()
  await expect(page).toHaveURL(/\/site\/editor$/)
  await expect(page.getByRole('heading', { name: 'Site Editor' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Gambar polygon' })).toBeVisible()
})
test('/geofences dialihkan ke /site', async ({ page }) => {
  // login dispatcher
  await page.goto('/geofences')
  await expect(page).toHaveURL(/\/site$/)
})
test('role tanpa site_editor: tanpa tombol editor, API menolak', async ({ page }) => {
  // login manager (punya geofences? kalau tidak, beri lewat role yang punya geofences tanpa site_editor; lihat users.json)
  await page.goto('/site/editor')
  await expect(page).not.toHaveURL(/\/site\/editor/)
  const r = await page.request.post('/api/site/routes/preview', { data: { from: 'N01', to: 'N02', via: [] } })
  expect(r.status()).toBe(403)
  const g = await page.request.post('/api/site/geofences', { data: {} })
  expect(g.status()).toBe(403)
})
```
Catatan: role default yang punya `geofences` cuma dispatcher dan admin. Untuk tes ketiga pakai role yang tidak punya keduanya (mis. safety): `/site` dan `/site/editor` sama-sama dialihkan, API mutasi 403. Itu cukup membuktikan kunci API.

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `pnpm e2e e2e/site.spec.ts` (app harus jalan di :3200; kalau dev server basi, minta Abel restart, jangan matikan sendiri)
Expected: FAIL (halaman `/site` 404).

- [ ] **Step 3: Halaman**

- `site/page.tsx`: `pageTitle('Site Monitoring')`, `const keys = await currentKeys()`, render `<EditorView readOnly canEdit={keys.includes('site_editor')} />`. Developer full access: pastikan `currentKeys()` mengembalikan semua kunci untuk full access (cek implementasinya; kalau tidak, pakai `canAccess`).
- `site/editor/page.tsx`: `pageTitle('Site Editor')`, `<EditorView />`.
- `geofences/page.tsx`: `redirect('/site')` dari `next/navigation`.

- [ ] **Step 4: `EditorView` mode lihat**

Dengan `readOnly`:
- Judul `tr('Site Monitoring')`, teks bawah judul `tr('Peta site, geofence, dan rute. Mode lihat.')`; tanpa `readOnly` judul `tr('Site Editor')` + teks worker yang lama.
- `canEdit`: tombol link `tr('Buka Site Editor')` ke `/site/editor` di header (komponen `Button asChild` + `Link`, ikut gaya tombol header lain).
- Sembunyikan: tombol Polygon/Lingkaran di panel kiri, `ToolButton` di peta, tombol aktif/nonaktif per baris, `MapHint`, `GeofenceForm`. `tool` dikunci `'select'`; efek keyboard (baris 124 sampai 137) tidak dipasang (`if (readOnly) return`).
- Panel kanan: `GeofenceInfo` untuk geofence terpilih (ID, tipe `GF_TYPE_LABEL`, material, excavator `loaderUnitId`, batas speed, status aktif), `EmptyState` "Pilih geofence" kalau belum ada; tab Rute menampilkan rute terpilih (nama, jenis, panjang) lewat `RouteList readOnly` + garis di peta, tanpa `RoutePanel`.
- `SiteLegend` di pojok kiri bawah peta (dua mode).
- `RouteList readOnly`: tanpa tombol "Rute baru".

- [ ] **Step 5: Teks lama**

`fleet-setting.ts`: ganti "di Rute & Geofence" jadi "di Site Editor" di 3 pesan; update kunci `en.ts` ("in Site Editor"). Hapus `'Rute & Geofence'` dari `en.ts` kalau sudah tidak dipakai (`grep -rn "Rute & Geofence" apps/web/src`).

- [ ] **Step 6: e2e lama**

`smoke.spec.ts` dan `material.spec.ts`: `/geofences` jadi `/site/editor`; `i18n.spec.ts`: ganti `/geofences` jadi `/site` dan tambah `/site/editor`.

- [ ] **Step 7: Jalankan semua**

Run: `pnpm typecheck && pnpm lint && pnpm test` lalu `pnpm e2e e2e/site.spec.ts e2e/smoke.spec.ts e2e/material.spec.ts e2e/i18n.spec.ts e2e/access.spec.ts`
Expected: PASS.

- [ ] **Step 8: Cek UI**

Screenshot `/site` dan `/site/editor` (gelap) 1440 px: legenda terbaca, processor ungu, tidak ada tombol edit di `/site`. Bandingkan dengan `docs/06-design-system.md`.

- [ ] **Step 9: Commit**

```bash
git add apps/web/src e2e
git commit -m "feat(site): Site Monitoring view page and Site Editor page, /geofences redirects"
```

---

### Task 5: Docs

**Files:**
- Modify: `docs/02-features.md` (A5 jadi "Site Monitoring dan Site Editor", daftar rail baris 16), `README.md` (menu), `docs/04-architecture.md` (hak akses API site, kalau ada tabel akses), `PROGRESS.md` (catatan sesi S1, asumsi dari bagian "Keputusan S1"), `docs/15-site-editor-meeting-12-nov.md` (tandai S1 selesai kalau ada daftar status)

- [ ] **Step 1:** Jalankan agen `docs-sweep` dengan daftar file yang berubah di Task 1 sampai 4; betulkan yang dilaporkan.
- [ ] **Step 2:** `grep -rn "Rute & Geofence\|/geofences" docs README.md PROGRESS.md` (di luar `docs/15` dan spec lama), ganti yang menunjuk halaman sekarang.
- [ ] **Step 3: Commit**

```bash
git add docs README.md PROGRESS.md
git commit -m "docs: Site Monitoring and Site Editor (S1)"
```
