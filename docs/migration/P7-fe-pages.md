# P7: Halaman control room sisa Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** semua halaman control room selain Peta Live ada di `fe-fms` (Ringkasan, Dispatch, Alert Center, Breakdown, Komunikasi, Produksi, BBM, Safety, Playback, Laporan, Master Data, editor geofence & rute, Pengaturan, Kamera, Demo Panel), dengan state lengkap, dua bahasa, dan cek browser, memakai kontrak `be-fms` yang terbit per modul (S2).

**Architecture:** tiap halaman mengikuti resep master plan 7.2: `page.tsx` tipis di `apps/web/src/app/(control)/<route>/`, komponen klien di `apps/web/src/components/<fitur>/` yang dipecah sampai < 300 baris per file dan < 50 baris per fungsi, logika murni di `.ts` dengan tes `.test.ts`. Data lewat `apiClient()` + TanStack Query; event SSE tidak lagi lewat `window` (D20) tapi lewat satu tabel `applyLiveEvent` yang meng-invalidate atau menambal cache query.

**Tech Stack:** Next.js App Router + React 19, next-intl, openapi-fetch, TanStack Query, Zustand, MapLibre GL v5, ECharts, Turf, Tailwind v4 + shadcn/ui, Playwright.

**Spec:** `perspective-fms/docs/02-features.md` (A3 sampai A16, C1, C2), `06-design-system.md`; `00-master-plan.md` D9, D10, D18, D19, D20, bagian 6.2, 7.2, 7.3, 8.2, 8.3; `inventory-frontend.md` bagian 1, 2, 3, 9, 11, 12; rencana `P6-be-modules.md` (route, kode error, query key per modul).

## Global Constraints

Semua baris di `00-master-plan.md` bagian 5 berlaku. Tambahan fase ini:

- Repo `/Users/nexiomacbookpro/Desktop/Tools/Perspective/fe-fms`, branch `feat/p7-fe-pages` dari `dev` (setelah P5 di-merge). Semua perintah: `fnm exec --using=26.12.1 <perintah>`.
- Urutan tugas sama dengan P6. Tugas halaman dimulai cuma kalau `../be-fms/docs/CONTRACT-LOG.md` punya baris modulnya. Kalau belum: kerjakan tugas 13 (Playback + Kamera, cuma butuh kontrak P3), lalu berhenti dan tulis status di `docs/PROGRESS.md` (master plan 8.3). Kebutuhan endpoint/field baru ditulis di `docs/TODO.md` "needs from be-fms", tidak ditebak.
- Langkah sinkron kontrak di tiap tugas halaman: `fnm exec --using=26.12.1 make contract-sync`, lalu `fnm exec --using=26.12.1 make contract-check`, commit `contract/` + `apps/web/src/lib/api/schema.gen.ts`.
- URL tetap seperti repo lama (tabel nav P4, port `lib/nav.ts` MENU): `/overview`, `/dispatch`, `/alerts`, `/maintenance`, `/chat`, `/production`, `/fuel`, `/safety`, `/playback`, `/reports`, `/master`, `/geofences`, `/settings`, `/cameras`. Halaman yang memakai `useSearchParams` dibungkus `Suspense`.
- Query key `[domain, ...]`: `["alerts", filters]`, `["alerts", "detail", id]`, `["breakdowns", "board"]`, `["breakdowns", "stats", period]`, `["dispatch", "board"]`, `["dispatch", "preview", unit, fleet]`, `["chat", "conversations"]`, `["chat", "messages", id]`, `["production", period]`, `["production", "cycles", unit, period]`, `["fuel", period]`, `["fuel", "hourly", unit, period]`, `["safety", period]`, `["overview", period]`, `["reports", type, period, locale]`, `["demo", "scenarios"]`, `["master", "overview"]`, `["settings"]`; `["geofences"]`, `["routes"]`, `["units"]`, `["fleets"]` ikut key P4/P5 kalau sudah ada.
- `Idempotency-Key` (`newIdempotencyKey()`, tugas 1) dibuat di handler klik dan dikirim sebagai variabel mutasi, untuk: kirim perintah dispatch, lapor breakdown, kirim pesan, broadcast, kirim rute. Tombol aksi `disabled` selama `isPending`.
- Teks: namespace next-intl per halaman, codemod i18n P4 (`tools/`) untuk `tr()` lama; pesan error dari `errorMessageKey(code)` (P4); tiap kode error P6 yang dipakai halaman dapat `errors.<KODE>` di `id.json` dan `en.json` (teks ID dari sumber di P6 tugas 1, tanpa placeholder `{0}`; EN dari `perspective-fms/apps/web/src/lib/i18n/en.ts`); teks data dari BE lewat `localizeData` (D18).
- Angka/waktu cuma lewat `lib/format` (`formatNumber`, `formatVolume`, `formatRatio`, `formatKm`, `formatWita`), logika domain lewat `lib/domain` (D19). Waktu "sekarang" dari `siteNow()` store live P4, tidak `new Date()`.
- Data domain dari endpoint, bukan hardcode (D20): payload truk dari `payloadPerTruck` papan, loader dari `/api/fleets`, kode standby/delay dari `/api/master/delay-codes`, mekanik dari `/api/units` (`role = mechanic`), dashcam dari `/api/units` (`hasDashcam`).
- Grafik cuma lewat `components/charts/chart.tsx` (tugas 1), jenis terdaftar di `lib/charts/echarts-setup.ts` (Bar, Line, MarkLine, Grid, Tooltip, Legend, Canvas). Peta lewat `lib/map` P4: maks 20 fps, render cuma saat berubah, tanpa `backdrop-blur`.
- Tiap tampilan data: memuat (skeleton), kosong (penjelasan + ajakan), error (pesan dari kode + tombol Coba lagi).
- Cek browser (dipakai tiap tugas): api `be-fms` sehat (`curl -s http://127.0.0.1:4000/api/health`; kalau mati nyalakan tanpa mengubah repo itu: `fnm exec --using=26.12.1 make dev-fms` di `/Users/nexiomacbookpro/Desktop/Tools/Perspective/be-fms`), `make web-dev`, Playwright MCP di 1600x960 dan 390x844, login dengan role yang disebut, bandingkan dengan halaman yang sama di demo lama `http://127.0.0.1:3200` kalau jalan, screenshot ke `.capture/p7/<halaman>-{desktop,phone}.png`. Di lebar HP tabel scroll di dalam wadahnya, tidak ada scroll horizontal halaman.
- E2E: `make e2e` (desktop + mobile) melawan be-fms lokal yang sudah di-seed dengan `DEMO_PANEL_ENABLED=true`; spec impor `test` dari `e2e/fixtures.ts`; tanpa `waitForTimeout`, `only`, `skip`; login lewat helper e2e P4/P5.
- Aturan shell Abel: baca file pakai Read/Grep/Glob; satu perintah sederhana per panggilan, tanpa `$(...)`, backtick, `for`/`while`, subshell; ubah file pakai Edit/Write; jangan `rm -rf`.

## Review Focus

1. **Halaman tetap hidup tanpa refresh:** saran disetujui di tab A, papan dispatch tab B berubah < 2 detik; pesan dari tablet muncul di thread yang terbuka + badge; posisi unit tiap detik tidak membuat papan/daftar render ulang (selector per field). Tes: tugas 4 dan 5 langkah cek browser dua tab.
2. **Klik dobel / jaringan lambat:** "Kirim perintah", "Kirim", "Lapor breakdown" diklik dua kali atau diulang otomatis -> satu perintah/pesan/laporan. Tes: tugas 1 (tes key), tugas 3, 4, 5 (cek di browser dengan jaringan diperlambat).
3. **Mode Inggris di semua halaman,** termasuk data BE (judul alert, kategori, alasan standby) dan link Excel ikut bahasa aktif. Tes: tugas 16 `e2e/i18n-pages.spec.ts`, tugas 9 `e2e/reports.spec.ts`.
4. **Cetak Laporan:** tema terang, rail/topbar/kontrol hilang, kop berisi nama site, tabel panjang lanjut ke halaman berikutnya (halaman 1 tidak kosong), judul menempel ke tabelnya, satu baris tidak terbelah di A4 landscape. Tes: tugas 9 (emulate print + screenshot).
5. **Lebar HP 390 px:** papan dispatch bisa dipakai tanpa drag (menu "Pindah ke fleet"), dialog muat layar, tabel scroll di wadahnya. Tes: tugas 4 `e2e/dispatch.spec.ts` (project mobile) + cek browser tiap tugas.

