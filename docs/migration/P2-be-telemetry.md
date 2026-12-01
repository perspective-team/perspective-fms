# P2: Simulator dan pipeline telemetri `be-fms` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** simulator 38 unit dan worker telemetri repo lama jalan di `be-fms` dengan keluaran yang sama persis dengan repo lama, tahan data telat, dobel, dan restart, lengkap dengan job pg-boss, `make sim-check`, benchmark throughput, image simulator, dan `make dev-fms`.

**Architecture:** `apps/simulator` (app milik proyek) adalah engine lama yang dipindah lalu dipecah per tanggung jawab di bawah penjaga golden yang ditangkap langsung dari kode lama; runtime-nya menulis `tlm:raw`, `evt:ops`, dan `sim:clock` lewat `@be-fms/realtime`. `apps/worker/src/telemetry/` adalah konsumen satu instance (lock Redis): klaim pending (XAUTOCLAIM), baca batch, saring lewat checkpoint per unit, prosesor murni menghasilkan daftar tulisan, satu transaksi per batch bersama checkpoint, lalu publish event UI, simpan `worker:state`, baru XACK. Timer di bawah satu menit milik pipeline; rollup 5 menit dan retensi 1 jam jadi jadwal pg-boss.

**Tech Stack:** Node 26.12.1, TypeScript strict, ioredis 6.0.0 (stream, XAUTOCLAIM, XINFO), Kysely 0.29.7 + `sql` (PostGIS), pg-boss 12.38.0 (`schedule` cron menit, `send`), Zod 4.6.7, pino lewat `createLogger` core, Vitest 5.0.5, Docker.

**Spec:** `perspective-fms/docs/07-simulator.md`; `perspective-fms/docs/04-architecture.md` bagian 4, 5, 9, 10, 11; `00-master-plan.md` D5, D7, D12, D15, D16, D17, D18, bagian 3, 5, 6.1, 7.3, 8.1, 10 butir 4, 12; `inventory-backend.md` bagian 3, 4, 5, 7, 8, 12; `P1-be-foundation.md` bagian "Interface baru untuk master plan" dan tabel "db: pola query" (`be-fms/docs/fms-packages.md`).

## Global Constraints

Semua baris di `00-master-plan.md` bagian 5 berlaku. Tambahan fase ini:

- Repo `/Users/nexiomacbookpro/Desktop/Tools/Perspective/be-fms` (path di rencana ini relatif ke sini), branch `feat/p2-telemetry` dari `dev` setelah P1 di-merge. Setiap perintah, termasuk `git` dan `docker`, ditulis dan dijalankan persis `fnm exec --using=26.12.1 <perintah>`.
- Repo lama cuma dibaca. Kode lama dijalankan (tidak diubah) oleh skrip di `tools/legacy-capture/` lewat tsx repo lama dengan Node 26.12.1, supaya V8 sama dengan kode baru dan angka floating point identik. DB demo lama (port 5433) tidak disentuh: capture worker memakai container sementara `fms-legacy-capture` di `127.0.0.1:5439` yang dihapus setelah dipakai.
- File golden (`apps/simulator/src/testing/golden/*`, `tests/telemetry/golden/*`) tidak pernah diubah supaya tes lulus. Beda dengan golden = bug port; dicari di kode baru atau port P1, bukan di golden.
- Port engine wajib identik bit per bit untuk seed yang sama: urutan pemanggilan `Rng`, urutan iterasi `Map`/array, dan bentuk ekspresi aritmetika tidak diubah. Angka ajaib diganti konstanta bernama dengan nilai persis, tanpa menyederhanakan rumus.
- Pakai yang sudah dibuat P1, jangan menduplikasi (jscpd 70 token gagal): `@be-fms/db` (helper tipe/geo, `chunks`, `FMS_TABLES`, `refreshStateDaily`), `@be-fms/realtime` (`createRedis`, `requireRedisUrl`, `createBus`, `appendEntries`, `ensureGroup`, `readGroup`, `ackEntries`, `claimStale`, `TELEMETRY_STREAM`, `OPS_STREAM`, `createSiteClock`, `simClockFields`, `testRedisUrl`, `TEST_REDIS_DB`), `Rng` dan formatter di `@be-fms/domain`. SQL yang dipakai lebih dari satu app masuk `@be-fms/db` (keputusan P1).
- Aturan tipe dan query P1 (`docs/fms-packages.md` "db: pola query") berlaku: kolom `date` dibaca `dateText` dan ditulis string `YYYY-MM-DD` atau `dateParam`; `numeric` lewat `num()`/`::float8`; `count` lewat `countInt()`/`::int`; `jsonb` ditulis lewat `jsonb()`; geometri lewat `pointGeom`/`lon`/`lat`/`asGeoJson`; bulk insert lewat `chunks(rows, chunkSizeFor(kolom))`, bukan `jsonb_to_recordset`; identifier cuma dari konstanta (`sql.ref`, `sql.table`).
- Nama Redis baru cuma lewat `packages/realtime/src/channels.ts`: `STREAMS.deadLetter = "dlq:worker"`, `STREAM_MAXLEN.deadLetter = 10_000`, `KEYS.workerLock = "worker:lock"`.
- DB logis Redis: 0 milik `make dev`/`make dev-fms`; P1 memakai 15 (realtime) dan 14 (seed); P2 menambah `TEST_REDIS_DB.simulator = 13`, `TEST_REDIS_DB.worker = 12`, `TEST_REDIS_DB.telemetry = 11`; benchmark memakai 10. Pub/sub Redis tidak terpisah per DB logis, jadi tes tidak pernah PUBLISH ke `cmd:sim` atau `ui:events` di Redis asli (pakai bus palsu). Tidak ada `FLUSHALL`/`FLUSHDB`: tes menghapus key miliknya sendiri dengan `DEL`.
- Tes yang butuh data master FMS di Postgres ada di `tests/telemetry/` dan jalan lewat `make test-telemetry` di database `<db>_telemetry` (master di-seed sekali per run oleh global setup, tulisan tiap tes di `withRollback`, file berurutan). `project.mk` menjadikannya prasyarat `test-integration`.
- ID baris turunan yang dibuat worker (`cycle`, `alert`, `overspeed_event`, `breakdown`, `refuel_event`, `dispatch_suggestion`) dibuat di worker dengan `newId()` core sebelum ditulis, supaya event UI dan rujukan antar baris tidak butuh `RETURNING`.
- ACK Redis cuma setelah commit. Tidak ada `catch` yang menelan error tulis: error sementara diulang dengan jeda, error permanen masuk `dlq:worker` dan di-log level `error`.
- Worker satu instance: lock `worker:lock` (TTL 15 detik, diperpanjang tiap 5 detik). Simulator tidak menulis ke Postgres.
- Skenario di simulator cuma SCN-01, SCN-02, SCN-03, SCN-07, SCN-10 (ditambah 20 Nov di demo lama: dashcam DT-205 mengirim `dms: 'drowsy'` di sampel berikutnya, worker membuat alert Fatigue; dari 10 skenario). SCN-04, SCN-05, SCN-06, SCN-08, SCN-09 milik modul demo P6 (pg-boss + `cmd:sim`/`evt:ops` yang sudah didukung engine dan worker P2).
- File milik template tidak diubah: `apps/worker/src/runtime/**`, `apps/worker/src/healthcheck.ts`, `Dockerfile`, `.dockerignore`, `compose.yml`, `Makefile`, `make/**`, `scripts/**`, `packages/tooling/**`, `packages/core/**` (kecuali `project-schema.ts`, `project-codes.ts`, `schema.gen.ts`). Target template cuma diperluas dengan prasyarat di `project.mk`.
- Teks alert dan saran yang ditulis ke DB = kalimat Indonesia lama persis (D18: diterjemahkan pola `localize-data` di `fe-fms`). Log aplikasi bahasa Inggris. Komentar satu baris bahasa Inggris.
- Tiap tugas: `fnm exec --using=26.12.1 make check` exit 0 sebelum commit. File tes juga maksimal 300 baris dan complexity 10 (yang dimatikan untuk tes cuma angka ajaib, panjang fungsi, dan larangan `new Date()`).
- Aturan shell Abel: baca file pakai Read/Grep/Glob; satu perintah sederhana per langkah, tanpa `$(...)`, backtick, `for`/`while`, subshell `( )`; ubah file pakai Edit/Write; jangan `rm -rf` (hapus satu file dengan `rm <file>`). Menunggu container sehat = ulangi perintah cek secara manual, bukan loop.

## Review Focus

1. **Stack dimatikan lalu dinyalakan lagi (Redis kosong, simulator warm-up ulang dari awal shift):** ritase, BBM, dan alert tidak boleh dobel. Diharapkan: sampel dengan `ts` di bawah atau sama dengan checkpoint per unit dibuang, KPI sebelum dan sesudah sama. Tes: tugas 10 tes "redis wiped", tugas 13 langkah 4 butir 3.
2. **Dua worker di satu Redis (`make dev-fms` saat worker Docker jalan):** worker kedua menunggu `worker:lock` dengan log `waiting for the worker lock`, tidak ada pemrosesan terbelah. Tes: tugas 10 `lock.int.test.ts`, tugas 13 langkah 4 butir 4.
3. **Postgres mati 30 detik di tengah stream:** worker berhenti ACK, mengulang commit dengan jeda 1, 2, 5, 10 detik, lalu lanjut tanpa data hilang atau dobel; batch yang selalu gagal (error permanen) masuk `dlq:worker` dan tidak memblokir. Tes: tugas 9 `commit.test.ts`, tugas 13 langkah 4 butir 5.
4. **Ganti shift 18:00 dan 06:00 WITA serta tengah malam:** interval status dipotong di batas shift, counter ritase mulai dari 0 di shift baru, `sim-check` shift malam sama dengan repo lama. Tes: tugas 7 `status.test.ts` dan `cycles.test.ts`, tugas 3 langkah 4 (NS).
5. **Warm-up satu shift penuh di laptop:** worker menguras backlog minimal 2.250 pesan/detik, jadi warm-up 12 jam (sekitar 820.800 pesan) selesai di bawah 6,5 menit. Tes: tugas 12.

---

### Task 1: Inventaris P1, kerangka `apps/simulator`, golden simulator lama

**Files:**
- Modify: `docs/PROGRESS.md` (bagian baru "P2 mapping")
- Create: `apps/simulator/package.json`, `apps/simulator/tsconfig.json`
- Modify: `tsconfig.json` (reference `./apps/simulator`), `vitest.config.ts` (`unitProject("simulator", "apps/simulator")`), `eslint.config.mjs` (`ignores` untuk `tools/legacy-capture/**`), `pnpm-lock.yaml` (lewat pnpm)
- Create: `apps/simulator/src/testing/golden-harness.ts`, `tools/legacy-capture/capture-sim.ts`
- Create (hasil capture): `apps/simulator/src/testing/golden/engine-g1.json`, `engine-g2.json`, `engine-g3.json`, `sim-check-ds-2026-11-05.txt`, `sim-check-ns-2026-11-05.txt`
- Test: `apps/simulator/src/testing/golden-harness.test.ts`

**Interfaces:**
- Consumes: hasil P1 (dicek di langkah 1).
- Produces: `GOLDEN_CONFIGS: Record<GoldenName, GoldenConfig>`, `canonicalLine(msg: object): string`, `forEachChunk(factory: EngineFactory, config: GoldenConfig, idFor: (n: number) => unknown, onChunk: (chunk: { index: number; telemetry: object[]; ops: object[] }) => void | Promise<void>): Promise<void>` (satu chunk = 60 detik, dipakai juga capture worker tugas 6, golden worker tugas 9, dan tes restart tugas 10), `runGolden(factory: EngineFactory, config: GoldenConfig, idFor: (n: number) => unknown): GoldenDigest`, `readEngineGolden(name: GoldenName): GoldenDigest`, `readSimCheckGolden(shift: "ds" | "ns"): string`. Tipe: `GoldenName = "g1" | "g2" | "g3"`; `ScriptStep = { at: number; cmd?: Record<string, unknown>; mechanicTo?: string; restore?: true }`; `GoldenConfig = { name: GoldenName; seed: number; randomEvents: boolean; randomWeather: boolean; start: string; seconds: number; script: readonly ScriptStep[] }`; `EngineLike` struktural (`simTime: number`, `units: Map<string, { pos: { x: number; y: number } }>`, `world: { proj: { toLonLat(x: number, y: number): [number, number] } }`, `advance(s: number): void`, `command(c: never): void`, `snapshot(): string`, `restore(json: string): void`); `EngineFactory = (sink: { telemetry(m: object): void; ops(e: object): void }, opts: { seed: number; emitIntervalS: number; randomEvents: boolean; randomWeather: boolean }, startMs: number) => EngineLike`; `GoldenDigest = { name: GoldenName; counts: { telemetry: number; ops: number; opsByType: Record<string, number> }; sha256: string; windows: Array<{ sha256: string; units: Record<string, string> }>; head: string[]; finalSimTime: string }`.

- [ ] **Step 1: Branch dan "P2 mapping"**

Run: `fnm exec --using=26.12.1 git log --oneline -3 dev` Expected: ada `chore: merge p1 foundation`; kalau tidak ada, berhenti dan laporkan.
Run: `fnm exec --using=26.12.1 git checkout dev`, lalu `fnm exec --using=26.12.1 git checkout -b feat/p2-telemetry`.
Pakai Grep/Read untuk memastikan nama P1 berikut ada (bentuk di `P1-be-foundation.md` "Interface baru untuk master plan"): kunci config `REDIS_URL`, `SIM_*` (7), `TELEMETRY_RETENTION_DAYS`, `TELEMETRY_SAVE_INTERVAL_S`, `WORKER_CONSUMER`; `@be-fms/realtime` (`STREAMS`, `STREAM_MAXLEN`, `CONSUMER_GROUPS`, `CHANNELS`, `KEYS`, `STREAM_DATA_FIELD`, `telemetryV1Schema`, `opsEventSchema`, `simCommandSchema`, `createRedis`, `requireRedisUrl`, `createBus`, `appendEntries`, `ensureGroup`, `readGroup`, `ackEntries`, `claimStale`, `TELEMETRY_STREAM`, `OPS_STREAM`, `createSiteClock`, `simClockFields`, `@be-fms/realtime/testing`); `@be-fms/domain` (enum, `TelemetryV1`, `Rng`, `shiftAt`, `shiftByDate`, `startOfSiteDay`, `pointAt`, `RoadGraph`, `GeofenceIndex`, `LocalProjection`, `SITE_ORIGIN`, `prepareRoads`, `TelemetryInterpreter` dengan konstruktor objek opsi, `createLocator`, `fmtNumber`, `fmtSpeed`, `OVERSPEED_LABEL`, `refuelDeviationPct`, `suggestRebalance`, `computeTimeModel`, `fleetFigures`, `fuelRatio`); `@be-fms/site-data` (`loadSiteData`, field `SiteData`, `mergeRules`, `assignRulesInPlace`, `ruleOverridesSchema`, `targetOverridesSchema`, `EMPTY_SETTINGS`); `@be-fms/contracts` (`uiEventSchema`, `UiEvent`, `alertLiteSchema`, `unitLiteSchema`, `unitLiveSchema`, `kpiShiftSchema`, `cycleEventSchema`); `@be-fms/db` (`FMS_TABLES`, `refreshStateDaily`, helper "db: pola query"); `@be-fms/seed` (`runSeed`, `clearLiveState`); skill `port-large-file`. Tulis tabel "P2 mapping" di `docs/PROGRESS.md`: nama yang beda dari rencana P1 = baris `rencana -> nama/path asli`; di sisa rencana ini nama P2 berarti padanan yang tercatat. Nama yang tidak ada = BLOCKED (catat, kerjakan tugas lain).

- [ ] **Step 2: Tulis tes yang gagal**

```ts
// apps/simulator/src/testing/golden-harness.test.ts
it('canonical lines sort keys and mask generated ids', () => {
  expect(canonicalLine({ type: 'order_acked', orderId: 9001, ts: 't' })).toBe(
    '{"orderId":"<id>","ts":"t","type":"order_acked"}',
  )
  expect(canonicalLine({ unitId: 'DT-101', breakdownId: null })).toBe(
    '{"breakdownId":null,"unitId":"DT-101"}',
  )
})
it('a fake engine gives the same digest twice and one window per 600 s', () => {
  const cfg = { ...GOLDEN_CONFIGS.g1, seconds: 1200 }
  expect(runGolden(fakeFactory, cfg, (n) => n)).toEqual(runGolden(fakeFactory, cfg, (n) => n))
  expect(runGolden(fakeFactory, cfg, (n) => n).windows).toHaveLength(2)
})
it('the captured goldens are complete', () => {
  for (const name of ['g1', 'g2', 'g3'] as const)
    expect(readEngineGolden(name).counts.telemetry).toBeGreaterThan(100_000)
  expect(readSimCheckGolden('ds')).toContain(
    'Total OB 12739 BCM (target spec ~11.600), batubara 2082 ton (~1.980)',
  )
  expect(readSimCheckGolden('ns')).toContain(
    'Total OB 12810 BCM (target spec ~11.600), batubara 2064 ton (~1.980)',
  )
})
```

`fakeFactory` = engine palsu di file tes: tiap `advance(1)` mengirim satu telemetri `{ unitId: "X", ts }`. Angka total = hasil `sim:check` repo lama di Node 26.12.1 (diukur 4 Nov 2026).

