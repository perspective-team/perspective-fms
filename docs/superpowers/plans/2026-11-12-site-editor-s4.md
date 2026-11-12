# Site Editor S4 Jalan custom + STA Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dispatcher draws a new road in the Site Editor (snapping to nodes or splitting existing segments), the new segment is used right away by Setting fleet, the worker and the simulated trucks, and every road shows STA chainage (auto every 50 m per whole road code plus manual STA points).

**Architecture:** Road network moves from "static file, loaded once" to "DB is the source, reloaded on change". A new `roads` web module writes `road_segment` / `road_node` (with `source`, `is_active`, audit columns) and splits segments in one transaction, rewriting `route.edges` and rebuilding route geometry with `RoadGraph.buildPath`. After every write it publishes `road_changed` (ops), `site_changed { kind: 'road' }` (ui) and `cmd:sim roads_changed`; the web graph cache, worker roads/locator and simulator graph reload from DB. STA is computed, never stored: pure helpers in `packages/domain` chain the segments of one road code from its start node and emit a point every 50 m; manual STA rows live in the new `road_point` table (shared with S5 signs).

**Tech Stack:** Next.js route handlers, `postgres` tagged SQL, PostGIS, dbmate, Zod, TanStack Query, MapLibre GL v5, ioredis, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-12-site-editor-design.md` sections 7.1 to 7.4, 10 ("Jalan custom"), 11 step 4. Also `docs/15-site-editor-meeting-12-nov.md` section E and `questions.md` no. 4 (STA per whole road, answered by Abel 12 Nov).

## Global Constraints

- Layers: route handler -> controller -> service -> repository. Module `apps/web/src/server/modules/roads/`. SQL tagged template, parameterized, no ORM.
- Schema change only in new migration `infra/db/migrations/20261113110000_custom_roads.sql` (after `20261113100000_paired_geofence.sql`). Never edit an old migration.
- Redis channels/keys only from `packages/shared/src/channels.ts`; new ops event, ui kind and sim command registered in `packages/shared/src/events.ts` / `ui-events.ts`.
- Simulator only sends raw telemetry; it reads roads read-only through `loadFleetWorld` (read-only connection). File graph stays the fallback without DB.
- Access: every GET `/api/site/roads*` and `/api/site/road-points` needs a logged-in session (`requireAccess()`, roads are base map data used by Peta Live for every role); every POST/PATCH/DELETE needs `site_editor` (other roles 403). Tablet reads through `/api/tablet/roads` (`requireTablet`).
- Copy through `tr()` + `apps/web/src/lib/i18n/en.ts`; tokens only (STA color `--gf-waypoint`, already in `globals.css`); no hex in components; no em/en dash; loading, empty and error states; no `backdrop-blur` over the map.
- STA format `STA {km}+{mmm}`: `STA 0+050`, `STA 1+250`. Auto STA every 50 m along a whole road code from its zero point, through junctions (like `km_marker`). Display: zoom >= 17 every 50 m, zoom 15,5 to 17 only multiples of 100 m, hidden below 15,5. Manual STA (`road_point kind = 'sta'`) always from zoom 15.
- Snap radius when drawing: 25 m (node first, then mid-segment = split, else new end node). Manual STA snap: 30 m to the nearest active segment.
- Site road geometry is immutable. Segment used by an active fleet route: deactivate/one-way rejected 409. Segment ever used by any route: delete rejected, deactivate only.

## Decisions (spec left open, made here; Abel can reverse)

1. **STA zero point per road code** = the end node of the road chain that is a `from_node` and never a `to_node` within that code (HR-01: `ROM`, same as `KM-HR01-000`). No such node (loop): `from_node` of the lowest segment id. Branches or gaps inside one code: the leftover segments form a second chain that starts again at 0 (shortcut, noted in code; site data has none).
2. **Split keeps labels still**: both pieces keep `road_code`, so the chain and every cumulative offset are unchanged. Auto STA chains over **all** segments of a code (active and inactive) and only draws points on active ones, so deactivating a middle segment does not shift labels either.
3. **One drawing = one road = one segment** with a new road code (form field, suggestion `JC-01`, `JC-02`, ...). Existing code is 409 `ROAD_CODE_EXISTS` (no extending HR-01 in S4). Its STA starts at its first clicked point (`from_node`). Middle clicks are vertices, not junctions; a drawn road crossing another road without an end there makes no junction.
4. **IDs**: segment `E-001`, node `N-001`, STA `STA-0001`, under `pg_advisory_xact_lock(hashtext('road_id'))`. Split node kind `junction`, name `Simpang {road_code}`; free end node kind `junction`, name `Ujung {road_code}`. Both ends anchored to the same node or the same segment: 400 `ROAD_SAME_ANCHOR`. Minimum length 20 m, max 200 vertices.
5. **Split piece inherits `source`**: piece of a site road stays `source = 'site'` (immutable, not deletable). Manual `road_point` rows past the cut move to the new piece with `offset_m - cut`.
6. **Inactive segments stay in `RoadGraph.edges`** (so old routes still `buildPath`) but are not linked for Dijkstra. `EdgeInput.active?: boolean`. This is how "graph only from active segments" is honored without breaking stored routes.
7. **Edits allowed on any segment**: `roadName`, `kind`, `speedLimitKmh`, `widthM`, `twoWay`, `isActive`. No geometry edit in S4, also not for editor roads (delete and redraw). Delete only `source = 'editor'` and never used; it deletes its `road_point` rows and orphan editor nodes (not referenced by any segment, `geofence.node_id` or `route.from_node/to_node`). A split made by a deleted road is not merged back.
8. **Stale routes**: dispatch refuses a `follow_route` order whose route uses an inactive segment (409 `ROUTE_ROAD_INACTIVE`). Setting fleet treats a stored route that uses an inactive segment as "route changed" and recomputes it.
9. **Demo reset and simulator file routes** repair seed edge lists after splits with `repairEdgeRefs` (bridges a gap with `shortestEdges`). Without this, `restoreSeedFleets` throws "rute fleet bawaan gagal dibangun" after the first split.
10. **`fms_destination_box` ignores inactive segments**: `CREATE OR REPLACE FUNCTION` in the new migration adds `AND s.is_active` (down restores the S2 body).
11. **Map source `roads`** keeps the static `/map/road-network.geojson` as initial data (no blank map, `make capture` still works) and is replaced by API data once fetched; road layers filter out `is_active = false` (static file has no flag = active).
12. **`GET /api/site/roads` response** is `{ segments, nodes, sta }` (three FeatureCollections, snake_case props like the static file), STA computed server side. `road_point` rows are not reloaded by the worker in S4 (nothing there uses them before S5 signs).
13. **Tablet** gets `site_changed` kind `road` forwarded on its stream (today it only receives unit channel events) and refetches `/api/tablet/roads`.

## Review Focus

- Split while a truck is mid-way on the split segment: simulator must not teleport (loaded trucks keep the old path through the alias, then switch). Test in Task 6 (`maxJump < 30`).
- Demo reset after a split: seed routes still build into one LineString. Test in Task 4 (`demo reset setelah pecah ruas`).
- Deactivating a segment that an inactive fleet or a custom route uses: no simulator crash on reload (inactive edge still in `graph.edges`), dispatch refuses the custom route. Tests in Task 2 (`buildPath` on inactive edge) and Task 4 (`ROUTE_ROAD_INACTIVE`).
- Drawing with an end exactly on a node that is also within 25 m of a segment: node wins, no split. Test in Task 2 (`snapEndpoint` priority).
- STA labels must not move after a split or a deactivation. Tests in Task 1 (same points before and after split) and Task 4 (GET roads before/after split).

---

### Task 1: STA helpers in domain

**Files:**
- Modify: `packages/domain/src/format.ts` (add `formatSta`, `staOffsets`), `packages/domain/src/format.test.ts`
- Create: `packages/domain/src/sta.ts`, `packages/domain/src/sta.test.ts`
- Modify: `packages/domain/src/index.ts` (export `./sta`)

**Interfaces:**
- Produces:
  - `formatSta(m: number): string`: rounds to whole metres, clamps < 0 to 0.
  - `staOffsets(lengthM: number, step = 50): number[]`: `0, step, ...` up to and including `lengthM`.
  - `type StaSegment = { id: string; road: string; from_node: string; to_node: string; coordinates: LonLat[]; active?: boolean }`
  - `type RoadChain = { road: string; startNode: string; items: { id: string; reversed: boolean; startM: number; lengthM: number }[] }`
  - `chainRoad(segs: StaSegment[], proj?: LocalProjection): RoadChain[]` (segments of one road code; length from geometry via `LocalProjection(SITE_ORIGIN)`)
  - `type StaPoint = { road: string; m: number; label: string; m100: boolean; segmentId: string; lon: number; lat: number }`
  - `staPoints(segs: StaSegment[], step = 50): StaPoint[]` (groups by `road`, chains, emits points only on segments with `active !== false`)
  - `chainOffsetAt(segs: StaSegment[], segmentId: string, offsetM: number): number | null` (road chainage of a point given as offset from the segment's `from_node`; used for the manual STA default label)

- [ ] **Step 1: failing tests**
  - `format.test.ts`: `formatSta(0) === 'STA 0+000'`, `formatSta(50) === 'STA 0+050'`, `formatSta(1250) === 'STA 1+250'`, `formatSta(1249.6) === 'STA 1+250'`, `formatSta(-3) === 'STA 0+000'`; `staOffsets(120)` equals `[0, 50, 100]`, `staOffsets(100)` equals `[0, 50, 100]`, `staOffsets(0)` equals `[0]`.
  - `sta.test.ts` (reads `data/site/road-network.geojson` and `km-markers.geojson` like `graph.test.ts`):
    - `chainRoad(HR-01 segments)` has one chain, `startNode === 'ROM'`, item ids `E01..E07` in order, all `reversed === false`, `items[1].startM` equals E01 geometry length (within 0,5 m).
    - Shuffled input and one segment with flipped `from_node`/`to_node` + reversed coordinates give the same ids and the flipped one `reversed === true`.
    - `staPoints(HR-01)`: first point `label === 'STA 0+000'` at ROM coordinate; every `KM-HR01-*` marker has a STA point with `m === km * 1000` within 20 m (if the file was built from `length_m` sums and this fails, loosen to 30 m and note it in the plan's "Dikerjakan beda" section).
    - Split stability: split E05 at its geometric middle into `E05` + `E-001` (same road, new node `N-001`, coordinates divided at the middle vertex); `staPoints` labels and positions equal the unsplit result (positions within 0,5 m).
    - Inactive: E03 `active: false` gives no points on E03 and points on E04 keep their labels.
    - `chainOffsetAt(HR-01, 'E02', 100)` equals E01 length + 100 (within 0,5 m).
- [ ] **Step 2:** `pnpm --filter @fms/domain exec vitest run src/format.test.ts src/sta.test.ts` fails (functions missing).
- [ ] **Step 3: implement.** `chainRoad`: build undirected adjacency node -> segments; pick start per Decision 1; walk taking the unvisited segment at the current node (lowest id on a branch); `reversed` when the walk enters at `to_node`; leftovers start a new chain (`// shortcut: branch restarts at 0, upgrade when a road code has a real branch`). `staPoints`: for each chain item and each multiple `k * step` in `[startM, startM + lengthM]` (skip duplicates at shared nodes: a point at an item's start is emitted only for the first item), interpolate along the item's coordinates (reversed order when `reversed`).
- [ ] **Step 4:** tests pass.
- [ ] **Step 5:** commit `feat(domain): STA chainage per road code`.