---

### Task 1: Fondasi halaman P7

**Files:**
- Create: `apps/web/src/lib/live/query-sync.ts`, `apps/web/src/lib/api/idempotency.ts`, `apps/web/src/lib/period.ts`
- Create kalau P4/P5 belum punya: `apps/web/src/lib/charts/echarts-setup.ts`, `apps/web/src/lib/charts/theme.ts`, `apps/web/src/components/charts/chart.tsx`, `apps/web/src/components/charts/chart-table.tsx`, `apps/web/src/components/shell/period-filter.tsx`
- Modify: connector SSE control room P5 (`apps/web/src/lib/live/`) supaya tiap event lewat `applyLiveEvent`
- Test: `query-sync.test.ts`, `idempotency.test.ts`, `period.test.ts`, `apps/web/src/lib/charts/theme.test.ts`

**Interfaces:**
- Consumes: P4 `connectStream`, `useLiveStore`, `apiClient()`, token tema; tipe `UiEvent` dari `schema.gen.ts`.
- Produces: `queryKeysFor(event: UiEvent): QueryKey[] | "all"`, `applyLiveEvent(queryClient: QueryClient, event: UiEvent): void`, `patchMessagePages(data, event)` (dipakai tugas 5), `newIdempotencyKey(): string`, `IDEMPOTENCY_HEADER = "idempotency-key"`, `usePeriod(defaultPreset?)` (state `?period=` di URL) + `PeriodFilter` (shift, today, 7d, 30d, mtd), `Chart` `{ build(colors): EChartsOption; marker?: number; tableView?: TableData }`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
expect(queryKeysFor(ev('order'))).toEqual([['dispatch']]) // juga order_updated, suggestion
expect(queryKeysFor(ev('order_updated', { kind: 'reset' }))).toBe('all') // demo reset
expect(queryKeysFor(ev('breakdown_updated'))).toEqual([['breakdowns']])
expect(queryKeysFor(ev('alert', { type: 'breakdown' }))).toEqual([['alerts'], ['breakdowns']])
expect(queryKeysFor(ev('alert', { type: 'overspeed' }))).toEqual([['alerts'], ['safety']]) // juga geofence_violation
expect(queryKeysFor(ev('site_changed', { kind: 'geofence' }))).toEqual([['geofences'], ['master']])
expect(queryKeysFor(ev('site_changed', { kind: 'route' }))).toEqual([['routes']])
expect(queryKeysFor(ev('site_changed', { kind: 'rules' }))).toEqual([['settings']])
expect(queryKeysFor(ev('message'))).toEqual([['chat', 'conversations']])
expect(queryKeysFor(ev('units'))).toEqual([]) // juga clock, kpi, cycle, zone
it('patchMessagePages prepends a new message once and applies read receipts on every page')
it('newIdempotencyKey returns a different uuid each call')
it('usePeriod parses ?period=7d and falls back to today for an unknown value')
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 make test` Expected: FAIL (modul belum ada).

- [ ] **Step 3: Implementasi**

Tabel di atas = pengganti `fms:dispatch`, `fms:breakdown`, `fms:message` dan invalidasi di `perspective-fms/apps/web/src/lib/live/connector.tsx` (inventory 2.2, 2.4). Grafik: port `components/charts/chart.tsx` (fungsi `Chart` 147 baris dipecah: lazy import, resize, marker overlay, toggle tabel), `lib/charts/echarts-setup.ts` tanpa Scatter dan Dataset (tidak dipakai), `lib/charts/theme.ts` (warna dari token, angka lewat `formatNumber`). `PeriodFilter`: port `components/shell/period-filter.tsx`.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 make check` Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib apps/web/src/components/charts apps/web/src/components/shell apps/web/messages
git commit -m "feat(web): add live query sync, charts, period filter and idempotency keys"
```

### Task 2: Alert Center (`/alerts`)

- Endpoint: `GET /api/alerts` (infinite query, cursor, filter `status`, `type`, `hours`; default "Terbuka" = `open,acknowledged,in_progress`), `GET /api/alerts/{id}`, `POST /api/alerts/{id}/{action}` (`ack`, `assign`, `note`, `resolve`). Drawer dari `?id=<uuid>` (link dari toast P5).
- Event live: `alert`, `alert_updated` -> `["alerts"]`.
- Kode error: `ALERT_CLOSED`, `VALIDATION` field `note`/`assignee`, `NOT_FOUND` ("Alert tidak ditemukan atau bukan untuk role ini").

**Files:**
- Create: `apps/web/src/app/(control)/alerts/page.tsx`; `apps/web/src/components/alerts/{alerts-page,alert-filters,alerts-table,alert-drawer,alert-actions,alert-activity,alert-payload-rows}.tsx`, `alerts.constants.ts`, `alert-query.ts`, `alert-timing.ts`
- Modify: `apps/web/messages/id.json`, `apps/web/messages/en.json` (namespace `alerts`, `errors`)
- Test: `alert-query.test.ts`, `alert-timing.test.ts`

**Interfaces:**
- Consumes: P6 `alertPageSchema`, `alertDetailSchema`; tugas 1.

- [ ] **Step 1: Sinkron kontrak** (baris `alerts` di CONTRACT-LOG)

- [ ] **Step 2: Tulis tes yang gagal**

```ts
expect(alertQuery({ filter: 'open', type: 'all', hours: 24 })).toEqual({
  status: 'open,acknowledged,in_progress',
  hours: 24,
})
expect(alertQuery({ filter: 'all', type: 'overspeed', hours: 168 })).toEqual({
  type: 'overspeed',
  hours: 168,
})
expect(
  responseMinutes({ createdAt: '2026-11-05T01:00:00Z', acknowledgedAt: '2026-11-05T01:03:30Z' }).ack,
).toBe(3.5) // A7
expect(responseMinutes({ createdAt: '2026-11-05T01:00:00Z', acknowledgedAt: null }).ack).toBeNull()
```

- [ ] **Step 3: Jalankan, pastikan gagal** Run: `fnm exec --using=26.12.1 make test` Expected: FAIL.

- [ ] **Step 4: Implementasi**

Port `perspective-fms/apps/web/src/components/alerts/alerts-view.tsx` (482 baris): `AlertsView` 95-253 -> `alerts-page` + `alert-filters` + `alerts-table` ("Muat lagi" untuk halaman cursor berikutnya); `AlertDrawer` 254-444 -> `alert-drawer` + `alert-actions` + `alert-activity`; `PayloadRows` 445-482 -> `alert-payload-rows`; label tipe/status/tingkat (20-90) jadi kunci messages di `alerts.constants.ts`; `ASSIGNEES` jadi nilai netral `LV-02`, `LV-01`, `SAFETY`, `FUELMAN` dengan label `alerts.assignees.<nilai>` (aktivitas `assigned` menampilkan label, fallback nilai mentah). State: kosong = "Tidak ada alert terbuka" (filter Terbuka) atau "Belum ada alert di periode ini" + tombol "Lihat 7 hari".

- [ ] **Step 5: Jalankan, pastikan lulus** Run: `fnm exec --using=26.12.1 make check` Expected: PASS.

- [ ] **Step 6: Cek browser**

Dispatcher: `/alerts` daftar terbuka, buka satu -> drawer + aktivitas; "Terima" -> status berubah dan baris aktivitas bertambah tanpa reload; "Tugaskan" LV-02 + catatan -> dua baris aktivitas. Safety: buka `/alerts?id=<id alert fuel_anomaly tamper dari sesi dispatcher>` -> pesan tidak ditemukan. E2E: tidak ada tes lama khusus; halaman ikut tes lama #9 (tugas 16).

- [ ] **Step 7: Commit**

```bash
git add contract apps/web/src/lib/api/schema.gen.ts apps/web/src/app/(control)/alerts apps/web/src/components/alerts apps/web/messages
git commit -m "feat(alerts): port the alert center page"
```

### Task 3: Breakdown & Maintenance, papan (`/maintenance`)

- Endpoint: `GET /api/breakdowns` (poll 30 detik), `PATCH /api/breakdowns/{id}`, `POST /api/breakdowns` (key), `GET /api/units` (pilih unit di dialog lapor, mekanik `role = mechanic`). Statistik 30 hari menyusul di tugas 8.
- Event live: `breakdown_updated`, `alert` tipe `breakdown` -> `["breakdowns"]`.
- Kode error: `BREAKDOWN_OPEN_EXISTS`, `BREAKDOWN_RESOLVED`, `BREAKDOWN_STAGE_PASSED`, `VALIDATION` `categoryCode`.

**Files:**
- Create: `apps/web/src/app/(control)/maintenance/page.tsx`; `apps/web/src/components/breakdowns/{breakdowns-page,breakdown-columns,breakdown-card,breakdown-card-actions,report-breakdown-dialog}.tsx`, `breakdown-stage.ts`; `apps/web/src/lib/live/use-site-tick.ts`
- Test: `breakdown-stage.test.ts`

- [ ] **Step 1: Sinkron kontrak** (baris `breakdowns`)

- [ ] **Step 2: Tulis tes yang gagal**

```ts
expect(nextAction('reported')).toBe('acknowledge')
expect(nextAction('acknowledged')).toBe('dispatch')
expect(nextAction('mechanic_dispatched')).toBe('start_repair')
expect(nextAction('in_repair')).toBe('resolve')
expect(nextAction('resolved')).toBeNull()
expect(elapsedSeconds('2026-11-05T01:00:00Z', new Date('2026-11-05T01:02:05Z'))).toBe(125)
```

- [ ] **Step 3: Jalankan, pastikan gagal** Run: `fnm exec --using=26.12.1 make test` Expected: FAIL.

- [ ] **Step 4: Implementasi**

Port `components/breakdowns/breakdown-board.tsx` (379): `BreakdownBoard` 81-182 -> `breakdowns-page` + `breakdown-columns` (5 kolom `COLUMNS` 50-61); `Card` 183-291 -> `breakdown-card` + `breakdown-card-actions`; `ReportDialog` 292-379 -> `report-breakdown-dialog`; `useTick` 73-79 -> `use-site-tick.ts` (dipakai juga Kamera). Pilihan mekanik dari `/api/units` (D20, bukan `LV-02` hardcode). State kosong: "Tidak ada breakdown aktif" + tombol "Laporkan breakdown".

- [ ] **Step 5: Jalankan, pastikan lulus** Run: `fnm exec --using=26.12.1 make check` Expected: PASS.

- [ ] **Step 6: Cek browser**

Maintenance: lapor DT-305 kategori B01 (klik "Kirim" dua kali cepat) -> satu kartu di "Dilaporkan" < 2 detik; Terima, Tugaskan LV-02, Mulai perbaikan, Selesai -> kartu pindah kolom; timer naik tiap detik; perkiraan MTTR tampil. E2E: tes lama #3 (SCN-01) ditulis di tugas 10.

- [ ] **Step 7: Commit**

```bash
git add contract apps/web/src/lib apps/web/src/app/(control)/maintenance apps/web/src/components/breakdowns apps/web/messages
git commit -m "feat(breakdowns): port the breakdown board page"
```

### Task 4: Dispatch (`/dispatch`)

- Endpoint: `GET /api/dispatch/board` (poll 20 detik), `GET /api/dispatch/preview`, `POST /api/dispatch/orders` (key), `POST /api/dispatch/suggestions/{id}/{decision}`, `POST /api/fleets/{id}/{action}`, `GET /api/master/delay-codes` (alasan standby).
- Event live: `order`, `order_updated`, `suggestion` -> `["dispatch"]`; status truk lewat `useUnitsField("st")`, ritase/aktivitas lewat selector per unit; MF live dari `kpi.fleets` store.
- Kode error: `NOT_A_TRUCK`, `ALREADY_IN_FLEET`, `FLEET_INACTIVE`, `UNIT_IN_BREAKDOWN`, `SUGGESTION_DECIDED`, `FLEET_HAS_TRUCKS`.

**Files:**
- Create: `apps/web/src/app/(control)/dispatch/page.tsx`; `apps/web/src/components/dispatch/{dispatch-page,suggestion-bar,fleet-column,fleet-header,truck-card,truck-menu,orders-panel,move-dialog,activate-dialog,mf-gauge}.tsx`, `use-dispatch-board.ts`, `dispatch-board.ts`
- Create: `e2e/dispatch.spec.ts`
- Test: `dispatch-board.test.ts`

- [ ] **Step 1: Sinkron kontrak** (baris `dispatch-orders` dan `dispatch-decisions`)

- [ ] **Step 2: Tulis tes yang gagal**

```ts
it('columns list active fleets first, inactive after, then the unassigned column')
it('pendingBy keeps the newest sent/acknowledged/in_progress order per unit')
expect(isStale({ status: 'sent', createdAt: '2026-11-05T01:00:00Z' }, new Date('2026-11-05T01:01:01Z'))).toBe(
  true,
) // > 60 dtk (A4)
expect(
  isStale({ status: 'acknowledged', createdAt: '2026-11-05T01:00:00Z' }, new Date('2026-11-05T01:05:00Z')),
).toBe(false)
it('figure uses fleetFigures with payloadPerTruck from the board') // bukan PAYLOAD hardcode
it('crew is A on the day shift and B on the night shift (shiftAt)')
```

- [ ] **Step 3: Jalankan, pastikan gagal** Run: `fnm exec --using=26.12.1 make test` Expected: FAIL.

- [ ] **Step 4: Implementasi**

Port `components/dispatch/dispatch-board.tsx` (741): query + 3 mutasi (80-142) -> `use-dispatch-board.ts`; perhitungan (144-188) -> `dispatch-board.ts`; saran (199-237) -> `suggestion-bar`; kolom + drop -> `fleet-column`/`fleet-header`; `TruckCard` 404-484 -> `truck-card` + `truck-menu` (tambahan: submenu "Pindah ke fleet" untuk sentuh/keyboard, membuka `move-dialog` yang sama dengan drag); `OrdersPanel` 486-540 (+ tanda order basi); `FigRow` + `MoveDialog` 541-673; `ActivateDialog` 674-741 (maks 12 truk dari kolom tanpa assignment); `mf-gauge.tsx` (49) dipindah apa adanya. Perintah standby kirim `reasonCode` saja (tanpa `label` teks). `?unit=` menyorot kartu.

- [ ] **Step 5: Tulis e2e**

`e2e/dispatch.spec.ts` "pindah truk lewat menu mengirim perintah": login dispatcher, `/dispatch`, buka menu truk pertama di kolom aktif, "Pindah ke fleet" ke fleet aktif lain, dialog menampilkan preview MF, "Kirim perintah" -> panel perintah memuat truk itu dengan status "Terkirim". Tidak ada di 11 tes lama; jalan di desktop dan mobile.

- [ ] **Step 6: Jalankan, pastikan lulus** Run: `fnm exec --using=26.12.1 make check` lalu `fnm exec --using=26.12.1 make e2e` Expected: PASS.

- [ ] **Step 7: Cek browser**

Desktop: drag DT-208 ke kolom EX-04 -> dialog -> kirim; tablet DT-208 (P5) dapat kartu perintah < 2 detik; setelah diterima, status di panel "Diterima". Dua tab: setujui saran di tab A (jalankan SCN-05 lewat curl kalau demo sudah ada), tab B berubah sendiri. Aktifkan F5 dengan DT-305 + DT-306. HP: menu "Pindah ke fleet" bisa dipakai. E2E lama #4 (SCN-05) ditulis di tugas 10.

- [ ] **Step 8: Commit**

```bash
git add contract apps/web/src/lib/api/schema.gen.ts apps/web/src/app/(control)/dispatch apps/web/src/components/dispatch apps/web/messages e2e/dispatch.spec.ts
git commit -m "feat(dispatch): port the dispatch board page"
```

### Task 5: Komunikasi (`/chat`)

- Endpoint: `GET /api/conversations`, `GET /api/conversations/{id}/messages` (infinite, terbaru dulu), `POST .../messages` (key), `POST .../read`, `POST /api/broadcast` (key), `GET /api/master/quick-messages`, `GET /api/fleets` (isian `{loader}`). `?c=<id>` atau `?unit=<id>`.
- Event live: `message` -> `["chat", "conversations"]` + `patchMessagePages` untuk thread terbuka (tugas 1).
- Kode error: `BROADCAST_ONLY`, `VALIDATION` `body` (`unfilled_template`).

**Files:**
- Create: `apps/web/src/app/(control)/chat/page.tsx`; `apps/web/src/components/chat/{chat-page,conversation-list,thread,thread-messages,quick-replies,composer}.tsx`, `chat-template.ts`, `use-mark-read.ts`
- Test: `chat-template.test.ts`

- [ ] **Step 1: Sinkron kontrak** (baris `chat`)

- [ ] **Step 2: Tulis tes yang gagal**

```ts
expect(fillTemplate('Setelah dumping, pindah ke {loader}', { loader: 'EX-04' })).toBe(
  'Setelah dumping, pindah ke EX-04',
)
expect(fillTemplate('Peledakan jam {jam}.', {})).toBe('Peledakan jam {jam}.') // isian kosong dibiarkan, server menolak
expect(defaultJam(new Date('2026-11-05T01:00:00Z'))).toBe('09.30') // WITA + 30 menit (QUICK_TIME_OFFSET_MIN)
expect(hasUnfilled('Hati-hati di {lokasi}')).toBe(true)
```

- [ ] **Step 3: Jalankan, pastikan gagal** Run: `fnm exec --using=26.12.1 make test` Expected: FAIL.

- [ ] **Step 4: Implementasi**

Port `components/chat/chat-view.tsx` (382): `ChatView` 50-183 -> `chat-page` + `conversation-list` (cari, badge belum dibaca, kanal broadcast di atas); `Thread` 184-382 -> `thread` + `thread-messages` ("Muat pesan lama") + `quick-replies` + `composer`; `fillTemplate` 46-48 + isian `{loader}` (loader fleet aktif, default yang pertama), `{lokasi}` (`loc` unit live, selector per unit), `{jam}` -> `chat-template.ts`; tandai dibaca saat thread unit terbuka dan saat pesan operator baru masuk (`use-mark-read.ts`). State: daftar kosong/error; thread "Pilih percakapan"; thread kosong "Belum ada pesan".

- [ ] **Step 5: Jalankan, pastikan lulus** Run: `fnm exec --using=26.12.1 make check` Expected: PASS.

- [ ] **Step 6: Cek browser**

Dispatcher buka `unit:DT-204`, kirim "Siap, laksanakan" (klik dua kali cepat) -> satu pesan; tablet DT-204 (konteks browser kedua, P5) menerima; balasan tablet muncul di thread < 2 detik + badge di daftar; status "dibaca" muncul setelah tablet membaca; broadcast F2 -> banner di tablet unit F2. E2E: ikut tes lama #9 (tugas 16).

- [ ] **Step 7: Commit**

```bash
git add contract apps/web/src/lib/api/schema.gen.ts apps/web/src/app/(control)/chat apps/web/src/components/chat apps/web/messages
git commit -m "feat(chat): port the communication page"
```

### Task 6: Produksi (`/production`) dan BBM (`/fuel`)

- Endpoint: `GET /api/production?period=`, `GET /api/production/cycles?unit=&period=` (infinite), `GET /api/fuel?period=`, `GET /api/fuel/units/{id}/hourly?period=`. Tanpa event live (data periode).

**Files:**
- Create: `apps/web/src/app/(control)/production/page.tsx`, `apps/web/src/app/(control)/fuel/page.tsx`; `apps/web/src/components/production/{production-page,production-charts,ritase-table,suspect-list,unit-cycles-sheet}.tsx`, `production-chart-options.ts`; `apps/web/src/components/fuel/{fuel-page,fuel-units-table,fuel-fleets-table,refuels-table,fuel-hourly-chart}.tsx`, `fuel-rows.ts`
- Test: `production-chart-options.test.ts`, `fuel-rows.test.ts`

- [ ] **Step 1: Sinkron kontrak** (baris `production` dan `fuel`)

- [ ] **Step 2: Tulis tes yang gagal**

```ts
it('daily options put OB volume as bars and the day target as a line, per material')
it('excavator productivity uses perHour and skips null')
expect(rankByWaste(units).map((u) => u.unitId)).toEqual(['DT-106', 'DT-101']) // deviasi tertinggi dulu (A9)
expect(refuelFlag({ deviationPct: 18.8 }, 5)).toBe('check')
expect(refuelFlag({ deviationPct: -5 }, 5)).toBe('ok')
```

- [ ] **Step 3: Jalankan, pastikan gagal** Run: `fnm exec --using=26.12.1 make test` Expected: FAIL.

- [ ] **Step 4: Implementasi**

Port `components/reports/production-view.tsx` (371; `ProductionView` 89-300, `UnitCycles` 301-371) dan `components/reports/fuel-view.tsx` (297; `FuelView` 54-297 dipecah per tabel/grafik). Klik angka ritase unit membuka `unit-cycles-sheet` (A8 kriteria). Baris isi ulang yang perlu dicek: ikon + label "Perlu dicek" + warna token (bukan warna saja). Teks penjelasan flow meter dari A9. State per bagian.

- [ ] **Step 5: Jalankan, pastikan lulus** Run: `fnm exec --using=26.12.1 make check` Expected: PASS.

- [ ] **Step 6: Cek browser**

`/production` periode 7d: 3 grafik, klik ritase DT-201 -> daftar rit + "Muat lagi". `/fuel` 30d: ranking boros, baris isi ulang bertanda, klik unit -> grafik fuel rate per jam. Bandingkan angka dengan demo lama untuk periode yang sama. E2E: ikut #9.

- [ ] **Step 7: Commit**

```bash
git add contract apps/web/src/lib/api/schema.gen.ts apps/web/src/app/(control)/production apps/web/src/app/(control)/fuel apps/web/src/components/production apps/web/src/components/fuel apps/web/messages
git commit -m "feat(reports): port the production and fuel pages"
```

### Task 7: Safety (`/safety`)

- Endpoint: `GET /api/safety?period=`, `PATCH /api/safety/overspeed/{id}` (`acknowledged`, `coached`, `closed` + catatan).
- Event live: `alert` tipe `overspeed`/`geofence_violation` -> `["safety"]`.

**Files:**
- Create: `apps/web/src/app/(control)/safety/page.tsx`; `apps/web/src/components/safety/{safety-page,safety-counts,overspeed-table,overspeed-action-dialog,operator-scores,zone-violations}.tsx`, `safety-rows.ts`; `apps/web/src/components/map/points-map.tsx` (kalau P5 belum punya)
- Test: `safety-rows.test.ts`

- [ ] **Step 1: Sinkron kontrak** (baris `safety`)

- [ ] **Step 2: Tulis tes yang gagal**

```ts
expect(severityLabelKey('major')).toBe('safety.severity.major')
expect(canAct({ status: 'closed' })).toBe(false)
expect(canAct({ status: 'new' })).toBe(true)
expect(pointsFeature(events).features[0].properties.severity).toBe('critical')
```

- [ ] **Step 3: Jalankan, pastikan gagal** Run: `fnm exec --using=26.12.1 make test` Expected: FAIL.

- [ ] **Step 4: Implementasi**

Port `components/reports/safety-view.tsx` (306; `SafetyView` 70-306) dan `components/map/points-map.tsx` (91, lewat `lib/map` P4, warna tingkat dari token). Tombol "Sudah dibina" membuka dialog catatan.

- [ ] **Step 5: Jalankan, pastikan lulus** Run: `fnm exec --using=26.12.1 make check` Expected: PASS.

- [ ] **Step 6: Cek browser**

Login safety: tandai satu overspeed "Sudah dibina" + catatan -> status baris berubah; di tab lain `/alerts` alert overspeed itu hilang dari filter Terbuka tanpa reload (Review Focus P6 nomor 3). Peta titik tampil. E2E: ikut #9.

- [ ] **Step 7: Commit**

```bash
git add contract apps/web/src/lib/api/schema.gen.ts apps/web/src/app/(control)/safety apps/web/src/components/safety apps/web/src/components/map apps/web/messages
git commit -m "feat(safety): port the safety page"
```

### Task 8: Ringkasan (`/overview`) + statistik breakdown

- Endpoint: `GET /api/reports/overview?period=` (poll 30 detik), `GET /api/breakdowns/stats?period=30d` (panel di `/maintenance`).

**Files:**
- Create: `apps/web/src/app/(control)/overview/page.tsx`; `apps/web/src/components/overview/{overview-page,overview-hero,overview-kpis,overview-charts,constraints-list}.tsx`, `overview-chart-options.ts`; `apps/web/src/components/breakdowns/breakdown-stats.tsx`, `breakdown-stats-options.ts`
- Modify: `apps/web/src/components/breakdowns/breakdowns-page.tsx` (pasang panel statistik)
- Test: `overview-chart-options.test.ts`, `breakdown-stats-options.test.ts`

- [ ] **Step 1: Sinkron kontrak** (baris `overview`)

- [ ] **Step 2: Tulis tes yang gagal**

```ts
it('shift and today bucket per hour, longer periods per day')
expect(targetPerBucket({ OB: 12500, COAL: 2000 }, 'hour').OB).toBeCloseTo(1041.67, 2) // per shift / 12
expect(targetPerBucket({ OB: 12500, COAL: 2000 }, 'day').OB).toBe(25000) // per shift x 2
it('cycle time stacks queue_load, load, haul, queue_dump, dump, return in minutes')
expect(constraintMessage({ kind: 'queue', subject: 'EX-02', hours: 3.1, detail: null })).toEqual({
  key: 'overview.constraint.queue',
  values: { subject: 'EX-02', hours: 3.1 },
})
```

- [ ] **Step 3: Jalankan, pastikan gagal** Run: `fnm exec --using=26.12.1 make test` Expected: FAIL.

- [ ] **Step 4: Implementasi**

Port `components/reports/overview-view.tsx` (441; `Hero` 53-81, `Kpi` 82-108, `OverviewView` 109-441 dengan 4 builder grafik 141-260 ke `overview-chart-options.ts`) dan `components/breakdowns/breakdown-stats.tsx` (112). Garis target per bucket dari `targetPerShift` API (dulu angka 25.000 dan 12.500/12 tertulis di UI). Teks kendala dari messages + `localizeData` untuk `detail`.

- [ ] **Step 5: Jalankan, pastikan lulus** Run: `fnm exec --using=26.12.1 make check` Expected: PASS.

- [ ] **Step 6: Cek browser**

Manager: `/overview` hari ini (per jam) dan 7d (per hari, target 25.000); angka produksi OB sama dengan Laporan Produksi untuk periode yang sama (setelah tugas 9, cek ulang). `/maintenance`: MTTR, MTBF, PA per unit, grafik kategori. E2E: ikut #9.

- [ ] **Step 7: Commit**

```bash
git add contract apps/web/src/lib/api/schema.gen.ts apps/web/src/app/(control)/overview apps/web/src/components/overview apps/web/src/components/breakdowns apps/web/messages
git commit -m "feat(overview): port the overview page and breakdown statistics"
```

### Task 9: Laporan (`/reports`) + Excel + cetak

- Endpoint: `GET /api/reports/{type}?period=&lang=<locale>` (pratinjau; judul, header, label periode sudah dalam bahasa aktif dari BE), link unduh `/api/reports/{type}?period=&format=xlsx&lang=<locale>` (`<a download>`, lewat proxy P4), cetak `window.print()`.
- Cetak: token terang `@media print` (P4), rail, topbar, kontrol `print:hidden` (tambahkan di komponen shell P4 kalau belum), kop: logo + nama site (sumber sama dengan TopBar P4) + judul + periode.

**Files:**
- Create: `apps/web/src/app/(control)/reports/page.tsx`; `apps/web/src/components/reports/{reports-page,report-picker,report-document,report-letterhead,report-sheet-table}.tsx`, `report-cell.ts`, `excel-url.ts`
- Create: `e2e/reports.spec.ts`
- Test: `report-cell.test.ts`, `excel-url.test.ts`

- [ ] **Step 1: Sinkron kontrak** (baris `reports`)

- [ ] **Step 2: Tulis tes yang gagal**

```ts
expect(excelUrl('production', '30d', 'en')).toBe('/api/reports/production?period=30d&format=xlsx&lang=en')
expect(formatCell(0.912, 'pct', 'id')).toBe('91,2%')
expect(formatCell(12500, 'int', 'en')).toBe('12,500')
expect(formatCell(null, 'int', 'id')).toBe('-')
expect(formatCell('2026-11-04T22:00:00.000Z', 'datetime', 'id')).toBe('05 Nov 2026 06.00') // WITA lewat formatWita
expect(isNumeric('dec1')).toBe(true)
expect(isNumeric('datetime')).toBe(false) // rata kanan/kiri
```

- [ ] **Step 3: Jalankan, pastikan gagal** Run: `fnm exec --using=26.12.1 make test` Expected: FAIL.

- [ ] **Step 4: Implementasi**

Port `components/reports/reports-view.tsx` (177): `cell` 36-47 -> `report-cell.ts` (kunci `format` dari kontrak, bukan string numFmt Excel); tombol jenis + `PeriodFilter` -> `report-picker`; kop 108-121 -> `report-letterhead`; tabel 122-172 -> `report-sheet-table` (judul bagian `break-after-avoid`, tiap `<tr>` `break-inside-avoid`, section tanpa `break-inside-avoid-page` supaya halaman 1 tidak kosong, overflow tampil saat cetak; layar 50 baris pertama + "Tampilkan semua", baris sisanya `hidden print:table-row` jadi PDF tetap lengkap). Label tombol jenis dari messages; isi lembar dari API.

- [ ] **Step 5: Tulis e2e**

`e2e/reports.spec.ts`: (a) tes lama #10 "Excel laporan berbahasa Inggris": cookie `NEXT_LOCALE=en`, login admin, `page.request.get(<href tombol Export Excel>)` untuk production 30d -> 200, `content-disposition` cocok `/daily-production-report/`; (b) cetak: `page.emulateMedia({ media: "print" })` -> navigasi rail tersembunyi, kop terlihat.

- [ ] **Step 6: Jalankan, pastikan lulus** Run: `fnm exec --using=26.12.1 make check` lalu `fnm exec --using=26.12.1 make e2e` Expected: PASS.

- [ ] **Step 7: Cek browser**

Production 30d: pratinjau ID; ganti EN -> header Inggris; unduh dua bahasa (`laporan-produksi-harian.xlsx`, `daily-production-report.xlsx`) dan buka di Numbers; print preview A4 landscape terang, tabel tidak terpotong. Screenshot print ke `.capture/p7/reports-print.png`.

- [ ] **Step 8: Commit**

```bash
git add contract apps/web/src/lib/api/schema.gen.ts apps/web/src/app/(control)/reports apps/web/src/components/reports apps/web/src/components/shell apps/web/messages e2e/reports.spec.ts
git commit -m "feat(reports): port the report page with excel download and print view"
```

### Task 10: Demo Panel + tur otomatis

- Endpoint: `GET /api/demo/status` (public; panel dipasang di layout `(control)` cuma kalau `enabled`), `GET /api/demo/scenarios`, `POST /api/demo/scenarios/{id}/run`, `POST /api/demo/speed`, `POST /api/demo/weather`, `POST /api/demo/reset`.
- Event live: `clock` (kecepatan/jeda dari store), `order_updated` `reset` -> invalidasi semua (tugas 1).
- Buka/tutup `Ctrl+Shift+D`, `Esc`; tur `?tour=1` di `/live`.
- Kode error: `DEMO_ALREADY_ACTIVE`, `SCENARIO_NOT_RUNNABLE`.

**Files:**
- Create: `apps/web/src/components/demo/{demo-panel,scenario-list,sim-controls,tour-runner}.tsx`, `tour-steps.ts`, `tour-schedule.ts`
- Modify: layout `apps/web/src/app/(control)/layout.tsx` (pasang panel + tur)
- Create: `e2e/support/demo.ts`, `e2e/demo.spec.ts`; Modify: `e2e/dispatch.spec.ts` (`beforeAll` reset)
- Test: `tour-schedule.test.ts`

- [ ] **Step 1: Sinkron kontrak** (baris `demo`)

- [ ] **Step 2: Tulis tes yang gagal**

```ts
expect(dueSteps(STEPS, { startedAt: 0, next: 0 }, 50_000).map((s) => s.at)).toContain(50_000) // pindah ke /alerts
expect(dueSteps(STEPS, { startedAt: 0, next: 3 }, 1_000)).toEqual([])
expect(SPEEDS).toEqual([1, 2, 5, 10])
```

- [ ] **Step 3: Jalankan, pastikan gagal** Run: `fnm exec --using=26.12.1 make test` Expected: FAIL.

- [ ] **Step 4: Implementasi**

Port `components/demo/demo-panel.tsx` (167; `DemoPanel` 18-167 -> panel + `scenario-list` + `sim-controls`: Jeda, x1, x2, x5, x10, cuaca cerah/hujan, reset dengan konfirmasi) dan `components/demo/tour-runner.tsx` (157; `STEPS` 35-89 -> `tour-steps.ts`, penjadwal -> `tour-schedule.ts`). Peta diakses lewat context/store peta P5, bukan `window.__fmsMap` (D20); progres tur tetap `sessionStorage` `fms.tour`. Teks skenario dari API lewat `localizeData`.

- [ ] **Step 5: Tulis e2e**

`e2e/support/demo.ts` `resetDemo(request)` (speed 1, tidak jeda, reset). `e2e/demo.spec.ts`, `beforeAll`/`afterAll` reset: (a) tes lama #3 "SCN-01 memunculkan alert breakdown DT-204": login dispatcher, jalankan SCN-01, di `/live` teks `DT-204` breakdown dan `KM 5,0` terlihat dalam 120 detik; (b) tes lama #4 "SCN-05 saran dispatch bisa disetujui": jalankan SCN-05, `/dispatch`, tombol "Setujui saran" terlihat dalam 120 detik, diklik, lalu hilang dalam 30 detik. Tambah `resetDemo` di `beforeAll` `e2e/dispatch.spec.ts`.

- [ ] **Step 6: Jalankan, pastikan lulus** Run: `fnm exec --using=26.12.1 make check` lalu `fnm exec --using=26.12.1 make e2e` Expected: PASS.

- [ ] **Step 7: Cek browser**

`Ctrl+Shift+D` membuka panel; SCN-04 di x10 -> broadcast hujan di tablet, sekitar 18 detik kemudian BC06; reset menutup alert dan semua halaman yang terbuka memuat ulang datanya; `/live?tour=1` berjalan 75 sampai 90 detik sampai logo.

- [ ] **Step 8: Commit**

```bash
git add contract apps/web/src/lib/api/schema.gen.ts apps/web/src/components/demo apps/web/src/app/(control)/layout.tsx apps/web/messages e2e
git commit -m "feat(demo): port the demo panel and guided tour"
```

### Task 11: Editor geofence (`/geofences`, tab Geofence)

- Endpoint: `GET /api/site/geofences` (P3), `POST /api/site/geofences`, `PATCH/DELETE /api/site/geofences/{id}`, `GET /api/fleets` (pilihan material dan excavator).
- Event live: `site_changed` `geofence` -> `["geofences"]`.
- Kode error: `GEOFENCE_INVALID_SHAPE`, `GEOFENCE_LOADER_TYPE`, `GEOFENCE_BUILTIN`, `GEOFENCE_HAS_HISTORY`.

**Files:**
- Create: `apps/web/src/app/(control)/geofences/page.tsx`; `apps/web/src/components/geofences/{editor-page,geofence-tab,geofence-list,editor-toolbar,geofence-form,editor-map}.tsx`, `use-geofence-editor.ts`, `geofence-mutations.ts`, `editor-map-sources.ts`, `draft-features.ts`, `draw.ts`, `labels.ts`
- Create: `e2e/editor.spec.ts`
- Test: `draw.test.ts`, `draft-features.test.ts`, `use-geofence-editor.test.ts` (reducer murni)

- [ ] **Step 1: Sinkron kontrak** (baris `geofences`)

- [ ] **Step 2: Tulis tes yang gagal**

```ts
expect(circleRing([116.85, -0.62], 100)).toHaveLength(48) // CIRCLE_STEPS
expect(toPolygon(draft4)?.coordinates[0].at(-1)).toEqual(draft4.ring[0]) // cincin ditutup
expect(selfIntersects(bowTie)).toBe(true)
expect(removeAt(triangle, 0)).toHaveLength(3) // minimal 3 titik
expect(areaM2({ shape: 'circle', center: [116.85, -0.62], radiusM: 100, closed: true })).toBeCloseTo(
  31415.9,
  1,
)
expect(editorReducer(idle, { type: 'select', id: 'GF-LZ-01' })).toEqual({
  kind: 'edit',
  id: 'GF-LZ-01',
  shape: false,
})
```

- [ ] **Step 3: Jalankan, pastikan gagal** Run: `fnm exec --using=26.12.1 make test` Expected: FAIL.

- [ ] **Step 4: Implementasi**

Port `components/geofences/editor-view.tsx` (522; `EditorView` 50-466 -> `editor-page` (tab `role="tab"` "Geofence" dan "Rute") + `geofence-tab` + `geofence-list` + reducer `use-geofence-editor.ts` + `geofence-mutations.ts`; `ToolButton`, `MapHint` 467-522 -> `editor-toolbar`), `editor-map.tsx` (447; `draftFeatures` 54-87 -> `draft-features.ts`, sumber/layer -> `editor-map-sources.ts`, setData draft cuma saat mouse bergerak), `geofence-form.tsx` (197), `draw.ts` (95), `labels.ts` (49, label tipe jadi kunci messages), `notify.ts` diganti toast biasa. Hapus cuma untuk geofence buatan editor; tombol hapus geofence site disabled dengan penjelasan.

- [ ] **Step 5: Tulis e2e**

`e2e/editor.spec.ts` bagian 1 dari tes lama #5: login dispatcher, `/geofences`, canvas peta terlihat, klik "Area Front EX-01" -> field "Nama" bernilai `Area Front EX-01`.

- [ ] **Step 6: Jalankan, pastikan lulus** Run: `fnm exec --using=26.12.1 make check` lalu `fnm exec --using=26.12.1 make e2e` Expected: PASS.

- [ ] **Step 7: Cek browser**

Gambar polygon 4 titik, tutup, nama "Zona uji", tipe speed_zone, batas 20, simpan -> muncul di daftar dengan kode `GF-SZ-E..`; geser titik, simpan; matikan aktif; hapus; coba polygon silang -> pesan bentuk tidak valid sebelum simpan; lingkaran radius 100 m. Di HP: tap menambah titik.

- [ ] **Step 8: Commit**

```bash
git add contract apps/web/src/lib/api/schema.gen.ts apps/web/src/app/(control)/geofences apps/web/src/components/geofences apps/web/messages e2e/editor.spec.ts
git commit -m "feat(editor): port the geofence editor"
```

### Task 12: Editor rute (`/geofences`, tab Rute)

- Endpoint: `GET /api/site/routes` (P3), `POST /api/site/routes/preview`, `POST /api/site/routes`, `DELETE /api/site/routes/{id}`, `POST /api/site/routes/{id}/send` (key; hasil `skipped[].code` diterjemahkan lewat `errors.*`), nama titik dari `/map/road-nodes.geojson` (aset statis P4), `GET /api/units`, `GET /api/fleets`.
- Event live: `site_changed` `route` -> `["routes"]`.
- Kode error: `ROUTE_UNKNOWN_NODE`, `NO_ROUTE`, `ROUTE_BUILTIN`, `ROUTE_USED`, `ROUTE_NO_UNITS`, ditambah kode dispatch di `skipped`.

**Files:**
- Create: `apps/web/src/components/geofences/{route-tab,route-list,route-stops,route-panel,route-send-form}.tsx`, `use-route-editor.ts`, `use-node-names.ts`, `route-stops.ts`
- Modify: `apps/web/src/components/geofences/editor-page.tsx`, `editor-map.tsx` (lapisan rute), `e2e/editor.spec.ts`
- Test: `route-stops.test.ts`

- [ ] **Step 1: Sinkron kontrak** (baris `routes`)

- [ ] **Step 2: Tulis tes yang gagal**

```ts
expect(pickStop(NO_STOPS, 'from', 'LP01')).toEqual({ from: 'LP01', via: [], to: null })
expect(addVia({ from: 'LP01', via: [], to: 'DP_T1' }, 'J1').via).toEqual(['J1'])
expect(addVia(withVia(8), 'J9').via).toHaveLength(8) // maks 8 waypoint
expect(canPreview({ from: 'LP01', via: [], to: 'LP01' })).toBe(false) // asal = tujuan tanpa waypoint
```

- [ ] **Step 3: Jalankan, pastikan gagal** Run: `fnm exec --using=26.12.1 make test` Expected: FAIL.

- [ ] **Step 4: Implementasi**

Port `components/geofences/route-panel.tsx` (570): `useNodeNames` 51-67, `useRouteEditor` 68-168, `RouteList` 169-223, `StopRow` 224-264, `RoutePanel` 265-459, `SendForm` 460-570. Hasil kirim menampilkan unit terkirim dan yang dilewati beserta alasannya.

- [ ] **Step 5: Tulis e2e**

Tambah bagian 2 tes lama #5 di `e2e/editor.spec.ts`: klik tab "Rute" -> tombol "Rute baru" terlihat.

- [ ] **Step 6: Jalankan, pastikan lulus** Run: `fnm exec --using=26.12.1 make check` lalu `fnm exec --using=26.12.1 make e2e` Expected: PASS.

- [ ] **Step 7: Cek browser**

Rute baru LP01 ke DP_T1 lewat peta, garis preview + panjang + ETA, tambah waypoint, simpan "Rute uji"; kirim ke DT-201 -> tablet DT-201 dapat kartu perintah dan setelah diterima garis rute tampil (A5); hapus rute yang belum dikirim berhasil, yang sudah dikirim menampilkan pesan `ROUTE_USED`.

- [ ] **Step 8: Commit**

```bash
git add contract apps/web/src/lib/api/schema.gen.ts apps/web/src/components/geofences apps/web/messages e2e/editor.spec.ts
git commit -m "feat(editor): port the route editor"
```

### Task 13: Playback (`/playback`) + Kamera (`/cameras`)

Cuma butuh kontrak P3 (`units`), jadi boleh dikerjakan lebih awal saat tugas lain menunggu baris CONTRACT-LOG.

- Playback: `GET /api/units`, `GET /api/units/{id}/track?hours=` (maks 24); `?unit=`; default unit = unit terpilih di store live, kalau tidak ada dump truck pertama (bukan DT-204 hardcode). Perbaikan hotspot lama: kursor peta dan marker grafik digerakkan lewat ref di loop `requestAnimationFrame`, state indeks React di-commit maks 10 kali per detik (`PLAYBACK_UI_HZ = 10`).
- Kamera: daftar CCTV dari `/map/cameras.geojson` (aset statis P4), dashcam dari `GET /api/units` (`hasDashcam`, pilih unit, default unit terpilih di store atau dashcam pertama), video opsional dari `public/media/cameras/<id>.mp4` dibaca server component dengan `node:fs/promises` `readdir` (folder tidak ada = tanpa video, tanpa request 404 di browser), jam tile WITA dari `use-site-tick`. Stream dummy HLS CCTV tol (`DEMO_STREAMS` + `hls.js` di repo demo) tidak dibawa; kamera asli masuk lewat media gateway. 8 mp4 demo siap pakai bisa disalin dari `apps/web/public/media/cameras/` repo demo; nama kamera sudah tertempel di video (`scripts/cctv.sh`), jadi tile video lokal menyembunyikan label nama app dan menampilkan jam live gaya CCTV di kiri atas (badge Live tetap). Klik tile = modal tampilan besar (`camera-dialog.tsx`: layar penuh, peta lokasi CCTV atau info unit dashcam + peta mini, sebelumnya/berikutnya).

**Files:**
- Create: `apps/web/src/app/(control)/playback/page.tsx`; `apps/web/src/components/playback/{playback-page,playback-map,playback-controls}.tsx`, `use-playback-clock.ts`, `playback-chart-options.ts`, `track.ts`
- Create: `apps/web/src/app/(control)/cameras/page.tsx`; `apps/web/src/components/cameras/{camera-grid,camera-screen,camera-dialog,dashcam-picker}.tsx`, `camera-tiles.ts`
- Test: `track.test.ts` (3 kasus lama), `use-playback-clock.test.ts` (penjadwal murni), `camera-tiles.test.ts`

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// track.test.ts: port perspective-fms/apps/web/src/components/playback/track.test.ts (trackLines gabung/pisah, nearestPoint)
expect(commitTimes(frames60fpsFor1s, 10)).toHaveLength(10) // state maks 10 kali per detik
expect(indexAt(points, startT + 30_000 * 30)).toBe(expectedIdx) // x30
expect(tilesFor(cctv, units, new Set(['CAM-01.mp4'])).find((t) => t.id === 'CAM-01')?.video).toBe(
  '/media/cameras/CAM-01.mp4',
)
expect(tilesFor(cctv, units, new Set()).every((t) => t.video === null)).toBe(true)
```