- [ ] **Step 3: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project simulator golden-harness` Expected: FAIL (`golden-harness.js` dan golden belum ada).

- [ ] **Step 4: Implementasi kerangka, harness, capture**

`apps/simulator/package.json`: `@be-fms/simulator`, `private`, `type: module`; scripts `dev` = `tsx watch --conditions=workspace-source src/main.ts`, `start` = `node --enable-source-maps dist/main.js`, `sim:check` = `tsx --conditions=workspace-source src/check/main.ts`, `sim:fill` = `tsx --conditions=workspace-source src/tools/fill-stream.ts`; dependency lewat `fnm exec --using=26.12.1 pnpm --filter @be-fms/simulator add @be-fms/core@workspace:* @be-fms/domain@workspace:* @be-fms/realtime@workspace:* @be-fms/site-data@workspace:* zod@4.6.7` dan dev `@types/node@26.6.5 tsx@4.23.15`. `tsconfig.json` = bentuk `apps/worker/tsconfig.json` dengan references `packages/core`, `packages/domain`, `packages/realtime`, `packages/site-data`.

`golden-harness.ts` (tanpa impor paket be-fms, cuma `node:crypto` dan `node:fs`, karena juga dijalankan tsx repo lama). `GOLDEN_CONFIGS` (semua `emitIntervalS: 2`):

| name | seed | randomEvents | randomWeather | start                       | seconds | script   |
| ---- | ---- | ------------ | ------------- | --------------------------- | ------- | -------- |
| g1   | 42   | false        | false         | `2026-11-05T06:00:00+08:00` | 7200    | kosong   |
| g2   | 7    | true         | true          | `2026-11-05T11:00:00+08:00` | 14400   | kosong   |
| g3   | 42   | false        | false         | `2026-11-05T06:00:00+08:00` | 9000    | tabel G3 |

Script G3 (`at` = detik dari start, dijalankan sebelum chunk di offset itu, urut tabel):

| at   | langkah                                                                                                                 |
| ---- | ----------------------------------------------------------------------------------------------------------------------- |
| 2400 | `{ cmd: "run_scenario", scenarioId: "SCN-01" }`                                                                         |
| 2700 | `{ cmd: "run_scenario", scenarioId: "SCN-02" }`                                                                         |
| 2820 | `{ cmd: "run_scenario", scenarioId: "SCN-03" }`                                                                         |
| 2880 | `{ cmd: "run_scenario", scenarioId: "SCN-07" }`                                                                         |
| 3600 | `{ cmd: "weather", condition: "hujan_ringan" }`                                                                         |
| 3780 | `{ cmd: "weather", condition: "cerah" }`                                                                                |
| 3900 | `{ cmd: "offline", unitId: "DT-302", seconds: 90 }`                                                                     |
| 4080 | `{ cmd: "order", unitId: "DT-209", kind: "assign_fleet", orderId: { $id: 1 }, fleetId: "F4", execute: false }`          |
| 4200 | `{ cmd: "fleet_active", fleetId: "F5", active: true }`, lalu `{ cmd: "assign_fleet", unitId: "DT-305", fleetId: "F5" }` |
| 4500 | `{ cmd: "breakdown", unitId: "DT-101", categoryCode: "B02" }`                                                           |
| 4560 | `{ mechanicTo: "DT-101" }`                                                                                              |
| 5100 | `{ cmd: "repair", unitId: "DT-101" }`                                                                                   |
| 5160 | `{ cmd: "set_status", unitId: "DT-102", status: "standby", reasonCode: "S06" }`                                         |
| 5280 | `{ cmd: "set_status", unitId: "DT-102", status: "operating", reasonCode: null }`                                        |
| 5400 | `{ cmd: "order", unitId: "DT-104", kind: "go_to_workshop", orderId: { $id: 3 }, execute: false }`                       |
| 5700 | `{ cmd: "order", unitId: "DT-104", kind: "resume", orderId: { $id: 4 }, execute: false }`                               |
| 6000 | `{ cmd: "tablet", unitId: "DT-103", attached: true }`                                                                   |
| 6060 | `{ cmd: "order", unitId: "DT-103", kind: "standby", orderId: { $id: 5 }, reasonCode: "S06", execute: true }`            |
| 6300 | `{ cmd: "set_speed", speed: 10 }`, `{ cmd: "pause" }`, `{ cmd: "resume" }`                                              |
| 6600 | `{ cmd: "reset" }`                                                                                                      |
| 7200 | `{ restore: true }`                                                                                                     |

`forEachChunk`: maju per chunk `advance(60)` dan memanggil `onChunk` dengan pesan chunk itu (urutan keluar sink); `runGolden` dibangun di atasnya (versi sinkron untuk tes engine boleh memakai loop yang sama tanpa `await`). Nilai `{ $id: n }` diganti `idFor(n)`; `mechanicTo` = posisi unit itu (`units.get(id).pos` lewat `world.proj.toLonLat`) jadi `{ cmd: "go_to", unitId: "LV-02", lon, lat, breakdownId: idFor(2), onArrive: "standby" }`; `restore` = `snapshot()`, engine baru dari factory (sink dan start sama), `restore(json)`; satu jendela = 10 chunk; baris = `canonicalLine` tiap pesan sesuai urutan keluar sink; `windows[i].units` = sha256 baris ber-`unitId` itu; `head` = 20 baris pertama; `finalSimTime` = ISO `simTime` akhir. `canonicalLine`: JSON dengan key diurutkan rekursif; nilai `orderId` dan `breakdownId` yang bukan `null` jadi `"<id>"` (lama angka, baru UUID).

`tools/legacy-capture/capture-sim.ts` (dijalankan tsx repo lama, di luar semua tsconfig be-fms): argumen `--legacy=<repo lama>`, `--out=<folder golden>`, opsional `--dump=<g1|g2|g3>:<index jendela>:<unitId>` (cetak baris kanonik engine lama untuk jendela dan unit itu, tanpa menulis file). Factory lama = `new SimEngine(loadWorld(), sink, opts, startMs)` dari `<legacy>/apps/simulator/src/engine.ts` dan `world.ts` (dynamic import), `idFor = (n) => 9000 + n`. Tulis `engine-<name>.json` (indent 2 + newline). Sim-check: `spawnSync(process.execPath, ["<legacy>/node_modules/tsx/dist/cli.mjs", "src/check.ts", "--shift=DS", "--date=2026-11-05"], { cwd: "<legacy>/apps/simulator", env: { ...process.env, SIM_SEED: "42" } })`, baris `sim:check <tanggal> <shift>: <n> sampel, <detik> dtk` jadi `... <n> sampel, <t> dtk`, simpan `sim-check-ds-2026-11-05.txt`; sama untuk `--shift=NS`. `eslint.config.mjs`: `{ ignores: ["tools/legacy-capture/**"] }` dengan komentar satu baris (alasan: dijalankan tsx repo lama terhadap kodenya).

Run: `fnm exec --using=26.12.1 pnpm install`, lalu capture (dua kali, cek determinisme):
```bash
fnm exec --using=26.12.1 pnpm --dir /Users/nexiomacbookpro/Desktop/Tools/Perspective/perspective-fms exec tsx /Users/nexiomacbookpro/Desktop/Tools/Perspective/be-fms/tools/legacy-capture/capture-sim.ts --legacy=/Users/nexiomacbookpro/Desktop/Tools/Perspective/perspective-fms --out=/Users/nexiomacbookpro/Desktop/Tools/Perspective/be-fms/apps/simulator/src/testing/golden
```
Expected: 5 file; run kedua tidak mengubah apa pun (`fnm exec --using=26.12.1 git status --short` tidak menampilkan file golden sebagai modified). Catatan 4 Nov: engine lama di Node 26 deterministik (1 jam seed 42 = 68.417 telemetri dan 71 ops, hash sama dua kali), sim-check DS 820.817 sampel dalam 14,7 detik.

- [ ] **Step 5: Jalankan, pastikan lulus**

Run: perintah langkah 3. Expected: PASS (3 tes).
Run: `fnm exec --using=26.12.1 make check` Expected: exit 0.

- [ ] **Step 6: Commit**

```bash
fnm exec --using=26.12.1 git add docs/PROGRESS.md apps/simulator tools/legacy-capture tsconfig.json vitest.config.ts eslint.config.mjs pnpm-lock.yaml
fnm exec --using=26.12.1 git commit -m "test(simulator): capture golden output of the old simulator"
```

### Task 2: Port engine simulator dan pecah per tanggung jawab

Pakai skill `port-large-file` (P1): salinan lama sementara, penjaga golden, pecah, salinan dihapus sebelum commit. Penjaganya golden tugas 1 (ditangkap dari repo lama, bukan dari salinan).

**Files:**
- Create: `apps/simulator/src/engine/engine.ts`, `engine.types.ts`, `engine.constants.ts`, `movement.ts`, `movement.constants.ts`, `world.ts`, `interpreter-factory.ts`, `setup.ts`, `operator.ts`, `step.ts`, `schedule.ts`, `speed.ts`, `unit-update.ts`, `truck.ts`, `truck-phases.ts`, `support.ts`, `travel.ts`, `fuel.ts`, `telemetry.ts`, `commands.ts`, `orders.ts`, `scenarios.ts`, `scenario-handlers.ts`, `reset.ts`, `snapshot.ts`, `index.ts`
- Create (sementara, dihapus sebelum commit): `apps/simulator/src/engine/legacy-engine.ts`
- Test: `apps/simulator/src/engine/engine.golden.test.ts`, `apps/simulator/src/engine/sim-interpreter.test.ts`

**Interfaces:**
- Consumes: tugas 1 harness; P1 `loadSiteData()` (`config`, `units`, `operators`, `fleets`, `equipmentModels`, `breakdownCategories`, `routes`, `geo.roadNetwork`, `geo.roadNodes`, `geo.geofences`), domain `Rng`, `pointAt`, `shiftAt`, `shiftByDate`, `RoadGraph`, `GeofenceIndex`, `LocalProjection`, `SITE_ORIGIN`, `prepareRoads`, `TelemetryInterpreter`, tipe `Path`, `EdgeRef`, `XY`, `EdgeInput`, `NodeInput`, `TelemetryV1`, `UnitStatus`, `WeatherCondition`; realtime `OpsEvent`, `SimCommand`.
- Produces (`engine/index.ts`): `class SimEngine` dengan API lama (`constructor(world: World, sink: Sink, opts: EngineOptions, startTime: number)`, field `simTime`, `speed`, `paused`, `weather`, `units: Map<string, SimUnit>`, `world`, method `advance(seconds)`, `command(c: SimCommand)`, `snapshot(): string`, `restore(json: string)`), `type Sink = { telemetry(msg: TelemetryV1): void; ops(ev: OpsEvent): void }`, `type EngineOptions = { seed: number; emitIntervalS: number; randomEvents: boolean; randomWeather: boolean }`, `type SimUnit`, `type World`, `loadWorld(site?: SiteData): World`, `interpreterFromWorld(world: World): TelemetryInterpreter`; internal `interface EngineCore` (semua field instance `SimEngine` lama `engine.ts:122-136`, `535`, `1348`).

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// engine.golden.test.ts
const uuidFor = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`
const factory: EngineFactory = (sink, opts, startMs) => new SimEngine(loadWorld(), sink, opts, startMs)
it.each(['g1', 'g2', 'g3'] as const)(
  'matches the old engine output for %s',
  (name) => {
    expect(runGolden(factory, GOLDEN_CONFIGS[name], uuidFor)).toEqual(readEngineGolden(name))
  },
  120_000,
)
```

`sim-interpreter.test.ts` = port `perspective-fms/apps/simulator/src/engine.test.ts:12-67`, nama tes Inggris, assertion sama: seed 7, 3 jam dari `shiftByDate("2026-11-05", "DS")`, ritase valid F1..F4 `toBeGreaterThan(8)`, F5 `toBe(0)`, suspect `toBe(0)`; snapshot/restore seed 3 setelah 2400 detik lalu 300 detik, `simTime` sama dan `DT-201` `pos.x` `toBeCloseTo(..., 6)`.

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project simulator engine` Expected: FAIL (`./index.js` belum ada).

- [ ] **Step 3: Salinan sementara sampai golden hijau**

`legacy-engine.ts` = `perspective-fms/apps/simulator/src/engine.ts:1-1712` dengan ubahan import saja (`Rng` dari `@be-fms/domain`, tipe pesan dari `@be-fms/realtime`, tipe master dari `@be-fms/site-data`, relatif pakai `.js`). `movement.ts` = `movement.ts:1-166`, `world.ts` = `world.ts:1-117` dengan data dari `loadSiteData()` (urutan array dipertahankan: urutan `units` menentukan `emitOffset` dan grup ISHOMA), `interpreter-factory.ts` = `interpreter-factory.ts:1-24` dengan konstruktor objek opsi `new TelemetryInterpreter({ proj, geofences, roads, dumpPoints })`. `index.ts` mengekspor dari salinan.
Run: perintah langkah 2. Expected: PASS (golden + 2 tes interpreter). Kalau gagal: `windows[i].units` menunjukkan jendela dan unit pertama yang beda; cetak baris lama dengan perintah capture tugas 1 + `--dump=<golden>:<i>:<unit>`, baris baru lewat tes sementara yang tidak di-commit; sumber beda di port P1 (`Rng`, `pointAt`, `RoadGraph`, `shiftAt`, data site) diperbaiki di P1 dengan tes tambahan di paket itu, bukan di golden.

- [ ] **Step 4: Pecah per tanggung jawab**

| File baru                                      | Sumber (`perspective-fms/apps/simulator/src/`)                                                                                                                                                                                                                                                                                                                                  |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `engine.types.ts`                              | `engine.ts:13-116`; field dinamis `(u as SimUnit & {...})` jadi field opsional `SimUnit`: `rate`, `forceKmh`, `forceUntil`, `onArrive`, `breakdownTarget`, `waitUntil`, `cleanUntil`, `nextCleanAt` (JSON snapshot tetap sama karena `undefined` tidak ditulis)                                                                                                                 |
| `engine.constants.ts`, `movement.constants.ts` | semua angka engine (contoh `H`, `MIN`, standby serah terima `30 * MIN`, loader 15 m dari as jalan, kapasitas buang ROM 1 lain 2, lane 6, offset emit 137, tangki default 400, totalizer 20.000 sampai 160.000, noise GPS 2,5 dan 1 m, `PATROL_PLANS` dari `engine.ts:317-325`, `PULLED_OVER` dari `engine.ts:409`, faktor beban `1126-1147`, percepatan/rem `movement.ts:8-11`) |
| `setup.ts`                                     | `engine.ts:151-352`                                                                                                                                                                                                                                                                                                                                                             |
| `operator.ts`                                  | `engine.ts:354-390`, `702-739`                                                                                                                                                                                                                                                                                                                                                  |
| `step.ts`                                      | `engine.ts:392-431`                                                                                                                                                                                                                                                                                                                                                             |
| `schedule.ts`                                  | `engine.ts:433-499`                                                                                                                                                                                                                                                                                                                                                             |
| `speed.ts`                                     | `engine.ts:501-587`                                                                                                                                                                                                                                                                                                                                                             |
| `unit-update.ts`                               | `engine.ts:589-700` (map fase interupsi + dispatch per behavior, `safeToBreak`, `maybeRandomEvent`)                                                                                                                                                                                                                                                                             |
| `truck.ts`                                     | `engine.ts:741-775`, `954-961`                                                                                                                                                                                                                                                                                                                                                  |
| `truck-phases.ts`                              | `engine.ts:777-952`: satu handler per `case` dalam `Record<Phase, TruckPhaseHandler>`; `queue_dump` memanggil handler `haul` seperti rekursi lama; lebih dari 300 baris = pecah jadi `truck-load.ts` (`to_loader` sampai `loading`) dan `truck-dump.ts` (`haul` sampai `refuel`)                                                                                                |
| `support.ts`                                   | `engine.ts:963-1029`                                                                                                                                                                                                                                                                                                                                                            |
| `travel.ts`                                    | `engine.ts:1031-1122`                                                                                                                                                                                                                                                                                                                                                           |
| `fuel.ts`                                      | `engine.ts:1124-1165`                                                                                                                                                                                                                                                                                                                                                           |
| `telemetry.ts`                                 | `engine.ts:1167-1226`                                                                                                                                                                                                                                                                                                                                                           |
| `commands.ts`                                  | `engine.ts:1228-1345` jadi `COMMAND_HANDLERS: { [K in SimCommand["cmd"]]: (e: EngineCore, c: Extract<SimCommand, { cmd: K }>) => void }` (exhaustive tanpa `switch`)                                                                                                                                                                                                            |
| `orders.ts`                                    | `engine.ts:1546-1615`                                                                                                                                                                                                                                                                                                                                                           |
| `scenarios.ts`                                 | `engine.ts:1347-1363`, `1530-1544` (`runSteps`, dispatcher `SCENARIO_HANDLERS` untuk `SCN-01`, `SCN-02`, `SCN-03`, `SCN-07`; id lain diabaikan seperti `default: return` lama; `kmPoint`)                                                                                                                                                                                       |
| `scenario-handlers.ts`                         | `engine.ts:1364-1529`; SCN-07 dipecah (`zoneEntryPath` dari `1481-1504`, langkah cek dan keluar dari `1515-1527`)                                                                                                                                                                                                                                                               |
| `reset.ts`                                     | `engine.ts:1617-1658`                                                                                                                                                                                                                                                                                                                                                           |
| `snapshot.ts`                                  | `engine.ts:1660-1711` (format JSON `v: 1` lama tetap)                                                                                                                                                                                                                                                                                                                           |
| `engine.ts`                                    | facade: `SimEngine implements EngineCore`, constructor `138-149`, method publik jadi pembungkus satu baris                                                                                                                                                                                                                                                                      |

