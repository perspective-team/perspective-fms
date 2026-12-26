# 04. Arsitektur

Prinsip utama: **demo ini dibangun dengan arsitektur yang sama dengan produk aslinya.** Bedanya cuma sumber data: sekarang simulator, nanti GPS, flow meter, dashcam, dan tablet asli. Simulator hanya boleh menghasilkan data mentah seperti alat asli. Semua hal turunan (ritase, overspeed, idle, BBM, status) dihitung oleh worker dari data mentah itu.

## 1. Gambaran besar

```
  [simulator] ----XADD----> Redis Stream "tlm:raw" ----XREADGROUP----> [worker]
   (nanti: adapter GPS/MQTT/                                            |  deteksi geofence, ritase,
    vendor API, flow meter,                                             |  overspeed, idle, BBM,
    dashcam)                                                            |  model waktu, saran dispatch
        ^                                                               v
        |  "cmd:sim" (pub/sub)                         PostgreSQL + PostGIS (data permanen)
        |                                              Redis (status live, KPI, pub/sub)
        |                                                               |
  [web: Next.js] <------- "ui:events", "ui:unit:{id}" (pub/sub) -------+
   - halaman Control Room (React)                 
   - halaman Tablet (/tablet)                     
   - API route handler (REST)  ---> "evt:ops" (stream, ke worker) + "cmd:sim" (ke simulator)
   - SSE /api/stream & /api/tablet/stream ---> browser
```

## 2. Struktur monorepo (pnpm workspaces)

```
perspective-fms/
  apps/
    web/          Next.js (App Router): UI control room + tablet + API + SSE
    worker/       Node: proses telemetri, hitung turunan, tulis DB, publish event UI; `src/mapconv/` = konversi peta dasar
                  GeoPDF/GeoTIFF jadi tile (entry `mapconv`, jalan sebagai service compose sendiri, bagian 10)
    simulator/    Node: emulasi alat (posisi, speed, sensor BBM, payload) + skenario demo
  packages/
    domain/       Rumus & logika murni (tanpa IO): model waktu, MF, BBM, detektor ritase/overspeed/idle,
                  label lokasi, shift, format angka id-ID. Wajib ada unit test.
    shared/       Tipe & skema Zod untuk pesan (telemetri, event, SSE), nama channel Redis, loader config
    db/           Client postgres, helper SQL, script seed (master, peta, histori)
  infra/db/migrations/   Migration SQL (dbmate)
  data/site/      Peta site (GeoJSON, basemap WebP, rute)
  data/master/    Master data (JSON)
  data/brands/    Merek web, satu folder per merek `<merek>/` (nama + logo di `brand.json`, `make brand`)
  assets/brand/   File sumber logo (web memakai data/brands/)
  tools/          Generator data (Python)
  scripts/        capture screenshot, bundle worker/simulator (esbuild), render PDF docs, sample DXF, cctv.sh (nama kamera di video demo, ffmpeg)
  e2e/            Smoke test Playwright (playwright.config.ts di root)
  docs/           Spesifikasi
```

Nama package: `@fms/web`, `@fms/worker`, `@fms/simulator`, `@fms/domain`, `@fms/shared`, `@fms/db`.

## 3. Stack (sudah diputuskan, jangan diganti tanpa izin Abel)

| Area            | Pilihan                                                                           | Catatan                                                   |
| --------------- | --------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Runtime         | Node 24 LTS, TypeScript 7 strict                                                  | `tsx` buat jalanin worker/simulator saat dev              |
| Package manager | pnpm 12 workspaces                                                                | `pnpm --parallel --filter "./apps/*" dev`                 |
| Web             | Next.js versi stabil terbaru, App Router, React 19                                | `output: 'standalone'` buat Docker                        |
| Styling         | Tailwind CSS v4 + shadcn/ui (Radix)                                               | warna lewat CSS variables (token), lihat 06-design-system |
| Peta            | MapLibre GL JS v5 (lewat `react-map-gl/maplibre` atau wrapper tipis)              | tanpa tile provider, semua lokal                          |
| Geometri        | Turf.js                                                                           | point-in-polygon, jarak sepanjang garis                   |
| Grafik          | Apache ECharts                                                                    | tema dari token, aturan di 06-design-system               |
| State klien     | Zustand (data live), TanStack Query (data REST)                                   |                                                           |
| Validasi        | Zod                                                                               | semua input API & pesan Redis                             |
| DB              | PostgreSQL 16 + PostGIS 3.4, driver `postgres` (porsager), **raw SQL, tanpa ORM** | migration pakai dbmate                                    |
| Redis           | `ioredis`                                                                         | stream + pub/sub + hash                                   |
| Auth            | `iron-session` (cookie terenkripsi), `bcryptjs`                                   | level demo                                                |
| Tanggal         | `date-fns` v4 + `@date-fns/tz`                                                    | tampilan zona site (default WITA)                         |
| Excel           | `exceljs`                                                                         | PDF lewat halaman cetak                                   |
| DXF (CAD)       | `dxf-parser` 1.1.2                                                                | import rambu Site Editor S5, dibaca di server             |
| Log             | `pino`                                                                            |                                                           |
| Test            | Vitest (unit), Playwright (smoke + capture)                                       |                                                           |
| Lint/format     | Biome                                                                             | satu tool aja                                             |

## 4. Format pesan

### 4.1 Telemetri mentah (`tlm:raw`)

Satu pesan per unit per sampel (simulator: tiap 2 detik waktu simulasi, `SIM_EMIT_INTERVAL_S`; alat asli biasanya 1 sampai 10 detik).

```ts
// packages/shared/src/telemetry.ts
export type TelemetryV1 = {
  v: 1
  source: 'sim' | 'gps' | 'mdvr' | 'can'
  deviceId: string // IMEI GPS
  unitId: string // di-resolve adapter dari deviceId
  ts: string // ISO UTC, waktu di device (bukan waktu terima)
  lat: number
  lon: number
  speedKmh: number
  headingDeg: number
  gpsFix: 'ok' | 'weak' | 'none'
  ignition: boolean
  fuelInLph?: number // flow meter jalur masuk
  fuelOutLph?: number // flow meter jalur balik
  fuelTotalL?: number // totalizer kumulatif (masuk - balik)
  fuelLevelL?: number // sensor level tangki (fuel sender), liter mentah, >= 0; masih bergoyang, worker yang menghaluskan
  payload?: number // dari payload meter / timbangan, kalau ada
  hm?: number
  dms?: 'drowsy' | 'fatigue' // event AI dashcam di sampel ini: mata menutup / tanda lelah (sering menguap)
}
```

`fuelLevelL` opsional: alat tanpa sensor level tangki tidak mengirimnya. Worker menghaluskan bacaan per unit (`smoothFuelLevel` di `packages/domain/src/fuel.ts`: EMA berbasis waktu 60 detik, sampel telat/duplikat diabaikan, lompatan > 10% tangki seperti isi ulang langsung dipakai), lalu mengubahnya jadi persen kapasitas tangki dari master (`equipment_model.specs.tank_l`, `fuelLevelView`). Persen dibulatkan ke 1% dan liter ikut dibulatkan ke persen itu, supaya delta `units` tidak berubah tiap detik. Belum ada bacaan atau model tanpa `tank_l` = field tidak dikirim (UI tampil `-`).

`dms` dikirim sekali per kejadian (sampel berikutnya setelah dashcam mendeteksi). Worker membuat alert `fatigue` (`drowsy` kritis, `fatigue` peringatan, safety + dispatcher, `payload.operatorId` = operator yang login di unit, maks 1 per unit per tingkat per 10 menit, `insertAlertOnce`).

Worker harus tahan terhadap data telat dan data numpuk (device offline lalu kirim buffer): selalu pakai `ts` dari pesan, urutkan per unit, abaikan duplikat (`unitId + ts`). Sampel `gpsFix: 'none'` memakai posisi terakhir unit (posisinya sering 0,0), sensor lain (ignition, BBM, HM, payload) tetap dihitung.

### 4.2 Event operasional (`evt:ops`, stream ke worker)

Dikirim web saat ada aksi manusia: `status_set` (dari tablet/dispatcher; `eventId` opsional dari control room, ikut kunci dedupe supaya status yang sama bisa diset lagi di jam simulasi yang dijeda; `queued` = kiriman tertunda tablet, dibuang worker kalau `ts`-nya lebih tua dari perubahan status atau breakdown selesai terakhir dari control room, `LiveUnit.controlAt`), `breakdown_reported`, `breakdown_updated`, `order_created`, `order_acked`, `order_cancelled`, `fleet_assigned`, `geofence_changed`, `rules_changed`, `demo_reset`, `refuel_recorded`, `weather_changed`, `suggestion_evaluate`, `fleet_changed`, `operator_session` (`operatorId` null + `hold` = unit ditahan tanpa operator, worker berhenti mencatat operator roster sampai login baru, login operator simulasi di shift berikutnya (`onSimSession` membersihkan tanda tanpa operator), atau `demo_reset`), `session_hm_filled` (HM akhir susulan terisi, dari tablet atau Cutover shift, worker menutup alert `hm_missing`), `cycles_corrected` (ritase dikoreksi di Cutover shift; worker menulis antreannya dulu lalu menghitung ulang ritase shift berjalan), `shift_schedule_changed` (jadwal shift disimpan atau dibatalkan; worker memuat ulang dari DB, tidak ikut dedupe karena simpan lalu batal saat jam simulasi dijeda punya `ts` sama), `materials_changed` (`{ code }`, material ditambah/diubah/dihapus; worker memuat ulang material + `model_payload`), `units_changed` (`{ unitId }`, unit ditambah/diubah/dihapus di Master Data, atau HM-nya dikoreksi control room; worker `reloadUnits` mengisi ulang `ctx.units` di Map yang sama, unit baru langsung dapat state sehingga terlacak dari sampel pertama, unit nonaktif/dihapus diabaikan; tidak ikut dedupe), `road_changed` (`{ segmentIds }`, jalan/STA/rambu diubah di Site Editor; worker `reloadRoads`: batas speed jalan interpreter + rambu batas speed (`loadSpeedSigns`, `setSpeedSigns`), locator KM, simpul, titik buang, cuma ruas aktif; tidak ikut dedupe), `sim_operator_session` (`{ unitId, operatorId, action: login|logout }`, dari simulator: operator simulasi login/logout di pergantian shift, atau dari web saat control room mengganti operator unit simulasi di tengah shift: interval status dipotong, unit yang ditinggalkan kembali ke roster, atribusi ke operator pilihan cuma di shift itu; worker menulis `operator_session` `source = 'sim'` tanpa HM lewat `openSimSession`/`closeSimSession`, unit yang dipegang tablet diabaikan, idempoten per `action:operatorId`; kunci dedupe event ops `type|unitId|ts|extra`, `opsDedupeExtra` memasukkan isi pembeda seperti kondisi cuaca, fleetId, sessionId, supaya dua event beda di detik sim yang sama tidak dibuang). `fleet_changed` (dari aktifkan fleet dan Setting fleet) = sinkron penuh: worker memuat ulang semua fleet (fleet yang dihapus ikut keluar dari memori) lalu geofence + titik buang (`rebuildDumpPoints`, Map yang sama dipegang interpreter); `geofence_changed` juga membangun ulang titik buang. Skema Zod di `packages/shared/src/events.ts`. Tanda "tanpa operator" ikut snapshot `worker:state`. Selain event itu, worker tiap 60 detik (setelah mengejar data) menutup sesi tablet yang ditinggal (`end_reason timeout`: shift selesai + 2 jam dan tablet sepi 30 menit jam dinding, `KEYS.tabletSeen`), lalu menahan unit kalau unit masih kosong atau masih dipegang operator yang timeout, login baru tidak ditimpa (Standby S07 kecuali breakdown, `cmd:sim tablet hold`) dan membuat alert `hm_missing` (info, dispatcher). Timeout cuma untuk sesi `source = 'tablet'`; di interval yang sama worker menutup sesi `sim` yang masih terbuka padahal shift-nya sudah selesai (`closeEndedSimSessions`, `shift_end` di jam selesai shift) dan mengirim `operator_changed` null.

### 4.3 Perintah ke simulator (`cmd:sim`, pub/sub)

`set_speed`, `pause`, `resume`, `assign_fleet`, `go_to`, `set_status`, `breakdown`, `repair`, `run_scenario`, `weather`, `reset`, `order`, `fleet_active`, `tablet`, `offline`, `shift_schedule` (sinyal saja: simulator membaca ulang `shift:schedule` dari Redis), `fleets_changed` (sinyal saja: simulator memuat ulang fleet dari database, lihat bagian 9), `roads_changed` (sinyal saja: simulator memuat ulang fleet + graf jalan dari database, rute yang putus disambung `repairEdgeRefs`). `reset` juga memuat ulang fleet dari database dulu. `assign_fleet` untuk truk yang sedang breakdown cuma pembukuan (truk tidak bergerak, status tidak berubah; Cari pengganti). Perintah `order` kind `follow_route` membawa `fromNode`, `nodeId` (tujuan), dan `edges` rute dari editor supaya simulator tidak perlu baca DB. Kind `next_dump`/`dump_now` membawa `dumpNode` (simpul area dumping tujuan). `cancel_order {unitId, orderId}`: dispatcher membatalkan Next to dump/load, operator tiruan melupakannya. Simulator wajib mematuhi perintah yang secara logika juga akan dipatuhi operator asli (contoh: breakdown = unit berhenti).

### 4.4 Event ke UI (pub/sub `ui:events` dan `ui:unit:{unitId}`)