- [ ] **Step 2: Jalankan, pastikan gagal** Run: `fnm exec --using=26.12.1 make test` Expected: FAIL.

- [ ] **Step 3: Implementasi**

Port `components/playback/playback-view.tsx` (348; `PlaybackView` 47-348 -> page + map + controls + clock hook) dan `track.ts` (62), `app/(app)/cameras/page.tsx` (46) + `components/cameras/camera-grid.tsx` (68). Status tile = ikon + label ("Live"/"Belum tersambung"), bukan warna saja.

- [ ] **Step 4: Jalankan, pastikan lulus** Run: `fnm exec --using=26.12.1 make check` Expected: PASS.

- [ ] **Step 5: Cek browser**

Playback DT-201 2 jam: jejak berwarna speed, titik kejadian, play x30 halus, geser scrubber -> kursor ikut tanpa lag; kosong: "Belum ada jejak di rentang ini". Kamera tanpa video: 6 tile placeholder rapi + pemilih dashcam (A13); taruh satu mp4 di `public/media/cameras/` -> tile memutar video tanpa suara. E2E: ikut #9.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/app/(control)/playback apps/web/src/app/(control)/cameras apps/web/src/components/playback apps/web/src/components/cameras apps/web/messages
git commit -m "feat(playback): port the playback and camera pages"
```

### Task 14: Master Data (`/master`)

- Endpoint: `GET /api/master/overview` (P3), `PATCH /api/site/geofences/{id}` (`isActive`, `speedLimitKmh`).
- Event live: `site_changed` `geofence` -> `["master"]`.

**Files:**
- Create: `apps/web/src/app/(control)/master/page.tsx`; `apps/web/src/components/master/{master-page,units-tab,operators-tab,geofences-tab,roads-tab,delay-codes-tab}.tsx`, `simper.ts`
- Test: `simper.test.ts`

- [ ] **Step 1: Tulis tes yang gagal**

```ts
expect(simperState('2026-12-01', new Date('2026-11-05T01:00:00Z'))).toEqual({ daysLeft: 26, warn: true }) // < 30 hari (A15)
expect(simperState('2027-03-01', new Date('2026-11-05T01:00:00Z')).warn).toBe(false)
expect(simperState('2026-11-01', new Date('2026-11-05T01:00:00Z')).expired).toBe(true)
```

- [ ] **Step 2: Jalankan, pastikan gagal** Run: `fnm exec --using=26.12.1 make test` Expected: FAIL.

- [ ] **Step 3: Implementasi**

Port `components/master/master-view.tsx` (336; `MasterView` 94-336 dipecah per tab), tab buatan tangan diganti `Tabs` shadcn; perangkat unit (GPS, flow meter, dashcam, tablet) tampil ikon + label; SIMPER mau habis bertanda ikon + label; jaringan jalan baca saja (tidak ada endpoint ubah, sama dengan lama).

- [ ] **Step 4: Jalankan, pastikan lulus** Run: `fnm exec --using=26.12.1 make check` Expected: PASS.

- [ ] **Step 5: Cek browser**

Manager: matikan GF-SZ-J1 di tab geofence -> `/geofences` menampilkan nonaktif tanpa reload; ubah batas speed; SIMPER bertanda. E2E: ikut #9.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/app/(control)/master apps/web/src/components/master apps/web/messages
git commit -m "feat(master): port the master data page"
```