Aturan: fungsi bebas menerima `(e: EngineCore, ...)`; lebih dari 4 parameter jadi objek (`move(e, u, { dt, leader, cruise })`); ekspresi tidak diubah bentuknya; pemanggilan `Rng` tetap berurutan. Jalankan golden setelah tiap 3 sampai 4 file dipindah (perintah langkah 2). Setelah semua pindah: `fnm exec --using=26.12.1 rm apps/simulator/src/engine/legacy-engine.ts`, `index.ts` mengekspor dari file baru.

- [ ] **Step 5: Jalankan, pastikan lulus**

Run: perintah langkah 2. Expected: PASS, golden identik (tanpa mengubah file golden).
Grep `eslint-disable` di `apps/simulator/src`: Expected tidak ada hasil.
Run: `fnm exec --using=26.12.1 make check` Expected: exit 0.

- [ ] **Step 6: Commit**

```bash
fnm exec --using=26.12.1 git add apps/simulator/src/engine
fnm exec --using=26.12.1 git commit -m "feat(simulator): port the simulator engine split by responsibility"
```

### Task 3: `sim-check` dan `make sim-check`

**Files:**
- Create: `apps/simulator/src/check/check.constants.ts`, `args.ts`, `run-shift.ts`, `report.ts`, `compare.ts`, `main.ts`
- Modify: `project.mk` (target `sim-check`)
- Test: `apps/simulator/src/check/args.test.ts`, `report.test.ts`, `compare.test.ts`

**Interfaces:**
- Consumes: tugas 2 `SimEngine`, `loadWorld`, `interpreterFromWorld`; domain `shiftByDate`; tugas 1 `readSimCheckGolden`.
- Produces: `parseCheckArgs(argv: readonly string[]): CheckArgs` (`{ shift: "DS" | "NS"; date: string; seed: number; random: boolean; strict: boolean; verbose: boolean; compare: string | null }`), `runShift(input: { world: World; shiftDate: string; shiftCode: "DS" | "NS"; seed: number; random: boolean; verbose: boolean }): ShiftReport`, `formatReport(report: ShiftReport): string[]`, `verdict(devPct: number): { text: string; ok: boolean }`, `inactiveFleetLine(fleetId: string, trucks: number): string`, `timingLine(t: { date: string; shift: string; samples: number; seconds: number }): string`, `strictFailures(report: ShiftReport): string[]`, `compareReport(actual: string, golden: string): { ok: true } | { ok: false; line: number; expected: string; actual: string }`; target `make sim-check`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// args.test.ts
expect(parseCheckArgs(['--', '--shift=NS', '--strict'])).toEqual({
  shift: 'NS',
  date: '2026-11-05',
  seed: 42,
  random: false,
  strict: true,
  verbose: false,
  compare: null,
})
// report.test.ts
expect(verdict(15.2)).toEqual({ text: '+15% !', ok: false })
expect(verdict(-4.4)).toEqual({ text: '-4%', ok: true })
expect(verdict(10)).toEqual({ text: '+10%', ok: true })
expect(inactiveFleetLine('F5', 0)).toBe('F5        0  (tidak aktif)')
expect(timingLine({ date: '2026-11-05', shift: 'DS', samples: 820817, seconds: 14.7 })).toBe(
  'sim:check 2026-11-05 DS: 820817 sampel, 14.7 dtk',
)
// compare.test.ts
const golden = readSimCheckGolden('ds')
expect(compareReport(golden.replace('<t> dtk', '15.9 dtk'), golden)).toEqual({ ok: true })
expect(compareReport(golden.replace('Total OB 12739', 'Total OB 12740'), golden)).toMatchObject({
  ok: false,
  expected: expect.stringContaining('12739'),
})
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project simulator check` Expected: FAIL (modul belum ada).

- [ ] **Step 3: Implementasi**

Port `perspective-fms/apps/simulator/src/check.ts:1-175`: `run-shift.ts` = `17-118` (tanpa `console`; baris verbose `77-95` dikumpulkan di `report.verbose`; seed dari argumen, bukan env), `report.ts` = `120-174` (string, `padStart`/`padEnd`/`toFixed` persis), `compare.ts` (baris waktu di kedua sisi dinormalisasi dengan `^sim:check (\S+ \S+): (\d+) sampel, [\d.]+ dtk$` jadi `<t>`, banding per baris, nomor baris mulai 1), `main.ts` (tulis lewat `process.stdout.write`; `--compare=<file>` beda = exit 1 dan cetak baris yang beda; `--strict` = semantik lama: exit 1 kalau ada nilai di luar ±10%), `check.constants.ts` (`TOLERANCE_PCT = 10`, `CHUNK_S = 60`, tanggal default `2026-11-05`, seed default 42). `project.mk`:

```make
# Default = parity with the old repo (output captured in P2 task 1); pass other flags to explore.
SIM_CHECK_ARGS ?= --shift=DS --date=2026-11-05 --compare=src/testing/golden/sim-check-ds-2026-11-05.txt
sim-check: ## Run one simulated shift in memory and compare it with the old repo (SIM_CHECK_ARGS to change shift, date or flags)
	pnpm --dir apps/simulator run sim:check $(SIM_CHECK_ARGS)
```

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: perintah langkah 2. Expected: PASS.
Run: `fnm exec --using=26.12.1 make sim-check` Expected: exit 0, tabel per fleet, baris `Total OB 12739 BCM (target spec ~11.600), batubara 2082 ton (~1.980)`.
Run: `fnm exec --using=26.12.1 make sim-check SIM_CHECK_ARGS="--shift=NS --date=2026-11-05 --compare=src/testing/golden/sim-check-ns-2026-11-05.txt"` Expected: exit 0.
Cek manual: `fnm exec --using=26.12.1 make sim-check SIM_CHECK_ARGS="--shift=DS --random"` mencetak tabel tanpa membandingkan. `--strict` tidak dipakai gerbang karena repo lama sendiri di luar ±10% per fleet (lihat Asumsi).
Run: `fnm exec --using=26.12.1 make check` Expected: exit 0.

- [ ] **Step 5: Commit**

```bash
fnm exec --using=26.12.1 git add apps/simulator/src/check project.mk
fnm exec --using=26.12.1 git commit -m "feat(simulator): add sim-check with parity against the old repo"
```

### Task 4: Runtime simulator (Redis, warm-up, loop live, shutdown)

**Files:**
- Create: `apps/simulator/src/config.ts`, `runtime/runtime.constants.ts`, `runtime/publisher.ts`, `runtime/commands.ts`, `runtime/start-point.ts`, `runtime/warmup.ts`, `runtime/live-loop.ts`, `runtime/heartbeat.ts`, `src/healthcheck.ts`, `src/main.ts`
- Modify: `packages/realtime/src/streams.ts` (+ `groupLag`, `pendingCount`), `packages/realtime/src/testing.ts` (`TEST_REDIS_DB` + `simulator: 13`, `worker: 12`, `telemetry: 11`), `packages/realtime/src/index.ts`, `vitest.config.ts` (`integrationProject("simulator", "apps/simulator")`), `project.mk` (target `sim-dev`), `docs/fms-packages.md` (bagian "realtime")
- Test: `runtime/start-point.test.ts`, `runtime/live-loop.test.ts`, `runtime/warmup.test.ts`, `runtime/commands.test.ts`, `runtime/heartbeat.test.ts`, `runtime/publisher.int.test.ts`, `packages/realtime/src/streams.int.test.ts` (tambah 2 tes)

**Interfaces:**
- Consumes: tugas 2 engine; realtime `createRedis`, `requireRedisUrl`, `createBus`, `appendEntries`, `ensureGroup`, `TELEMETRY_STREAM`, `OPS_STREAM`, `CONSUMER_GROUPS`, `CHANNELS`, `KEYS`, `simCommandSchema`, `simClockFields`, `testRedisUrl`, `TEST_REDIS_DB`; core `loadProcessConfig`, `createLogger`, `installShutdownSteps`, `systemClock`, `Clock`.
- Produces: `groupLag(redis: Redis, stream: string, group: string): Promise<number>` (XINFO GROUPS field `lag`; bukan angka = 0) dan `pendingCount(redis: Redis, stream: string, group: string): Promise<number>` (XPENDING ringkasan) di `@be-fms/realtime`; `simSettings(config: AppConfig): SimSettings` (`{ enabled; speed; fixedStartMs: number | null; seed; randomEvents; randomWeather; emitIntervalS }`); `createPublisher(deps: { redis: Redis; bus: Pick<Bus, "publish">; logger: Logger }): Publisher` (`telemetry(m)`, `op(e)`, `flush()`, `lag()`, `clock(state: SimClockState)`, `ensureGroups()`); `subscribeCommands(sub: Redis, logger: Logger): Promise<{ drain(): SimCommand[]; stop(): Promise<void> }>`; `chooseEngine(input: { world; sink; opts: EngineOptions; saved: string | null; fixedStartMs: number | null; nowMs: number }): { engine: SimEngine; restored: boolean }`; `warmUp(deps: WarmupDeps): Promise<void>`; `startLiveLoop(deps: LiveLoopDeps): { stop(): Promise<void> }`; `startSimHeartbeat(clock: Clock): { stop(): void }`, `heartbeatFresh(mtimeMs: number, nowMs: number, maxAgeMs: number): boolean`; target `make sim-dev`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// start-point.test.ts
const shiftStartMs = Date.parse("2026-11-05T06:00:00+08:00");
it("restores a snapshot less than 6 h behind", ...);              // saved simTime = shiftStartMs, nowMs = +5 h -> restored true
it("starts fresh at the shift start when the snapshot is 6 h or more behind", ...); // nowMs = +6 h -> restored false, simTime = shiftAt(nowMs).start
it("never restores with SIM_START_TIME", ...);                    // fixedStartMs set -> restored false, simTime = shiftAt(fixed).start
it("starts fresh when the snapshot cannot be parsed", ...);       // saved "{" -> restored false
// live-loop.test.ts (vi.useFakeTimers, Clock dari Date palsu)
it("speed 0.25 advances one sim second every 4 ticks", ...);      // setelah 4000 ms: advance dipanggil sekali dengan 1
it("pause stops advancing but still publishes the clock every tick", ...);
it("applies queued commands at the next tick and deletes sim:state before reset", ...); // del(KEYS.simState) sebelum command({ cmd: "reset" })
it("saves the snapshot at most every 30 s of wall time", ...);    // 61 tick -> 2 snapshot
// warmup.test.ts
it("advances in 60 s chunks to 1 s before the target and flushes after each", ...);
it("every 10 chunks publishes the clock, saves the snapshot and waits while lag > 60000", ...); // lag 70000 lalu 10000 -> sleep(500) sekali
it("catches up to the wall clock after the warm-up without SIM_START_TIME", ...);
// commands.test.ts (subscriber palsu, bukan Redis asli)
it("queues valid commands in order and drops invalid JSON and schema errors with one warning each", ...);
// heartbeat.test.ts
expect(heartbeatFresh(1_000, 31_000, 30_000)).toBe(true);
expect(heartbeatFresh(1_000, 31_001, 30_000)).toBe(false);
// publisher.int.test.ts (Redis TEST_REDIS_DB.simulator, bus palsu; DEL tlm:raw evt:ops sim:clock di awal)
it("flush appends ops before telemetry and keeps the worker group", ...); // XLEN, field d, XINFO GROUPS memuat "worker"
it("lag counts entries the worker group has not read", ...);       // 3 append -> 3
it("clock writes sim:clock with simClockFields and hands one clock event to the bus", ...); // HGETALL { simTime, speed: "1", paused: "0", weather: "cerah" }
// streams.int.test.ts (realtime, stream test:<newId()>:s)
it("groupLag and pendingCount follow reads and acks", ...);        // 2 append -> lag 2; readGroup -> lag 0, pending 2; ack -> pending 0
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project simulator runtime` lalu `fnm exec --using=26.12.1 make test-integration` Expected: FAIL (modul belum ada).

- [ ] **Step 3: Implementasi**

Port `perspective-fms/apps/simulator/src/`:
- `publisher.ts:1-82` jadi `runtime/publisher.ts`: buffer objek, `flush` = `appendEntries(OPS_STREAM)` dulu lalu `appendEntries(TELEMETRY_STREAM)` (`37-43`); `ensureGroups` = `ensureGroup` untuk dua stream dengan `CONSUMER_GROUPS.worker` (`27-35`); `lag` = `groupLag` (`55-66`); `clock` = `HSET sim:clock simClockFields(state)` lalu `bus.publish(CHANNELS.uiEvents, { type: "clock", data })` (lama satu MULTI; gagal publish di-log, tidak dilempar).
- `main.ts:95-105` jadi `commands.ts`; `60-93` jadi `start-point.ts` (`SNAPSHOT_MAX_BEHIND_MS = 6 * MS_PER_HOUR`); `107-132` jadi `warmup.ts` (`WARMUP_CHUNK_S = 60`, `CLOCK_EVERY_CHUNKS = 10`, `MAX_WORKER_LAG = 60_000`, `LAG_POLL_MS = 500`, kejar jam dinding `129-131`); `134-165` jadi `live-loop.ts` (`TICK_MS = 1_000`, `SNAPSHOT_EVERY_MS = 30_000`, carry pecahan, `next += TICK_MS`; jam dinding dari `Clock` yang disuntik; tick gagal di-log `error` lalu tick berikutnya tetap dijadwalkan).
- `config.ts`: `simSettings(config)` dari kunci P1 (`SIM_START_TIME` kosong = `null`, selain itu `Date.parse`).
- `heartbeat.ts`: tulis `join(tmpdir(), "simulator-heartbeat")` tiap 10 detik (`unref`); `healthcheck.ts` exit 0 kalau `statSync(...).mtimeMs` paling tua 30.000 ms (bentuk beda dengan heartbeat worker template supaya tidak jadi klon jscpd).
- `main.ts` (composition root): `loadProcessConfig()`, `createLogger({ config, source: "worker" }).child({ component: "simulator" })` (pola seed P1), dua koneksi `createRedis(requireRedisUrl(config), { name: "simulator" | "simulator-sub", logger })`, `createBus(redis, { onError })`; `SIM_ENABLED=false` = log `simulator disabled` dan heartbeat saja; selain itu `ensureGroups`, `chooseEngine` (`GET sim:state`), `subscribeCommands`, `warmUp`, `startLiveLoop`, heartbeat; `installShutdownSteps(process, { steps, logger, exit })` dengan urutan `main.ts:38-50` lama dibalik: stop loop + flush, stop subscriber, simpan `sim:state`, stop heartbeat, `quit()` dua koneksi.
- `project.mk`:

```make
sim-dev: infra-up ## Start Redis and the simulator in watch mode (env from .env, then .env.example)
	@$(DB_ENV) pnpm --dir apps/simulator run dev
```

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: dua perintah langkah 2. Expected: PASS.
Cek manual (tanpa worker, jadi warm-up dimatikan lewat jam mulai tetap; tanpa itu warm-up berhenti menunggu worker setelah lag 60.000, itu memang backpressure): `fnm exec --using=26.12.1 env SIM_START_TIME=2026-11-05T06:00:00+08:00 make sim-dev`, lalu di terminal lain `fnm exec --using=26.12.1 docker compose exec -T redis redis-cli XLEN tlm:raw` (naik sekitar 19 per detik) dan `fnm exec --using=26.12.1 docker compose exec -T redis redis-cli HGET sim:clock simTime` (maju 1 detik per detik). Ctrl+C: log `simulator stopped`, lalu `fnm exec --using=26.12.1 docker compose exec -T redis redis-cli EXISTS sim:state` = `1`.
Run: `fnm exec --using=26.12.1 make check` Expected: exit 0.

- [ ] **Step 5: Commit**

```bash
fnm exec --using=26.12.1 git add apps/simulator/src packages/realtime vitest.config.ts project.mk docs/fms-packages.md
fnm exec --using=26.12.1 git commit -m "feat(simulator): run the engine against redis with warm-up and a live loop"
```

### Task 5: SQL bersama di `@be-fms/db`, tabel checkpoint, nama Redis, `make test-telemetry`

**Files:**
- Create: `packages/db/src/alerts.ts`, `breakdowns.ts`, `settings.ts`, `site-geo.ts`; Modify: `packages/db/src/index.ts`, `packages/db/package.json` (dependency `@be-fms/contracts`, `@be-fms/site-data` lewat pnpm), `packages/db/tsconfig.json`
- Create: `db/migrations/<timestamp>_telemetry_checkpoint.sql` (lewat `make db-new-migration`); Modify: `db/schema.sql`, `packages/core/src/db/schema.gen.ts` (hasil make), `packages/db/src/tables.ts` (`FMS_TABLES` +2), `packages/db/src/schema.int.test.ts` (35 jadi 37 tabel), `db/README.md`
- Modify: `packages/realtime/src/channels.ts` (+ `channels.test.ts`), `packages/realtime/src/streams.ts` (`DEAD_LETTER_STREAM`), `packages/seed/src/clear.ts` (+ `clear.int.test.ts`)
- Create: `tests/telemetry/vitest.config.ts`, `tests/telemetry/tsconfig.json`, `tests/telemetry/global-setup.ts`, `tests/telemetry/helpers.ts`, `tests/telemetry/setup.test.ts`; Modify: `tsconfig.json` (reference `./tests/telemetry`), `project.mk`
- Test: `packages/db/src/alerts.int.test.ts`, `breakdowns.int.test.ts`, `settings.int.test.ts`, `site-geo.int.test.ts`

