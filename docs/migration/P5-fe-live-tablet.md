# P5: Peta Live dan tablet operator Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** patokan pagi sisi FE: setelah login, Peta Live `fe-fms` menampilkan 38 unit bergerak dengan feed, toast, KPI, dan suara, dan tablet operator bisa pairing, PIN, P2H, ganti status, lapor breakdown, chat, terima perintah, dan melihat peta navigasi di tablet maupun HP, semuanya melawan `be-fms` lokal dan dibuktikan e2e.

**Architecture:** halaman dibangun di atas fondasi P4 (store live, `connectStream`, client bertipe, token, next-intl, MapLibre dengan worker CSP, app shell). Logika murni (event ke feed, fitur peta, posisi overlay, reducer tablet, aturan toast dan suara) ada di file `.ts` bertes; komponen React tipis dan berlangganan per field, style peta jadi data JSON berwarna token. E2E jalan melawan api `be-fms` khusus port 4001 lewat relay TCP kecil yang bisa diputus untuk meniru restart `be-fms`.

**Tech Stack:** Next.js 16.4 + React 19.3, next-intl 4.14, MapLibre GL 5.24, Zustand 5, TanStack Query 5, `@turf/turf` 7.4, `radix-ui` 1.8 (popover, checkbox), `lucide-react` 1.65, Web Audio, Vitest 5 (node), Playwright 1.64.

**Spec:** `00-master-plan.md` bagian 1, 5, 6.2, 7.2, 8.2, 8.3, 10 (butir 1, 2, 5), D3, D9, D12, D18, D19, D20; `perspective-fms/docs/02-features.md` A0 (toast, suara), A2, B1 sampai B8; `docs/06-design-system.md` bagian 2.2, 5.1, 5.3, 6, 8, 9; `docs/04-architecture.md` bagian 4.4 dan 11; `inventory-frontend.md` bagian 3, 4, 6; commit lama `3d40254` (cakram status), `1e2c064` (hover, picker, toast berwarna, kontrol ikut panel), `bd0f05a` (bunyi konfirmasi).

## Global Constraints

Semua baris di `00-master-plan.md` bagian 5 berlaku. Tambahan fase ini:

- Semua perintah ditulis `fnm exec --using=26.12.1 <perintah>` (termasuk `git`, `curl`, `cp`, `make -C ../be-fms`), dijalankan dari `/Users/nexiomacbookpro/Desktop/Tools/Perspective/fe-fms`. Satu perintah sederhana per langkah, tanpa `$(...)`, backtick, `for`/`while`, subshell; baca file pakai Read/Grep/Glob, ubah file pakai Edit/Write; jangan `rm -rf`.
- Mulai setelah gerbang P4 lulus dan branch P4 sudah di-merge ke `dev`. Branch fase: `feat/p5-live-tablet`, satu commit per tugas, `fnm exec --using=26.12.1 make check` hijau sebelum tiap commit.
- Kontrak dulu: sebelum tugas yang memakai endpoint, jalankan `fnm exec --using=26.12.1 make contract-sync` lalu cek path di `../be-fms/docs/CONTRACT-LOG.md` dan `contract/openapi.json`. Path atau field yang belum ada: tulis di `docs/TODO.md` > "needs from be-fms" memakai bentuk di bagian "Interface baru untuk master plan" file ini, kerjakan tugas lain, jangan menebak bentuk API (master plan 8.3).
- CSP produksi template (`style-src 'self' 'nonce-...'`): dilarang library yang menyisipkan `<style>` saat runtime (sonner 2.0.8 melakukannya di `dist/index.mjs`, jadi toast dibuat sendiri di tugas 1) dan dilarang prop `style` pada elemen yang ikut dirender server. Posisi dan lebar dinamis hanya di elemen yang baru muncul di klien (hover card, picker, progress KPI setelah data datang). Page guard e2e template gagal pada pelanggaran CSP.
- Angka: `no-magic-numbers` template menolak angka di argumen fungsi, elemen array, dan di dalam ekspresi hitung (`1000 / 15` juga). Angka cuma boleh sebagai nilai properti objek atau satu literal per konstanta bernama (di atas file atau `<nama>.constants.ts`); konstanta turunan dihitung dari konstanta lain. Layer MapLibre disimpan sebagai JSON (tugas 2), koordinat gambar canvas sebagai objek `{ x, y }`, parameter lebih dari 4 jadi satu objek.
- Peta: loop maksimal 20 fps (`FRAME_MS = 50`), denyut breakdown 15 fps lewat `setPaintProperty`, `setData` unit cuma kalau ada yang bergerak, versi store berubah, pilihan berubah, atau peta ikon berubah; source `units` `maxzoom` 15 (peta live, tablet, playback) dan 12 (editor, peta rute, peta titik); ikon unit 1,5x dibuat saat `styleimagemissing`; tablet `pixelRatio` maks 1,5 dan basemap versi biasa; panel di atas peta `bg-surface-1/95` tanpa `backdrop-blur`, sheet tablet `bg-bg` padat.
- Langganan store: `LiveView`, `TabletMain`, dan panel tidak pernah berlangganan seluruh `units`; pakai `useUnitsField(field)` atau selector satu nilai (`(s) => s.units[id]?.st`). Loop peta membaca store lewat `getState()`.
- Teks: semua lewat next-intl, satu namespace per file `.tsx` (`const t = useTranslations("<ns>")`). Teks ID diambil persis dari `tr('...')` lama dan EN dari `apps/web/src/lib/i18n/en.ts` lama; placeholder `{0}` jadi nama (`{unit}`). Namespace fase ini: `live`, `map`, `feed`, `kpi`, `sound`, `toast`, `alertToast`, `status`, `activity`, `unitClass`, `tablet`. Teks data dari `be-fms` (nama kode delay, kategori breakdown, pesan cepat, judul alert, item P2H) tampil lewat `localizeData` P4; padanan EN yang belum ada ditambahkan ke bagian `data` di `messages/*.json` (D18).
- Status unit selalu titik/cakram warna + label (di peta: cakram + lencana ikon, labelnya di hover card dan panel).
- ID dari `be-fms` berupa string (UUIDv7 untuk alert, pesan, perintah, breakdown, ritase; D12). Jangan `Number(id)`.
- POST yang kontraknya mensyaratkan header `idempotency-key` dikirim dengan `crypto.randomUUID()` baru per tap (P6 Global Constraints).
- Penyimpanan perangkat hanya lewat `apps/web/src/components/tablet/device-storage.ts` (try/catch), kunci `fms.tablet.unit`, `fms.tablet.theme`, `fms.tablet.dismissed` (50 terakhir).
- Dependency baru pakai versi persis repo lama, hanya yang belum dipasang P4: `@turf/turf@7.4.0`, `radix-ui@1.8.1`, `lucide-react@1.65.0`, `@types/geojson@7946.0.16` (dev). Perintah: `fnm exec --using=26.12.1 pnpm --dir apps/web add <paket>@<versi>` (tambah `--save-dev` untuk tipe).
- Next 16.4 berbeda dari versi yang dikenal: baca panduan di `apps/web/node_modules/next/dist/docs/` sebelum menulis `page.tsx`/`layout.tsx`; cek API MapLibre GL 5, next-intl 4, Zustand 5 lewat Context7 sebelum memakai API spesifik.
- Nama dari P4 di luar master plan 6.2 tercatat di "Asumsi tentang P4" (akhir file). Kalau nama P4 berbeda, pakai nama P4 dan catat pemetaannya (tugas 1 langkah 0).

Resep jalan lokal (dipakai cek manual dan e2e; `be-fms` cuma dijalankan, tidak diubah):

```text
1. fnm exec --using=26.12.1 curl -sf http://127.0.0.1:4000/api/health
   gagal -> fnm exec --using=26.12.1 make -C ../be-fms infra-up
         -> fnm exec --using=26.12.1 make -C ../be-fms dev-fms            (background: api 4000 + worker + simulator)
   Jangan pernah menjalankan dev-fms kedua: simulator dan worker jadi dobel.
2. fnm exec --using=26.12.1 curl -sf http://127.0.0.1:4001/api/health
   gagal -> fnm exec --using=26.12.1 make -C ../be-fms api-dev API_PORT=4001 APP_PUBLIC_ORIGIN=http://127.0.0.1:3101   (background)
   Api kedua ini khusus fe-fms: cek Origin be-fms cocok dengan web di port 3101, sesi BE tidak terganggu.
3. fnm exec --using=26.12.1 curl -sf http://127.0.0.1:4001/api/tablet/units
   harus array 36 unit. Kosong -> tulis "be-fms belum di-seed" di docs/PROGRESS.md dan berhenti (seed milik sesi BE).
4. Cek manual: fnm exec --using=26.12.1 make web-dev WEB_PORT=3101 BE_API_URL=http://127.0.0.1:4001   (background)
   buka http://127.0.0.1:3101 di Playwright MCP, login dispatcher / demo1234. Matikan sebelum make e2e (port 3101 dipakai e2e).
```

## Review Focus

1. **`be-fms` restart di tengah sesi live:** EventSource lewat proxy tidak boleh macet atau membanjiri console. Yang diharapkan: indikator koneksi pindah ke "Menyambung ulang" (setelah 3 percobaan gagal "Terputus", label lama `perspective-fms/apps/web/src/components/shell/topbar.tsx:48-57`) kurang dari 5 detik, klien mengecek `GET /api/auth/me` dulu sebelum membuka stream lagi (backoff 1, 2, 5, 10 detik), "Live" lagi kurang dari 20 detik setelah `be-fms` kembali, snapshot baru masuk, unit bergerak lagi, kejadian lama tidak ditoast ulang. Tes: tugas 13 langkah 1 (tes `sse`) dan e2e `be-outage` "live reconnects".
2. **Sesi kedaluwarsa saat Peta Live terbuka:** begitu stream putus dan pengecekan sesi dapat 401, halaman pindah ke `/login?next=/live` tanpa loop reconnect, dan setelah login kembali ke `/live`. Tes: tugas 13 e2e "expired session".
3. **Tablet di lapangan:** sinyal putus lalu nyambung tidak membuang operator ke login; reload tetap memakai unit yang dipasang; PIN salah berulang menampilkan pesan kunci sementara dengan sisa menit, bukan error umum. Tes: tugas 13 e2e "tablet signal", tugas 12 spec `tablet` (reload), tugas 9 tes `login-error`.
4. **HP iPhone 14 dan 15 (390 x 844, 393 x 852):** tanpa scroll horizontal, tiga tombol bawah utuh di layar dengan tinggi minimal 64 px, speed dan status terbaca, sheet padat. Tes: tugas 12 spec `tablet-phone`.
5. **Peta tetap ringan:** unit diam berarti tidak ada `setData`, gerak mouse cuma merender kartu hover, JS halaman Peta Live di build produksi maksimal 250 ms per detik (repo lama 211 sampai 233 ms/detik, `PROGRESS.md` 2 Nov). Tes: tugas 4 tes `frame-gate`, tugas 5 langkah ukur.

---

### Task 1: Bahan bersama, toast, dan feed live

**Files:**
- Create: `apps/web/src/lib/toast/store.ts`, `apps/web/src/components/toast/toast-stack.tsx`, `apps/web/src/components/toast/toast-card.tsx`, `apps/web/src/components/toast/tone.ts`, `apps/web/src/lib/live/feed.ts`, `apps/web/src/lib/live/apply-feed-event.ts`
- Modify: `apps/web/src/lib/live/store.ts` (P4: field di Step 3 yang belum ada), `apps/web/src/lib/live/connector.tsx` (P4: `onEvent` memanggil `applyFeedEvent`), `apps/web/src/app/(control)/layout.tsx` (pasang `<ToastStack variant="control" />`), `apps/web/messages/id.json` dan `en.json` (namespace `toast`)
- Modify atau Create hanya kalau P4 belum punya (Step 0): baris "Asumsi tentang P4"
- Test: `apps/web/src/lib/toast/store.test.ts`, `apps/web/src/lib/live/feed.test.ts`

**Interfaces:**
- Consumes: `useLiveStore`, `useUnitsField`, `connectStream` (6.2); tipe `UiEvent`, `AlertLite` dari `apps/web/src/lib/live/types.ts` (P4). Endpoint: event SSE `GET /api/stream` tipe `cycle`, `zone`, `alert`, `alert_updated`, `message`, `site_changed`.
- Produces:
  - `type ToastTone = "good" | "load" | "dump" | "danger" | "warn" | "neutral"`, `TONE_CLASS: Record<ToastTone, { bar: string; icon: string }>` (port `perspective-fms/apps/web/src/components/live/event-feed.tsx:25-33`)
  - `type ToastItem = { id: string; position: "top-right" | "bottom-right"; tone: ToastTone; icon?: LucideIcon; title: string; detail?: string; time?: string; durationMs: number | null; onOpen?: () => void; actionLabel?: string }`
  - `pushToast(list: ToastItem[], toast: ToastItem): ToastItem[]`, `useToastStore` (`{ toasts; push(toast: Omit<ToastItem, "id"> & { id?: string }): string; dismiss(id: string): void }`), konstanta `MAX_TOASTS_PER_POSITION = 8`, `FEED_TOAST_MS = 5000`, `ALERT_TOAST_MS = 8000`, `FEEDBACK_TOAST_MS = 4000`
  - `<ToastStack variant="control" | "tablet" />`
  - `type FeedItem = { id: string; ts: string } & ({ kind: "cycle"; unitId: string; rit: number; payload: number; material: string } | { kind: "zone"; unitId: string; geofenceId: string; dir: "enter" | "exit" } | { kind: "alert"; unitId: string | null; title: string; detail: string | null; severity: AlertSeverity } | { kind: "message"; unitId: string | null; body: string })`
  - `feedItemFromEvent(event: UiEvent): FeedItem | null`, `pushFeedItem(list: FeedItem[], item: FeedItem): FeedItem[]` (`FEED_MAX = 80`), `toneOf(item: FeedItem, geofenceType: (id: string) => string | undefined): ToastTone`, `applyFeedEvent(event: UiEvent): void`

- [ ] **Step 0: Branch dan cocokkan nama P4**

Run: `fnm exec --using=26.12.1 git checkout dev` lalu `fnm exec --using=26.12.1 git checkout -b feat/p5-live-tablet`.
Baca (Read/Glob) tiap file di "Asumsi tentang P4". Yang tidak ada: port di tugas ini dari sumber lama yang tertulis di tabel itu (logika ikut tesnya). Yang ada dengan nama lain: tulis tabel "nama P5 -> nama P4" di `docs/PROGRESS.md` bagian "P5: nama dari P4" dan pakai nama P4 di semua tugas berikutnya.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// apps/web/src/lib/toast/store.test.ts
const toast = (over: Partial<ToastItem>): ToastItem => ({
  id: 't',
  position: 'top-right',
  tone: 'good',
  title: 'x',
  durationMs: 5000,
  ...over,
})
it('puts the newest toast first and keeps 8 per position', () => {
  let list: ToastItem[] = [toast({ id: 'b0', position: 'bottom-right' })]
  for (let i = 0; i < 9; i++) list = pushToast(list, toast({ id: `t${i}` }))
  expect(list.filter((t) => t.position === 'top-right').map((t) => t.id)).toEqual([
    't8',
    't7',
    't6',
    't5',
    't4',
    't3',
    't2',
    't1',
  ])
  expect(list.some((t) => t.id === 'b0')).toBe(true)
})
it('replaces a toast with the same id', () => {
  expect(pushToast([toast({ id: 'a', title: 'old' })], toast({ id: 'a', title: 'new' }))).toEqual([
    toast({ id: 'a', title: 'new' }),
  ])
})

// apps/web/src/lib/live/feed.test.ts
const TS = '2026-11-05T02:10:00.000Z'
const ev = (type: string, data: unknown) => ({ type, data }) as UiEvent
const cycle = {
  id: 'c1',
  unitId: 'DT-101',
  fleetId: 'F1',
  material: 'OB',
  payload: 92.4,
  status: 'valid',
  ts: TS,
  rit: 7,
}
it('turns a valid cycle into a cycle item', () =>
  expect(feedItemFromEvent(ev('cycle', cycle))).toEqual({
    id: 'cycle-c1',
    ts: TS,
    kind: 'cycle',
    unitId: 'DT-101',
    rit: 7,
    payload: 92.4,
    material: 'OB',
  }))
it('skips a suspect cycle', () =>
  expect(feedItemFromEvent(ev('cycle', { ...cycle, status: 'suspect' }))).toBeNull())
it('keeps the zone geofence and direction', () =>
  expect(
    feedItemFromEvent(ev('zone', { unitId: 'DT-101', geofenceId: 'GF-LD-01', kind: 'exit', ts: TS })),
  ).toEqual({
    id: `zone-DT-101-GF-LD-01-${TS}-exit`,
    ts: TS,
    kind: 'zone',
    unitId: 'DT-101',
    geofenceId: 'GF-LD-01',
    dir: 'exit',
  }))
it('skips a zone event without geofence', () =>
  expect(feedItemFromEvent(ev('zone', { unitId: '', geofenceId: '', kind: 'enter', ts: TS }))).toBeNull())
