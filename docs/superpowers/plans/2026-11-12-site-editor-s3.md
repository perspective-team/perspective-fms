# Site Editor S3 Machine trail Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dispatcher sees where hauler trucks actually drove (1, 8 or 24 hours, optional fleet) as a heat-like line layer in the Site Editor.

**Architecture:** One read endpoint `GET /api/site/trail` aggregates raw `telemetry` in SQL (grid snap, `LAG` per unit, normalized cell pairs, `GROUP BY` with count `n`) and returns a GeoJSON FeatureCollection of 2-point lines. The editor map gets a `trail` source and layer under the geofence layers; a toolbar top right picks the window and fleet. Not live: TanStack Query `staleTime` 5 min plus a reload button.

**Tech Stack:** Next.js route handler, `postgres` tagged SQL, PostGIS, Zod, TanStack Query, MapLibre GL v5, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-12-site-editor-design.md` section 6 (toolbar: 4.2, access: 4.3, done criterion: 11 step 3).

## Global Constraints

- Access: `/api/site/trail` needs `site_editor` (spec 4.3); other roles get 403.
- Layers: route handler -> controller -> service -> repository; SQL parameterized tagged template, no ORM.
- Grid 0,0001 degree; consecutive points per unit join only when gap <= 30 s and cell differs; fleet filter by `fleet_assignment` active at `ts`; only `unit.class = 'dump_truck'`.
- Target < 15.000 features for 24 h; done when 24 h of all haulers shows < 2 s.
- Layer `trail` sits under geofences; `line-width` and `line-opacity` interpolate on `ln(n)`; color token `--ink-2`; legend "tipis = jarang dilewati, tebal = sering".
- Toolbar top right of the editor map: "Jejak" (Mati / 1 jam / 8 jam / 24 jam) + fleet select + "Muat ulang". Site Editor only (`/site` read mode does not show it).
- All copy via `tr()` with entries in `apps/web/src/lib/i18n/en.ts`; tokens only (no hex); no em/en dash; loading, empty and error states; no `backdrop-blur` over the map.

## Review Focus

- `hours` other than 1, 8, 24 (or missing): 400 with an Indonesian message, never a full table scan. Test in Task 1 (schema test).
- Unknown or malformed `fleetId`: malformed is 400, unknown well-formed is an empty collection (not 500). Test in Task 1 (schema test), behavior noted in Ruling.
- Window with no telemetry (dev DB only keeps live telemetry, history seed is aggregates): UI shows an empty state, not an error. Covered by the empty branch in Task 2 (manual check by hours=1 on a fleet with no trucks).
- Simulator restart leaves a time gap: no straight line bridging two far points. SQL `gap <= 30 s`; checked once in psql inside a rolled back transaction (Task 1 step).
- Turning trail off or switching to `/site` read mode must not keep fetching every 5 minutes: query `enabled` only when hours > 0 and not read only. Test in Task 2 e2e (Mati = no source features).

## Dikerjakan beda dari rencana

- `fleetId` memakai `fleetIdSchema` dari dispatch (`^F\d{1,3}$`), bukan regex baru.
- Layer jadi dua: `trail-casing` (`--bg`) + `trail` (`--ink-2`), disisipkan sebelum `road-name` (di bawah nama jalan, patok KM, dan geofence), bukan satu layer `ed-trail`.
- SQL dites di vitest lewat `withRollback` (DB sungguhan), bukan cuma psql.
- Semua task selesai 12 Nov: commit `7959ae7`, `8126b8b`, `bcfc20f` + perbaikan review.

---

### Task 1: Trail endpoint

**Files:**
- Create: `apps/web/src/server/modules/site/trail.schema.ts`, `trail.service.ts`, `trail.test.ts`
- Modify: `apps/web/src/server/modules/site/site.repository.ts` (add `trailSegments`), `site.controller.ts` (add `trailController`)
- Create: `apps/web/src/app/api/site/trail/route.ts`
- Modify: `apps/web/src/lib/i18n/en.ts` (error copy)

**Interfaces:**
- Produces: `trailQuerySchema` (Zod: `hours` coerced, one of 1, 8, 24; `fleetId` optional, `/^F[\w-]{1,30}$/`); `TRAIL_GRID = 10_000` (cells per degree); `trailSegments(from: Date, to: Date, fleetId: string | null): Promise<{ x1: number; y1: number; x2: number; y2: number; n: number }[]>` (cell integers); `trailGeoJSON(rows): FeatureCollection<LineString, { n: number }>` (coordinates = cell / `TRAIL_GRID`); response `{ data: { from, to, hours, fleetId, maxN, geojson } }`.

- [ ] **Step 1: failing test** `trail.test.ts`: `trailQuerySchema.parse({ hours: '24' })` gives 24; `hours: '2'`, missing hours, `fleetId: "F1'; drop"` throw; `trailGeoJSON([{ x1: 1171234, y1: -5012, x2: 1171235, y2: -5011, n: 7 }])` gives one LineString `[[117.1234, -0.5012], [117.1235, -0.5011]]` with `properties.n === 7`; empty rows give an empty collection.
- [ ] **Step 2:** `pnpm --filter web exec vitest run src/server/modules/site/trail.test.ts` fails (module missing).
- [ ] **Step 3:** implement. SQL (repository): CTE `p` (telemetry JOIN unit class dump_truck, ts in window, `round(ST_X(geom) * grid)::int`), optional JOIN `fleet_assignment fa ON fa.unit_id = t.unit_id AND fa.fleet_id = $fleet AND t.ts >= fa.started_at AND (fa.ended_at IS NULL OR t.ts < fa.ended_at)`; `s` with `lag()` over `PARTITION BY unit_id ORDER BY ts`; keep `gap <= 30 s AND (px, py) <> (gx, gy)`; normalize with `(px, py) < (gx, gy)`; `GROUP BY` 4 ints, `count(*)::int AS n`. Controller: `requireAccess('site_editor')`, window `to = siteNow()` (from units controller), `from = to - hours`.
- [ ] **Step 4:** unit test passes; `curl` as dispatcher gives features; psql check of the gap rule in a rolled back transaction; record 24 h time and feature count (rolled back 24 h fill, see Ruling).
- [ ] **Step 5:** commit `feat(site): machine trail endpoint aggregated in SQL`.

### Task 2: Trail layer and toolbar in the Site Editor

**Files:**
- Create: `apps/web/src/components/geofences/trail-toolbar.tsx` (toolbar + legend lines + states), `useTrail` in `apps/web/src/lib/queries.ts`
- Modify: `editor-map.tsx` (prop `trail?: FeatureCollection | null`, source `trail`, layer `ed-trail` pushed before `ed-gf-fill`), `editor-view.tsx` (state `trailHours: 0 | 1 | 8 | 24`, `trailFleet: string`, render toolbar top right when not `readOnly`), `en.ts`
- Test: `e2e/site.spec.ts`

**Interfaces:**
- Consumes: endpoint from Task 1; `useFleets()`.
- Produces: `useTrail(hours: 0 | 1 | 8 | 24, fleetId: string, enabled: boolean)` with `queryKey ['site-trail', hours, fleetId]`, `staleTime: 300_000`, `enabled: enabled && hours > 0`.

- [ ] **Step 1: failing e2e** in `e2e/site.spec.ts`: dispatcher on `/site/editor` picks "24 jam" in the "Jejak" select, polls `__fmsMap.querySourceFeatures('trail').length > 0`, then picks "Mati" and the count goes to 0; safety gets 403 from `GET /api/site/trail?hours=1`; `/site` read mode has no "Jejak" select.
- [ ] **Step 2:** `pnpm e2e e2e/site.spec.ts -g Jejak` fails.
- [ ] **Step 3:** implement. Layer paint: `line-color` `c['ink-2']`, `line-width` interpolate linear on `['ln', ['get', 'n']]` stops 0: 0.6, 4: 1.8, 9: 4.5; `line-opacity` stops 0: 0.2, 4: 0.5, 9: 0.9; `line-cap` round. Toolbar: select "Jejak", fleet select ("Semua fleet" + active fleets), icon button "Muat ulang" (`refetch`), status line: loading "Memuat jejak", error "Jejak gagal dimuat" + retry, empty "Belum ada jejak di jendela ini", else legend "tipis = jarang dilewati, tebal = sering".
- [ ] **Step 4:** e2e passes; screenshot 1440x900 of `/site/editor` with 24 jam on; fix what looks off against `docs/06-design-system.md`.
- [ ] **Step 5:** commit `feat(site): machine trail layer and toolbar in the editor`.

### Task 3: Docs

**Files:** `docs/02-features.md` (A5), `docs/04-architecture.md` (API list), `docs/06-design-system.md` (map layer order note if a layer list exists), `PROGRESS.md` (session note on top of "Catatan sesi"), `docs/12-tes-manual-flow-v2.md` (1 Control room item).

- [ ] **Step 1:** edit docs; `pnpm typecheck && pnpm lint && pnpm test`.
- [ ] **Step 2:** commit `docs: machine trail (S3)`; run `docs-sweep`, fix findings, commit.