### Task 15: Pengaturan (`/settings`)

- Endpoint: `GET /api/settings` (P3), `PUT /api/settings` (P6). Event live: `site_changed` `rules` -> `["settings"]`. Cuma admin (guard P4).

**Files:**
- Create: `apps/web/src/app/(control)/settings/page.tsx`; `apps/web/src/components/settings/{settings-page,number-row,targets-section}.tsx`, `settings-fields.ts`, `settings-form.ts`
- Create: `e2e/settings.spec.ts`
- Test: `settings-form.test.ts`

- [ ] **Step 1: Sinkron kontrak** (baris `settings`)

- [ ] **Step 2: Tulis tes yang gagal**

```ts
expect(validateField({ group: 'overspeed', key: 'tolerance_kmh' }, '16')).toBe('max') // 0..15
expect(validateField({ group: 'offline', key: 'timeout_s' }, '10')).toBe('min') // 15..600
expect(toPayload(form).rules.idle.min_minutes).toBe(7)
expect(toForm(defaults).rules.overspeed.tolerance_kmh).toBe('3')
```

- [ ] **Step 3: Jalankan, pastikan gagal** Run: `fnm exec --using=26.12.1 make test` Expected: FAIL.

- [ ] **Step 4: Implementasi**

Port `components/settings/settings-view.tsx` (362): `SECTIONS` 40-124 -> `settings-fields.ts` (rentang sama dengan `ruleOverridesSchema`: toleransi 0..15, durasi 1..60, idle 1..60, deviasi 1..50, selisih isi 1..30, offline 15..600; target 0..1.000.000), `toForm`/`num` 136-147 -> `settings-form.ts`, `NumberRow` 323-362, target per material; "Kembalikan default"; tampil terakhir diubah oleh/kapan.