**Interfaces:**
- Consumes: P1 skema, helper `@be-fms/db`, `alertLiteSchema`/`AlertLite`, site-data settings, `runSeed`, `TEST_REDIS_DB`.
- Produces (`@be-fms/db`, dipakai worker sekarang dan api P3/P6):
  - `type NewAlert = { id?: string; type: AlertType; severity: AlertSeverity; unitId: string | null; refTable?: string | null; refId?: string | null; title: string; message?: string | null; locationLabel?: string | null; lon?: number | null; lat?: number | null; targetRoles: string[]; createdAt: Date; payload?: JsonValue; actor?: string }`; `insertAlert(db: Kysely<DB>, a: NewAlert): Promise<AlertLite>`; `resolveAlertsByRef(db, refTable: string, refId: string, at: Date, actor: string): Promise<AlertLite[]>`; `resolveOpenAlerts(db, unitId: string, type: AlertType, at: Date, note: string): Promise<AlertLite[]>`; `ALERT_LITE_COLUMNS`.
  - `type NewBreakdown = { id?: string; unitId: string; operatorId: string | null; categoryCode: string; description: string | null; source: "tablet" | "dispatcher" | "telematics" | "backfill"; locationLabel: string | null; lon: number | null; lat: number | null; reportedAt: Date }`; `insertBreakdown(db, b): Promise<string>`; `latestOpenBreakdownId(db, unitId: string): Promise<string | null>`; `resolveBreakdown(db, id: string, at: Date): Promise<void>`.
  - `loadSettings(db): Promise<SiteSettings>`; `ensureShiftTargets(db, shiftDate: string, shiftCode: ShiftCode, perShift: Record<string, number>): Promise<void>`.
  - `loadRoadSegments(db): Promise<RoadSegmentRow[]>`, `loadRoadNodes(db): Promise<RoadNodeRow[]>`, `loadGeofences(db): Promise<GeofenceRow[]>` (bentuk baris `perspective-fms/packages/db/src/repo/site-geo.ts:4-38`, camelCase).
  - Tabel `telemetry_checkpoint (unit_id text PRIMARY KEY REFERENCES unit(id), last_ts timestamptz NOT NULL)` dan `ops_event_seen (key text PRIMARY KEY, ts timestamptz NOT NULL)` + index `ops_event_seen_ts_idx (ts)`; masuk `FMS_TABLES` sebelum `unit` (dihapus seed, di-`ANALYZE`).
  - `STREAMS.deadLetter`, `STREAM_MAXLEN.deadLetter`, `KEYS.workerLock`, `DEAD_LETTER_STREAM = { name, maxLen }`; `clearLiveState` ikut menghapus `dlq:worker` (bukan `worker:lock`).
  - `make test-telemetry` (`TELEMETRY_FILTER=<nama file>` untuk satu file), `tests/telemetry/helpers.ts`: `telemetryConfig(): AppConfig`, `telemetryDb(): Kysely<DB>`, `telemetryRedis(): Redis` (`testRedisUrl(requireRedisUrl(config), TEST_REDIS_DB.telemetry)`), `resetTelemetryRedis(redis): Promise<void>` (DEL `tlm:raw`, `evt:ops`, `dlq:worker`, `worker:state`, `worker:lock`, `sim:clock`, lalu `SCAN MATCH live:*` + DEL).

- [ ] **Step 1: Tulis tes yang gagal**

Fixture di `withRollback` dengan ID `T-` (pola P1): `equipment_model` `T-MODEL`, `unit` `T-01`.

```ts
// alerts.int.test.ts
it("insertAlert keeps the given id and writes a created activity by system", ...); // toMatchObject({ id, type: "idle", status: "open", targetRoles: ["dispatcher"] }); alert_activity action "created", actor "system", ts = createdAt
it("resolveAlertsByRef resolves open alerts of the reference once", ...);       // panggilan kedua -> []
it("resolveOpenAlerts resolves open offline alerts of a unit with the note", ...); // activity "resolved", note "Data kembali masuk"
// breakdowns.int.test.ts
it("latestOpenBreakdownId returns the newest unresolved breakdown", ...);
it("resolveBreakdown fills resolved, acknowledged and arrived once", ...);
// settings.int.test.ts
it("loadSettings ignores an invalid rules value", ...);                         // site_setting rules {x: 1} -> EMPTY_SETTINGS.rules
it("ensureShiftTargets keeps an existing target", ...);                         // target 100 tetap 100
// site-geo.int.test.ts
it("loadGeofences returns MultiPolygon GeoJSON with 7 decimals", ...);
// schema.int.test.ts (ubah)
it("creates the 37 FMS tables", ...);                                           // + telemetry_checkpoint, ops_event_seen; MAINTAIN untuk app
// channels.test.ts (tambah)
expect([STREAMS.deadLetter, STREAM_MAXLEN.deadLetter, KEYS.workerLock]).toEqual(["dlq:worker", 10_000, "worker:lock"]);
// clear.int.test.ts (ubah): dlq:worker ikut terhapus, worker:lock tetap ada
// tests/telemetry/setup.test.ts
it("the telemetry DB has the seeded master data and empty checkpoints", ...);   // unit 38, geofence 31, telemetry_checkpoint 0
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 make db-new-migration NAME=telemetry_checkpoint` (file kosong), lalu `fnm exec --using=26.12.1 make test-integration` Expected: FAIL (fungsi dan tabel belum ada).

- [ ] **Step 3: Implementasi**

- Port `perspective-fms/packages/db/src/repo/alerts.ts:5-107`, `breakdowns.ts:4-40`, `settings.ts:5-19,33-51` (`saveSetting` ditinggal untuk P6), `site-geo.ts:1-57` ke Kysely dengan pola P1: `pointGeom`, `lon`/`lat`, `asGeoJson(geom, 7)` untuk geofence (lama `ST_AsGeoJSON(geom, 7)`), `jsonb(payload)`, `num()` untuk `length_m`/`grade_pct`/`width_m`, `int4range` tidak dipakai; `ALERT_COLUMNS` lama (`alerts.ts:54-55`) jadi `ALERT_LITE_COLUMNS` (array `as const`); `id` opsional dipakai kalau diberikan, selain itu `DEFAULT uuidv7()`; `alert_activity.ts` = `createdAt`/`at` (kolom tanpa default di P1).
- Migrasi:

```sql
-- migrate:up
-- Durable dedupe for the telemetry worker: the last processed sample per unit and the ops event keys already applied.
CREATE TABLE telemetry_checkpoint (
  unit_id text PRIMARY KEY REFERENCES unit(id),
  last_ts timestamptz NOT NULL
);
CREATE TABLE ops_event_seen (
  key text PRIMARY KEY,
  ts timestamptz NOT NULL
);
CREATE INDEX ops_event_seen_ts_idx ON ops_event_seen (ts);
GRANT MAINTAIN ON TABLE telemetry_checkpoint, ops_event_seen TO app;

-- migrate:down
```

Run: `fnm exec --using=26.12.1 make db-migrate` lalu `fnm exec --using=26.12.1 make db-types`.
- `channels.ts`/`streams.ts`/`clear.ts` sesuai Produces.
- `tests/telemetry/vitest.config.ts`: `defineConfig({ ssr: { resolve: SOURCE_RESOLVE }, test: { name: "telemetry", root: "tests/telemetry", include: ["**/*.test.ts"], environment: "node", allowOnly: false, fileParallelism: false, testTimeout: 300_000, hookTimeout: 120_000, globalSetup: ["../../packages/tooling/int-global-setup.mjs", "./global-setup.ts"] } })` (`SOURCE_RESOLVE` dari `packages/tooling/vitest.mjs`). `tsconfig.json`: `noEmit`, references `apps/simulator`, `apps/worker`, `packages/core`, `packages/db`, `packages/realtime`, `packages/seed`, `packages/site-data`; impor tes ke paket lain lewat path relatif (folder ini bukan paket workspace). `global-setup.ts`: `runSeed({ db: createDatabase(DATABASE_URL), redis: createRedis(testRedisUrl(REDIS_URL, TEST_REDIS_DB.telemetry), ...), clock: systemClock, logger, site: loadSiteData(), appEnv: "test" }, { only: "master", days: 1, force: false })` (Redis seed diarahkan ke DB 11 supaya `clearLiveState` tidak menyentuh DB 0).
- `project.mk`:

```make
# Tests that need the seeded FMS master data run on their own DB, one file at a time.
TELEMETRY_FILTER ?=
test-telemetry: infra-up ## Migrate <db>_telemetry, seed the master data and run tests/telemetry (TELEMETRY_FILTER=<file> for one)
	@$(DB_ENV) $(DB_SAFETY) && $(DB_ENV) --database-suffix=_telemetry bash -c '$(MIGRATE_UP) && APP_ENV=test pnpm exec vitest run --config tests/telemetry/vitest.config.ts $(TELEMETRY_FILTER)'

test-integration: test-telemetry
```

