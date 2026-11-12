# Site Editor S5 Rambu online + notifikasi tablet + import DXF Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dispatcher places road signs (10 mining sign types) on roads in the Site Editor or imports them from a DXF file; a speed sign becomes the official limit for that stretch (worker overspeed, tablet limit number, simulated drivers), and the tablet shows a toast with a short tone about 200 m before each sign on the unit's route.

**Architecture:** Signs are `road_point` rows with `kind = 'sign'` (table from S4, no migration). A new web sub-module in `server/modules/roads/` writes them and reuses S4 `announce()` (ops `road_changed`, ui `site_changed { kind: 'road' }`, `cmd:sim roads_changed`), so worker, simulator and every map reload through paths that already exist. The speed rule is one pure function in `packages/domain` (`signLimit`) used by both the worker interpreter and the simulator speed profile. The tablet computes "sign ahead on my route" client side with pure helpers (`alongRoute`, `signsOnRoute`, `signsToAnnounce`). DXF is parsed on the server with `dxf-parser`; UTM to WGS84 goes through PostGIS `ST_Transform` (EPSG:32750 already used by `fms_destination_box`); the editor shows a preview overlay and the dispatcher confirms what to save.

**Tech Stack:** Next.js route handlers, `postgres` tagged SQL, PostGIS, Zod, TanStack Query, MapLibre GL v5, Zustand, Web Audio (`lib/sound.ts`), `dxf-parser` 1.1.2 (new, approved by Abel), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-12-site-editor-design.md` sections 2 (goal 6), 4.1 (layer switch Rambu, info panel), 8.1 to 8.4, 10 ("Rambu speed"), 11 step 5. Answers: `questions.md > Terbuka` Site Editor no. 1 (speed sign = official overspeed limit: yes) and no. 2 (`dxf-parser` ok, UTM 50S, Claude makes a sample DXF). S4 plan `docs/superpowers/plans/2026-11-12-site-editor-s4.md` for the code it builds on.

## Shell rules for whoever executes this plan (also put them in every subagent brief)

- Read files and search text with the Read/Grep/Glob tools, not `cat`/`grep` chains.
- One simple command per Bash call. No `$(...)`, backticks, `for`/`while` loops or `( )` subshells. Need several? Separate calls (parallel is fine).
- Change files with Edit/Write, never python/sed through heredocs.
- No `rm -rf`. Temporary folders: `mktemp -d` in the scratchpad.
- Never kill or restart the shared dev stack (`:3200`). Worker and simulator there may run pre-S5 code; tests must not depend on them (noted per test). Web hot reloads, so e2e against new web code is fine.
- Commits: conventional, English, no `Co-Authored-By` or any Claude attribution line.

## Global Constraints

- Layers: route handler -> controller -> service -> repository, module `apps/web/src/server/modules/roads/`. SQL tagged template, parameterized, no ORM.
- No migration needed: `road_point` (S4) already has `kind 'sign'`, `sign_type`, `speed_limit_kmh`, `direction`, `label`, `source ('editor','dxf')`, `props`, and CHECKs `sign_type <> 'speed_limit' OR speed_limit_kmh IS NOT NULL`, `(kind = 'sta') = (sign_type IS NULL)`. Never edit an old migration.
- `sign_type` values exactly: `speed_limit`, `uphill`, `downhill`, `sharp_curve`, `intersection`, `stop`, `equipment_area`, `dust`, `no_overtaking`, `text` (spec 8.1). Defined once as `SIGN_TYPES` in `packages/shared/src/domain-enums.ts`.
- Sign snap: nearest active segment within 30 m (`repo.nearestSegment`, same as STA). Sign ID `RS-0001` under the S4 advisory lock (`repo.lockIds`).
- Access: every GET (signs inside `GET /api/site/roads`) any logged-in session; POST/PATCH/DELETE and DXF preview/import need `site_editor` (others 403). Tablet reads through `/api/tablet/roads` (`requireTablet`).
- Channels/events only from `packages/shared`; S5 adds no new event (reuses `road_changed`, `site_changed` kind `road`, `roads_changed`).
- Simulator only sends raw telemetry; it reads signs read-only through `loadFleetWorld`.
- Copy through `tr()` + `apps/web/src/lib/i18n/en.ts`; color tokens only (`sign-face`, `sign-rim`, `sign-ink`, `st-breakdown`, `info`, existing); no hex in components; no em/en dash; loading, empty and error states; no `backdrop-blur` over the map; numbers with `tabular-nums` and domain format helpers.
- Tablet toast: about 200 m before the sign, only signs on the unit's current route in its travel direction, once per sign per trip, with a short tone (`play('sign')`).
- DXF upload max 5 MB, parsed on the server, default EPSG:32750, preview before save, only rows with status `ok` can be saved, `source = 'dxf'`, batch ID in `props`.

## Decisions (spec left open or caller asked to decide; Abel can reverse)

1. **Speed sign scope**: a `speed_limit` sign applies from its point to the end of its segment, in its direction (`forward` = travelling from `from_node` to `to_node`, `reverse` = opposite, `both` = both ways, each starting at the sign). A later speed sign passed on the same segment wins. It never crosses a junction (spec 8.2). This is the caller's "until next speed sign or road end", with road end = segment end.
2. **Combining limits**: road limit = the applicable sign's `speed_limit_kmh`, else the segment `speed_limit_kmh`. The sign **replaces** the segment value (a posted 40 on a 30 segment means 40, spec 8.2 says "kalau tidak ada pakai speed_limit_kmh ruas"). Final limit = min(road limit, geofence `speedLimitKmh` zone limit), exactly as `TelemetryInterpreter.process` does today. No separate "default limit" exists: off-road without zone = no limit.
3. **Travel direction in the worker** comes from telemetry `headingDeg` compared with the bearing of the nearest segment piece (|diff| <= 90 = forward). No per-unit state.
4. **Sign `props.bearing`** for the tablet: server computes travel bearing at the sign (`ST_Azimuth` of the segment around the point, +180 for `reverse`, null for `both`). Tablet treats a sign as on-route when it is <= 15 m from the route line and (bearing null or |route bearing - sign bearing| <= 60).
5. **Tablet gate**: no toast when the unit is more than 100 m from its route line (parked far away); toast when `0 < signAtM - unitAtM <= 200`; "once per trip" = announced set is cleared whenever the route key changes (`order-<orderId>` or `<fleetId>-haul|ret`, flips with load state). Toast copy uses the real distance rounded to 10 m ("Rambu 190 m: Tikungan tajam", "Batas 20 km/jam dalam 190 m"), since a sign first seen at 120 m would make a fixed "200 m" wrong.
6. **No new endpoints for reading**: signs ride in the existing `GET /api/site/roads` (new key `signs`) and `GET /api/tablet/roads` (now `{ segments, signs }`), both already refetched on `site_changed` kind `road`. Spec 8.3 named `/api/tablet/road-points`; same behavior, one fetch less.
7. **Write endpoints** live at `/api/site/road-signs` (and `/[id]`, `/import/preview`, `/import`) instead of extending `/api/site/road-points` (S4 STA, untouched). The DXF import can also create STA from `POINT` (spec 8.4).
8. **Direction choice in the form**: options "Dua arah" (default), "Searah ruas ({from} ke {to})", "Berlawanan ({to} ke {from})" with node names, because "searah ruas" alone means nothing to a dispatcher without arrows. Spec said default "searah ruas"; changed because the default must be safe without knowing segment orientation.
9. **Sign delete is a hard delete** (like STA). Overspeed history keeps `zone_ref = 'RS-xxxx'` as plain text and its `location_label`; nothing joins on it.
10. **Icons**: `speed_limit` keeps the existing round `sign` image with the number. `stop` = red octagon with "STOP". Other types = one diamond warning image per type drawn by `makeRoadSign(colors, type)` in `icons.ts` with a canvas glyph: uphill `▲`, downhill `▼`, sharp_curve `↱`, intersection `+`, equipment_area `EX`, dust `≋`, no_overtaking `⇉`, text `i`. Canvas text uses browser fonts, so no map glyph range problem. Map label under the icon only for `text` (its `label`).
11. **DXF coordinates**: PostGIS `ST_Transform(ST_SetSRID(ST_MakePoint(x, y), epsg), 4326)`, no proj4 and no hand-written UTM formula (spec 8.4; SRID 32750 is proven present by `fms_destination_box`). Allowed EPSG in the dialog: 32750 (default, UTM 50S), 32749, 32650, 32651. Drawing units assumed metres (`$INSUNITS` ignored, noted in code as shortcut).
12. **DXF entities**: `INSERT` = sign candidate (block name mapped to `sign_type`, guessed from keywords, editable per block in the preview, or "Lewati"); nearest `TEXT`/`MTEXT` within 10 m = label, and for `speed_limit` its first integer 5..80 = limit; `POINT` = manual STA (label = nearest text or formatted chainage). `LINE`/`LWPOLYLINE`/`POLYLINE` and everything else are counted as skipped and not imported (roads are drawn in the editor since S4). Imported signs get `direction 'both'`. Max 500 candidate rows per file.
13. **Mapping memory**: the guess first looks at earlier DXF rows (`SELECT DISTINCT ON (props->>'block') props->>'block', sign_type FROM road_point WHERE source = 'dxf'`), then keywords.
14. **Sample DXF** (`data/site/sample-import.dxf`) is a committed fixture made by `scripts/make-sample-dxf.ts`, which reads the static `data/site/road-network.geojson` and converts WGS84 to UTM with PostGIS on the dev DB. Content in Task 10.

## Review Focus

- Truck reversing on a one-direction speed segment (heading opposite to the sign direction): the sign must not apply. Test in Task 3 (`rambu searah tidak berlaku untuk arah balik`).
- Sign on a segment that is later split (S4 `splitSegment` moves `road_point` rows past the cut): the sign keeps its position and limit on the new piece. Test in Task 5 (`rambu ikut pindah saat ruas dipecah`).
- Wrong coordinate system in the DXF (file is WGS84 degrees or another UTM zone): preview must say so instead of silently snapping nothing. Test in Task 11 (`EPSG salah: semua baris di luar site`).
- Tablet toast spam: the same sign must not toast again within one trip even if position jitters around 200 m, and must toast again on the next trip. Test in Task 2 (`signsToAnnounce` cases).
- Speed sign flood of overspeed (spec anti-goal): a 20 km/h sign on a haul edge must not produce a burst of overspeed in simulation. Test in Task 4 (`rambu 20 km/jam tanpa banjir overspeed`).

---

### Task 1: Speed sign rule and edge position in domain

**Files:**
- Create: `packages/domain/src/road-signs.ts`, `packages/domain/src/road-signs.test.ts`
- Modify: `packages/domain/src/graph.ts` (add `edgeAt`), `packages/domain/src/graph.test.ts`, `packages/domain/src/index.ts`

**Interfaces:**
- Produces:
  - `type SignDirection = 'forward' | 'reverse' | 'both'`
  - `type SpeedSign = { id: string; segmentId: string; offsetM: number; direction: SignDirection; kmh: number }`
  - `signLimit(signs: readonly SpeedSign[], segmentId: string, offsetM: number, dir: 'forward' | 'reverse'): SpeedSign | null`: forward picks the sign with the largest `offsetM <= offsetM` among `forward|both`; reverse picks the smallest `offsetM >= offsetM` among `reverse|both`; null when none (Decision 1).
  - `signsBySegment(signs: readonly SpeedSign[]): Map<string, SpeedSign[]>` (lookup helper for hot loops).
  - `edgeAt(g: RoadGraph, path: Path, d: number): { edgeId: string; dir: 'forward' | 'reverse'; offsetM: number } | null`: walks `path.edges` summing `g.edges.get(id).lengthM`; `offsetM` measured from the edge's `from_node` (so `reverse` gives `lengthM - (d - edgeStart)`); null for paths without edges (`straightPath`) or unknown edge.

- [ ] **Step 1: failing tests**
  - `road-signs.test.ts`: signs on `E05`: `A {offsetM 100, forward, 20}`, `B {300, forward, 40}`, `C {200, reverse, 15}`, `D {50, both, 25}`.
    - forward: at 99 `'D'`, at 150 `'A'`, at 350 `'B'`, at 40 `null`.
    - reverse (candidates C at 200, D at 50, smallest `offsetM >= position`): at 250 `null`, at 180 `'C'`, at 10 `'D'`.
    - `rambu searah tidak berlaku untuk arah balik`: only `A` present, reverse at 150 gives `null`.
    - other segment id gives `null`.
  - `graph.test.ts` `edgeAt`: graph from `data/site/road-network.geojson`; path `buildPath('t', [{E04, forward}, {E05, reverse}], ...)`; `edgeAt(g, p, 10)` is `{ edgeId: 'E04', dir: 'forward', offsetM: 10 }` (within 0,01); `edgeAt(g, p, lenE04 + 10)` is `E05`, `reverse`, `offsetM` within 0,01 of `lenE05 - 10`; `edgeAt` on `straightPath` result is `null`.
- [ ] **Step 2:** `pnpm --filter @fms/domain exec vitest run src/road-signs.test.ts src/graph.test.ts` fails (missing exports).
- [ ] **Step 3:** implement; export from `index.ts`.
- [ ] **Step 4:** tests pass.
- [ ] **Step 5:** commit `feat(domain): speed sign rule and edge position on a path`.

### Task 2: Position along a route and sign announce helpers

**Files:**
- Create: `packages/domain/src/along.ts`, `packages/domain/src/along.test.ts`
- Modify: `packages/domain/src/index.ts`

**Interfaces:**
- Produces:
  - `alongRoute(coords: readonly [number, number][], lon: number, lat: number, proj?: LocalProjection): { atM: number; offM: number; bearingDeg: number } | null` (nearest piece by perpendicular distance via `LocalProjection(SITE_ORIGIN)` default; `atM` cumulative to the projected point; `bearingDeg` = `headingDeg` of that piece; null for < 2 coords). Spec 9 reuses it in S6.
  - `type RouteSignInput = { id: string; lon: number; lat: number; bearing: number | null }`
  - `signsOnRoute(coords, signs: readonly RouteSignInput[], maxOffM = 15, maxBearingDiff = 60): { id: string; atM: number }[]` sorted by `atM` (Decision 4).
  - `signsToAnnounce(route: readonly { id: string; atM: number }[], unitAtM: number, announced: ReadonlySet<string>, windowM = 200): { id: string; distM: number }[]` (`0 < atM - unitAtM <= windowM`, not in `announced`).
- [ ] **Step 1: failing tests** on a straight 1 km east-west line built with `LocalProjection(SITE_ORIGIN).toLonLat`:
  - `alongRoute` of a point 300 m along and 12 m north: `atM` within 0,5 of 300, `offM` within 0,5 of 12, `bearingDeg` within 1 of 90; a point before the start clamps `atM` to 0.
  - `signsOnRoute`: sign at 500 m on line, bearing 90 kept; same with bearing 270 dropped; bearing null kept; sign 25 m off the line dropped; result sorted.
  - `signsToAnnounce`: route signs at 400 and 900; unit at 250 gives `[{ id: 400-sign, distM: 150 }]`; unit at 450 gives `[]` (passed); announced set containing it gives `[]`; unit at 199 with sign at 400 gives `[]` (201 m); exactly 200 gives the sign.
- [ ] **Step 2:** `pnpm --filter @fms/domain exec vitest run src/along.test.ts` fails.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** tests pass.
- [ ] **Step 5:** commit `feat(domain): position along a route and sign announce helpers`.

### Task 3: Shared sign types, DB loader, interpreter and worker apply speed signs

**Files:**
- Modify: `packages/shared/src/domain-enums.ts` (`SIGN_TYPES`, `SignType`)
- Modify: `packages/db/src/repo/site-geo.ts` (`loadSpeedSigns`), `packages/db/src/repo/site-geo.test.ts`
- Modify: `packages/shared/src/fleet-world.ts` (`SimRoadData.signs?: SpeedSign-shaped[]`), `packages/db/src/repo/fleets.ts` (`loadFleetWorld` fills `roads.signs`), `packages/db/src/repo/fleets.test.ts`
- Modify: `packages/domain/src/interpreter.ts` (`setSpeedSigns`, `roadLimit(p, headingDeg?)`), `packages/domain/src/interpreter.test.ts`
- Modify: `apps/worker/src/context.ts` (initial build and `reloadRoads` load signs), `apps/worker/src/context.test.ts`

**Interfaces:**
- Produces:
  - `SIGN_TYPES = ['speed_limit','uphill','downhill','sharp_curve','intersection','stop','equipment_area','dust','no_overtaking','text'] as const`, `type SignType = (typeof SIGN_TYPES)[number]`.
  - `loadSpeedSigns(sql: Db | DbTx): Promise<SpeedSign[]>`: `road_point` with `kind = 'sign' AND sign_type = 'speed_limit' AND is_active`, joined to an active segment; `offsetM` = `offset_m` (shortcut comment: DB offset uses geography length, domain uses local projection, < 0,1% apart at site scale).
  - `SimRoadData.signs?: { id: string; segmentId: string; offsetM: number; direction: 'forward'|'reverse'|'both'; kmh: number }[]` (structurally `SpeedSign[]`; shared stays free of domain imports).
  - `TelemetryInterpreter.setSpeedSigns(signs: readonly SpeedSign[]): void` (stores `signsBySegment`), `roadLimit(p: XY, headingDeg?: number): { kmh: number; ref: string } | null` returns the sign (`ref` = sign id) when `signLimit` matches, else the segment; `process()` passes `t.headingDeg`. Without heading: segment limit only.
- [ ] **Step 1: failing tests**
  - `site-geo.test.ts` (`withRollback`): insert a `speed_limit` sign on E02 and a `stop` sign; `loadSpeedSigns` returns only the speed one with its `kmh`; deactivated sign or deactivated E02 gives none.
  - `fleets.test.ts`: `loadFleetWorld` returns `roads.signs` (empty array on seed DB; contains the inserted sign inside `withRollback`).
  - `interpreter.test.ts` (roads from the file via `prepareRoads`): sign `RS-T1 {E02, offset 50% of E02, forward, 15}`; truck sample at 75% of E02 with heading along E02 gives `limitKmh 15`, `limitRef 'RS-T1'`; at 25% gives the E02 segment limit; at 75% with heading +180 gives the segment limit (`rambu searah tidak berlaku untuk arah balik`); inside a speed zone of 10 km/h at 75% gives 10 (zone stricter); sign 40 on a 30 segment gives 40 (Decision 2); a run at 25 km/h for 30 s past the 15 sign produces an overspeed event with `zoneRef 'RS-T1'`.
  - `context.test.ts`: after inserting a speed sign in a rolled back DB and `reloadRoads`, `ctx.interpreter.roadLimit(xy, heading)` returns the sign ref.
- [ ] **Step 2:** `pnpm --filter @fms/domain exec vitest run src/interpreter.test.ts`, `pnpm --filter @fms/db exec vitest run src/repo/site-geo.test.ts src/repo/fleets.test.ts`, `pnpm --filter @fms/worker exec vitest run src/context.test.ts` fail.
- [ ] **Step 3:** implement. In `roadLimit` keep the nearest-piece loop, also track piece index and projected distance to get `offsetM` (cumulative piece lengths + projection) and the piece bearing.
- [ ] **Step 4:** tests pass; `pnpm --filter @fms/domain test` and `pnpm --filter @fms/worker test` green.
- [ ] **Step 5:** commit `feat(worker): speed signs set the overspeed limit on their stretch`.

### Task 4: Simulator drivers respect speed signs

**Files:**
- Modify: `apps/simulator/src/world.ts` (`World.speedSigns: SpeedSign[]`, filled in `setRoads` from `r.signs ?? []`), `apps/simulator/src/engine.ts` (`limitProfile` uses `edgeAt` + `signLimit`; `applyFleetData` calls `invalidateLimits()` when `d.roads` is set), `apps/simulator/src/interpreter-factory.ts` (`setSpeedSigns(world.speedSigns)`)
- Test: `apps/simulator/src/engine.test.ts`

**Interfaces:**
- Consumes: Task 1 `edgeAt`, `signLimit`, `signsBySegment`; Task 3 `SimRoadData.signs`, `setSpeedSigns`.
- Produces: `World.speedSigns`. In `limitProfile` the per-point value becomes `min(signKmh ?? at.seg.speedLimitKmh, zone)`.
- [ ] **Step 1: failing test** `rambu 20 km/jam tanpa banjir overspeed`: `files = fleetWorldFromFiles()`; roads = file graph edges/nodes (pattern from the S4 test "ruas hasil pecah") plus `signs: [{ id: 'RS-T1', segmentId: <F1 first haul edge>, offsetM: 0, direction: <its dir in the haul route>, kmh: 20 }]`; `loadWorld({ ...files, roads })`; run 2 h; with `interpreterFromWorld`: overspeed events whose `zoneRef === 'RS-T1'` <= 2, F1 still gets >= 2 valid cycles, and at least one F1 truck telemetry sample on that edge has `speedKmh <= 21` while the same edge without the sign (control run, same seed) has samples above 21.
- [ ] **Step 2:** `pnpm --filter @fms/simulator exec vitest run src/engine.test.ts -t "rambu 20"` fails.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** test passes; `make sim-check` unchanged (file world has no signs).
- [ ] **Step 5:** commit `feat(sim): simulated drivers respect speed signs`.

### Task 5: Signs API (create, edit, delete) and signs in the roads response

**Files:**
- Create: `apps/web/src/server/modules/roads/road-signs.schema.ts`, `road-signs.service.ts`, `road-signs.test.ts`
- Create: `apps/web/src/app/api/site/road-signs/route.ts` (POST), `apps/web/src/app/api/site/road-signs/[id]/route.ts` (PATCH, DELETE)
- Modify: `roads.repository.ts` (`nextSignId`, `insertSign`, `listSigns`, `signSegment`, `updateSign`, `deleteSign`; `insertSta` gains optional `source` and `props`), `roads.controller.ts` (sign controllers; tablet list returns `{ segments, signs }`), `roads.service.ts` (`roadsGeo` adds `signs`, real `has_speed_sign`), `apps/web/src/lib/i18n/en.ts`

**Interfaces:**
- Consumes: Task 3 `SIGN_TYPES`; S4 `announce`, `nearestSegment`, `lockIds`, `nextId`.
- Produces:
  - `createSignSchema = { lon (116.81..116.89), lat (-0.65..-0.59), signType: enum SIGN_TYPES, speedLimitKmh?: int 5..80, label?: trimmed 1..40, direction: 'forward'|'reverse'|'both' default 'both' }` refined: `speed_limit` needs `speedLimitKmh`; `text` needs `label`; other types drop `speedLimitKmh`. `updateSignSchema` = partial of `signType, speedLimitKmh, label, direction, isActive` (at least one key, same refinements against the merged row in the service). `signIdSchema = /^RS-\d{4}$/`.
  - `createSign(input, actor): Promise<{ id: string; segmentId: string; offsetM: number }>`, `updateSign(id, patch, actor): Promise<{ id: string }>`, `removeSign(id, actor): Promise<{ id: string }>`; all call `announce([segmentId], actor)` after commit; audit actions `road_sign_create|update|delete`.
  - `roadsGeo()` adds `signs: FeatureCollection<Point, SignProps>`; `SignProps = { id, sign_type, speed_limit_kmh: number | null, label: string | null, direction, bearing: number | null, segment_id, road, from_node, to_node, source: 'editor' | 'dxf', is_active }` (active only; `bearing` per Decision 4 computed in `listSigns` SQL). Segment `has_speed_sign` = segment has an active `speed_limit` sign.
  - Errors (Indonesian + `en.ts`): `SIGN_NO_ROAD` 400 "Rambu lebih dari 30 m dari jalan. Klik lebih dekat ke jalan."; `SIGN_LIMIT_REQUIRED` 400 "Rambu batas speed butuh angka batas (5 sampai 80 km/jam)."; `SIGN_TEXT_REQUIRED` 400 "Rambu teks bebas butuh isi teks."
- [ ] **Step 1: failing tests** (`withRollback` + `bindTx` + mocked `@/server/ops`, like `road-points.test.ts`):
  - sign `sharp_curve` 8 m beside E03 gives `RS-0001`, `segmentId 'E03'`, stored point on the road (< 0,5 m), `direction 'both'`; `publishOps` called with `road_changed`.
  - `speed_limit` without limit 400 `SIGN_LIMIT_REQUIRED`; `text` without label 400 `SIGN_TEXT_REQUIRED`; 60 m off-road 400 `SIGN_NO_ROAD`.
  - `roadsGeo().signs` contains it; `speed_limit` 25 forward on E02 sets E02 `has_speed_sign true`, E03 false; `bearing` of the forward sign within 5 degrees of E02 bearing at that point, reverse sign +180, both null.
  - `updateSign` to `speed_limit` without limit 400; `isActive false` removes it from `roadsGeo().signs`; `removeSign` deletes the row; unknown id 404.
  - `rambu ikut pindah saat ruas dipecah`: sign at 80% of E05, then S4 `createRoad` ending in the middle of E05 (split): the sign now has `segmentId` of the new piece, same geometry, and `loadSpeedSigns` returns it with the new segment.
- [ ] **Step 2:** `pnpm --filter @fms/web exec vitest run src/server/modules/roads/road-signs.test.ts` fails.
- [ ] **Step 3:** implement; controllers `requireAccess('site_editor')`.
- [ ] **Step 4:** tests pass; `pnpm --filter @fms/web exec vitest run src/server/modules/roads` all green.
- [ ] **Step 5:** commit `feat(site): road signs API, signs in the roads response`.

### Task 6: Sign layers on every map

**Files:**
- Modify: `apps/web/src/components/map/icons.ts` (`makeRoadSign`, `MAKERS` entries `sign-<type>` for the 9 non-speed types), `apps/web/src/components/map/style.ts` (source `signs` empty; layers `rp-sign` (symbol, minzoom 14.5, `icon-image` = `sign` for `speed_limit` else `sign-<type>`, `text-field` = limit for speed, `icon-allow-overlap true`) and `rp-sign-label` (minzoom 16, `text` type only, label below); `LAYER_GROUPS.signs = ['rp-sign', 'rp-sign-label']`; `road-sign` filter adds `['!=', ['get', 'has_speed_sign'], true]`), `apps/web/src/components/map/site-map.tsx` (`setData` on `signs` from `roads.signs`), `apps/web/src/components/geofences/editor-map.tsx` (same + keep layers), `apps/web/src/components/tablet/tablet-app.tsx` + `tablet-main.tsx` + `tablet-map.tsx` (tablet roads query type `{ segments, signs }`, pass `signs`, `setData`)
- Modify: `apps/web/src/components/geofences/editor-view.tsx` (switch "Rambu tampil" / "Rambu disembunyikan" next to the STA switch, default on, on `/site` too), `en.ts`
- Test: `e2e/site.spec.ts`, `e2e/db.ts`

**Interfaces:**
- Consumes: Task 5 `roadsGeo().signs`, tablet `{ segments, signs }`.
- Produces: map source `signs`, layer ids `rp-sign`, `rp-sign-label`.
- [ ] **Step 1: failing e2e** `test.describe('Rambu')` with `beforeAll`/`afterAll` `purgeE2eRoads` (extend its `road_point` delete with `OR label LIKE 'E2E%'`):
  - `Rambu tampil di Site Monitoring`: create via API as dispatcher `POST /api/site/road-signs` `{ signType: 'sharp_curve', label: 'E2E tikungan', lon, lat }` at the KM 1 HR-01 point used by the S4 STA test; open `/site`, `jumpTo` zoom 17 there; `queryRenderedFeatures({ layers: ['rp-sign'] })` has `label === 'E2E tikungan'`; click "Rambu tampil" hides it (count 0).
  - `Rambu batas speed menyembunyikan rambu otomatis ruas`: create `speed_limit` 80 (80 so no live truck can overspeed, label `E2E batas`) on E02; `querySourceFeatures('roads')` E02 `has_speed_sign === true`.
  - Uses only web code (worker/simulator may be old: not checked here).
- [ ] **Step 2:** `pnpm e2e e2e/site.spec.ts -g Rambu` fails.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** e2e passes; screenshot `/site` zoom 17 on HR-01 with several types (dark and light theme) and the tablet map; check icons readable, not hiding the road, against `docs/06-design-system.md`; fix before moving on.
- [ ] **Step 5:** commit `feat(map): road sign layers on site, live and tablet maps`.

### Task 7: Sign editor in tab Rambu & STA

**Files:**
- Create: `apps/web/src/components/geofences/sign-panel.tsx` (`useSignEditor()`, `SignList`, `SignPanel`)
- Modify: `apps/web/src/components/geofences/labels.ts` (`SIGN_LABEL` via `localized`), `editor-view.tsx` (tab `sta` renders `SignList` above `StaList`; button "Tambah rambu" next to "Tambah STA"; map click on `rp-sign` selects; read-only on `/site` shows info: jenis, batas, teks, arah, jalan, sumber), `editor-map.tsx` (`Tool` adds `'sign'`: one click places a preview point snapped client side for display only), `en.ts`
- Test: `e2e/site.spec.ts`

**Interfaces:**
- Consumes: Task 5 endpoints; `useRoads()` (`['roads']`) for list and node names.
- Produces: form labels "Jenis rambu", "Batas speed (km/jam)" (only `speed_limit`), "Teks" (required for `text`, optional otherwise), "Arah" with options per Decision 8. Labels per type: Batas speed, Tanjakan, Turunan, Tikungan tajam, Simpang, Stop, Area kerja alat, Debu / jarak pandang, Larangan menyalip, Teks bebas (EN: Speed limit, Uphill, Downhill, Sharp curve, Intersection, Stop, Equipment area, Dust / low visibility, No overtaking, Custom text). Hint "Klik di jalan untuk menaruh rambu. Titik menempel ke jalan dalam 30 m." Toast "{0} disimpan, langsung dipakai worker dan tablet". Delete button "Hapus rambu" with confirm. List empty state "Belum ada rambu. Tambah dengan tombol di atas."; list grouped by road code, item text `{type label} {limit or label}`.
- [ ] **Step 1: failing e2e** (inside `describe('Rambu')`):
  - `Rambu: tambah, ubah, hapus`: dispatcher `/site/editor`, tab "Rambu & STA", "Tambah rambu", click 5 m beside HR-01 at KM 1 (`screenAt` helper), Jenis "Batas speed", limit `80`, Teks `E2E batas 80`, Simpan; toast `disimpan`; list item `/Batas speed 80/` visible; `rp-sign` rendered has it; open it, change limit to `70`, Simpan; list shows 70; Hapus rambu (confirm) and it is gone.
  - Access: as `safety` `POST /api/site/road-signs` 403, `PATCH /api/site/road-signs/RS-0001` 403; `/site` as dispatcher shows the sign list without "Tambah rambu".
- [ ] **Step 2:** `pnpm e2e e2e/site.spec.ts -g "Rambu:"` fails.
- [ ] **Step 3:** implement; mutations invalidate `['roads']`; loading/empty/error states.
- [ ] **Step 4:** e2e passes; screenshot 1440x900 of the tab with the form open; fix against `docs/06-design-system.md`.
- [ ] **Step 5:** commit `feat(site): place and edit road signs in the Site Editor`.

### Task 8: Tablet toast and tone 200 m before a sign

**Files:**
- Modify: `apps/web/src/lib/sound.ts` (`SoundKind` adds `'sign'`: `tone(784, 0, 0.12, 0.1, 'triangle')` + `tone(1046, 0.14, 0.14, 0.1, 'triangle')`)
- Modify: `apps/web/src/components/tablet/toasts.ts` (`TabletToastKind` adds `'sign'`), `tablet-toaster.tsx` (`metaFor` case `sign`: icon `TriangleAlert`, label "Rambu", stripe `bg-st-delay`, chip `bg-st-delay text-bg`; `DETAIL_LABEL` adds `sign`, `distance`, `road`), `apps/web/src/components/tablet/tablet-main.tsx` (hook `useSignAlerts({ route, routeKey, me, signs })`), `en.ts`
- Create: `apps/web/src/components/tablet/sign-alerts.ts` (hook + pure `signToastFor(sign: SignProps, distM: number): { title: string; body?: string }`), `sign-alerts.test.ts`
- Test: `e2e/tablet-signs.spec.ts`

**Interfaces:**
- Consumes: Task 2 `alongRoute`, `signsOnRoute`, `signsToAnnounce`; Task 5/6 tablet `signs`.
- Produces: toast `{ id: 'sign-<signId>-<routeKey>', kind: 'sign', title, detail: { sign: <type label>, distance: '<n> m', road } }`. Titles: speed "Batas {0} km/jam dalam {1} m"; text "Rambu {0} m: {1}" with the label; others "Rambu {0} m: {1}" with the type label. `useSignAlerts` memoizes `signsOnRoute` per (route, signs), keeps `announced` in a ref cleared when `routeKey` changes, skips when `alongRoute(...).offM > 100` (Decision 5), pushes toasts and calls `play('sign')` once per batch.
- [ ] **Step 1: failing tests**
  - `sign-alerts.test.ts`: `signToastFor` for `speed_limit` 20 at 190 m gives "Batas 20 km/jam dalam 190 m"; `sharp_curve` gives "Rambu 190 m: Tikungan tajam"; `text` with label "Awas longsor" gives "Rambu 190 m: Awas longsor"; distance rounds to 10 m.
  - `e2e/tablet-signs.spec.ts` `toast rambu di depan rute`: `startTabletShift(page, 'DT-103')`, `waitTabletMain`; read `tabletState`: route = `orderRoute?.geom ?? (live.ld ? fleet.haul : fleet.ret)`; compute `alongRoute` with the domain import (`../packages/domain/src/along`); `expect(offM).toBeLessThan(100)` with message "DT-103 jauh dari rutenya, tes butuh unit di rute"; point at `atM + 120` along the route (interpolate in the test); as dispatcher in a second context `POST /api/site/road-signs` `{ signType: 'sharp_curve', label: 'E2E tikungan', direction: 'both', lon, lat }`; the tablet shows a toast matching `/Rambu \d+ m: E2E tikungan/` within 15 s (arrives through `site_changed` road refetch, web only; old worker/simulator do not matter). `afterAll`: `releaseTablet`, `purgeE2eRoads`.
- [ ] **Step 2:** `pnpm --filter @fms/web exec vitest run src/components/tablet/sign-alerts.test.ts` and `pnpm e2e e2e/tablet-signs.spec.ts` fail.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** both pass; `pnpm e2e e2e/shift-end.spec.ts` still passes (toasts unchanged elsewhere); screenshot the tablet with the toast at 1280x800 and 393x852, day and night.
- [ ] **Step 5:** commit `feat(tablet): toast and tone 200 m before a road sign`.

### Task 9: DXF parsing module and dependency

**Files:**
- Modify: `apps/web/package.json` (`pnpm --filter @fms/web add dxf-parser@1.1.2`)
- Create: `apps/web/src/server/modules/roads/dxf-import.ts`, `dxf-import.test.ts`, `apps/web/src/server/modules/roads/__fixtures__/mini.dxf` (hand-written minimal DXF: 2 `INSERT`, 1 `TEXT`, 1 `MTEXT`, 1 `POINT`, 1 `LWPOLYLINE`)

**Interfaces:**
- Produces:
  - `type DxfCandidate = { kind: 'sign' | 'sta'; block: string | null; x: number; y: number; text: string | null }`
  - `parseDxf(text: string): { candidates: DxfCandidate[]; skipped: number }`: `INSERT` -> `sign` with `block = name`; `POINT` -> `sta`; nearest `TEXT`/`MTEXT` (MTEXT formatting codes like `\P` and `{\f...;}` stripped) within 10 m -> `text`; other entities counted in `skipped`. Throws `AppError(400, 'DXF_INVALID', "File bukan DXF teks yang bisa dibaca. Simpan ulang dari CAD sebagai DXF ASCII.")` on parser error; `DXF_EMPTY` 400 "Tidak ada blok rambu (INSERT) atau titik (POINT) di file ini." when no candidate; more than 500 candidates 400 `DXF_TOO_MANY` "File berisi lebih dari 500 rambu/titik. Pecah filenya dulu.".
  - `guessSignType(block: string): SignType | null` (keywords, uppercase contains: `BATAS|SPEED|KECEPATAN` speed_limit, `STOP` stop, `TANJAK|UPHILL` uphill, `TURUN|DOWNHILL` downhill, `TIKUNG|CURVE` sharp_curve, `SIMPANG|INTERSECT` intersection, `DEBU|DUST` dust, `ALAT|EQUIP` equipment_area, `SALIP|OVERTAK` no_overtaking, else null).
  - `limitFromText(text: string | null): number | null` (first integer 5..80).
- [ ] **Step 1: failing tests** on `mini.dxf`: 3 candidates (2 sign, 1 sta), `skipped === 1`; the INSERT 4 m from TEXT "20" has `text '20'`; the INSERT 15 m from any text has `text null`; MTEXT `{\fArial;Awas\Plongsor}` becomes `Awas longsor`; `guessSignType('RAMBU_BATAS_KECEPATAN') === 'speed_limit'`, `('LOGO_PT') === null`; `limitFromText('BATAS 30 KM/JAM') === 30`, `('100') === null`; garbage text throws `DXF_INVALID`; file with only a LINE throws `DXF_EMPTY`.
- [ ] **Step 2:** `pnpm --filter @fms/web exec vitest run src/server/modules/roads/dxf-import.test.ts` fails.
- [ ] **Step 3:** implement (if the package types do not resolve under TS 7, add a minimal `declare module 'dxf-parser'` in `apps/web/src/types/dxf-parser.d.ts`).
- [ ] **Step 4:** tests pass; `pnpm typecheck` green.
- [ ] **Step 5:** commit `feat(site): parse DXF sign blocks and points`.

### Task 10: Sample DXF file for Abel

**Files:**
- Create: `scripts/make-sample-dxf.ts`, `data/site/sample-import.dxf`
- Modify: `dxf-import.test.ts` (parse test for the fixture)

**Interfaces:**
- Consumes: Task 9 `parseDxf`; domain `LocalProjection`, `SITE_ORIGIN`; `packages/db/src/client` `createDb`.
- Produces: `pnpm exec tsx scripts/make-sample-dxf.ts` (needs `DATABASE_URL`, read-only query `SELECT ST_X(ST_Transform(...)), ST_Y(...)` per point) writes an ASCII DXF R12 file: `HEADER` with `$INSUNITS 6` (metres), `BLOCKS` with one simple block per name (circle + short text, so it opens in CAD), `ENTITIES`. If a listed position lands within 30 m of a different road than intended (or the far one is not > 30 m from every road), flip the side or adjust the fraction; the Task 11 test pins the statuses. Content, positions from the static `data/site/road-network.geojson` (segment, fraction of its length, sideways offset m):
  - `RAMBU_BATAS_KECEPATAN` E02 0.40 +4 with TEXT "30"; E05 0.50 +4 with TEXT "20"
  - `RAMBU_TIKUNGAN` E03 0.60 +4; `RAMBU_TANJAKAN` E08 0.30 +4; `RAMBU_TURUNAN` E09 0.50 +4; `RAMBU_SIMPANG` E04 0.95 +5; `RAMBU_STOP` E10 0.90 +4; `RAMBU_DEBU` E18 0.50 +4; `RAMBU_ALAT_BERAT` E12 0.70 +4; `RAMBU_DILARANG_MENYALIP` E06 0.30 +4
  - `LOGO_KONTRAKTOR` E07 0.50 +4 (unmapped on purpose)
  - `RAMBU_STOP` E18 0.20 +120 (more than 30 m from any road on purpose)
  - 2 `POINT` on E01 0.50 +3 and E19 0.50 +3, each with TEXT "STA PATOK A" / "STA PATOK B"
  - 1 `LWPOLYLINE` along E20 (skipped on purpose)
  - Header comment (`999` group) in the file: "Contoh import rambu Site Bukit Arang, UTM 50S (EPSG:32750), dibuat scripts/make-sample-dxf.ts".
- [ ] **Step 1: failing test** `contoh DXF untuk Abel`: `parseDxf(readFileSync('data/site/sample-import.dxf'))` gives 12 sign candidates + 2 sta, `skipped === 1`; every x in 400000..700000 and y in 9_900_000..10_000_000 (UTM south); speed blocks carry text "30" and "20".
- [ ] **Step 2:** run the test; fails (file missing).
- [ ] **Step 3:** write the script, run `pnpm exec tsx scripts/make-sample-dxf.ts` once, commit the output. Also open the file in a text viewer to confirm it is plain DXF ASCII.
- [ ] **Step 4:** test passes.
- [ ] **Step 5:** commit `feat(site): sample DXF import file for Site Bukit Arang`.

### Task 11: DXF preview and import API

**Files:**
- Create: `apps/web/src/server/modules/roads/dxf-import.service.ts`, `dxf-import.service.test.ts`
- Create: `apps/web/src/app/api/site/road-signs/import/preview/route.ts` (POST multipart), `apps/web/src/app/api/site/road-signs/import/route.ts` (POST JSON)
- Modify: `roads.repository.ts` (`toWgs84(tx, points: {x,y}[], epsg): Promise<{lon,lat}[]>` one `unnest` query; `dxfBlockMappings(tx)` per Decision 13), `roads.controller.ts`, `road-signs.schema.ts` (`importSchema`), `en.ts`

**Interfaces:**
- Consumes: Task 9 `parseDxf`, `guessSignType`, `limitFromText`; Task 5 sign insert + `insertSta` with `source 'dxf'`; S4 `nearestSegment`, `formatSta`, `chainOffsetAt`.
- Produces:
  - Preview `POST /api/site/road-signs/import/preview` form fields `file` (<= 5 MB else 413 `DXF_TOO_BIG` "File lebih dari 5 MB."), `epsg` (one of 32750, 32749, 32650, 32651; default 32750) -> `{ rows: PreviewRow[]; blocks: { block: string; signType: SignType | null; count: number }[]; skipped: number; outside: boolean }`.
  - `type PreviewRow = { n: number; kind: 'sign' | 'sta'; block: string | null; signType: SignType | null; speedLimitKmh: number | null; label: string | null; lon: number; lat: number; segmentId: string | null; road: string | null; distM: number | null; status: 'ok' | 'far' | 'unmapped' | 'no_limit' }` (`far` = > 30 m from an active road, `unmapped` = sign block without type, `no_limit` = speed block without a number in the nearest text).
  - `outside = true` when no row is within 2 km of `SITE_ORIGIN`; the UI then shows "Koordinat file jauh dari site. Cek sistem koordinat (EPSG) lalu pratinjau ulang."
  - Import `POST /api/site/road-signs/import` body `{ items: { kind, block, signType?, speedLimitKmh?, label?, lon, lat }[] (1..500) }`; server re-validates each item with the sign rules and re-snaps (30 m); one transaction; batch ID `DXF-<yyyyMMddHHmmss>` (WITA) in `props: { batch, block }`; `direction 'both'`; STA label = item label or formatted chainage; response `{ batch: string; ids: string[] }`; any invalid item rejects the whole import 400 `DXF_ROW_INVALID` "Baris {0} tidak valid: {1}. Pratinjau ulang lalu simpan." ; one `announce` with all touched segments.
- [ ] **Step 1: failing tests** (`withRollback`, mocked ops):
  - preview of `data/site/sample-import.dxf` with 32750: 14 rows; 10 `ok` signs (incl. both speed rows with 30 and 20), `LOGO_KONTRAKTOR` `unmapped`, the off-road stop `far` (distM > 30), 2 `sta` `ok`; `blocks` lists `LOGO_KONTRAKTOR` with `signType null`; `outside false`; every ok row `distM < 10`.
  - `EPSG salah: semua baris di luar site`: same file with 32650 gives `outside true` and no `ok` rows.
  - mapping memory: after importing with `LOGO_KONTRAKTOR` mapped to `equipment_area`, a new preview guesses `equipment_area` for it.
  - import of the `ok` rows creates 10 signs + 2 STA with `source 'dxf'` and the same `props.batch`; `loadSpeedSigns` returns the two speed signs; `publishOps` called once.
  - import with one item 200 m off-road rejects 400 `DXF_ROW_INVALID` and creates nothing.
- [ ] **Step 2:** `pnpm --filter @fms/web exec vitest run src/server/modules/roads/dxf-import.service.test.ts` fails.
- [ ] **Step 3:** implement; both routes `requireAccess('site_editor')`; read the upload with `req.formData()`, check `file.size` before `file.text()`.
- [ ] **Step 4:** tests pass; `curl` as dispatcher: preview of the sample returns 14 rows; as safety 403.
- [ ] **Step 5:** commit `feat(site): DXF import preview and save for road signs`.

### Task 12: DXF import dialog and preview overlay in the editor

**Files:**
- Create: `apps/web/src/components/geofences/dxf-import.tsx` (`DxfImportPanel`: file input `.dxf`, EPSG select, "Pratinjau" button, block mapping table (block, jumlah, Jenis rambu select incl. "Lewati"), rows table (no, jenis, posisi jalan, jarak ke jalan, status with icon + label), "Simpan {0} baris" button)
- Modify: `editor-view.tsx` (button "Import DXF" in tab Rambu & STA, editor only), `editor-map.tsx` (source `dxf-preview` + layers `dxf-ok` circle `--info`, `dxf-bad` circle `--st-breakdown` with ring; cleared on close), `en.ts`
- Test: `e2e/site.spec.ts`, `e2e/db.ts` (`purgeRoadPoints(ids: string[])`)

**Interfaces:**
- Consumes: Task 11 endpoints and types.
- Produces: status labels "Oke", "Lebih dari 30 m dari jalan", "Blok belum dipetakan", "Angka batas tidak ditemukan"; changing a block mapping recomputes row status client side (`unmapped` <-> `ok`, mapped to `speed_limit` without number -> `no_limit`) without a new request; "Lewati" removes that block's rows from the save. Success toast "{0} rambu dan {1} STA diimport (batch {2})".
- [ ] **Step 1: failing e2e** `Import DXF: pratinjau lalu simpan` (`afterAll` deletes the returned ids with `purgeRoadPoints`): dispatcher `/site/editor`, tab "Rambu & STA", "Import DXF", `setInputFiles('data/site/sample-import.dxf')`, Pratinjau; table shows 14 rows, one "Lebih dari 30 m dari jalan", one "Blok belum dipetakan"; `__fmsMap.getSource('dxf-preview')` has 14 features; set `RAMBU_BATAS_KECEPATAN` to "Lewati" (no live speed change on the shared stack) and `LOGO_KONTRAKTOR` to "Lewati"; button reads "Simpan 10 baris"; save; toast "8 rambu dan 2 STA diimport"; `rp-sign` source has a `dxf` sign; capture ids from the import response (`page.waitForResponse`).
- [ ] **Step 2:** `pnpm e2e e2e/site.spec.ts -g "Import DXF"` fails.
- [ ] **Step 3:** implement; loading, empty, error states (server error message shown in the panel).
- [ ] **Step 4:** e2e passes; screenshot the preview at 1440x900 (overlay visible over roads); fix against `docs/06-design-system.md`; after the test confirm in DB that no `source = 'dxf'` row from the test remains (`make psql`, `SELECT count(*) FROM road_point WHERE source = 'dxf'` equals the count before).
- [ ] **Step 5:** commit `feat(site): DXF import dialog with map preview`.

### Task 13: Docs, full check, clean dev DB

**Files:** `docs/02-features.md` (A5 site editor: rambu, notifikasi tablet, import DXF), `docs/03-domain-mining.md` (overspeed limit order: sign on stretch, segment, zone min; Decision 1 and 2), `docs/04-architecture.md` (API `/api/site/road-signs*`, `signs` in `/api/site/roads` and `/api/tablet/roads`, worker/simulator sign reload on `road_changed`/`roads_changed`, new dependency `dxf-parser`), `docs/05-data-model.md` (`road_point` sign rows, `props.batch`/`block`, `zone_ref` can hold `RS-xxxx`), `docs/06-design-system.md` (sign icons per type, `rp-sign` zoom, toast `sign` colors + tone, layer switch Rambu, DXF preview colors), `docs/07-simulator.md` (drivers respect speed signs x `speed_compliance`), `docs/09-deploy.md` (`make seed` wipes signs), `docs/12-tes-manual-flow-v2.md` (S5 items: place each sign type; speed sign 20 on a haul road changes the tablet limit and trucks slow down without an overspeed burst, after restarting worker + simulator; tablet toast + tone 200 m before a sign; import `data/site/sample-import.dxf` with EPSG 32750, see 1 far + 1 unmapped row, map the logo block, save, then delete the batch; wrong EPSG warning), `docs/15-site-editor-meeting-12-nov.md` (D step 3 status), spec status line, `README.md` (sample DXF path under Site Editor if the README lists editor features), `questions.md` (no. 1 and 2 marked coded), `PROGRESS.md` session note (include: worker and simulator on the shared stack need `make dev` restart to apply speed signs).

- [ ] **Step 1:** edit docs; run `pnpm typecheck && pnpm lint && pnpm test` and `make sim-check`; all green.
- [ ] **Step 2:** run `pnpm e2e e2e/site.spec.ts e2e/tablet-signs.spec.ts` once more; then confirm the dev DB is clean: `SELECT id FROM road_point WHERE kind = 'sign'` returns the same rows as before the session (record the before list at the start of Task 6), no `E2E%` labels, no test `source = 'dxf'` rows; `releaseTablet` left no open DT-103 tablet session from the tests.
- [ ] **Step 3:** commit `docs: road signs, tablet sign alerts, DXF import (S5)`; run the `docs-sweep` agent with the list of files changed in S5, fix findings, commit `docs: sweep after S5`.