- [ ] **Step 5: Tulis e2e**

`e2e/settings.spec.ts` = tes lama #6: login admin, `/settings`, "Toleransi" bernilai `3`, "Ambang idle" bernilai `5`; ubah ambang idle ke 7, simpan, reload -> 7; "Kembalikan default", simpan -> 5.

- [ ] **Step 6: Jalankan, pastikan lulus** Run: `fnm exec --using=26.12.1 make check` lalu `fnm exec --using=26.12.1 make e2e` Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add contract apps/web/src/lib/api/schema.gen.ts apps/web/src/app/(control)/settings apps/web/src/components/settings apps/web/messages e2e/settings.spec.ts
git commit -m "feat(settings): port the settings page"
```

### Task 16: Gerbang P7, docs, merge

**Files:**
- Create: `e2e/i18n-pages.spec.ts`
- Modify: `README.md`, `CLAUDE.md` (bagian proyek), `docs/DOCS-MAP.md`, `docs/PROGRESS.md`, `docs/TODO.md`, `.claude/skills/port-web-page/SKILL.md`

- [ ] **Step 1: E2E semua halaman Inggris**

`e2e/i18n-pages.spec.ts` = tes lama #9: cookie `NEXT_LOCALE=en`, login admin, buka 14 URL di Global Constraints + `/live`, tunggu konten tiap halaman lewat locator, baris teks tidak cocok regex `INDONESIAN` (port `perspective-fms/e2e/i18n.spec.ts:29-30` dengan pengecualian nama tempat baris 81); page guard menangkap error hydration.

- [ ] **Step 2: Gerbang**

Run satu per satu: `fnm exec --using=26.12.1 make check`, `fnm exec --using=26.12.1 make contract-check`, `fnm exec --using=26.12.1 make e2e`.
Expected: semua exit 0 (desktop dan mobile).

- [ ] **Step 3: Peta tes lama untuk P8**

Tulis di `docs/PROGRESS.md`: #1 login salah, #2 peta live, #7 default ID, #8 error ikut bahasa -> spec P4/P5; #3 SCN-01 dan #4 SCN-05 -> `e2e/demo.spec.ts`; #5 editor + Rute -> `e2e/editor.spec.ts`; #6 pengaturan -> `e2e/settings.spec.ts`; #9 15 layar EN -> `e2e/i18n-pages.spec.ts`; #10 Excel EN -> `e2e/reports.spec.ts`; #11 tablet EN -> spec P5. Tambahan: `e2e/dispatch.spec.ts`.

- [ ] **Step 4: Docs**

README: daftar halaman. CLAUDE.md: aturan `applyLiveEvent` (tanpa event `window`), key idempotency, pola pecah halaman. DOCS-MAP: folder komponen baru. TODO: utang (mini map di drawer alert A7 belum ada sejak repo lama, terjemahan data bebas D18). PROGRESS: entri P7 + Asumsi di bawah. Skill `port-web-page`: tambah langkah sinkron kontrak + tabel query key (buat lewat `write-skill` kalau belum ada). Jalankan agen `docs-sync`, perbaiki temuannya.

- [ ] **Step 5: Commit + merge**

```bash
git add e2e/i18n-pages.spec.ts README.md CLAUDE.md docs .claude/skills
git commit -m "docs: describe the p7 pages and close the phase"
git checkout dev
git merge --no-ff feat/p7-fe-pages -m "chore: merge p7 fe pages"
```

## Interface baru untuk master plan

- `fe-fms`: `queryKeysFor(event)` dan `applyLiveEvent(queryClient, event)` (`apps/web/src/lib/live/query-sync.ts`, pengganti event `fms:*`), `newIdempotencyKey()` (`apps/web/src/lib/api/idempotency.ts`), `usePeriod()` + `PeriodFilter`, `Chart` (`apps/web/src/components/charts/chart.tsx`) kalau P4/P5 belum membuatnya, helper e2e `resetDemo(request)` (`e2e/support/demo.ts`).
- Butuh dari `be-fms` (sudah di P6): `GET /api/demo/status`, parameter `lang` laporan, `payloadPerTruck` di papan dispatch, `targetPerShift` di ringkasan, `skipped[].code` di kirim rute.

## Asumsi

- P4 sudah membuat app shell, guard per menu key, `localizeData`, codemod i18n, `lib/format`, `lib/domain`, store live + `siteNow()`, sinkron kontrak; P5 sudah membuat connector SSE, toaster, peta live + context peta. Nama yang beda dipakai apa adanya dan dicatat di `docs/PROGRESS.md`.
- Pratinjau laporan memakai teks dari BE (parameter `lang`), jadi tampilan = file Excel; kunci messages FE cuma untuk tombol dan kontrol.
- Layar Laporan tetap gelap di layar dan terang saat dicetak (perilaku lama).
- Tes e2e yang butuh skenario demo (#3, #4) ditulis setelah modul demo ada (tugas 10), karena spec tidak boleh `skip`.
- Drag dan drop dispatch tetap ada di desktop; menu "Pindah ke fleet" ditambah untuk sentuh, keyboard, dan e2e mobile.