it('feeds a new alert but not an alert update', () => {
  const alert = {
    id: 'a1',
    type: 'overspeed',
    severity: 'warning',
    unitId: 'DT-101',
    title: 'DT-101 overspeed',
    message: null,
    locationLabel: 'HR-01 KM 3,2',
    status: 'open',
    createdAt: TS,
    targetRoles: ['dispatcher'],
    lat: null,
    lon: null,
  }
  expect(feedItemFromEvent(ev('alert', alert))).toEqual({
    id: 'alert-a1',
    ts: TS,
    kind: 'alert',
    unitId: 'DT-101',
    title: 'DT-101 overspeed',
    detail: 'HR-01 KM 3,2',
    severity: 'warning',
  })
  expect(feedItemFromEvent(ev('alert_updated', alert))).toBeNull()
})
it('feeds operator messages only', () => {
  const msg = {
    id: 'm1',
    conversationId: 'unit:DT-101',
    senderKind: 'operator',
    senderUnitId: 'DT-101',
    body: 'Ban bocor',
    createdAt: TS,
  }
  expect(feedItemFromEvent(ev('message', msg))).toEqual({
    id: 'msg-m1',
    ts: TS,
    kind: 'message',
    unitId: 'DT-101',
    body: 'Ban bocor',
  })
  expect(feedItemFromEvent(ev('message', { ...msg, senderKind: 'dispatcher' }))).toBeNull()
  expect(
    feedItemFromEvent(
      ev('message', { kind: 'read', conversationId: 'unit:DT-101', ids: ['m1'], readAt: TS }),
    ),
  ).toBeNull()
})
it('keeps the 80 newest items without duplicates', () => {
  let list: FeedItem[] = []
  for (let i = 0; i < 81; i++) list = pushFeedItem(list, { ...cycleItem, id: `c${i}` })
  expect(list).toHaveLength(FEED_MAX)
  expect(pushFeedItem(list, list[5]!).filter((f) => f.id === list[5]!.id)).toHaveLength(1)
})
it.each([
  ['cycle', undefined, 'good'],
  ['zone', 'loading', 'load'],
  ['zone', 'dumping', 'dump'],
  ['zone', 'restricted', 'danger'],
  ['zone', 'speed_zone', 'warn'],
  ['zone', 'checkpoint', 'neutral'],
])('tone of %s in %s is %s', (kind, gfType, tone) => expect(toneOf(itemOf(kind), () => gfType)).toBe(tone))
it('tones alerts by severity', () => {
  expect(toneOf(alertItem('critical'), noType)).toBe('danger')
  expect(toneOf(alertItem('warning'), noType)).toBe('warn')
  expect(toneOf(alertItem('info'), noType)).toBe('neutral')
})
```

`cycleItem`, `itemOf`, `alertItem`, `noType` = helper kecil di file tes.

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/lib/toast apps/web/src/lib/live/feed.test.ts` Expected: FAIL, modul `./store` dan `./feed` belum ada.

- [ ] **Step 3: Implementasi `pushToast`, `ToastStack`, `feedItemFromEvent`, `applyFeedEvent`**