### Task 2: Graph active flag and road edit helpers

**Files:**
- Modify: `packages/domain/src/graph.ts`, `packages/domain/src/graph.test.ts`
- Create: `packages/domain/src/road-edit.ts`, `packages/domain/src/road-edit.test.ts`
- Modify: `packages/domain/src/index.ts`

**Interfaces:**
- Produces:
  - `EdgeInput.active?: boolean`: `false` = kept in `edges`, not linked in `adj`.
  - `type Snap = { kind: 'node'; nodeId: string; lonlat: [number, number] } | { kind: 'segment'; edgeId: string; atM: number; lonlat: [number, number] } | { kind: 'free'; lonlat: [number, number] }`
  - `snapEndpoint(g: RoadGraph, lonlat: [number, number], maxM = 25): Snap` (node within `maxM` wins; else nearest **active** edge within `maxM`, `atM` from its `from_node`; else free)
  - `splitLineAt(coords: LonLat[], atM: number, proj?: LocalProjection): [[number, number][], [number, number][]]` (cut point is the last of part A and first of part B)
  - `splitEdgeRefs(refs: EdgeRef[], oldId: string, newId: string): EdgeRef[]` (forward: `old, new`; reverse: `new, old`)
  - `repairEdgeRefs(g: RoadGraph, refs: EdgeRef[], fromNode: string, toNode: string): EdgeRef[] | null` (walks refs; when a ref's start node differs from the current node, inserts `g.shortestEdges(cur, start)`; at the end bridges to `toNode`; `null` when a bridge is impossible; unchanged input returns an equal array)

- [ ] **Step 1: failing tests**
  - `graph.test.ts`: graph from file with E18 `active: false`: `g.edges.has('E18')`, `g.shortestEdges('J1', 'WS')` does not contain E18 (null or longer path), `g.buildPath('x', [{ edge: 'E18', dir: 'forward' }], 'J1', 'WS').lengthM > 0`.
  - `road-edit.test.ts`:
    - `snapEndpoint` at the J3 node coordinate gives `{ kind: 'node', nodeId: 'J3' }` even though E04/E05/E08 are within 25 m; at E05 middle offset by 10 m sideways gives `kind: 'segment'`, `edgeId: 'E05'`, `atM` within 2 m of half its length; 200 m away from any road gives `free`; inactive E05 is never a segment snap.
    - `splitLineAt` of a 3-point line at half length: part A ends where part B starts, lengths sum to the original within 0,1 m.
    - `splitEdgeRefs([{E04,f},{E05,f},{E06,f}], 'E05', 'E-001')` gives `E04 f, E05 f, E-001 f, E06 f`; with `{E05, reverse}` gives `E-001 reverse, E05 reverse`.
    - `repairEdgeRefs`: graph with E05 split into E05 (J3 -> N-001) + E-001 (N-001 -> PU_TOP); seed F1-style refs `[E04 f, E05 f, E06 f]` from J2 to PU_WEST give `[E04, E05, E-001, E06]`; reverse direction repaired too; unsplit graph returns the input unchanged.
- [ ] **Step 2:** `pnpm --filter @fms/domain exec vitest run src/graph.test.ts src/road-edit.test.ts` fails.
- [ ] **Step 3: implement.** In the `RoadGraph` constructor `continue` after `edges.set` when `e.active === false`.
- [ ] **Step 4:** tests pass; `pnpm --filter @fms/domain test` still green.
- [ ] **Step 5:** commit `feat(domain): inactive edges, snap, split and edge repair helpers`.

### Task 3: Migration, DB loaders, events

**Files:**
- Create: `infra/db/migrations/20261113110000_custom_roads.sql`
- Modify: `packages/db/src/repo/site-geo.ts` (`RoadSegmentRow` + `source`, `isActive`; `RoadNodeRow` + `source`; queries select them; still no `WHERE`, callers filter), `packages/db/src/repo/site-geo.test.ts`
- Modify: `packages/db/src/repo/fleets.ts` (`loadFleetWorld` adds `roads`), `packages/db/src/repo/fleets.test.ts`
- Modify: `packages/db/src/seed/master.ts` (`'road_point'` in the delete list before `'km_marker'`)
- Modify: `packages/shared/src/fleet-world.ts` (`SimRoadData`, `FleetWorldData.roads?`), `packages/shared/src/events.ts`, `packages/shared/src/ui-events.ts`, `packages/shared/src/events.test.ts`
- Modify: `apps/web/src/lib/live/connector.tsx` (keys for kind `road`), `apps/web/src/app/api/tablet/stream/route.ts` + `route.test.ts` (forward broadcast `site_changed` kind `road`)

**Interfaces:**
- Produces:
  - Migration up: `road_node` and `road_segment` get `source text NOT NULL DEFAULT 'site' CHECK (source IN ('site','editor'))`, `is_active boolean NOT NULL DEFAULT true`, `created_by text REFERENCES app_user(id)`, `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()`. Table `road_point` exactly per spec 7.1 (`id text PK`, `kind CHECK ('sta','sign')`, `segment_id text NOT NULL REFERENCES road_segment(id)`, `offset_m numeric(9,1) NOT NULL`, `direction text NOT NULL DEFAULT 'both' CHECK ('forward','reverse','both')`, `sign_type text`, `speed_limit_kmh smallint`, `label text`, `source text NOT NULL DEFAULT 'editor' CHECK ('editor','dxf')`, `is_active boolean NOT NULL DEFAULT true`, `props jsonb NOT NULL DEFAULT '{}'`, `geom geometry(Point,4326) NOT NULL`, audit columns) + `CHECK (sign_type <> 'speed_limit' OR speed_limit_kmh IS NOT NULL)` + `CHECK ((kind = 'sta') = (sign_type IS NULL))` + index on `segment_id` + gist on `geom`. `CREATE OR REPLACE FUNCTION fms_destination_box` = S2 body with `AND s.is_active` in the `road_segment` lateral. Down: restore S2 function body, drop `road_point`, drop the 5 columns on both tables.
  - `type SimRoadData = { edges: { id: string; road: string; road_name: string; from_node: string; to_node: string; kind: string; length_m: number; speed_limit_kmh: number; grade_pct: number | null; two_way: boolean; active: boolean; coordinates: [number, number][] }[]; nodes: { id: string; kind: string; name: string; coordinates: [number, number] }[] }` (structurally an `EdgeInput[]` / `NodeInput[]`).
  - `loadFleetWorld(sql)` returns `{ fleets, assignments, payloads, roads }` (`roads` from `loadRoadSegments`/`loadRoadNodes`). `fleetWorldFromFiles()` leaves `roads` undefined.
  - Ops event `{ ...base, type: 'road_changed', segmentIds: string[] }`; ui `site_changed.kind` adds `'road'`; sim command `{ cmd: 'roads_changed' }`.
  - Connector keys `road: [['roads'], ['routes'], ['fleet-setting']]`.

- [ ] **Step 1: failing tests**
  - `events.test.ts`: `simCommandSchema.parse({ cmd: 'roads_changed' })` ok; `opsEventSchema.parse({ type: 'road_changed', ts, actor: 'u', segmentIds: ['E-001'] })` ok.
  - `site-geo.test.ts`: every seeded segment has `source === 'site'` and `isActive === true`.
  - `fleets.test.ts`: `loadFleetWorld` returns `roads.edges.length === 21` and E01 `active === true`; every fleet route edge id exists in `roads.edges`.
  - `route.test.ts` (tablet stream): a broadcast `site_changed` kind `road` reaches the tablet, kind `geofence` broadcast still does not.
- [ ] **Step 2:** `make migrate` then the tests above fail where code is missing.
- [ ] **Step 3: implement.** Verify the migration both ways: `make migrate`, `pnpm exec dbmate rollback` (or the Makefile equivalent), `make migrate`, then `make seed` succeeds.
- [ ] **Step 4:** `pnpm --filter @fms/db test` and `pnpm --filter @fms/shared test` and the tablet stream test pass; `pnpm typecheck` green (worker and simulator compile with the new optional field).
- [ ] **Step 5:** commit `feat(db): custom roads migration, road_point table, road events`.

### Task 4: Roads module (draw, split, edit, delete) and graph cache

**Files:**
- Create: `apps/web/src/server/modules/roads/roads.schema.ts`, `roads.repository.ts`, `roads.service.ts`, `roads.controller.ts`, `roads.service.test.ts`
- Create: `apps/web/src/app/api/site/roads/route.ts` (GET, POST), `apps/web/src/app/api/site/roads/[id]/route.ts` (PATCH, DELETE), `apps/web/src/app/api/tablet/roads/route.ts` (GET)
- Modify: `apps/web/src/server/modules/routes/road-graph.ts` (`buildRoadGraph`, `resetRoadGraph`, pass `active`)
- Modify: `apps/web/src/server/modules/dispatch/dispatch.service.ts` (refuse inactive route, near line 164), `apps/web/src/server/modules/fleets/fleets.service.ts` (both `routeChanged` sites, lines 162 and 501), `apps/web/src/server/modules/demo/demo.service.ts` (repair seed routes before `restoreSeedFleets`)
- Modify: `apps/web/src/lib/i18n/en.ts`

**Interfaces:**
- Consumes: Task 1 `staPoints`; Task 2 `snapEndpoint`, `splitLineAt`, `splitEdgeRefs`, `repairEdgeRefs`, `EdgeInput.active`; Task 3 columns, events.
- Produces:
  - `buildRoadGraph(sql: Db | Tx): Promise<RoadGraph>` (all segments with `active`), `roadGraph()` = cached `buildRoadGraph(db())`, `resetRoadGraph(): void`.
  - `createRoadSchema`: `{ roadCode: /^[A-Z0-9][A-Z0-9-]{1,15}$/ (uppercased), roadName: string 1..60, kind: 'haul'|'rim'|'ramp'|'dump_ramp'|'access' default 'access', speedLimitKmh: int 5..80 default 20, widthM: int 4..60 default 15, twoWay: boolean default true, coordinates: [lon, lat][] 2..200 }`; `updateRoadSchema` = partial of `roadName, kind, speedLimitKmh, widthM, twoWay, isActive` (at least one key); `roadIdSchema` = `/^E[\w-]{1,10}$/`.
  - `roads.service`: `createRoad(input, actor): Promise<{ id: string; roadCode: string; fromNode: string; toNode: string; split: string[] }>`, `updateRoad(id, patch, actor): Promise<{ id: string }>`, `removeRoad(id, actor): Promise<{ id: string }>`, `roadsGeo(): Promise<{ segments: FeatureCollection; nodes: FeatureCollection; sta: FeatureCollection }>` (segment props: `id, road, road_name, kind, from_node, to_node, length_m, speed_limit_kmh, width_m, grade_pct, two_way, source, is_active, used, has_speed_sign: false`; STA props: `label, m, m100, source: 'auto' | 'manual', id?`).
  - private `splitSegment(tx, edgeId, atM, actor): Promise<{ nodeId: string; newEdgeId: string }>` and `announce(segmentIds, actor)` (publishOps `road_changed`, publishUi `site_changed { kind: 'road' }`, `sendSim({ cmd: 'roads_changed' })`, then `resetRoadGraph()`).
  - Error codes (status, Indonesian copy, all in `en.ts`): `ROAD_CODE_EXISTS` 409 "Kode jalan {0} sudah dipakai. Pakai kode lain."; `ROAD_TOO_SHORT` 400 "Jalan terlalu pendek (minimal 20 m). Tambah titik lebih jauh."; `ROAD_SAME_ANCHOR` 400 "Kedua ujung jalan menempel ke simpul atau ruas yang sama. Pindahkan salah satu ujung."; `ROAD_IN_FLEET` 409 "Ruas {0} dipakai rute fleet aktif {1}. Ubah fleet di Setting fleet dulu."; `ROAD_SITE` 409 "Jalan bawaan site tidak bisa dihapus. Nonaktifkan saja kalau tidak dipakai."; `ROAD_USED` 409 "Ruas ini sudah pernah dipakai rute, jadi disimpan sebagai riwayat. Nonaktifkan saja."; `ROUTE_ROAD_INACTIVE` 409 "Rute ini melewati ruas nonaktif {0}. Aktifkan ruasnya atau buat rute baru."

- [ ] **Step 1: failing service tests** (`roads.service.test.ts`, `withRollback` + `bindTx` + mocked `@/server/ops` exactly like `geofences.service.test.ts`):
  - `buat jalan dari simpul WS ke titik bebas`: start at WS node coordinate + 5 m, end 300 m away in an empty area; result `fromNode === 'WS'`, `toNode` matches `/^N-\d{3}$/`, `split` empty, segment `source === 'editor'`, first coordinate equals WS exactly; `publishOps` called with `type: 'road_changed'`, `sendSim` with `{ cmd: 'roads_changed' }`.
  - `buat jalan yang ujungnya di tengah E05 memecah ruas`: E05 `to_node` becomes the new node, new piece `E-001` from new node to `PU_TOP` with `road_code 'HR-01'`, `source 'site'`, lengths sum to the old length within 1 m; every route that had E05 now has `E05, E-001` (forward) in place, its `node_ids` contain the new node, `length_m` within 1 m of before, `ST_NumGeometries`-free LineString (`GeometryType = 'LINESTRING'`).
  - `STA tidak bergeser setelah pecah ruas`: `roadsGeo().sta` HR-01 auto labels and coordinates equal before/after the split (coordinates within 0,5 m).
  - `rute fleet bisa memakai ruas baru`: after drawing a road from LP01 to a free end, `routeBetween(await buildRoadGraph(sql), 'LP01', newEnd)` contains the new edge (Setting fleet uses the same `routeBetween`).
  - Rejections: duplicate code `HR-01` 409 `ROAD_CODE_EXISTS`; 10 m line 400 `ROAD_TOO_SHORT`; both ends on WS 400 `ROAD_SAME_ANCHOR`; `updateRoad('E01', { isActive: false })` 409 `ROAD_IN_FLEET` (F1 is active and uses E01; pick the edge from F1's route in the test, not a literal); `removeRoad('E18')` 409 `ROAD_SITE`; editor road used by a custom route then `removeRoad` 409 `ROAD_USED` but `updateRoad(id, { isActive: false })` ok.
  - `hapus jalan editor yang belum dipakai`: segment and its free end node gone, WS node kept.
  - `dispatch menolak rute lewat ruas nonaktif`: custom route over an editor road, deactivate the road, `createOrder({ kind: 'follow_route', routeId })` 409 `ROUTE_ROAD_INACTIVE`.
  - `demo reset setelah pecah ruas`: split E05, then `demo.service` reset runs without throwing and F1 routes are one LineString.
- [ ] **Step 2:** `pnpm --filter @fms/web exec vitest run src/server/modules/roads` fails (module missing).
- [ ] **Step 3: implement.**
  - Create flow (one `db().begin`): advisory lock; code unique check; `g = await buildRoadGraph(tx)`; snap both ends; same anchor check; for each `segment` snap call `splitSegment` (second end recomputes its snap after the first split, but Decision 4 already forbids same segment); replace first/last coordinate with the anchor; length check (`ST_Length(geom::geography)`); insert free-end nodes, the segment (`source 'editor'`, `length_m` from SQL, `grade_pct` null), audit `road_create`; after commit `announce([newId, ...split pieces])`.
  - `splitSegment`: `SELECT ... FOR UPDATE`; `splitLineAt` in domain; `UPDATE` old (geom A, `to_node`, `length_m`, `updated_at`); `INSERT` piece B copying attributes and `source`; move `road_point` rows with `offset_m > cut`; routes `WHERE edges @> ${tx.json([{ edge: id }])}`: `splitEdgeRefs`, then `g2 = await buildRoadGraph(tx)` once, `buildPath` -> coordinates (rounded 1e-7 like `routeBetween`), `node_ids = g2.nodeSequence(...)`, `length_m = round(lengthM, 1)`, `UPDATE route`.
  - Update: `activeFleetUsing(tx, id)` = active fleet whose haul/return route edges contain the id; checked when `isActive === false` or `twoWay === false`. Delete: `source` check, `usedByRoute` (any route), delete `road_point`, segment, orphan editor nodes.
  - Dispatch: build `roadGraph()` and refuse when any route edge has `active === false`. Fleets: `routeChanged ||= storedUsesInactive` (`repo.storedRoutes` edges vs graph). Demo: before `restoreSeedFleets`, map seed fleet routes through `repairEdgeRefs(await buildRoadGraph(q), ...)`.
  - Controllers: GET roads `requireAccess()` + `Cache-Control: no-store`; POST/PATCH/DELETE `requireAccess('site_editor')`; tablet GET `requireTablet()` and returns `segments` only.
- [ ] **Step 4:** tests pass; `curl` as dispatcher: `GET /api/site/roads` has 21 segments and STA points; safety `POST /api/site/roads` is 403.
- [ ] **Step 5:** commit `feat(site): custom roads with snap, segment split, and route rewrite`.

### Task 5: Manual STA points API

**Files:**
- Create: `apps/web/src/server/modules/roads/road-points.schema.ts`, `road-points.service.ts`, `road-points.test.ts`; repository functions go in `roads.repository.ts`
- Create: `apps/web/src/app/api/site/road-points/route.ts` (GET, POST), `apps/web/src/app/api/site/road-points/[id]/route.ts` (PATCH, DELETE)
- Modify: `roads.service.ts` (`roadsGeo` adds manual STA), `en.ts`

**Interfaces:**
- Consumes: Task 1 `chainOffsetAt`, `formatSta`; Task 4 `announce`.
- Produces: `createStaSchema` `{ lon, lat, label?: string 1..30 }`; `updateStaSchema` `{ label?: string 1..30, isActive?: boolean }`; `createSta(input, actor): Promise<{ id: string; segmentId: string; offsetM: number; label: string }>`; `updateSta(id, patch, actor)`; `removeSta(id, actor)` (hard delete, STA has no history); `listSta(): Promise<{ id, label, segmentId, road, offsetM, isActive, lon, lat }[]>`. Error `STA_NO_ROAD` 400 "Titik STA lebih dari 30 m dari jalan. Klik lebih dekat ke jalan." Only `kind = 'sta'` in S4 (S5 adds signs to the same endpoints).
- SQL snap: nearest active segment `ST_DWithin(geom::geography, pt::geography, 30)` ordered by distance; `offset_m = ST_LineLocatePoint(geom, pt) * length_m`; `geom = ST_LineInterpolatePoint(geom, fraction)`; `direction 'both'`.

- [ ] **Step 1: failing tests** (`withRollback`): point 8 m beside E02 creates `STA-0001`, `segmentId 'E02'`, default `label === formatSta(chainOffsetAt(...))` (e.g. starts with `STA 0+`), stored geom on the road (distance < 0,5 m); 60 m from any road 400 `STA_NO_ROAD`; custom label `'STA Pos Jaga'` kept; after splitting the host segment (Task 4 helper) the point moved to the new piece with the same geometry; `roadsGeo().sta` contains it with `source: 'manual'`; `publishUi` called with kind `road`.
- [ ] **Step 2:** `pnpm --filter @fms/web exec vitest run src/server/modules/roads/road-points.test.ts` fails.
- [ ] **Step 3:** implement (same access rules as Task 4; announce with `segmentIds: [segmentId]`).
- [ ] **Step 4:** tests pass.
- [ ] **Step 5:** commit `feat(site): manual STA points on roads`.

### Task 6: Worker and simulator reload roads from DB

**Files:**
- Modify: `packages/domain/src/interpreter.ts` (`roads` not readonly, `setRoads(roads: RoadSegmentGeo[])`)
- Modify: `apps/worker/src/context.ts` (filter `isActive` for `prepareRoads` and the locator; extract `buildLocator(segRows, nodeRows, geofenceRows)`; new `reloadRoads(sql, ctx)`), `apps/worker/src/processor.ts` (case `'road_changed'`, add to the reload event list near line 119), worker test mocks (`processor-materials.test.ts`, `sessions.test.ts` add `reloadRoads: vi.fn()`)
- Modify: `apps/simulator/src/world.ts` (graph from `fleetData.roads` when present; `setRoads(r: SimRoadData)`; `path`/`nodePt` use `world.graph`), `apps/simulator/src/main.ts` (`roads_changed` handled like `fleets_changed`), `apps/simulator/src/engine.ts` (`kmPoint` builds HR-01 with `chainRoad` over `world.graph.edges` where `road === 'HR-01'`; SCN-02 line 1772 uses `world.graph.shortestEdges('DT_IN', 'J3')` instead of literal E08)
- Test: `apps/worker/src/context.test.ts` (create if missing, else extend), `apps/simulator/src/engine.test.ts`, `apps/simulator/src/fleet-source.test.ts`

**Interfaces:**
- Consumes: Task 2 `repairEdgeRefs`, `EdgeInput.active`; Task 3 `SimRoadData`, `roads_changed`, `road_changed`.
- Produces: `reloadRoads(sql: Db, ctx: Ctx): Promise<void>` (reloads segments/nodes, `ctx.interpreter.setRoads(...)`, `ctx.locator = buildLocator(...)`, refills `ctx.nodes` in place, `rebuildDumpPoints(ctx)`). `World.setRoads(r: SimRoadData): void`: new `RoadGraph`; drops cached paths of routes whose edges changed (signature = JSON of the edge input) and all Dijkstra keys (`a>b`); routes in `world.routes` that no longer chain get `repairEdgeRefs` (unrepairable ones are dropped with a `log.warn` in main). `setFleetData(d)` calls `setRoads(d.roads)` first when `d.roads` is set.

- [ ] **Step 1: failing tests**
  - Worker: `reloadRoads` with a rolled back DB that has a new active editor segment: `ctx.interpreter.roadLimit(midpoint)` returns the new segment id; after deactivating it and reloading, `roadLimit` no longer returns it.
  - Simulator `engine.test.ts` `truk simulasi melewati ruas hasil pecah`: `files = fleetWorldFromFiles()`; `roads` = file graph edges/nodes with F1's first haul edge split at its middle into `<id>` + `E-001` (via `splitLineAt`), F1 haul/ret edges via `splitEdgeRefs`; `loadWorld(files)`, run until DT-101 is hauling, then `engine.applyFleetData({ ...files, roads })`; continue 2 h: some telemetry of a F1 truck lies within 10 m of the `E-001` midpoint, F1 gets >= 2 valid cycles from `interpreterFromWorld`, and max per-second position jump of DT-101 `< 30` m.
  - `world.setRoads` with the split graph and the original file routes: every `world.path(id)` builds, no `Edge ... tidak ada di graf`.
  - `fleet-source.test.ts`: DB source passes `roads` through unchanged.
- [ ] **Step 2:** run `pnpm --filter @fms/worker exec vitest run src/context.test.ts` and `pnpm --filter @fms/simulator exec vitest run src/engine.test.ts -t "ruas hasil pecah"`; they fail.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** tests pass; `make sim-check` still passes (file graph unchanged).
- [ ] **Step 5:** commit `feat(sim): worker and simulator reload the road graph from the database`.

### Task 7: Map source and STA layers on live map, tablet and site pages

**Files:**
- Modify: `apps/web/src/components/map/style.ts` (road layers filter `['!=', ['get', 'is_active'], false]`; new source `sta` empty; layers `sta-100` (minzoom 15.5, filter `m100` and `source == 'auto'`), `sta-50` (minzoom 17, filter not `m100` and auto), `sta-manual` (minzoom 15, filter `source == 'manual'`): circle `c['gf-waypoint']` radius 3 + text `label` size 10 offset right, halo `c.bg`; `LAYER_GROUPS.sta = ['sta-100', 'sta-50', 'sta-manual']`; layers placed after `km-text`)
- Modify: `apps/web/src/lib/queries.ts` (`useRoads()`), `apps/web/src/components/map/site-map.tsx` (prop `roads?: FeatureCollection | null`, `setData` on `roads`), `apps/web/src/components/live/live-view.tsx` (pass `useRoads().data?.segments`), `apps/web/src/components/tablet/tablet-app.tsx` (query `['tablet-roads']` on `/api/tablet/roads`, refetch on `site_changed` kind `road`), `tablet-main.tsx` + `tablet-map.tsx` (prop `roads`, `setData`)
- Modify: `apps/web/src/components/geofences/editor-map.tsx` (props `roads?: { segments; nodes; sta } | null`, `showSta: boolean`; `nodes` source from `roads.nodes` instead of `/map/road-nodes.geojson`; `KEEP` adds STA layer ids; inactive segments drawn dashed `ed-road-inactive` with `c['ink-3']`)
- Test: `e2e/site.spec.ts`

**Interfaces:**
- Consumes: Task 4 `GET /api/site/roads`, `/api/tablet/roads`.
- Produces: `useRoads()` with `queryKey ['roads']`, `staleTime 60_000`, returning `{ segments, nodes, sta }`.

- [ ] **Step 1: failing e2e** in `e2e/site.spec.ts` `STA tampil di zoom 17`: dispatcher on `/site`, `__fmsMap.jumpTo({ center: ROM coordinate, zoom: 17 })`, wait idle; `queryRenderedFeatures({ layers: ['sta-50'] })` non-empty and `sta-100` labels include `'STA 0+100'`; at zoom 16 `sta-50` rendered count is 0 and `sta-100` > 0; at zoom 15 both 0. (Expose `__fmsMap` on `/site` the same way as the editor if not already.)
- [ ] **Step 2:** `pnpm e2e e2e/site.spec.ts -g STA` fails.
- [ ] **Step 3:** implement; Peta Live and tablet still render roads (static first, API after fetch).
- [ ] **Step 4:** e2e passes; screenshot `/site` at zoom 17 on HR-01 and the tablet map; check against `docs/06-design-system.md` (labels readable, road not hidden by labels); fix before moving on.
- [ ] **Step 5:** commit `feat(map): roads from the database and STA layers`.

### Task 8: Editor tabs Jalan and Rambu & STA

**Files:**
- Create: `apps/web/src/components/geofences/road-panel.tsx` (`useRoadEditor()`, `RoadList`, `RoadPanel`: list grouped by road code, active switch, form, info in read mode), `apps/web/src/components/geofences/sta-panel.tsx` (`useStaEditor()`, `StaList`, `StaPanel`)
- Modify: `apps/web/src/components/geofences/editor-view.tsx` (`Tab = 'geofence' | 'road' | 'sta' | 'route'`, tabs "Geofence", "Jalan", "Rambu & STA", "Rute"; "STA" layer switch next to the legend, default on, also on `/site`), `editor-map.tsx` (`Tool` adds `'road'` and `'sta'`; road tool: click adds vertex, double click or Enter finishes, Esc cancels; snap preview ring at 25 m using `snapEndpoint` on a `RoadGraph` built client side from `roads`; sta tool: one click), `apps/web/src/lib/i18n/en.ts`
- Modify: `e2e/site.spec.ts`, `e2e/db.ts` (`purgeE2eRoads()`: delete `road_point` and segments with `road_code LIKE 'E2E%'` plus their orphan editor nodes)

**Interfaces:**
- Consumes: Task 4 POST/PATCH/DELETE `/api/site/roads`, Task 5 `/api/site/road-points`, Task 7 `useRoads()`; Task 2 `snapEndpoint` (client preview only, server decides).
- Produces: form fields "Kode jalan" (suggest next `JC-NN`), "Nama jalan", "Jenis" (Haul, Rim, Ramp, Ramp disposal, Akses; default Akses), "Batas speed (km/jam)", "Lebar (m)", "Dua arah"; read mode info: kode, nama, panjang (`fmtDistance`), batas speed, sumber (Site / Editor), status. Delete button only for `source === 'editor' && !used`. Map hint copy: "Klik untuk menambah titik jalan. Ujung menempel ke simpul atau ruas dalam 25 m. Klik dua kali atau Enter untuk selesai."; STA hint: "Klik di jalan untuk menaruh STA manual". Success toasts: "{0} disimpan, langsung dipakai worker dan simulator"; split note: "Ruas {0} dipecah di titik sambungan".

- [ ] **Step 1: failing e2e** (`e2e/site.spec.ts`, `test.afterAll(purgeE2eRoads)`):
  - `Jalan: gambar jalan menempel ke simpul`: dispatcher `/site/editor`, tab "Jalan", "Jalan baru", click the WS node position (projected via `__fmsMap.project`) then two points away from roads, double click; fill "Kode jalan" `E2E-01`, "Nama jalan" `Jalan Uji E2E`; Simpan; toast contains `disimpan`; list shows `E2E-01`; `querySourceFeatures('roads')` has a feature with `road === 'E2E-01'` and `from_node === 'WS'`; zoom 17 on it shows `STA 0+050` in `sta-50`; then delete it from the form (confirm) and it disappears.
  - `Rambu & STA: tambah STA manual`: tab "Rambu & STA", "Tambah STA", click on HR-01 near KM 1, label `STA Uji`, Simpan; `sta-manual` has `STA Uji`; delete it.
  - Access (extend existing safety test): `POST /api/site/roads` 403, `PATCH /api/site/roads/E01` 403, `POST /api/site/road-points` 403; `/site` as dispatcher has tabs "Jalan" and "Rambu & STA" without "Jalan baru" / "Tambah STA" buttons.
- [ ] **Step 2:** `pnpm e2e e2e/site.spec.ts -g "Jalan|STA"` fails.
- [ ] **Step 3:** implement. Mutations invalidate `['roads']`, `['routes']`; loading/empty/error states in both lists ("Belum ada STA manual. Tambah dengan tombol di atas.").
- [ ] **Step 4:** e2e passes; screenshot 1440x900 of tab Jalan while drawing (snap ring visible) and tab Rambu & STA; fix against `docs/06-design-system.md`.
- [ ] **Step 5:** commit `feat(site): draw roads and manual STA in the Site Editor`.

### Task 9: Docs and full check

**Files:** `docs/02-features.md` (A5 site editor: jalan custom, STA), `docs/04-architecture.md` (API list `/api/site/roads`, `/api/site/road-points`, `/api/tablet/roads`; ops `road_changed`; ui kind `road`; cmd:sim `roads_changed`; graph cache reset), `docs/05-data-model.md` (new columns, `road_point`, `fms_destination_box` active filter), `docs/06-design-system.md` (STA layer rules and zoom, inactive road style, tabs), `docs/07-simulator.md` (graph from DB, reload on `roads_changed`, file fallback, repair of file routes), `docs/09-deploy.md` (migration runs on `make up-prod`; `make seed`/`make seed-prod` wipe editor roads and manual STA), `docs/12-tes-manual-flow-v2.md` (items: draw road snapping to node, split HR-01 and check STA labels unchanged, Setting fleet uses the new road, truck drives it, deactivate used segment 409, tablet map shows the new road), `PROGRESS.md` (session note), spec status line in `docs/superpowers/specs/2026-11-12-site-editor-design.md`.

- [ ] **Step 1:** edit docs; `pnpm typecheck && pnpm lint && pnpm test` and `make sim-check` green.
- [ ] **Step 2:** commit `docs: custom roads and STA (S4)`; run `docs-sweep` with the changed file list, fix findings, commit.