| type                      | isi                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | frekuensi              |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| `units`                   | array ringkas `{id, lat, lon, spd, hdg, st, rs, act, ld, fl, loc, lim, ovs, rit, fuel, fuelL, hm, payload}`, cuma unit yang berubah sejak event sebelumnya (`changedUnits`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | 1x per detik (dibatch) |
| `clock`                   | `{simTime, speed, paused}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 1x per detik           |
| `kpi`                     | KPI shift berjalan (`KpiShift`; `production` per kode material: `{ actual, target, unit, label, kind, sort, color, active }`, `label` = nama material)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | tiap 10 detik          |
| `cycle`                   | ritase baru selesai; membawa `operatorId` (operator yang tercatat di ritase itu), `shiftDate` + `shiftCode` (waktu buang), dan hitungan DB sesudah ritase itu masuk (`tabletRitase`): `operatorRit` (operator, shift itu), `operatorDayRit` (operator, sehari produksi), `unitDayRit` (unit, sehari produksi). null kalau ritasenya tidak valid atau tanpa operator. Tablet mengabaikan ritase hari produksi lain dan memakai angka operator cuma kalau `operatorId` = operator yang login; dashboard tetap per unit |
| `zone`                    | masuk/keluar geofence penting (bukan zona speed, checkpoint, atau kotak antrian; `geofence_event` kotak tetap ditulis)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | per kejadian           |
| `alert` / `alert_updated` | alert baru / perubahan status                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | per kejadian           |
| `message`                 | pesan chat baru                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | per kejadian           |
| `order` / `order_updated` | perintah dispatch                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | per kejadian           |
| `suggestion`              | saran dispatch baru                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | per kejadian           |
| `breakdown_updated`       | perubahan status breakdown                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | per kejadian           |
| `operator_changed`        | `{ unitId, operatorId, operatorName, sessionId, at }` (operatorId null = tidak ada operator login), cuma di `ui:events`. Dari web (login tablet, unit ditahan, sesi sim di unit lain ditutup) dan worker (sesi sim, timeout). Klien: `setOperator` di store + event window `fms:operator` (layar Kehadiran)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | per kejadian           |
| `shift_ended`             | `{ unitId, operatorName, at }`, dari web saat operator menekan Shift selesai di tablet. Klien: toast info "DT-103 shift selesai, Edi Wahyono"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | per kejadian           |
| `site_changed`            | `{kind: geofence\|route\|rules\|access\|shifts\|materials\|fleets\|road\|basemap\|basemap_status\|overlay\|cutover, id?}`, klien ambil ulang (`basemap` / `overlay`: peta dasar aktif atau layer desain pit berubah (Pakai, Kembali ke peta bawaan, hapus, file tile hilang, tambah/sembunyikan layer), query `site-map` + `site-basemaps` / `site-overlays`, di tablet `tablet-site-map`, peta mengganti source di tempat; juga diteruskan ke semua tablet; `basemap_status`: status upload/konversi berubah (upload selesai, diproses, siap, gagal, upload ditinggalkan) tanpa mengubah peta aktif, control room cuma ambil ulang `site-basemaps`, tidak diteruskan ke tablet; `access`: query hak akses + `router.refresh()` supaya rail dan `AccessWatcher` ikut berubah; `shifts`: query `shift-schedule` dan `shifts`; `materials`: daftar material, `id` = kode; `fleets`: `fleets`, `fleet-setting`, `dispatch`, `breakdowns`, `replacements`, juga dikirim ke kanal tablet alat muat yang fleetnya berubah supaya kartu penugasan diambil ulang; `geofence` dan `materials` ikut menyegarkan `fleet-setting`; `road`: `roads`, `routes`, `fleet-setting`, juga diteruskan ke semua tablet yang lalu mengambil ulang `/api/tablet/roads`) | per kejadian           |

Snapshot awal SSE (`UnitLive`) punya `loggedIn`: true kalau `operatorId` sedang login lewat sesi tablet atau simulasi, false kalau itu operator roster terjadwal (atau null). Detail unit dan kartu Dispatch menampilkan "terjadwal" untuk yang kedua.

Kunci singkat di `units` (st = status, rs = kode alasan status, act = aktivitas, ld = bermuatan, fl = fleet, rit = ritase valid shift berjalan, 0 kalau rit milik shift lain; `fuel` = level tangki % bulat dan `fuelL` = liter, opsional, cuma kalau ada bacaan sensor level, lihat bagian 4.1; `hm` = HM sesudah koreksi control room, dibulatkan 0,1; `payload` = muatan sekarang, `null` kosong) supaya payload kecil (target < 8 KB per detik). `rs` (`UnitLite.rs`) selalu dikirim, `null` kalau tidak ada alasan: klien menggabung `{...prev, ...u}`, jadi kunci yang dihilangkan akan menyimpan alasan lama. Batas speed (`limit`) dan `since` cuma ada di snapshot, jadi `applyLite` menurunkannya dari pesan ini (`lim`, dan pergantian `st`/`rs`/`act`). Fuel rate dan waktu data terakhir berubah tiap detik, jadi panel mengambilnya dari `live` di `GET /api/units/:id` tiap 15 detik. Klien memetakan kode ke nama (`useReasonName`/`reasonText` di `lib/queries.ts`; daftar panjang seperti baris Armada pakai `useReasonNames()` sekali di induk) untuk detail unit, hover, baris Armada, blok Status tablet, dan lencana Siap papan Dispatch. Diukur 60 detik di web 3400 (7 Nov 2026): `units` 6,58 KB/detik sebelum, 6,99 KB/detik sesudah (+0,41). `rit` ditambah 11 Nov 2026 (sekitar +0,3 KB/detik untuk 38 unit), belum diukur ulang. Sejak 1 Des 2026 worker cuma mengirim unit yang berubah (`apps/worker/src/live-delta.ts`): data unit yang sama persis tidak dikirim, dan unit diam (speed 0) yang bergeser < ~3 m memakai posisi & heading lama, jadi noise GPS unit parkir tidak dikirim. Klien menggabung per id (`applyLite`), unit yang tidak ada di event tetap memakai data terakhir; klien baru dapat semua unit dari snapshot. Tablet (`/api/tablet/stream`) menampung perubahan unit jauh per koneksi (`createTabletUnits`) dan mengirimnya tiap 5 event, unit sendiri dan unit dalam 500 m tiap event. Hasil ukur: `docs/07-simulator.md` bagian 13.

Perilaku worker terkait penugasan tablet: saat `order_acked`, `assign_fleet` membuat baris `fleet_assignment` baru dengan `acknowledged_at`/`acknowledged_by` langsung terisi; perintah `standby` dan `resume` selesai saat diterima, `go_to` dan `follow_route` `in_progress` sampai unit **tiba** (dalam 30 m dari titik tujuan perintah dan <= 5 km/jam, `arrivedAt`), lalu perintah `completed` dan unit Standby S06 (sumber `auto`). Pantauan tiba cuma untuk perintah terakhir yang diterima unit (perintah yang sudah digantikan tidak dipantau) dan dimuat ulang dari DB saat worker restart. Assign dari detail unit: `load_now` sama dengan `assign_fleet`; `next_dump`/`next_load` diterima jadi `in_progress` dan dipantau (dimuat ulang saat restart), `next_dump` berlaku saat muatan berubah kosong ke bermuatan sesudah diterima (isi `fleet_assignment.dump_geofence_id`), `next_load` di ritase berikutnya sesudah diterima (assignment lama ditutup, baru dibuka tanpa titik buang khusus); keduanya dalam transaksi hanya kalau perintah masih `in_progress`, lalu UI `order_updated completed`. `dump_now` memasang titik buang khusus saat diterima, selesai di ritase di area itu. Interpreter memakai titik buang khusus kalau ada. Titik buang khusus cuma untuk satu muatan: ritase berikutnya yang tercatat (valid atau tidak, kecuali "muat tanpa buang") menghapusnya (`onDumped`, DB + memori, lalu `order_updated { kind: 'assignment' }`), jadi truk kembali ke titik buang fleet. Ops `order_cancelled` dan `order_created` membuang pantauan Next yang lama. Breakdown selesai: unit dengan sesi tablet jadi Standby S06, unit ditahan tanpa operator Standby S07, lainnya Operasi (`statusAfterRepair`).

## 5. Redis

- Satu nomor database Redis per site: `core.site.redis_db`, 1 sampai 15. Key dan stream di bawah namanya sama di semua site, terpisah lewat nomor itu. Nomor 15 dicadangkan untuk tes, jangan dipakai site.
- Channel pub/sub tidak terpisah per nomor, jadi namanya berawalan id site: `mbma:ui:events`, `wbn:cmd:sim`. Kode memakai `channelsFor(siteId)` (`packages/shared/src/channels.ts`); tabel di bawah menulis nama tanpa awalan.
- Nomor 0 berisi yang berlaku untuk semua site: `access:version` dan hitungan percobaan login (`rl:login:*`). Di web: `redis()` = nomor site dari request, `coreRedis()` = nomor 0.
- `REDIS_URL` tidak boleh memuat nomor database (`/0` atau `?db=`). Worker dan simulator berhenti saat start; web tetap menyala lalu galat di koneksi Redis pertamanya (`/api/health` menjawab 503).
- Worker, simulator, `mapconv`, dan seed memakai `FMS_REDIS_DB` (ditulis skrip) dan menolak nomor yang bukan milik `FMS_SITE`. Web tidak membaca `FMS_REDIS_DB`, nomornya dari `core.site`.
- Database mati saat simulator start (sesudah 10 kali coba tiap 3 detik): simulator cuma memperingatkan bahwa nomor Redis tidak dicek, jalan dengan data fleet dari file seed, lalu mengecek lagi tiap 30 detik. Ternyata nomornya salah = simulator berhenti.
- Sesudah `core.site.redis_db` diubah, nyalakan ulang web: koneksi Redis per site dibuat sekali per proses.

| Kunci / channel                                   | Jenis                  | Isi                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tlm:raw`                                         | stream (MAXLEN ~ 500k) | telemetri mentah; worker memangkas stream (`tlm:raw`, `evt:ops`) sampai id yang sudah di-ACK (XTRIM MINID), MAXLEN produsen cuma jaring pengaman, log warn kalau sisa > separuh MAXLEN                                                                                                                                                                                                                                                                   |
| `evt:ops`                                         | stream (MAXLEN ~ 200k) | event operasional; dipangkas worker dengan cara yang sama (XTRIM MINID sampai id yang sudah di-ACK)                                                                                                                                                                                                                                                                                                                                                      |
| `mapconv:jobs`                                    | stream (MAXLEN ~ 1000) | antrean konversi peta dasar, grup konsumen `mapconv` (satu mapconv, satu job sekaligus): web XADD sesudah upload lengkap (`{ basemapId }`, skema `mapconvJobSchema`), service `mapconv` mengonversi GeoPDF/GeoTIFF jadi MBTiles (lihat bagian 10)                                                                                                                                                                                                        |
| `cmd:sim`                                         | pub/sub                | perintah ke simulator                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `ui:events`                                       | pub/sub                | event ke semua klien control room                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `ui:unit:{id}`                                    | pub/sub                | event khusus tablet unit tertentu                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `live:unit:{id}`                                  | string JSON (EX 300)   | status live per unit (posisi, speed, status, aktivitas, zona, fleet, payload, fuel rate, level BBM `fuel` % dan `fuelL`, last_ts). Worker cuma menulis kalau isi unit berubah, ditambah tulis ulang semua unit tiap 60 detik; pembaca: web `tablet.service`, `breakdowns.service`, dan `liveUnit()` (`units/live.service`). Kalau Redis dikosongkan, key kembali paling lama 60 detik                                                                    |
| `live:snapshot`                                   | string JSON            | snapshot semua unit (buat initial load), ditulis tiap detik                                                                                                                                                                                                                                                                                                                                                                                              |
| `live:kpi:shift`                                  | string JSON            | KPI shift berjalan                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `sim:clock`                                       | hash                   | `simTime`, `speed`, `paused`                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `sim:state`                                       | string JSON            | snapshot simulator supaya restart melanjutkan, bukan mulai ulang                                                                                                                                                                                                                                                                                                                                                                                         |
| `worker:state`                                    | string JSON            | posisi terakhir per unit yang diproses worker (dedupe & restart); disimpan tiap batch dalam satu MULTI dengan XACK, sesudah semua tulis DB batch itu (termasuk BBM) berhasil. DB putus = flush dicoba lagi dengan backoff sampai 30 detik, batch tidak di-ACK; error data (22xxx/23xxx) dicatat lalu dilewati. Tabel turunan punya kunci unik + `ON CONFLICT` (migration `20261115000000_worker_idempotency.sql`), jadi replay setelah crash tidak dobel |
| `tablet:seen:{sessionId}`                         | string JSON            | tablet sesi itu terakhir aktif: `{ wall, sim }` (jam dinding + jam simulasi), TTL 86400 s. Diperbarui tiap request tablet dan tiap 60 detik selama SSE tersambung. `wall` dipakai worker untuk cek tablet sepi, `sim` untuk memotong jendela kerja sesi. Nama dari `KEYS.tabletSeen`                                                                                                                                                                     |
| `rl:login:{username}`, `rl:login:{username}:{ip}` | string (angka, `INCR`) | di nomor 0: percobaan login per username dan per username + IP, TTL 300 s; yang per IP dihapus saat login berhasil                                                                                                                                                                                                                                                                                                                                       |
| `tablet:pin_fail:{operatorId}`                    | string (angka, `INCR`) | PIN tablet salah per operator, TTL = jeda 30 detik, dihapus saat PIN benar                                                                                                                                                                                                                                                                                                                                                                               |
| `tablet:expected:{unitId}`                        | string (id operator)   | operator yang dipilih control room dan belum login di tablet, TTL 12 jam, dihapus saat login                                                                                                                                                                                                                                                                                                                                                             |
| `access:version`                                  | string (angka, `INCR`) | di nomor 0, berlaku untuk semua site: versi hak akses, dinaikkan tiap simpan di menu Hak akses; web memuat ulang cache kalau berubah                                                                                                                                                                                                                                                                                                                     |
| `shift:schedule`                                  | string JSON            | salinan jadwal shift lengkap (`ShiftScheduleWire`, tanpa versi batal) untuk simulator. Ditulis worker saat start + saat `shift_schedule_changed`, dan web setelah simpan/batal                                                                                                                                                                                                                                                                           |
| `shift:schedule:version`                          | string (angka, `INCR`) | versi jadwal shift, dinaikkan tiap simpan/batal; web memuat ulang cache jadwal kalau berubah                                                                                                                                                                                                                                                                                                                                                             |

## 6. API (Next.js route handler)

Format respon: sukses `{ data }`, gagal `{ error: { code, message } }` dengan HTTP status yang benar. Objek `error` boleh membawa field tambahan di samping `code` dan `message` (`AppError.extra`, `fail(..., extra)` di `server/http.ts`), mis. `missing: number[]` pada 409 `PARTS_MISSING` (nomor potongan upload peta dasar yang belum diterima). Semua input divalidasi Zod. Pesan error jelas dan mengikuti bahasa pengguna (cookie `fms_lang`, default Indonesia): `handle()` menjalankan handler di dalam bahasa request lewat `server/i18n.ts`, jadi `tr()`, format angka, dan Excel di server ikut. Teks yang disimpan ke database tetap Indonesia.

Lapisan wajib (gaya Abel): **route handler -> controller -> service -> repository**.
- `app/api/.../route.ts`: cuma parsing request + panggil controller.
- `server/modules/<domain>/<domain>.controller.ts`: validasi (Zod), auth/role, panggil service, bentuk respon.
- `<domain>.service.ts`: logika bisnis, transaksi, publish event Redis.
- `<domain>.repository.ts`: SQL saja (tagged template `postgres`), tanpa logika.

**Alamat per site.** Halaman dan API milik site diawali id site: `/mbma/live`, `/mbma/api/units`, `/mbma/tablet`. `src/proxy.ts` meneruskannya ke route tanpa awalan dengan header `x-fms-site` (kiriman klien selalu dibuang). Daftar di bawah dan di bagian lain menulis alamat tanpa awalan.

- Global, tidak pernah berawalan: `/login`, `/sites`, `/users`, `/password`, `/api/auth/*`, `/api/health`, `/api/brand/*`, `/api/users/*`, `/api/sites`, `/map/*`, `/brand/*`, `/media/*` (`GLOBAL_PATHS` di `lib/site-path.ts`; `/sites` belum ada halamannya, `/api/sites` belum ada route-nya). Dengan awalan site = 404. Halaman tanpa site ada di `app/(core)`: `layout.tsx`-nya cuma memasang `CoreTopBar` dan `ConfirmHost` (tanpa SSE, rail, jam shift), dan layout maupun tiap halamannya memanggil `pageAccount()`.
- Tanpa login control room, cukup site-nya ada dan aktif: `/<site>/tablet`, `/<site>/api/tablet/*`, `/<site>/api/map/(tiles|site|layout)` (sesi dicek controller), `/<site>/manifest.webmanifest`.
- Selain itu wajib akun: tanpa login, API 401 dan halaman ke `/login?next=`. Site yang tidak ada dan site tanpa akses sama-sama 404.
- Halaman tanpa awalan (mis. `/live`) dialihkan ke site terakhir (cookie `fms_last_site`) atau site pertama akun. API tanpa awalan = 404.
- `/tablet` (307) dan `/api/tablet/*` (diteruskan) tanpa awalan memakai `LEGACY_TABLET_SITE` untuk aplikasi Android lama; kosong = 404.
- Matcher proxy cuma mengecualikan file statis (`_next/static`, `_next/image`, `map/`, `brand/`, `media/`, `favicon.ico`, `icon.svg`). `PUBLIC_PREFIXES` yang lama sudah tidak ada.
- Body lewat proxy ditampung di memori web sampai 22 MB (`proxyClientMaxBodySize`); batas per path di reverse proxy: `docs/09-deploy.md`.

Daftar endpoint (boleh ditambah, jangan diubah tanpa catatan di PROGRESS.md):

```
Auth      POST /api/auth/login | POST /api/auth/logout | GET /api/auth/me (`{ user, mustChangePassword, sites }`)
          POST /api/auth/password             (ganti password sementara: body `{ currentPassword, newPassword }`, balasan `{ redirectTo }`.
           Cuma selama akun wajib ganti password, selain itu 409. Password sementara salah = 401 dan ikut pembatas login)
Health    GET  /api/health                      (status db & redis, 503 kalau salah satu mati)
Stream    GET  /api/stream                      (SSE control room, difilter per role: alert sesuai `targetRoles` lewat role dasar, `message`
           (termasuk tanda baca) butuh `chat`, `order`/`order_updated`/`suggestion` butuh `dispatch`, `operator_changed`
           dan `shift_ended` butuh `live`, `attendance`, atau `dispatch`; hak akses dibaca saat terhubung dan ulang tiap `site_changed access`)
          GET  /api/tablet/stream               (SSE tablet, unit dari session; saat tersambung selalu kirim `clock` (jam server kalau simulator mati); tiap 5 detik pesan `{ type: "heartbeat", data: { at } }`; tiap 60 detik cek sesi masih terbuka dan belum lewat umur maksimal login: ya = memperbarui
           `tablet:seen`, tidak = stream ditutup; posisi `units`: unit sendiri + unit dalam 500 m tiap detik, semua
           unit tiap 5 detik (perubahan unit jauh ditampung per koneksi), koordinat 6 desimal)
Map       GET  /api/map/layout   (sesi control room atau tablet site itu, cache 5 menit: GeoJSON mentah `site-layout` profil site aktif, nama
           pit/disposal ikut profil; LinearRing jadi LineString; gambar basemap bawaan ikut profil site aktif (jatuh ke
           gambar bka kalau profil tidak punya), dipakai kalau tidak ada peta dasar upload aktif)
          GET  /api/map/site/<file>   (sesi control room atau tablet site itu, `Cache-Control: private, max-age=300`: file peta profil site aktif dari
           daftar tetap `site-meta.json`, `road-nodes.geojson`, `road-network.geojson`, `km-markers.geojson`, `cameras.geojson`,
           `contours.geojson`, `basemap-{dark,light}[@2x].webp`; file yang tidak dipunya profil diambil dari bka, nama lain 404.
           Dulu file statis `/map/*`; dari `/map/` (salinan `data/site` buatan `sync-assets`) web sekarang cuma memakai glyph
           `/map/glyphs/`)
          GET  /api/brand/<file>?v=<merek>   (tanpa login, `Cache-Control: public, max-age=3600`: file merek aktif dari
           `data/brands/<id>/`, cuma file yang disebut `brand.json`, nama lain 404; `v` = pemecah cache saat ganti merek.
           Path global: tidak pernah berawalan site)
          GET  /api/map/tiles/:id/:z/:x/:y?v=<versi>   (tile WebP peta dasar upload `BM-0001`; skema XYZ, `y` dibalik ke TMS di
           MBTiles, dibaca `node:sqlite` read-only, koneksi di-cache per id dan dibuka ulang kalau file berganti (mtime/inode).
           `v` = `processed_at` epoch ms dari `/api/site/map`, cuma pemecah cache (route tidak memakainya); id bisa dipakai
           ulang setelah `make reset`, jadi tanpa `v` browser menampilkan tile lama. `proxy.ts` tidak mengecek sesinya karena tablet tidak
           punya sesi control room; controller memeriksa sendiri (`hasSession`): `fms_session` yang akunnya boleh membuka site
           itu, atau `fms_tablet` milik site itu. Akses akun di-cache 30 detik, jadi akses yang dicabut masih bisa memuat tile
           paling lama 30 detik.
           401 tanpa cookie valid, 404 id/z/x/y tidak valid (z <= 20) atau file tidak ada, 204 tile kosong, 200 `image/webp`
           dengan `Cache-Control: private, max-age=31536000, immutable` (versi = id + `v`, tapi private supaya tile berizin
           cookie tidak masuk cache bersama/CDN))
Peta dasar upload (Site Editor tab Peta, `site_editor`; spek: `docs/superpowers/specs/2026-12-03-import-peta-site-design.md`):
          GET  /api/site/basemaps   (semua versi: status `uploading|queued|processing|ready|failed`, `errorCode` + `errorMessage`
           saran, `outsideSite`; baris `ready` yang file tile-nya hilang dijadikan `failed` `MISSING_FILE` + nonaktif)
          POST /api/site/basemaps   ({ name, fileName, bytes, kind? }: buat sesi upload bertahap + baris DB `uploading` dulu,
           balas `{ id, partSize: 8 MB, partsTotal }`; 413 `FILE_TOO_BIG` (> 1 GB), 415 `FILE_TYPE`, 507 `DISK_FULL`
           kalau sisa volume < 3 x ukuran file)
          PUT  /api/site/basemaps/:id/parts/:n   (body mentah <= 8 MB, kirim ulang = timpa, balas `{ received }`; potongan 1 dicek
           magic bytes (`%PDF` / TIFF); 409 `UPLOAD_CLOSED`, 413 `PART_TOO_BIG`)
          POST /api/site/basemaps/:id/complete   (gabung potongan, cek ukuran, status `queued` dalam transaksi, XADD
           `mapconv:jobs` sesudah commit; 409 `PARTS_MISSING` dengan `error.missing`, 400 `SIZE_MISMATCH`, 409 `UPLOAD_CLOSED`
           kalau sudah selesai (klien yang mengulang `complete` menganggapnya sukses))
          POST /api/site/basemaps/:id/(activate|deactivate)   (satu peta aktif per site, index unik parsial di schema site; activate cuma
           `ready`, 409 `BASEMAP_NOT_READY`; deactivate = kembali ke gambar bawaan)
          DELETE /api/site/basemaps/:id   (409 `BASEMAP_ACTIVE` kalau sedang dipakai, 409 `BASEMAP_PROCESSING` kalau sedang
           dikonversi; hapus baris + file tile)
          GET  /api/site/map | GET /api/tablet/map   (peta dasar aktif `{ id, version, bounds, minZoom, maxZoom }` atau null + layer desain
           pit yang tampil; semua yang login / sesi tablet; file tile hilang = null, jadi jatuh ke peta bawaan)
          GET|POST /api/site/overlays | POST /api/site/overlays/preview | PATCH|DELETE /api/site/overlays/:id   (layer desain pit
           `OV-0001` dari DXF: preview multipart `file` <= 20 MB (413 `DXF_TOO_BIG`) + `epsg` (UTM 32750 sampai 32753 atau 32650 sampai 32653, default API 32752 = 52S bila `epsg` tidak dikirim; UI memilih zona dari titik tengah site), baca
           dengan `dxf-parser`, ke WGS84 lewat PostGIS `ST_Transform`, balas ringkasan + GeoJSON + `outsideSite` + `suggestedEpsg` (zona lain yang menaruh titik
           pertama di dalam site, `suggestZone`; null kalau tidak ada atau di dalam site), tidak menulis; POST simpan
           (hasil pratinjau dicek ulang); PATCH `{ isVisible }`; 400 `DXF_EMPTY`, `DXF_TOO_MANY` (> 100.000 titik),
           `OUT_OF_REGION` (di luar lon 94..142, lat -11..6; body error ikut membawa `suggestedEpsg`, di klien lewat `ApiError.extra`))
Site      GET  /api/site/geofences | GET /api/site/routes   (file peta lewat `/api/map/site/<file>`, cache 5 menit;
           properti geofence membawa `nodeId` = titik henti truk (simpul jalan), null kalau belum terhubung ke jalan, `nodeManual`
           (true = dipilih admin), `haulType` (area dumping: `internal`, `external`, atau null; bisa dikirim di POST dan PATCH), dan `updatedAt`; PATCH menerima `expectUpdatedAt` (beda = 409 `GEOFENCE_STALE`) dan membalas `{ id, updatedAt }`;
           G-9: PATCH `nodeId` (simpul <= 20 m dari area, null = otomatis) atau bentuk baru yang memindah titik henti area
           muat/buang fleet aktif: 400 `GEOFENCE_NODE_FAR` / `GEOFENCE_NODE_TYPE`, 422 `GEOFENCE_NODE_NO_ROUTE` (tidak tersambung ke
           pasangan fleet), 409 `GEOFENCE_ROUTE_CONFIRM` kalau fleet bertruk dan tanpa `confirmRouteChange: true`; sesudah commit
           rute fleet itu dihitung ulang lewat `updateFleet` (kabar `fleet_changed` + `fleets_changed` + perintah penyegaran) dan
           balasan membawa `fleets: { updated, failed }`)
          POST /api/site/geofences | PATCH/DELETE /api/site/geofences/:id   (editor A5; hapus cuma buatan editor tanpa riwayat;
           POST/PATCH dengan materialCode yang tidak ada di master: 400 `MATERIAL_UNKNOWN`; PATCH area muat/buang fleet aktif
           yang mengganti tipe, excavator, atau menonaktifkan: 409 `GEOFENCE_IN_FLEET` (ubah lewat Setting fleet), geometri boleh;
           properti `parentId` = area kerja pemilik kotak `destination`. POST area front/Processor baru membalas
           `destinationId` (kotak dari `fms_destination_box`, null = tidak ada jalan memotong). POST `type: 'destination'`
           + `parentId` = gambar kotak manual: dipotong bagian yang menimpa area kerja, 400 `DESTINATION_EMPTY` /
           `DESTINATION_OVERLAP` / `DESTINATION_TOO_FAR` (> 30 m), 409 `DESTINATION_EXISTS`. PATCH kotak: tipe, material,
           excavator 400 `DESTINATION_LOCKED`. DELETE kotak 409 `DESTINATION_DELETE`; hapus area kerja ikut cek riwayat kotaknya)
          POST /api/site/geofences/:id/destination   (buat ulang kotak antrian dari jalan masuk; 422 `DESTINATION_NO_ROAD`)
          POST /api/site/routes/preview | POST /api/site/routes | DELETE /api/site/routes/:id
          POST /api/site/routes/:id/send   ({unitIds} atau {fleetId}, jadi dispatch_order follow_route per unit)
          GET  /api/site/trail?hours=1|8|24|72|168&fleetId=F1   (jejak hauler S3, mundur dari jam site: telemetri kelas hauler (`dump_truck`, `adt`)
           ditempel ke road aktif terdekat kalau jaraknya <= 0,00018 derajat (~20 m, `SNAP_DEG`), lalu dibulatkan ke grid 0,0001
           derajat; titik berurutan per unit dengan jeda <= 30 s jadi ruas: kalau keduanya di road yang sama, ruasnya potongan
           road itu (ikut tikungan, dipecah tiap ~5,5 m jadi sel bertetangga), selain itu garis lurus (query jalan dengan
           `SET LOCAL jit = off`, `noJit`: JIT Postgres makan 2 sampai 4,5 s untuk query ini); sel sama dibuang, arah
           dinormalkan, digabung di SQL dengan `n`; fleet lewat `fleet_assignment` yang aktif pada titik kedua. Jam
           penuh dibaca dari rollup `trail_hourly` (worker `refreshTrailHourly` tiap 5 menit, jam yang tutup 5 menit
           lalu, 7 hari terakhir (`KEEP_HOURS` 170), tapi cuma jam yang telemetri mentahnya masih ada saat worker jalan (retensi mentah 3 hari)), pinggir jendela dari telemetri mentah (`packages/db/src/repo/trail.ts`). Balasan
           `{ from, to, hours, fleetId, maxN, geojson }`, garis 2 titik (ujungnya `pts`: sel yang dalam 1 sel dari road digeser ke titik terdekat di road, jadi garis tidak bertangga di zoom dekat; sel yang sama selalu titik yang sama) dengan properti `n`, `nu`, `units` (maks 6 kode unit terbanyak lewat), `unitN` (lintasan per unit, urutan sama), `fleets` (semua dipisah koma, untuk tooltip hover). Nilai jam selain 1, 8, 24, 72, 168 atau kosong = 400; fleetId
           bentuk F1..F999 yang tidak ada = koleksi kosong, bentuk lain 400. 24 jam penuh (~550 ribu titik) sekitar 11 ribu ruas, 0,7 sampai 1,1 s di DB dev; 3 hari dan 7 hari memakai sel grid 2x2 dan 3x3 (`trailCell`) supaya ringan)
          GET  /api/site/roads   (S4: `{ segments, nodes, sta, signs }` GeoJSON dari DB, ruas aktif + nonaktif dengan `source`,
           `is_active`, `used`, `has_speed_sign`; STA otomatis tiap 50 m per kode jalan dihitung server + STA manual `source: manual`;
           S5 `signs`: rambu aktif di ruas aktif dengan `sign_type`, `speed_limit_kmh`, `label`, `direction`, `bearing` (arah lintasan
           di rambu, null untuk dua arah), `segment_id`, `road`, `from_node`, `to_node`, `source`). Tablet: GET /api/tablet/roads
           `{ segments, signs }` (sesi tablet)
          POST /api/site/roads   ({roadCode, roadName, kind, speedLimitKmh, widthM, twoWay, coordinates}; ujung menempel 25 m:
           simpul, tengah ruas (dipecah, rute ditulis ulang + geom dibangun ulang), atau simpul baru. 409 `ROAD_CODE_EXISTS`,
           400 `ROAD_TOO_SHORT` (< 20 m), 400 `ROAD_SAME_ANCHOR`)
          PATCH|DELETE /api/site/roads/:id   (ubah nama/jenis/speed/lebar/dua arah/aktif; 409 `ROAD_IN_FLEET` / `ROAD_CUTS_OFF` (satu-satunya jalan ke simpul site atau area aktif) nonaktif/satu arah
           ruas fleet aktif. DELETE cuma jalan editor yang belum pernah dipakai rute: 409 `ROAD_SITE`, `ROAD_USED`)
          GET|POST /api/site/road-points | PATCH|DELETE /api/site/road-points/:id   (STA manual; tempel ke ruas aktif <= 30 m,
           400 `STA_NO_ROAD`)
          POST /api/site/road-signs | PATCH|DELETE /api/site/road-signs/:id   (S5 rambu `RS-0001`; {lon, lat, signType, speedLimitKmh?,
           label?, direction}; tempel ke ruas aktif <= 30 m. 400 `SIGN_NO_ROAD`, `SIGN_LIMIT_REQUIRED` (batas 5..80), `SIGN_TEXT_REQUIRED`)
          POST /api/site/road-signs/import/preview   (multipart `file` <= 5 MB (413 `DXF_TOO_BIG`), `epsg` 32750|32749|32650|32651;
           baca DXF di server dengan `dxf-parser`, UTM ke WGS84 lewat PostGIS `ST_Transform`, balas `{ rows, blocks, skipped, outside }`;
           400 `DXF_INVALID`, `DXF_EMPTY`, `DXF_TOO_MANY` (> 500). Tidak menulis)
          POST /api/site/road-signs/import   ({ items } 1..500; dicek ulang + tempel ulang 30 m, satu transaksi, batch
           `DXF-yyyyMMddHHmmss` WITA di `props.batch`; satu baris salah = 400 `DXF_ROW_INVALID`, tidak ada yang tersimpan).
           Rambu/STA aktif sejenis (jenis rambu sama) di ruas yang sama dalam 1 m dipakai ulang, bukan dibuat kembar
           (`samePointAt`, juga untuk POST rambu dan STA manual): import ulang dan retry jadi no-op
           Setiap ubah jalan/STA/rambu: ops `road_changed`, UI `site_changed road`, `cmd:sim roads_changed`, lalu `resetRoadGraph()`
           (cache graf web `roadGraph()` dibangun ulang dari DB saat dipakai berikutnya; instance web lain ketahuan lewat sidik jari
           tabel jalan `roadNetworkKey` yang dicek paling lama tiap 5 detik). Dispatch menolak `follow_route` yang
           lewat ruas nonaktif (409 `ROUTE_ROAD_INACTIVE`); Setting fleet menghitung ulang rute tersimpan yang lewat ruas nonaktif;
           Demo reset menyambung rute fleet seed lewat potongan ruas (`repairEdgeRefs`).
          Akses: GET semua yang login (kecuali trail); POST/PATCH/DELETE geofence butuh `site_editor` atau `master`;
           preview/POST/DELETE rute, GET trail, dan POST/PATCH/DELETE jalan + STA + rambu + import DXF butuh `site_editor`; send butuh `dispatch`
Unit      GET  /api/units | /api/units/:id | /api/units/:id/track?period=shift|today|custom&fromAt=&toAt=
               (filter Playback, `resolvePeriod`; rentang custom maks 24 jam = 17.280 titik di bawah LIMIT 20.000 query jejak;
               `?hours=` lama 0,25 sampai 24 mundur dari jam site tetap diterima dan menang kalau dikirim)
               (`/api/units/:id` juga mengembalikan `hmLast` = HM telemetri terakhir, `hmBreakdown` = HM saat breakdown terakhir dilaporkan
               (`breakdown.hm_at_report`, null kalau belum pernah) + `hmBreakdownAt` (jam lapor) + `hmBreakdownEngineSeconds`
               (`breakdown.engine_seconds`, null kalau belum tercatat), dan `loginAt` = jam login sesi operator terbuka, null kalau tidak ada,
               `expectedOperatorId` = operator pilihan control room yang belum login, dan `live` = `{ fuelLph, ts }` data terakhir alat)
               (`/track` mengembalikan `points`, `events`, dan `activity` [{from,to,st,act,rs,rsName}] = rentang `unit_state_log` dipotong ke
               jendela, ms epoch, untuk pita aktivitas Playback)
          GET  /api/units/:id/history?period=&fromAt=&toAt= (periode seperti tab detail unit, `periodQuery` + `yesterday` lama, default shift: status per hari kalender site,
               total jam per status, kejadian non-operasi >= 5 mnt, breakdown + HM, ritase per hari, operator)
          GET  /api/units/summary (ringkasan shift berjalan per unit, butuh `units`)
          GET  /api/units/export?ids=DT-101,DT-102 (Excel daftar unit shift berjalan, 1 sampai 100 id urut tabel, butuh `units`; kolom Produksi dan Fuel ikut hak `production` / `fuel`)
          GET  /api/units/:id/(performance|fuel|safety|maintenance)?period=shift|today|custom&fromAt=&toAt= (`periodQuery`, juga 7d/30d/mtd dan `yesterday` lama; hari produksi; butuh `units` dan kunci tab: production / fuel / safety / maintenance;
               safety = overspeed, fatigue, sesi operator + P2H + fit check; maintenance = daftar breakdown + MTBF/MTTR unit)
Dispatch  GET  /api/fleets | POST /api/fleets/:id/(activate|deactivate)
          (activate: 409 `FLEET_FRONT_IN_USE` kalau area muat (front) dipakai fleet aktif lain; body `{ unitIds? }` maks 60,
          boleh kosong, isi tidak valid = 400)
          GET  /api/fleets/import/template | POST /api/fleets/import/preview | POST /api/fleets/import   (F-4, akses `dispatch`:
           template .xlsx (sheet Fleet + Petunjuk berisi kode site); preview multipart `file` (maks 2 MB, maks 50 baris, tidak
           menulis) -> `{ rows: [{ n, ..., status: new|skip|error, errors }], summary }`, 400 `FLEET_IMPORT_FILE` / 413
           `FLEET_IMPORT_TOO_BIG`; import `{ items: [{ n, ...draft }] }` dicek ulang dengan aturan Setting fleet yang sama
           (`validateFleetDraft` + rute), satu baris salah = 400 `FLEET_IMPORT_INVALID` tanpa menulis, semua fleet baru dalam
           satu transaksi, nama yang sudah ada dilewati -> `{ created, existing, orders, skipped }`; audit `fleet_create`
           dengan `source: 'excel'`)
          GET  /api/fleets/setting | POST /api/fleets/preview | POST /api/fleets | PATCH/DELETE /api/fleets/:id
          (Setting fleet, akses `dispatch`. POST/PATCH -> `{ id, orders, skipped }` (perintah truk yang gagal karena
           sebab apa pun masuk `skipped` dengan alasan, fleet tetap tersimpan); 400 `FLEET_INVALID` (isu editor
           pertama), 422 `NO_ROUTE` (titik buang tidak tersambung, tidak ada yang ditulis), 409 `FLEET_ROUTE_CONFIRM`
           (ubah rute fleet aktif bertruk tanpa `confirmRouteChange`), 409 `FLEET_NAME_TAKEN` / `FLEET_FRONT_IN_USE`
           (index unik `fleet_name_key`, `fleet_active_load_area_key`; `fleet_active_loader_key` dibuang 9 Des), 409 `FLEET_IN_USE`
           (hapus fleet aktif, bawaan, atau yang punya riwayat); tercatat `audit_log` fleet_create/update/delete;
           publish ops `fleet_changed`, `cmd:sim fleets_changed`, UI `site_changed fleets`, lalu `assign_fleet` per truk)
          GET  /api/dispatch/board | GET /api/dispatch/preview | GET/POST /api/dispatch/orders
          POST /api/dispatch/suggestions/:id/(approve|reject)
          GET  /api/dispatch/assign/:unitId (penugasan dump truck: fleet, front loading, titik buang berlaku + `dumpOverridden`,
               `pending` Next to dump/load, pilihan dialog Assign; semua pengguna control room)
          POST /api/dispatch/orders/:id/cancel (Batalkan Next to dump/load `sent`/`in_progress`, kunci `dispatch`, audit
               `unit_assign_cancel`, ops `order_cancelled`, `cmd:sim cancel_order`; sudah berlaku/dibatalkan 409)
          GET  /api/dispatch/replacements?unit= | POST /api/dispatch/replace { brokenUnitId, replacementUnitId }
          (Cari pengganti, akses `dispatch`. GET -> `ReplacementView` kind truck|loader|replaced|not_needed;
           kind loader = rencana excavator pengganti. POST truk -> `{ kind: 'truck', order, breakdownId }`,
           excavator -> `{ kind: 'loader', breakdownId, replacementUnitId, orders, skipped }` (tx di service fleet:
           alat muat + area muat + kalibrasi, fleet asal dinonaktifkan, baris `loader_replacement`, lalu
           `fleet_changed` + `cmd:sim fleets_changed`). 409 `REPLACE_NOT_BREAKDOWN`, `REPLACE_NO_FLEET` (truk sudah
           dikeluarkan, termasuk permintaan kedua), `REPLACE_NOT_ELIGIBLE`, `REPLACE_ALREADY` (excavator sudah
           diganti); 400 bukan hauler/alat muat; audit `breakdown_replace` / `fleet_loader_replace`)
          POST /api/dispatch/replace/return { breakdownId } (kembalikan excavator asli setelah breakdown selesai;
           409 `REPLACE_RETURN_NOT_READY` masih rusak, `REPLACE_RETURN_CHANGED` fleet sudah diubah lewat Setting
           fleet atau sudah dikembalikan; 404 tanpa penggantian terbuka; audit `fleet_loader_return`)
Alert     GET  /api/alerts | GET /api/alerts/:id | POST /api/alerts/:id/(ack|assign|note|resolve|dismiss)
          (body `{ note?, assignee? }` boleh kosong, isi tidak valid = 400)
          (GET /api/alerts: `period`/`fromAt`/`toAt` seperti laporan, maks 92 hari, bawaan Hari ini; `?hours=` lama
           dipakai lonceng topbar dan menang kalau dikirim)
          (ack/assign/resolve untuk alert breakdown menjalankan breakdowns.update acknowledge / dispatch / resolve,
           jadi papan, tablet, mekanik simulator, dan status unit ikut maju; breakdown yang sudah lewat tahap itu:
           cuma alert yang diperbarui. Assign alert breakdown cuma menerima `MECHANIC_ASSIGNEES` (lainnya 400); 409
           kalau breakdown masih `reported`, sudah `resolved`, atau `in_repair`; saat `mechanic_dispatched` = ganti
           mekanik (LV lama `go_to` WS, catatan "Mekanik diganti dari X ke Y"). GET /api/alerts/:id membawa
           `breakdown { status, assignedTo } | null`. Aksi alert cuma memajukan alert yang masih terbuka; resolve/dismiss ulang = jawaban sama 200, aksi ke alert yang sudah selesai = 409)
Chat      GET  /api/conversations | GET/POST /api/conversations/:id/messages | POST /api/conversations/:id/read
          POST /api/broadcast
          (POST pesan/broadcast, juga /api/tablet/messages, menerima `clientId` opsional: kirim ulang dengan id sama
           mengembalikan pesan yang sama tanpa publish lagi)
Breakdown GET/POST /api/breakdowns | PATCH /api/breakdowns/:id | GET /api/breakdowns/:id/suggestion | GET /api/breakdowns/stats?period=shift|today|30d|custom&from=YYYY-MM-DD atau custom&fromAt=<ISO>&toAt=<ISO> (tanggal + jam, maks 92 hari)
          (`BreakdownDto` membawa `unitClass`, `replacementUnitId` (truk/excavator pengganti dari Cari pengganti) dan
           `returnFleetId` (fleet truk sebelum dikeluarkan karena breakdown, atau fleet excavator yang masih
           diganti, untuk saran Kembalikan), plus `readyEtaAt` + `readyEtaByName` (estimasi unit ready).
           PATCH `{ action: 'dispatch', assignee }`: 409 saat `in_repair` (mekanik tidak bisa diganti selama perbaikan); tahap ditulis bersyarat (status + mekanik masih sama dengan yang dibaca), kalau tidak 409 "baru saja diubah" sebelum ada perintah ke simulator
           dan 409 kalau mekanik sama; saat `mechanic_dispatched` = ganti mekanik (`assigned_to` diganti, LV lama
           `go_to` WS), waktu respon tetap dari penugasan pertama.
           PATCH `{ action: 'set_eta', etaAt }` (ISO, harus setelah sekarang, maks 7 hari; akses `maintenance`/`dispatch`):
           status tidak berubah, `audit_log` `breakdown.eta` `{ from, to }`, UI `breakdown_updated { id, unitId, kind: 'eta' }`
           tanpa `status` (papan lain refetch, tablet tidak memunculkan kabar tahap).
           PATCH `{ action: 'set_category', categoryCode }` (B01..B09, boleh juga setelah selesai): kategori asli dipilih
           mekanik/dispatcher karena tablet selalu mengirim B09 + tulisan operator; UI `breakdown_updated { kind: 'category' }`.
           PATCH `{ action: 'set_hm', hmAtReport, hmAtResolve? }` (angka atau null, boleh setelah selesai): HM diisi/dikoreksi
           manual, `hm_source = 'manual'`, `audit_log` `breakdown.hm` `{ from, to }`; `hmAtResolve` sebelum selesai atau
           HM selesai < HM lapor = 400; UI `breakdown_updated { kind: 'hm' }`.
           `BreakdownDto` juga membawa `hmAtReport`, `hmAtResolve`, `engineSeconds`, `hmSource` (HM breakdown otomatis: web mengisi HM
           saat lapor dari live, worker menjumlah detik mesin hidup tiap menit dan menulis HM akhir saat selesai).
           `resolve` memanggil `endSessionsAfterRepair` dulu: sesi tablet unit ditutup `repaired`, `operator_session` null
           `hold`, `cmd:sim tablet { attached: false, hold: true }`; baru `breakdown_updated resolved`, worker memberi
           Standby S14 "Standby due to Ready", tablet logout otomatis ke layar login dengan toast, lalu login + P2H lagi)
Produksi  GET  /api/production | /api/production/cycles
BBM       GET  /api/fuel | /api/fuel/units/:id/hourly
Safety    GET  /api/safety | PATCH /api/safety/overspeed/:id
Laporan   GET  /api/reports/overview (`chart` = sumbu grafik: `daily`, `slots` awal tiap batang, `hours`; `hourly[].slot` = urutan di `chart.slots`, `fleetHourly[].slot` = urutan di `chart.hours`; `haul=internal|external` = cuma satu jenis hauling: target shift tidak dipakai (0), kecuali jenis itu mengangkut tepat satu material ton dan semua bulan di rentang punya plan, maka `target` dan `targetPerHour` material itu dari plan bulanan; `split` = site punya area dumping yang diklasifikasi, `unclassified` = ritase ke area yang belum) | GET /api/reports/:type?from&to&format=json|xlsx|csv (`:type` = production, ritase, fuel, overspeed, availability, timemodel, p2h; csv dari lembar yang sama dengan xlsx, `reports/csv.ts`); `period=custom` maksimal 92 hari produksi (`limitCustomRange` di `reports/period.ts`), `to` tanpa `from`, rentang terbalik, atau lebih dari 92 hari = 400 | GET /api/reports/p2h/:sessionId (rincian P2H satu sesi operator: jawaban tiap poin template + kode bahaya, temuan, HM awal, catatan, form bugar; akses `reports`, sesi tidak ada = 404, jenis selain `p2h` = 400; kolom operator dipilih satu per satu, `sim_profile` tidak ikut; `p2hSessionDetail` di `reports/p2h-report.ts`)
          (overview: `timeModel.EWH` dan `unitModels[].EWH` dalam detik, `constraints[].key` = kunci kendala)
Tindakan  GET  /api/corrective-actions | POST /api/corrective-actions | PATCH /api/corrective-actions/:id
          (akses `overview`; POST `{ problemKey, period, from?, to?, title, description?, pic, dueDate }`, baseline dihitung
           server dari periode itu, kunci tidak dikenal = 400; PATCH sebagian `{ title, description, pic, dueDate, status }`,
           status `done` mengisi `doneAt` sekali, status lain mengosongkannya; respon membawa `improvement`)
Master    GET  /api/master/(overview|operators|delay-codes|quick-messages)
          POST /api/master/(units|operators|delay-codes|quick-messages)
          PATCH/DELETE /api/master/(units|operators)/:id, /api/master/(delay-codes|quick-messages)/:code
          (akses `master`, body PATCH = record utuh tanpa kunci, `expectUpdatedAt` opsional untuk unit/operator: beda dengan `updated_at` = 409 `MASTER_STALE`; hapus data bawaan atau yang punya riwayat = 409)
          (kode delay punya `pinned`: selalu paling atas di lembar Laporan Event tablet; `GET /api/tablet/state`
           mengirim `delayCodes` dengan `pinned` + `uses` = jumlah dipakai unit itu 7 hari terakhir)
          (geofence aktif/batas speed lewat PATCH /api/site/geofences/:id)
Material  GET /api/materials | POST /api/materials | PATCH/DELETE /api/materials/:code
          (GET login apa pun: `{ materials, truckModels }`, tiap material dengan payload per model + pemakaian;
           tulis akses `master`; 409 `MATERIAL_IN_USE` kalau hapus material yang dipakai, 400 `MATERIAL_UNIT_KIND`
           kalau jenis dan satuan tidak cocok, 409 `MATERIAL_EXISTS` (kode sudah ada), `MATERIAL_LOCKED` (ubah jenis/satuan
           material yang punya ritase atau target), `MATERIAL_IN_ACTIVE_FLEET` (nonaktifkan material fleet aktif), `PAYLOAD_LAST`
           (model kehilangan semua payload), 400 `MATERIAL_MODEL_UNKNOWN`; tercatat di `audit_log`; publish ops `materials_changed` + UI `site_changed materials`)
Settings  GET/PUT /api/settings    (aturan overspeed/idle/BBM/offline + target per shift untuk kode material mana pun yang ada,
           kode target tidak dikenal 400 `MATERIAL_UNKNOWN`; akses `settings`, publish rules_changed)
          (PUT body `{ rules, targets }`; zona waktu tidak bisa diubah, selalu zona site profil)
          GET/POST /api/settings/site-profile   (Profil site di Pengaturan > Umum; cuma role `developer`, bukan kunci menu,
           role lain termasuk admin 403. GET = profil aktif + pilihan profil + status ganti terakhir. POST `{ profile }` selalu
           ditolak 409: `SITE_PROFILE_ACTIVE` kalau profil itu sudah aktif, selain itu `SITE_PROFILE_LOCKED` (pindah lewat
           `make site-prod SITE=<id>` di server, tiap site punya schema sendiri di `fms_app`). Perintah worker
           `site_profile_switch` tidak dikirim lagi. Profil yang dikenal: `bka`, `wbn`, `mbma`)
          GET/PUT /api/settings/quick-login   (saklar Masuk cepat untuk semua site, cuma `developer`; PUT `{ enabled }`, balasan
           keduanya `{ enabled, updatedBy, updatedAt }`; nilai yang sama tidak menulis apa pun)
HaulPlan  GET  /api/haul-plan?type=internal|external&year=   (plan hauling bulanan, akses `overview` atau `reports`; tanpa `year` =
           tahun produksi berjalan) -> `{ haulType, year, years, months: [{ month: 'YYYY-MM', planTon, reportedTon }] x 12, canImport }`
          GET  /api/haul-plan/export?type=&year=&format=xlsx|csv   (akses sama)
          POST /api/haul-plan/preview   (akses `settings`; multipart `file` <= 2 MB + `type`, tidak menulis) ->
           `{ rows: [{ n, label, month, planTon, reportedTon, status: new|changed|same|skip|error, old, errors, warnings }], warnings, summary }`,
           400 `HAUL_PLAN_FILE`, 413 `HAUL_PLAN_TOO_BIG`
          POST /api/haul-plan   (akses `settings`; `{ haulType, items: [{ month, planTon, reportedTon|null }] }`, satu transaksi,
           `reportedTon` null tidak menghapus aktual lama) -> `{ created, updated, same }`
Users     GET/POST /api/users | PUT /api/users/:id/(status|global-role) | PUT /api/users/:id/sites/:siteId | POST /api/users/:id/password
          (global, tanpa site: `requireAccount()`, lalu `userDenial()` di `packages/domain/src/user-admin.ts`. Dibuka developer, Admin pusat,
           dan akun dengan role `admin` di minimal satu site; selain itu 403. Admin site cuma melihat dan mengubah akun yang punya baris di
           site-nya; akun, site, atau akses di luar itu 404 tanpa menyebut site-nya, dan akun yang juga ada di site lain tidak bisa
           dinonaktifkan atau direset (409). Role semua site cuma diatur developer. Akun sendiri tidak bisa diubah, akun demo cuma melihat.
           GET -> `UsersData`, tiap baris memuat `denied` = alasan aksi yang ditolak (`lib/user-text.ts`).
           POST `{ username, fullName, title?, globalRole?, grants: [{ siteId, roleId }] }` -> 201 `{ user, temporaryPassword }`, username
           sudah ada 409 `USERNAME_TAKEN`. Reset password -> `{ user, temporaryPassword }`. Password sementara cuma ada di balasan itu
           (`no-store`) dan wajib diganti saat masuk. Body lain: status `{ isActive }`, global-role `{ globalRole }` (null = cabut, semua
           akses site-nya jadi nonaktif), sites `{ roleId, isActive }`. Semua tulis antre di satu kunci dan membaca ulang pelakunya di dalam
           transaksi, jadi selalu tersisa satu developer aktif. Akun yang membuka semua site juga 404 untuk admin site.
           Mengaktifkan lagi akun tidak mematikan sesi dari sebelum dinonaktifkan (cookie berlaku sampai 13 jam). Kalau akun
           dimatikan karena sesinya diduga dicuri, reset juga password-nya: itu yang mematikan semua sesi lama)
Koreksi   POST /api/units/:id/status | /operator   (akses `dispatch`) | /hm   (akses `cutover`)
          GET /api/cutover?shiftDate&shiftCode | /api/cutover/shifts | /states | /trips   (+ `unitId`)   (akses `cutover`)
          POST /api/cutover/corrections (cycle_edit, cycle_add, cycle_void, cycle_accept, fuel, session_hm, status)
          POST /api/cutover/close | /reopen   (close ditolak 409 selama operator tablet shift itu masih login; reopen cuma role admin, central_admin, developer)
Access    GET/PUT /api/access | GET /api/access/history   (akses `access`: admin, central_admin, developer)
          POST /api/access/roles | PATCH/DELETE /api/access/roles/:id   (role buatan sendiri)
          (GET -> `{ roles: [{ id, name, baseRole, isBuiltin, fullAccess, homeKey, userCount, keys }], catalog, version,
           updatedAt, updatedBy, canEdit }`; userCount = akun aktif di site ini;
           PUT, POST, PATCH, DELETE cuma central_admin + developer (`canManageRoles`), admin 403 `FORBIDDEN`, karena role berlaku di semua site;
           PUT body `{ version, roles: [{ id, keys, homeKey }] }` -> data terbaru; 409 `ACCESS_STALE` kalau version bukan versi
           terakhir, 400 `ACCESS_INVALID` dengan pesan per role; version = id baris `core.audit_log` terakhir dari
           `access_update`, `role_create`, `role_update`, `role_delete` (0 = bawaan);
           POST body `{ name, baseRole, keys, homeKey }` -> 201; PATCH body `{ version, name, baseRole }`, version basi = 409
           `ACCESS_STALE` seperti PUT; semuanya membalas data terbaru;
           baseRole = dispatcher | safety | manager | maintenance; 409 `ROLE_NAME_TAKEN` (tanpa beda huruf besar, juga id dan
           label ID/EN role bawaan, dan `operator`), 400 `ROLE_BUILTIN`, 409 `ROLE_IN_USE` selama ada baris `account_site`, juga yang nonaktif;
           history = 20 perubahan terakhir `{ id, at, by, action, roleName, roleEdit, changes }`; roleEdit = `{ name, baseRole, previousName,
           previousBaseRole }` untuk `role_update`, null untuk catatan lama)
Activity  GET  /api/activity?period=&kind=all|auth|failed|change|tablet&user=&q=&limit=   (akses `activity`, developer saja)
          (-> `{ periodLabel, items: [{ id, at, kind, actor: { id, name, role } | null, action, entity, entityId, ip, ua, data }],
           total, summary: { logins, failed, users, changes, tablet }, users }`; kind baris = login | logout | login_failed | change
           | tablet_in | tablet_out; gabungan `audit_log` site + `core.audit_log` + `operator_session`, periode pakai jam asli; limit
           default 100, maks 5000; baris core dibaca lewat `core()` (`site_id` kosong atau site aktif, maks 20.000 login gagal
           + 20.000 baris lain yang terbaru) lalu dikirim sebagai JSON ke query site, karena akun site tidak bisa membacanya;
           id berawalan `a` = site, `c` = core, `s` = sesi tablet;
           `format=xlsx` = export semua baris sesuai filter maks 5000; modul `server/modules/activity/*`, label di `lib/activity.ts`)
Shift     GET  /api/site/shift-schedule   (login apa pun: `{ versions }` = versi yang berlaku + sesudahnya, untuk browser)
          GET  /api/shifts | POST /api/shifts/preview | POST /api/shifts | DELETE /api/shifts/scheduled   (akses `shifts`)
          (GET -> `{ now, ishomaWindowMin, ishoma: { durationMin, groups }, versions }` terbaru dulu, status per versi
           active|transition|scheduled|past|cancelled; preview body 4 jam `HH:MM` -> `{ ok: true, version, transition, replacesScheduled }`
           atau `{ ok: false, code, field, message }`; POST body 4 jam + `expectTransitionStart` + `expectScheduledId` (id jadwal terjadwal yang dilihat, atau null)
           -> overview terbaru, 400 `SHIFT_INVALID`, 409 `SHIFT_PLAN_STALE` kalau shift sudah berganti sejak pratinjau atau
           ada jadwal terjadwal baru dari pengguna lain; DELETE 409 `SHIFT_NOTHING_SCHEDULED` atau
           `SHIFT_TRANSITION_STARTED`. Simpan/batal tercatat di `audit_log` `shift_schedule_update`/`shift_schedule_cancel`)
Kehadiran GET  /api/attendance?date=YYYY-MM-DD&shift=DS|NS   (akses `attendance`; tanpa keduanya = shift berjalan, cuma salah
           satu atau tanggal rusak 400 VALIDATION; -> `{ shift, now, summary, rows }`, baris dihitung `attendanceStatus`)
          GET  /api/attendance/operator/:id?date&shift   (laci rincian: `{ shift, row, sessions }`, sesi terbuka diringkas sampai
           sekarang `summaryLive`; 404 kalau tidak terjadwal dan tanpa sesi)
          GET  /api/attendance/export?date=YYYY-MM-DD    (Excel: sheet Shift Siang + Shift Malam, judul/nama file ikut bahasa)
Operator  GET  /api/operators   (akses `operators` atau `master`; `[{ id, name, employeeNo, crew, role, title, isActive, units,
           photoUpdatedAt, updatedAt }]`, tanpa sim_profile, PIN, dan isi foto; `updatedAt` = terbaru dari
           `photo_updated_at` dan `audit_log` entity `operator`, null kalau belum pernah diubah)
          PATCH /api/operators/:id   (akses `master`; body `{ name, employeeNo }`; NIK dipakai operator lain 409 `NIK_TAKEN`)
          GET  /api/operators/:id/photo   (login apa pun; gambar mentah, `Cache-Control: private, max-age=86400`, klien memakai
           `?v=<photoUpdatedAt>` supaya ganti foto langsung terlihat; 404 kalau belum ada foto)
          PUT  /api/operators/:id/photo   (akses `master`; body = file gambar, `Content-Type` image/jpeg|png|webp, maks 200 KB,
           selain itu 400; browser sudah memotong persegi 256 px JPEG lewat canvas) | DELETE = hapus foto
          (modul `server/modules/operators`; `GET /api/master/operators` ikut mengirim `photoUpdatedAt` untuk avatar di detail unit)
Tablet    GET  /api/tablet/units | GET /api/tablet/roster | POST /api/tablet/login | POST /api/tablet/logout
          (roster -> `{ shiftName, crew, expected, operators, others, timeZone, tzLabel }`; `expected` = id operator pilihan control room yang belum login atau null, orangnya ditaruh pertama di `operators` dan boleh dari crew lain, layar login web mengambil ulang tiap 30 detik (zona profil site, supaya jam tablet Android
           benar sebelum login); tiap operator `{ id, name, employeeNo, photoUpdatedAt, isRoster }`;
           `others` = operator (role `operator` saja, tanpa cadangan) crew yang sedang shift, atau dua crew di jendela login awal
           60 mnt, yang terjadwal di unit aktif lain `{ id, name, employeeNo, photoUpdatedAt, unitId }`. NIK dan foto ikut dikirim
           sebelum login supaya operator yakin memilih nama sendiri; tanpa sim_profile dan PIN)
          GET  /api/tablet/state | GET /api/tablet/geofences | GET /api/tablet/roads (`{ segments, signs }` dari DB, S4 + S5)
          (state membawa `shift.timeZone` (IANA) + `shift.tzLabel` = zona profil site, dipakai tablet Android memformat jam;
           `ritase` = ritase operator yang login di shift yang tampil (`tabletShift`: yang paling baru dari shift sekarang dan
           shift sesi); `ritaseToday` = `{ operatorDay, operatorShift, unitDay, shiftDate, shiftCode, resetAt }` (klien 24 Des),
           tablet mengambil ulang state pada `resetAt` (jam shift yang tampil selesai);
           `live.rit` tetap ritase unit untuk dashboard)
          GET  /api/tablet/operators/:id/photo?unit=  (tanpa sesi, layar pilih nama: cuma operator yang tampil di
                                   daftar unit itu, 404 selain itu; header sama dengan /api/tablet/photo)
          GET  /api/tablet/photo   (sesi tablet; foto operator sesi ini saja, header sama dengan /api/operators/:id/photo,
           404 kalau belum ada foto, 401 tanpa sesi; state membawa `operator.photoUpdatedAt` untuk `?v=` dan `operator.employeeNo`, `tabletPhotoUrl()`)
          (S6 pemandu arah: state membawa `fleet.haulSteps`, `fleet.retSteps`, `orderRoute.steps`, tiap langkah
           `{ atM, kind: left|right|straight|keep_left|keep_right|uturn|arrive, road, from, lon, lat }` (`from` = jalan sebelum simpang), dihitung `routeManeuvers` (`packages/domain/src/graph.ts`)
           dari `route.edges` + `route.from_node` dan graf jalan cache `roadGraph()`; ruas sudah hilang = `[]`. Ruas mentah tidak dikirim.
           Tablet menghitung posisi di rute (`alongRoute`) dan pengumuman (`maneuverCalls`) sendiri, suara lewat `lib/speech.ts`)
          (POST /api/tablet/login body `{ unitId, operatorId, pin }`: PIN salah = 401 `INVALID_PIN` "sisa N kali",
           salah ke-5 per operator = 429 `PIN_COOLDOWN` jeda 30 detik (`KEYS.tabletPinFails`, bukan kunci permanen,
           Redis mati = tanpa batas, keputusan Abel 15 Nov); shift sesi = shift sekarang atau shift berikutnya
           (login <= 60 mnt sebelum) yang crew-nya cocok dengan operator; transaksi login mengunci unit lalu operator
           (`pg_advisory_xact_lock`) supaya login bersamaan tidak membuka dua sesi; sesi terbuka milik operator itu dan unit itu
           ditutup `end_reason replaced` dengan ringkasan; kalau operator pindah dari unit lain, unit lama ditahan
           (Standby S07, tanpa operator), sesi simulasi di unit lain cuma ditutup (ops `operator_session` null tanpa hold, unit
           tetap dijalankan simulator); tiap unit yang berubah dapat UI `operator_changed`; `hm_login` kosong sampai P2H; roster menampilkan dua crew di jendela 60 mnt itu;
           unit yang dipegang jadi Standby S04 "Ganti shift & P2H" (`status_set` + `cmd:sim set_status`, kecuali breakdown terbuka)
           supaya truk diam selama P2H)
          POST /api/tablet/(status|breakdown|p2h|fit-check|messages|start-work) | POST /api/tablet/messages/read | POST /api/tablet/orders/:id/ack
          (POST /api/tablet/status body `{ status, reasonCode }`, reasonCode `/^[SDMFRP]\d{2}$/`, Idle = status delay kode F/R/P;
           Operasi dari status apa pun = Mulai kerja (syarat dan 409 sama, jadi Delay lalu Operasi tidak melewati P2H),
           Operasi saat status live sudah Operasi tidak mengubah apa pun;
           POST /api/tablet/breakdown body `{ categoryCode, note? }`, B09 Lainnya wajib note minimal 3 karakter;
           status dan breakdown menerima `clientId` opsional: hasilnya disimpan di `tablet_sync`, kirim ulang tidak dijalankan lagi)
          POST /api/tablet/sync   (kiriman tertunda, body `{ items: [{ clientId, sessionId, unitId, at, kind: status|breakdown|message,
           payload }] }` 1 sampai 100, payload sama dengan body route langsungnya, pesan wajib `quickCode`. Balasan
           `{ results: [{ clientId, outcome: applied|recorded|rejected, code, message }] }`. Kiriman yang TIDAK ada di `results` belum
           diproses: simpan dan kirim lagi. `message` terisi = tampilkan ke operator, null = tidak perlu ditampilkan.
           Pintunya cookie tablet site ini, tanpa syarat sesi masih terbuka (401 cuma tanpa cookie yang sah; 503 selama Redis putus, kirim lagi nanti); `sessionId`/`unitId` harus
           sama dengan cookie (`SESSION_MISMATCH`). `at` dibatasi antara login dan sekarang. Diproses dari yang terbaru.
           Code: `SESSION_CLOSED` (sesi ditutup atau lewat batas umur login), `SHIFT_CLOSED`, `NEWER_STATUS` (control room atau tombol lain
           sesudah `at`), `SUPERSEDED` (kiriman operator sendiri yang lebih baru), semuanya `recorded` = cuma catatan; `INVALID`,
           `WORK_NOT_STARTED`, dan code error route langsungnya = `rejected`. Lanjut operasi dari antrean tidak mencatat penugasan diterima. Breakdown dari antrean yang sama dengan breakdown terbuka
           (unit, operator, kategori sama, jam lapor berselisih kurang dari 2 menit) = laporan yang sama: tidak dibuat baru, event dikirim ulang.
           Breakdown yang berakhir `recorded` membuat alert `breakdown` tingkat warning "<unit> laporan breakdown telat: <kategori>" (dispatcher, maintenance, plus safety
           kalau kategorinya `safety_alert`), sekali per kiriman, kecuali control room sudah tahu dari breakdown lain; status unit tidak diubah)
          (POST /api/tablet/start-work tanpa body -> `{ status: 'operating', reasonCode: null, acknowledgedAt }`: Mulai kerja dari
           kartu Arahan penugasan. 409 berurutan: `P2H_REQUIRED` (P2H sesi ini belum dikirim), `UNIT_BREAKDOWN` (breakdown terbuka),
           `ALREADY_OPERATING` (status live sudah Operasi), `NO_ASSIGNMENT` (penugasan `kind 'none'`). Sukses: `acknowledgeAssignment`
           (idempoten per sesi), `order_updated { kind: 'assignment', unitId }`, lalu `status_set operating` + `cmd:sim set_status`)
          (POST /api/tablet/orders/:id/ack: `order_acked`, `cmd:sim order execute`, lalu status menurut `statusOnAck`
           (`assign_fleet` ke fleet, `follow_route`, `go_to`, `resume` = Operasi; `standby` = Standby kode perintah, default S06;
           `assign_fleet` tanpa fleet, `go_to_workshop`, `refuel` tidak mengubah status; dilewati kalau breakdown terbuka);
           Terima `resume` juga mencatat penugasan diterima)
          (pairing unit disimpan di localStorage tablet; state memuat `orderRoute`: rute follow_route yang masih berjalan
           (`acknowledged`/`in_progress`), atau null; dan `assignment` (`TabletAssignment`, `packages/shared/src/assignment.ts`):
           `{ kind: fleet|loader|support|none, fleetId, fleetName, loader: { unitId, operatorName }, load, dump, material, target:
           { ritase } | { production, unit }, trucks?, task?, assignedBy, assignedAt, acknowledgedAt, dumpOverridden?, pending? }` dari `assignmentFor`;
           `dump` = titik buang yang berlaku, `dumpOverridden` = diubah lewat Assign (kartu "(diubah)", garis rute fleet
           dihitung ulang ke area itu), `pending` = Next to dump/load yang menunggu `{ id, kind, status, dumpName,
           loaderUnitId, fleetName }`)
          (POST /api/tablet/p2h body `{ items, reasons, note?, hm? }`: items = jawaban semua poin template P2H kelas unit
           (`p2hTemplateForUnit`, kunci `item_key`; poin kurang atau tidak dikenal = 400),
           true aman / false X; reasons = alasan per kunci X, wajib untuk tiap X; sekali per sesi (kirim ulang atau dua request bersamaan: `UPDATE ... AND p2h IS NULL`, yang kalah dapat jawaban sama 200 tanpa efek samping); ada X kode stop = breakdowns.create B09
           (breakdown terbuka dipakai ulang: keterangan ditambah + status_set breakdown + cmd:sim breakdown; respon `{ ok, failed, warnings, breakdownId }`, X kode lain cuma `warnings`), tanpa X kode stop = Standby S06 "Menunggu perintah" (siap; tablet lanjut ke form Bugar selamat (fit-check), kerja dimulai dari start-work);
           `hm` opsional = HM awal isian operator (kolomnya terisi HM sistem, operator mengganti kalau HM meter beda, sejak 20 Des);
           kosong = `systemHm(HM terakhir sesi lain unit itu, HM live unit)` = terbesar; `hm` di bawah HM terakhir unit = 400.
           Disimpan ke `operator_session.hm_login` + `p2h.hm`, sumber di `p2h.hmSource`: `operator` kalau beda dari HM sistem,
           selain itu `system` (tidak ada angka = `hm_login` dibiarkan); state memuat `p2h: { done, lastHm, prevHm, template }`
           (`lastHm` = HM sistem untuk isian awal kolom, `prevHm` = batas bawah, `template` = formulir kelas unit selama P2H belum diisi);
           P2H juga mengisi `hm_logout` sesi sebelumnya di unit itu yang `replaced`/`timeout`/`shift_end` dan HM akhirnya kosong
           (`hm_logout_source next_operator`), publish `session_hm_filled`)
          POST /api/tablet/fit-check body `{ answers: { slept6h, medication, problem, ready }, honest: true }` -> `{ fit, risks }`
           (form bugar selamat setelah P2H lolos, pertanyaan di `apps/web/src/lib/fit-check.ts`; disimpan ke `fit_check` sekali per sesi
           (409 `FIT_CHECK_DONE`), P2H belum = 409 `P2H_REQUIRED`; jawaban berisiko tidak mengunci Mulai kerja, web langsung
           `insertAlert` tipe `fit_to_work` (warning, dispatcher + safety, `ref_table operator_session`) + UI `alert`;
           state memuat `fitCheck: { done }`)
          GET  /api/tablet/shift-summary -> `{ summary, loginAt, endsAt, shiftCode, shiftName, shiftDate, hmStart, prevHm, liveHm, hmEnd, materialNames }` (ringkasan sesi sampai sekarang, sesi tidak ditutup; `prevHm` = HM terakhir unit dari sesi lain, batas bawah kalau sesi belum punya HM awal; `liveHm` = HM telemetri untuk tombol Pakai HM terakhir; `hmEnd` = isian awal kolom HM akhir, `systemHm(HM terakhir sesi lain, HM live, hmStart)`, null = belum ada angka HM)
          POST /api/tablet/shift-end body `{ hm?, confirmLargeGap? }` -> `{ summary }` (Shift selesai; tanpa body atau `{}` = HM akhir sistem seperti `hmEnd`.
           `hm` dikirim = dicek `checkHmEnd`: di bawah HM awal (atau HM terakhir unit kalau sesi belum punya HM awal) = 400 `HM_BELOW_START`,
           sesi punya HM awal dan selisihnya lebih dari jam kerja + 1 jam tanpa `confirmLargeGap: true` = 400 `HM_LARGE_GAP`, sesi tetap terbuka. Tutup sesi `end_reason shift_end`,
           `hm_logout_source` `operator` kalau beda dari HM sistem, `system` kalau sama atau tidak dikirim (tanpa angka HM: `hm_logout` dan sumbernya kosong), lalu urutan publish: `operator_session` null `hold`, `cmd:sim` tahan unit, baru `status_set` Standby S07 (kecuali breakdown)
           supaya baris S07 di worker tanpa operator, cookie dihapus;
           sesi sudah tertutup = 401 `TABLET_LOGIN_REQUIRED`)
          (POST /api/tablet/logout = logout teknis: sesi ditutup `end_reason logout` tanpa HM akhir, unit ditahan seperti Shift selesai)
Cuaca     GET  /api/weather -> `{ condition, since, shiftStart, now, rainS, rains[] }` (login control room apa pun; cuaca + sejak, jam hujan
           shift berjalan, daftar hujan shift ini dari `weather_log`)
          POST /api/weather body `{ condition }` (`WEATHER_CONDITIONS`) -> `{ condition, since }` (akses `dispatch`, 403 untuk role lain;
           `weather.service.setWeather`: `cmd:sim weather` + `evt:ops weather_changed`, worker menutup/membuka `weather_log`)
Demo      GET  /api/demo/scenarios | POST /api/demo/scenarios/:id/run | POST /api/demo/(speed|weather|reset)
          (cuma ada kalau `DEMO_PANEL_ENABLED=true`, selain itu 404; GET login apa pun, POST akses `dispatch`, 403 untuk role lain;
           cuaca demo, SCN-04, dan reset memanggil `weather.service.setWeather` yang sama dengan POST /api/weather)
```

Endpoint demo cuma aktif kalau `DEMO_PANEL_ENABLED=true`.

## 7. Auth, role, sesi

- Control room: cookie `fms_session` (iron-session) berisi `{ userId, pw }`; `pw` = tanda pendek (sha256, 16 hex) dari hash password saat login, jadi password diganti atau direset = semua sesi lama akun itu mati. Satu-satunya pengecekan cookie masih sah: `activeAccount()` (`server/sites.ts`), dipakai proxy, controller, tile peta, dan SSE. `currentUser()` (`server/auth/session.ts`) membaca akun, akses site, dan role dari `core` tiap request (`accountSites` di `server/sites.ts`), jadi akses dicabut atau akun dinonaktifkan berlaku langsung. API tanpa akun = 401; tanpa akses ke site itu = 404, sama dengan site yang tidak ada. Web menolak start kalau `SESSION_SECRET` masih nilai contoh. `src/proxy.ts` (Next 16, pengganti middleware) menjaga semua halaman dan API per site kecuali `/login`, `/password`, dan tablet (aturan alamat: bagian 6). Satu login berlaku untuk semua site akun itu.
- Kode klien menulis alamat tanpa awalan lalu memasangnya lewat helper: `api()`, `sitePath()` / `siteKey()` (`lib/site-path.ts`), `useSitePath()`, `useSiteRouter()`, `useSitePathname()` (`lib/site-router.ts`), `SiteLink` (`components/site-link.tsx`). Dijaga `lib/site-links.test.ts`.
- Wajib ganti password (`core.account.must_change_password`): `accountSites()` membalas nol site, halaman dialihkan ke `/password`, API site dan `requireAccount()` (untuk API global) menjawab 403 `PASSWORD_CHANGE_REQUIRED`, file peta 401. Yang tetap bisa: `/password`, `POST /api/auth/password`, `GET /api/auth/me`, dan logout. Route ganti password memakai `currentAccount()`, bukan `requireUser()` atau `requireAccount()`, supaya owner dan akun yang wajib ganti tidak tertolak. Berhasil = cookie baru dan `user_password_change` di `core.audit_log`, tanpa isi password.
- Stream control room yang sudah terbuka mengecek ulang akun tiap 30 detik (`SSE_RECHECK_MS`, `userForSite()`): akun nonaktif, password berubah, wajib ganti password, atau akses site dicabut = stream ditutup; role atau role dasar berubah = event berikutnya disaring dengan yang baru. Browser lalu membaca `/api/auth/me` dan pindah ke `/login`, `/password`, atau `/` (`lib/live/leave.ts`). Masa berlaku cookie ikut dicek, jadi stream tidak hidup lebih lama dari sesinya. Satu pengecekan berjalan pada satu waktu. Database gagal dibaca atau tidak menjawab: stream tetap dan dicoba lagi di putaran berikutnya, tapi sesudah 10 putaran berturut-turut (`SSE_MAX_MISSED`, sekitar 5 menit) stream ditutup.
- Akun, role, dan akses site ada di schema `core` dan berlaku untuk semua site. Login (`auth.service.ts`) cuma mencocokkan password dan status akun dari `core.account`. Tujuan sesudah login ditentukan server: `next` kalau sah (`safeNextPath`) dan site-nya boleh dibuka, selain itu `/<site terakhir atau pertama>`, atau `/` kalau akun tidak punya site. Role `developer` dan `central_admin` disimpan di `core.account.global_role` dan membuka semua site; role lain per site di `core.account_site`.
- Akses per role disimpan di database: `core.role` (8 role bawaan `BUILTIN_ROLES` + role buatan sendiri ber-id `c_<8 hex>`, `full_access`, `home_key`, `base_role`) + `core.role_access` (kunci per role), dibaca lewat view `role` dan `role_access` di schema site. Katalog kunci, grup, label, dan kunci terkunci di `packages/shared/src/access.ts`; aturan murni (`canAccess`, `nextHomeKey`, `validateAccessSave`, `diffAccess`) di `packages/domain/src/access.ts`. Disaring di 3 tempat: menu (`menuFor`), proxy halaman, controller API (`requireAccess`). Tidak ada lagi `'*'`. Role dibaca sebagai baris, bukan enum: `RoleId` = teks bebas, dan id yang tidak ada di `AccessMap` berarti tanpa akses. Alert (`targetRoles`, isinya selalu role bawaan) disaring memakai `baseRole` di sesi, bukan id role.
- Site per request: `handle()` dan `applyRequestSite()` memasang site (`server/site-context.ts`), lalu `currentSite()`, `db()`, dan `redis()` mengikutinya (hub SSE: `hubFor(siteId)`). Tanpa konteks site = galat, tidak ada bawaan. Tidak boleh ada nilai per proses di `server/` yang bergantung site; pakai `perSite(nama, init)`. Dijaga `server/site-entry.test.ts` dan `server/site-isolation.test.ts`.
- Cache: `getRoleAccess()` dan `getRoles()` (`server/auth/access.ts`) berbagi satu cache per proses untuk semua site, dan tiap request membaca `access:version` di Redis nomor 0 (batas 300 ms); versi berubah = muat ulang dari DB (pemuatan yang sedang jalan cuma ditumpangi kalau versinya sama). Redis mati atau lambat: dimuat ulang paling lama tiap 30 detik, dan saat Redis hidup lagi dimuat ulang sekali.
- Redis mati di web: perintah ioredis antri selamanya (`maxRetriesPerRequest: null`), jadi perintah yang punya fallback cek dulu lewat `readyRedis()` (`server/redis-ready.ts`): jam site (`siteNow`) pakai jam server, rate limit login dan batas PIN tablet dilewati (dicatat di log). Kabar sesudah commit (geofence, jalan, rute, pengaturan) lewat `afterCommit()` (`server/after-commit.ts`): ditunggu paling lama 1 detik lalu cukup dicatat, respon tetap 2xx; yang masih antri terkirim begitu Redis tersambung lagi.
- Role `developer`: `full_access`, semua kunci lolos termasuk kunci yang ditambah nanti. Kunci `access` terkunci untuk admin, central_admin, dan developer (`accessLockedFor`; role lain tidak bisa diberi, mencegah naik akses sendiri). Menyimpan menu per role cuma `central_admin` dan `developer` (`canManageRoles`). Admin dan central_admin: semua kunci selain `activity`, termasuk `access` dan `shifts`. Developer, admin, central_admin, dan owner melihat semua alert (`seesAllAlerts`). Kunci `activity` (Log aktivitas) terkunci untuk developer saja (`lockedTo: ['developer']`), admin pun tidak bisa diberi karena isinya IP dan riwayat login semua orang.
- Role cuma melihat (`isReadOnlyRole`, sekarang `owner`): penjaganya satu, di `requireUser()` (`server/auth/session.ts`). Selain GET dan HEAD ditolak 403 `FORBIDDEN`; method dibaca dari yang dicatat `handle()`/`handleGlobal()`, dan kalau tidak diketahui dianggap mengubah data. Jadi route baru wajib lewat salah satu pembungkus itu, dan GET tidak boleh mengubah data (satu pengecualian lama: `GET /api/site/basemaps` menandai peta yang filenya hilang sebagai gagal). Login, logout, ganti password, dan route tablet tidak lewat `requireUser()`. Dijaga `app/api/site-guard.test.ts` (daftar route dari folder). Di layar, `useReadOnly()` (`lib/read-only.tsx`) cuma menyembunyikan tombol.
- Halaman awal per role = `role.home_key`; kalau menu itu tidak boleh dibuka, menu pertama yang boleh (`homeFor`). Role tanpa satu pun halaman: proxy menjawab 403 teks, tanpa redirect (cegah redirect berulang). Halaman yang tidak boleh dibuka dialihkan ke halaman awal dengan `?denied=<kunci>`; `AccessWatcher` di layout menampilkan toast lalu membuang parameternya.
- Menambah kunci baru: entri katalog di `packages/shared/src/access.ts`, `NAV` di `apps/web/src/lib/nav.ts` (kalau punya halaman), ikon di `components/shell/menu-icons.ts`, terjemahan label + deskripsi di `lib/i18n/en.ts`, `INSERT INTO role_access` di blok `access-defaults` migration core baru (`make migrate-new name=<nama> SCHEMA=core`), dan `data/master/users.json > role_access` (tes membandingkan keduanya). Bukan migration site: di sana `role_access` cuma view.
- Jadwal shift (menu Jam shift, kunci `shifts`, default developer, admin, central_admin). Sumber kebenaran tabel `shift_schedule`; aturan di `packages/domain/src/shift.ts` + `shift-plan.ts`. Worker, simulator, dan browser memasang jadwalnya lewat `setShiftSchedule` (satu per proses); web memakai jadwal site dari request lewat `setShiftScheduleResolver`, jadi `shiftAt`/`shiftByDate`/`previousShift` lama ikut tanpa diubah. Distribusi:
  - Web: `syncShiftSchedule()` (`server/shift-schedule.ts`) di `handle()` dan di layout `(app)`: cache per site + `shift:schedule:version` di Redis (batas 300 ms; Redis mati = muat ulang paling lama tiap 30 detik; DB gagal = jadwal lama tetap dipakai). Simpan/batal (`modules/shifts`): kunci advisory, tulis DB + `audit_log`, lalu berurutan `INCR shift:schedule:version`, `SET shift:schedule`, ops `shift_schedule_changed`, `cmd:sim shift_schedule`, UI `site_changed shifts` (tiap langkah sesudah commit dibatasi 1 detik, gagal cuma dicatat).
  - Worker: `loadScheduleIntoProcess` saat start (sebelum `shiftAt` pertama; menulis `shift:schedule` dan mengirim `cmd:sim shift_schedule` supaya simulator yang sudah jalan ikut, karena isi Redis bisa diganti seed) dan saat `shift_schedule_changed`.
  - Simulator: jadwal shift tidak dibaca dari DB. Saat start menunggu `shift:schedule` sampai 15 detik (worker bisa start bersamaan), kosong = versi awal; saat `cmd:sim shift_schedule` membaca ulang. Jadwal ikut snapshot `sim:state`.
  - Browser: layout mengirim jadwal awal ke `ShiftScheduleSync`, yang memuat ulang `GET /api/site/shift-schedule` saat `site_changed shifts` lalu `setShiftSchedule` di browser (bar atas, dispatch, detail unit). Tablet memakai info shift yang dihitung server di `state`.
- Zona waktu: satu zona saja, zona site dari profil aktif (`siteTimeZone()`, bka WITA, wbn WIT, mbma WITA; `DEFAULT_SITE_TZ` cuma cadangan sebelum profil dimuat). Tidak ada pilihan zona tampilan lagi (meeting 11 Des); Pengaturan > Umum cuma menampilkan zona ini. Helper `packages/domain/src/format.ts`: `setSiteTimeZone` / `siteTimeZone()` / `tzLabel()`; `fmtTime`, `fmtTimeSec`, `fmtDate*`, `fmtWeekday`, `shiftAt`, `siteDate`, `startOfSiteDay`, jendela laporan, hari Riwayat unit, jam jadwal shift, dan input jam "Estimasi ready" (`lib/breakdown-eta.ts`) semua memakai zona itu tanpa konversi.
  - Server: di web zona ikut site dari request (`setSiteTimeZoneResolver` di `server/site-context.ts`); worker, simulator, dan seed memasangnya sekali saat profil dimuat (`applySiteProfile` di `@fms/db`).
  - Browser: layout `(app)` dan `/tablet` merender `SiteTimeZoneSync` (`components/shell/site-tz-sync.tsx`) paling awal, jadi SSR dan browser sama. Pindah site (`make site` / `make site-prod`) mematikan app lalu app dinyalakan lagi, jadi halaman perlu dimuat ulang.
- Tablet: cookie `fms_tablet` berisi `{ siteId, unitId, operatorId, sessionId, renewedAt }`; sesi site lain ditolak. Cookie berlaku 13 jam dan disimpan ulang paling sering sekali per jam selama barisnya di `operator_session` masih terbuka dan operatornya aktif (`requireTablet`), jadi satu login bisa melewati dua shift. Umur maksimal satu login: akhir shift sesudah shift sesinya + 2 jam (`sessionExpiresAt`, jeda yang sama dengan timeout worker), dihitung dari baris DB tiap request dan tiap menit di stream; lewat itu 401 dan operator masuk lagi pakai PIN. Pairing unit disimpan di `localStorage` per site (`siteKey`, bungkus try/catch). Satu browser cuma memegang satu sesi tablet.
- Ini keamanan level demo. Jangan tampilkan password/PIN di UI selain teks bantuan di halaman login demo.

## 8. Integrasi alat asli nanti (cerita buat pitching)

Semua sumber data masuk lewat **adapter** yang mengubah format apa pun jadi `TelemetryV1` lalu XADD ke `tlm:raw`. Worker tidak perlu berubah.

| Sumber                                                 | Cara masuk yang umum                                                                                                                                                        |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GPS existing di unit (kata Mas Yosa "tinggal connect") | (a) ambil dari API platform vendor GPS, atau (b) arahkan device ke server kita (protokol TCP seperti Teltonika Codec 8 / GT06 lewat gateway seperti Traccar), atau (c) MQTT |
| Flow meter BBM (masuk & balik)                         | biasanya disambung ke input RS485/CAN/analog di GPS tracker, jadi datanya ikut paket GPS                                                                                    |
| Sensor level tangki (fuel sender)                      | analog/RS485/CAN lewat tracker, ikut paket GPS sebagai `fuelLevelL` (opsional)                                                                                              |
| Fuel rate dari ECU                                     | CAN bus J1939 lewat tracker yang mendukung CAN                                                                                                                              |
| Dashcam / MDVR                                         | video & event AI (ngantuk, main HP) dari platform MDVR atau RTSP; video lewat media gateway (MediaMTX / go2rtc) ke WebRTC/HLS                                               |
| CCTV tambang                                           | RTSP/ONVIF lewat media gateway yang sama                                                                                                                                    |
| Tablet operator                                        | PWA di tablet Android rugged (nanti bisa native), antrian offline                                                                                                           |
| Timbangan ROM                                          | integrasi serial/API timbangan, isi `payload` ritase batubara                                                                                                               |

Jaringan site tambang sering putus (blank spot di pit): device wajib buffer data, worker wajib terima data telat.

## 9. Jam simulasi

- Simulator pemilik jam. Tiap tick tulis `sim:clock` dan publish `clock`.
- Web punya helper `siteNow()` di server (`server/modules/units/units.controller.ts`) yang baca `sim:clock`. UI pakai waktu dari event `clock`, bukan `Date.now()` browser.
- Worker pakai `ts` dari telemetri untuk turunan. "Sekarang" worker (cek offline, timeout sesi, KPI, saran dispatch) = jam simulasi kalau `sim:clock` ada, kalau tidak jam dinding, tidak pernah lebih awal dari `ts` terakhir yang diproses. Jadi tanpa simulator, gateway mati tetap membuat unit offline.
- Mode produksi: jam = jam dinding (flag `SIM_ENABLED=false`). Simulator yang start dengan flag itu menghapus `sim:clock`, supaya jam simulasi lama tidak tertinggal.
- Fleet simulator dari database, baca saja: `apps/simulator/src/fleet-source.ts` membuka pool `@fms/db` dengan `readOnly` (`default_transaction_read_only`, tulis apa pun ditolak 25006) dan memakai `loadFleetWorld` (fleet + rute haul/return + `node_id` geofence + assignment terbuka hauler + `model_payload` + ruas dan simpul jalan `roads`, termasuk ruas nonaktif yang tetap ada di graf tapi tidak dipakai Dijkstra, plus `roads.signs` rambu batas speed aktif untuk profil speed pengemudi simulasi). Saat start dicoba 10 x 3 detik; DB tetap mati = fleet dari file seed (`fleetWorldFromFiles`, sama dengan tes dan `sim-check`). `cmd:sim fleets_changed`, `roads_changed`, dan `reset` memuat ulang (graf jalan dari DB menggantikan graf file; rute yang putus karena ruas dipecah disambung `repairEdgeRefs`, yang tidak bisa disambung dibuang dengan log peringatan; truk yang sedang di jalan memakai path lama sampai tujuan) sebelum perintah berikutnya; gagal = data lama dipakai. Simulator tetap tidak pernah menulis DB.

## 10. Docker

- Dev: `make dev` memanggil `make infra` (db + redis + migrate di Docker), lalu app jalan di laptop (hot reload).
- Database: satu database `fms_app`, diatur `scripts/site-db.sh` (dipanggil Makefile).
  - Schema `core` (migration `infra/db/core/`) dan satu schema per site (migration `infra/db/migrations/`). Sesudah migration site, `infra/db/site-link.sql` mengganti `app_user`, `role`, `role_access` di schema site jadi view ke `core`, dan mengalihkan foreign key akun ke `core.account`. Foreign key baru ke `core` ditambah di berkas itu, karena akun site tidak punya izin membuatnya.
  - Akun database: `fms` (superuser, cuma skrip dan migration core), `fms_core` (schema `core`), `fms_site_<id>` (pemilik schema site itu). Kode: `siteDb` / `getDb` dan `coreDb` di `packages/db/src/site-db.ts`; di web `db()` dan `core()`. Dua koneksi terpisah, jadi tidak bisa satu transaksi.
  - `.env`: `FMS_DB_HOST`, `FMS_DB_PORT` (kosong = `POSTGRES_PORT`), `FMS_DB_NAME` (kosong = `fms_app`, dibaca aplikasi, skrip, dan Makefile), `FMS_DB_PASSWORD_CORE`, `FMS_DB_PASSWORD_<ID>` per site, `FMS_DB_PASSWORD` (salinan password site aktif untuk `mapconv`), `FMS_SITE`, dan `FMS_REDIS_DB` (nomor Redis site aktif). Password acak dan site aktif ditulis skrip. `DATABASE_URL` dan `APP_DB` tidak dipakai aplikasi lagi; password superuser dikosongkan di container app.
  - `make infra-base` (server dan laptop): db + redis, migration core dan semua site terdaftar, tidak pernah membuat site. `make infra` (laptop): sama, lalu membuat site kosong kalau belum ada site sama sekali; berhenti kalau yang ada baru database lama yang belum diimpor. `/api/health` mengecek koneksi site dan core.
- Image DB: `imresamu/postgis:16-3.4` (multi-arch, isi sama dengan `postgis/postgis`). Image resmi cuma amd64, di Mac Apple Silicon jalan lewat emulasi: lambat dan crash berkala (backend exit code 2).
- Demo/pitching: `make up`, semua di Docker (build lokal), matikan dengan `make down`. Dockerfile dibuat di Fase 6:
  - Semua Dockerfile di-build dari root repo (compose profile `app`), `.dockerignore` membuang `node_modules`, `.next`, `docs`, `.env`, `data/source`.
  - `apps/web/Dockerfile`: multi-stage `node:24-alpine`, `corepack enable`, `next build` standalone (prebuild menyalin aset peta & brand ke `public/`), image berisi standalone + `.next/static` + `public/` + `data/`, `FMS_ROOT=/app`, healthcheck `/api/health`. Build-arg `APP_VERSION` (bawaan `dev`) dan `BUILD_TIME` (bawaan kosong) jadi `NEXT_PUBLIC_APP_VERSION` / `NEXT_PUBLIC_BUILD_TIME` saat `next build`, ditampilkan di menu profil bar atas ("Versi" + 7 huruf commit, "Build" + jam).
  - `apps/worker/Dockerfile`, `apps/simulator/Dockerfile`: `pnpm --filter <app> build` menjalankan `scripts/bundle-app.mjs` (esbuild, `dist/main.js`, worker juga `dist/seed.js`, paket `@fms/*` ikut di-bundle, dependency pihak ketiga tetap external; simulator ikut membundel `@fms/db` + driver `postgres`, dan di compose menunggu `db` sehat), lalu `pnpm deploy --prod --legacy` untuk dependency produksi. Jalan dengan `node dist/main.js` (bukan tsx). `esbuild` devDependency root.
  - Postgres diberi `shm_size: 256mb` (default Docker 64 MB terlalu kecil untuk query paralel).
- Server: GitHub Actions (`.github/workflows/docker.yml`) menjalankan `pnpm check`, lalu build image `linux/amd64` ke `ghcr.io/perspective-team/perspective-fms-{web,worker,simulator}` dengan tag `latest` dan `sha-xxxxxxx`; image web diberi build-arg `APP_VERSION=${{ github.sha }}` dan `BUILD_TIME` = waktu commit terakhir push (`github.event.head_commit.timestamp`, cadangan `repository.updated_at`). Server hanya `make up-prod` (`docs/09-deploy.md`). Image worker juga berisi `dist/seed.js` untuk `make seed-prod`, karena server tidak punya Node.
- Dockerfile menjalankan `pnpm fetch` dari lockfile sebelum `COPY . .`, dengan store pnpm di cache mount BuildKit (`id=fms-pnpm-store`, dipakai bareng 3 image, install `--prefer-offline`), jadi perubahan kode atau lockfile tidak mengunduh ulang semua dependency. Web menyimpan `.next/cache` (cache Turbopack) di cache mount `fms-web-next-cache`: build ulang web setelah ubah kode 85 jadi 33 detik di Mac.
- Batas memori per service (`mem_limit`): db 1 GB, redis 512 MB, worker 1,5 GB (juga dipakai `make seed-prod`), simulator 512 MB, web 1 GB, mapconv 2 GB + 1 CPU. Mengubah setelan Redis membuat container Redis dibuat ulang; Redis menyimpan AOF (`appendfsync everysec`) di volume `redis_data`, jadi stream yang belum diproses dan snapshot simulator selamat dari restart (hilang maks 1 detik terakhir).
- Peta dasar upload (spek `docs/superpowers/specs/2026-12-03-import-peta-site-design.md`): GeoPDF/GeoTIFF diunggah dari Site Editor per potongan 8 MB, web menggabungnya ke file di volume `site_maps` (`/data/site-maps`: `uploads/<id>.pdf|tif`, potongan di `uploads/<id>/`, hasil `tiles/<id>.mbtiles`, kerja sementara `tmp/<id>/`; semuanya di bawah subfolder `<site>/`, `siteMapsDir(siteId)`), lalu antre job di stream `mapconv:jobs`. Service compose `mapconv` memakai **image worker** (GDAL `gdal-tools gdal-driver-pdf gdal-driver-webp` dipasang di image worker, image naik ~390 MB), perintah `node --enable-source-maps dist/mapconv.js` (`apps/worker/src/mapconv/`, `dist/mapconv.js` dibundel `scripts/bundle-app.mjs`), `mem_limit` 2 GB, `cpus` 1, user `node`. Satu job sekaligus. Langkah GDAL: `gdalinfo` (wajib CRS + geotransform, area <= 50 km persegi, di dalam Indonesia), PDF dirender sekali ke GeoTIFF sementara, `gdalwarp` ke EPSG:3857 (VRT), `gdal_translate` ke MBTiles WebP (sampai zoom 20), `gdaladdo`; tiap langkah maksimal 15 menit (`TIMEOUT`), hasil dipindah atomik (`rename`). Render PDF dibatasi sisi terpanjang `PDF_MAX_PX` = 20.000 px (`convert.ts`) dan jalan satu core; ukur (`scripts/bench-mapconv.sh`): GeoTIFF 20.000 px 568 detik / 522 MiB puncak, GeoPDF raster JPEG 20.000 px 285 detik / 1,16 GiB, GeoPDF raster DEFLATE 776 detik (render 617 detik), jadi peta drone resolusi tinggi lebih aman sebagai GeoTIFF. Isolasi: `mapconv` cuma di network `internal` (`internal: true`: bisa ke `db` dan `redis`, tanpa internet; `db`, `redis`, `web` ada di `default` dan `internal`; `worker` cuma `default` dan tanpa volume `site_maps`), proses GDAL jalan dengan env minimal (tanpa rahasia DB/Redis, jaringan GDAL mati, driver PDF/GTiff dibuka eksplisit lewat `-if`). `mapconv` tidak memuat `.env` (tanpa `env_file`): env-nya cuma `FMS_DB_HOST`, `FMS_DB_PORT`, `FMS_DB_NAME`, `FMS_DB_PASSWORD`, `FMS_SITE`, `FMS_BRAND`, `REDIS_URL`, `SITE_MAPS_DIR`, `TZ` dari `x-app-env` plus `LOG_LEVEL`, jadi `SESSION_SECRET` dan rahasia lain tidak masuk ke container yang membuka file upload. Antrean: DB sumber kebenaran. Web XADD sesudah commit; tiap stream kosong (termasuk saat start) `sweepQueue` menandai baris `uploading` lebih dari 24 jam jadi `failed` `UPLOAD_ABANDONED` (potongan `uploads/<id>/` dihapus) lalu memproses baris `queued` paling lama, jadi job yang entri stream-nya hilang tetap jalan. Group stream hilang (`NOGROUP`, mis. Redis dikosongkan) dibuat ulang. Baris yang dihapus saat konversi (web menolak hapus `processing`, tapi kalau tetap terjadi): tile hasilnya dibuang. Saat start: job `processing` yatim jadi `failed` `INTERRUPTED`, lalu `cleanOrphans` (juga tiap 24 jam) menghapus file tanpa baris DB, tile baris `failed`, file asli baris `ready`, dan file asli baris `failed` lebih dari 7 hari. Baris DB selalu dibuat web sebelum file ditulis. Tes konverter butuh GDAL (tidak ada di Mac): `make mapconv-test` (stage `mapconv-test` image worker, bukan target default); `pnpm test` di Mac melewati tes GDAL. Di `make dev` web dan worker jalan di Mac, `make mapconv` menyalakan cuma `mapconv` di Docker dengan folder `data/local/site-maps` (`infra/compose.dev-mapconv.yml`, `SITE_MAPS_DIR` kosong = folder itu, gitignore). Keterbatasan Lingkup 1: peta aktif cuma satu per site (tiap site punya schema sendiri, dulu satu untuk semua profil); upload yang ditinggalkan di status "Upload belum selesai" (`uploading`) baru otomatis jadi Gagal setelah 24 jam (sebelum itu bisa dihapus manual dari daftar versi); `mapconv` satu replika (job `processing` diklaim ulang saat retry, jangan diskalakan).
- `data/` dibaca read-only oleh semua app (path relatif root repo; profil bka dari `data/master` + `data/site`, profil wbn dan mbma dari `data/profiles/<id>/`, file yang tidak ada di folder profil diambil dari bka; merek dari `data/brands/`). `.dockerignore` membuang `data/source` (Excel mentah klien).
- Env `SITE_PROFILE` (`bka` | `wbn` | `mbma`) dibaca hanya oleh seed (`make seed`, `make seed-prod`; juga `sim-check` yang jalan tanpa DB). Seed selalu mengisi site aktif (`FMS_SITE`, wajib ada): `SITE_PROFILE` boleh kosong, kalau diisi harus sama dengan `FMS_SITE`, kalau beda seed berhenti dengan galat. Profil aktif disimpan di schema site itu (`site_setting` key `site_profile`), worker memuatnya saat start. `FMS_SITE` diisi skrip di `.env` (`make site`, atau `make infra` / `make site-add` / `make site-import` kalau masih kosong), `FMS_BRAND` diisi `make brand`.

## 11. Anggaran performa

- Site Monitor: 35 unit (bka), 61 unit (wbn, ADT saja; dulu 302, lalu 122 ADT + EXC) sampai 191 unit (mbma, dump truck), loop render maksimal 20 fps (peta tablet juga, `pixelRatio` maks 1,5). Semua unit selalu digambar; site > 100 unit dilihat jauh (zoom < 14,5) loop 10 fps, zoom dekat 20 fps (`FAR_MINZOOM`, `FAR_ABOVE_UNITS`, `FAR_FRAME_MS` di `components/map/site-map.tsx`). Batas main thread browser: < 60% saat CPU diperlambat 4x (CDP) di zoom seluruh site. Ukuran terakhir `docs/07-simulator.md` bagian 13. Source GeoJSON hanya diperbarui saat unit bergerak, data unit berubah, atau pilihan berubah; jejak hanya saat ada titik baru. Sejak 1 Des 2026 peta live memakai `promoteId: 'id'` dan `updateData` yang cuma mengirim unit yang fiturnya berubah (unit diam tidak dikirim ulang); peta tablet masih `setData`. Interpolasi posisi di klien (`updateTrack` di `lib/live/store.ts`, dipakai peta live dan tablet): durasinya 1,5x jeda antar posisi baru (1,05 sampai 5,5 detik), jadi posisi yang telat sedikit atau unit jauh di tablet (tiap 5 detik) tidak berhenti-jalan; jeda lebih dari 6 detik (unit tadinya diam) pakai 2,5 detik. Unit di bawah 8 km/jam yang arahnya berbalik lebih dari 150 derajat dianggap mundur, ikon tetap menghadap arah lama. Unit di bawah 2 km/jam yang bergeser kurang dari 5 m (`STILL_M`) tidak dianimasikan (noise GPS saat diam, pelengkap saringan worker yang cuma untuk speed 0), supaya peta tablet yang mengikuti unit tidak bergoyang. Peta tablet memberi toleransi 4 ms pada batas 20 fps (`FRAME_SLACK_MS`), karena waktu rAF dibulatkan browser dan jarak gambar bisa melompat acak antara 50 dan 67 ms, yang terasa goyang di mode Ikut arah. Cincin breakdown dianimasikan lewat `setPaintProperty` layer `unit-pulse` (15 fps).
- Tiap `setData` unit (peta tablet) atau `updateData` (peta live; cuma petak yang kena unit berubah), MapLibre memotong ulang data per petak dan membuat atlas ikon per petak (diunggah ke GPU). Karena itu source `units` bawaannya `maxzoom` 12 (site cuma 1 sampai 2 petak, ketelitian ~1,2 m; dipakai peta lain: editor, peta rute, peta titik) dan ikon unit digambar 1,5x, bukan 2x. Site Monitor, tablet, dan playback pakai 15 (~0,15 m): dengan 12, unit yang berjalan tampak zig-zag kiri-kanan di zoom dekat karena posisinya terkunci ke kisi 1,2 m (keluhan Abel 1 Des 2026). Saat dilihat jauh, petak tetap ikut zoom tampilan, jadi bebannya sama.
- Gambar peta (`components/map/icons.ts`) dibuat saat layer memintanya (`styleimagemissing`) dan disimpan per tema selama sesi, jadi membuka peta tidak menggambar ~80 ikon sekaligus. File `/api/map/site/*` di-cache browser 5 menit dan dikirim terkompres; glyph di `/map/glyphs/` tetap statis (cache 1 hari).
- Peta ditutup overlay "Menyiapkan peta" (`role="status"`) di `components/map/site-map.tsx` sampai event `load` MapLibre terpicu dan prop `geofences` serta `roads` tidak `null`. Kalau peta gagal dimuat, yang tampil pesan error.
- Store live (`lib/live/store.ts`): `applyLite` memakai ulang objek unit yang datanya sama dan tidak mengganti state kalau tidak ada yang berubah. Daftar & papan langganan field yang ditampilkan saja (`useUnitsField('st')`, selector per field di baris/kartu), bukan seluruh `s.units`, supaya posisi baru tiap detik tidak membuat panel render ulang.
- Panel di atas peta dan sheet tablet tidak memakai `backdrop-blur` (blur di atas WebGL berat di GPU).
- ECharts didaftarkan sekali di `apps/web/src/lib/charts/echarts-setup.ts` (import bernama, dimuat dinamis oleh `chart.tsx`), jadi jenis grafik yang tidak dipakai tidak ikut terbundel.
- Bagian grafik yang bergerak cepat (garis waktu Playback) pakai prop `marker` di `Chart`: elemen di atas canvas, bukan opsi ECharts, supaya data tidak diproses & digambar ulang tiap frame.
- Sesudah SSE sambung ulang, server tidak memutar ulang event yang terlewat: control room `invalidateQueries` semua query kecuali `['settings']` (`lib/live/connector.tsx`), tablet ambil ulang state + `/api/tablet/roads` (`tablet-app.tsx`, sambungan dan penjaga sunyi 12 detik di `live-stream.ts`). Retry TanStack Query = `shouldRetry` (`lib/api.ts`): putus jaringan (status 0) dan 5xx dicoba lagi maks 2x, 4xx tidak; `/api/tablet/geofences` dan `/api/tablet/roads` diambil ulang tiap 30 detik selama error.
- Perintah dispatch: `insertOrder` jalan di transaksi dengan `pg_advisory_xact_lock(hashtext('order:<unitId>'))` (`orderLockKey`, juga dipakai `lockPendingAssign` Cari pengganti), jadi satu perintah `sent` per unit. `insertOrder` juga membatalkan `next_dump`/`next_load` unit itu yang masih `in_progress` (menunggu loading/dumping berikutnya; `dump_now` yang sudah diterima tidak). Perintah lama yang diganti dikembalikan di `replaced` dan diumumkan `order_updated { id, unitId, status: 'cancelled' }`; tablet cuma menyimpan satu kartu, Terima yang dapat 409 membuang kartu basi lalu ambil ulang state. Setujui saran: semua truk dicek dulu, lalu keputusan + semua perintah dalam satu transaksi. Aktivasi fleet membalas `skipped { unitId, reason }` untuk truk yang ditolak.
- SSE: klien yang tertinggal lebih dari 1 MB antrian (tablet sinyal jelek, tab tidur) diputus server (`server/realtime/sse.ts`, `MAX_BACKLOG`) supaya memori web tidak membengkak; EventSource menyambung ulang dan dapat snapshot baru. Batas SSE control room (tanpa snapshot awal): 8 KB per detik per 40 unit, maksimal 25 KB per detik (wbn 302 unit sebelum 2 Des 2026, sekarang 61 ADT; mbma 191 dump truck; belum diukur ulang). Diukur 1 Des 2026: bka 2,3 KB/detik, wbn 9,3 KB/detik (sebelum kirim-yang-berubah 56 KB/detik). Reconnect otomatis dengan backoff, tampilkan status koneksi. Tablet yang stream-nya tertutup cek sesi lewat `refetch()` state (sekalian segar), backoff diberi jitter plus minus 50% supaya tidak menyambung serentak setelah server restart. Klien putus saat setup SSE tetap melepas langganan (`closed` di luar `start()`).
- Event SSE yang memicu muat ulang daftar (dispatch, chat, breakdown, alert) lewat `useEventRefetch`/`createDebouncer` (`lib/live/event-refetch.ts`): paling banyak 1 request per detik per query. Invalidasi chat dan breakdown cukup di Rail (prefix kunci). Ringkasan dengan Rentang tanggal atau Pilih hari refresh 5 menit, Shift ini / Hari ini 30 detik (`refetchInterval` di `overview-view.tsx`).
- API dashboard p95 < 300 ms di lokal (pakai index yang ada, agregasi di SQL). Laporan 7/30 hari membaca ringkasan `unit_state_daily` + data hari berjalan (05-data-model bagian 3), worker menjalankan `ANALYZE` tiap jam supaya rencana query tetap benar setelah DB restart.
- Retensi `telemetry` sesuai `TELEMETRY_RETENTION_DAYS` (default 3 hari), dibersihkan worker tiap jam. Baris aksi `login`, `logout`, `login_failed` lebih dari 90 hari (jam asli) ikut dihapus tiap jam: di `core.audit_log` lewat fungsi `core.purge_auth_log()` (akun site cuma boleh memanggil fungsi itu), dan di `audit_log` site untuk baris lama hasil impor (`AUTH_LOG_RETENTION_DAYS` di `apps/worker/src/main.ts`). Audit perubahan data, akun, dan hak akses tidak dihapus.
- Tablet harus enak di tablet Android kelas menengah: hindari animasi berat, basemap pakai versi 2048 px.

## 12. Strategi test

- `packages/domain`: unit test wajib untuk semua rumus (PA/UA/EU, MF, saran dispatch, fuel ratio, deviasi BBM, tingkat overspeed, label lokasi, kalkulasi shift WITA) dan detektor (ritase, overspeed, idle) pakai urutan telemetri sintetis.
- Worker: test integrasi kecil (urutan pesan mentah masuk, cek ritase/overspeed tercatat benar).
- Tes database (`packages/db/src/test-db.ts`) selalu memakai site `bka`, site aktif apa pun, di dalam transaksi yang dibatalkan. Site `bka` belum ada atau belum di-seed: tesnya gagal di laptop (jalankan `make site-add SITE=bka`), dilewati di CI. Tes yang mengunci fleet, jalan, atau geofence pakai `withFleetRollback`, bukan `withRollback`, supaya file tes yang jalan bersamaan antre dan tidak saling mengunci.
- `make site-db-test`: tes skema, izin akun database, dan impor (`scripts/site-db.test.sh`) di project Docker terpisah `fms-dbtest`.
- E2E (Playwright): login, Site Monitor tampil dengan unit bergerak, jalankan SCN-01 lalu pop-up breakdown muncul, setujui saran dispatch SCN-05, ganti bahasa ID/EN, Shift selesai + toast tablet, beri dan cabut akses menu di Hak akses (developer; admin bisa membuka Hak akses tapi cuma melihat, dan bisa membuka Jam shift), ubah jam shift di Jam shift, arahan penugasan tablet (kartu Arahan penugasan, Mulai kerja, lencana Siap dan Belum diterima di papan Dispatch), layar Kehadiran (kartu, saring, laci, Excel) + login tablet lewat "Operator lain crew ini" yang langsung jadi Pindah unit, tambah dan hapus material di Master Data, Setting fleet (buat fleet baru di Area Front EX-05, Cari pengganti untuk DT-204, reset demo mengembalikan fleet bawaan, SCN-05/06/09 tetap jalan; fleet "Fleet E2E ..." buatan tes dihapus langsung dari DB di `afterAll` lewat `e2e/db.ts`), unit breakdown (penanda truk breakdown di papan Dispatch dan MF tanpa truk itu), kotak cari Papan dan Setting fleet (`e2e/fleet-search.spec.ts`, `?q=`), layer "Nama area" nyala lalu mati (`e2e/smoke.spec.ts`), Laporan P2H & kesiapan kerja + unduh CSV ber-BOM, cari dan urut tabel Laporan + label kelas unit, laci Rincian P2H lewat keyboard (`e2e/reports.spec.ts`).
- E2E: `pnpm e2e` (`e2e/smoke.spec.ts` 8 test + `e2e/quick-search.spec.ts` 3 test + `e2e/reports.spec.ts` 5 test (rentang tanggal, cetak, CSV P2H, cari dan urut, Rincian P2H) + `e2e/fleet-search.spec.ts` 1 test + `e2e/unit-assign.spec.ts` 1 test + `e2e/activity.spec.ts` 2 test + `e2e/site-map-import.spec.ts` 2 test (butuh service `mapconv`) + `e2e/i18n.spec.ts` 6 test + `e2e/shift-end.spec.ts` 2 test x 2 ukuran layar = 4 + `e2e/access.spec.ts` 9 test + `e2e/shifts.spec.ts` 2 test + `e2e/assignment.spec.ts` 2 test x 2 ukuran layar = 4 + `e2e/attendance.spec.ts` 3 test + `e2e/material.spec.ts` 4 test + `e2e/material-shots.spec.ts` 1 test (tangkapan layar material, tanpa ubah data) + `e2e/fleet-setting.spec.ts` 4 test + `e2e/breakdown-replacement.spec.ts` 1 test + `e2e/event-report.spec.ts` 1 test x 2 ukuran layar = 2 + `e2e/units.spec.ts` 12 test (daftar Unit, detail, tab per hak akses, Buka detail di Site Monitor, tab Riwayat; menggantikan `unit-history.spec.ts`) + `e2e/operators.spec.ts` 3 test (daftar Operator, unggah foto, NIK unik, bar atas tablet dengan foto operator sesi, safety lihat saja) + `e2e/site.spec.ts` 21 test + `e2e/playback.spec.ts` 1 test + `e2e/tablet-guidance.spec.ts` 1 test + `e2e/tablet-signs.spec.ts` 1 test + `e2e/site-rewrite.spec.ts` 5 test + `e2e/multi-site-tz.spec.ts` 2 test + `e2e/multi-site.spec.ts` 10 test (pemisahan site; butuh site mbma dan wbn dengan worker + simulator masing-masing, akun uji dibuat dan dihapus sendiri) + `e2e/owner.spec.ts` 1 test (role Owner tanpa tombol ubah, akun dibuat dan dihapus tesnya) + `e2e/cutover.spec.ts` 3 test (koreksi ritase, tutup dan buka lagi shift, ubah status dan HM dari panel unit, ganti operator sampai login di tablet), total 122 di 29 file (25 Des 2026); `e2e/i18n.spec.ts` ikut menelusuri `/attendance` di mode Inggris; helper login, pemuat `.env`, `s()` (alamat berawalan site yang dites, `FMS_SITE`), dan `pickOption` (memilih opsi `SearchSelect`: buka, ketik di kolom cari, klik opsi; semua dropdown pakai ini, bukan `selectOption`) di `e2e/helpers.ts`, helper tablet (`pairAndLogin`, `submitP2h`, `tabletState`, `waitLive`, `dismissBanners` untuk menutup pesan "Mengerti" dari data live) di `e2e/tablet-helpers.ts`, variabel `BASE_URL`, `DEVELOPER_PASSWORD`; tanpa `DEVELOPER_PASSWORD` tes developer dilewati). App harus sudah jalan (`make dev` atau `make up`).
- Capture: `pnpm capture` (lihat 08-demo-script). Dokumen PDF internal: `pnpm docs:pdf`.