- `useToastStore` (Zustand) di `apps/web/src/lib/toast/store.ts`: `push` memberi id `crypto.randomUUID()` kalau kosong lalu memanggil `pushToast` (baru di depan, id sama diganti, maks 8 per posisi).
- `ToastStack`: satu `<section aria-label={t("region")}>` berisi dua `<ol aria-live="polite">` fixed: `top-right` di `top-[108px] right-4`, `bottom-right` di `right-4 bottom-24`; variant `tablet`: `bottom-right` di `right-4 bottom-28 max-md:inset-x-2 max-md:bottom-24`. Offset sama dengan `perspective-fms/apps/web/src/components/providers.tsx:50-63`.
- `ToastCard`: port tampilan `FeedToast` lama (`event-feed.tsx:126-171`): lebar 356 px (`max-md:w-auto`), garis warna tone di kiri, ikon, judul `text-dense font-medium`, waktu `tabular`, detail, tombol X `aria-label={t("close")}`; seluruh kartu jadi tombol kalau ada `onOpen`; `durationMs` jalan lewat `setTimeout` di `useEffect` (dibersihkan saat unmount) lalu `dismiss`.
- `feed.ts`: port pemetaan `perspective-fms/apps/web/src/lib/live/connector.tsx:40-108` tanpa teks (item membawa data, teks dirender di tugas 7), `toneOf` port `event-feed.tsx:37-54`, `pushFeedItem` port `perspective-fms/apps/web/src/lib/live/store.ts:68`.
- `applyFeedEvent(event)`: `alert`/`alert_updated` -> `upsertAlert` (maks 200, port `store.ts:69-73`); `alert` -> `setOpenAlerts(openAlerts + 1)`; lalu `pushFeed` kalau `feedItemFromEvent` tidak null. Connector P4 memanggilnya untuk semua event selain `snapshot`, `units`, `clock`, `kpi`. `site_changed` kind `geofence` meng-invalidasi query `["geofences"]` kalau connector P4 belum.
- Field `useLiveStore` yang wajib ada setelah tugas ini (port `store.ts:22-76` lama): `feed`, `pushFeed`, `alerts`, `upsertAlert`, `openAlerts`, `setOpenAlerts`, `muted`, `setMuted`, `selectedUnitId`, `select(id: string | null, follow?: boolean)`, `followUnit`, `setFollow`.
- Messages `toast`: `region` "Notifikasi" / "Notifications", `close` "Tutup notifikasi" / EN dari `en.ts` lama.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/lib/toast apps/web/src/lib/live/feed.test.ts` lalu `fnm exec --using=26.12.1 make check` Expected: PASS.

- [ ] **Step 5: Commit**

```bash
fnm exec --using=26.12.1 git add apps/web/src/lib/toast apps/web/src/components/toast apps/web/src/lib/live "apps/web/src/app/(control)/layout.tsx" apps/web/messages docs/PROGRESS.md
fnm exec --using=26.12.1 git commit -m "feat(live): add the toast stack and live feed mapping"
```

Tambahkan juga ke `git add` path komponen/lib yang di-port di Step 0, plus `apps/web/package.json` dan `pnpm-lock.yaml` kalau ada dependency baru. Path dengan tanda kurung (`(control)`) selalu dikutip.

### Task 2: Style peta site sebagai data

**Files:**
- Create: `apps/web/src/lib/map/style/style-types.ts`, `apps/web/src/lib/map/style/site-layers.json`, `apps/web/src/lib/map/style/build-style.ts`
- Test: `apps/web/src/lib/map/style/build-style.test.ts`

**Interfaces:**
- Consumes: `ThemeColors`, `TOKEN_NAMES` (`apps/web/src/lib/map/theme-colors.ts`); aset `/map/*` dari `tools/sync-map-assets.mjs` P4 (`site-meta.json`, 5 GeoJSON, basemap WebP, glyph Noto Sans).
- Produces: `type SiteMetaLite` (port `perspective-fms/apps/web/src/components/map/style.ts:10-19`), `type MapTheme = "dark" | "light"`, `LAYER_GROUPS`, `type LayerGroup`, `type BuildStyleOptions = { theme: MapTheme; hiDpi: boolean; unitsMaxzoom: number }`, `UNITS_MAXZOOM_CONTROL = 12`, `UNITS_MAXZOOM_TABLET = 15`, `buildStyle(meta: SiteMetaLite, colors: ThemeColors, options: BuildStyleOptions): StyleSpecification`, `resolveTokens<T>(value: T, colors: ThemeColors): T`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
const COLORS = Object.fromEntries(TOKEN_NAMES.map((n) => [n, `c-${n}`])) as ThemeColors
const META: SiteMetaLite = {
  center: [116.85, -0.62],
  bounds: [116.8, -0.65, 116.9, -0.59],
  view: { zoom: 14, min_zoom: 12, max_zoom: 19, bearing: 0 },
  basemap: {
    dark: { url: 'basemap-dark.webp', url_2x: 'basemap-dark@2x.webp' },
    light: { url: 'basemap-light.webp', url_2x: 'basemap-light@2x.webp' },
    coordinates: [
      [116.8, -0.59],
      [116.9, -0.59],
      [116.9, -0.65],
      [116.8, -0.65],
    ],
  },
}
const style = buildStyle(META, COLORS, { theme: 'dark', hiDpi: false, unitsMaxzoom: UNITS_MAXZOOM_CONTROL })
it('keeps the 33 old layers in order', () =>
  expect(style.layers.map((l) => l.id)).toEqual([
    'background',
    'basemap',
    'contour',
    'contour-index',
    'contour-label',
    'layout-fill',
    'layout-outline',
    'bench-crest',
    'bench-toe',
    'dump-crest',
    'dump-toe',
    'conveyor',
    'boundary',
    'gf-fill',
    'gf-restricted-hatch',
    'gf-line',
    'gf-line-dashed',
    'road-casing',
    'road-fill',
    'road-name',
    'road-sign',
    'zone-sign',
    'km-post',
    'camera',
    'bench-label',
    'place-label',
    'trail',
    'unit-pulse',
    'unit-ovs',
    'unit-selected',
    'units',
    'unit-badge',
    'unit-label',
  ]))
it('resolves every color token', () => {
  expect(JSON.stringify(style)).not.toContain('"@')
  expect(style.layers[0]).toMatchObject({ paint: { 'background-color': 'c-bg' } })
})
it('rejects an unknown token', () =>
  expect(() => resolveTokens({ a: '@nope' }, COLORS)).toThrow('unknown map color token: @nope'))
it('every layer group points at real layers', () => {
  const ids = style.layers.map((l) => l.id)
  for (const group of Object.values(LAYER_GROUPS)) for (const id of group) expect(ids).toContain(id)
  expect(LAYER_GROUPS.roads).toContain('road-name')
})
it('uses the 2x basemap on wide hi-dpi screens and the given units maxzoom', () => {
  const wide = buildStyle(META, COLORS, { theme: 'dark', hiDpi: true, unitsMaxzoom: UNITS_MAXZOOM_TABLET })
  expect(wide.sources.basemap).toMatchObject({ url: '/map/basemap-dark@2x.webp' })
  expect(wide.sources.units).toMatchObject({ maxzoom: 15 })
  expect(style.sources.units).toMatchObject({ maxzoom: 12 })
})
it('loads glyphs and static data from /map', () => {
  expect(style.glyphs).toBe('/map/glyphs/{fontstack}/{range}.pbf')
  expect(style.sources.contours).toMatchObject({ data: '/map/contours.geojson' })
})
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/lib/map/style` Expected: FAIL, `./build-style` belum ada.

- [ ] **Step 3: Implementasi `buildStyle(meta, colors, options)` di `apps/web/src/lib/map/style/build-style.ts`**

- `site-layers.json`: array layer `perspective-fms/apps/web/src/components/map/style.ts:65-494` apa adanya dalam JSON, setiap `c.xxx` / `c['xxx']` jadi string `"@xxx"`, `FONT`/`FONT_MEDIUM` ditulis `["Noto Sans Regular"]`/`["Noto Sans Medium"]`, `roadWidth(2.5)` dan `roadWidth(0)` (`style.ts:38-50`) ditulis sebagai ekspresi literal.
- `buildStyle`: sumber dari `style.ts:496-521` (basemap `/map/<url atau url_2x>`, 5 GeoJSON statis, `geofences`/`trail`/`units` kosong, `units.maxzoom = options.unitsMaxzoom`) + `resolveTokens(layers, colors)`. `resolveTokens` menelusuri objek/array; string `@<nama>` yang ada di `TOKEN_NAMES` diganti warna, `@` lain melempar `Error("unknown map color token: @<nama>")`.
- `LAYER_GROUPS` dari `style.ts:23-31` dengan dua perubahan: id yang tidak pernah ada (`road-sign-text`, `zone-sign-text`, `km-text`) dibuang, `road-name` masuk grup `roads` (nama jalan ikut hilang saat jalan disembunyikan).
- Kalau `make dup-check` melaporkan klon di dalam `site-layers.json`: tambah `"**/map/style/*.json"` ke `ignore` di `.jscpd.json` (data style, bukan logika) dan catat di `docs/PROGRESS.md`.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/lib/map/style` lalu `fnm exec --using=26.12.1 make check` Expected: PASS.

- [ ] **Step 5: Commit**

```bash
fnm exec --using=26.12.1 git add apps/web/src/lib/map/style
fnm exec --using=26.12.1 git commit -m "feat(map): port the site map style as token-resolved layer data"
```

### Task 3: Ikon unit dan tanda peta

**Files:**
- Create: `apps/web/src/lib/map/icons/icon-ids.ts`, `apps/web/src/lib/map/icons/icons.constants.ts`, `apps/web/src/lib/map/icons/unit-sprites.ts` (salinan), `apps/web/src/lib/map/icons/sprites.ts`, `apps/web/src/lib/map/icons/draw-unit.ts`, `apps/web/src/lib/map/icons/draw-marks.ts`, `apps/web/src/lib/map/icons/register-images.ts`
- Test: `apps/web/src/lib/map/icons/icon-ids.test.ts`

**Interfaces:**
- Consumes: `ThemeColors`; tipe `UnitStatus` (P4 `types.ts`).
- Produces: `ICON_KINDS` (9, urutan `perspective-fms/apps/web/src/components/map/icons.ts:12-22`), `type IconKind`, `isIconKind(value: string): value is IconKind`, `UNIT_STATUSES` (`operating`, `delay`, `standby`, `breakdown`, `maintenance`, `offline`), `iconId(kind: IconKind, status: UnitStatus, loaded: boolean): string`, `unitImageIds(): string[]`, `MARK_IMAGE_IDS`, `statusFill(colors: ThemeColors, status: UnitStatus): string`, `registerImages(map: MaplibreMap, colors: ThemeColors): void`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
it('names unit images like the old map', () =>
  expect(iconId('dump_truck_large', 'operating', true)).toBe('u-dump_truck_large-operating-l'))
it('has an empty variant only for dump trucks', () => {
  const ids = unitImageIds()
  expect(ids).toHaveLength(72)
  expect(ids).toContain('u-dump_truck_mid-standby-e')
  expect(ids).not.toContain('u-excavator-standby-e')
})
it('lists the map marks', () =>
  expect(MARK_IMAGE_IDS).toEqual([
    'badge-operating',
    'badge-delay',
    'badge-standby',
    'badge-breakdown',
    'badge-maintenance',
    'badge-offline',
    'sign',
    'km',
    'km-major',
    'hatch',
    'camera',
  ]))
it('knows the icon kinds', () => {
  expect(isIconKind('excavator')).toBe(true)
  expect(isIconKind('bulldozer')).toBe(false)
})
it('colors maintenance like breakdown', () => {
  expect(statusFill(COLORS, 'maintenance')).toBe('c-st-breakdown')
  expect(statusFill(COLORS, 'offline')).toBe('c-st-offline')
})
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/lib/map/icons` Expected: FAIL, `./icon-ids` belum ada.

- [ ] **Step 3: Implementasi `registerImages(map, colors)` di `apps/web/src/lib/map/icons/register-images.ts`**

- `unit-sprites.ts`: Run `fnm exec --using=26.12.1 cp ../perspective-fms/apps/web/src/components/map/truck-sprites.ts apps/web/src/lib/map/icons/unit-sprites.ts` (baris SVG 4 KB terlalu panjang untuk Read/Write), Edit impornya jadi `import type { IconKind } from "./icon-ids";`, lalu `fnm exec --using=26.12.1 pnpm exec prettier --write apps/web/src/lib/map/icons/unit-sprites.ts`. Hex di file ini warna gambar asli Abel, bukan warna UI (Asumsi).
- `sprites.ts`: port `icons.ts:292-317` (`loadSprites`, `spritesReady`, `spriteFor`; data URL SVG diizinkan CSP `img-src data:`).
- `draw-unit.ts`: `drawUnitIcon(input: { kind: IconKind; status: UnitStatus; loaded: boolean; colors: ThemeColors }): ImageData`, port `icons.ts:319-397` + `statusDisc` `icons.ts:334-348` (commit `3d40254`) + `loadHeap` `icons.ts:116-173` dipecah (dasar, faset, garis apex) supaya tiap fungsi kurang dari 50 baris. Ikon cadangan canvas lama (`icons.ts:33-290` selain `loadHeap`) tidak di-port: sebelum sprite siap, ikon = cakram status saja, lalu diganti saat sprite selesai dimuat (Asumsi).
- `draw-marks.ts`: port `icons.ts:399-528` (lencana status, rambu, patok KM biasa dan besar, arsir 45 derajat, kamera), koordinat sebagai data objek.
- `register-images.ts`: port `icons.ts:534-614` (pembuat per id, cache per kunci tema, `styleimagemissing`, `refreshUnitIcons` setelah sprite siap).
- `icons.constants.ts`: `ICON_SIZE = 48`, `ICON_SCALE = 1.5`, `MARK_SCALE = 2`, `OFFLINE_ALPHA = 0.55`, `DISC_ALPHA = 0.3`, `DISC_STROKE = 2`, `HALO_COLOR = "rgba(0,0,0,0.65)"`, `HALO_BLUR = 3`, warna bayangan faset muatan lama (`icons.ts:138-141`) sebagai konstanta bernama.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/lib/map/icons` lalu `fnm exec --using=26.12.1 make check` Expected: PASS. Gambar dicek di browser pada tugas 5 (belum ada peta di tugas ini).

- [ ] **Step 5: Commit**

```bash
fnm exec --using=26.12.1 git add apps/web/src/lib/map/icons
fnm exec --using=26.12.1 git commit -m "feat(map): draw unit icons from the sprites with status discs"
```

### Task 4: Komponen peta site live

**Files:**
- Create: `apps/web/src/lib/map/unit-features.ts`, `apps/web/src/lib/map/frame-gate.ts`, `apps/web/src/lib/map/trail.ts`, `apps/web/src/lib/map/stack.ts`, `apps/web/src/lib/map/map-api.ts`, `apps/web/src/lib/map/site-map.constants.ts`, `apps/web/src/components/map/site-map.tsx`, `apps/web/src/components/map/use-site-map.ts`, `apps/web/src/components/map/unit-interactions.ts`, `apps/web/src/components/map/unit-loop.ts`
- Test: `apps/web/src/lib/map/unit-features.test.ts`, `apps/web/src/lib/map/frame-gate.test.ts`, `apps/web/src/lib/map/trail.test.ts`, `apps/web/src/lib/map/stack.test.ts`

**Interfaces:**
- Consumes: `buildStyle`, `UNITS_MAXZOOM_CONTROL` (tugas 2); `registerImages`, `iconId`, `isIconKind` (tugas 3); `useLiveStore`, `displayPos(id, now)`, `anyTrackMoving(now)`, `loadMaplibre()`, `readThemeColors()` (P4). Endpoint: bentuk FeatureCollection `GET /api/site/geofences` (properti `id`, `name`, `type`, `isActive`, `speedLimitKmh`).
- Produces: `type MapApi = { map: MaplibreMap; flyToUnit(id: string): void; fitSite(): void }`, `useMapApi` (Zustand `{ api: MapApi | null; setApi(api: MapApi | null): void }`, pengganti `window.__fmsMap`, D20), `type UnitStack = { ids: string[]; x: number; y: number }`, `type UnitHover = { id: string; x: number; y: number; w: number; h: number }`, `unitFeatures(input)`, `isFrameDue(now, last)`, `shouldDraw(next, drawn)`, `pulseAt(now)`, `appendTrail(list, coord, now)`, `stackIds(features)`, `<SiteMap meta padding theme geofences iconOf layers onStack onHover className />`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// unit-features.test.ts
const pos = (id: string) => (id === 'LV-01' ? null : { lon: 116.85, lat: -0.62, hdg: 90 })
const units = {
  'DT-101': { id: 'DT-101', st: 'operating', ld: true, ovs: false, cls: 'dump_truck' },
  'DT-102': { id: 'DT-102', st: 'standby', ld: false, ovs: true, cls: 'dump_truck' },
  'EX-01': { id: 'EX-01', st: 'breakdown', ld: false, ovs: false, cls: 'excavator' },
  'LV-01': { id: 'LV-01', st: 'operating', ld: false, ovs: false, cls: 'light_vehicle' },
}
const iconOf = { 'DT-101': 'dump_truck_large', 'DT-102': 'dump_truck_mid', 'EX-01': 'excavator' }
const props = (id: string) =>
  unitFeatures({ units, positionOf: pos, selectedId: 'DT-101', iconOf }).find((f) => f.properties.id === id)
    ?.properties
it('skips units without a position', () =>
  expect(
    unitFeatures({ units, positionOf: pos, selectedId: null, iconOf }).map((f) => f.properties.id),
  ).toEqual(['DT-101', 'DT-102', 'EX-01']))
it('marks the selected unit and draws breakdown on top', () => {
  expect(props('DT-101')).toEqual({
    id: 'DT-101',
    st: 'operating',
    hdg: 90,
    icon: 'u-dump_truck_large-operating-l',
    ovs: false,
    sel: true,
    z: 2,
  })
  expect(props('EX-01')).toMatchObject({ icon: 'u-excavator-breakdown-l', z: 3 })
})
it('uses the empty variant for an unloaded dump truck', () =>
  expect(props('DT-102')).toMatchObject({ icon: 'u-dump_truck_mid-standby-e', ovs: true, z: 1 }))
it('falls back to the light vehicle icon for an unknown kind', () =>
  expect(
    unitFeatures({
      units: { 'DZ-01': { id: 'DZ-01', st: 'delay', ld: false, ovs: false, cls: 'dozer' } },
      positionOf: pos,
      selectedId: null,
      iconOf: {},
    })[0]?.properties.icon,
  ).toBe('u-light_vehicle-delay-l'))

// frame-gate.test.ts
const ICONS = {}
it('skips a frame before 50 ms', () => {
  expect(isFrameDue(100, 60)).toBe(false)
  expect(isFrameDue(110, 60)).toBe(true)
})
it('does not redraw when nothing changed', () =>
  expect(
    shouldDraw(
      { moving: false, version: 3, selected: null, icons: ICONS },
      { version: 3, selected: null, icons: ICONS },
    ),
  ).toBe(false))
it('redraws when a unit moves, data changes, the selection changes or the icon map changes', () => {
  const drawn = { version: 3, selected: null, icons: ICONS }
  expect(shouldDraw({ moving: true, version: 3, selected: null, icons: ICONS }, drawn)).toBe(true)
  expect(shouldDraw({ moving: false, version: 4, selected: null, icons: ICONS }, drawn)).toBe(true)
  expect(shouldDraw({ moving: false, version: 3, selected: 'DT-101', icons: ICONS }, drawn)).toBe(true)
  expect(shouldDraw({ moving: false, version: 3, selected: null, icons: {} }, drawn)).toBe(true)
})
it('pulses from 14 px over 1,4 s', () => {
  expect(pulseAt(0)).toEqual({ radius: 14, opacity: 1 })
  expect(pulseAt(700)).toEqual({ radius: 20, opacity: 0.5 })
})

// trail.test.ts
it('adds a point at most once per second and keeps 10 minutes', () => {
  const a = appendTrail([], [116.8, -0.6], 1000)
  expect(a.changed).toBe(true)
  expect(appendTrail(a.list, [116.81, -0.6], 1500).changed).toBe(false)
  const b = appendTrail(a.list, [116.81, -0.6], 2001)
  expect(b.list).toHaveLength(2)
  expect(appendTrail(b.list, [116.82, -0.6], 601_001).list.map((p) => p.t)).toEqual([2001, 601_001])
})

// stack.test.ts
it('returns unique sorted unit ids', () =>
  expect(stackIds([{ id: 'DT-102' }, { id: 'DT-101' }, { id: 'DT-102' }, { id: undefined }])).toEqual([
    'DT-101',
    'DT-102',
  ]))
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/lib/map` Expected: FAIL, modul baru belum ada (tes tugas 2 dan 3 tetap lulus).

- [ ] **Step 3: Implementasi `<SiteMap>` di `apps/web/src/components/map/site-map.tsx`**

Port `perspective-fms/apps/web/src/components/map/site-map.tsx`, dipecah per tanggung jawab:
- `use-site-map.ts` (baris 78-150, 287-321): effect per `theme` membuat peta lewat `loadMaplibre()`; `hiDpi = devicePixelRatio > 1 && innerWidth > HI_DPI_MIN_WIDTH (1100)`; `maxBounds` = bounds plus `BOUNDS_MARGIN = 0.01`; `NavigationControl` + `ScaleControl` di `bottom-right`; `registerImages` saat `style.load`; saat `load`: `fitBounds` dengan `padding`, `useMapApi.setApi(api)`; cleanup `setApi(null)` + `map.remove()`. Effect lain: geofence `setData`, visibilitas grup layer, `flyTo` saat pilihan berubah (zoom `Math.max(zoom, FLY_ZOOM = 15.6)`, `FLY_MS = 750`, 0 kalau `prefers-reduced-motion`).
- `unit-interactions.ts` (baris 154-191): klik kotak `STACK_PX = 14` -> lebih dari satu unit = `onStack`, satu = `select`; `movestart` menutup stack + hover; `mousemove`/`mouseleave` layer `units` -> `onHover`; `dragstart` -> `setFollow(false)`.
- `unit-loop.ts` (baris 193-271): `startUnitLoop(map, refs): () => void` dengan `isFrameDue`, denyut `pulseAt` (cuma kalau ada breakdown dan reduced motion mati, `PULSE_FRAME_MS = MS_PER_SECOND / PULSE_FPS` dengan `PULSE_FPS = 15`; literal di dalam ekspresi hitung juga ditolak `no-magic-numbers`), `shouldDraw`, `unitFeatures`, `appendTrail` (`TRAIL_STEP_MS = 1000`, `TRAIL_WINDOW_MS = 600000`), follow `jumpTo`.
- `map.on("error")` lama memanggil `console.warn`; sekarang error tile/gambar tunggal diabaikan (template melarang `console`), gagal memuat MapLibre menampilkan overlay `t("loadFailed", { reason })` (teks lama `site-map.tsx:328`).

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/lib/map` lalu `fnm exec --using=26.12.1 make check` Expected: PASS. Cek browser di tugas 5 (komponen belum dipasang di halaman).

- [ ] **Step 5: Commit**

```bash
fnm exec --using=26.12.1 git add apps/web/src/lib/map apps/web/src/components/map apps/web/messages
fnm exec --using=26.12.1 git commit -m "feat(map): render the live site map at 20 fps with stacked-unit clicks"
```

### Task 5: Halaman Peta Live, panel Armada, detail unit

**Files:**
- Create: `apps/web/src/app/(control)/live/page.tsx` (ganti placeholder P4 kalau ada), `apps/web/src/lib/queries/live.ts`, `apps/web/src/lib/live/status.ts`, `apps/web/src/lib/live/payload.ts`, `apps/web/src/components/live/status-badge.tsx`, `apps/web/src/components/live/live-view.tsx`, `apps/web/src/components/live/live-layout.tsx`, `apps/web/src/components/live/use-live-shortcuts.ts`, `apps/web/src/components/live/fleet-panel.tsx`, `apps/web/src/components/live/fleet-group-list.tsx`, `apps/web/src/components/live/unit-row.tsx`, `apps/web/src/components/live/fleet-groups.ts`, `apps/web/src/components/live/unit-detail.tsx`, `apps/web/src/components/live/unit-detail-body.tsx`, `apps/web/src/components/live/unit-detail-model.ts`
- Modify: `apps/web/messages/id.json`, `en.json` (`live`, `status`, `activity`, `unitClass`)
- Test: `apps/web/src/components/live/fleet-groups.test.ts`, `apps/web/src/lib/live/payload.test.ts`, `apps/web/src/components/live/unit-detail-model.test.ts`

**Interfaces:**
- Consumes: `apiClient()`, `unwrap()`, `useLiveStore`, `useUnitsField`, `siteNow()`, `shiftAt`, `classifyMatchFactor`, formatter P4; `<SiteMap>`, `useMapApi` (tugas 4); `<ToastStack>` (tugas 1). Endpoint: `GET /api/units`, `GET /api/fleets`, `GET /api/site/geofences`, `GET /api/master/delay-codes`, `GET /api/master/operators`, `GET /api/units/{id}`; aset statis `GET /map/site-meta.json`.
- Produces:
  - Query di `apps/web/src/lib/queries/live.ts` (port `perspective-fms/apps/web/src/lib/queries.ts:53-110`, kunci dipakai P7 untuk invalidasi): `useUnitsMaster()` `["units"]` stale 60 s, `useFleets()` `["fleets"]` 30 s, `useGeofences()` `["geofences"]` 60 s, `useDelayCodes()` `["delay-codes"]` statis, `useSiteMeta()` `["site-meta"]` statis, `useUnitStats(id)` `["unit-stats", id]` polling 15 s, `useOperators()` `["operators"]` 300 s
  - `STATUS_ORDER`, `STATUS_DOT_CLASS: Record<UnitStatus, string>` (port `perspective-fms/apps/web/src/lib/status.ts:18-34`), `<StatusBadge status reason? className? />`
  - `materialUnitOf(fleetId: string | null, fleets: FleetMaster[]): string`, `materialUnitForCode(code: string, fleets: FleetMaster[]): string`, `DEFAULT_MATERIAL_UNIT = "BCM"`
  - `fleetGroups(input: { units: UnitMaster[]; fleets: FleetMaster[]; fleetOf: Record<string, string | null | undefined> }): FleetGroup[]`, `filterUnitIds(ids, { query, status, statusOf })`, `statusCounts(statusOf)`
  - `crewFor(shiftCode: "DS" | "NS"): "A" | "B"`, `speedLimitOf(unit): number | null`, `isOverLimit(unit): boolean`

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// fleet-groups.test.ts
const units = [
  unit('DT-101', 'dump_truck', 'F1'),
  unit('DT-102', 'dump_truck', 'F1'),
  unit('EX-01', 'excavator', null),
  unit('DZ-01', 'dozer', null),
  unit('DT-305', 'dump_truck', null),
]
const fleets = [
  {
    id: 'F1',
    name: 'Fleet 1',
    loaderUnitId: 'EX-01',
    materialName: 'OB',
    materialCode: 'OB',
    materialUnit: 'BCM',
    dumpName: 'Dumping Timur 1',
    isActive: true,
  },
]
it('puts the loader first, then trucks, then support and unassigned', () =>
  expect(fleetGroups({ units, fleets, fleetOf: {} }).map((g) => [g.key, g.unitIds])).toEqual([
    ['F1', ['EX-01', 'DT-101', 'DT-102']],
    ['support', ['DZ-01']],
    ['none', ['DT-305']],
  ]))
it('follows the live fleet of a truck', () =>
  expect(fleetGroups({ units, fleets, fleetOf: { 'DT-305': 'F1' } })[0]?.unitIds).toEqual([
    'EX-01',
    'DT-101',
    'DT-102',
    'DT-305',
  ]))
it('filters by uppercased search and status', () => {
  expect(filterUnitIds(['DT-101', 'EX-01'], { query: 'dt-1', status: 'all', statusOf: {} })).toEqual([
    'DT-101',
  ])
  expect(
    filterUnitIds(['DT-101', 'EX-01'], {
      query: '',
      status: 'standby',
      statusOf: { 'DT-101': 'operating', 'EX-01': 'standby' },
    }),
  ).toEqual(['EX-01'])
})
it('counts units per status', () =>
  expect(statusCounts({ a: 'operating', b: 'operating', c: 'standby' })).toEqual({
    operating: 2,
    standby: 1,
  }))

// payload.test.ts
const fleetsWithCoal = [...fleets, { ...fleets[0]!, id: 'F3', materialCode: 'COAL', materialUnit: 'ton' }]
it('takes the payload unit from the fleet material', () => {
  expect(materialUnitOf('F3', fleetsWithCoal)).toBe('ton')
  expect(materialUnitOf(null, fleetsWithCoal)).toBe('BCM')
  expect(materialUnitForCode('COAL', fleetsWithCoal)).toBe('ton')
})

// unit-detail-model.test.ts
it('maps the shift to its crew', () => {
  expect(crewFor('DS')).toBe('A')
  expect(crewFor('NS')).toBe('B')
})
it('prefers the live speed limit, including no limit off-road', () => {
  expect(speedLimitOf({ lim: 40, limit: 30 })).toBe(40)
  expect(speedLimitOf({ lim: null, limit: 30 })).toBeNull()
  expect(speedLimitOf({ lim: undefined, limit: 30 })).toBe(30)
  expect(isOverLimit({ spd: 45, lim: 40 })).toBe(true)
  expect(isOverLimit({ spd: 45, lim: null, limit: null })).toBe(false)
})
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/components/live apps/web/src/lib/live/payload.test.ts` Expected: FAIL, modul belum ada.

- [ ] **Step 3: Implementasi halaman `/live`**

- `page.tsx`: server component, `generateMetadata` -> `t("live.title")` ("Peta Live"), render `<LiveView />`.
- `LiveView` + `LiveLayout` + `useLiveShortcuts`: port `perspective-fms/apps/web/src/components/live/live-view.tsx:29-217` (state layer, panel Armada, panel kanan, stack; `/` fokus `#unit-search`, `Esc` menutup stack dan pilihan; error peta/unit/fleet = `ErrorState` dengan coba lagi; skeleton saat memuat). `LiveView` tidak berlangganan `units`.
- Panel Armada: port `fleet-panel.tsx:33-240` (grup per fleet dengan MF berwarna `classifyMatchFactor`, Support, Tanpa assignment; chip status dengan jumlah; cari; `UnitRow` memo yang cuma berlangganan `st`, `act`, `spd` unit itu). Tambahan: pesan kosong `t("fleet.noMatch")` "Tidak ada unit yang cocok. Ubah kata kunci atau filter status." / "No units match. Change the search or the status filter."
- Detail unit: port `unit-detail.tsx:23-182` (polling `useUnitStats` 15 s, operator dari tablet atau roster crew via `crewFor(shiftAt(siteNow()).code)`, tombol Ikuti unit). Perubahan: satuan payload dari `materialUnitOf` (bukan `F3`/`F5` hard-code, D20); batas speed `speedLimitOf` = `lim` kalau field itu ada (termasuk `null` = di luar jalan), selain itu `limit` (`lim` ikut update tiap detik, `limit` cuma snapshot); tombol Chat, Kirim perintah, Playback = `<Link prefetch={false}>` ke `/chat?unit=`, `/dispatch?unit=`, `/playback?unit=` (halaman P7, tanpa prefetch supaya tidak ada request 404); label kelas alat dari `unitClass.<cls>`.
- `StatusBadge`: port `status-badge.tsx:1-29` dengan label `status.<st>`; aktivitas `activity.<act>` (teks `perspective-fms/apps/web/src/lib/status.ts:4-52`).

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/components/live apps/web/src/lib/live` lalu `fnm exec --using=26.12.1 make check` Expected: PASS.

- [ ] **Step 5: Cek di browser dan ukur**

Resep jalan lokal langkah 1 sampai 4, buka `/live` di 1920 x 1080. Cek: 38 unit bergerak halus dengan ikon sprite + cakram status + lencana (delay jam pasir, standby jeda, breakdown kunci pas), offline redup bercincin putus; panel Armada per fleet; `/` fokus ke cari; klik baris -> peta terbang + detail; `Esc` menutup; Ikuti unit mengikuti, geser peta membatalkan; request `/api/units/{id}` tiap 15 detik di Network.
Ukur (Review Focus 5) di build produksi: matikan dev server, Run `fnm exec --using=26.12.1 make web-build`, lalu `fnm exec --using=26.12.1 env PORT=3101 BE_API_URL=http://127.0.0.1:4001 APP_ENV=local pnpm --dir apps/web run start` (background). Di Playwright MCP `browser_run_code_unsafe`: buka `/live`, tunggu 38 unit, buat CDP session, `Performance.enable`, ambil `Performance.getMetrics` dua kali berjarak 10 detik tanpa gerak mouse. Expected: selisih `ScriptDuration` maksimal 2,5 detik. Tulis angkanya di `docs/PROGRESS.md`; lebih dari itu = cari komponen yang render tiap tick sebelum commit.

- [ ] **Step 6: Commit**

```bash
fnm exec --using=26.12.1 git add "apps/web/src/app/(control)/live" apps/web/src/lib/queries apps/web/src/lib/live apps/web/src/components/live apps/web/messages docs/PROGRESS.md
fnm exec --using=26.12.1 git commit -m "feat(live): add the live map page with fleet panel and unit detail"
```

### Task 6: Hover card, pemilih unit bertumpuk, kontrol peta

**Files:**
- Create: `apps/web/src/components/live/unit-hover.tsx`, `apps/web/src/components/live/overlay-position.ts`, `apps/web/src/components/live/stack-picker.tsx`, `apps/web/src/components/live/map-controls.tsx`, `apps/web/src/components/live/map-legend.tsx`, `apps/web/src/components/live/map-insets.ts`; `apps/web/src/components/ui/popover.tsx` dan `checkbox.tsx` kalau P4 belum punya (port `perspective-fms/apps/web/src/components/ui/popover.tsx`, `checkbox.tsx`, tambah `radix-ui@1.8.1`)
- Modify: `apps/web/src/components/live/live-layout.tsx`, messages `map`
- Test: `apps/web/src/components/live/overlay-position.test.ts`, `apps/web/src/components/live/map-insets.test.ts`

**Interfaces:**
- Consumes: `UnitHover`, `UnitStack`, `useMapApi`, `LAYER_GROUPS` (tugas 2, 4); `StatusBadge`, `materialUnitOf`, `speedLimitOf` (tugas 5).
- Produces: `useUnitHover` (Zustand `{ hover: UnitHover | null }`) + `setUnitHover(hover)`, `hoverCardPosition(hover: UnitHover): { left: number; top: number }`, `stackPickerPosition(stack: UnitStack): { left: number; top: number }`, `mapInsets(input: { fleetOpen: boolean; rightOpen: boolean }): { padding: { top: number; right: number; bottom: number; left: number } }`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// overlay-position.test.ts (CARD_W 248, CARD_H 150, gap 16, margin 8; picker half width 130, offset 18, margin 12)
it('puts the hover card right of the cursor', () =>
  expect(hoverCardPosition({ id: 'DT-101', x: 100, y: 50, w: 1200, h: 700 })).toEqual({ left: 116, top: 30 }))
it('flips the card left near the right edge', () =>
  expect(hoverCardPosition({ id: 'DT-101', x: 1100, y: 50, w: 1200, h: 700 }).left).toBe(836))
it('keeps the card inside the map vertically', () => {
  expect(hoverCardPosition({ id: 'DT-101', x: 100, y: 690, w: 1200, h: 700 }).top).toBe(542)
  expect(hoverCardPosition({ id: 'DT-101', x: 100, y: 10, w: 1200, h: 700 }).top).toBe(8)
})
it('keeps the stack picker away from the edge', () =>
  expect(stackPickerPosition({ ids: ['DT-101', 'DT-102'], x: 50, y: 40 })).toEqual({ left: 12, top: 58 }))
// map-insets.test.ts
it('leaves room for both panels', () =>
  expect(mapInsets({ fleetOpen: true, rightOpen: true }).padding).toEqual({
    top: 24,
    right: 384,
    bottom: 100,
    left: 344,
  }))
it('uses the small inset for closed panels', () =>
  expect(mapInsets({ fleetOpen: false, rightOpen: false }).padding).toEqual({
    top: 24,
    right: 24,
    bottom: 100,
    left: 24,
  }))
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/components/live/overlay-position.test.ts apps/web/src/components/live/map-insets.test.ts` Expected: FAIL, modul belum ada.

- [ ] **Step 3: Implementasi overlay dan kontrol**

- Hover card: port `perspective-fms/apps/web/src/components/live/unit-hover.tsx:10-58` (store terpisah supaya gerak mouse cuma merender kartu; isi kode, fleet, status + label, aktivitas, speed/batas, payload, lokasi; disembunyikan saat picker terbuka). Posisi dari `hoverCardPosition`, dipasang lewat prop `style` (kartu cuma ada di klien).
- Picker: port `live-view.tsx:172-197` (`role="dialog"`, judul `t("stack.title", { count })` "{count} unit di titik ini", daftar `UnitRow`; `Esc`, klik unit, dan `movestart` menutup).
- Kontrol: port `map-controls.tsx:1-90` (Layer dengan 7 grup, Legenda status + bentuk + area, tombol Tampilkan seluruh site ikon `Maximize` -> `fitSite`). Ini tombol "fullscreen" di brief; Peta Live tidak punya fullscreen browser (sama dengan repo lama, Asumsi).
- Kontrol ikut panel: port `live-view.tsx:96-111` dan `202-209`: zoom/kompas MapLibre `bottom-[88px]` dan `right-[384px]` saat panel kanan terbuka, `right-3` saat tertutup (dengan transisi `right`), kontrol Layer/Legenda `left-[344px]` atau `left-3`; padding peta dari `mapInsets`.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/components/live` lalu `fnm exec --using=26.12.1 make check` Expected: PASS.

- [ ] **Step 5: Cek di browser**

Resep langkah 4, `/live` 1920 x 1080: hover unit -> kartu muncul, pindah ke kiri dekat tepi kanan; zoom ke antrian area muat EX-01 dan klik titik bertumpuk -> daftar "N unit di titik ini", `Esc` dan geser peta menutup, klik unit membuka detail; Layer mematikan tiap grup (nama jalan ikut grup jalan); Legenda lengkap; Tampilkan seluruh site; ciutkan feed tanpa unit dipilih -> tombol zoom pindah ke kanan, buka lagi -> kembali ke 384 px.

- [ ] **Step 6: Commit**

```bash
fnm exec --using=26.12.1 git add apps/web/src/components/live apps/web/src/components/ui apps/web/package.json pnpm-lock.yaml apps/web/messages
fnm exec --using=26.12.1 git commit -m "feat(live): add hover card, stacked-unit picker and map controls"
```

### Task 7: Feed kejadian, toast kejadian, strip KPI

**Files:**
- Create: `apps/web/src/components/live/event-feed.tsx`, `apps/web/src/components/live/feed-title.tsx`, `apps/web/src/components/live/feed-toaster.tsx`, `apps/web/src/components/live/feed-toast.ts`, `apps/web/src/components/live/kpi-strip.tsx`, `apps/web/src/components/live/kpi-model.ts`
- Modify: `apps/web/src/components/live/live-layout.tsx`, messages `feed`, `kpi`
- Test: `apps/web/src/components/live/feed-toast.test.ts`, `apps/web/src/components/live/kpi-model.test.ts`

**Interfaces:**
- Consumes: `FeedItem`, `toneOf`, `useToastStore`, `FEED_TOAST_MS`, `TONE_CLASS` (tugas 1); `useGeofences`, `materialUnitForCode`, `useFleets` (tugas 5); `useLiveStore` (`feed`, `kpi`, `select`, `selectedUnitId`); `formatWita`, `formatNumber`, `formatPercent`. Endpoint: event SSE `kpi` dan `kpi` di snapshot (`KpiShift`).
- Produces: `FEED_TOAST_KINDS = ["cycle", "zone"]`, `isFeedToastKind(kind)`, `freshFeedItems(feed: FeedItem[], seen: Set<string>): FeedItem[]`, `pruneSeen(seen: Set<string>, feed: FeedItem[]): Set<string>` (`SEEN_LIMIT = 400`), `progressRatio(actual: number, target: number): number`, `unitCounts(units: KpiShift["units"]): Array<[UnitStatus, number]>`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// feed-toast.test.ts
it('returns unseen items oldest first and remembers them', () => {
  const seen = new Set(['a'])
  expect(freshFeedItems([item('c'), item('b'), item('a')], seen).map((f) => f.id)).toEqual(['b', 'c'])
  expect([...seen].sort()).toEqual(['a', 'b', 'c'])
})
it('toasts only cycles and zones', () => {
  expect(isFeedToastKind('cycle')).toBe(true)
  expect(isFeedToastKind('zone')).toBe(true)
  expect(isFeedToastKind('alert')).toBe(false)
})
it('resets the seen set to the current feed above 400 ids', () => {
  const seen = new Set(Array.from({ length: 401 }, (_, i) => `x${i}`))
  expect([...pruneSeen(seen, [item('b')])]).toEqual(['b'])
})
// kpi-model.test.ts
it('caps the progress at 100% and survives a zero target', () => {
  expect(progressRatio(6840, 12500)).toBeCloseTo(0.5472)
  expect(progressRatio(13000, 12500)).toBe(1)
  expect(progressRatio(10, 0)).toBe(0)
})
it('counts maintenance as breakdown', () =>
  expect(
    unitCounts({ operating: 31, delay: 3, standby: 2, breakdown: 1, maintenance: 1, offline: 0 }),
  ).toEqual([
    ['operating', 31],
    ['delay', 3],
    ['standby', 2],
    ['breakdown', 2],
  ]))
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/components/live/feed-toast.test.ts apps/web/src/components/live/kpi-model.test.ts` Expected: FAIL, modul belum ada.

- [ ] **Step 3: Implementasi feed, toaster, KPI**

- `FeedTitle`: render judul per `kind` dengan kunci literal: `feed.cycle` "{unit} selesai ritase ke-{rit}" + detail payload `formatNumber(payload, 1)` + `materialUnitForCode(material)`, `feed.zoneEnter`/`feed.zoneExit` "{unit} masuk {zone}" / "{unit} keluar {zone}" dengan nama geofence dari `useGeofences` (pengganti regex `event-feed.tsx:61-63`), `feed.message` "Pesan dari {unit}" + isi, alert = `title` + `detail`.
- `EventFeed`: port `perspective-fms/apps/web/src/components/live/event-feed.tsx:173-236` (ikon per jenis `iconOf` 56-59, warna `toneOf`, jam `formatWita(ts, "time")`, klik -> `select(unitId)`, tombol ciutkan `aria-label={t("collapse")}` "Ciutkan kejadian terbaru", kosong = teks lama `event-feed.tsx:203-205`).
- `FeedToaster`: port `event-feed.tsx:69-124`: aktif cuma kalau feed diciutkan dan tidak ada unit dipilih; feed yang sudah ada saat mount masuk `seen`; tiap item baru yang `isFeedToastKind` -> `push({ position: "top-right", durationMs: FEED_TOAST_MS, tone: toneOf(...), time: formatWita(ts, "timeSec"), onOpen: () => { select(unitId); dismiss(id) } })`; `pruneSeen` saat lebih dari 400.
- `KpiStrip`: port `kpi-strip.tsx:1-107` (OB dan batubara aktual/target + progress, Ritase shift, unit operasi/delay/standby/breakdown dengan titik + label `sr-only`, PA/UA, Fuel ratio OB, Overspeed hari ini berwarna `sev-serious` kalau lebih dari 0; semua label ke messages termasuk "PA / UA", "Fuel ratio OB", "L/BCM"; tanpa KPI = teks tunggu `kpi-strip.tsx:39`). Lebar progress lewat `style` (strip cuma terisi setelah KPI datang di klien).

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/components/live` lalu `fnm exec --using=26.12.1 make check` Expected: PASS.

- [ ] **Step 5: Cek di browser**

Resep langkah 4, `/live`: feed terisi kejadian dengan ikon dan warna; ciutkan feed -> toast muncul di kanan atas di bawah pil "Kejadian terbaru", garis warna sesuai jenis (hijau ritase, merah area front, kuning area disposal, merah terlarang, oranye zona speed, abu-abu lain), jam sampai detik, hilang setelah 5 detik, tersusun tanpa menimpa, X menutup, klik membuka unit; pilih unit -> toast berhenti; strip KPI berubah tiap sekitar 10 detik tanpa lompatan layout (`tabular-nums`).

- [ ] **Step 6: Commit**

```bash
fnm exec --using=26.12.1 git add apps/web/src/components/live apps/web/messages
fnm exec --using=26.12.1 git commit -m "feat(live): add the event feed, event toasts and the KPI strip"
```

### Task 8: Suara, tombol suara, toast alert

**Files:**
- Create: `apps/web/src/lib/sound/sound.ts`, `apps/web/src/lib/sound/sound-patterns.ts`, `apps/web/src/components/shell/sound-toggle.tsx`, `apps/web/src/components/alerts/alert-toaster.tsx`, `apps/web/src/components/alerts/alert-toast.ts`
- Modify: file TopBar P4 (sisipkan `<SoundToggle />` sebelum lonceng alert, posisi `perspective-fms/apps/web/src/components/shell/topbar.tsx:146-165`), `apps/web/src/app/(control)/layout.tsx` (pasang `<AlertToaster />`), messages `sound`, `alertToast`
- Test: `apps/web/src/lib/sound/sound-patterns.test.ts`, `apps/web/src/components/alerts/alert-toast.test.ts`

**Interfaces:**
- Consumes: `useLiveStore` (`alerts`, `feed`, `muted`, `setMuted`, `select`), `siteNow()`, `useToastStore`, `ALERT_TOAST_MS` (tugas 1). Endpoint: event SSE `alert`, `message`.
- Produces: `type SoundKind = "breakdown" | "overspeed" | "message" | "order" | "warning"`, `type Tone = { freq: number; start: number; dur: number; gain: number; type: OscillatorType }`, `SOUND_PATTERNS: Record<SoundKind, Tone[]>`, `unlock(): Promise<boolean>`, `audioUnlocked(): boolean`, `onUnlockChange(listener: () => void): () => void`, `play(kind: SoundKind): void`, `alertToastPlan(alert: AlertLite, nowMs: number): AlertToastPlan | null` dengan `AlertToastPlan = { sticky: boolean; sound: SoundKind | null; tone: ToastTone }`, `ALERT_FRESH_MS = 180000`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// sound-patterns.test.ts (nilai dari lib/sound.ts:47-69 lama)
it('plays breakdown as 880/660 Hz three times', () => {
  expect(SOUND_PATTERNS.breakdown.map((t) => t.freq)).toEqual([880, 660, 880, 660, 880, 660])
  expect(SOUND_PATTERNS.breakdown.map((t) => t.start)).toEqual([0, 0.22, 0.5, 0.72, 1, 1.22])
})
it('beeps overspeed at 1 kHz', () =>
  expect(SOUND_PATTERNS.overspeed).toEqual([{ freq: 1000, start: 0, dur: 0.18, gain: 0.14, type: 'square' }]))
it('uses two soft tones for message and order', () => {
  expect(SOUND_PATTERNS.message).toEqual([
    { freq: 660, start: 0, dur: 0.12, gain: 0.08, type: 'sine' },
    { freq: 880, start: 0.14, dur: 0.16, gain: 0.08, type: 'sine' },
  ])
  expect(SOUND_PATTERNS.order).toEqual(SOUND_PATTERNS.message)
  expect(SOUND_PATTERNS.warning.map((t) => t.start)).toEqual([0, 0.25])
})
// alert-toast.test.ts
const NOW = Date.parse('2026-11-05T02:10:00.000Z')
const alert = (over: Partial<AlertLite>) =>
  ({
    id: 'a1',
    type: 'idle',
    severity: 'info',
    unitId: 'DT-101',
    title: 'x',
    message: null,
    locationLabel: null,
    status: 'open',
    createdAt: '2026-11-05T02:09:00.000Z',
    targetRoles: [],
    lat: null,
    lon: null,
    ...over,
  }) as AlertLite
it('keeps breakdown on screen with the breakdown sound', () =>
  expect(alertToastPlan(alert({ type: 'breakdown', severity: 'critical' }), NOW)).toEqual({
    sticky: true,
    sound: 'breakdown',
    tone: 'danger',
  }))
it('keeps a critical overspeed and a geofence violation, with the warning sound', () => {
  expect(alertToastPlan(alert({ type: 'overspeed', severity: 'critical' }), NOW)).toEqual({
    sticky: true,
    sound: 'warning',
    tone: 'danger',
  })
  expect(alertToastPlan(alert({ type: 'geofence_violation', severity: 'warning' }), NOW)).toEqual({
    sticky: true,
    sound: 'warning',
    tone: 'warn',
  })
})
it('lets a warning overspeed go after 8 s', () =>
  expect(alertToastPlan(alert({ type: 'overspeed', severity: 'warning' }), NOW)).toEqual({
    sticky: false,
    sound: 'warning',
    tone: 'warn',
  }))
it('plays nothing for an info alert', () =>
  expect(alertToastPlan(alert({}), NOW)).toEqual({ sticky: false, sound: null, tone: 'neutral' }))
it('ignores closed and old alerts', () => {
  expect(alertToastPlan(alert({ status: 'resolved' }), NOW)).toBeNull()
  expect(alertToastPlan(alert({ createdAt: '2026-11-05T02:06:59.000Z' }), NOW)).toBeNull()
})
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/lib/sound apps/web/src/components/alerts` Expected: FAIL, modul belum ada.

- [ ] **Step 3: Implementasi suara dan toast alert**

- `sound.ts`: port `perspective-fms/apps/web/src/lib/sound.ts:7-70` (AudioContext dibuat saat `unlock`, listener unlock, `play` membaca `SOUND_PATTERNS`, `tone(t: Tone)` satu parameter objek).
- `SoundToggle`: port `topbar.tsx:146-165` + commit `bd0f05a`: belum aktif -> tombol `t("enable")` "Aktifkan suara" (ikon `Volume2`) yang memanggil `unlock().then((ok) => ok && play("message"))` sebagai bunyi konfirmasi; sudah aktif -> tombol ikon bisu/nyala `aria-pressed={muted}`, label `t("mute")` "Bisukan suara alert" / `t("unmute")` "Nyalakan suara alert".
- `AlertToaster`: port `perspective-fms/apps/web/src/components/alerts/alert-toaster.tsx:22-73`: alert baru (`seen` per id) diolah `alertToastPlan(alert, siteNow().getTime())`; toast `bottom-right`, `durationMs` `null` kalau `sticky` atau `ALERT_TOAST_MS`; suara kalau tidak `muted`. Pesan operator diambil dari item feed `kind: "message"` (pengganti event `fms:message`, D20), segar kalau umurnya kurang dari `ALERT_FRESH_MS`, bunyi `message`. Aksi: alert `t("view")` "Lihat" dan pesan `t("viewUnit")` "Lihat unit" = `select(unitId)` lalu `router.push("/live")`; P7 mengganti ke `/alerts?id=` dan `/chat?c=unit:` (Asumsi).

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/lib/sound apps/web/src/components/alerts` lalu `fnm exec --using=26.12.1 make check` Expected: PASS.

- [ ] **Step 5: Cek di browser**

Resep langkah 4: bar atas menampilkan "Aktifkan suara"; klik -> bunyi pendek dua nada sekali, tombol berubah jadi ikon bisu; reload -> kembali "Aktifkan suara". Tunggu alert dari simulator (overspeed/idle) -> toast kanan bawah di atas strip KPI + bunyi; bisukan -> toast tanpa bunyi; toast breakdown/overspeed berat tetap sampai ditutup.

- [ ] **Step 6: Commit**

```bash
fnm exec --using=26.12.1 git add apps/web/src/lib/sound apps/web/src/components/shell apps/web/src/components/alerts "apps/web/src/app/(control)/layout.tsx" apps/web/messages
fnm exec --using=26.12.1 git commit -m "feat(live): add alert toasts and the sound toggle with a confirmation beep"
```

### Task 9: Tablet: halaman, pairing, login PIN, P2H

**Files:**
- Create: `apps/web/src/app/tablet/page.tsx`, `apps/web/src/components/tablet/tablet-app.tsx`, `apps/web/src/components/tablet/stage.ts`, `apps/web/src/components/tablet/device-storage.ts`, `apps/web/src/components/tablet/tablet-queries.ts`, `apps/web/src/components/tablet/types.ts`, `apps/web/src/components/tablet/pair-screen.tsx`, `apps/web/src/components/tablet/login-screen.tsx`, `apps/web/src/components/tablet/pin-pad.tsx`, `apps/web/src/components/tablet/login-error.ts`, `apps/web/src/components/tablet/p2h-screen.tsx`
- Modify: `apps/web/src/proxy.ts` hanya kalau `/tablet` belum publik di P4; messages `tablet` dan bagian `data` (8 nama item P2H dari `perspective-fms/apps/web/src/components/tablet/setup-screens.tsx:234-241` + EN dari `en.ts` lama)
- Test: `apps/web/src/components/tablet/stage.test.ts`, `apps/web/src/components/tablet/device-storage.test.ts`, `apps/web/src/components/tablet/login-error.test.ts`

**Interfaces:**
- Consumes: `apiClient()`, `unwrap()`, `ApiError`, `errorMessageKey`, `localizeData`, `LanguageSwitch`, `Wordmark`, `Button` size `touch` (P4); `unlock()` (tugas 8); `<ToastStack variant="tablet" />` (tugas 1). Endpoint: `GET /api/tablet/units`, `GET /api/tablet/roster?unit=`, `POST /api/tablet/login` `{ unitId, operatorId, pin }`, `POST /api/tablet/logout`, `GET /api/tablet/state` (`unit.id`, `shift.theme`, `p2hItems`), `POST /api/tablet/p2h` `{ items: Record<code, boolean> }`.
- Produces: `type TabletStage = "loading" | "pair" | "login" | "p2h" | "main" | "error"`, `loadingStage(input: { pairedUnit: string | null; state: { status: "pending" } | { status: "success"; unitId: string | null } | { status: "error"; httpStatus: number } }): TabletStage | "relogin"`, `readPairedUnit()`/`writePairedUnit(id: string | null)`, `readThemeOverride()`/`writeThemeOverride(theme: "light" | "dark" | null)`, `readDismissed()`/`writeDismissed(ids: string[])` (`DISMISSED_KEEP = 50`), `loginErrorMessage(error: { status: number; code?: string; retryAfterSeconds?: number }): { key: "wrongPin" } | { key: "locked"; minutes: number } | { key: "lockedNoTime" } | { key: "server"; code: string }`, alias `TabletState` = tipe respons 200 `paths["/api/tablet/state"]["get"]` dari `schema.gen.ts`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// stage.test.ts
it('asks for pairing first', () =>
  expect(loadingStage({ pairedUnit: null, state: { status: 'pending' } })).toBe('pair'))
it('opens the main screen for the paired unit', () =>
  expect(loadingStage({ pairedUnit: 'DT-305', state: { status: 'success', unitId: 'DT-305' } })).toBe('main'))
it('logs out a session of another unit', () =>
  expect(loadingStage({ pairedUnit: 'DT-305', state: { status: 'success', unitId: 'DT-101' } })).toBe(
    'relogin',
  ))
it('goes to login on 401 and shows an error otherwise', () => {
  expect(loadingStage({ pairedUnit: 'DT-305', state: { status: 'error', httpStatus: 401 } })).toBe('login')
  expect(loadingStage({ pairedUnit: 'DT-305', state: { status: 'error', httpStatus: 503 } })).toBe('error')
  expect(loadingStage({ pairedUnit: 'DT-305', state: { status: 'pending' } })).toBe('loading')
})
// device-storage.test.ts (storage palsu dari Map, dan storage yang selalu melempar)
it('remembers the paired unit and clears it', () => {
  const store = memoryStorage()
  writePairedUnit('DT-305', store)
  expect(readPairedUnit(store)).toBe('DT-305')
  writePairedUnit(null, store)
  expect(readPairedUnit(store)).toBeNull()
  expect(store.keys()).toEqual([])
})
it('keeps the last 50 dismissed broadcasts', () => {
  const store = memoryStorage()
  writeDismissed(
    Array.from({ length: 60 }, (_, i) => `b${i}`),
    store,
  )
  expect(readDismissed(store)).toHaveLength(50)
  expect(readDismissed(store)[0]).toBe('b10')
})
it('never throws when storage is blocked', () => {
  expect(readPairedUnit(throwingStorage())).toBeNull()
  expect(() => writePairedUnit('DT-305', throwingStorage())).not.toThrow()
  expect(readDismissed(throwingStorage())).toEqual([])
})
// login-error.test.ts
it('shows the wrong PIN text on 401', () =>
  expect(loginErrorMessage({ status: 401, code: 'INVALID_PIN' })).toEqual({ key: 'wrongPin' }))
it('shows the lock with whole minutes on 429', () => {
  expect(loginErrorMessage({ status: 429, retryAfterSeconds: 300 })).toEqual({ key: 'locked', minutes: 5 })
  expect(loginErrorMessage({ status: 429, retryAfterSeconds: 61 })).toEqual({ key: 'locked', minutes: 2 })
  expect(loginErrorMessage({ status: 429 })).toEqual({ key: 'lockedNoTime' })
})
it('passes other errors to the error messages', () =>
  expect(loginErrorMessage({ status: 503, code: 'UNAVAILABLE' })).toEqual({
    key: 'server',
    code: 'UNAVAILABLE',
  }))
```

Parameter storage di fungsi `device-storage.ts` opsional (default `localStorage` yang dibaca di dalam try/catch).

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/components/tablet` Expected: FAIL, modul belum ada.

- [ ] **Step 3: Implementasi halaman tablet sampai P2H**

- `page.tsx`: port `perspective-fms/apps/web/src/app/tablet/page.tsx:1-19` (judul `t("tablet.title")` "Tablet operator", viewport `width=device-width`, `initialScale 1`, `maximumScale 1`, `userScalable false`), render `<TabletApp />`. Manifest PWA tidak di-port di P5 (Asumsi).
- `TabletApp`: port `tablet-app.tsx:37-111` dan `243-308`: tahap dari `loadingStage` (`relogin` = `POST /api/tablet/logout` lalu `login`), pairing dan override tema lewat `device-storage`, `GET /api/tablet/state` aktif di tahap `loading`, `p2h`, `main` (`retry: false`), tahap `error` = `ErrorState` dengan coba lagi; pasang `<ToastStack variant="tablet" />`.
- Layar: port `setup-screens.tsx:15-317` lengkap dengan kelas `max-md:` (pairing 2 kolom di HP, 6 kolom `lg`; login dan keypad bertumpuk di HP; P2H 1 kolom di HP). Perubahan: item P2H dari `state.p2hItems` (D20, daftar lama `setup-screens.tsx:231-244` dihapus), label `localizeData(item.name)`; petunjuk "PIN demo: 1234" dihapus (Asumsi); tap angka pertama memanggil `unlock()`; PIN dikirim otomatis setelah `PIN_LENGTH = 4` angka (maks `PIN_MAX = 6`); error lewat `loginErrorMessage`: `tablet.login.wrongPin` = teks lama "PIN salah. Coba lagi, atau hubungi pengawas kalau lupa PIN." / "Wrong PIN. Try again, or contact a supervisor if you forgot it.", `tablet.login.locked` = "PIN dikunci sementara karena salah berulang. Coba lagi dalam {minutes} menit atau hubungi pengawas." / "PIN locked after repeated wrong attempts. Try again in {minutes} min or contact a supervisor.", `tablet.login.lockedNoTime` = "PIN dikunci sementara karena salah berulang. Tunggu sebentar lalu coba lagi, atau hubungi pengawas." / "PIN locked after repeated wrong attempts. Wait a moment and try again, or contact a supervisor.", `server` -> `t(errorMessageKey(code))`. `retryAfterSeconds` dibaca dari header `retry-after` respons 429.
- `/tablet` dan `/api/tablet/*` harus publik di gating `proxy.ts` P4 (prefix lama `perspective-fms/apps/web/src/proxy.ts`); tambahkan kalau belum.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/components/tablet` lalu `fnm exec --using=26.12.1 make check` Expected: PASS.

- [ ] **Step 5: Cek di browser**

Resep langkah 4, `/tablet` di 1280 x 800 lalu 390 x 844: pairing menampilkan 36 unit, pilih DT-305 -> login dengan roster crew shift ini (operator unit + cadangan); reload -> tetap di login DT-305; PIN 0000 -> pesan PIN salah, titik kosong lagi; PIN 1234 -> P2H 8 item; "Semua aman" lalu "Mulai kerja" -> tahap main; "Ganti unit" kembali ke pairing. Pesan kunci sementara: ulangi PIN salah memakai operator cadangan DT-210 (bukan unit e2e) sampai 429 dan pastikan sisa menit tampil. Tunggu sampai kunci lepas (sisa menit di pesan) sebelum `make e2e`, karena kunci bisa berlaku per IP.

- [ ] **Step 6: Commit**

```bash
fnm exec --using=26.12.1 git add apps/web/src/app/tablet apps/web/src/components/tablet apps/web/src/proxy.ts apps/web/messages
fnm exec --using=26.12.1 git commit -m "feat(tablet): pair a unit, log in with PIN and pass P2H"
```

### Task 10: Tablet: stream, layar utama, peta navigasi

**Files:**
- Create: `apps/web/src/components/tablet/tablet-store.ts`, `apps/web/src/components/tablet/tablet-events.ts`, `apps/web/src/components/tablet/use-tablet-stream.ts`, `apps/web/src/components/tablet/tablet-theme.ts`, `apps/web/src/components/tablet/route-progress.ts`, `apps/web/src/components/tablet/tablet-main.tsx`, `apps/web/src/components/tablet/tablet-header.tsx`, `apps/web/src/components/tablet/tablet-side-panel.tsx`, `apps/web/src/components/tablet/tablet-footer.tsx`, `apps/web/src/components/tablet/use-overspeed-beep.ts`, `apps/web/src/components/tablet/tablet-map.tsx`, `apps/web/src/components/tablet/use-tablet-map.ts`, `apps/web/src/lib/map/style/tablet-layers.json`, `apps/web/src/lib/map/tablet-style.ts`, `apps/web/src/lib/map/tablet-features.ts`
- Modify: `apps/web/src/components/tablet/tablet-app.tsx` (tahap `main`), `apps/web/package.json` (`@turf/turf@7.4.0`), messages `tablet`
- Test: `apps/web/src/components/tablet/tablet-events.test.ts`, `apps/web/src/components/tablet/tablet-theme.test.ts`, `apps/web/src/components/tablet/route-progress.test.ts`, `apps/web/src/lib/map/tablet-style.test.ts`, `apps/web/src/lib/map/tablet-features.test.ts`

**Interfaces:**
- Consumes: `connectStream(path, handlers, { probePath })`, `useLiveStore` (`units`, `applySnapshot`, `applyLite`, `setClock`), `siteNow()`, `displayPos`, `anyTrackMoving`, `loadMaplibre()`, `readThemeColors()` (P4); `buildStyle`, `resolveTokens`, `UNITS_MAXZOOM_TABLET`, `registerImages`, `iconId`, `isIconKind` (tugas 2, 3); `play` (tugas 8); `TabletState`, `device-storage` (tugas 9). Endpoint: `GET /api/tablet/state`, `GET /api/tablet/geofences`, `GET /api/tablet/units` (`icon`), SSE `GET /api/tablet/stream` (`snapshot`, `units`, `clock`, `message`, `order`, `order_updated`, `breakdown_updated`, `cycle`, `zone`).
- Produces: `useTabletStore` (`connected`, `rit`, `messages`, `broadcasts`, `breakdown`, `zone: { id: string; seq: number } | null`, `zones`, `orders`, `overlay: null | "status" | "breakdown" | "chat" | "menu"`, `setOverlay`), `applyTabletEvent(state: TabletLive, event: TabletEvent, ctx: { unitId: string }): { state: TabletLive; effects: TabletEffect[] }` dengan `type TabletEffect = "refetch" | "sound:order" | "sound:message" | "sound:warning"`, `tabletTheme(override: "light" | "dark" | null, shiftTheme: "light" | "dark" | undefined): "light" | "dark"`, `remainingMeters(route: LineString, position: { lon: number; lat: number }): number | null`, `etaMinutes(meters: number, speedKmh: number): number` (`MIN_ETA_SPEED_KMH = 15`), `TABLET_KEEP_LAYERS`, `tabletStyle(meta: SiteMetaLite, colors: ThemeColors, theme: MapTheme): StyleSpecification`, `tabletUnitFeatures(input: { units; positionOf; ownId: string; kindOf: Record<string, string> }): Feature[]`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// tablet-events.test.ts (ctx = { unitId: "DT-305" })
it("applies read receipts to own messages", ...)                 // message { kind: "read", ids: ["m1"], readAt } -> m1.readAt diisi, effects []
it("shows a broadcast with the order sound", ...)                // conversationId "broadcast:all" -> broadcasts + ["sound:order"]
it("adds a dispatcher message once with the message sound", ...) // dua kali id sama -> satu pesan, effects ["sound:message"]
it("takes a sent order for its own unit only", ...)              // unitId "DT-305", status "sent" -> orders + ["sound:order"]; unit lain -> tidak berubah
it("drops an acknowledged order and refetches", ...)             // order_updated { id, status: "acknowledged" } -> orders tanpa id itu, ["refetch"]
it("refetches on breakdown updates", ...)                        // breakdown_updated -> ["refetch"]
it("counts own valid cycles", ...)                               // cycle { unitId: "DT-305", rit: 4, status: "valid" } -> rit 4; status "suspect" -> tetap
it("banners own zone entries and warns in restricted areas", () => {
  const s = { ...base, zones: { "GF-RZ-1": { name: "Area peledakan", type: "restricted", limit: null }, "GF-LD-1": { name: "Area Front EX-01", type: "loading", limit: 10 } } };
  const r = applyTabletEvent(s, ev("zone", { unitId: "DT-305", geofenceId: "GF-RZ-1", kind: "enter", ts: TS }), CTX);
  expect(r.state.zone).toEqual({ id: "GF-RZ-1", seq: 1 });
  expect(r.effects).toEqual(["sound:warning"]);
  expect(applyTabletEvent(s, ev("zone", { unitId: "DT-305", geofenceId: "GF-LD-1", kind: "enter", ts: TS }), CTX).effects).toEqual([]);
  expect(applyTabletEvent(s, ev("zone", { unitId: "DT-305", geofenceId: "GF-LD-1", kind: "exit", ts: TS }), CTX).state.zone).toBeNull();
});
// tablet-theme.test.ts
it("follows the shift unless overridden", () => {
  expect(tabletTheme(null, "dark")).toBe("dark");
  expect(tabletTheme("light", "dark")).toBe("light");
  expect(tabletTheme(null, undefined)).toBe("light");
});
// route-progress.test.ts (garis lurus timur, kira-kira 1.112 m)
const ROUTE = { type: "LineString", coordinates: [[116.85, -0.62], [116.86, -0.62]] } as LineString;
it("measures what is left of the route", () => expect(remainingMeters(ROUTE, { lon: 116.85, lat: -0.62 })).toBeCloseTo(1112, -1));
it("assumes at least 15 km/h for the ETA", () => { expect(etaMinutes(1000, 0)).toBeCloseTo(4); expect(etaMinutes(1000, 30)).toBeCloseTo(2); });
// tablet-style.test.ts
it("keeps the tablet layers and adds the route on top", () =>
  expect(tabletStyle(META, COLORS, "light").layers.map((l) => l.id)).toEqual(["background", "basemap", "contour-index", "layout-fill", "bench-crest", "dump-crest",
    "boundary", "gf-fill", "gf-restricted-hatch", "gf-line", "gf-line-dashed", "road-casing", "road-fill", "road-sign", "zone-sign", "km-post", "place-label",
    "route-casing", "route", "route-end", "units"]));
it("uses the light 1x basemap and units maxzoom 15", () => {
  const s = tabletStyle(META, COLORS, "light");
  expect(s.sources.basemap).toMatchObject({ url: "/map/basemap-light.webp" });
  expect(s.sources.units).toMatchObject({ maxzoom: 15 });
});
// tablet-features.test.ts
it("colors the own unit by status and the others grey", () => {
  const f = tabletUnitFeatures({ units: { "DT-305": u("DT-305", "operating", true), "DT-101": u("DT-101", "delay", false) }, positionOf: pos, ownId: "DT-305", kindOf: { "DT-305": "dump_truck_onroad", "DT-101": "dump_truck_large" } });
  expect(f.map((x) => x.properties)).toEqual([{ me: true, hdg: 90, icon: "u-dump_truck_onroad-operating-l" }, { me: false, hdg: 90, icon: "u-dump_truck_large-standby-e" }]);
});
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/components/tablet apps/web/src/lib/map/tablet-style.test.ts apps/web/src/lib/map/tablet-features.test.ts` Expected: FAIL, modul baru belum ada.

- [ ] **Step 3: Implementasi layar utama tablet**

- `useTabletStream`: port `perspective-fms/apps/web/src/components/tablet/tablet-app.tsx:113-241` di atas `connectStream("/api/tablet/stream", handlers, { probePath: "/api/tablet/state" })`: snapshot -> `applySnapshot`, `units` -> `applyLite`, `clock` -> `setClock`, sisanya `applyTabletEvent` lalu jalankan efek (`refetch` state, `play(...)`); `onStatus("live")` -> `connected: true`, status lain -> `false`, `"unauthorized"` -> tahap `login`. Isi awal store dari state: port `tablet-app.tsx:80-99`.
- Tema: `tabletTheme(readThemeOverride(), state.shift.theme)`; effect memasang `html[data-theme]` + `html[data-surface="tablet"]` dan mengembalikan `dark` saat keluar (port `tablet-app.tsx:101-111`).
- `TabletMain` dipecah: header (port `tablet-main.tsx:160-179`; jam di komponen `TabletClock` sendiri yang render ulang tiap 1 detik, dulu seluruh layar utama ikut render ulang tiap detik), panel samping (`tablet-main.tsx:205-260`: rambu batas dengan kelas token `border-sign-rim bg-sign-face text-sign-ink`, bukan prop `style`; tambah pemetaan `--color-sign-*` di `@theme` P4 kalau belum ada; speed `text-speed`/`max-md:text-hero`; tujuan + jarak + ETA dari `remainingMeters`/`etaMinutes` (port `tablet-main.tsx:103-134`); ritase/target; status + aktivitas + lokasi), footer (`tablet-main.tsx:264-285`), bingkai overspeed merah 10 px + speed berkedip + bip `overspeed` tiap `OVERSPEED_BEEP_MS = 600` (`tablet-main.tsx:140-158`). Selector store per nilai; unit sendiri = `useLiveStore((s) => s.units[unitId])`.
- Peta (12 Nov): pencet unit lain = ikon berwarna status + kamera ikut unit itu + `other-unit-card.tsx` + tombol Kembali ke unit saya; ikut di-port.
- Peta: port `tablet-map.tsx:58-231`: `tabletStyle` = `buildStyle(meta, colors, { theme, hiDpi: false, unitsMaxzoom: UNITS_MAXZOOM_TABLET })` disaring `TABLET_KEEP_LAYERS` (`tablet-map.tsx:28-46`) + source `route` + `tablet-layers.json` (route casing 14 px, route 8 px `@accent`, titik akhir, layer `units` dengan ukuran ikon 1,15 untuk unit sendiri dan 0,7 lainnya; `tablet-map.tsx:78-119`). Source `units` tetap `maxzoom` 15 (kode lama tidak sengaja menggantinya tanpa `maxzoom`, Asumsi). Jenis ikon dari `GET /api/tablet/units` field `icon` dan `state.unit.icon`, bukan awalan kode (`iconKindFor` `tablet-map.tsx:12-23` dihapus, D20); tanpa `icon` = `light_vehicle`. Kamera course-up (bearing dihaluskan `BEARING_EASE = 0.15` per frame) atau north-up, padding atas 35% tinggi; frame dilewati kalau tidak ada yang bergerak, versi sama, dan kamera tidak berbelok; `pixelRatio` `Math.min(devicePixelRatio, 1.5)`.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/components/tablet apps/web/src/lib/map` lalu `fnm exec --using=26.12.1 make check` Expected: PASS.

- [ ] **Step 5: Cek di browser**

Resep langkah 4, `/tablet` 1280 x 800 dengan DT-305: header (unit, operator, shift, jam berjalan, "Sinyal ok", Menu), peta course-up berputar halus, tombol "Utara di atas", unit lain abu-abu, rambu tepi merah, speed besar, ritase/target, status; tema siang terang dan malam gelap (ink redup). HP 390 x 844: peta di atas, panel di bawah, tanpa scroll horizontal. Sheet Menu (dan Keluar) baru ada di tugas 11; sesi DT-305 boleh dibiarkan, login berikutnya menutupnya. Garis rute dicek di tugas 11.

- [ ] **Step 6: Commit**

```bash
fnm exec --using=26.12.1 git add apps/web/src/components/tablet apps/web/src/lib/map apps/web/package.json pnpm-lock.yaml apps/web/messages apps/web/src/app/globals.css
fnm exec --using=26.12.1 git commit -m "feat(tablet): add the live main screen and the navigation map"
```

### Task 11: Tablet: sheet status, breakdown, chat, menu, kartu perintah, banner

**Files:**
- Create: `apps/web/src/components/tablet/sheet.tsx`, `apps/web/src/components/tablet/status-sheet.tsx`, `apps/web/src/components/tablet/status-options.ts`, `apps/web/src/components/tablet/breakdown-sheet.tsx`, `apps/web/src/components/tablet/breakdown-steps.ts`, `apps/web/src/components/tablet/chat-sheet.tsx`, `apps/web/src/components/tablet/chat-rules.ts`, `apps/web/src/components/tablet/menu-sheet.tsx`, `apps/web/src/components/tablet/order-card.tsx`, `apps/web/src/components/tablet/banners.tsx`, `apps/web/src/components/tablet/banner-rules.ts`, `apps/web/src/lib/orders/order-text.ts`
- Modify: `apps/web/src/components/tablet/tablet-main.tsx` (pasang sheet, kartu, banner), messages `tablet`
- Test: `apps/web/src/components/tablet/status-options.test.ts`, `apps/web/src/components/tablet/breakdown-steps.test.ts`, `apps/web/src/components/tablet/chat-rules.test.ts`, `apps/web/src/components/tablet/banner-rules.test.ts`, `apps/web/src/lib/orders/order-text.test.ts`

**Interfaces:**
- Consumes: `useTabletStore`, `TabletState` (tugas 9, 10); `useToastStore`, `FEEDBACK_TOAST_MS` (tugas 1); `readDismissed`/`writeDismissed`; `LanguageSwitch`, `Button` (P4); `systemClock` (`@fe-fms/core`). Endpoint: `POST /api/tablet/status` `{ status, reasonCode }`, `POST /api/tablet/breakdown` `{ categoryCode, note? }`, `POST /api/tablet/messages` `{ body, quickCode }`, `POST /api/tablet/messages/read`, `POST /api/tablet/orders/{id}/ack`, `POST /api/tablet/logout`.
- Produces: `orderMessage(order: { kind: string; fleetId: string | null; note?: string | null; target?: { label?: string } | null }, loaderOf: (fleetId: string) => string): { key: OrderMessageKey; values?: Record<string, string> }` (dipakai papan dispatch P7), `statusOptions(codes: DelayCode[]): { standby: DelayCode[]; delay: DelayCode[] }`, `BREAKDOWN_STEPS`, `breakdownStepIndex(status: string): number`, `isActiveBreakdown(b: { status: string } | null): boolean`, `canTypeFreeText(speedKmh: number, blockOverKmh: number): boolean`, `unreadFromDispatcher(messages: TabletMessage[]): number`, `pendingBroadcast(broadcasts: TabletMessage[], dismissed: string[]): TabletMessage | undefined`, `ZONE_BANNER_MS = 6000`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// order-text.test.ts (teks lama perspective-fms/apps/web/src/lib/orders.ts:29-53)
const loader = () => 'EX-02'
it.each([
  [
    { kind: 'assign_fleet', fleetId: 'F2' },
    { key: 'assignFleet', values: { loader: 'EX-02' } },
  ],
  [{ kind: 'assign_fleet', fleetId: null }, { key: 'assignFleetPark' }],
  [
    { kind: 'standby', fleetId: null, target: { label: 'Parkir Utara' } },
    { key: 'standbyAt', values: { label: 'Parkir Utara' } },
  ],
  [{ kind: 'standby', fleetId: null }, { key: 'standby' }],
  [{ kind: 'resume', fleetId: null }, { key: 'resume' }],
  [{ kind: 'go_to_workshop', fleetId: null }, { key: 'goToWorkshop' }],
  [{ kind: 'refuel', fleetId: null }, { key: 'refuel' }],
  [
    { kind: 'follow_route', fleetId: null, target: { label: 'Rute baru 1' } },
    { key: 'followRoute', values: { label: 'Rute baru 1' } },
  ],
  [{ kind: 'follow_route', fleetId: null }, { key: 'followRouteDefault' }],
  [
    { kind: 'go_to', fleetId: null, target: { label: 'KM 5' } },
    { key: 'goTo', values: { label: 'KM 5' } },
  ],
  [{ kind: 'go_to', fleetId: null }, { key: 'goToMarked' }],
  [
    { kind: 'other', fleetId: null, note: 'Cek ban' },
    { key: 'note', values: { note: 'Cek ban' } },
  ],
  [{ kind: 'other', fleetId: null }, { key: 'generic' }],
])('order text %#', (order, expected) => expect(orderMessage(order, loader)).toEqual(expected))
// status-options.test.ts
it('groups the operator codes by category and drops maintenance', () =>
  expect(
    statusOptions([
      code('S01', 'standby'),
      code('D03', 'delay'),
      code('M01', 'maintenance'),
      code('S03', 'standby'),
    ]),
  ).toEqual({ standby: [code('S01', 'standby'), code('S03', 'standby')], delay: [code('D03', 'delay')] }))
// breakdown-steps.test.ts
it('follows the report steps', () => {
  expect(BREAKDOWN_STEPS).toEqual([
    'reported',
    'acknowledged',
    'mechanic_dispatched',
    'in_repair',
    'resolved',
  ])
  expect(breakdownStepIndex('mechanic_dispatched')).toBe(2)
  expect(isActiveBreakdown({ status: 'resolved' })).toBe(false)
  expect(isActiveBreakdown({ status: 'in_repair' })).toBe(true)
})
// chat-rules.test.ts
it('blocks free text above the speed limit for chat', () => {
  expect(canTypeFreeText(6, 5)).toBe(false)
  expect(canTypeFreeText(5, 5)).toBe(true)
})
it('counts unread dispatcher messages', () =>
  expect(unreadFromDispatcher([msg('dispatcher', null), msg('dispatcher', TS), msg('operator', null)])).toBe(
    1,
  ))
// banner-rules.test.ts
it('shows the newest broadcast that was not dismissed', () => {
  expect(pendingBroadcast([bc('b1'), bc('b2')], ['b2'])?.id).toBe('b1')
  expect(pendingBroadcast([bc('b1')], ['b1'])).toBeUndefined()
})
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/components/tablet apps/web/src/lib/orders` Expected: FAIL, modul baru belum ada.

- [ ] **Step 3: Implementasi sheet, kartu perintah, banner**

Port `perspective-fms/apps/web/src/components/tablet/tablet-main.tsx:319-712` per komponen, kelas `max-md:` ikut:
- `Sheet` (319-344): `fixed inset-0 bg-bg` padat, `role="dialog"`, tombol Tutup `size="touch"`.
- `StatusSheet` (346-413): Operasi besar; Standby dan Delay dari `statusOptions(state.delayCodes)` (daftar kode hard-code `tablet-main.tsx:64`, `376`, `395` dihapus, D20); label `localizeData(name)`; sukses -> toast `t("status.sent", { label })` "Status: {label}" `FEEDBACK_TOAST_MS`, gagal -> toast error dari `errorMessageKey`.
- Lembar Laporan Event (`EventReportSheet` + `BreakdownReport`, logika di `event-report.ts`, sejak 11 Nov): satu kolom (Status sekarang, Lanjut operasi, cari, Standby, Delay, Idle, Breakdown paling bawah; 12 Nov), alasan 4 per baris di tablet mendatar, tombol footer tanpa chip status; breakdown cuma teks bebas, dikirim `B09` (grid kategori + `CAT_ICON` sudah dihapus); urutan alasan `pinned` lalu `uses`; layar `repaired` setelah perbaikan selesai; laporan aktif = langkah `BREAKDOWN_STEPS` dengan nama mekanik di langkah 3; kirim dengan header `idempotency-key` kalau kontrak mensyaratkan.
- `ChatSheet` (503-603): pesan + pesan cepat; ketik bebas cuma kalau `canTypeFreeText(me.spd, state.rules.chatBlockOverKmh)`; buka sheet dengan pesan dispatcher belum dibaca -> `POST /api/tablet/messages/read` lalu `readAt = systemClock.now().toISOString()`; kirim dengan `idempotency-key` kalau disyaratkan.
- `MenuSheet` (292-313): bahasa, tema siang/malam (`writeThemeOverride`), Layar penuh (`document.documentElement.requestFullscreen()` dengan catch kosong), Keluar (`POST /api/tablet/logout`, tahap `login`).
- `OrderCard` (605-646): pesanan pertama, teks dari kunci `order.<key>` hasil `orderMessage` (switch dengan kunci literal supaya tes messages template ikut mengecek) dengan `loaderOf = (f) => state.loaders[f] ?? f`; Terima -> `POST /api/tablet/orders/{id}/ack` (`idempotency-key` kalau disyaratkan) -> hapus kartu, toast `t("order.accepted")`, refetch state (rute perintah).
- `Banners` (648-712): broadcast `pendingBroadcast` sampai "Mengerti" (`writeDismissed`, 50 terakhir), banner zona `ZONE_BANNER_MS` dari `zone.seq` (terlarang merah, lainnya garis delay, nama + batas).

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/components/tablet apps/web/src/lib/orders` lalu `fnm exec --using=26.12.1 make check` Expected: PASS.

- [ ] **Step 5: Cek di browser**

Resep langkah 4, control room `/live` di tab lain:
1. Tablet DT-305 (1280 x 800 lalu 390 x 844): Status -> sheet padat, pilih Standby "Hujan" -> toast "Status: Hujan", tombol bawah "Status: Standby", di control room DT-305 Standby + "S01 Hujan" kurang dari 2 detik. Chat pesan cepat -> feed control room "Pesan dari DT-305" + toast. Menu: bahasa, tema, layar penuh, Keluar.
2. Tablet DT-101 (fleet F1): pairing, PIN, P2H -> garis rute haul/return tebal + titik akhir, "Menuju ..." dengan jarak dan menit. Menu -> Keluar supaya DT-101 kembali ke simulator.
3. Tablet DT-213 (bukan unit e2e: breakdown terbuka membuat unit itu menolak ganti status): Laporan Event, tulis "ban bocor" di kotak Breakdown -> toast + langkah laporan, control room dapat toast alert breakdown dengan bunyi. Catat id breakdown-nya di `docs/PROGRESS.md` (diselesaikan lewat modul breakdown P6/P7), lalu Keluar.
   Kartu perintah dan rute perintah baru bisa dicek setelah modul dispatch P6 terbit (`POST /api/dispatch/orders`); sampai itu cukup tes `order-text` dan tes reducer tugas 10, catat di `docs/TODO.md`.

- [ ] **Step 6: Commit**

```bash
fnm exec --using=26.12.1 git add apps/web/src/components/tablet apps/web/src/lib/orders apps/web/messages docs/TODO.md
fnm exec --using=26.12.1 git commit -m "feat(tablet): add status, breakdown, chat and menu sheets with order cards"
```

### Task 12: E2E: relay, Peta Live, tablet, HP

**Files:**
- Create: `e2e/support/ports.ts`, `e2e/support/be-relay.ts`, `e2e/support/fms.ts`, `e2e/live.spec.ts`, `e2e/tablet.spec.ts`, `e2e/tablet-phone.spec.ts`
- Modify: `playwright.config.ts` (milik proyek, tidak ada di `.template-owned`), `README.md` (bagian "E2E melawan be-fms")

**Interfaces:**
- Consumes: resep jalan lokal langkah 1 sampai 3 (api 4001); semua halaman tugas 5 sampai 11; login P4; `test`, `expect` dari `e2e/fixtures.ts`; `TEXT` dari `e2e/i18n.ts`.
- Produces (dipakai P8 untuk 11 skenario):
  - `e2e/support/ports.ts`: `RELAY_DATA_OFFSET = 2`, `RELAY_CONTROL_OFFSET = 3` (port relay = `E2E_WEB_PORT` + offset, jadi 3103 dan 3104), `DEFAULT_E2E_BE_URL = "http://127.0.0.1:4001"`
  - relay: `node e2e/support/be-relay.ts --listen <port> --control <port> --target <url>`; kontrol `GET /health` 200, `POST /down` 204 (putus semua soket, tolak koneksi baru), `POST /up` 204
  - `e2e/support/fms.ts`: `DEMO_PASSWORD = "demo1234"`, `DEMO_PIN = "1234"`, `TABLET_UNIT = "DT-305"`, `PHONE_UNIT = "DT-306"`, `FMS_TEST_TIMEOUT_MS = 180_000`, `loginControlRoom(page, username = "dispatcher")`, `pairTablet(page, unitId)`, `loginTablet(page, pin = DEMO_PIN)`, `passP2h(page)`, `logoutTablet(page)`, `relayDown(request, baseURL)`, `relayUp(request, baseURL)`, `expectNoHorizontalScroll(page)`, `statusButtonName(status: string)` (isi `tablet.footer.status`), `STATUS_BUTTON` (RegExp awalan teks itu sampai `{status}`), `CONNECTION_LIVE`, `CONNECTION_LOST` (tugas 13)

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// e2e/live.spec.ts
test.describe.configure({ timeout: FMS_TEST_TIMEOUT_MS })
test('live map shows 38 moving units and an event toast that opens the unit', async ({ page }) => {
  await loginControlRoom(page)
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible()
  const fleet = page.getByRole('region', { name: TEXT.live.fleet.title })
  await expect(fleet.getByText(TEXT.live.fleet.count.replace('{count}', '38'))).toBeVisible({
    timeout: 120_000,
  })
  const speeds = async () => (await fleet.getByText(/km\/jam/).allTextContents()).join('|')
  const first = await speeds()
  await expect.poll(speeds, { timeout: 30_000 }).not.toBe(first)
  await expect(page.getByText(/\/ target/).first()).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: TEXT.live.feed.collapse }).click()
  const toast = page
    .getByRole('region', { name: TEXT.toast.region })
    .getByRole('button', { name: /^[A-Z]{2}-\d{2,3}\b/ })
    .first()
  await expect(toast).toBeVisible({ timeout: 120_000 })
  const unitId = /^[A-Z]{2}-\d{2,3}/.exec(await toast.innerText())?.[0] ?? ''
  await toast.click()
  await expect(
    page.getByRole('region', { name: TEXT.live.detail.region.replace('{unit}', unitId) }),
  ).toBeVisible()
})

// e2e/tablet.spec.ts
test.use({ viewport: { width: 1280, height: 800 } })
test.describe.configure({ timeout: FMS_TEST_TIMEOUT_MS })
test('tablet pairing survives a reload, PIN and P2H open the map, and the status reaches the control room', async ({
  page,
}) => {
  await pairTablet(page, TABLET_UNIT)
  await page.reload()
  await expect(page.getByText(TEXT.tablet.login.title)).toBeVisible()
  await loginTablet(page)
  await passP2h(page)
  await expect(page.getByText(TEXT.tablet.signal.ok)).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible()
  await page.getByRole('button', { name: STATUS_BUTTON }).click()
  await page.getByRole('button', { name: 'Hujan', exact: true }).click()
  await expect(page.getByRole('button', { name: statusButtonName(TEXT.status.standby) })).toBeVisible({
    timeout: 15_000,
  })
  await loginControlRoom(page)
  await page.getByLabel(TEXT.live.fleet.search).fill(TABLET_UNIT)
  await page
    .getByRole('button', { name: new RegExp(TABLET_UNIT) })
    .first()
    .click()
  const detail = page.getByRole('region', { name: TEXT.live.detail.region.replace('{unit}', TABLET_UNIT) })
  await expect(detail.getByText(TEXT.status.standby)).toBeVisible({ timeout: 15_000 })
  await expect(detail.getByText(/S01/)).toBeVisible()
  await page.goto('/tablet')
  await logoutTablet(page)
})
test.describe('with the wrong PIN', () => {
  test.use({ allowedConsoleErrors: /status of 401/ })
  test('a wrong PIN shows the PIN message and clears the dots', async ({ page }) => {
    await pairTablet(page, TABLET_UNIT)
    await loginTablet(page, '0000')
    await expect(page.getByText(TEXT.tablet.login.wrongPin)).toBeVisible()
  })
})

// e2e/tablet-phone.spec.ts
for (const phone of [
  { name: 'iPhone 14', width: 390, height: 844 },
  { name: 'iPhone 15', width: 393, height: 852 },
]) {
  test.describe(phone.name, () => {
    test.use({ viewport: { width: phone.width, height: phone.height }, deviceScaleFactor: 3 })
    test.describe.configure({ timeout: FMS_TEST_TIMEOUT_MS })
    test('tablet screens fit the phone', async ({ page }) => {
      await pairTablet(page, PHONE_UNIT)
      await expectNoHorizontalScroll(page)
      await loginTablet(page)
      await passP2h(page)
      await expectNoHorizontalScroll(page)
      for (const name of [STATUS_BUTTON, TEXT.tablet.footer.breakdown, TEXT.tablet.footer.chat]) {
        const box = await page.getByRole('button', { name }).boundingBox()
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(64)
        expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(phone.height)
      }
      await expect(page.getByText(TEXT.tablet.side.kmh, { exact: true }).first()).toBeInViewport()
      await page.getByRole('button', { name: TEXT.tablet.header.menu }).click()
      await expectNoHorizontalScroll(page)
      await logoutTablet(page)
    })
  })
}
```

Kunci `TEXT.*` di atas = kunci yang dibuat tugas 5 sampai 11 (`live.fleet.title` "Armada", `live.fleet.count` "{count} unit", `live.fleet.search` "Cari unit", `live.feed.collapse`, `live.detail.region` "Detail {unit}", `tablet.footer.status` "Status: {status}", `tablet.footer.breakdown`, `tablet.footer.chat`, `tablet.side.kmh` "km/jam", `tablet.header.menu` "Menu"); sesuaikan kalau nama kuncinya beda, tipe `TEXT` menolak kunci yang tidak ada.

- [ ] **Step 2: Jalankan, pastikan gagal**

Resep jalan lokal langkah 1 sampai 3, matikan dev server port 3101. Run: `fnm exec --using=26.12.1 make e2e` Expected: FAIL, `e2e/support/fms.ts` dan relay belum ada (typecheck/impor spec gagal).

- [ ] **Step 3: Implementasi relay, helper, config**

- `be-relay.ts` (Node 26 menjalankan `.ts` langsung, cuma sintaks yang bisa di-strip): parse `--listen`, `--control`, `--target` dari `process.argv`; saat start `fetch(<target>/api/health)`, bukan 200 -> tulis `be-fms is not reachable at <target>: start it with the local run recipe in docs/migration/P5-fe-live-tablet.md` ke `process.stderr` lalu `process.exit(1)` (template melarang `console` dan `process.env`); server data `node:net` yang menyambung tiap koneksi ke target dan menyimpan soketnya; `POST /down` = `down = true` + `destroy()` semua soket, koneksi baru langsung di-destroy; `POST /up` = `down = false`.
- `fms.ts`: helper di Produces. `loginControlRoom` memakai label dan tombol login P4 lewat `TEXT`, lalu `expect(page).toHaveURL(/\/live/)`. `pairTablet` buka `/tablet`, klik tombol unit. `loginTablet` klik operator pertama (`button[aria-pressed]` berisi teks `tablet.login.rosterOperator`), tekan digit PIN satu per satu. `passP2h` klik "Semua aman" lalu "Mulai kerja". `logoutTablet` Menu -> Keluar -> tunggu `tablet.login.title`. `relayDown`/`relayUp` = `request.post("http://127.0.0.1:<port web + RELAY_CONTROL_OFFSET>/down" | "/up")`, port web dari `baseURL`. `expectNoHorizontalScroll` = `document.documentElement.scrollWidth <= window.innerWidth`.
- `playwright.config.ts`:
  - baris env yang ada jadi `const { E2E_WEB_PORT, E2E_BE_URL = DEFAULT_E2E_BE_URL } = process.env;` dengan alasan disable diperbarui ("make e2e passes the ports and the be-fms URL; the app's own config never reads them");
  - `workers: 1` (semua spec memakai satu backend live yang sama);
  - `BE_API_URL: http://127.0.0.1:<webPort + RELAY_DATA_OFFSET>` di `env` kedua webServer web; kalau P4 menambah kunci origin web di `packages/core/src/config/project-schema.ts`, isi dengan origin server itu;
  - webServer pertama = relay (`command` di atas dengan `--target ${E2E_BE_URL}`, `url` `http://127.0.0.1:<control>/health`, `reuseExistingServer: false`, `timeout: 30_000`);
  - `launchOptions.args` WebGL: macOS `["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]` (dari config repo lama), lainnya `["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]`, dipilih dari `process.platform`;
  - project `desktop`: `testIgnore: [/tablet-phone\.spec\.ts/, /be-outage\.spec\.ts/]`; project `mobile`: `testIgnore: [/live\.spec\.ts/, /tablet\.spec\.ts/, /be-outage\.spec\.ts/]` (control room bukan layar HP; spec template tetap jalan di dua project).
- `README.md`: bagian "E2E melawan be-fms" berisi resep jalan lokal langkah 1 sampai 3, `fnm exec --using=26.12.1 make e2e`, `E2E_BE_URL` untuk api lain, dan alasan api kedua di port 4001.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 make e2e` Expected: PASS untuk project `desktop` (spec template + `live` + `tablet`) dan `mobile` (spec template + `tablet-phone`). Lalu `fnm exec --using=26.12.1 make check` Expected: PASS.

- [ ] **Step 5: Commit**

```bash
fnm exec --using=26.12.1 git add e2e playwright.config.ts README.md
fnm exec --using=26.12.1 git commit -m "test(e2e): cover the live map and the tablet flow against be-fms"
```

### Task 13: E2E: restart `be-fms`, sesi kedaluwarsa, sinyal tablet

**Files:**
- Create: `e2e/be-outage.spec.ts`; `apps/web/src/lib/live/sse.test.ts` (atau tambah kasus ke tes `sse` P4 yang sudah ada)
- Modify: `playwright.config.ts` (project `be-outage`); `apps/web/src/lib/live/sse.ts` (P4) hanya kalau tes Step 1 gagal; route proxy P4 `apps/web/src/app/api/[...path]/route.ts` hanya kalau e2e menunjukkan `ERR_INCOMPLETE_CHUNKED_ENCODING`

**Interfaces:**
- Consumes: relay dan helper (tugas 12); `connectStream` (P4); connector control room P4 (redirect `unauthorized` ke `/login?next=`). Endpoint: SSE `GET /api/stream`, `GET /api/tablet/stream`, probe `GET /api/auth/me` dan `GET /api/tablet/state`.
- Produces: perilaku `connectStream` yang diandalkan P7/P8: setiap error stream -> `EventSource.close()`, probe `probePath` dengan backoff 1000, 2000, 5000, lalu 10000 ms seterusnya (konstanta objek `RECONNECT_DELAY_MS = { first: 1000, second: 2000, third: 5000, max: 10000 }`, bukan array angka yang ditolak `no-magic-numbers`), 2xx -> buka EventSource baru, 401 -> `onStatus("unauthorized")` tanpa reconnect, lainnya -> probe berikutnya. Browser tidak pernah membuka EventSource yang dijawab non-200 (Chromium membatalkannya dengan `net::ERR_ABORTED` dan page guard template gagal).

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// apps/web/src/lib/live/sse.test.ts (vi.useFakeTimers, vi.stubGlobal EventSource palsu dan fetch palsu)
it("closes the stream on error and probes before reconnecting", async () => {
  connectStream("/api/stream", handlers, { probePath: "/api/auth/me" });
  FakeEventSource.last.fail();
  expect(FakeEventSource.last.closed).toBe(true);
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
  await vi.advanceTimersByTimeAsync(1000);
  expect(fetchMock.mock.lastCall?.[0]).toBe("/api/auth/me");
  fetchMock.mockResolvedValueOnce(new Response("{}", { status: 200 }));
  await vi.advanceTimersByTimeAsync(2000);
  expect(FakeEventSource.urls).toEqual(["/api/stream", "/api/stream"]);
});
it("reports unauthorized and stops when the probe gets 401", ...) // onStatus("unauthorized"), tidak ada EventSource baru
it("never waits more than 10 s between probes", ...)              // 5 kali 503 -> jeda 1000, 2000, 5000, 10000, 10000
```

```ts
// e2e/be-outage.spec.ts
const OUTAGE_CONSOLE_ERRORS = /status of (401|502|503)/
test.use({ allowedConsoleErrors: OUTAGE_CONSOLE_ERRORS })
test.describe.configure({ timeout: FMS_TEST_TIMEOUT_MS })
test('live map reconnects and resyncs after be-fms goes away', async ({ page, request, baseURL }) => {
  await loginControlRoom(page)
  const fleet = page.getByRole('region', { name: TEXT.live.fleet.title })
  await expect(fleet.getByText(TEXT.live.fleet.count.replace('{count}', '38'))).toBeVisible({
    timeout: 120_000,
  })
  await expect(page.getByText(CONNECTION_LIVE, { exact: true })).toBeVisible()
  await relayDown(request, baseURL)
  await expect(page.getByText(CONNECTION_LOST)).toBeVisible({ timeout: 5_000 })
  await page.waitForResponse((r) => r.url().endsWith('/api/auth/me') && r.status() === 503)
  await page.waitForResponse((r) => r.url().endsWith('/api/auth/me') && r.status() === 503)
  await relayUp(request, baseURL)
  await expect(page.getByText(CONNECTION_LIVE, { exact: true })).toBeVisible({ timeout: 20_000 })
  const speeds = async () => (await fleet.getByText(/km\/jam/).allTextContents()).join('|')
  const before = await speeds()
  await expect.poll(speeds, { timeout: 30_000 }).not.toBe(before)
})
test('expired session sends the live page to login and back', async ({ page, request, baseURL, context }) => {
  await loginControlRoom(page)
  await expect(page.getByText(CONNECTION_LIVE, { exact: true })).toBeVisible({ timeout: 30_000 })
  await context.clearCookies()
  await relayDown(request, baseURL)
  await relayUp(request, baseURL)
  await expect(page).toHaveURL(/\/login\?next=(%2F|\/)live/, { timeout: 20_000 })
  await loginControlRoom(page)
})
test('tablet shows lost signal and reconnects without logging out', async ({ page, request, baseURL }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await pairTablet(page, TABLET_UNIT)
  await loginTablet(page)
  await passP2h(page)
  await expect(page.getByText(TEXT.tablet.signal.ok)).toBeVisible({ timeout: 30_000 })
  await relayDown(request, baseURL)
  await expect(page.getByText(TEXT.tablet.signal.lost)).toBeVisible({ timeout: 15_000 })
  await relayUp(request, baseURL)
  await expect(page.getByText(TEXT.tablet.signal.ok)).toBeVisible({ timeout: 30_000 })
  await logoutTablet(page)
})
```

`CONNECTION_LIVE` (string, teks ID "Live") dan `CONNECTION_LOST` (RegExp yang cocok dengan "Menyambung ulang" atau "Terputus", label `reconnecting` dan `offline` lama) = konstanta di `e2e/support/fms.ts` dari kunci P4 indikator koneksi. Tambah project `be-outage` di config: `testMatch: /be-outage\.spec\.ts/`, `use: { ...devices["Desktop Chrome"], launchOptions }`, `dependencies: ["desktop", "mobile"]` (jalan paling akhir, karena memutus backend bersama).

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/lib/live/sse.test.ts` lalu `fnm exec --using=26.12.1 make e2e`. Expected: FAIL kalau `connectStream` P4 membiarkan EventSource reconnect sendiri atau tidak probe (page guard: `failed request: .../api/stream (net::ERR_ABORTED)`). Kalau dua-duanya sudah lulus, catat "perilaku P4 sudah sesuai" dan lanjut ke Step 4.

- [ ] **Step 3: Implementasi perbaikan yang ditunjuk tes**

- `sse.ts`: perilaku di Produces (port pola `perspective-fms/apps/web/src/lib/live/connector.tsx:127-160`, ganti `fetch('/api/auth/me')` lama dengan `probePath`, backoff `RECONNECT_DELAY_MS`, `onStatus("reconnecting")` di percobaan 1 sampai 3 dan `"offline"` sesudahnya seperti lama).
- Proxy P4, hanya kalau e2e gagal dengan `ERR_INCOMPLETE_CHUNKED_ENCODING`: error dari body upstream ditangkap dan stream ke browser ditutup dengan `controller.close()`, bukan `controller.error()`; tambah kasusnya di tes proxy P4.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/lib/live` lalu `fnm exec --using=26.12.1 make e2e` lalu `fnm exec --using=26.12.1 make check` Expected: PASS, termasuk project `be-outage` (3 tes).

- [ ] **Step 5: Commit**

```bash
fnm exec --using=26.12.1 git add e2e playwright.config.ts apps/web/src/lib/live apps/web/src/app/api
fnm exec --using=26.12.1 git commit -m "test(e2e): cover be-fms restart, expired session and tablet signal loss"
```

### Task 14: Banding berdampingan dengan repo lama

**Files:**
- Modify: `.gitignore` (`.capture/`), `docs/PROGRESS.md` (tabel beda), `docs/TODO.md` (beda yang ditunda)

**Interfaces:**
- Consumes: halaman tugas 5 sampai 11 di build produksi; demo lama yang sedang jalan di `http://127.0.0.1:3200` (repo lama tidak dijalankan atau diubah dari sesi ini, sama dengan P8 tugas 5).
- Produces: file `.capture/<layar>-{old,new}-<lebar>.png` (tidak di-commit) dan daftar beda di `docs/PROGRESS.md`.

- [ ] **Step 1: Siapkan dua aplikasi**

Run: `fnm exec --using=26.12.1 curl -sf http://127.0.0.1:3200/api/health`. Gagal -> tulis "repo lama tidak jalan, banding tidak diambil" di `docs/PROGRESS.md`, ambil screenshot baru saja, lanjut ke Step 4. Baru: build produksi seperti tugas 5 langkah ukur (port 3101, `BE_API_URL=http://127.0.0.1:4001`).

- [ ] **Step 2: Ambil screenshot viewport sama**

Playwright MCP (`browser_resize`, `browser_navigate`, `browser_take_screenshot`), dua aplikasi, login `dispatcher` / `demo1234`, tunggu 20 detik sampai unit bergerak. Simpan di `/Users/nexiomacbookpro/Desktop/Tools/Perspective/fe-fms/.capture/`:
`live-{old,new}-1920.png` (1920 x 1080, feed terbuka), `live-detail-{old,new}-1920.png` (DT-101 dipilih), `live-toast-{old,new}-1920.png` (feed diciutkan), `tablet-pair-{old,new}-1280.png`, `tablet-main-{old,new}-1280.png` (DT-305 setelah P2H), `tablet-main-{old,new}-390.png` (390 x 844), `tablet-status-{old,new}-390.png` (sheet status terbuka). Logout tablet di dua aplikasi setelahnya.

- [ ] **Step 3: Bandingkan daftar ini**

Peta Live:
1. Ukuran: bar atas 52 px, panel Armada 320 px, panel kanan 360 px, strip KPI 64 px, jarak 12 px; kontrol Layer/Legenda di kiri bawah sebelah panel Armada; zoom/kompas `right-[384px]` saat panel kanan terbuka.
2. Peta: basemap gelap, kontur, jenjang, jalan + rambu speed, patok KM, warna geofence (muat merah, buang kuning, terlarang arsir merah, zona speed putus-putus), urutan layer.
3. Unit: sprite, cakram status 30% + tepi 2 px, lencana delay/standby/breakdown, offline redup + cincin putus, tumpukan muatan, cincin breakdown berdenyut, cincin overspeed, cincin seleksi, label kode di zoom 15 ke atas.
4. Panel Armada: urutan grup, header fleet (excavator, material, tujuan, MF berwarna, "N truk, antri x mnt/rit, N rit"), chip status dengan jumlah, baris (titik, kode, aktivitas/status, speed).
5. Detail unit: header, badge status + alasan, chip aktivitas dan bermuatan, kartu speed (tepi oranye saat overspeed) dan ritase, baris data, placeholder dashcam, 4 tombol.
6. Feed dan toast: ikon dan warna per jenis, format jam (`HH.mm` feed, `HH.mm.ss` toast), posisi toast di bawah pil, lebar 356 px, tombol X.
7. Strip KPI: urutan tile, format angka id-ID (`12.500`, `0,78`), progress, warna overspeed.
8. Tipografi Archivo, `tabular-nums` di angka live, tanpa `backdrop-blur`, panel 95%.
   Tablet:
9. Pairing (grid, tombol bahasa), login (roster, keypad, 4 titik, kotak error), P2H (8 item, 2 kolom tablet, 1 kolom HP).
10. Layar utama: header, peta course-up, rambu (tepi merah, muka putih), speed 112 px (hero di HP), kartu tujuan, ritase/target, status; bar bawah 3 tombol (breakdown merah, badge chat).
11. Sheet: latar padat, tombol besar 64 px, grid standby/delay 4 kolom (2 di HP).
12. Tema siang terang dan malam gelap (ink redup), override manual.
    Beda yang disengaja (tulis "disengaja" + alasan): toast tanpa sonner, petunjuk PIN demo hilang, ikon cadangan canvas hilang, aksi toast alert membuka unit di `/live` sampai P7, nama jalan ikut grup jalan.

- [ ] **Step 4: Catat dan tindak lanjuti**

Tulis tabel di `docs/PROGRESS.md` (item, lama, baru, disengaja atau perbaiki). Beda yang tidak disengaja diperbaiki di komponennya (jalankan lagi tes tugas itu dan `fnm exec --using=26.12.1 make check`) atau masuk `docs/TODO.md` dengan alasan kenapa ditunda. Tambah `.capture/` ke `.gitignore`.

- [ ] **Step 5: Commit**

```bash
fnm exec --using=26.12.1 git add .gitignore docs/PROGRESS.md docs/TODO.md
fnm exec --using=26.12.1 git commit -m "docs: compare the live map and tablet with the old demo"
```

Perbaikan komponen dari langkah 4 di-commit terpisah dengan scope fiturnya (`fix(live): ...`, `fix(tablet): ...`).

### Task 15: Gerbang P5

**Files:**
- Create: `.claude/skills/port-web-page/SKILL.md` (lewat skill `write-skill`), `docs/adr/<nomor kosong berikutnya>-no-runtime-style-injection.md` (lewat skill `write-adr`)
- Modify: `README.md`, `CLAUDE.md` (bagian proyek FMS), `docs/DOCS-MAP.md`, `docs/TODO.md`, `docs/PROGRESS.md`

**Interfaces:**
- Consumes: semua tugas di atas.
- Produces: patokan pagi sisi FE tercatat; skill `port-web-page` (diharapkan P8 tugas 6).

- [ ] **Step 1: Gerbang otomatis**

Resep jalan lokal langkah 1 sampai 3, dev server port 3101 mati. Run satu per satu:
`fnm exec --using=26.12.1 make check`, `fnm exec --using=26.12.1 make contract-check`, `fnm exec --using=26.12.1 make e2e`.
Expected: tiga-tiganya exit 0; e2e lulus di `desktop`, `mobile`, `be-outage`.

- [ ] **Step 2: Patokan pagi manual**

Di build produksi (tugas 5 langkah ukur): login control room -> Peta Live 38 unit bergerak, KPI shift berubah, suara aktif dengan bunyi konfirmasi; tablet di tab lain -> pairing DT-305, PIN, P2H, peta navigasi, ganti status terlihat di control room. Tulis hasil di `docs/PROGRESS.md`. Lalu logout tablet.

- [ ] **Step 3: Skill, ADR, docs**

- Skill `port-web-page` lewat `write-skill`: resep master plan 7.2 + pelajaran P5 (cek kontrak dulu, CSP tanpa `<style>` runtime dan tanpa `style` di SSR, angka sebagai properti objek/konstanta, satu namespace per file, state memuat/kosong/error, page guard e2e dan `allowedConsoleErrors`, resep jalan lokal api 4001). Tanpa secret atau host.
- ADR lewat `write-adr`: "Tanpa library yang menyisipkan `<style>` saat runtime" (sonner, alasan CSP nonce template, penegak: page guard e2e).
- `README.md`: Peta Live dan tablet di daftar fitur, resep jalan lokal, e2e melawan be-fms.
- `CLAUDE.md` bagian FMS: toast sendiri (`useToastStore`), aturan CSP style, style peta JSON `@token`, `connectStream` dengan `probePath`, unit e2e `DT-305`/`DT-306`.
- `docs/DOCS-MAP.md`: baris `apps/web/src/lib/map/**` dan `apps/web/src/components/live/**` -> `docs/PROGRESS.md`, `CLAUDE.md`; `apps/web/src/components/tablet/**` -> `README.md`; `e2e/support/**` -> `README.md`, `CLAUDE.md`.
- `docs/TODO.md`: "needs from be-fms" yang masih terbuka; untuk P7: aksi toast alert ke `/alerts?id=`, toast pesan ke `/chat?c=unit:`, link detail unit tanpa `prefetch={false}` setelah halaman ada, kartu perintah dicek dengan dispatch P6; untuk P8: manifest PWA `/tablet`, i18n EN Peta Live dan tablet di e2e.
- `docs/PROGRESS.md`: entri P5 format 4 bagian template (Hasil, Tes, Butuh dari lu, Next) + Decisions (lihat Asumsi file ini), angka ukur tugas 5, tabel banding tugas 14.

- [ ] **Step 4: Sapu docs dan cek atribusi**

Run: `fnm exec --using=26.12.1 git diff --name-only dev...feat/p5-live-tablet`, lalu jalankan agen `docs-sync` dengan daftar itu; perbaiki temuannya. Run: `fnm exec --using=26.12.1 make check` Expected: PASS. Run: `fnm exec --using=26.12.1 git log -i --grep=co-authored --oneline dev..feat/p5-live-tablet` Expected: kosong.

- [ ] **Step 5: Commit dan merge**

```bash
fnm exec --using=26.12.1 git add README.md CLAUDE.md docs .claude/skills/port-web-page
fnm exec --using=26.12.1 git commit -m "docs: close p5 live map and tablet"
fnm exec --using=26.12.1 git checkout dev
fnm exec --using=26.12.1 git merge --no-ff feat/p5-live-tablet -m "chore: merge p5 live map and tablet"
```

Centang kotak di file ini. Tidak ada push.

---

## Interface baru untuk master plan

Dibuat P5 di `fe-fms` (dipakai P7 dan P8):

| Nama                                                                                                                       | Tempat                                                                    | Bentuk                                                                                                                          |
| -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `useToastStore`, `pushToast`, `<ToastStack variant />`, `TONE_CLASS`                                                       | `apps/web/src/lib/toast/store.ts`, `apps/web/src/components/toast/`       | tugas 1 Produces; pengganti `sonner` untuk semua toast                                                                          |
| `FeedItem`, `feedItemFromEvent`, `applyFeedEvent`                                                                          | `apps/web/src/lib/live/feed.ts`, `apply-feed-event.ts`                    | tugas 1                                                                                                                         |
| `buildStyle`, `resolveTokens`, `LAYER_GROUPS`, `SiteMetaLite`, `MapTheme`, `UNITS_MAXZOOM_CONTROL`, `UNITS_MAXZOOM_TABLET` | `apps/web/src/lib/map/style/`                                             | tugas 2; dipakai peta Playback, editor, safety di P7                                                                            |
| `registerImages`, `iconId`, `ICON_KINDS`, `isIconKind`, `statusFill`                                                       | `apps/web/src/lib/map/icons/`                                             | tugas 3                                                                                                                         |
| `MapApi`, `useMapApi`                                                                                                      | `apps/web/src/lib/map/map-api.ts`                                         | tugas 4; pengganti `window.__fmsMap` untuk tur P7 dan capture P8                                                                |
| Query live dan kuncinya                                                                                                    | `apps/web/src/lib/queries/live.ts`                                        | tugas 5 (`["units"]`, `["fleets"]`, `["geofences"]`, `["delay-codes"]`, `["site-meta"]`, `["unit-stats", id]`, `["operators"]`) |
| `StatusBadge`, `STATUS_ORDER`, `STATUS_DOT_CLASS`, `materialUnitOf`                                                        | `apps/web/src/components/live/status-badge.tsx`, `apps/web/src/lib/live/` | tugas 5                                                                                                                         |
| `unlock`, `audioUnlocked`, `onUnlockChange`, `play`, `SOUND_PATTERNS`                                                      | `apps/web/src/lib/sound/`                                                 | tugas 8                                                                                                                         |
| `orderMessage(order, loaderOf)`                                                                                            | `apps/web/src/lib/orders/order-text.ts`                                   | tugas 11; papan dispatch P7                                                                                                     |
| Relay e2e, helper `fms.ts`, konvensi port                                                                                  | `e2e/support/`                                                            | tugas 12; e2e 11 skenario P8                                                                                                    |
| Perilaku `connectStream(path, handlers, { probePath })`                                                                    | `apps/web/src/lib/live/sse.ts` (P4)                                       | tugas 13 Produces; tambahan atas 6.2 (opsi `probePath`, status `"unauthorized"`)                                                |

Asumsi tentang P4 (nama di luar 6.2 yang dipakai P5; tugas 1 langkah 0 mencocokkan):

| Dipakai P5                                                                                                                                                                                          | Tempat yang diharapkan                                        | Kalau tidak ada, port dari                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `useLiveStore` berisi `units`, `version`, `applySnapshot`, `applyLite`, `connection`, `clock`, `setClock`, `kpi`; `displayPos(id, now)`, `anyTrackMoving(now)`, `siteNow()`; `type ConnectionState` | `apps/web/src/lib/live/store.ts`                              | `perspective-fms/apps/web/src/lib/live/store.ts:1-219` (dua store lama digabung, jam lewat `systemClock`) |
| connector control room (snapshot, units, clock, kpi; `unauthorized` -> `/login?next=<path>`)                                                                                                        | `apps/web/src/lib/live/connector.tsx`                         | `perspective-fms/apps/web/src/lib/live/connector.tsx:1-168`                                               |
| tipe `UiEvent`, `TabletEvent`, `UnitLive`, `UnitLite`, `KpiShift`, `AlertLite`, `AlertSeverity`, `FleetLive`, `UnitStatus`, `UnitActivity`                                                          | `apps/web/src/lib/live/types.ts` (alias dari `schema.gen.ts`) | `perspective-fms/packages/shared/src/ui-events.ts`, `domain-enums.ts`                                     |
| `unwrap(result)` + `ApiError { status; code }`                                                                                                                                                      | `apps/web/src/lib/api/unwrap.ts`                              | `perspective-fms/apps/web/src/lib/api.ts:1-38`                                                            |
| `localizeData(value)`                                                                                                                                                                               | `apps/web/src/lib/i18n/localize-data.ts`                      | D18                                                                                                       |
| `formatWita(value, "time" \| "timeSec" \| "date" \| "dateTime")`, `formatPercent`, `formatDistance`, `formatDuration` (selain 6.2)                                                                  | `apps/web/src/lib/format/`                                    | `perspective-fms/packages/domain/src/format.ts:61-165`                                                    |
| `shiftAt`, `classifyMatchFactor`                                                                                                                                                                    | `apps/web/src/lib/domain/`                                    | D19                                                                                                       |
| `readThemeColors()`, `ThemeColors`, `TOKEN_NAMES`                                                                                                                                                   | `apps/web/src/lib/map/theme-colors.ts`                        | `perspective-fms/apps/web/src/lib/theme-colors.ts:1-42`                                                   |
| `loadMaplibre()` (worker CSP terpasang)                                                                                                                                                             | `apps/web/src/lib/map/maplibre.ts`                            | P4                                                                                                        |
| token `@theme` (`st-*`, `sev-serious`, `gf-*`, `chart-*`, `road-*`, `sign-*`, surface, ink, accent), skala teks `text-ui` sampai `text-speed`, `rounded-control/float/sign`, `tabular`, `stretch-*` | `apps/web/src/app/globals.css` + file token P4                | `perspective-fms/apps/web/src/styles/tokens.css`, `globals.css:18-68`                                     |
| `EmptyState`, `ErrorState`, `Skeleton`, `LoadingRows`                                                                                                                                               | `apps/web/src/components/states/states.tsx`                   | `perspective-fms/apps/web/src/components/states/states.tsx:1-86`                                          |
| `Button` varian `secondary`, `destructive`, `ghost`, ukuran `touch`, `asChild`                                                                                                                      | `apps/web/src/components/ui/button.tsx`                       | `perspective-fms/apps/web/src/components/ui/button.tsx:1-65`                                              |
| `LanguageSwitch`, `Wordmark`, TopBar, `(control)/layout.tsx`, halaman `/login`, gating `proxy.ts`                                                                                                   | P4                                                            | `perspective-fms/apps/web/src/components/shell/`, `components/brand/logo.tsx`                             |
| QueryClient (stale 15 s, tanpa retry untuk status < 500)                                                                                                                                            | `apps/web/src/components/providers.tsx`                       | `perspective-fms/apps/web/src/components/providers.tsx:30-45`                                             |
| target `make contract-sync`, `make contract-check`                                                                                                                                                  | `project.mk`                                                  | D8                                                                                                        |

Diminta dari `be-fms` P3 (tulis di `docs/TODO.md` > "needs from be-fms" kalau belum ada di kontrak):

1. `GET /api/tablet/units`: item `{ id, cls, model, fleetId, icon }`, `icon` salah satu `ICON_KINDS` (pengganti `iconKindFor` berdasarkan awalan kode).
2. `GET /api/tablet/state`: `p2hItems: Array<{ code: "ban" | "rem" | "lampu" | "oli" | "apar" | "sabuk" | "klakson" | "kaca"; name: string }>` urut seperti `setup-screens.tsx:234-241`; `delayCodes` cuma kode yang boleh dipilih operator (`S01`, `S02`, `S03`, `S05`, `S06`, `S08`, `S09`, `S10`, `D03`, `D04`, `D05`, `D06`) dengan `{ code, category, name }`; `unit.icon`.
3. `POST /api/tablet/login`: PIN salah = 401; kunci sementara = 429 dengan header `retry-after` (detik).
4. Tanpa sesi: `GET /api/auth/me` = 401, `GET /api/tablet/state` = 401 (dipakai probe reconnect).
5. `GET /api/units` item punya `icon`, `hasDashcam`, `crewAName`, `crewBName`; `GET /api/fleets` item punya `loaderUnitId`, `materialCode`, `materialName`, `materialUnit`, `dumpName`, `isActive`.
6. SSE `cycle` membawa `material` (kode) dan `status` (`valid`/`suspect`); `zone` membawa `geofenceId` (kosong untuk event demo).

## Asumsi

1. Toast dibuat sendiri, bukan sonner: sonner 2.0.8 menyisipkan `<style>` tanpa nonce, CSP template menolaknya dan page guard e2e gagal (ADR tugas 15).
2. `truck-sprites.ts` lama disalin apa adanya: hex di dalamnya warna gambar asli, bukan warna UI, jadi aturan token tidak berlaku; menyalin 39 KB SVG per tangan rawan salah.
3. Ikon cadangan canvas lama tidak di-port: cuma tampil sebelum sprite dimuat atau kalau sprite gagal; sebagai gantinya cakram status, yang tetap membawa status. Docs fe-fms ditulis sesuai.
4. Petunjuk "PIN demo: 1234" di tablet dihapus: data demo di UI melanggar D20 dan tidak terlihat seperti produk asli; PIN ada di naskah demo.
5. Aksi toast alert dan toast pesan membuka unit di `/live` sampai Alert Center dan Komunikasi ada di P7.
6. Batas speed tampil = `lim` kalau ada (termasuk `null`), selain itu `limit`: `limit` cuma dari snapshot dan basi setelah unit pindah jalan, sedangkan kode lama memakai `limit` di control room.
7. Satuan payload dari material fleet, bukan `F3`/`F5` hard-code (D20).
8. Jenis feed `status` lama tidak pernah diproduksi kode lama, jadi tidak di-port.
9. "Fullscreen" di brief = tombol Tampilkan seluruh site (ikon `Maximize`); fullscreen browser cuma di Menu tablet, sama dengan repo lama.
10. Link detail unit ke halaman P7 memakai `prefetch={false}` sampai halamannya ada (prefetch 404 membuat page guard gagal).
11. Manifest PWA `/tablet` ditunda ke P8 (ikon brand dan `start_url` belum dibutuhkan patokan pagi).
12. Judul alert ditampilkan dari `title` lewat `localizeData`; tampilan berbasis `code`/`params` (D18) diputuskan P7 Alert Center kalau P1 menambahkannya.
13. Source `units` tablet tetap `maxzoom` 15 sesuai docs dan catatan perf 2 Nov; kode lama tidak sengaja menggantinya tanpa `maxzoom`.
14. E2E memakai api `be-fms` kedua di port 4001 dengan `APP_PUBLIC_ORIGIN=http://127.0.0.1:3101`, karena cek Origin `be-fms` membandingkan dengan satu origin (P6 Global Constraints) dan web e2e jalan di 3101; worker dan simulator tetap satu dari `make dev-fms`.
15. `workers: 1` di Playwright: semua spec berbagi satu backend live (unit, simulator), jadi paralel saling ganggu.
16. Relay TCP meniru restart `be-fms` dari sisi FE (soket putus, koneksi ditolak); restart proses sungguhan tidak bisa dikendalikan dari spec tanpa mengubah `be-fms`.
17. Bayangan dan kilau canvas (`rgba` hitam/putih transparan) tetap konstanta bernama, bukan token: bukan warna palet.
18. `road-name` masuk grup layer `roads` dan id grup yang tidak ada dibuang: kode lama membiarkan nama jalan melayang saat jalan disembunyikan.
