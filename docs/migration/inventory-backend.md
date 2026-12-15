# Backend inventory: perspective-fms (summary first)

Made by a read-only scan on 2026-11-04 for the be-fms migration. The full inventory follows the summary.

Added since the scan (12 Nov 2026, Unit list and detail): access key `units` (migration `20261112000000_units_access.sql`), and in the `units` module `GET /api/units/summary`, `GET /api/units/export?ids=`, and `GET /api/units/:id/(performance|fuel|safety|maintenance)?period=`. The tab endpoints need `units` plus the tab key (`production`, `fuel`, `safety`, `maintenance`); `GET /api/units/:id` also returns `hmLast` and `loginAt`. Per-unit MTBF/MTTR lives in `packages/domain/src/unit-reliability.ts`. The counts above are not updated. Spec: `docs/superpowers/specs/2026-11-12-daftar-unit-detail-design.md`.

SUMMARY (key numbers)
- Routes: 62 route files, 69 method handlers. By module: alerts 3, auth 3, breakdowns 4, chat 5, demo 5, dispatch 6, geofences 4, master 4, reports 9, routes 5, settings 2, site 1, tablet 13, units 3 plus /api/stream 1, plus /api/health 1 (inline, no module).
- SSE: 2 streams (/api/stream, /api/tablet/stream). Every frame is `data:` JSON with a `type` field. There are no `event:` names and no ids. `retry: 3000`, `: ping` heartbeat every 15 s, 64 KiB high-water mark, client dropped at 1 MiB backlog, snapshot from Redis on connect. 13 UiEvent types plus an SSE-only `snapshot`.
- Auth: iron-session 9 with stateless sealed cookies, `fms_session` {userId, role, name} and `fms_tablet` {unitId, operatorId, sessionId}. Both use a 13 h TTL and the same SESSION_SECRET. bcryptjs cost 10. 5 roles.
  - Role checks are menu-key lists from data/master/users.json (admin = '*'), checked in proxy.ts, requireAccess, the alert target_roles filter and the SSE filter.
  - Tablet "pairing" is localStorage only. PIN login has no rate limit. /api/tablet/units and /api/tablet/roster need no auth.
- DB: 3 dbmate migrations, 36 tables, 2 views (unused), only extension is postgis.
  - PKs: 16 text natural codes, 15 bigint identity, 4 composite natural, 1 with no PK (unit_state_daily). No uuid, no serial.
  - 12 geometry columns (SRID 4326) in 11 tables.
- Redis (channels.ts): streams tlm:raw (MAXLEN ~200k) and evt:ops (~50k), consumer group `worker`; pub/sub cmd:sim, ui:events, ui:unit:{id}; keys live:unit:{id} (EX 300), live:snapshot, live:kpi:shift, sim:clock (hash), sim:state, worker:state. Not in channels.ts: rl:login:{user} and rl:login:{user}:{ip}.
- Rates: telemetry is 1 message per unit per 2 sim-seconds, about 19 msg/s at x1 and 190 msg/s at x10. Warm-up is limited by the worker, which hits about 4,500 msg/s on one core. units and clock 1/s, kpi every 10 s, SSE about 7.7 KB/s.
- Worker: 7 files, 1,992 lines. One XREADGROUP reads both streams. 7 setInterval loops: 1 s, 5 s, 10 s, 10 s, 30 s, 5 min, 1 h. No cron, no queue. Writes 14 tables. 0 tests.
- Simulator: 9 files, 2,538 lines, never touches the DB. 9 scenarios (4 run in the sim, 5 in web demo.service). sim-check runs 1 shift in memory and compares it to fleets.json calibration (±10%).
- TS lines (non-test): web backend 5,371 (server 4,833, routes 475, proxy 63), worker 1,992, simulator 2,538, domain 2,058, db 1,575, shared 914. Total 14,448.
- Files over 300 lines: engine.ts 1,712; processor.ts 849; seed/history.ts 759; interpreter.ts 414; detectors.ts 409; reports.controller.ts 374; reports.repository.ts 338; seed/master.ts 328. Also init.sql 496, and the frontend dictionary en.ts (1,124) that the backend uses.
- Tests: Vitest 19 files / 87 tests in total. Backend 14 files / 66 tests: domain 52, shared 9, db 1 (needs a live Postgres), simulator 2, web SSE 2. No API, repository or worker tests. Playwright e2e: 11 tests.