`db/README.md` bagian FMS: dua tabel baru dan gunanya. `docs/fms-packages.md`: fungsi baru `@be-fms/db`, nama Redis baru, `TEST_REDIS_DB` baru.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 make test-integration` Expected: PASS (termasuk `telemetry` 1 tes, `db-int`, `realtime-int`, `seed-int`).
Run: `fnm exec --using=26.12.1 make check` Expected: exit 0.

- [ ] **Step 5: Commit**

```bash
fnm exec --using=26.12.1 git add packages/db packages/realtime packages/seed db packages/core/src/db/schema.gen.ts tests/telemetry tsconfig.json project.mk docs/fms-packages.md pnpm-lock.yaml
fnm exec --using=26.12.1 git commit -m "feat(db): add shared fms sql, telemetry checkpoint tables and the telemetry test suite"
```

- [ ] **Step 6: Drift check**

Run: `fnm exec --using=26.12.1 make db-check` Expected: exit 0.

### Task 6: Golden worker lama, konteks, state, gerbang dedupe, model tulisan

**Files:**
- Create: `tools/legacy-capture/capture-worker.ts`, `tests/telemetry/golden-dump.ts`, `tests/telemetry/golden/worker-g1.json` (hasil capture)
- Modify: `apps/worker/package.json` (dependency `@be-fms/contracts`, `@be-fms/db`, `@be-fms/domain`, `@be-fms/realtime`, `@be-fms/site-data` lewat pnpm), `apps/worker/tsconfig.json` (references)
- Create: `apps/worker/src/telemetry/telemetry.constants.ts`, `settings.ts`, `context/context.ts`, `context/context.repository.ts`, `context/reload.ts`, `state/live-unit.ts`, `state/pipeline-state.ts`, `state/dedupe-gate.ts`, `writes/write-op.ts`, `testing/fixtures.ts`, `testing/fake-interpreter.ts`
- Test: `context/context.test.ts`, `state/live-unit.test.ts`, `state/dedupe-gate.test.ts`, `tests/telemetry/worker-golden-file.test.ts`

**Interfaces:**
- Consumes: tugas 5; P1 domain, site-data, contracts.
- Produces:
  - `GOLDEN_DUMP_QUERIES: Record<string, string>`, `normalizeRows(rows: readonly Record<string, unknown>[]): unknown[]`, `readWorkerGolden(): Record<string, unknown[]>` (tanpa impor paket be-fms, dipakai juga capture lama).
  - `telemetrySettings(config: AppConfig): { consumer: string; saveIntervalS: number }`.
  - `type Ctx` (port `perspective-fms/apps/worker/src/context.ts:30-72`; `interpreter: Pick<TelemetryInterpreter, "process" | "snapshot" | "restore">`, `locator: Pick<Locator, "describe">`, tambah `breakdownCategories: Map<string, { name: string; safetyAlert: boolean }>`), `type ContextInput` (baris unit + fleet aktif + roster crew A/B, fleet, material, geofence, ruas, node, setting, kategori breakdown, status awal `site.units[].initial`), `buildContext(input: ContextInput, site: SiteData): Ctx` (murni; `structuredClone(site.config)` sebelum `assignRulesInPlace`), `loadContextInput(db: Kysely<DB>, site: SiteData): Promise<ContextInput>`, `reloadGeofences(db, ctx)`, `reloadRules(db, ctx)`; tes: `contextInputFromSiteData(site): ContextInput`, `fakeInterpreter(script)`.
  - `liveUnitSchema` (Zod, sumber tipe `LiveUnit` = `processor.ts:38-78`, `lastCycleId: string | null`), `initLiveUnits(ctx: Ctx, openLogs: readonly OpenLogRow[], saved: readonly LiveUnit[] | null): Map<string, LiveUnit>`.
  - `type TelemetryState = { ctx: Ctx; units: Map<string, LiveUnit>; now: number; live: boolean; gate: DedupeGate; out: BatchOut; saveIntervalS: number; newId: () => string; hooks: DispatchHooks }`, `type DispatchHooks = { onCycle(unitId: string, fleetId: string | null, ts: number): void; onFacility(unitId: string, facility: string, ts: number): void }`, `newBatchOut(): BatchOut`.
  - `createDedupeGate(init: { watermarks: ReadonlyMap<string, number>; seen: readonly { key: string; ts: number }[] }): DedupeGate` (`acceptTelemetry(unitId, tsMs): boolean`, `acceptOps(key, tsMs): boolean`, `watermark(unitId): number`, `drainCheckpoint(): Checkpoint`), `opsKey(e: OpsEvent): string`, `type Checkpoint = { watermarks: { unitId: string; lastTs: Date }[]; seen: { key: string; ts: Date }[] }`.
  - `type WriteOp` (tabel di bawah), `type BatchOut = { ops: WriteOp[]; telemetry: TelemetryRow[]; fuel: Map<string, FuelAgg>; ui: UiOut[] }`, `type UiOut = { channel: string; event: UiEvent }`, `type TelemetryRow` (`writer.ts:10-23` lama), `type FuelAgg` (`writer.ts:25-34`).

| `kind`               | isi                                                                                      | sumber lama `perspective-fms/apps/worker/src/` |
| -------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `state_log`          | `{ closeOpen: boolean; row: StateLogRow }`                                               | `processor.ts:247-255`                         |
| `geofence_event`     | `{ row }`                                                                                | `processor.ts:407-411`                         |
| `cycle_insert`       | `{ row (id baru), event: cycle UiEvent }`                                                | `processor.ts:475-505`                         |
| `cycle_close`        | `{ cycleId: string; close: CycleClose }`                                                 | `processor.ts:348-353`                         |
| `overspeed`          | `{ row (id baru), alert: NewAlert (refId = row.id) }`                                    | `processor.ts:513-543`                         |
| `alert`              | `{ alert: NewAlert (id baru) }`                                                          | `processor.ts:199-204`                         |
| `alert_resolve_open` | `{ unitId; type: AlertType; at: Date; note: string }`                                    | `processor.ts:291-295`                         |
| `breakdown_report`   | `{ breakdownId: string; insert: NewBreakdown \| null; alert: NewAlert; unitId: string }` | `processor.ts:675-710`                         |
| `breakdown_stage`    | `{ breakdownId: string \| null; unitId; status; at: Date }`                              | `processor.ts:587-599`                         |
| `breakdown_resolve`  | `{ breakdownId: string \| null; unitId; at: Date; actor: string }`                       | `processor.ts:602-611`                         |
| `refuel`             | `{ row (id baru), alert: NewAlert \| null }`                                             | `processor.ts:721-747`                         |
| `weather`            | `{ at: Date; condition: WeatherCondition }`                                              | `processor.ts:648-651`                         |
| `order_ack`          | `{ orderId; unitId; at: Date; onApplied(row: OrderRow \| null): void }`                  | `dispatch.ts:63-84`                            |
| `order_complete`     | `{ orderId; unitId; at: Date }`                                                          | `dispatch.ts:106-114`                          |
| `order_facility`     | `{ unitId; orderKind: "go_to_workshop" \| "refuel"; at: Date }`                          | `dispatch.ts:95-104`                           |
| `suggestion`         | `{ suggestion: Rebalance \| null; now: Date; text: SuggestionText \| null }`             | `dispatch.ts:171-238`                          |

Jejak telemetri (`processor.ts:325-341`) dan BBM (`processor.ts:342`, `writer.ts:58-63`) masuk `out.telemetry`/`out.fuel`, bukan op.

- [ ] **Step 1: Tangkap output worker lama**

`golden-dump.ts`: satu SELECT per tabel, kolom tanpa ID, `numeric` di-cast `::float8`, `date` lewat `to_char(<kolom>, 'YYYY-MM-DD')`, geometri lewat `ST_AsText`, urutan pasti: `unit_state_log` (unit_id, status, activity, reason_code, started_at, ended_at, source, operator_id, shift_date, shift_code; urut unit_id, started_at), `cycle` (semua kolom non-ID `init.sql:248-278` lama; urut unit_id, load_end_at), `geofence_event` (urut unit_id, entered_at, geofence_id), `overspeed_event` (kolom `init.sql:314-326` kecuali status/handled; urut unit_id, started_at), `alert` (type, severity, unit_id, ref_table, `ref_id IS NOT NULL AS has_ref`, title, message, location_label, `ST_AsText(geom)`, target_roles, status, created_at, payload; urut created_at, unit_id, type), `alert_activity` (join alert: a.type, a.unit_id, action, actor, ts, note), `breakdown`, `refuel_event`, `fuel_hourly` (semua kolom), `weather_log`, `telemetry` (per unit: `count(*)::int`, min/max ts, `round(sum(speed_kmh)::numeric, 1)::float8`). `normalizeRows`: `Date` jadi ISO, angka dibulatkan 4 desimal.
`capture-worker.ts` (dijalankan tsx repo lama): `--legacy`, `--db=<url container>`, `--out`; `createDb(db)` lama; kalau `to_regclass('public.unit')` kosong jalankan bagian `-- migrate:up` tiap file `<legacy>/infra/db/migrations/*.sql` berurutan; `truncateAll` + `seedMaster(sql, { historyDays: 1 })` (`<legacy>/packages/db/src/seed/master.ts`); stream g1 dari engine lama lewat `forEachChunk(factoryLama, GOLDEN_CONFIGS.g1, (n) => 9000 + n, onChunk)` (tugas 1); worker lama apa adanya: `loadContext(sql)`, `new DbWriter(sql, strictLog)` (`strictLog.error` melempar, supaya error yang lama ditelan jadi kegagalan capture), `new Processor(ctx, sql, nullRedis, writer, { saveIntervalS: 5 })`, `init(null)`, `Dispatch` + `init()`, `proc.dispatch = dispatch`, `loadRitase` untuk shift start g1; tiap chunk = satu batch: ops lalu telemetri lewat `opsEventSchema.parse`/`telemetryV1Schema.parse` lama, urut dengan comparator `apps/worker/src/main.ts:76`, `proc.live = false`, handle, lalu `await writer.flush(true)` (paksa flush BBM per batch, sama dengan semantik baru); akhir: jalankan `GOLDEN_DUMP_QUERIES`, tulis `worker-g1.json`.
Run satu per satu:
`fnm exec --using=26.12.1 docker run --detach --name fms-legacy-capture --publish 127.0.0.1:5439:5432 --env POSTGRES_USER=fms --env POSTGRES_PASSWORD=capture --env POSTGRES_DB=fms --shm-size=256m imresamu/postgis:16-3.4`
`fnm exec --using=26.12.1 docker exec fms-legacy-capture pg_isready --host=127.0.0.1 --username=fms` (ulangi sampai `accepting connections`)
`fnm exec --using=26.12.1 pnpm --dir /Users/nexiomacbookpro/Desktop/Tools/Perspective/perspective-fms exec tsx /Users/nexiomacbookpro/Desktop/Tools/Perspective/be-fms/tools/legacy-capture/capture-worker.ts --legacy=/Users/nexiomacbookpro/Desktop/Tools/Perspective/perspective-fms --db=postgres://fms:capture@127.0.0.1:5439/fms --out=/Users/nexiomacbookpro/Desktop/Tools/Perspective/be-fms/tests/telemetry/golden` (dua kali: file kedua identik)
`fnm exec --using=26.12.1 docker rm --force fms-legacy-capture`

- [ ] **Step 2: Tulis tes yang gagal**

```ts
// tests/telemetry/worker-golden-file.test.ts
it("the old worker golden has trips in every active fleet", ...);   // cycle valid per fleet_id F1..F4 > 0, unit_state_log > 0, fuel_hourly > 0
// context.test.ts (site data, tanpa DB)
it("builds the context from site data rows", ...);                  // 38 unit, 5 fleet, kategori B08 safetyAlert true, rules = site.config.rules (objek baru, bukan referensi yang sama)
// live-unit.test.ts
it("starts from the open state log row, then the master initial status", ...);
it("keeps saved units from the snapshot", ...);
// dedupe-gate.test.ts
it("refuses telemetry at or before the unit watermark", ...);       // watermark T: T false, T+1 true, lalu T+1 lagi false
it("builds the old ops key and refuses a seen one", ...);           // "status_set|DT-101|2026-11-05T06:00:00.000+08:00|standby:S04"
it("keeps at most 5000 keys and evicts the oldest", ...);
it("drains only what changed since the last drain", ...);
```

- [ ] **Step 3: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 make test` lalu `fnm exec --using=26.12.1 make test-telemetry TELEMETRY_FILTER=worker-golden-file` Expected: FAIL (modul worker belum ada; tes golden file lulus kalau capture langkah 1 benar).

- [ ] **Step 4: Implementasi**

Port `perspective-fms/apps/worker/src/context.ts:30-249` (query `117-137` ke `context.repository.ts` dengan pola P1; geofence/ruas/node/setting lewat `@be-fms/db` tugas 5; kategori breakdown `SELECT code, name, safety_alert FROM breakdown_category`; status awal dari `site.units`), `processor.ts:38-85` dan `109-171` (`live-unit.ts`, `LiveUnit` dari `liveUnitSchema`), `processor.ts:548-561` (`dedupe-gate.ts`, `SEEN_OPS_MAX = 5000`, ditambah watermark per unit). `telemetry.constants.ts` menampung semua angka worker (contoh `BATCH_SIZE = 2000`, `BLOCK_MS = 1000`, `LIVE_UNIT_TTL_S = 300`, `ALERT_COOLDOWN_MS = 3_600_000`, `TAMPER_MIN_SPEED_KMH = 5`, `TAMPER_MIN_FLOW_LPH = 5`, `LOCATION_CACHE_DEG = 0.0002`, `PROGRESS_LOG_MS = 15_000`, `SITE_CLOCK_REFRESH_MS = 1_000`, `LOCK_TTL_MS = 15_000`, `LOCK_RENEW_MS = 5_000`, `LOCK_RETRY_MS = 5_000`, `LOOP_ERROR_PAUSE_MS = 1_000`).

- [ ] **Step 5: Jalankan, pastikan lulus**

Run: dua perintah langkah 3. Expected: PASS.
Run: `fnm exec --using=26.12.1 make check` Expected: exit 0.

- [ ] **Step 6: Commit**

```bash
fnm exec --using=26.12.1 git add tools/legacy-capture tests/telemetry apps/worker pnpm-lock.yaml
fnm exec --using=26.12.1 git commit -m "feat(worker): capture the old worker output and add telemetry state"
```

### Task 7: Prosesor telemetri (status, jejak, zona, ritase, overspeed, idle, sensor BBM)

**Files:**
- Create: `apps/worker/src/telemetry/alerts/alert-text.ts`, `processors/emit.ts`, `processors/status.ts`, `processors/telemetry.ts`, `processors/zones.ts`, `processors/cycles.ts`, `processors/overspeed.ts`, `processors/live-alerts.ts`
- Test: `alerts/alert-text.test.ts`, `processors/status.test.ts`, `processors/telemetry.test.ts`, `processors/zones.test.ts`, `processors/cycles.test.ts`, `processors/overspeed.test.ts`, `processors/live-alerts.test.ts`

**Interfaces:**
- Consumes: tugas 6 state dan `WriteOp`; domain `shiftAt`, `fmtNumber`, `fmtSpeed`, `OVERSPEED_LABEL`.
- Produces: `emit(s: TelemetryState, event: UiEvent, unitId?: string): void` (cuma saat `s.live`, ke `ui:events` dan `ui:unit:{id}`, `processor.ts:192-197`); `effective(u, auto)`, `transition(s, u, change: StateChange)` (`StateChange = { ts; status; reason; activity; source }`), `splitAtShift(s, u, ts)`, `operatorFor(s, unitId, ts)`, `handleTelemetry(s: TelemetryState, t: TelemetryV1): void`, `handleZones(s, u, r)`, `handleCycle(s, u, c, ts)`, `handleCycleClose(s, u, close)`, `handleOverspeed(s, u, ev)`, `checkIdle(s, u, t, r)`, `checkTamper(s, u, t, ts)`; `alert-text.ts`: `idleAlert`, `tamperAlert`, `restrictedZoneAlert`, `overspeedAlert`, `breakdownAlert`, `refuelAlert`, `offlineAlert`, `suggestionText` (judul + pesan Indonesia lama).

- [ ] **Step 1: Tulis tes yang gagal**

Tes memakai `fakeInterpreter` (urutan `Interpretation` yang ditulis tangan) dan konteks dari site data, sampel tiap 2 detik mulai `2026-11-05T07:00:00+08:00`.

```ts
// status.test.ts
it("writes nothing when status, reason, activity and shift key are unchanged", ...);
it("closes the open row and opens a delay D01 row when queueing starts", ...);
// expect(s.out.ops).toEqual([{ kind: "state_log", closeOpen: true, row: expect.objectContaining({ unitId: "DT-101", status: "delay", reasonCode: "D01", activity: "queue_load", source: "auto", shiftDate: "2026-11-05", shiftCode: "DS" }) }])
it("splits the open interval at 18:00 WITA without a status change", ...);
// row.startedAt = new Date("2026-11-05T10:00:00.000Z"), shiftDate "2026-11-05", shiftCode "NS"
it("uses the tablet operator over the roster", ...);              // sessionOperatorId -> row.operatorId
it("offline beats everything and an operator status beats the auto status", ...);
// telemetry.test.ts
it("saves one trail row per unit every 5 s of sample time", ...); // sampel +0..+12 s -> baris +0, +6, +12
it("adds fuel deltas per unit and hour", ...);
it("drops a sample the interpreter rejects", ...);                // interpretasi null -> tidak ada op dan jejak
it("resolves the open offline alert when data comes back", ...);  // { kind: "alert_resolve_open", type: "offline", note: "Data kembali masuk" }
// live-alerts.test.ts
it("raises one idle alert per hour for an operating unit", ...);
// title "DT-101 idle lebih dari 5 menit", message "Mesin hidup tanpa bergerak di luar area kerja. BBM terbuang selama idle tercatat di laporan BBM.", severity "info", targetRoles ["dispatcher"], createdAt = since + 300_000
it("ignores idle that started before the unit went operating", ...);
it("flags the fuel sensor when return flow is at least 98% of supply while moving", ...);
// speedKmh 20, fuelInLph 100, fuelOutLph 98 -> fuel_anomaly warning "Sensor BBM DT-101 janggal", ["dispatcher", "maintenance"]; fuelOutLph 97.9 -> tidak ada
// zones.test.ts
it("writes a geofence event on exit with dwell in whole seconds", ...); // 125_400 ms -> dwellS 125
it("raises a critical geofence violation on entering a restricted zone", ...); // title "<unit> masuk <nama>", targetRoles ["safety", "dispatcher"], refTable "geofence", payload { geofenceId }
it("sends zone events except speed zones and entering checkpoints", ...);
it("tells dispatch when a unit enters a facility", ...);          // hooks.onFacility("DT-101", "workshop", ts)
// cycles.test.ts
it("inserts a valid cycle with a new id, counts the trip and keeps the id for the close", ...); // rit 1, payload 31.4567 -> 31.46
it("starts the trip count again in a new shift", ...);
it("closes the last valid cycle and forgets it after a suspect one", ...);
it("falls back to the nominal payload and material OB", ...);     // measuredPayload null -> specs.payload.OB, payloadSource "nominal"
// overspeed.test.ts
it("writes the overspeed event and its alert with the old text", ...);
// title "Overspeed DT-103: 52 km/jam di batas 40", message "Tingkat sedang, 9 detik di atas batas.", major -> "warning", critical -> "critical", refTable "overspeed_event", refId = row.id, targetRoles ["safety", "dispatcher"], path "LINESTRING(x1 y1,x2 y2)"
// alert-text.test.ts
expect(refuelAlert({ unitId: "DT-106", deviationPct: 18.75, liters: 640, consumedL: 520 }).title).toBe("Selisih BBM DT-106: 18,8%");
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project worker telemetry` Expected: FAIL (modul belum ada).

- [ ] **Step 3: Implementasi**

Port `perspective-fms/apps/worker/src/processor.ts`: `181-188` (`operatorFor`), `212-270` (status), `274-345` (`handleTelemetry`, dipecah: terapkan sampel, kembali dari offline, transisi, jejak, BBM), `346-354` (tutup siklus), `357-401` (idle, sensor BBM), `404-452` (zona), `454-506` (ritase), `508-544` (overspeed). Yang berubah: tulisan jadi `WriteOp` di `s.out` (bukan closure), ID dari `s.newId()` saat op dibuat (`lastCycleId` diisi saat itu juga: urutan sama dengan lama karena insert dijalankan sebelum close di batch yang sama), `publish` jadi `emit`, teks pindah ke `alert-text.ts` dengan kalimat persis `processor.ts:369-371`, `393-395`, `441-442`, `528-529`, `698-699`, `736-737`, `765-766` dan `dispatch.ts:197-200`, `220` (format angka lewat `fmtNumber`/`fmtSpeed` domain, locale default `id`).

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: perintah langkah 2. Expected: PASS.
Run: `fnm exec --using=26.12.1 make check` Expected: exit 0.

- [ ] **Step 5: Commit**

```bash
fnm exec --using=26.12.1 git add apps/worker/src/telemetry
fnm exec --using=26.12.1 git commit -m "feat(worker): port the telemetry processors as write operations"
```

### Task 8: Prosesor event ops, dispatch, offline

**Files:**
- Create: `apps/worker/src/telemetry/processors/ops.ts`, `processors/breakdown.ts`, `processors/refuel.ts`, `processors/offline.ts`, `dispatch/dispatch.ts`, `dispatch/suggest.ts`, `dispatch/dispatch.repository.ts`
- Test: `processors/ops.test.ts`, `processors/breakdown.test.ts`, `processors/refuel.test.ts`, `processors/offline.test.ts`, `dispatch/dispatch.test.ts`, `dispatch/suggest.test.ts`

**Interfaces:**
- Consumes: tugas 6 dan 7; domain `refuelDeviationPct`, `suggestRebalance`, `fmtNumber`.
- Produces: `handleOps(s: TelemetryState, e: OpsEvent, io: OpsIo): Promise<void>` dengan `OpsIo = { flushNow(): Promise<void>; reloadGeofences(): Promise<void>; reloadRules(): Promise<void>; reloadFleets(): Promise<void>; resetDispatch(): Promise<void>; dispatch: Dispatch }`; `onBreakdownReported`, `onBreakdownUpdated`, `onRefuel`, `checkOffline(s: TelemetryState, simNowMs: number): void`; `createDispatch(ctx: Ctx): Dispatch` (`init(rows: PendingAssignRow[])`, `onOrderAcked(s, orderId, unitId, ts)`, `onCycle(s, unitId, fleetId, ts)`, `onFacility(s, unitId, facility, ts)`, `evaluate(s, nowMs)`, `forceEvaluate()`, `applyFleets(rows)`, `resetAssignments(rows)`, dan `hooks(s): DispatchHooks`); `loadPendingAssignOrders(db)`, `loadFleets(db)`, `loadOpenAssignments(db)`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// ops.test.ts
it("status_set sets the operator status and starts opSince when going operating", ...); // op state_log source "tablet"
it("skips an ops event it has already seen", ...);               // event sama dua kali -> satu op
it("fleet_assigned moves the unit in the context and operator_session sets the tablet operator", ...);
it("weather_changed writes a weather op", ...);
it("demo_reset flushes first, then resets dispatch and reloads geofences", ...); // urutan panggilan ["flushNow", "resetDispatch", "reloadGeofences"]
it("geofence_changed and rules_changed reload without flushing", ...);
it("suggestion_evaluate forces an evaluation at the event time", ...);
// breakdown.test.ts
it("a simulator report creates the breakdown, a critical alert and a reported event", ...);
// breakdown_report: insert.source "tablet", alert.title "DT-204 breakdown: Ban pecah / bocor", alert.message "Dilaporkan dari tablet operator. Tugaskan mekanik dari papan Breakdown.", targetRoles ["dispatcher", "maintenance"], payload { categoryCode: "B01", operatorId }
it("a safety category adds safety to the roles", ...);           // B08 -> ["dispatcher", "maintenance", "safety"]
it("a report from the api keeps its breakdown id and inserts nothing", ...); // insert null
it("in_repair becomes a stage op, resolved a resolve op and the unit goes operating", ...);
// refuel.test.ts
it("reports a deviation above 5% between refuel and burned fuel", ...);
// totalAtLastRefuel 1000, fuelTotal 1520, liters 640 -> row.consumedSincePrevL 520, row.deviationPct 18.75, alert.title "Selisih BBM DT-106: 18,8%", alert.message "Isi ulang 640 L, terbakar menurut flow meter 520 L sejak isi sebelumnya.", targetRoles ["dispatcher", "maintenance", "manager"], locationLabel "Fuel Station"
it("the first refuel only sets the baseline", ...);              // consumed null, deviation null, alert null
// offline.test.ts
it("marks a unit offline 1 s after its last sample and alerts at the timeout", ...);
// lastTs T, simNow T + 61_000 -> state_log startedAt T + 1000 status "offline"; alert "offline" title "Sinyal DT-302 hilang", message "Tidak ada data lebih dari 60 detik. Data yang tertahan di perangkat akan masuk otomatis saat sinyal pulih.", createdAt T + 60_000, ["dispatcher"]
it("does nothing within the timeout or for units without data", ...);
// dispatch.test.ts
it("an acked assign_fleet moves the truck and completes on its first trip in the new fleet", ...); // onApplied({ kind: "assign_fleet", fleetId: "F4", ... }) -> ctx DT-209 fleetId F4; onCycle F4 -> order_complete
it("arriving at the workshop completes a go_to_workshop order", ...); // order_facility orderKind "go_to_workshop"
it("evaluates at most once per 60 s of site time unless forced", ...);
// suggest.test.ts (fleet dan truk awal dari site data)
it("suggests moving DT-208 and DT-209 from F2 to F4", ...);
// suggestion.unitIds ["DT-208", "DT-209"], fromFleetId "F2", toFleetId "F4", Math.round(gainPerHour) 99, text.reason dimulai "Pindahkan DT-208 & DT-209 dari EX-02 ke EX-04. Antri EX-02 "
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project worker telemetry` Expected: FAIL di 6 file baru.

- [ ] **Step 3: Implementasi**

Port `perspective-fms/apps/worker/src/processor.ts:563-662` (handler per tipe dalam map `OPS_HANDLERS`, bukan `switch` 14 kasus), `664-711`, `713-748`, `752-775`; `dispatch.ts:42-256` (state `pendingAssign`, `lastEval`, `payloadByModel`; SQL `56-59`, `118-121`, `245-250` ke `dispatch.repository.ts`; `evaluate` jadi op `suggestion` dengan teks dari `suggestionText`, `gain_per_shift` = `gainPerHour * EFFECTIVE_HOURS_PER_SHIFT` (9,5, `site.json > schedule.effective_hours_plan`)). `fleet_changed`, `geofence_changed`, `rules_changed`, `demo_reset` tetap membaca DB di tengah batch seperti lama (`demo_reset` lewat `io.flushNow()` dulu, `processor.ts:637-641`).

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: perintah langkah 2. Expected: PASS.
Run: `fnm exec --using=26.12.1 make check` Expected: exit 0.

- [ ] **Step 5: Commit**

```bash
fnm exec --using=26.12.1 git add apps/worker/src/telemetry
fnm exec --using=26.12.1 git commit -m "feat(worker): port ops events, dispatch and offline processors"
```

### Task 9: Tulis batch: apply, commit, dead letter, golden worker hijau

**Files:**
- Create: `apps/worker/src/telemetry/writes/apply.ts`, `writes/handlers/state-log.ts`, `writes/handlers/events.ts` (`geofence_event`, `weather`), `writes/handlers/cycle.ts`, `writes/handlers/alerts.ts` (`alert`, `alert_resolve_open`, `overspeed`), `writes/handlers/breakdown.ts`, `writes/handlers/refuel.ts`, `writes/handlers/dispatch.ts` (`order_ack`, `order_complete`, `order_facility`, `suggestion`), `writes/telemetry.repository.ts`, `writes/fuel.repository.ts`, `writes/checkpoint.repository.ts`, `state/ritase.ts`, `state/snapshot.ts`, `pipeline/db-errors.ts`, `pipeline/commit.ts`, `pipeline/boot.ts`, `pipeline/process-batch.ts`, `pipeline/publish.ts`
- Test: `pipeline/db-errors.test.ts`, `pipeline/commit.test.ts`, `tests/telemetry/apply.test.ts`, `tests/telemetry/commit.test.ts`, `tests/telemetry/worker-golden.test.ts`

**Interfaces:**
- Consumes: tugas 5 sampai 8; core `withTransaction`; `@be-fms/db` (`insertAlert`, `resolveAlertsByRef`, `resolveOpenAlerts`, `insertBreakdown`, `latestOpenBreakdownId`, `resolveBreakdown`, `pointGeom`, `jsonb`, `chunks`, `chunkSizeFor`); tugas 2 `SimEngine` (cuma di tes golden).
- Produces: `applyBatch(trx: Kysely<DB>, out: BatchOut, cp: Checkpoint, emit: (ui: UiOut) => void): Promise<void>` (urutan: op sesuai urutan masuk, jejak telemetri, BBM, checkpoint); `isTransientDbError(err: unknown): boolean`; `COMMIT_BACKOFF_MS = [1_000, 2_000, 5_000, 10_000]` (yang terakhir diulang terus); `commitBatch(deps: CommitDeps, out: BatchOut, cp: Checkpoint): Promise<CommitResult>` dengan `CommitResult = { kind: "committed"; ui: UiOut[] } | { kind: "dead-letter"; error: unknown }`; `loadPipelineState(deps: { db; site: SiteData; snapshot: WorkerSnapshot | null; siteNowMs: number; settings; newId }): Promise<{ state: TelemetryState; dispatch: Dispatch }>`; `type StreamEntry = { stream: string; id: string; tsMs: number } & ({ kind: "tlm"; data: TelemetryV1 } | { kind: "ops"; data: OpsEvent })`; `processBatch(p: PipelineCore, entries: readonly StreamEntry[], mode: { live: boolean }): Promise<BatchResult>` dengan `BatchResult = { committed: boolean; processed: number; late: number; duplicateOps: number; unknownUnit: number; deadLettered: readonly StreamEntry[] }`, `PipelineCore = { state: TelemetryState; dispatch: Dispatch; db: Kysely<DB>; bus: Pick<Bus, "publish">; snapshots: SnapshotStore; logger: Logger; sleep(ms: number): Promise<void> }`; `workerSnapshotSchema` (Zod, `{ v: 1; units: LiveUnit[]; interpreter: Record<string, unknown>; seenOps: string[] }`, port `processor.ts:80-85` + versi), `type WorkerSnapshot`, `toWorkerSnapshot(state: TelemetryState): WorkerSnapshot`, `type SnapshotStore = { load(): Promise<WorkerSnapshot | null>; save(state: TelemetryState): Promise<void> }` (implementasi Redis di tugas 10, no-op di tes golden); `publishUi(bus, items: readonly UiOut[], logger): Promise<void>` (gagal publish di-log, D5).

`processBatch`: per entri, telemetri lewat `gate.acceptTelemetry` (ditolak = `late`), unit tidak dikenal dilewati dengan satu `warn` per unit (`unknownUnit`), ops lewat `gate.acceptOps(opsKey(e))` (ditolak = `duplicateOps`); `handleTelemetry`/`handleOps` (`io.flushNow` = commit sebagian di tengah batch); lalu `commitBatch`; `committed` = publish UI (kalau live) lalu `snapshots.save`; `dead-letter` = semua entri batch dikembalikan di `deadLettered` (XADD + ACK oleh konsumen tugas 10). `commitBatch`: `withTransaction(db, (trx) => applyBatch(...))`; error sementara (`isTransientDbError`) = log `error` dengan `attempt`, `sleep(COMMIT_BACKOFF_MS[n])`, ulang batch yang sama; error permanen = commit checkpoint saja di transaksi baru (supaya restart tidak memproses ulang), log `error`, kembalikan `dead-letter`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// db-errors.test.ts
expect(["08006", "40001", "40P01", "53300", "57P01", "57014"].map((code) => isTransientDbError({ code }))).toEqual([true, true, true, true, true, true]);
expect(isTransientDbError(Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }))).toBe(true);
expect([isTransientDbError({ code: "23503" }), isTransientDbError({ code: "22P02" }), isTransientDbError(new Error("boom"))]).toEqual([false, false, false]);
// commit.test.ts (transaksi palsu)
it("retries a transient error after 1 s and 2 s and commits once", ...);   // sleep dipanggil [1000, 2000]
it("dead-letters on a permanent error and commits the checkpoint alone", ...);
// tests/telemetry/apply.test.ts (withRollback, satu tes per kind)
it("state_log closes the open row and opens the new one", ...);
it("cycle_insert then cycle_close fill the same cycle row", ...);
it("overspeed writes the event and an alert pointing at it", ...);
it("breakdown_report with insert writes breakdown, alert and activity", ...);
it("breakdown_stage without id targets the newest open breakdown", ...);
it("refuel writes consumed and deviation", ...);
it("order_ack on an assign_fleet order closes and opens fleet_assignment and calls onApplied", ...);
it("suggestion expires stale open suggestions and dismisses their alerts", ...);
it("telemetry rows ignore an existing (unit_id, ts)", ...);
it("fuel adds to the hourly row and the checkpoint keeps the newest ts", ...);
// tests/telemetry/commit.test.ts
it("a replayed batch adds nothing to fuel_hourly", ...);   // processBatch dua kali dengan entri sama: sum(fuel_used_l) tidak berubah, late = jumlah telemetri
it("a permanent error dead-letters the batch and keeps the checkpoint", ...); // apply palsu melempar { code: "23503" } -> deadLettered = semua entri, telemetry_checkpoint terisi
// tests/telemetry/worker-golden.test.ts
it("the new pipeline writes the same derived rows as the old worker for g1", ...);
// withRollback; loadPipelineState (snapshot null, siteNowMs = start g1); forEachChunk(engine baru, GOLDEN_CONFIGS.g1, uuidFor, ...): tiap chunk = satu processBatch (ops lalu telemetri, urut ts, ops dulu kalau sama), live false;
// GOLDEN_DUMP_QUERIES dijalankan berurutan lewat sql.raw(q).execute(trx), normalizeRows -> toEqual(readWorkerGolden())
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project worker pipeline` lalu `fnm exec --using=26.12.1 make test-telemetry` Expected: FAIL (modul belum ada).

- [ ] **Step 3: Implementasi**

Handler (satu fungsi per `kind` dalam `WRITE_HANDLERS: { [K in WriteOp["kind"]]: ... }`): sumber per baris tabel `WriteOp` tugas 6; `insertAlert` dll dari `@be-fms/db`; UI sesudah tulis (`alert`, `alert_updated`, `breakdown_updated`, `order_updated`, `suggestion`, `cycle`) lewat `emit`. Jejak = `perspective-fms/apps/worker/src/writer.ts:90-123` jadi `insertInto("telemetry").values(part).onConflict((oc) => oc.columns(["unit_id", "ts"]).doNothing())` per `chunks(rows, chunkSizeFor(12))`, `geom` dari `pointGeom`, `heading_deg` dibulatkan seperti lama. BBM = `writer.ts:124-163` jadi upsert bertambah (`fuel_in_l = fuel_hourly.fuel_in_l + excluded.fuel_in_l`, dst., di tag `sql`) per batch (dulu tiap 10 detik; aman karena gerbang checkpoint di transaksi yang sama, D16). Checkpoint: `telemetry_checkpoint` upsert `last_ts = GREATEST(telemetry_checkpoint.last_ts, excluded.last_ts)`, `ops_event_seen` `ON CONFLICT DO NOTHING`. `boot.ts`: konteks (`loadContextInput` + `buildContext`), baris `unit_state_log` terbuka (`processor.ts:110-122`), checkpoint (watermark semua unit + 5000 key `ops_event_seen` terbaru), watermark = `max(checkpoint, snapshot.units[i].lastTs)`, `initLiveUnits`, `interpreter.restore(snapshot.interpreter)`, `dispatch.init(loadPendingAssignOrders)`, `loadRitase` (`processor.ts:835-848`, `state/ritase.ts`) untuk shift dari `siteNowMs`.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: dua perintah langkah 2. Expected: PASS, golden worker identik.
Run: `fnm exec --using=26.12.1 make check` Expected: exit 0.

- [ ] **Step 5: Commit**

```bash
fnm exec --using=26.12.1 git add apps/worker/src/telemetry tests/telemetry
fnm exec --using=26.12.1 git commit -m "feat(worker): commit derived writes with a checkpoint, retry and dead letter"
```

### Task 10: Konsumen stream, loop, lock, restart, wiring `main.ts`

**Files:**
- Create: `apps/worker/src/telemetry/stream/parse.ts`, `stream/consumer.ts`, `state/snapshot-store.ts`, `pipeline/lock.ts`, `pipeline/pipeline.ts`, `index.ts`, `apps/worker/src/lifecycle.ts`
- Modify: `apps/worker/src/main.ts`, `project.mk` (target `worker-dev`)
- Test: `stream/parse.test.ts`, `state/snapshot-store.test.ts`, `src/lifecycle.test.ts`, `stream/consumer.int.test.ts`, `pipeline/lock.int.test.ts`, `tests/telemetry/pipeline.test.ts`, `tests/telemetry/restart.test.ts`

**Interfaces:**
- Consumes: tugas 9 `processBatch`, `loadPipelineState`; realtime `readGroup`, `ackEntries`, `claimStale`, `ensureGroup`, `appendEntries`, `DEAD_LETTER_STREAM`, `createSiteClock`; worker template `createBoss`, `startWorker`, `startOutboxRelay`, `startHeartbeat`, `installShutdown`.
- Produces: `parseEntries(raw: readonly RealtimeStreamEntry[]): { entries: StreamEntry[]; bad: BadEntry[] }` (`RealtimeStreamEntry` = `StreamEntry` realtime P1); `createConsumer(deps: { redis: Redis; reader: Redis; consumer: string }): Consumer` (`claim(): Promise<RealtimeStreamEntry[]>` = `claimStale` dua stream, `minIdleMs: 0`, `count: BATCH_SIZE`; `read(): Promise<RealtimeStreamEntry[]>` = `readGroup` `from: "new"`, `count: BATCH_SIZE`, `blockMs: BLOCK_MS`; `ack(items)` = `ackEntries` per stream; `deadLetter(items, reason)` = `appendEntries(DEAD_LETTER_STREAM, [{ src, id, reason, data }])`); `createSnapshotStore(redis): SnapshotStore` (`GET`/`SET` `KEYS.workerState`, isi divalidasi `workerSnapshotSchema` tugas 9, tidak valid = `null` + `warn`); `acquireWorkerLock(redis: Redis, opts: { ttlMs: number; renewMs: number; clock: Clock; onLost(): void }): Promise<WorkerLock | null>` (`SET worker:lock <newId> NX PX ttl`; perpanjang lewat Lua compare-and-pexpire; `release()` compare-and-del); `startTelemetryPipeline(deps: TelemetryPipelineDeps): TelemetryPipeline` (`{ stop(): Promise<void>; stats(): PipelineStats }`, langsung kembali, kerja di loop async), `TelemetryPipelineDeps = { db; redis; reader; bus; siteClock: Clock; site: SiteData; logger; settings: { consumer: string; saveIntervalS: number }; clock?: Clock; newId?: () => string; timers?: boolean; onFatal(err: unknown): void }`; `chainStops(stoppers: ReadonlyArray<{ stop(): Promise<void> | void }>): { stop(): Promise<void> }`; target `make worker-dev`.

Loop: (1) lock (gagal = log `waiting for the worker lock` sekali, coba lagi tiap 5 detik); (2) `loadPipelineState` (gagal = `onFatal`); (3) pemulihan: `claim()` -> `parseEntries` -> `processBatch(..., { live: false })` -> dead letter + ack, ulang sampai `claim()` kosong (XAUTOCLAIM, D16); (4) live: `read()`, `processBatch` dengan `live = entri < BATCH_SIZE / 2` (`main.ts:240` lama), entri rusak (`bad`) dan `deadLettered` ke `dlq:worker`, lalu ack semua, log progres tiap 15 detik (`main.ts:258-268`), error lain = log `error` + jeda 1 detik (`main.ts:277-278`); (5) `stop()`: berhenti membaca, tunggu iterasi berjalan selesai (commit + ack), simpan snapshot, lepas lock.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// parse.test.ts
it("sorts by ts with ops first on a tie and keeps bad entries apart", ...); // tlm 10, ops 10, tlm 5 -> [tlm 5, ops 10, tlm 10]; data undefined -> bad; skema gagal -> bad
// snapshot-store.test.ts (redis palsu)
it("an invalid worker:state is ignored", ...);                     // "{}" -> null
it("saves the state after a commit as v1 JSON", ...);
// lifecycle.test.ts
it("runs every stop and rethrows the first error afterwards", ...);
// consumer.int.test.ts (Redis TEST_REDIS_DB.worker; DEL tlm:raw evt:ops dlq:worker di awal)
it("claims entries another consumer left pending", ...);           // readGroup sebagai "old-1" tanpa ack -> claim sebagai "worker-1" mengembalikannya
it("dead-letters an entry with its source, id and reason", ...);
// lock.int.test.ts (Redis TEST_REDIS_DB.worker; DEL worker:lock di awal)
it("a second worker waits until the first releases the lock", ...);
it("an expired lock can be taken over", ...);                      // ttlMs 200
// tests/telemetry/pipeline.test.ts (Redis TEST_REDIS_DB.telemetry + withRollback, bus palsu, timers false)
it("a duplicate stream entry writes one trail row and counts fuel once", ...);
it("a late sample for a unit is skipped and counted", ...);       // stats().late === 1
it("samples of two units out of order in one batch are processed in ts order", ...);
it("a duplicate ops event writes one state transition", ...);
it("an invalid entry lands in dlq:worker and is acked", ...);      // XLEN dlq:worker 1, pendingCount 0
// tests/telemetry/restart.test.ts (stream g1 1 jam dari engine baru lewat forEachChunk lalu appendEntries, tunggu groupLag dan pendingCount 0)
it("a graceful restart mid-stream gives the same rows as one run", ...);   // run A tanpa putus vs run B stop setelah 30 batch lalu start; GOLDEN_DUMP_QUERIES sama
it("a crash after commit and before ack is reclaimed without double counting", ...); // ack palsu melempar sekali, instance dibuang tanpa stop, instance baru klaim pending; dump sama dengan run A
it("redis wiped and the stream sent again does not double count", ...);    // DEL worker:state + stream, XADD seluruh stream lagi; sum(fuel_used_l) dan count(cycle) tidak di atas run A, jumlah baris telemetry sama
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 make test-integration` Expected: FAIL (modul belum ada).

- [ ] **Step 3: Implementasi**

Port `perspective-fms/apps/worker/src/main.ts:50-78` (`parse.ts`, validasi `telemetryV1Schema`/`opsEventSchema`), `80-123` dan `212-280` (`pipeline.ts`, dengan perubahan D16 di atas). `main.ts` worker:

```ts
const config = loadProcessConfig()
const logger = createLogger({ config, source: 'worker' })
const db = createDatabase(config.DATABASE_URL, {
  onPoolError: (err) => logger.error({ err }, 'idle database connection failed'),
})
const redisUrl = requireRedisUrl(config)
const redis = createRedis(redisUrl, { name: 'worker', logger })
const reader = createRedis(redisUrl, { name: 'worker-reader', logger })
const bus = createBus(redis, { onError: (err, channel) => logger.error({ err, channel }, 'bus error') })
const siteClock = createSiteClock({
  redis,
  clock: systemClock,
  refreshMs: SITE_CLOCK_REFRESH_MS,
  onError: (err) => logger.warn({ err }, 'sim:clock unreadable'),
})
await siteClock.start()
const boss = createBoss(config)
const worker = await startWorker({ boss, db, logger, jobs: [] })
const telemetry = startTelemetryPipeline({
  db,
  redis,
  reader,
  bus,
  siteClock,
  site: loadSiteData(),
  logger,
  settings: telemetrySettings(config),
  onFatal: (err) => {
    logger.fatal({ err }, 'telemetry pipeline failed to start')
    process.exit(1)
  },
})
const relay = startOutboxRelay({ boss, db, logger })
const heartbeat = startHeartbeat(HEARTBEAT_FILE, HEARTBEAT_INTERVAL_MS, systemClock, (err) =>
  logger.error({ err }, 'worker heartbeat write failed'),
)
installShutdown(process, {
  heartbeat,
  relay,
  worker: chainStops([
    telemetry,
    worker,
    { stop: () => siteClock.stop() },
    { stop: () => reader.quit() },
    { stop: () => redis.quit() },
  ]),
  db,
  logger,
  exit: (code) => process.exit(code),
})
```

(`installShutdown` template tetap; pipeline berhenti sebelum pg-boss, Redis, dan pool DB.) `project.mk`:

```make
worker-dev: infra-up ## Start Redis and the worker in watch mode (env from .env, then .env.example)
	@$(DB_ENV) pnpm --dir apps/worker run dev
```

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 make test-integration` Expected: PASS.
Cek manual: `fnm exec --using=26.12.1 make seed SEED_ARGS=--only=master`, lalu `fnm exec --using=26.12.1 make worker-dev` dan di terminal kedua `fnm exec --using=26.12.1 make sim-dev`; setelah warm-up `fnm exec --using=26.12.1 docker compose exec -T postgres psql -U postgres -d be-fms -Atc "select count(*) from cycle"` naik; Ctrl+C worker lalu start lagi, kemudian `fnm exec --using=26.12.1 docker compose exec -T postgres psql -U postgres -d be-fms -Atc "select unit_id, load_end_at, count(*) from cycle group by 1, 2 having count(*) > 1"` tidak mencetak baris.
Run: `fnm exec --using=26.12.1 make check` Expected: exit 0.

- [ ] **Step 5: Commit**

```bash
fnm exec --using=26.12.1 git add apps/worker/src project.mk tests/telemetry
fnm exec --using=26.12.1 git commit -m "feat(worker): consume telemetry streams with claim, lock and restart safety"
```

### Task 11: Loop berkala: timer pipeline, posisi, KPI, job pg-boss

Tujuh loop lama (`perspective-fms/apps/worker/src/main.ts:132-210`) dipetakan begini:

| Loop lama                                        | Baru                                                                                                     |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| 1 detik posisi (`132-147`)                       | timer pipeline 1.000 ms, cuma saat live (demo repo sejak 1 Des juga saat warm-up; putuskan untuk be-fms) |
| 5 detik offline (`149-155`)                      | flag jatuh tempo 5.000 ms, dijalankan loop di antara batch (satu penulis), cuma saat live                |
| 10 detik saran dispatch (`157-163`)              | flag jatuh tempo 10.000 ms, dijalankan loop, cuma saat live (bertindak tiap 60 detik waktu site)         |
| 10 detik KPI (`165-180`)                         | timer pipeline 10.000 ms + sekali saat masuk live                                                        |
| 30 detik flush BBM + `worker:state` (`182-187`)  | hilang: BBM ditulis tiap batch dan snapshot disimpan setelah tiap commit (tugas 9)                       |
| 5 menit rollup (`199-207`)                       | job pg-boss `telemetry.state-daily`, cron `*/5 * * * *`                                                  |
| 1 jam retensi + `ANALYZE` (`189-197`, `208-210`) | job pg-boss `telemetry.retention`, cron `0 * * * *`                                                      |

pg-boss 12.38.0: `schedule(name, cron, data, { tz, missed })` menyimpan jadwal di tabel, cron dievaluasi tiap 30 detik dan tiap kejadian dibulatkan ke slot 60 detik (`OCCURRENCE_WINDOW_SECONDS` di `timekeeper.js`), jadi jadwal di bawah 1 menit tidak bisa; antrian harus sudah ada (foreign key), jadi `schedule` dipanggil setelah `startWorker` membuat antrian; data = envelope `toEnvelope({})` karena `runJob` template membaca `{ requestId, data }`; role `app` punya DML di skema `pgboss` (`scripts/boss-migrate.mjs`).

**Files:**
- Create: `apps/worker/src/telemetry/live/positions.ts`, `live/kpi.ts`, `live/kpi.repository.ts`, `pipeline/timers.ts`, `apps/worker/src/jobs/jobs.constants.ts`, `jobs/state-daily.job.ts`, `jobs/retention.job.ts`, `jobs/retention.repository.ts`, `jobs/schedules.ts`, `jobs/index.ts`
- Modify: `apps/worker/src/telemetry/pipeline/pipeline.ts` (flag jatuh tempo, timer, opsi `timers`), `apps/worker/src/main.ts` (`jobs: workerJobs(deps)`, `registerSchedules(boss)` setelah `startWorker`)
- Test: `live/positions.test.ts`, `live/kpi.test.ts`, `pipeline/timers.test.ts`, `jobs/schedules.int.test.ts`, `tests/telemetry/kpi.test.ts`, `tests/telemetry/jobs.test.ts`

**Interfaces:**
- Consumes: tugas 10; `@be-fms/db` `refreshStateDaily`, `ensureShiftTargets`, `FMS_TABLES`, `dateParam`, `countInt`, `num`; domain `computeTimeModel`, `fleetFigures`, `fuelRatio`, `shiftAt`, `startOfSiteDay`; template `defineJob`, `toEnvelope`, `JobDefinition`.
- Produces: `liteUnits(s, shiftKey: string): UnitLite[]` (`UnitLite.rit` = valid trips of the running shift, 0 when they belong to another shift), `liveUnits(s, shiftKey: string): UnitLive[]`, `publishPositions(deps: { redis; bus; logger }, s): Promise<void>`; `computeKpi(db: Kysely<DB>, s: TelemetryState, nowMs: number): Promise<KpiShift>`; `startTimers(deps: TimerDeps): { stop(): void }`; `STATE_DAILY_QUEUE = "telemetry.state-daily"`, `RETENTION_QUEUE = "telemetry.retention"`, `TELEMETRY_SCHEDULES = [{ queue: STATE_DAILY_QUEUE, cron: "*/5 * * * *" }, { queue: RETENTION_QUEUE, cron: "0 * * * *" }] as const`; `type WorkerJobDeps = { db: Kysely<DB>; redis: Redis; bus: Bus; boss: PgBoss; siteClock: Clock; config: AppConfig; logger: Logger }`; `workerJobs(deps: WorkerJobDeps): JobDefinition<unknown>[]` (P6 menambah job demo di sini); `registerSchedules(boss: PgBoss): Promise<void>` (`boss.schedule(queue, cron, toEnvelope({}), { tz: "UTC" })` tiap jadwal, lalu `boss.send(queue, toEnvelope({}))` sekali seperti loop lama yang jalan langsung saat start).

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// positions.test.ts
it("lists units with data, rounding speed and heading", ...);        // spd 31.6 -> 32, hdg 179.5 -> 180, unit lastTs 0 tidak ada
it("reports the trip count only for the current shift", ...);
it("reuses the location label until the unit moves 0.0002 deg", ...); // describe sekali untuk geser 0.0001, dua kali untuk 0.0003
it("writes live:unit with EX 300, live:snapshot and one units event", ...); // redis pipeline palsu + bus palsu
// kpi.test.ts (baris query palsu)
it("assembles production, units by status, fleets and fuel ratio", ...);
it("uses the calibration until a fleet has 3 closed cycles", ...);
it("counts at least 0.1 h elapsed at the shift start", ...);
// timers.test.ts (vi.useFakeTimers)
it("publishes positions every second only in live mode", ...);
it("computes the kpi every 10 s and once when live mode starts", ...);
it("marks offline checks due every 5 s and suggestions every 10 s", ...);
// schedules.int.test.ts (pg-boss di DB test template)
it("schedules the rollup every 5 minutes and the retention hourly in UTC", ...);
// getSchedules() -> [{ name: "telemetry.retention", cron: "0 * * * *", timezone: "UTC" }, { name: "telemetry.state-daily", cron: "*/5 * * * *", timezone: "UTC" }]; bersihkan unschedule + deleteQueue
// tests/telemetry/kpi.test.ts
it("computes the shift kpi from the cycles, state log and fuel of the shift", ...);
// tests/telemetry/jobs.test.ts
it("retention deletes telemetry and seen ops older than 3 days of site time", ...); // ts = now - 3 d - 1 s hilang, now - 3 d + 1 s tetap
it("retention analyzes FMS_TABLES without a permission warning", ...);           // has_table_privilege(current_user, t, 'MAINTAIN') true untuk tiap tabel, ANALYZE tanpa error
it("state-daily rolls up closed production days once", ...);                     // > 0, panggilan kedua 0
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 make test` lalu `fnm exec --using=26.12.1 make test-integration` Expected: FAIL (modul belum ada).