What makes the Fastify + Kysely + pg-boss port harder:
1. The worker is a stateful, ordered stream processor. Per-unit detectors and a 5,000-key dedupe set live in memory and are snapshotted to Redis worker:state. Only its timers fit pg-boss, and 5 of the 7 run more often than once a minute (pg-boss cron is minute-level; please check this against your version).
2. "Now" comes from the Redis sim:clock (siteNow/simNow). The API writes simulated time into DB rows, so almost every write needs Redis.
3. There is no outbox: services write the DB, then XADD/PUBLISH. DbWriter logs and swallows job errors and then ACKs anyway. The fuel_hourly upsert adds values, so replaying a message counts it twice.
4. The SQL relies on postgres.js features: camelCase and numeric/int8/date conversion done in the driver, sql(rows), sql.json, sql.unsafe column lists, nested fragments, jsonb_to_recordset bulk inserts. About 260 raw SQL statements.
5. The backend imports frontend code: lib/i18n tr() with en.ts, lib/nav (role checks keyed by menu keys; login returns a frontend redirectTo), lib/live/filter.
6. Controllers are tied to Next.js: they return NextResponse, read the session through next/headers cookies() without a req parameter, and rely on proxy.ts gating.
7. The web process holds background timers (demo setTimeout of 180 s and 240 s) and in-process caches (road graph, settings for 10 s, JSON files). The API also reads data/master/*.json at runtime, so the image must ship data/.
8. Latent bug: the overspeed PATCH publishes alert_updated with only {id, status}. filterForRole then throws for every non-admin listener, so those clients never get the event.
9. Dead paths:
   - ops event fleet_assigned has no producer; order_created is ignored by the worker; cmd assign_fleet has no producer.
   - camera and km_marker are never read. (weather_log is read since 20 Nov: web `weather.repository` and worker KPI through `packages/db/src/repo/weather.ts` `rainTime`.)
   - APP_URL is unused; COOKIE_SECURE is read but missing from .env.example.
10. CI uses postgres:16-alpine without PostGIS and runs no migrations.

==================== FULL INVENTORY (save verbatim) ====================

# Backend inventory: perspective-fms

Repo root: `/Users/nexiomacbookpro/Desktop/Tools/Perspective/perspective-fms`. All paths below are relative to this root. Read-only scan on 2026-11-04. Line counts come from `wc -l`. Test counts are Vitest `it(`/`test(` calls (no `.each` is used).

## 0. Key numbers

| Item                                                   | Value                                                                                                                 |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| API route files `apps/web/src/app/api/**/route.ts`     | 62 files, 69 method handlers, 475 lines                                                                               |
| Server modules `apps/web/src/server/modules/<domain>/` | 14: alerts, auth, breakdowns, chat, demo, dispatch, geofences, master, reports, routes, settings, site, tablet, units |
| SSE endpoints                                          | 2: `/api/stream`, `/api/tablet/stream`                                                                                |
| Migrations                                             | 3 files, 530 lines SQL (dbmate)                                                                                       |
| Tables / views                                         | 36 tables, 2 views; PK: 16 text, 15 bigint identity, 4 composite natural, 1 none; no uuid, no serial                  |
| PostGIS                                                | 12 geometry columns (SRID 4326) in 11 tables; extension `postgis` only                                                |
| Redis names in `packages/shared/src/channels.ts`       | 2 streams, 1 consumer group, 3 pub/sub channels (1 is a pattern), 6 keys (1 is a pattern)                             |
| Worker periodic loops                                  | 7 `setInterval` loops; no cron, no job queue                                                                          |
| Backend TS lines (non-test)                            | 14,448                                                                                                                |
| Vitest                                                 | 19 files / 87 tests total; backend 14 files / 66; worker 0                                                            |
| Playwright e2e                                         | 2 specs / 11 tests                                                                                                    |

Ditambah sejak scan (4 Des, import peta site): tabel site_basemap, site_overlay (kolom bounds geometry), stream mapconv:jobs, route /api/site/basemaps*, /api/site/overlays*, /api/site/map, /api/tablet/map, /api/map/tiles.

## 1. API surface

### 1.1 Conventions

- Route files only parse params and call a controller. Every route sets `export const dynamic = 'force-dynamic'`. Handlers are wrapped in `handle(fn)` (`apps/web/src/server/http.ts`, 94 lines), which runs inside the request locale (`runWithLocale`) and maps any thrown error with `toErrorResponse`. Controllers return `NextResponse` via `ok(data, status)`.
- Envelope: success `{ data }`; error `{ error: { code, message } }`.
- Error codes:

| Code                  | HTTP | Note         |
| --------------------- | ---- | ------------ |
| UNAUTHORIZED          | 401  |              |
| FORBIDDEN             | 403  |              |
| NOT_FOUND             | 404  |              |
| BAD_REQUEST           | 400  |              |
| CONFLICT              | 409  |              |
| VALIDATION            | 400  | any ZodError |
| INTERNAL              | 500  |              |
| INVALID_CREDENTIALS   | 401  |              |
| TOO_MANY_ATTEMPTS     | 429  |              |
| INVALID_PIN           | 401  |              |
| TABLET_LOGIN_REQUIRED | 401  |              |
| NO_ROUTE              | 422  |              |

- `parseJson(req, schema)`: invalid JSON returns 400. Two controllers swallow body errors: alert actions (`.catch(() => ({}))`) and fleet activate.
- Server-side i18n:
  - `tr()`, `localized()` and `trData()` come from `apps/web/src/lib/i18n/index.ts`, with the dictionary in `apps/web/src/lib/i18n/en.ts` (1,124 lines).
  - Locale comes from cookie `fms_lang` (`id` default, or `en`) and is held in AsyncLocalStorage (`apps/web/src/server/i18n.ts`).
  - Zod messages are set globally with `z.config(z.locales.id())`.
- Gate 1, `apps/web/src/proxy.ts` (Next 16 proxy, 63 lines):
  - Public prefixes: `/login`, `/tablet`, `/api/auth/login`, `/api/health`, `/api/tablet`.
  - Any other `/api/*` request without a valid `fms_session` gets a 401 JSON.
  - Pages without a session redirect to `/login?next=`; pages the role cannot use redirect to the role's home.
- Gate 2, controllers:
  - `requireAccess(...keys)` (`apps/web/src/server/auth/guard.ts`) is `requireUser()` plus "has any of these keys" via `canAccess` (`apps/web/src/lib/nav.ts`).
  - `'*'` means all keys. No keys means any logged-in user.
  - Tablet routes use `requireTablet()` instead.
- `siteNow()` is exported from `modules/units/units.controller.ts` and used as a utility by most services. It reads the simulated clock from Redis `sim:clock`.

Which roles hold each access key (`data/master/users.json > role_access`; admin = `*`):

| Key                       | Roles                                           |
| ------------------------- | ----------------------------------------------- |
| live, reports             | dispatcher, safety, manager, maintenance, admin |
| alerts                    | dispatcher, safety, maintenance, admin          |
| fuel, maintenance, master | dispatcher, manager, maintenance, admin         |
| safety                    | dispatcher, safety, manager, admin              |
| overview, production      | dispatcher, manager, admin                      |
| chat, playback, cameras   | dispatcher, safety, admin                       |
| dispatch                  | dispatcher, admin                               |
| settings                  | admin                                           |

### 1.2 Routes by module

Format per route: METHOD path | controller fn | access, with the roles it resolves to | input schema (from `<module>.schema.ts` unless noted) | side effects.

alerts (`modules/alerts/`, 4 files, 235 lines), 3 handlers
- GET `/api/alerts` | listController | alerts/live/safety/maintenance (all roles) | query `listAlertsQuery` {status csv, type csv, severity csv, unit, hours 1..744 default 24, limit 1..500 default 200} | reads alert, filtered by target_roles unless admin.
- GET `/api/alerts/:id` | detailController | same | `alertIdSchema` (positive int) | reads alert and alert_activity.
- POST `/api/alerts/:id/:action` (ack, assign, note, resolve, dismiss) | actionController | alerts/safety/maintenance (all roles) | `alertActionSchema` {note?, assignee?}, body optional | UPDATE alert, INSERT alert_activity; PUBLISH ui:events `alert_updated` (not sent to ui:unit).

auth (`modules/auth/`, 151 lines), 3 handlers
- POST `/api/auth/login` | loginController | public | `loginSchema` {username 1..64, password 1..128} | Redis INCR/EXPIRE `rl:login:*`; reads app_user; INSERT audit_log; sets `fms_session`.
- POST `/api/auth/logout` | logoutController | session (proxy) | none | INSERT audit_log; destroys the cookie.
- GET `/api/auth/me` | meController | session | none | returns user and `access` list.

breakdowns (`modules/breakdowns/`, 333 lines), 4 handlers (stats is in reports)
- GET `/api/breakdowns` | boardController | maintenance/live/alerts (all) | none | reads breakdown (last 24 h) and breakdown_category.
- POST `/api/breakdowns` | createController | maintenance/dispatch (dispatcher, manager, maintenance, admin) | `createBreakdownSchema` {unitId, categoryCode B\d\d, note?}, returns 201 | reads live:unit:{id}; INSERT breakdown (`@fms/db insertBreakdown`); XADD evt:ops `breakdown_reported`; PUBLISH cmd:sim `breakdown`.
- PATCH `/api/breakdowns/:id` | updateController | same | `breakdownIdSchema` + `updateBreakdownSchema` (discriminated `action`: acknowledge, dispatch{assignee}, start_repair, resolve{note?}) | side effects:
  - non-resolve: UPDATE breakdown, UPDATE alert + alert_activity, PUBLISH `breakdown_updated` (ui:events + ui:unit) and `alert_updated`, cmd:sim `go_to` when the assignee is LV-xx.
  - resolve: XADD `breakdown_updated` (resolved) and cmd:sim `repair` (+ `go_to` WS for the LV).
- GET `/api/breakdowns/:id/suggestion` | suggestionController | same | `breakdownIdSchema` | reads live:unit:LV-02 (mechanic is hardcoded).

chat (`modules/chat/`, 284 lines), 5 handlers
- GET `/api/conversations` | conversationsController | chat (dispatcher, safety, admin) | none.
- GET `/api/conversations/:id/messages` | messagesController | chat | `conversationIdSchema` (`unit:XX-NNN` or `broadcast:all|F\d`).
- POST `/api/conversations/:id/messages` | sendController | chat | `sendMessageSchema` {body 1..500 without `{}`, quickCode?}, returns 201 | INSERT message, UPDATE conversation; PUBLISH `message` to ui:events + ui:unit:{id}.
- POST `/api/conversations/:id/read` | readController | chat | id | UPDATE message.read_at; PUBLISH `message` {kind:'read'}.
- POST `/api/broadcast` | broadcastController | chat | `broadcastSchema` (sendMessage + target `all|F\d`), returns 201 | INSERT message; PUBLISH ui:events + ui:unit for each target unit.

demo (`modules/demo/`, 245 lines), 5 handlers. Guard: `DEMO_PANEL_ENABLED=true` (otherwise 404) plus any logged-in role.
- GET `/api/demo/scenarios` | scenariosController | reads `data/master/demo-scenarios.json`.
- POST `/api/demo/scenarios/:id/run` | runController | inline zod `^SCN-\d{2}$` | behaviour per scenario:
  - SCN-01, 02, 03, 07: cmd:sim `run_scenario`.
  - SCN-04: broadcast BC01, weather hujan_lebat, then in-process `setTimeout` 180 s.
  - SCN-05: XADD `suggestion_evaluate`.
  - SCN-06: `dispatch.setFleet('F5', [DT-305, DT-306])`.
  - SCN-08: cmd:sim `offline` DT-302 90 s.
  - SCN-09: UPDATE geofence GF-RZ-BLAST, broadcast BC03, `status_set` S08 for F1/F2 trucks + EX-01/02, then `setTimeout` 240 s.
  - The `later()` delay is scaled by sim speed.
- POST `/api/demo/speed` | speedController | inline zod {speed? 0.25..60, paused?} | cmd:sim pause/resume/set_speed.
- POST `/api/demo/weather` | weatherController | inline zod {condition: WEATHER_CONDITIONS} | cmd:sim `weather` + XADD `weather_changed` (via `weather.service.setWeather`, same as POST `/api/weather`).
- GET `/api/weather` | weather stateController | any control room login | current condition, since, rain seconds this shift, rain list (`weather_log`).
- POST `/api/weather` | weather setController | access `dispatch`, zod {condition: WEATHER_CONDITIONS} | cmd:sim `weather` + XADD `weather_changed`, returns `{ condition, since }`.
- POST `/api/demo/reset` | resetController | none | side effects:
  - One transaction updates fleet_assignment, fleet, geofence; cancels dispatch_order; expires dispatch_suggestion; resolves alert.
  - XADD `breakdown_updated` per open breakdown, `weather_changed`, `demo_reset`.
  - cmd:sim `weather` + `reset`; PUBLISH `order_updated` {kind:'reset'}.

dispatch (`modules/dispatch/`, 467 lines), 6 handlers
- GET `/api/dispatch/board` | boardController | dispatch (dispatcher, admin) | none | reads fleets, trucks, orders (last 2 h), open suggestions.
- GET `/api/dispatch/orders` | boardController (identical to board) | dispatch.
- POST `/api/dispatch/orders` | createOrderController | dispatch | input and side effects:
  - Input: `createOrderSchema` {unitId, kind ORDER_KINDS, fleetId?, reasonCode S\d\d?, nodeId?, lon 116.8..116.9?, lat -0.65..-0.59?, label?, note?, routeId R-...?} with 3 refinements; returns 201.
  - Effects: reads live:snapshot; INSERT dispatch_order; XADD `order_created`; PUBLISH `order` (ui:events + ui:unit); cmd:sim `order` execute:false.
- GET `/api/dispatch/preview?unit=&fleet=` | previewController | dispatch | `unitIdSchema`, `fleetIdSchema` | computation only (domain `fleetFigures`).
- POST `/api/dispatch/suggestions/:id/:decision` (approve, reject) | decideSuggestionController | dispatch | `idSchema` | UPDATE dispatch_suggestion + linked alert; approve creates assign_fleet orders; PUBLISH `suggestion`.
- POST `/api/fleets/:id/:action` (activate, deactivate) | fleetActiveController | dispatch | `fleetIdSchema` + `activateFleetSchema` {unitIds max 12} | UPDATE fleet.is_active; XADD `fleet_changed`; cmd:sim `fleet_active`; orders per unit; PUBLISH `order_updated` {kind:'fleet'}.

site (`modules/site/`, 34 lines), 1 handler
- GET `/api/fleets` | fleetsController | any logged-in | reads fleet + geofence + material.

fleets import (`modules/fleets/`, F-4, added 20 Nov), 3 handlers
- GET `/api/fleets/import/template` | importTemplateController | dispatch | none | returns an .xlsx (sheets Fleet + Petunjuk with site codes).
- POST `/api/fleets/import/preview` | importPreviewController | dispatch | multipart `file` (max 2 MB, 413 `FLEET_IMPORT_TOO_BIG`) | parses and validates rows (new, already exists, errors), writes nothing.
- POST `/api/fleets/import` | importController | dispatch | `importFleetsSchema` {items} | re-validates, then one transaction through the new fleet path (route, calibration, `fleet_changed`, `fleets_changed`, truck orders); returns 201.

geofences (`modules/geofences/`, 309 lines), 4 handlers
- GET `/api/site/geofences` | listController | any logged-in | reads geofence (ST_AsGeoJSON) and returns a GeoJSON FeatureCollection with `Cache-Control: no-store`.
- POST `/api/site/geofences` | createController | dispatch/master (dispatcher, manager, maintenance, admin) | input and side effects:
  - Input: `createGeofenceSchema` (name, type GEOFENCE_TYPES, speedLimitKmh, materialCode, loaderUnitId EX-\d\d, isActive, geometry `polygonSchema` (closed ring, 4..201 points, inside site bounds), shape polygon or circle); returns 201.
  - One transaction: ST_IsValid check; id = type prefix + max()+1; INSERT geofence (ST_Multi); INSERT audit_log.
  - Then XADD `geofence_changed` and PUBLISH `site_changed`.
- PATCH `/api/site/geofences/:id` | updateController | dispatch/master | `geofenceIdSchema` + `updateGeofenceSchema` | transaction with UPDATE + audit, then the same publishes. Since 20 Nov (G-9) also takes `nodeId` (truck stop node, null = automatic, stored with `props.nodeManual`; 400 `GEOFENCE_NODE_FAR` / `GEOFENCE_NODE_TYPE`) and `confirmRouteChange`; a moved stop node recomputes active fleet routes (422 `GEOFENCE_NODE_NO_ROUTE`, 409 `GEOFENCE_ROUTE_CONFIRM` when the fleet has trucks). GET list returns `nodeManual`.
- DELETE `/api/site/geofences/:id` | removeController | dispatch/master | `geofenceIdSchema` | only geofences made in the editor and not referenced by cycle, geofence_event or fleet; DELETE + audit, then publishes.

routes (`modules/routes/`, 319 lines), 5 handlers
- GET `/api/site/routes` | listController | any logged-in | reads route.
- POST `/api/site/routes/preview` | previewController | dispatch | `routeStopsSchema` {from, to, via max 8} | in-process `RoadGraph` built once per process from road_segment/road_node.
- POST `/api/site/routes` | createController | dispatch | `createRouteSchema` {name, stops}, returns 201 | transaction: id `R-C-NN` (max+1), INSERT route (with geom), audit; PUBLISH `site_changed`.
- DELETE `/api/site/routes/:id` | removeController | dispatch | `routeIdSchema` | only kind custom and never sent; DELETE + audit; PUBLISH `site_changed`.
- POST `/api/site/routes/:id/send` | sendController | dispatch | `routeIdSchema` + `sendRouteSchema` {unitIds max 40, fleetId?, note?} | creates one follow_route order per unit via dispatch `createOrder`.

master (`modules/master/`, 117 lines), 4 handlers
- GET `/api/master/delay-codes` | delayCodesController | any | reads delay_code.
- GET `/api/master/operators` | operatorsController | any | reads operator.
- GET `/api/master/quick-messages` | quickMessagesController | any | reads file `data/master/quick-messages.json`.
- GET `/api/master/overview` | masterOverviewController | master (dispatcher, manager, maintenance, admin) | reads unit, operator, road_segment, geofence, delay_code.

reports (`modules/reports/`, 1,078 lines: controller 374, repository 338, service 239, period 69, excel 58), 9 handlers
- Shared query `periodQuery` {period: shift|today|7d|30d|mtd|custom (default today), from?, to? ISO date}. A production day runs 06:00 to 06:00 WITA.
- GET `/api/reports/overview` | overviewController | overview/reports (all).
- GET `/api/reports/:type` | reportController | reports (all) | `z.enum(REPORT_TYPES)` (production, ritase, fuel, overspeed, availability, timemodel) + periodQuery + `format=json|xlsx`. xlsx is built with exceljs and sent as an attachment.
- GET `/api/production` | productionController | production/reports (all).
- GET `/api/production/cycles?unit=` | unitCyclesController | production/reports | inline unit regex.
- GET `/api/fuel` | fuelController | fuel/reports (all).
- GET `/api/fuel/units/:id/hourly` | fuelHourlyController | fuel/reports | inline id regex.
- GET `/api/safety` | safetyController | safety/reports (all).
- PATCH `/api/safety/overspeed/:id` | overspeedUpdateController | safety (dispatcher, safety, manager, admin) | inline `overspeedUpdate` {status acknowledged|coached|closed, notes?} | `reports.service.updateOverspeed`: UPDATE overspeed_event, UPDATE alert + INSERT alert_activity in one transaction (audit #44); PUBLISH after commit `alert_updated` with a partial payload (see 12.8).
- GET `/api/breakdowns/stats` | breakdownStatsController | maintenance/reports (all).
- Reads: cycle, shift_target, fuel_hourly, refuel_event, overspeed_event, alert, breakdown, breakdown_category, unit, operator, fleet, fleet_assignment, equipment_model, delay_code, plus unit_state_daily and unit_state_log via `stateSeconds` (`packages/db`).

settings (`modules/settings/`, 130 lines), 2 handlers
- GET `/api/settings` | getController | settings (admin only) | reads site_setting + site.json.
- PUT `/api/settings` | saveController | settings | `saveSettingsSchema` {rules: ruleOverridesSchema, targets: targetOverridesSchema} | transaction: UPSERT site_setting (rules, targets), UPDATE shift_target from the current shift onward, INSERT audit_log; then XADD `rules_changed` and PUBLISH `site_changed`.

tablet (`modules/tablet/`, 468 lines), 13 handlers. The proxy treats `/api/tablet/*` as public; auth is cookie `fms_tablet` via `requireTablet()`.
- GET `/api/tablet/units` | unitsController | no auth | reads unit + equipment_model (units with `devices->>'tablet'`).
- GET `/api/tablet/roster?unit=` | rosterController | no auth | `tabletUnitIdSchema` | reads operator + unit_roster.
- POST `/api/tablet/login` | loginController | no auth, no rate limit | tablet `loginSchema` {unitId, operatorId OPR-\d{4}|STF-\d{2}, pin \d{4,6}} | see 2.2.
- POST `/api/tablet/logout` | logoutController | none | see 2.2.
- GET `/api/tablet/state` | stateController | tablet | reads 8+ sources: unit, operator, fleet with haul/return geometry, live:unit, delay codes, messages, broadcasts, open breakdown, open orders, active follow_route, data files.
- POST `/api/tablet/p2h` | p2hController | tablet | `p2hSchema` {items record(ban, rem, lampu, oli, apar, sabuk, klakson, kaca -> bool), note?} | UPDATE operator_session.p2h; if all items pass, sets status to operating.
- POST `/api/tablet/status` | statusController | tablet | `statusSchema` {status not offline/breakdown, reasonCode [SDM]\d\d or null} | XADD `status_set` (source tablet); cmd:sim `set_status`.
- POST `/api/tablet/breakdown` | breakdownController | tablet | `tabletBreakdownSchema` {categoryCode, note?}, returns 201 | same path as POST /api/breakdowns with source tablet.
- POST `/api/tablet/messages` | messageController | tablet | chat `sendMessageSchema`, returns 201 | free text is blocked when speed > `rules.chat.block_free_text_over_kmh`; INSERT message; PUBLISH `message`.
- POST `/api/tablet/messages/read` | readController | tablet | UPDATE message.read_at; PUBLISH `message` read.
- POST `/api/tablet/orders/:id/ack` | written inline in the route, calls `dispatch.service.ackFromTablet` | tablet | dispatch `idSchema` | XADD `order_acked` (+ `status_set` for standby/resume); cmd:sim `order` execute:true.
- GET `/api/tablet/geofences` | written inline in the route, calls `@fms/db loadGeofences` | tablet | returns a FeatureCollection.
- GET `/api/tablet/stream` | SSE written inline in the route | tablet | see 1.3.

units (`modules/units/`, 207 lines), 3 handlers + SSE
- GET `/api/units` | listUnitsController | any logged-in.
- GET `/api/units/:id` | unitStatsController | any logged-in | local `idSchema` `^[A-Z]{2}-\d{2,3}$` | shift stats from cycle, fuel_hourly, overspeed_event, breakdown.
- GET `/api/units/:id/track?hours=` | trackController | playback/live (all) | idSchema + hours 0.25..24 (default 1) | reads telemetry (ST_X/ST_Y) and events.
- GET `/api/units/:id/history?period=&fromAt=&toAt=` | historyController | live | idSchema + `parseUnitPeriod` (`periodQuery` plus legacy `yesterday`, default shift; 15 Dec, replaced days/offset) | totals exact in [from, to), one bar row per site calendar day touched (max 93); unit_state_log islands (SQL gaps-and-islands) + per-status totals and `times` per status, breakdown (with HM columns), cycle per WITA day, operator_session; bars compacted with `timelineByDay` (packages/domain).
- GET `/api/stream` | route + `units/live.service.ts` + `realtime/hub.ts` | any logged-in (`requireUser`) | see 1.3.

No module
- GET `/api/health` | inline | public | runs `SELECT 1` and Redis PING with a 1.5 s timeout each; returns 200 {status:'ok', db, redis, ts} or 503 'degraded'.

Handler count: 3+3+4+5+5+6+1+4+5+4+9+2+13+3+1 (stream)+1 (health) = 69.

Named zod input schemas: 31 across the module `*.schema.ts` files plus `reports/period.ts`. There are also inline schemas in the demo, reports and units controllers.

### 1.3 SSE

- Files:

| File                                                | Lines |
| --------------------------------------------------- | ----- |
| `apps/web/src/server/realtime/sse.ts`               | 72    |
| `apps/web/src/server/realtime/hub.ts`               | 58    |
| `apps/web/src/app/api/stream/route.ts`              | 34    |
| `apps/web/src/app/api/tablet/stream/route.ts`       | 38    |
| `apps/web/src/server/modules/units/live.service.ts` | 29    |
| `apps/web/src/lib/live/filter.ts`                   | 12    |

Both stream routes set `runtime='nodejs'`.
- Transport: a Web `ReadableStream` with `ByteLengthQueuingStrategy({highWaterMark: 64 KiB})`. Every frame is `data: <json>\n\n` with no `event:` and no `id:`, and there is no Last-Event-ID replay. Clients switch on JSON `type`. The first frame is `retry: 3000`. A heartbeat comment `: ping` goes out every 15,000 ms.
- Per-client queue limit: `MAX_BACKLOG = 1 MiB`. When a client exceeds it, the stream closes and the listener is removed; EventSource reconnects and gets a new snapshot. Abort and `cancel()` also unsubscribe, and if the client leaves during setup the server unsubscribes immediately. Test: `sse.test.ts`.
- Headers: `text/event-stream; charset=utf-8`, `Cache-Control: no-cache, no-transform`, `Connection: keep-alive`, `X-Accel-Buffering: no`.
- Hub: one ioredis subscriber per process (`createRedis('web-sub')`, kept on `globalThis.__fmsHub`). It runs `SUBSCRIBE ui:events` and `PSUBSCRIBE ui:unit:*` and fans out to in-process listeners. Listener errors are caught and logged.
- `/api/stream` (control room, any role):
  - On connect: `{type:'snapshot', data:{units: UnitLive[] from live:snapshot, kpi: KpiShift|null from live:kpi:shift}}`, then `{type:'clock', data:{simTime, speed, paused}}` from hash sim:clock.
  - Then forwards only `ui:events` messages, through `filterForRole`: `alert` and `alert_updated` are sent only if `data.targetRoles` includes the role or the role is admin.
- `/api/tablet/stream` (`requireTablet`, checked at connect only):
  - On connect: `snapshot` {units: all UnitLive, kpi: null} + `clock`.
  - Then forwards everything on `ui:unit:{ownUnit}`, plus `units` and `clock` from `ui:events`.
- Event types: the `UiEvent` union in `packages/shared/src/ui-events.ts` has 13 types; `snapshot` is SSE-only.

| type              | payload type                                                                 | publisher                                                                                 | channel                           | rate             |
| ----------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | --------------------------------- | ---------------- |
| units             | UnitLite[] {id, lat, lon, spd, hdg, st, rs, act, ld, fl, loc, lim, ovs, rit} | worker `apps/worker/src/main.ts`                                                          | ui:events                         | 1/s              |
| clock             | ClockEvent {simTime, speed, paused, weather?}                                | simulator `apps/simulator/src/publisher.ts`                                               | ui:events                         | every tick (1/s) |
| kpi               | KpiShift (with FleetLive[])                                                  | worker main.ts                                                                            | ui:events                         | every 10 s       |
| cycle             | Record {id, unitId, fleetId, material, payload, status, ts, rit}             | worker processor.ts                                                                       | ui:events + ui:unit               | per event        |
| zone              | {unitId, geofenceId, kind enter/exit, ts}                                    | worker processor.ts; web demo.service (unitId '')                                         | ui:events (+ ui:unit from worker) | per event        |
| alert             | AlertLite                                                                    | worker processor.ts, dispatch.ts                                                          | ui:events (+ ui:unit)             | per event        |
| alert_updated     | AlertLite                                                                    | worker processor.ts; web alerts.service, breakdowns.service, reports.controller (partial) | ui:events (+ ui:unit from worker) | per event        |
| message           | Record (MessageDto or {kind:'read', conversationId, ids, readAt, reader})    | web chat.service                                                                          | ui:events + ui:unit per target    | per event        |
| order             | Record (OrderLite)                                                           | web dispatch.service                                                                      | ui:events + ui:unit               | per event        |
| order_updated     | Record                                                                       | worker dispatch.ts; web dispatch.service {kind:'fleet'}, demo.service {kind:'reset'}      | ui:events (+ ui:unit from worker) | per event        |
| suggestion        | Record                                                                       | worker dispatch.ts; web dispatch.service                                                  | ui:events                         | per event        |
| breakdown_updated | Record {id, unitId, status}                                                  | worker processor.ts; web breakdowns.service                                               | ui:events + ui:unit               | per event        |
| site_changed      | {kind geofence/route/rules, id?}                                             | web geofences, routes, settings services                                                  | ui:events                         | per event        |
| snapshot          | {units: UnitLive[], kpi: KpiShift or null}                                   | stream routes                                                                             | n/a                               | on connect       |

- UI events are TypeScript types only (no zod). OpsEvent, SimCommand and TelemetryV1 do have zod schemas.
- The worker publishes per-event UI messages only in live mode, not while it is draining a warm-up backlog.
- Measured (PROGRESS.md, 1 Nov): SSE 7.7 KB/s total, `units` 6.6 KB/s (budget 8).

## 2. Auth

### 2.1 Control room

- Files:

| File                                  | Lines |
| ------------------------------------- | ----- |
| `apps/web/src/server/auth/session.ts` | 57    |
| `apps/web/src/server/auth/guard.ts`   | 15    |
| `apps/web/src/server/auth/access.ts`  | 11    |
| `apps/web/src/server/modules/auth/*`  | 151   |
| `apps/web/src/proxy.ts`               | 63    |
| `apps/web/src/lib/nav.ts`             | 193   |

- iron-session 9.0.1: stateless sealed cookies with no server-side store. Password is `SESSION_SECRET` (zod min 32). TTL 13 h (46,800 s). Cookie options: httpOnly, sameSite lax, `secure = COOKIE_SECURE` (default false), path `/`.
- Cookies:
  - `fms_session`, type ControlSession `{userId, role, name}`.
  - `fms_tablet`, type TabletSession `{unitId, operatorId, sessionId}`.
  - Both use the same secret and TTL.
- Login (`modules/auth/auth.service.ts`):
  1. The username is lowercased.
  2. Rate limits in Redis: `rl:login:{username}` max 20 per 300 s and `rl:login:{username}:{ip}` max 8 per 300 s (INCR + EXPIRE). If Redis is down, login goes through (logged). The IP is the rightmost X-Forwarded-For entry only if `TRUST_PROXY=true`, otherwise `'direct'`.
  3. `app_user WHERE id = username`, then bcrypt compare. A dummy hash is used when the user does not exist, so timing does not reveal valid usernames.
  4. Inactive users are rejected.
  5. Both rate-limit keys are cleared and `audit_log` gets action `login` {ip}.
  6. The session is saved and the response is `{user:{id, name, role}, redirectTo: homeFor(role)}`, which is a frontend route.
- Logout writes audit_log `logout` and destroys the cookie. `/api/auth/me` returns the user and `access = role_access[role]`.
- Roles (`packages/shared/src/domain-enums.ts` ROLES, plus a DB CHECK on app_user.role): dispatcher, safety, manager, maintenance, admin. Seeded users: dispatcher, safety, manager, maintenance, admin, all with password `demo1234` (`data/master/users.json`).
- Where roles are checked:
  1. proxy.ts: page menus, and 401 for API calls without a session.
  2. Controllers: `requireAccess(keys)`.
  3. Data level: alerts are filtered by `alert.target_roles` (alerts.repository) and by SSE `filterForRole`.
  4. Demo guard: the flag plus any user.
  - SSR layout `apps/web/src/app/(app)/layout.tsx` also uses `currentUser()`, `roleAccess()` and `env()`.
- There are no user-management or password-change endpoints.

### 2.2 Tablet pairing and PIN login

- Pairing is client-only. `apps/web/src/components/tablet/tablet-app.tsx` and `setup-screens.tsx` list units from public `GET /api/tablet/units` (active units with `devices.tablet`: 36 of 38) and store the choice in `localStorage['fms.tablet.unit']`. There is no device token and nothing is registered on the server.
- Roster (public): the shift crew (DS -> crew A, NS -> crew B, from siteNow). Operators in unit_roster come first, then `operator_spare` of the same crew.
- Login (`modules/tablet/tablet.service.ts`):
  1. The unit must have a tablet.
  2. bcrypt compare against `operator.pin_hash`; failure returns 401 INVALID_PIN. There is no rate limit.
  3. A transaction closes any open operator_session for the same unit OR the same operator, then INSERTs operator_session (shift_date, shift_code, login_at = siteNow, hm_login from Redis live:unit).
  4. `fms_tablet` is saved.
  5. XADD `operator_session` and PUBLISH cmd:sim `{cmd:'tablet', attached:true}`, which stops the simulated operator for that unit.
- `requireTablet()`: the cookie must have all 3 fields AND the operator_session row must still be open. That is one DB query per request; otherwise 401 TABLET_LOGIN_REQUIRED.
- Logout: UPDATE logout_at and hm_logout, XADD `operator_session` (operatorId null), cmd:sim tablet attached:false, destroy the cookie.

### 2.3 Hashing

bcryptjs 3.0.3 with cost 10 for `app_user.password_hash` and `operator.pin_hash`. Both are hashed in `packages/db/src/seed/master.ts` (`hashOnce` caches per plaintext). PINs come from operators.json `pin_demo`, default `1234`.

## 3. Realtime / Redis

### 3.1 Names in `packages/shared/src/channels.ts` (34 lines)

Streams and consumer group:

| Name                                    | Kind                                                          | Producers                                                                           | Consumers                                                                  |
| --------------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `tlm:raw` (STREAMS.telemetryRaw)        | stream, field `d` = JSON TelemetryV1, XADD `MAXLEN ~ 200,000` | simulator `apps/simulator/src/publisher.ts` (pipelined XADD in batches of 1,000)    | worker `apps/worker/src/main.ts`; DEL by `packages/db/src/seed/run.ts`     |
| `evt:ops` (STREAMS.ops)                 | stream, field `d` = JSON OpsEvent, `MAXLEN ~ 50,000`          | web `apps/web/src/server/ops.ts publishOps` (zod-validated); simulator publisher.ts | worker main.ts; DEL by seed                                                |
| group `worker` (CONSUMER_GROUPS.worker) | XGROUP CREATE at `$` MKSTREAM on both streams                 | created by worker `ensureGroups` and simulator `publisher.ensureGroups`             | consumer name = `WORKER_CONSUMER` (default worker-1); NOGROUP is recovered |

Pub/sub channels:

| Name                         | Producers                                                                                                                                    | Consumers                                                     |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `cmd:sim`                    | web `ops.ts sendSim` (zod-validated)                                                                                                         | simulator main.ts (queued, applied at start of the next tick) |
| `ui:events`                  | worker main.ts (units, kpi), processor.ts, dispatch.ts; simulator publisher.ts (clock); web `ops.ts publishUi`, chat.service, alerts.service | web hub.ts (SUBSCRIBE)                                        |
| `ui:unit:{unitId}` (pattern) | worker `processor.publish(ev, unitId)`; web `publishUi(ev, unitId)`, chat.service                                                            | web hub.ts (PSUBSCRIBE ui:unit:*) -> tablet SSE               |

Keys:

| Name                 | Kind                                                                   | Writer                                                                                              | Readers                                                                                         |
| -------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `live:unit:{unitId}` | string JSON UnitLive, `SET EX 300`                                     | worker main.ts every 1 s, all units                                                                 | web tablet.service `live()`, breakdowns.service `livePosition()`; seed DELs `live:*` (via KEYS) |
| `live:snapshot`      | string JSON UnitLive[]                                                 | worker main.ts every 1 s                                                                            | web live.service, tablet stream route, dispatch.service                                         |
| `live:kpi:shift`     | string JSON KpiShift                                                   | worker kpiTick every 10 s (MULTI with publish)                                                      | web live.service                                                                                |
| `sim:clock`          | hash {simTime ISO, speed, paused '0'/'1', weather}                     | simulator `publisher.clock` (MULTI HSET + PUBLISH clock) every tick; during warm-up every 10 chunks | see list below                                                                                  |
| `sim:state`          | string JSON engine snapshot                                            | simulator every 30 s + on shutdown                                                                  | simulator start (restores if less than 6 h behind); DEL on `reset` cmd and by seed              |
| `worker:state`       | string JSON ProcessorState {units[], interpreter, seenOps up to 5,000} | worker every 30 s + on shutdown                                                                     | worker start; DEL by seed                                                                       |

`sim:clock` readers:
- web `units.controller.siteNow()` (HGET simTime), which most API writes use.
- web live.service and the tablet stream (HGETALL).
- web demo.service (HGET speed).
- worker `simNow()`.

- Not in channels.ts: `rl:login:{username}` and `rl:login:{username}:{ip}` (`apps/web/src/server/modules/auth/auth.service.ts`).
- Mismatches with docs/04-architecture.md: the doc says `live:unit:{id}` is a hash, but the code writes a JSON string. The code also writes `weather` into sim:clock.

### 3.2 evt:ops types

14 types, zod `opsEventSchema` in `packages/shared/src/events.ts` (140 lines). Base fields: `ts` (ISO with offset) and `actor`.

| type                | producers                                                                                                   | worker handling                                                            |
| ------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| status_set          | web tablet.service, dispatch.service (ack of standby/resume), demo.service; sim engine (actor sim_operator) | unit_state_log transition                                                  |
| breakdown_reported  | web breakdowns.service (with breakdownId); sim (breakdownId null)                                           | worker inserts the breakdown when breakdownId is null; alert; state change |
| breakdown_updated   | web breakdowns.service (resolved), demo reset; sim (sim_mechanic)                                           | UPDATE or resolve breakdown + alerts                                       |
| order_created       | web dispatch.service                                                                                        | ignored (default branch)                                                   |
| order_acked         | web dispatch.service ackFromTablet; sim                                                                     | `Dispatch.onOrderAcked`                                                    |
| fleet_assigned      | no producer                                                                                                 | updates fleetId in memory                                                  |
| geofence_changed    | web geofences.service, demo.service                                                                         | reload geofences                                                           |
| rules_changed       | web settings.service                                                                                        | reload site_setting overrides                                              |
| refuel_recorded     | sim (actor fuelman, also SCN-03)                                                                            | refuel_event + fuel_anomaly alert                                          |
| weather_changed     | web weather.service `setWeather` (POST `/api/weather`, Demo Panel, SCN-04, demo reset)                      | weather_log                                                                |
| demo_reset          | web demo.service                                                                                            | flush, reload dispatch state + geofences                                   |
| suggestion_evaluate | web demo.service (SCN-05)                                                                                   | forces a suggestion evaluation                                             |
| fleet_changed       | web dispatch.service                                                                                        | reload fleets                                                              |
| operator_session    | web tablet.service                                                                                          | sets the session operator                                                  |

Idempotency: an in-memory `seenOps` set of keys `type|unitId|ts|extra`, max 5,000, persisted in worker:state.

### 3.3 cmd:sim commands

15 commands (`simCommandSchema`): set_speed, pause, resume, assign_fleet, go_to, set_status, breakdown, repair, order, run_scenario, weather, reset, fleet_active, tablet, offline.

Web producers:
- demo.service: weather, run_scenario, offline, set_status, pause, resume, set_speed, reset.
- tablet.service: tablet, set_status.
- breakdowns.service: breakdown, repair, go_to.
- dispatch.service: order (execute false and true), fleet_active.

`assign_fleet` has no producer outside the simulator.

### 3.4 Rates (documented)

- Telemetry:
  - 1 message per unit per `SIM_EMIT_INTERVAL_S` sim-seconds (default 2). With 38 units that is about 19 msg/s at x1 and about 190 msg/s at x10 (`docs/07-simulator.md`).
  - Warm-up is bounded by the worker: about 2,600 msg/s (31 Oct) and about 4,500 msg/s at 100% of one core (2 Nov), CPU-bound on Zod parse, transport and the processor (`PROGRESS.md`, `docs/10-migration-plan.md`).
- DB telemetry trail: 1 row per unit per `TELEMETRY_SAVE_INTERVAL_S` sim-seconds (default 5), about 7.6 rows/s at x1.
- UI: units 1/s, clock 1/s, kpi every 10 s.

### 3.5 Connections

`createRedis(name)` (`packages/shared/src/redis.ts`, ioredis 6.0.0): connectionName `fms-<name>`, `maxRetriesPerRequest: null`, backoff 200 ms x 2^n, capped at 10 s.

Connections:
- web: `web`, `web-sub`
- worker: `worker`, `worker-reader` (blocking reads)
- simulator: `simulator`, `simulator-sub`
- seed: `seed`

Redis in compose has persistence off (`--save "" --appendonly no`).

## 4. Worker (`apps/worker`)

### 4.1 Entry and loop

Entry `src/main.ts` (286 lines). Startup order:
1. `loadRootEnv()`, `loadConfig()` (`src/config.ts`), pino logger `worker`.
2. Postgres pool `getDb({max: 6, applicationName: 'fms-worker'})`.
3. `ensureGroups`, then `loadContext`.
4. `Processor` is created and restored from `worker:state`.
5. `Dispatch.init` loads pending assign_fleet orders; `loadRitase` loads ritase for the current shift.
6. `installShutdown` closes in reverse order: stop loops, disconnect reader, `writer.flush(true)`, save state, quit Redis, close DB.

Consume loop:
1. `XREADGROUP GROUP worker <WORKER_CONSUMER> COUNT 2000 BLOCK 1000 STREAMS tlm:raw evt:ops`, first with id `0` (pending entries), then `>`.
2. Each entry is checked with zod (`telemetryV1Schema` / `opsEventSchema`). Invalid entries are ACKed and skipped.
3. Entries are sorted by `ts`, with ops first on ties, then processed.
4. `writer.flush()`, then XACK in chunks of 1,000.

Live mode means reading `>` with fewer than 1,000 entries in the batch.

Scripts: dev `tsx watch src/main.ts`; build `scripts/bundle-app.mjs` (esbuild) to `dist/main.js` plus `dist/seed.js` (the seed is bundled into the worker image). Dependencies: @fms/db, @fms/domain, @fms/shared, ioredis 6.0.0, pino 10.4.0, zod 4.6.7.

### 4.2 Processors

| File               | Lines | Role                                                                                                                                                                                                                                                          | Consumes                                        | Writes                                                                                                                                                                                    | Publishes                                            |
| ------------------ | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `src/processor.ts` | 849   | Turns telemetry and ops into derived data; keeps per-unit state in memory; uses domain `TelemetryInterpreter`                                                                                                                                                 | TelemetryV1, OpsEvent, 5 s offline check        | listed below                                                                                                                                                                              | zone, cycle, alert, alert_updated, breakdown_updated |
| `src/dispatch.ts`  | 257   | Order acks and completion (first valid cycle in new fleet; arrival at workshop/fuel station geofence); rebalance suggestions every 60 s of sim time (domain `suggestRebalance`)                                                                               | order_acked, cycles, facility entry, 10 s timer | dispatch_order (ack/in_progress/completed); fleet_assignment (close + insert on assign_fleet ack); dispatch_suggestion (insert, expire); alert (dispatch_suggestion; dismissed on expiry) | order_updated, suggestion, alert                     |
| `src/writer.ts`    | 165   | DbWriter: sequential job queue; telemetry batched 2,000 rows per INSERT via `jsonb_to_recordset` with ON CONFLICT DO NOTHING; fuel_hourly aggregate as an additive upsert, flushed when 10 s have passed or when forced. Job errors are logged and swallowed. | jobs                                            | telemetry, fuel_hourly                                                                                                                                                                    | none                                                 |
| `src/kpi.ts`       | 163   | `computeKpi`: 7 SQL aggregates (cycle, shift_target, unit_state_log x unit, fuel_hourly x fleet, overspeed today, open alerts, per-fleet percentile_cont) plus live match factor, queue and hang per fleet                                                    | 10 s timer                                      | shift_target (`ensureShiftTargets` on shift change)                                                                                                                                       | main.ts publishes the result                         |
| `src/context.ts`   | 249   | Static context; `reloadGeofences`, `reloadRules`                                                                                                                                                                                                              | startup, geofence_changed, rules_changed        | none                                                                                                                                                                                      | none                                                 |
| `src/config.ts`    | 23    | env schema                                                                                                                                                                                                                                                    |                                                 |                                                                                                                                                                                           |                                                      |

processor.ts writes:
- unit_state_log: closes and opens intervals, split at shift boundaries.
- telemetry: one row per unit every N seconds.
- fuel_hourly
- geofence_event
- cycle: insert, then update when the cycle closes.
- overspeed_event
- alert + alert_activity, for these types:

| Alert type                     | Notified roles                                              |
| ------------------------------ | ----------------------------------------------------------- |
| overspeed                      | `rules.overspeed.notify_roles`                              |
| idle                           | dispatcher                                                  |
| fuel_anomaly, tamper           | dispatcher, maintenance                                     |
| fuel_anomaly, refuel deviation | dispatcher, maintenance, manager                            |
| geofence_violation             | `rules.geofence_restricted_alert_roles`                     |
| breakdown                      | dispatcher, maintenance, + safety when the category says so |
| offline                        | dispatcher                                                  |

- breakdown: insert for sim reports, stage update, resolve.
- refuel_event
- weather_log (writes on `weather_changed`; also reads it for rain hours in the KPI, `kpi.ts` via `rainTime`)

context.ts reads:
- Tables: unit, equipment_model, fleet_assignment, unit_roster, fleet, material, geofence, road_segment, road_node, site_setting.
- Files: `data/master/units.json` (initial status) and site.json.

Tables the worker writes (14): unit_state_log, telemetry, fuel_hourly, geofence_event, cycle, overspeed_event, alert, alert_activity, breakdown, refuel_event, weather_log, dispatch_order, fleet_assignment, dispatch_suggestion. Plus shift_target and unit_state_daily, and DELETE on telemetry.

### 4.3 Scheduled work

All of these are `setInterval` in main.ts. There is no cron and no pg-boss. Intervals are wall clock; the logic uses sim time.

| Loop                | Interval                          | Does                                                                                                                |
| ------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| positions           | 1 s                               | pipeline: PUBLISH `units`, SET live:snapshot, SET live:unit:{id} EX 300                                             |
| offline check       | 5 s                               | `checkOffline(simNow)`: after `rules.offline.timeout_s` without data, writes unit_state_log offline + offline alert |
| suggestion evaluate | 10 s (acts every 60 s sim time)   | `dispatch.evaluate`                                                                                                 |
| KPI                 | 10 s (also when live mode starts) | `computeKpi`, then SET live:kpi:shift + PUBLISH `kpi`                                                               |
| flush + state       | 30 s                              | `writer.flush(true)` + SET worker:state                                                                             |
| state-daily rollup  | 5 min (also when caught up)       | `refreshStateDaily` -> unit_state_daily (closed production days, 1 h grace, last 2 re-done)                         |
| retention + ANALYZE | 1 h (also at start)               | `DELETE FROM telemetry WHERE ts < simNow - TELEMETRY_RETENTION_DAYS`, then `ANALYZE`                                |

### 4.4 Size and tests

- Files over 300 lines: `src/processor.ts` 849. Close to 300: main.ts 286, dispatch.ts 257, context.ts 249.
- Tests: 0. `vitest.config.ts` exists but there are no test files.

## 5. Simulator (`apps/simulator`)

### 5.1 Files (src)

| File                   | Lines |
| ---------------------- | ----- |
| main.ts (entry)        | 171   |
| publisher.ts           | 82    |
| engine.ts              | 1,712 |
| movement.ts            | 166   |
| rng.ts                 | 55    |
| world.ts               | 117   |
| interpreter-factory.ts | 24    |
| config.ts              | 36    |
| check.ts               | 175   |
| engine.test.ts         | 68    |

Scripts: dev (`tsx watch`), build (esbuild bundle `dist/main.js`), start, `sim:check`. Dependencies: @fms/domain, @fms/shared, ioredis, pino, zod. It has no DB dependency.

### 5.2 Entry (main.ts)

1. Two Redis connections. `SIM_ENABLED=false` means it logs and idles.
2. `loadWorld()` reads `data/` only (`world.ts`).
3. Start point: if `SIM_START_TIME` is not set and the `sim:state` snapshot is less than 6 h behind, restore it. Otherwise start a new engine at the start of the current shift.
4. Warm-up: fast-forward in 60 s sim chunks and flush after each. Every 10 chunks it publishes the clock, saves the snapshot, and waits while worker lag > 60,000 (`XINFO GROUPS tlm:raw` field `lag`, a Redis 7 feature).
5. Catch up to the wall clock.
6. Live loop, 1 tick per real second:
   - Apply queued commands; `reset` also DELs sim:state.
   - Advance by `speed` sim-seconds, with a fractional carry.
   - Flush, publish the clock, and save a snapshot every 30 s.

### 5.3 Engine (`engine.ts`)

- Pure, with no IO. Output goes through `Sink {telemetry, ops}`.
- 38 units, 18 phases, 5 behaviours (truck, loader, dozer, patrol, parked).
- Physical model:
  - Fleet and dump queues.
  - Speed from grade, limits and operator profile.
  - Fuel model with flow in/out and a totalizer.
  - GPS noise.
  - Payload: from a payload meter where fitted, otherwise sent at dump.
  - When a unit is offline, samples are buffered and sent later with their original ts.
- Behaviour:
  - Emulates operators: dispatch orders are auto-accepted after 4 to 10 s unless a real tablet is attached.
  - Random breakdowns and idles (`SIM_RANDOM_EVENTS`) and random weather.
  - Scenario steps.
  - Snapshot/restore as JSON.
  - Seeded PRNG per unit.

### 5.4 What it emits

- To `tlm:raw`: TelemetryV1 `{v:1, source:'sim', deviceId, unitId, ts, lat, lon, speedKmh, headingDeg, gpsFix, ignition, hm, fuelInLph?, fuelOutLph?, fuelTotalL?, payload?, dms?: 'drowsy'|'fatigue'}`, one message per unit every `SIM_EMIT_INTERVAL_S` sim-seconds.
- To `evt:ops`: status_set, breakdown_reported, breakdown_updated, refuel_recorded, order_acked. Actors are sim_operator, sim_mechanic, fuelman.
- To `sim:clock` (hash) and `ui:events` (clock).
- It never writes to the DB.

### 5.5 Scenarios

9 scenarios in `data/master/demo-scenarios.json`:

| ID     | Title                      | Runs in                                                  |
| ------ | -------------------------- | -------------------------------------------------------- |
| SCN-01 | Ban pecah di KM 5          | sim (`engine.runScenario`)                               |
| SCN-02 | Overspeed HR-02            | sim                                                      |
| SCN-03 | Selisih BBM DT-106         | sim                                                      |
| SCN-04 | Hujan, semua standby       | web (`apps/web/src/server/modules/demo/demo.service.ts`) |
| SCN-05 | Antri panjang EX-02        | web -> worker                                            |
| SCN-06 | Aktifkan EX-05             | web                                                      |
| SCN-07 | Masuk zona rawan longsor   | sim                                                      |
| SCN-08 | Sinyal hilang              | web -> cmd offline                                       |
| SCN-09 | Jadwal peledakan Pit Utara | web                                                      |

### 5.6 Config/env (`config.ts`)

| Var                 | Default / range              |
| ------------------- | ---------------------------- |
| REDIS_URL           | required                     |
| SIM_ENABLED         | true                         |
| SIM_SPEED           | 1 (0.25..60)                 |
| SIM_START_TIME      | empty = now; ISO with offset |
| SIM_SEED            | 42                           |
| SIM_RANDOM_EVENTS   | true                         |
| SIM_RANDOM_WEATHER  | false                        |
| SIM_EMIT_INTERVAL_S | 2 (1..10)                    |
| LOG_LEVEL           | info                         |

It also reads FMS_ROOT and SITE_CONFIG_PATH via shared config.

### 5.7 Size

Files over 300 lines: `src/engine.ts` 1,712.

### 5.8 `make sim-check`

Chain: `make sim-check` -> `pnpm sim:check` -> `pnpm --filter @fms/simulator sim:check` -> `tsx src/check.ts`.

What it does:
- Runs one full shift in memory, with no Redis and no DB.
- Uses SimEngine plus `interpreterFromWorld`, which is the same domain interpreter the worker uses but built from data files.
- Advances in 60 s chunks and sorts samples before interpreting them.

It prints, per fleet:
- ritase per truck, cycle time, queue per cycle, production per shift, each against `data/master/fleets.json > calibration` with a ±10% verdict
- fuel ratio

And overall:
- totals (OB spec about 11,600 BCM, coal about 1,980 t)
- overspeed count (target 2 to 6), idle count, suspect reasons, ops counts

Flags:
- `--shift=DS|NS`
- `--date=YYYY-MM-DD` (default 2026-11-05)
- `--random`
- `--strict`: exit 1 if any value is outside ±10%
- `--verbose`

Seed comes from `SIM_SEED` (default 42). Documented speed: a 12 h shift runs in about 18 s.

## 6. Packages

### 6.1 `packages/domain`

2,058 lines in 13 source files; 8 test files / 52 tests / 609 lines. Exports: `.` (index re-exports 11 modules) and subpaths `./location` and `./pit`. Pure functions with no IO.

Dependencies: @fms/shared, date-fns 4.4.0, @date-fns/tz 1.5.0, @turf/turf 7.4.0. Overall about 51 functions, 7 classes, 13 constants, about 48 types.

Exports by file:
- `shift.ts`: DEFAULT_SHIFTS, shiftAt, shiftByDate, previousShift, shiftProgress, siteDate, startOfSiteDay.
- `time-model.ts`: computeTimeModel(s, rainStandbyS = 0) (PA/MA/UA/EU/EWH; `rainStandbyS` = standby in rain hours, UA = W / (W + S - SRain)), sumStatusSeconds, timeBucket.
- `match-factor.ts`: JOB_EFF, MF_BAND, matchFactor, classifyMatchFactor, productivityPerHour, queueMinPerCycle, loaderHangMinPerCycle, fleetFigures, suggestRebalance.
- `fuel.ts`: fuelRatio, fuelRateLph, refuelDeviationPct, standardDeviationPct, burnedLph, isTamperSuspect.
- `overspeed.ts`: OVERSPEED_LABEL, DEFAULT_OVERSPEED_RULES, overspeedSeverity, safetyScore.
- `detectors.ts` (409 lines): OverspeedDetector, IdleDetector, CycleTracker, DEFAULT_CYCLE_RULES.
- `interpreter.ts` (414 lines): TelemetryInterpreter (stateful per unit, snapshot/restore), prepareRoads, DEFAULT_INTERPRETER_RULES.
- `geofence-index.ts`: GeofenceIndex (point-in-polygon in memory).
- `geo.ts`: LocalProjection, SITE_ORIGIN, dist, headingDeg, pointInRing, distToSegment, bboxOf, inBBox.
- `graph.ts`: RoadGraph (Dijkstra, routeVia, buildPath), pointAt, nextCorner.
- `location.ts` (subpath): createLocator, MAIN_ROAD (labels like "HR-01 KM 3,2").
- `pit.ts` (subpath): pitAt(lon, lat, pits), PitArea (pit name containing a point, null outside every pit; used by the Dispatch board header).
- `format.ts`: global locale resolver (setLocaleResolver, currentLocale), LOCALE, SITE_TZ, TZ_LABEL, EMPTY, localUnit, and 13 fmt* functions.

### 6.2 `packages/shared`

914 lines in 12 source files; 3 test files / 9 tests. Exports: `.`, `./config`, `./master`, `./redis`, `./runtime`.

- `channels.ts`: STREAMS, STREAM_MAXLEN, CONSUMER_GROUPS, CHANNELS, KEYS.
- `telemetry.ts`: telemetryV1Schema, STREAM_DATA_FIELD = 'd'.
- `events.ts`: opsEventSchema (14 types), simCommandSchema (15 commands).
- `ui-events.ts`: types UnitLite, ClockEvent, UnitLive, FleetLive, KpiShift, AlertLite, UiEvent.
- `domain-enums.ts`:

| Enum               | Size |
| ------------------ | ---- |
| UNIT_STATUSES      | 6    |
| UNIT_ACTIVITIES    | 11   |
| UNIT_CLASSES       | 7    |
| ROLES              | 5    |
| SHIFT_CODES        | 2    |
| ALERT_TYPES        | 13   |
| ALERT_SEVERITIES   | 3    |
| WEATHER_CONDITIONS | 5    |
| ORDER_KINDS        | 7    |

- `site-config.ts`: siteConfigSchema for `data/master/site.json`.
- `site-settings.ts`: ruleOverridesSchema, targetOverridesSchema, mergeRules, applySettings, assignRulesInPlace, EMPTY_SETTINGS.
- Config loader `config.ts`:
  - `resolveRepoPath`: uses `FMS_ROOT`, or walks up from cwd until it finds `data/master/site.json`.
  - `readJsonFile` (cached in a Map), `readValidated`, `loadSiteConfig` (uses `SITE_CONFIG_PATH`), `clearConfigCache`.
  - `loadRootEnv` loads the repo-root `.env` with `process.loadEnvFile` without overriding vars already set.
- `master.ts`: zod schemas for master files, plus `masterFiles` (10 loaders) and `siteFiles` (7 loaders).
- `redis.ts`: createRedis.
- `runtime.ts`: installShutdown (SIGINT/SIGTERM, closers in reverse order, 10 s timeout).

### 6.3 `packages/db`

1,575 lines in 11 source files; 1 test.

- `client.ts`: createDb with postgres.js 4.0.0:
  - camelCase column transform in the driver; `undefined` becomes null.
  - numeric (OID 1700) and int8 parsed to number; date kept as string.
  - application_name, `TimeZone: UTC`, idle_timeout 30, connect_timeout 10, max default 10.
  - Also exports getDb (singleton from DATABASE_URL), closeDb, and types Db and DbTx.
  - Pool sizes in use: web 10, worker 6, seed 4.
- `sql-helpers.ts`: geomFromGeoJson, pointGeom.
- `repo/alerts.ts`: insertAlert (also inserts alert_activity 'created'), resolveAlertsByRef, resolveOpenAlerts, toAlertLite, ALERT_COLUMNS.
- `repo/breakdowns.ts`: insertBreakdown, latestOpenBreakdownId, resolveBreakdown.
- `repo/settings.ts`: loadSettings, saveSetting, ensureShiftTargets.
- `repo/site-geo.ts`: loadRoadSegments, loadRoadNodes, loadGeofences.
- `repo/state-daily.ts`: productionDayStart, refreshStateDaily, stateSeconds (composes fragments over unit_state_daily and unit_state_log).
- `seed/run.ts` (81 lines): `pnpm seed`; `--only=master` skips history. Steps:
  1. One transaction: `TRUNCATE` all 36 tables `RESTART IDENTITY CASCADE`, then seedMaster.
  2. Clear Redis: DEL tlm:raw, evt:ops, sim:state, sim:clock, worker:state, and `KEYS live:*`.
  3. seedHistory in one transaction.
  4. refreshStateDaily, then `ANALYZE`.
  - Env: HISTORY_DAYS (30), SIM_SEED (42), REDIS_URL optional.
- `seed/master.ts` (328 lines) writes:

| Table              | Rows / notes                                                   |
| ------------------ | -------------------------------------------------------------- |
| app_user           | 5                                                              |
| material           | active commodity profile                                       |
| equipment_model    |                                                                |
| unit               | 38                                                             |
| operator           | 80 incl. staff; pin_hash, sim_profile                          |
| unit_roster        | 76                                                             |
| delay_code         | 18                                                             |
| breakdown_category | 9                                                              |
| road_node          | 22                                                             |
| road_segment       | 21                                                             |
| km_marker          |                                                                |
| geofence           | 31, via ST_Multi                                               |
| route              | 37; geom = ST_LineMerge(ST_Collect) of segments                |
| camera             |                                                                |
| fleet              | 5                                                              |
| fleet_assignment   | dump trucks                                                    |
| shift_target       | history period, today and tomorrow                             |
| conversation       | broadcast:all, broadcast:F1..F5, unit:<id> for 36 tablet units |

- `seed/history.ts` (759 lines): a deterministic PRNG generator for D-30 history with source `backfill`. Writes unit_state_log, cycle, fuel_hourly, refuel_event, breakdown, overspeed_event, alert, alert_activity, weather_log.
- `data/` inputs:
  - `data/master/`: users, commodity-profiles, equipment-models, units, operators, delay-codes, breakdown-categories, fleets, site, quick-messages, demo-scenarios (.json).
  - `data/site/`: road-nodes, road-network, km-markers, geofences, cameras (.geojson), routes.json, site-meta.json.
  - Static map files (contours, site-layout, basemap webp, glyphs) are copied to `apps/web/public/map` by `apps/web/scripts/sync-assets.mjs`.
  - Generated by `tools/site/generate_site.py` (901 lines) and `tools/master/generate_master.py` (572) via `make site-data`.

## 7. Database

### 7.1 Migrations

`infra/db/migrations`, dbmate format with `-- migrate:up` / `-- migrate:down`, `DBMATE_NO_DUMP_SCHEMA=true`.

| File                                  | Lines | Purpose                                                                                        |
| ------------------------------------- | ----- | ---------------------------------------------------------------------------------------------- |
| `20261101000000_init.sql`             | 496   | `CREATE EXTENSION postgis`; 34 tables, 2 views, all indexes; down drops everything             |
| `20261102000000_unit_state_daily.sql` | 20    | rollup table `unit_state_daily` (unique NULLS NOT DISTINCT) + index `unit_state_log_ended_idx` |
| `20261103000000_site_setting.sql`     | 14    | `site_setting` (key CHECK rules/targets, jsonb value)                                          |

### 7.2 Tables (36)

| Table               | PK                                                       | Geometry (4326)                | Written by                                                     | Notes                                                       |
| ------------------- | -------------------------------------------------------- | ------------------------------ | -------------------------------------------------------------- | ----------------------------------------------------------- |
| app_user            | text id (= username)                                     |                                | seed                                                           | role CHECK                                                  |
| material            | text code                                                |                                | seed                                                           |                                                             |
| equipment_model     | text id                                                  |                                | seed                                                           | specs jsonb                                                 |
| unit                | text id (DT-101)                                         |                                | seed                                                           | devices jsonb                                               |
| operator            | text id (OPR-1001, STF-01)                               |                                | seed                                                           | pin_hash, sim_profile (never sent to clients)               |
| unit_roster         | (unit_id, crew)                                          |                                | seed                                                           |                                                             |
| delay_code          | text code                                                |                                | seed                                                           |                                                             |
| breakdown_category  | text code                                                |                                | seed                                                           | mttr_min int4range                                          |
| road_node           | text id                                                  | Point                          | seed                                                           |                                                             |
| road_segment        | text id (E01)                                            | LineString, GiST               | seed                                                           |                                                             |
| km_marker           | text id                                                  | Point                          | seed                                                           | never read by code                                          |
| geofence            | text id (GF-LZ-01)                                       | MultiPolygon, GiST             | seed, API geofences, demo                                      | editor ids = max()+1                                        |
| route               | text id (R-F1-HAUL, R-C-NN)                              | LineString (nullable)          | seed, API routes                                               | node_ids text[]; FK to fleet DEFERRABLE                     |
| camera              | text id                                                  | Point                          | seed                                                           | never read by code                                          |
| fleet               | text id (F1)                                             |                                | seed, API dispatch, demo                                       | calibration jsonb                                           |
| fleet_assignment    | bigint identity                                          |                                | seed, worker, demo                                             | partial unique on open row                                  |
| operator_session    | bigint identity                                          |                                | API tablet                                                     | p2h jsonb                                                   |
| unit_state_log      | bigint identity                                          |                                | worker, seed                                                   | partial unique on open row                                  |
| telemetry           | (unit_id, ts)                                            | Point                          | worker (+ retention DELETE)                                    | BRIN on ts; not partitioned                                 |
| geofence_event      | bigint identity                                          |                                | worker                                                         |                                                             |
| cycle               | bigint identity                                          |                                | worker, seed                                                   |                                                             |
| fuel_hourly         | (unit_id, hour_start)                                    |                                | worker (additive upsert), seed                                 |                                                             |
| refuel_event        | bigint identity                                          | Point                          | worker, seed                                                   |                                                             |
| overspeed_event     | bigint identity                                          | Point (GiST) + path LineString | worker, seed, API safety PATCH                                 |                                                             |
| breakdown           | bigint identity                                          | Point                          | API, worker, seed                                              |                                                             |
| alert               | bigint identity                                          | Point                          | worker, API (alerts, breakdowns, safety, dispatch, demo), seed | target_roles text[], GIN                                    |
| alert_activity      | bigint identity                                          |                                | worker, API, seed                                              | ON DELETE CASCADE                                           |
| conversation        | text id (`unit:DT-204`, `broadcast:all`, `broadcast:F2`) |                                | seed, API chat                                                 |                                                             |
| message             | bigint identity                                          |                                | API chat/tablet                                                |                                                             |
| dispatch_suggestion | bigint identity                                          |                                | worker, API dispatch, demo                                     | unit_ids text[]                                             |
| dispatch_order      | bigint identity                                          |                                | API dispatch, worker, demo                                     | target jsonb                                                |
| shift_target        | (shift_date, shift_code, material_code)                  |                                | seed, worker, API settings                                     |                                                             |
| weather_log         | bigint identity                                          |                                | worker, seed                                                   | read by `rainTime` (KPI, Ringkasan, unit tab, weather menu) |
| audit_log           | bigint identity                                          |                                | API auth, geofences, routes, settings                          |                                                             |
| unit_state_daily    | no PK (UNIQUE NULLS NOT DISTINCT)                        |                                | worker, seed                                                   | needs PG15+                                                 |
| site_setting        | text key                                                 |                                | API settings                                                   | read by worker                                              |

- PK totals: 16 text natural codes, 15 bigint identity, 4 composite natural, 1 none. No uuid, no serial.
- Geometry: 12 columns in 11 tables, all SRID 4326. GiST indexes: 3. BRIN: 1.
- Views (both unused by code): `v_unit_last_position`, `v_production_shift`.
- Extensions: postgis only.
- PostGIS function use in TS: ST_SetSRID 13, ST_MakePoint 9, ST_AsGeoJSON 7, ST_GeomFromGeoJSON 5, ST_X/ST_Y 4 each, ST_Multi 3, ST_IsValid 2, ST_GeomFromText, ST_Collect, ST_LineMerge, ST_Reverse 1 each. There are no spatial predicates in SQL; containment is checked in memory (domain GeofenceIndex).

## 8. Env vars

| Var                                                                                                          | Default                                          | Read in                                                                                                   |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| NODE_ENV                                                                                                     | development                                      | `apps/web/src/server/env.ts`; set to production in Dockerfiles                                            |
| DATABASE_URL                                                                                                 | required                                         | web env.ts (validation), `packages/db/src/client.ts` getDb, worker `src/config.ts`, seed                  |
| REDIS_URL                                                                                                    | required                                         | web env.ts, `packages/shared/src/redis.ts`, worker config.ts, simulator config.ts, seed run.ts (optional) |
| SESSION_SECRET                                                                                               | required, min 32                                 | web env.ts -> session.ts                                                                                  |
| COOKIE_SECURE                                                                                                | false                                            | web env.ts -> session.ts (missing from .env.example)                                                      |
| TRUST_PROXY                                                                                                  | false                                            | web env.ts -> auth.controller.ts                                                                          |
| DEMO_PANEL_ENABLED                                                                                           | true                                             | web env.ts -> demo.controller.ts, (app)/layout.tsx                                                        |
| LOG_LEVEL                                                                                                    | info                                             | web env.ts + `apps/web/src/server/logger.ts` (direct), worker config.ts, simulator config.ts              |
| FMS_ROOT                                                                                                     | (Docker: /app)                                   | `packages/shared/src/config.ts`                                                                           |
| SITE_CONFIG_PATH                                                                                             | data/master/site.json                            | `packages/shared/src/config.ts`                                                                           |
| WEB_PORT                                                                                                     | 3200                                             | `apps/web/package.json` dev/start, Makefile `lan-ip`                                                      |
| WEB_DOCKER_PORT                                                                                              | 3200 (opsional)                                  | `docker-compose.yml` port web di host, Makefile `lan-ip` (dibaca duluan)                                  |
| HOSTNAME, PORT, NEXT_TELEMETRY_DISABLED, TZ=UTC                                                              |                                                  | `apps/web/Dockerfile` (web); TZ also in worker and simulator Dockerfiles and compose                      |
| TELEMETRY_RETENTION_DAYS                                                                                     | 3 (1..90)                                        | worker config.ts                                                                                          |
| TELEMETRY_SAVE_INTERVAL_S                                                                                    | 5 (1..60)                                        | worker config.ts                                                                                          |
| WORKER_CONSUMER                                                                                              | worker-1                                         | worker config.ts                                                                                          |
| SIM_ENABLED, SIM_SPEED, SIM_START_TIME, SIM_SEED, SIM_RANDOM_EVENTS, SIM_RANDOM_WEATHER, SIM_EMIT_INTERVAL_S | see 5.6                                          | `apps/simulator/src/config.ts`; SIM_SEED also in check.ts and seed run.ts                                 |
| HISTORY_DAYS                                                                                                 | 30                                               | `packages/db/src/seed/run.ts`                                                                             |
| POSTGRES_USER / PASSWORD / DB / PORT                                                                         | fms / fms_dev_pw / fms / 5433                    | docker-compose.yml, Makefile                                                                              |
| REDIS_PORT                                                                                                   | 6380                                             | compose                                                                                                   |
| FMS_IMAGE_PREFIX, FMS_IMAGE_TAG                                                                              | ghcr.io/perspective-team/perspective-fms, latest | compose                                                                                                   |
| DBMATE_MIGRATIONS_DIR, DBMATE_NO_DUMP_SCHEMA                                                                 | /db/migrations, true                             | compose migrate service                                                                                   |
| CI, BASE_URL, ONLY                                                                                           |                                                  | `playwright.config.ts`, `scripts/capture.mjs`                                                             |
| APP_URL                                                                                                      |                                                  | in .env.example only, never read                                                                          |

Compose's `x-app-env` overrides DATABASE_URL and REDIS_URL (in-network hosts) and TZ for the app containers.

## 9. Ops

### 9.1 Makefile targets (25)

| Target          | Does                                                                     |
| --------------- | ------------------------------------------------------------------------ |
| help            | list targets                                                             |
| .env            | copy .env.example                                                        |
| up              | db + redis + migrate                                                     |
| down            | stop all containers                                                      |
| restart         | down + up                                                                |
| logs, ps        | container logs / status                                                  |
| psql, redis-cli | shells into db / redis                                                   |
| migrate         | dbmate `--wait up`                                                       |
| migrate-status  | dbmate status                                                            |
| migrate-new     | `name=` new migration                                                    |
| db-reset        | down -v + up                                                             |
| seed            | `pnpm seed`                                                              |
| reset           | db-reset + seed                                                          |
| dev             | up + `pnpm dev`, running all 3 apps in parallel on the laptop            |
| demo            | up + `compose --profile app up -d --build` + lan-ip                      |
| demo-down       | stop the app profile                                                     |
| deploy          | up + pull worker/simulator/web from GHCR + `up --no-build` + image prune |
| seed-docker     | `compose run worker node dist/seed.js`                                   |
| lan-ip          | print LAN address for tablets                                            |
| capture         | `pnpm capture` (Playwright screenshots)                                  |
| check           | `pnpm check` = typecheck + biome lint + vitest                           |
| sim-check       | `pnpm sim:check`                                                         |
| site-data       | the 2 Python generators                                                  |

### 9.2 Docker compose (`docker-compose.yml`, project `perspective-fms`)

| Service                 | Image                                                           | Key settings                                                                          |
| ----------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| db                      | `imresamu/postgis:16-3.4` (multi-arch build of postgis/postgis) | shm_size 256mb, mem 1g, `127.0.0.1:5433:5432`, volume db_data, healthcheck pg_isready |
| redis                   | `redis:7-alpine`                                                | `--save "" --appendonly no`, mem 512m, `127.0.0.1:6380:6379`, healthcheck ping        |
| migrate (profile tools) | `ghcr.io/amacneil/dbmate:2`                                     | mounts `./infra/db:/db`, command `--wait up`                                          |
| worker (profile app)    | `${FMS_IMAGE_PREFIX}-worker:${FMS_IMAGE_TAG}`                   | mem 1536m                                                                             |
| simulator (profile app) | `...-simulator:...`                                             | mem 512m; depends on redis healthy + worker started                                   |
| web (profile app)       | `...-web:...`                                                   | mem 1g, port 3200                                                                     |

### 9.3 Dockerfiles (3, all node:24-alpine multi-stage)

- `pnpm fetch` runs before `COPY . .`, with a BuildKit cache mount `fms-pnpm-store`. All three copy `data/` into the runtime image, set `FMS_ROOT=/app` and run as USER node.
- `apps/web/Dockerfile`: Next standalone build with cache mount `fms-web-next-cache`; HEALTHCHECK wget `/api/health`; `CMD node apps/web/server.js`.
- `apps/worker/Dockerfile`: esbuild bundle + `pnpm deploy --prod --legacy`; `dist/main.js` + `dist/seed.js`.
- `apps/simulator/Dockerfile`: same pattern as the worker.

### 9.4 GitHub workflows (1)

`.github/workflows/docker.yml` "Build images":
- Triggers: push to main (ignores docs/** and *.md), PR to main, workflow_dispatch.
- Job `check`: service `postgres:16-alpine` (no PostGIS) on port 5433; `pnpm install --frozen-lockfile`; `pnpm check`. No migrations are run.
- Job `image` (not on PRs): matrix web/worker/simulator; buildx; GHCR push of `linux/amd64` with tags `latest` + `sha-xxxxxxx`; gha cache. Actions are pinned by SHA.

### 9.5 Toolchain

- Node >= 24, pnpm 12.15.0, TypeScript 7.0.2, vitest 5.0.5, biome 2.6.4, playwright 1.64.1, esbuild 0.28.2, tsx 4.23.15.
- Runtime libraries: next 16.4.6, react 19.3.1, iron-session 9.0.1, bcryptjs 3.0.3, ioredis 6.0.0, postgres 4.0.0, pino 10.4.0, zod 4.6.7, exceljs 4.4.0.

## 10. Tests

Root `vitest.config.ts` uses `projects: ['packages/*', 'apps/*']`.

| Location                                                                                           | Files | Tests                                                                                                     |
| -------------------------------------------------------------------------------------------------- | ----- | --------------------------------------------------------------------------------------------------------- |
| `packages/domain/src/*.test.ts`                                                                    | 8     | 52 (detectors 10, format 7, match-factor 7, shift 7, graph 6, location 6, fuel-overspeed 5, time-model 4) |
| `packages/shared/src/*.test.ts`                                                                    | 3     | 9 (channels 3, config 2, site-settings 4)                                                                 |
| `packages/db/src/client.test.ts`                                                                   | 1     | 1 (needs a live Postgres at DATABASE_URL or localhost:5433)                                               |
| `apps/simulator/src/engine.test.ts`                                                                | 1     | 2 (3 h sim + interpreter integration; snapshot/restore)                                                   |
| `apps/web/src/server/realtime/sse.test.ts`                                                         | 1     | 2                                                                                                         |
| apps/worker                                                                                        | 0     | 0                                                                                                         |
| Web libs used by the server: `lib/live/filter.test.ts`, `lib/nav.test.ts`, `lib/i18n/i18n.test.ts` | 3     | 2 + 3 + 8 = 13                                                                                            |
| Frontend only: `components/playback/track.test.ts`, `lib/live/store.test.ts`                       | 2     | 8                                                                                                         |
| Playwright `e2e/smoke.spec.ts`, `e2e/i18n.spec.ts`                                                 | 2     | 6 + 5 = 11 (app must be running)                                                                          |

Totals: Vitest 19 files / 87 tests; backend core 14 files / 66 tests. There are no route, controller, repository, migration or worker tests.

## 11. Line counts (TS, non-test)

| Part                | Lines  | Files                                                                                  |
| ------------------- | ------ | -------------------------------------------------------------------------------------- |
| apps/web backend    | 5,371  | `src/server/**` 4,833 (63 files) + `src/app/api/**` 475 (62 files) + `src/proxy.ts` 63 |
| apps/worker/src     | 1,992  | 7                                                                                      |
| apps/simulator/src  | 2,538  | 9                                                                                      |
| packages/domain/src | 2,058  | 13                                                                                     |
| packages/db/src     | 1,575  | 11                                                                                     |
| packages/shared/src | 914    | 12                                                                                     |
| Total               | 14,448 |                                                                                        |

Web module totals:

| Module                                                                | Lines |
| --------------------------------------------------------------------- | ----- |
| reports                                                               | 1,078 |
| tablet                                                                | 468   |
| dispatch                                                              | 467   |
| breakdowns                                                            | 333   |
| routes                                                                | 319   |
| geofences                                                             | 309   |
| chat                                                                  | 284   |
| demo                                                                  | 245   |
| alerts                                                                | 235   |
| units                                                                 | 207   |
| auth                                                                  | 151   |
| settings                                                              | 130   |
| master                                                                | 117   |
| site                                                                  | 34    |
| server core (auth, http, env, ops, realtime, redis, db, i18n, logger) | 456   |

Coupled frontend libs used by the backend: `lib/i18n/en.ts` 1,124, `lib/nav.ts` 193, `lib/i18n/index.ts` 96, `lib/orders.ts` 53 (type import), `lib/live/filter.ts` 12.

Non-TS backend assets: migrations 530 lines SQL; Python generators 1,473; `scripts/bundle-app.mjs` 30; `apps/web/scripts/sync-assets.mjs` 31.

Backend files over 300 lines:

| File                                                        | Lines |
| ----------------------------------------------------------- | ----- |
| `apps/simulator/src/engine.ts`                              | 1,712 |
| `apps/worker/src/processor.ts`                              | 849   |
| `packages/db/src/seed/history.ts`                           | 759   |
| `packages/domain/src/interpreter.ts`                        | 414   |
| `packages/domain/src/detectors.ts`                          | 409   |
| `apps/web/src/server/modules/reports/reports.controller.ts` | 374   |
| `apps/web/src/server/modules/reports/reports.repository.ts` | 338   |
| `packages/db/src/seed/master.ts`                            | 328   |

Also over 300, not TS or frontend: `infra/db/migrations/20261101000000_init.sql` 496, `tools/site/generate_site.py` 901, `tools/master/generate_master.py` 572, `apps/web/src/lib/i18n/en.ts` 1,124.

## 12. Port notes (Fastify + Kysely + pg-boss)

1. **Stateful stream worker.** The worker keeps per-unit detector and interpreter state in memory and dedupes with `seenOps`. It reads 2 streams in one ordered XREADGROUP, sorted by ts. State is snapshotted to Redis `worker:state`. Only the timers map to pg-boss. 5 of the 7 loops run more often than once a minute (1, 5, 10, 10, 30 s), while pg-boss schedules are cron based and minute-level (please check this against your pg-boss version).
2. **Simulated clock.** "Now" comes from Redis `sim:clock` (`siteNow` in the API, `simNow` in the worker). API services write that sim time into DB rows (orders, sessions, messages, alert actions, breakdowns), and retention uses sim time too. So the API needs Redis on almost every write.
3. **No outbox.** Services write the DB (often outside a transaction) and then XADD or PUBLISH. The worker DbWriter logs and swallows job errors and then ACKs anyway. The `fuel_hourly` upsert adds values, so it is not safe to replay. (Migration plan item T4 already covers an outbox.)
4. **postgres.js-specific SQL.**
   - The driver does the camelCase transform and parses numeric/int8 to number and date to string.
   - The code uses `sql(rows)` bulk insert, `sql.json`, `sql.unsafe` column lists (ALERT_COLUMNS, ORDER_COLS) and nested fragments (`stateSeconds` wraps them in an object because postgres.js fragments can be awaited like promises).
   - Bulk inserts use `jsonb_to_recordset`. Transactions are cast as `tx as unknown as typeof sql`.
   - About 260 SQL keyword uses (SELECT/INSERT/UPDATE/DELETE/TRUNCATE): web 155, worker 44, packages/db 60.
   - Advanced SQL used: DISTINCT ON, percentile_cont WITHIN GROUP, FILTER, date_bin, generate_series LATERAL, int4range, `text[] = ANY`, NULLS NOT DISTINCT.
5. **Keys and IDs.** All master keys are text natural codes, and new editor geofence and route IDs come from max()+1 inside a transaction. `app_user.id` is the username and conversation ids are strings like `unit:DT-204`. The UUIDv7 decision in `docs/10-migration-plan.md` is still open.
6. **Backend imports frontend code.**
   - `@/lib/i18n` for `tr()` and the 1,124-line en.ts.
   - `@/lib/nav` for role checks keyed by UI menu keys; login also returns a frontend `redirectTo`.
   - `@/lib/live/filter` for SSE role filtering.
   - Locale comes from cookie `fms_lang` and lives in AsyncLocalStorage.
7. **Next.js coupling.** Controllers return `NextResponse` and read the session through `next/headers cookies()`, so the request is implicit. Gating happens in `proxy.ts`. Every server module has `import 'server-only'`, and routes use `RouteContext` types.
8. **Latent bug.** `PATCH /api/safety/overspeed/:id` publishes `alert_updated` with `{id, status}` (cast `as never`). `filterForRole` reads `targetRoles.includes`, which throws for every non-admin listener; the hub catches it, so the event is silently dropped for those clients.
9. **State inside the web process.** Demo `later()` uses `setTimeout` (180 s and 240 s, scaled by sim speed). There are in-process caches for the road graph, settings (10 s) and JSON files. The hub is held on `globalThis`. These break on restart or when running more than one instance; the demo timers fit pg-boss delayed jobs.
10. **Runtime file data.** The API reads `data/master/*.json` at runtime: users.json role_access, quick-messages, demo-scenarios, breakdown-categories, fleets, units, site.json. The worker reads units.json and site.json. The simulator reads files only. Every image ships `data/`.
11. **Auth decisions to make.**
    - Tablet PIN login has no rate limit (4-digit PINs; demo default 1234), and `/api/tablet/units` and `/api/tablet/roster` need no auth.
    - The demo endpoints, including reset, are open to any role while `DEMO_PANEL_ENABLED` is true, which is the default.
    - Both cookies share one secret.
    - The tablet SSE checks the session only when the client connects.
    - Rate-limit keys live outside channels.ts.
12. **SSE rewrite.** The current version uses Web Streams with byte-length backpressure, `data:`-only frames with no event names or ids, and a snapshot taken from Redis. In Fastify this needs Node stream backpressure (`reply.raw.write` returning false, then `drain`).
13. **Dead or unused parts.**
    - Events: ops `fleet_assigned` has no producer; `order_created` is ignored by the worker; cmd `assign_fleet` has no producer outside the simulator.
    - Duplicate route: `GET /api/dispatch/orders` returns the same payload as `/api/dispatch/board`.
    - Unread DB objects: both views, the camera and km_marker tables (weather_log is read since 20 Nov, see `rainTime`).
    - Env: `APP_URL` is unused; `COOKIE_SECURE` is read but undocumented.
14. **CI and tests.** CI uses Postgres without PostGIS and runs no migrations. There are no worker or API tests to preserve behaviour during the port. `make sim-check` (ritase, cycle time and production per fleet) is the only numeric guard.
15. **Throughput.** The worker is CPU-bound at about 4,500 msg/s on one core because of per-message Zod validation and processing. The simulator applies backpressure using `XINFO GROUPS` lag (Redis 7).