- [ ] **Step 3: Implementasi**

Port `perspective-fms/apps/worker/src/processor.ts:777-833` (`positions.ts`), `main.ts:132-147` (`publishPositions`: pipeline ioredis `SET live:snapshot`, `SET live:unit:{id} ... EX 300`, lalu `bus.publish(CHANNELS.uiEvents, { type: "units", data })`), `kpi.ts:20-163` (7 query `28-76` ke `kpi.repository.ts` dengan `dateParam` untuk `shift_date`, `countInt`, `num`, alias camelCase; target shift baru lewat `ensureShiftTargets` saat ganti shift; hasil `SET live:kpi:shift` + `publish kpi`), `main.ts:126-130` (`simNow = max(siteClock.now(), state.now)`), `189-207` (job). `retention.job.ts`: satu transaksi `SET LOCAL statement_timeout = 120000`, `DELETE FROM telemetry WHERE ts < cutoff`, `DELETE FROM ops_event_seen WHERE ts < cutoff`, `ANALYZE ${sql.join(FMS_TABLES.map((t) => sql.table(t)))}` (dulu `ANALYZE` seluruh DB; app punya `MAINTAIN` di tabel FMS saja), cutoff = `siteClock.now() - TELEMETRY_RETENTION_DAYS hari`. `state-daily.job.ts`: `SET LOCAL statement_timeout = 120000` + `refreshStateDaily(trx, siteClock.now())`. Job pakai `defineJob({ queue, schema: z.object({}), handler })` (retry 5 kali, dead letter template).

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: dua perintah langkah 2. Expected: PASS.
Cek manual (`make worker-dev` + `make sim-dev` jalan): `fnm exec --using=26.12.1 docker compose exec -T redis redis-cli GET live:kpi:shift` berisi JSON KPI shift berjalan, `fnm exec --using=26.12.1 docker compose exec -T redis redis-cli TTL live:unit:DT-101` antara 1 dan 300; `fnm exec --using=26.12.1 docker compose exec -T postgres psql -U postgres -d be-fms -Atc "select name, cron from pgboss.schedule order by name"` = 2 baris jadwal di atas.
Run: `fnm exec --using=26.12.1 make check` Expected: exit 0.

- [ ] **Step 5: Commit**

```bash
fnm exec --using=26.12.1 git add apps/worker/src tests/telemetry
fnm exec --using=26.12.1 git commit -m "feat(worker): add live outputs, kpi timers and scheduled telemetry jobs"
```

### Task 12: Benchmark throughput yang bisa diulang

Target ditulis di `docs/telemetry.md`: lulus = paling sedikit **2.250 pesan/detik** saat menguras backlog (setengah worker lama, sekitar 4.500 pesan/detik di satu inti, `perspective-fms/PROGRESS.md` 2 Nov); batas mutlak 1.140 pesan/detik (x60, `SIM_SPEED` maksimum) dan 190 pesan/detik (x10, demo).

**Files:**
- Create: `apps/simulator/src/tools/fill-stream.ts`, `apps/worker/src/telemetry/bench/main.ts`, `apps/worker/src/telemetry/bench/rate.ts`
- Modify: `apps/worker/package.json` (script `bench:telemetry` = `tsx --conditions=workspace-source src/telemetry/bench/main.ts`), `project.mk` (target `bench-telemetry`), `docs/telemetry.md` (dibuat di sini, bagian "Throughput")
- Test: `apps/worker/src/telemetry/bench/rate.test.ts`

**Interfaces:**
- Consumes: tugas 4 publisher, tugas 10 `startTelemetryPipeline`, realtime `groupLag`, `pendingCount`.
- Produces: `fillStream(deps: { engine: SimEngine; publisher: Publisher; seconds: number }): Promise<{ telemetry: number; ops: number }>`; `measureRate(input: { messages: number; startedMs: number; endedMs: number }): { messages: number; seconds: number; perSecond: number }`; `BENCH_TARGET_MSG_PER_S = 2_250`; target `make bench-telemetry` (exit 1 di bawah target).

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// rate.test.ts
expect(measureRate({ messages: 136_800, startedMs: 0, endedMs: 40_000 })).toEqual({
  messages: 136_800,
  seconds: 40,
  perSecond: 3_420,
})
expect(measureRate({ messages: 10, startedMs: 5, endedMs: 5 }).perSecond).toBe(0)
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run --project worker bench` Expected: FAIL.

- [ ] **Step 3: Implementasi**

`fill-stream.ts` (CLI `sim:fill`): argumen `--seconds`, `--seed`, `--start`; engine dari `start` (opsi g1), maju per 60 detik dengan `publisher.flush()` tiap chunk tanpa backpressure, `ensureGroups` dulu, cetak `{ telemetry, ops }`. `bench/main.ts`: pipeline (`timers: false`, consumer `bench-1`), polling 500 ms `groupLag` + `pendingCount` dua stream sampai 0, cetak JSON `{ node: process.version, cpu: os.cpus()[0].model, messages, seconds, perSecond, target: 2250, pass }`, stop, exit 1 kalau `perSecond < BENCH_TARGET_MSG_PER_S`. `project.mk`:

```make
BENCH_REDIS_URL = redis://127.0.0.1:$(REDIS_PORT)/10
BENCH_ARGS ?= --seconds=7200 --seed=42 --start=2026-11-05T06:00:00+08:00
bench-telemetry: infra-up ## Fill a bench stream from the simulator and time how fast the worker drains it (target 2250 msg/s)
	@$(DB_ENV) $(DB_SAFETY) && $(DB_ENV) --database-suffix=_bench bash -c '$(MIGRATE_UP)'
	@REDIS_URL=$(BENCH_REDIS_URL) $(DB_ENV) --database-suffix=_bench bash -c 'node scripts/db-safety.mjs DATABASE_URL && pnpm --filter @be-fms/seed run seed --only=master'
	@REDIS_URL=$(BENCH_REDIS_URL) $(DB_ENV) pnpm --dir apps/simulator run sim:fill $(BENCH_ARGS)
	@REDIS_URL=$(BENCH_REDIS_URL) $(DB_ENV) --database-suffix=_bench pnpm --dir apps/worker run bench:telemetry
```

(Seed master mengosongkan DB bench dan stream di Redis DB 10, jadi tiap run mulai sama.) `docs/telemetry.md` "Throughput": cara jalan, target, tabel hasil (tanggal, mesin, median 3 run).

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: perintah langkah 2. Expected: PASS.
Run: `fnm exec --using=26.12.1 make bench-telemetry` tiga kali. Expected: exit 0, `messages` sekitar 136.900 (g1 2 jam), `perSecond` >= 2250; median dicatat di `docs/telemetry.md`. Di bawah target: tandai BLOCKED di `docs/PROGRESS.md` dengan profil `node --cpu-prof` dari satu run sebagai langkah berikutnya, jangan menurunkan target.
Run: `fnm exec --using=26.12.1 make check` Expected: exit 0.

- [ ] **Step 5: Commit**

```bash
fnm exec --using=26.12.1 git add apps/simulator/src/tools apps/worker project.mk docs/telemetry.md
fnm exec --using=26.12.1 git commit -m "perf(worker): add a repeatable telemetry throughput benchmark"
```

### Task 13: Menjalankan: Dockerfile simulator, compose, `sim-build`, `sim-smoke`, `dev-fms`

**Files:**
- Create: `apps/simulator/Dockerfile`
- Modify: `compose.fms.yml` (service `simulator`, env worker), `project.mk` (`sim-build`, `sim-smoke`, `up: sim-build`, `dev-fms`), `docs/telemetry.md` (bagian "Menjalankan")
- Test: `make sim-build`, `make sim-smoke`, cek manual di bawah

**Interfaces:**
- Consumes: tugas 4, 10, 11; template `scripts/smoke-image.mjs`, variabel `IMAGE_PREFIX`, `DOCKER_BUILD_ARGS`, `COMPOSE_ENV`, `APP_VERSION`, `GIT_SHA` (`make/docker.mk`), `DB_ENV` (`make/db.mk`).
- Produces: image `be-fms-simulator:local`; service compose `simulator` (profile `full`); target `make sim-build`, `make sim-smoke`, `make dev-fms`. P8 menambah env Redis untuk api, batas memori lain, `seed-docker`, `stack-up`.

- [ ] **Step 1: Tulis tes yang gagal**

Run: `fnm exec --using=26.12.1 make sim-smoke` Expected: FAIL (target belum ada).

- [ ] **Step 2: Implementasi**

`apps/simulator/Dockerfile` (baris pertama komentar: project image, D7, the template Dockerfile only builds api, worker and migrator), bentuk sama dengan `Dockerfile` template: `ARG NODE_IMAGE` dengan digest yang sama, stage `manifests`, `deps` (`pnpm@12.15.0`, `install --frozen-lockfile --ignore-scripts`, cache `pnpm-store`), `source`, `build` (`pnpm exec tsc -b apps/simulator`), `deploy` (`pnpm --filter @be-fms/simulator deploy --frozen-lockfile --prod --ignore-scripts --store-dir /pnpm/store /out`, lalu hapus `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `src`, `tsconfig.json`, `tsconfig.tsbuildinfo` dari `/out`), `runtime` (label OCI, `NODE_ENV=production`, `APP_VERSION`, `GIT_SHA`, hapus npm/npx, `COPY pnpm-workspace.yaml`, `USER node`, `COPY --from=deploy /out /app/apps/simulator`, `WORKDIR /app/apps/simulator`, `HEALTHCHECK --interval=10s --timeout=3s --start-period=60s --retries=3 CMD ["node", "dist/healthcheck.js"]`, `CMD ["node", "--enable-source-maps", "dist/main.js"]`). Kalau `make dup-check` menandai file ini sebagai klon `Dockerfile` template: tambah `"apps/simulator/Dockerfile"` ke `ignore` di `.jscpd.json` dan butir "move to template: project image targets" di `docs/TODO.md`.

`compose.fms.yml` (tambahan):

```yaml
worker:
  environment:
    REDIS_URL: redis://redis:6379
  depends_on:
    redis:
      condition: service_healthy

simulator:
  profiles: [full]
  image: be-fms-simulator:local
  build:
    context: .
    dockerfile: apps/simulator/Dockerfile
    args:
      APP_VERSION: ${APP_VERSION:-0.0.0}
      GIT_SHA: ${GIT_SHA:-unknown}
  env_file:
    - path: .env.example
    - path: .env
      required: false
  environment:
    APP_VERSION: ${APP_VERSION:-0.0.0}
    GIT_SHA: ${GIT_SHA:-unknown}
    REDIS_URL: redis://redis:6379
  mem_limit: 512m
  depends_on:
    redis:
      condition: service_healthy
    worker:
      condition: service_started
```

`project.mk`:

```make
SIM_IMAGE = $(IMAGE_PREFIX)-simulator:local
sim-build: ## Build the simulator image be-fms-simulator:local from apps/simulator/Dockerfile (needs Docker)
	docker build --file apps/simulator/Dockerfile --tag $(SIM_IMAGE) $(DOCKER_BUILD_ARGS) .

sim-smoke: ## Smoke-test the simulator image: non-root, no package manager, healthy, right release (run make build and make sim-build first)
	$(COMPOSE_ENV) node scripts/smoke-image.mjs $(SIM_IMAGE) --service simulator --app-version $(APP_VERSION) --git-sha $(GIT_SHA)

# The template's make up builds only api, worker and migrator.
up: sim-build

dev-fms: infra-up db-migrate ## Start Postgres, Redis and the migrations, then the api, worker and simulator in watch mode
	@$(MAKE) --no-print-directory -j 3 api-dev worker-dev sim-dev
```

- [ ] **Step 3: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 make build`, `fnm exec --using=26.12.1 make sim-build`, `fnm exec --using=26.12.1 make sim-smoke` Expected: `smoke be-fms-simulator:local: ok`.
Run: `fnm exec --using=26.12.1 make check` Expected: exit 0.

- [ ] **Step 4: Cek manual (Review Focus)**

1. `fnm exec --using=26.12.1 make seed`, lalu `fnm exec --using=26.12.1 make dev-fms`. Setelah warm-up: `fnm exec --using=26.12.1 docker compose exec -T redis redis-cli GET live:kpi:shift` berisi KPI, `fnm exec --using=26.12.1 docker compose exec -T redis redis-cli EXISTS live:snapshot` = `1`, `fnm exec --using=26.12.1 curl -s http://127.0.0.1:4000/health` menjawab.
2. Catat hasil `fnm exec --using=26.12.1 docker compose exec -T postgres psql -U postgres -d be-fms -Atc "select count(*), sum(payload)::float8 from cycle where status = 'valid' and dump_end_at > now() - interval '12 hours'"` dan `fnm exec --using=26.12.1 docker compose exec -T postgres psql -U postgres -d be-fms -Atc "select sum(fuel_used_l)::float8 from fuel_hourly where hour_start > now() - interval '12 hours'"`.
3. (Review Focus 1) Hentikan `make dev-fms` (Ctrl+C), `fnm exec --using=26.12.1 docker compose restart redis` (Redis kosong), jalankan lagi `fnm exec --using=26.12.1 make dev-fms`; setelah warm-up mengejar, angka butir 2 tidak dobel (sama, atau naik sedikit karena waktu berjalan) dan `fnm exec --using=26.12.1 docker compose exec -T postgres psql -U postgres -d be-fms -Atc "select unit_id, load_end_at, count(*) from cycle group by 1, 2 having count(*) > 1"` tidak mencetak baris.
4. (Review Focus 2) Saat `make dev-fms` jalan: `fnm exec --using=26.12.1 docker compose --profile full up --detach worker`, lalu `fnm exec --using=26.12.1 docker compose logs worker --since 1m` memuat `waiting for the worker lock`; lalu `fnm exec --using=26.12.1 docker compose --profile full stop worker`.
5. (Review Focus 3) Saat `make dev-fms` jalan: `fnm exec --using=26.12.1 docker compose stop postgres`, tunggu 30 detik, `fnm exec --using=26.12.1 docker compose start postgres`; log worker berisi commit gagal level `error` dengan `attempt` naik lalu lanjut; query duplikat di butir 3 tetap tidak mencetak baris.
   Tulis hasil butir 1 sampai 5 di `docs/telemetry.md` bagian "Menjalankan" dan `docs/PROGRESS.md`.

- [ ] **Step 5: Commit**

```bash
fnm exec --using=26.12.1 git add apps/simulator/Dockerfile compose.fms.yml project.mk docs/telemetry.md docs/PROGRESS.md
fnm exec --using=26.12.1 git commit -m "feat(infra): run the simulator in docker and add make dev-fms"
```

### Task 14: Gerbang P2

**Files:**
- Modify: `README.md` (bagian "Worker": pipeline telemetri, job, `make dev-fms`; bagian baru "Simulator": `make sim-dev`, `make sim-check`, `make sim-build`, `make sim-smoke`, `make bench-telemetry`), `CLAUDE.md` (bagian proyek "10. FMS": perintah P2, `make test-telemetry`, DB logis Redis tes, tautan `docs/telemetry.md`), `docs/telemetry.md` (lengkap: alur data, jaminan D16, nama Redis, lihat dead letter `redis-cli XRANGE dlq:worker - + COUNT 10`, lock, perilaku restart, tabel timer/job, cara capture golden, hasil benchmark), `docs/DOCS-MAP.md` (baris `apps/simulator/**`, `apps/worker/src/telemetry/**`, `apps/worker/src/jobs/**`, `tests/telemetry/**`, `tools/legacy-capture/**` -> `docs/telemetry.md`, `README.md`), `db/README.md`, `docs/TODO.md`, `docs/PROGRESS.md`
- Modify: `/Users/nexiomacbookpro/Desktop/Tools/Perspective/perspective-fms/docs/migration/P2-be-telemetry.md` (kotak centang file ini saja)

**Interfaces:**
- Consumes: tugas 1 sampai 13.
- Produces: `dev` lokal dengan merge `feat/p2-telemetry`; P3 (SSE membaca `live:*` dan event worker) dan P6 (job demo di `workerJobs`) mulai dari sini.

- [ ] **Step 1: Gerbang (master plan 8.1: `make sim-check` dalam toleransi, worker tahan data telat/dobel dan restart)**

Run satu per satu:
`fnm exec --using=26.12.1 make check` Expected: exit 0.
`fnm exec --using=26.12.1 make db-check` Expected: exit 0.
`fnm exec --using=26.12.1 make test-integration` Expected: exit 0, termasuk `telemetry` (golden worker, pipeline, restart, jobs), `simulator-int`, `worker-int`.
`fnm exec --using=26.12.1 make sim-check` Expected: exit 0 (DS identik dengan repo lama).
`fnm exec --using=26.12.1 make sim-check SIM_CHECK_ARGS="--shift=NS --date=2026-11-05 --compare=src/testing/golden/sim-check-ns-2026-11-05.txt"` Expected: exit 0.
`fnm exec --using=26.12.1 make bench-telemetry` Expected: exit 0, >= 2250 pesan/detik.
`fnm exec --using=26.12.1 make build`, lalu `fnm exec --using=26.12.1 make sim-build`, lalu `fnm exec --using=26.12.1 make sim-smoke` Expected: smoke ok.
Grep `eslint-disable` di `apps/simulator/src`, `apps/worker/src/telemetry`, `apps/worker/src/jobs` Expected: tidak ada hasil.
`fnm exec --using=26.12.1 git log --format=%B dev..HEAD` lalu Grep hasilnya untuk `co-authored` Expected: tidak ada.

- [ ] **Step 2: Docs**

Isi file di atas. `docs/TODO.md` bagian Next: "move to template: project image targets (apps/simulator/Dockerfile copies the template stages)", "move to template: `LogSource` for project apps (the simulator logs as `worker` with `component: simulator`)", "move to template: per-process config schemas" (P1 sudah mencatat, cek saja), "tool to replay `dlq:worker` entries", "optional after P8: recalibrate `fleets.json` so every fleet is within ±10%". `docs/PROGRESS.md`: entri `2026-11-0x · be · P2 telemetry` (Hasil, Tes dengan angka langkah 1, Butuh dari lu, Next: P3, Decisions = ringkasan "Asumsi" di bawah). Jalankan agen `docs-sync` dengan daftar file yang berubah sejak `dev`; perbaiki temuannya. Langkah capture golden dicatat sebagai skill lewat `write-skill` (`.claude/skills/capture-legacy-golden/SKILL.md` dengan `disable-model-invocation: true`, karena membuat dan menghapus container dan menimpa file golden; `description`: "Captures golden output from the old perspective-fms code to guard a port. Use when porting old simulator or worker behaviour."; isi: perintah capture tugas 1 dan 6, aturan Node 26, golden tidak diubah supaya tes lulus).

```bash
fnm exec --using=26.12.1 git add README.md CLAUDE.md docs db/README.md .claude/skills/capture-legacy-golden
fnm exec --using=26.12.1 git commit -m "docs: record the p2 simulator and telemetry pipeline"
```

- [ ] **Step 3: Merge**

```bash
fnm exec --using=26.12.1 git checkout dev
fnm exec --using=26.12.1 git merge --no-ff feat/p2-telemetry -m "chore: merge p2 telemetry"
```

Expected: `fnm exec --using=26.12.1 make check` di `dev` exit 0. Tidak ada push.

- [ ] **Step 4: Laporan**

Centang kotak file ini; laporan akhir ke Abel format 4 bagian (Hasil, Tes, Butuh dari lu, Next), sebut skill baru `capture-legacy-golden`, angka benchmark, dan hasil cek manual tugas 13.

---

## Interface baru untuk master plan

- `@be-fms/db` (rumah SQL bersama dari P1) bertambah: `NewAlert`, `insertAlert`, `resolveAlertsByRef`, `resolveOpenAlerts`, `ALERT_LITE_COLUMNS`, `NewBreakdown`, `insertBreakdown`, `latestOpenBreakdownId`, `resolveBreakdown`, `loadSettings`, `ensureShiftTargets`, `loadRoadSegments`, `loadRoadNodes`, `loadGeofences` (+ tipe baris). P3/P6 memakai ini, tidak port ulang `perspective-fms/packages/db/src/repo/*`. `saveSetting` tetap untuk P6.
- Tabel `telemetry_checkpoint` dan `ops_event_seen` (dedupe tahan restart, ada di `FMS_TABLES`, dikosongkan seed).
- `@be-fms/realtime`: `STREAMS.deadLetter = "dlq:worker"`, `STREAM_MAXLEN.deadLetter = 10_000`, `KEYS.workerLock = "worker:lock"`, `DEAD_LETTER_STREAM`, `groupLag(redis, stream, group)`, `pendingCount(redis, stream, group)`; `TEST_REDIS_DB.simulator = 13`, `.worker = 12`, `.telemetry = 11`; benchmark memakai DB 10.
- Worker: `workerJobs(deps: WorkerJobDeps): JobDefinition<unknown>[]` di `apps/worker/src/jobs/index.ts` (P6 menambah job demo di sini), queue `telemetry.state-daily` dan `telemetry.retention`, `startTelemetryPipeline(deps)`; event UI worker dipublikasikan setelah commit dan cuma saat live.
- Simulator: `apps/simulator` (`SimEngine` dengan API lama), image `be-fms-simulator:local`, service compose `simulator` (profile `full`).
- Make: `dev-fms`, `worker-dev`, `sim-dev`, `sim-check` (`SIM_CHECK_ARGS`), `sim-build`, `sim-smoke`, `test-telemetry` (`TELEMETRY_FILTER`, prasyarat `test-integration`), `bench-telemetry`, `up: sim-build`.
- Suite `tests/telemetry/` dengan DB `<db>_telemetry` untuk tes yang butuh data master FMS (fase lain boleh menambah file di sini).

## Asumsi

1. `sim-check` repo lama tidak lolos ±10% per fleet (DS: F2 +15%, F4 +16%, CT F1 +13%; total OB 12.739 BCM = +9,8% dari 11.600, batubara 2.082 ton = +5,2%). "Dalam toleransi" di gerbang P2 = keluaran identik dengan repo lama (yang totalnya dalam ±10% spec); `--strict` tetap semantik lama dan tidak dipakai gerbang. Kalibrasi ulang = butir TODO setelah P8.
2. Golden ditangkap dari kode lama yang dijalankan di tempat (tsx repo lama, Node 26), bukan dari salinan; salinan sementara skill `port-large-file` cuma titik awal pemecahan engine.
3. Golden worker memakai flush BBM paksa per batch di kode lama, supaya pembulatan `numeric(9,2)` per tambahan sama dengan worker baru yang menulis BBM tiap batch.
4. Loop 30 detik lama dihapus: BBM ditulis tiap batch (ACK setelah commit) dan `worker:state` disimpan setelah tiap commit.
5. Cek offline (5 detik) dan saran dispatch (10 detik) jalan sebagai tugas jatuh tempo di dalam loop pipeline, bukan `setInterval` yang menulis sendiri, supaya cuma ada satu penulis state dan snapshot selalu konsisten dengan commit.
6. Dedupe tahan restart di Postgres (`telemetry_checkpoint`, `ops_event_seen`, satu transaksi dengan tulisan turunan) karena Redis tanpa persistence; `worker:state` Redis tetap dipakai untuk state detektor (D16). Setelah crash di antara commit dan simpan snapshot, state detektor bisa tertinggal satu batch, tapi tidak ada data dobel.
7. Entri stream rusak atau gagal skema masuk `dlq:worker` lalu di-ACK (dulu cuma di-ACK dan dilewati). Telemetri unit yang tidak dikenal dilewati seperti lama, dengan satu log `warn` per unit.
8. Lock `worker:lock` mencegah dua worker di satu Redis; XAUTOCLAIM saat start memakai `minIdleMs: 0` karena cuma pemegang lock yang membaca.
9. Simulator memakai `loadProcessConfig()` (butuh dua URL DB yang valid formatnya walau tidak dipakai, catatan P1) dan log `source: "worker"` + `component: "simulator"` karena `LogSource` template cuma `api`, `worker`, `frontend`.
10. Teks alert dan saran tetap Indonesia lama persis (D18 lewat `localize-data` di `fe-fms`); alert worker tidak membawa `code`/`params` karena `alertLiteSchema` P1 tidak punya field itu.
11. `ANALYZE` retensi cuma tabel `FMS_TABLES` (hak `MAINTAIN` dari P1), dulu `ANALYZE` seluruh DB.
12. `clock` simulator ditulis `HSET` lalu `publish` (dulu satu `MULTI`); event `clock` cuma notifikasi.
13. Langkah skenario (`scenarioSteps`) dan perintah yang menunggu "Terima" (`pendingOrders`) tidak ikut `sim:state`, sama dengan lama.
14. Capture worker butuh Docker dan image lokal `imresamu/postgis:16-3.4` (sudah ada di MacBook untuk demo lama); kalau tidak ada, tarik image itu (`docker pull`) sebelum langkah 1 tugas 6.
