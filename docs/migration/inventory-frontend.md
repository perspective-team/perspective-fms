# Frontend inventory: perspective-fms (summary first)

Made by a read-only scan on 2026-11-04 for the fe-fms migration. The full inventory follows the summary.

Added since the scan (12 Nov 2026, Unit list and detail): pages `/units` and `/units/[id]` (`components/units/`, tabs Kinerja, Fuel, Keselamatan, Perawatan, Riwayat; Riwayat moved from `components/live/unit-history.tsx`, so the history dialog on `/live` is gone and the unit panel has a "Buka detail" button), `/live?unit=ID` selects and follows a unit, token `--row-alt` (zebra rows). The tables and counts below are not updated. Spec: `docs/superpowers/specs/2026-11-12-daftar-unit-detail-design.md`.

## Summary

Repo root: `/Users/nexiomacbookpro/Desktop/Tools/Perspective/perspective-fms` (commit bd0f05a).

- **Pages:** 18 `page.tsx` files: 15 control-room pages under `app/(app)/`, plus `/` (redirect only), `/login` and `/tablet`. Every `(app)` page is a server-component wrapper around one client view, and all data loads in the browser. Server-side data exists only in `/login`, `/cameras`, `/reports` and `(app)/layout.tsx`.
- **API and SSE:** 62 route files; the UI calls 60. Not called: `/api/health` and `GET /api/breakdowns/[id]/suggestion`. Two SSE streams: `/api/stream` (one per tab, from the layout) and `/api/tablet/stream`.
- **Data access:** one wrapper, `api<T>()` in `lib/api.ts`. It is same-origin, expects a `{data}|{error}` envelope, and runs `localizeData` on every response. There are 34 `useQuery`, 20 `useMutation`, 4 raw `fetch`, 2 `EventSource`, and the Excel export is an `<a download>` link. Response types are about 70 hand-written local types; there is no typed client.
- **i18n:**
  - `tr(`: 715 occurrences in UI code (709 real call sites), plus 136 in `server/` and `app/api/`.
  - `localized(`: 123 occurrences but only 44 wrap sites. 33 constants are wrapped three times and 11 things twice; 10 of those wrap `pageTitle()` and do nothing.
  - `en.ts`: 1124 lines, with 809 `EN` entries, 95 `EN_DATA` entries and 16 `EN_PATTERNS`.
  - The language is stored in the `fms_lang` cookie (set with `document.cookie`, then a full reload), not localStorage.
- **Size:** 16,453 TS/TSX lines in 109 files (tests excluded).
  - 20 files are over 300 lines: `en.ts` 1124, `dispatch-board` 741, `tablet-main` 712, `map/icons` 614, `route-panel` 570, `map/style` 522, `editor-view` 522, `alerts-view` 482, `editor-map` 447, `overview-view` 441, `chat-view` 382, `breakdown-board` 379, `production-view` 371, `settings-view` 362, `playback-view` 348, `master-view` 336, `site-map` 333, `setup-screens` 317, `tablet-app` 309, `safety-view` 306.
  - About 57 functions are over 50 lines. Largest: `buildStyle` 471, `EditorView` 416, `EditorMap` 360, `OverviewView` 333, `DispatchBoard` 323, `PlaybackView` 302.
- **Tests:** 5 unit test files in UI code with 21 cases (node only, no component tests). 2 e2e specs with 11 tests.

**Direct `src/server` imports from UI code** (22 files, all under `/Users/nexiomacbookpro/Desktop/Tools/Perspective/perspective-fms/apps/web/src/`):
- `proxy.ts`: `roleAccess`, `ControlSession`, `controlSessionOptions` (decrypts the `fms_session` cookie for page gating)
- `app/layout.tsx`: `applyRequestLocale`
- `app/page.tsx`: `roleAccess`, `currentUser`
- `app/login/page.tsx`: `roleAccess`, `currentUser`, `env`, `applyRequestLocale`, `pageTitle`
- `app/not-found.tsx`: `applyRequestLocale`
- `app/tablet/page.tsx`: `requestLocale`
- `app/(app)/layout.tsx`: `roleAccess`, `currentUser`, `env`
- `app/(app)/cameras/page.tsx`: `applyRequestLocale`, `pageTitle`
- `app/(app)/{alerts,chat,dispatch,fuel,geofences,live,maintenance,master,overview,playback,production,reports,safety,settings}/page.tsx`: `pageTitle`
- Server components also read files from disk through `@fms/shared`:
  - `loadSiteConfig()` in the `(app)` layout, the reports page and the login page.
  - `masterFiles.users()`, including the demo password, on the login page.
  - `siteFiles.cameras()` plus a file-exists check on the cameras page.

**Surprises that make the port harder:**
1. Coupling runs both ways: the backend imports UI `lib/i18n`, `lib/nav`, `lib/orders` and `lib/live/filter`. `en.ts` also holds backend error messages and backend data dictionaries.
2. Backend data is translated in the browser: `localizeData` walks every API and SSE payload using `EN_DATA` plus 16 regex rules. next-intl has no equivalent.
3. All number and date formatting reads one global locale setting in `@fms/domain`. The browser also needs the formatters and `shiftAt`, `fleetFigures` and `classifyMatchFactor` from that package.
4. The UI assumes the API is on the same origin: relative `/api` paths, same-origin credentials, `EventSource` without `withCredentials`, the `<a download>` Excel link, and the `/api/auth/me` check.
5. `env()` in the layout and login page requires `DATABASE_URL`, `REDIS_URL` and `SESSION_SECRET` only to read `DEMO_PANEL_ENABLED`. `proxy.ts` needs `SESSION_SECRET`.
6. Domain data is hard-coded in the UI: truck `PAYLOAD`, `LOADERS`, standby and delay codes, P2H items, map icon chosen by unit ID prefix, DT-204/DT-103 dashcams, and the PIN hint text.
7. Components talk through a window event bus (`fms:*`) and a global `window.__fmsMap`. Map assets are copied from `data/site` into `public/map` by `sync-assets.mjs`.
8. Unused code:
   - `@tanstack/react-table`.
   - 4 shadcn components: scroll-area, select, separator, tabs.
   - `ScatterChart` and `DatasetComponent` registrations.
   - The `dark:` variant.
   - `safeNextPath()`. The login page uses a weaker `next` check instead, which accepts `/\host`-style paths.
9. The toolchain is very new: Next 16.4 (`proxy.ts`, generated `PageProps`), React 19.3, TypeScript 7.0.2, Vitest 5, ECharts 6. MapLibre must stay on v5 because v6 broke.

=============== FULL INVENTORY (save as frontend.md) ===============

# Frontend inventory: perspective-fms `apps/web` (input for the fe-fms port)

Repo root: `/Users/nexiomacbookpro/Desktop/Tools/Perspective/perspective-fms` (commit `bd0f05a`, 2026-11-04). All paths below are relative to the repo root. **UI scope** means `apps/web/src` without `server/**` and `app/api/**`. All counts come from grep and wc on this tree.

## 0. Key numbers

| Item                                    | Value                                                                                                               |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Routes (`page.tsx`)                     | 18: 15 under `app/(app)/`, plus `/` (redirect only), `/login`, `/tablet`                                            |
| API route files (`app/api/**/route.ts`) | 62. UI calls 60. Not called: `/api/health`, `GET /api/breakdowns/[id]/suggestion`                                   |
| SSE streams                             | 2: `/api/stream` (control room), `/api/tablet/stream` (tablet)                                                      |
| TanStack Query                          | 34 `useQuery`, 20 `useMutation`. 7 shared hooks in `lib/queries.ts`                                                 |
| Raw `fetch()` outside `api()`           | 4                                                                                                                   |
| `tr(` occurrences, UI scope             | 715. Of these, 709 are real call sites. The rest: 4 mentions in comments or test names, 1 definition, 1 test call   |
| `tr(` in `server/` + `app/api/`         | 136 (same dictionary)                                                                                               |
| `localized(` occurrences, UI scope      | 123 = 44 wrap sites (33 constants wrapped 3 times, 11 wrapped 2 times) + 1 internal + 1 test. 6 more in server code |
| `lib/i18n/en.ts`                        | 1124 lines, 57 KB: `EN` 809 entries, `EN_DATA` 95, `EN_PATTERNS` 16 regex rules                                     |
| UI scope TS/TSX, no tests               | 16,453 lines in 109 files. Tests: 293 lines in 5 files. CSS: 236 lines in 2 files                                   |
| Files over 300 lines                    | 20                                                                                                                  |
| Functions/components over 50 lines      | about 57 (measured from one top-level declaration to the next)                                                      |
| shadcn/ui                               | 14 files in `components/ui/`: 10 used, 4 unused                                                                     |
| ECharts registered                      | Bar, Line, Scatter + Grid, Tooltip, Legend, MarkLine, Dataset + Canvas renderer. Scatter and Dataset are unused     |
| `<Chart>` instances                     | 10, on 5 pages                                                                                                      |
| MapLibre map components                 | 5: SiteMap, TabletMap, PlaybackView, EditorMap, PointsMap                                                           |
| Zustand stores                          | 4                                                                                                                   |
| Unit tests, UI scope                    | 5 files, 21 cases. Backend has 1 more file (`server/realtime/sse.test.ts`, 2 cases)                                 |
| E2E                                     | 2 specs, 11 tests: `e2e/smoke.spec.ts` (6), `e2e/i18n.spec.ts` (5)                                                  |
| UI files importing `@/server/**`        | 22 (21 under `app/` + `src/proxy.ts`), 29 import lines                                                              |

## 1. Pages

### 1.1 Route table

**Render column:** "Shell + client" means `page.tsx` is a server component that only renders one `'use client'` view. All data is then loaded in the browser through TanStack Query and SSE. Every page exports `generateMetadata` through `pageTitle()` from `@/server/i18n`, which reads the `fms_lang` cookie.

**Roles column:** role access comes from `data/master/users.json` (`role_access`). It is enforced by `src/proxy.ts` using `MENU[].access` in `lib/nav.ts`. Abbreviations: D = dispatcher, S = safety, M = manager, MT = maintenance, A = admin (`*`).

| Route          | Files                                                                                                                    | Render                                                        | Roles                                    | Shows                                                                                                                                                                                        | API / SSE                                                                                                                                                                                                                                                                                                      |
| -------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`            | `app/page.tsx`                                                                                                           | Server, force-dynamic                                         | any logged-in user                       | Redirects to the role's home page (D, S, A: `/live`; M: `/overview`; MT: `/maintenance`), or to `/login`                                                                                     | Calls `currentUser()` and `roleAccess()` directly                                                                                                                                                                                                                                                              |
| `/login`       | `app/login/page.tsx`, `app/login/login-form.tsx`                                                                         | Server (force-dynamic) + client form                          | public                                   | Site basemap background, site name and region, language switch, username/password form. When DEMO_PANEL_ENABLED: quick-login list with the demo password from `users.json`                   | `POST /api/auth/login`. Server reads `masterFiles.users()`, `loadSiteConfig()`, `env()`, `currentUser()`                                                                                                                                                                                                       |
| `/live`        | `(app)/live/page.tsx`, `components/live/live-view.tsx`                                                                   | Shell + client                                                | D, S, M, MT, A                           | Full-screen site map with moving units; fleet panel with search and match factor; unit detail or event feed; hover card; picker for stacked units; layer controls; KPI strip; feed toasts    | `/api/units`, `/api/fleets`, `/api/site/geofences`, `/api/master/delay-codes`, `/api/master/operators`, `/api/units/{id}` (polled every 15 s while a unit is selected), `/map/site-meta.json`, `/map/*`. Live data from the layout's SSE                                                                       |
| `/overview`    | `(app)/overview/page.tsx`, `reports/overview-view.tsx`                                                                   | Shell + client                                                | D, M, A                                  | Production vs target (OB, coal); KPI tiles (strip ratio, fuel ratio OB/coal, PA, MA, UA, EU); 4 charts; constraints                                                                          | `GET /api/reports/overview?period=` (polled every 30 s)                                                                                                                                                                                                                                                        |
| `/dispatch`    | `(app)/dispatch/page.tsx` (Suspense), `dispatch/dispatch-board.tsx`                                                      | Shell + client                                                | D, A                                     | Fleet columns with match-factor gauge and figures; drag a truck to another fleet (dialog with preview); approve or reject suggestions; activate/deactivate fleet; orders panel               | `GET /api/dispatch/board` (polled every 20 s), `GET /api/dispatch/preview?unit=&fleet=`, `POST /api/dispatch/orders`, `POST /api/dispatch/suggestions/{id}/{approve or reject}`, `POST /api/fleets/{id}/{activate or deactivate}`. SSE events `order`, `order_updated`, `suggestion` arrive via `fms:dispatch` |
| `/geofences`   | `(app)/geofences/page.tsx`, `geofences/editor-view.tsx` (+ editor-map, geofence-form, route-panel, draw, labels, notify) | Shell + client                                                | D, A (access key `dispatch`)             | Geofence list and map editor (draw polygon or circle, edit vertices) with form. Route tab: route list, waypoint editor with preview, save/delete, send to units or a fleet                   | `GET/POST /api/site/geofences`, `PATCH/DELETE /api/site/geofences/{id}`, `GET/POST /api/site/routes`, `POST /api/site/routes/preview`, `DELETE /api/site/routes/{id}`, `POST /api/site/routes/{id}/send`, `/api/fleets`, `/api/units`, static `/map/road-nodes.geojson`                                        |
| `/alerts`      | `(app)/alerts/page.tsx` (Suspense), `alerts/alerts-view.tsx`                                                             | Shell + client                                                | D, S, MT, A                              | Alert table filtered by status, type and hours. Drawer (`?id=`) with detail, payload and activity; actions ack, resolve, assign, note                                                        | `GET /api/alerts?hours=&status=&type=`, `GET /api/alerts/{id}`, `POST /api/alerts/{id}/{ack, resolve, assign, note}`. The list refetches on every live alert                                                                                                                                                   |
| `/chat`        | `(app)/chat/page.tsx` (Suspense), `chat/chat-view.tsx`                                                                   | Shell + client                                                | D, S, A                                  | Conversation list (units + broadcast channels); thread with read receipts; quick-message templates; broadcast                                                                                | `GET /api/conversations`, `GET /api/master/quick-messages`, `GET/POST /api/conversations/{id}/messages`, `POST /api/conversations/{id}/read`, `POST /api/broadcast`, `/api/fleets`. SSE `message` arrives via `fms:message`                                                                                    |
| `/production`  | `(app)/production/page.tsx`, `reports/production-view.tsx`                                                               | Shell + client                                                | D, M, A                                  | 3 charts: OB daily vs target, coal daily vs target, excavator productivity. Per-unit ritase table; suspect cycles; unit cycle sheet                                                          | `GET /api/production?period=`, `GET /api/production/cycles?unit=&period=`                                                                                                                                                                                                                                      |
| `/fuel`        | `(app)/fuel/page.tsx`, `reports/fuel-view.tsx`                                                                           | Shell + client                                                | D, M, MT, A                              | Per-unit fuel (in, out, used, idle, deviation); fleet fuel ratio; refuels (flagged); hourly fuel-rate chart for the selected unit                                                            | `GET /api/fuel?period=`, `GET /api/fuel/units/{id}/hourly?period=`                                                                                                                                                                                                                                             |
| `/safety`      | `(app)/safety/page.tsx`, `reports/safety-view.tsx`                                                                       | Shell + client                                                | D, S, M, A                               | Overspeed counts; events with ack/coached/close + notes; operator scores; restricted-area violations; map of event points                                                                    | `GET /api/safety?period=`, `PATCH /api/safety/overspeed/{id}`, `/map/site-meta.json`                                                                                                                                                                                                                           |
| `/maintenance` | `(app)/maintenance/page.tsx`, `breakdowns/breakdown-board.tsx` (+ breakdown-stats)                                       | Shell + client                                                | D, M, MT, A                              | Breakdown kanban with 1 s timers: acknowledge, dispatch mechanic, start repair, resolve; manual report dialog; 30-day stats with chart                                                       | `GET /api/breakdowns` (polled every 30 s), `PATCH /api/breakdowns/{id}`, `POST /api/breakdowns`, `GET /api/breakdowns/stats?period=30d`. SSE `breakdown_updated` arrives via `fms:breakdown`                                                                                                                   |
| `/playback`    | `(app)/playback/page.tsx` (Suspense), `playback/playback-view.tsx` (+ track.ts)                                          | Shell + client                                                | D, S, A                                  | Unit and hours picker; map with track colored by speed, event points and moving cursor; play at x1, x10, x30; speed chart with time marker                                                   | `GET /api/units/{id}/track?hours=`, `/api/units`, `/map/site-meta.json`                                                                                                                                                                                                                                        |
| `/cameras`     | `(app)/cameras/page.tsx`, `cameras/camera-grid.tsx`, `camera-screen.tsx`, `camera-dialog.tsx`                            | Server with data (force-dynamic) + client grid                | D, S, A                                  | CCTV grid plus 2 dashcam tiles (DT-204 and DT-103 hard-coded). Plays a looped local mp4 if one exists, else a dummy public toll-road HLS stream (`DEMO_STREAMS`, hls.js), else a placeholder | No API. Server reads `siteFiles.cameras()` and checks `existsSync(public/media/cameras/<id>.mp4)`                                                                                                                                                                                                              |
| `/reports`     | `(app)/reports/page.tsx`, `reports/reports-view.tsx`                                                                     | Server (site name) + client                                   | D, S, M, MT, A                           | 6 report types (production, ritase, fuel, overspeed, availability, timemodel) by period, shown as tables under a letterhead; print; Excel                                                    | `GET /api/reports/{type}?period=`, download link `GET /api/reports/{type}?period=&format=xlsx`. Server reads `loadSiteConfig().site.name`                                                                                                                                                                      |
| `/master`      | `(app)/master/page.tsx`, `master/master-view.tsx`                                                                        | Shell + client                                                | D, M, MT, A                              | Hand-made tabs: units, operators (SIMPER expiry), geofences (active switch), road network, delay codes                                                                                       | `GET /api/master/overview`, `PATCH /api/site/geofences/{id}`                                                                                                                                                                                                                                                   |
| `/settings`    | `(app)/settings/page.tsx`, `settings/settings-view.tsx`                                                                  | Shell + client                                                | A only                                   | Site rules form (overspeed, idle, fuel, offline) and production targets, with validation and reset to defaults                                                                               | `GET /api/settings`, `PUT /api/settings`                                                                                                                                                                                                                                                                       |
| `/tablet`      | `app/tablet/page.tsx`, `tablet/tablet-app.tsx`                                                                           | Server wrapper (metadata, viewport without zoom) + client app | public; uses its own `fms_tablet` cookie | Operator tablet, see section 4                                                                                                                                                               | 13 `/api/tablet/*` endpoints + SSE `/api/tablet/stream`                                                                                                                                                                                                                                                        |

### 1.2 Mounted on every `(app)` page (`app/(app)/layout.tsx`, server component, force-dynamic)

- The layout itself:
  - calls `currentUser()` (redirects to `/login` if absent);
  - builds the `Rail` from `menuFor(roleAccess(), role)`;
  - passes `loadSiteConfig().site.name` to the `TopBar`;
  - reads `env().DEMO_PANEL_ENABLED`.
- `LiveConnector` (`lib/live/connector.tsx`): opens SSE `/api/stream`. When the stream closes it calls `GET /api/auth/me`.
- `AlertToaster` (`components/alerts/alert-toaster.tsx`): toasts and sounds for fresh alerts and for operator messages.
- `TopBar` (`components/shell/topbar.tsx`) shows:
  - wordmark and site name;
  - shift name, progress bar and simulation clock;
  - weather and connection state;
  - sound unlock and mute;
  - alert bell with open count;
  - language switch;
  - user menu with logout (`POST /api/auth/logout`).
- `Rail` (`components/shell/rail.tsx`): menu grouped into monitoring, controlling, reporting and system. Width is 72 px or 200 px; the choice is saved in localStorage `fms.rail`.
- Only when DEMO_PANEL_ENABLED:
  - `DemoPanel`, opened with Ctrl+Shift+D. It offers scenarios, simulation speed and pause, weather and reset, using `GET /api/demo/scenarios`, `POST /api/demo/scenarios/{id}/run`, `/api/demo/speed`, `/api/demo/weather` and `/api/demo/reset`.
  - `TourRunner`, started with `/live?tour=1`. It runs an 86 s scripted tour through the same demo endpoints, `router.push` and `window.__fmsMap`.

### 1.3 Other app files

- `app/layout.tsx` (server): loads the Archivo font, calls `applyRequestLocale()`, renders `<html lang data-theme="dark">` and `Providers`.
- `app/(app)/loading.tsx`: skeleton shown while a page loads.
- `app/error.tsx`: client error boundary.
- `app/not-found.tsx`: server component.
- `app/manifest.ts`: PWA manifest (start_url `/tablet`, fullscreen, landscape).
- `app/icon.svg` and `app/globals.css`.
- Not present: `global-error.tsx`, server actions (no `'use server'`), route handlers outside `app/api`.

### 1.4 Gating and URL parameters

- `src/proxy.ts` is the Next 16 middleware.
  - Public prefixes: `/login`, `/tablet`, `/api/auth/login`, `/api/health`, `/api/tablet`.
  - Every other request decrypts the iron-session cookie `fms_session` with `SESSION_SECRET`.
  - No session: API calls get a localized 401 JSON; pages redirect to `/login?next=`.
  - `/` redirects to the role's home page.
  - A page outside the role's access redirects to the home page with `?denied=<key>`. The UI never reads `denied`.
- The `(app)` layout only checks that the user is logged in. Page-level role checks happen only in the proxy. API role checks are done on the server side.
- URL parameters in use:
  - `/login?next=`: the value is checked only with `startsWith('/') && !startsWith('//')`. The stricter, tested `safeNextPath()` in `lib/nav.ts` is never used.
  - `/alerts?id=`
  - `/chat?c=` or `?unit=`
  - `/dispatch?unit=`
  - `/playback?unit=`
  - `/live?tour=1|0`
  - `?capture=1|0` on any page: stored in sessionStorage `fms.capture` and sets `html[data-capture]`.

## 2. Data access in the UI

### 2.1 Fetch wrapper: `apps/web/src/lib/api.ts` (38 lines)

- `api<T>(path, init & { json })` uses a relative same-origin path and `credentials: 'same-origin'`, with a JSON body helper.
- It expects the envelope `{ data } | { error: { code, message } }` and throws `ApiError(status, code, message)`.
- A network failure becomes `ApiError(0, 'NETWORK', tr(...))`. A response without the envelope becomes `HTTP_ERROR` with a localized message.
- On success it returns `localizeData(body.data)`, which translates backend strings in English mode (section 5).
- It has no base URL, auth header, CSRF token, request id or typed contract. Response types are hand-written local types: about 70 top-level object types in UI scope, for example `Board`, `Prod`, `FuelData`, `Safety`, `Overview`, `Master`, `Settings`, `TabletState`.

### 2.2 TanStack Query

- The `QueryClient` is created in `components/providers.tsx`:
  - `staleTime` 15 s;
  - `refetchOnWindowFocus: false`;
  - no retry for an `ApiError` with status below 500, otherwise up to 2 retries.
- 34 `useQuery` calls:
  - `queries.ts` 7;
  - 3 each: `chat-view`, `route-panel`;
  - 2 each: `tablet-app`, `setup-screens`, `dispatch-board`, `alerts-view`, `fuel-view`, `production-view`;
  - 1 each: `demo-panel`, `settings-view`, `breakdown-stats`, `breakdown-board`, `playback-view`, `master-view`, `reports-view`, `safety-view`, `overview-view`.
- 20 `useMutation` calls:
  - `demo-panel` 4;
  - 3 each: `dispatch-board`, `editor-view`, `route-panel`;
  - `breakdown-board` 2;
  - 1 each: `settings-view`, `chat-view`, `alerts-view`, `master-view`, `safety-view`.
  - Tablet actions call `api()` directly instead of using mutations.
- Shared hooks in `lib/queries.ts` (stale time or polling in brackets):
  - `useUnitsMaster` (`/api/units`, 60 s)
  - `useFleets` (`/api/fleets`, 30 s)
  - `useGeofences` (`/api/site/geofences`, 60 s)
  - `useDelayCodes` (static)
  - `useSiteMeta` (`/map/site-meta.json`, static)
  - `useUnitStats(id)` (`/api/units/{id}`, polled every 15 s)
  - `useOperators` (`/api/master/operators`, 300 s)
- The 34 query keys: units, fleets, geofences, delay-codes, site-meta, unit-stats, operators, demo-scenarios, settings, tablet-state, tablet-geofences, tablet-units, tablet-roster, breakdown-stats, breakdowns, conversations, quick-messages, messages, dispatch, dispatch-preview, alerts, alert, track, master, road-nodes, routes, route-preview, report, fuel, fuel-hourly, production, unit-cycles, safety, overview.
- Polling: dispatch 20 s, breakdowns 30 s, overview 30 s, unit-stats 15 s.
- Invalidation triggered by SSE:
  - `site_changed` invalidates `['geofences']`, `['routes']` or `['settings']` (in the connector);
  - `fms:dispatch` invalidates `['dispatch']`;
  - `fms:breakdown` invalidates `['breakdowns']`;
  - `fms:message` invalidates `['conversations']` and updates `['messages', id]` with `setQueryData`;
  - any change to `useLive.alerts` invalidates `['alerts']`.

### 2.3 Other network access

- Raw `fetch`:
  - `lib/queries.ts`: `/map/site-meta.json`;
  - `components/geofences/route-panel.tsx`: `/map/road-nodes.geojson`;
  - `lib/live/connector.tsx`: `GET /api/auth/me` (checks for 401);
  - `components/tablet/tablet-app.tsx`: `GET /api/tablet/state` (checks for 401).
- `new EventSource('/api/stream')` in the connector and `new EventSource('/api/tablet/stream')` in `tablet-app`. Neither sets `withCredentials`, because both are same-origin.
- `<a href="/api/reports/{type}?period=&format=xlsx" download>` in `reports-view.tsx`.
- URLs used by MapLibre styles:
  - `/map/basemap-{dark|light}[@2x].webp`
  - `/map/contours.geojson`, `/map/site-layout.geojson`, `/map/road-network.geojson`, `/map/km-markers.geojson`, `/map/cameras.geojson`
  - `/map/glyphs/{fontstack}/{range}.pbf`
- Other static URLs:
  - videos `/media/cameras/*.mp4`;
  - login background `/map/basemap-dark.webp`;
  - manifest icon `/brand/perspective-app-icon-512.png`.

### 2.4 Window event bus (connector to pages)

| Event                            | Listened to by               |
| -------------------------------- | ---------------------------- |
| `fms:message`                    | `chat-view`, `alert-toaster` |
| `fms:breakdown`                  | `breakdown-board`            |
| `fms:dispatch`                   | `dispatch-board`             |
| `fms:tour-outro`, `fms:tour-end` | `tour-runner`                |

`SiteMap` also sets a global `window.__fmsMap`, which `TourRunner` and `scripts/capture.mjs` read.

### 2.5 UI code importing `src/server/**` directly (must become HTTP calls or client config)

| File (under `apps/web/src/`)                                                                                                                      | Import                                                                                 | Used for                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `app/layout.tsx`                                                                                                                                  | `applyRequestLocale` (`@/server/i18n`)                                                 | Locale from the cookie for `<html lang>` and `Providers`                               |
| `app/page.tsx`                                                                                                                                    | `roleAccess` (`@/server/auth/access`), `currentUser` (`@/server/auth/session`)         | Redirect to the role's home page                                                       |
| `app/login/page.tsx`                                                                                                                              | `roleAccess`, `currentUser`, `env` (`@/server/env`), `applyRequestLocale`, `pageTitle` | Redirect when already logged in; demo flag controls quick-login with the demo password |
| `app/not-found.tsx`                                                                                                                               | `applyRequestLocale`                                                                   | Locale                                                                                 |
| `app/tablet/page.tsx`                                                                                                                             | `requestLocale`                                                                        | Metadata title                                                                         |
| `app/(app)/layout.tsx`                                                                                                                            | `roleAccess`, `currentUser`, `env`                                                     | Session check, menu by role, user name and role for `TopBar`, demo flag                |
| `app/(app)/cameras/page.tsx`                                                                                                                      | `applyRequestLocale`, `pageTitle`                                                      | Locale and title                                                                       |
| 14 pages: `app/(app)/{alerts,chat,dispatch,fuel,geofences,live,maintenance,master,overview,playback,production,reports,safety,settings}/page.tsx` | `pageTitle`                                                                            | Localized `<title>` from the cookie                                                    |
| `proxy.ts`                                                                                                                                        | `roleAccess`, `ControlSession`, `controlSessionOptions` (`@/server/auth/session`)      | Decrypts `fms_session` (iron-session + `SESSION_SECRET`); page gating by role          |

Notes:
- `env()` (`server/env.ts`) validates `DATABASE_URL`, `REDIS_URL` and `SESSION_SECRET` (min 32 characters) with Zod. So the `(app)` layout and the login page need database and Redis settings just to read the demo flag.
- `roleAccess()` reads `data/master/users.json`.
- `currentUser()` decrypts the session cookie.

### 2.6 Other server-side data reads in UI server components (workspace packages, filesystem)

- `loadSiteConfig()` from `@fms/shared/config` reads `data/master/site.json` from disk. Used by `app/(app)/layout.tsx`, `app/(app)/reports/page.tsx` and `app/login/page.tsx`.
- `app/login/page.tsx` also calls `masterFiles.users()` from `@fms/shared/master`, which returns the users and `password_demo`.
- `app/(app)/cameras/page.tsx` calls `siteFiles.cameras()` (`data/site/cameras.geojson`) and `existsSync` from `node:fs` on `public/media/cameras/`.
- `next.config.ts` calls `loadRootEnv()` from `@fms/shared/config` (root `.env`) and lists `@fms/domain`, `@fms/shared` and `@fms/db` in `transpilePackages`.

### 2.7 Reverse dependency: backend code importing UI `lib/`

| Backend file                                           | Imports from UI `lib/`                                                |
| ------------------------------------------------------ | --------------------------------------------------------------------- |
| `server/auth/guard.ts`                                 | `canAccess` from `@/lib/nav`                                          |
| `server/auth/access.ts`                                | `RoleAccess` type from `@/lib/nav`                                    |
| `server/i18n.ts`, `server/http.ts` and 13 module files | `tr`, `trData`, `translateData`, `localized` from `@/lib/i18n`        |
| `server/modules/auth/auth.controller.ts`               | `homeFor` from `@/lib/nav`                                            |
| `server/modules/dispatch/dispatch.repository.ts`       | `OrderLite` from `@/lib/orders`                                       |
| `server/modules/units/live.service.ts`                 | re-exports `alertVisibleTo`, `filterForRole` from `@/lib/live/filter` |
| `app/api/fleets/[id]/[action]/route.ts`                | `tr`                                                                  |

`lib/live/filter.ts` and its test are backend logic that lives in the UI `lib` folder.

### 2.8 Workspace packages used by UI code

- **`@fms/domain`** runs in the browser and is used in 26 UI files:
  - formatters: `fmtNumber`, `fmtQty`, `fmtPct`, `fmtDistance`, `fmtDuration`, `fmtTime`, `fmtTimeSec`, `fmtDate`, `fmtDateShort`, `fmtDateTime`, `TZ_LABEL`;
  - the global locale setting: `currentLocale`, `setLocaleResolver`;
  - business logic: `shiftAt`, `shiftProgress`, `classifyMatchFactor`, `fleetFigures`, `OVERSPEED_LABEL`.
- **`@fms/shared`**:
  - in the browser, types only: `UnitLite`, `UnitLive`, `UiEvent`, `KpiShift`, `FleetLive`, `AlertLite`, `AlertType`, `ClockEvent`, `WeatherCondition`, `UnitStatus`, `UnitActivity`, `Role` (from `packages/shared/src/ui-events.ts` and `domain-enums.ts`);
  - `@fms/shared/config` and `@fms/shared/master` only in server components (2.6).
- **`@fms/db`**: listed as a dependency but never imported by UI code.

### 2.9 API routes called by the UI (60 of 62)

- **Control room (47):**
  - auth: auth/login, auth/logout, auth/me;
  - live and units: stream, units, units/[id], units/[id]/track;
  - fleets: fleets, fleets/[id]/[action];
  - site: site/geofences, site/geofences/[id], site/routes, site/routes/[id], site/routes/[id]/send, site/routes/preview;
  - master: master/delay-codes, master/operators, master/overview, master/quick-messages;
  - chat: conversations, conversations/[id]/messages, conversations/[id]/read, broadcast;
  - dispatch: dispatch/board, dispatch/orders, dispatch/preview, dispatch/suggestions/[id]/[decision];
  - alerts: alerts, alerts/[id], alerts/[id]/[action];
  - breakdowns: breakdowns, breakdowns/[id], breakdowns/stats;
  - reports: production, production/cycles, fuel, fuel/units/[id]/hourly, safety, safety/overspeed/[id], reports/[type] (JSON and xlsx), reports/overview;
  - settings;
  - demo: demo/scenarios, demo/scenarios/[id]/run, demo/speed, demo/weather, demo/reset.
- **Tablet (13):** tablet/units, tablet/roster, tablet/login, tablet/logout, tablet/p2h, tablet/state, tablet/geofences, tablet/stream, tablet/status, tablet/breakdown, tablet/messages, tablet/messages/read, tablet/orders/[id]/ack.
- **Not called by the UI:** `health` and `breakdowns/[id]/suggestion` (GET).

### 2.10 Static assets

- `apps/web/scripts/sync-assets.mjs` runs before `dev` and `build`.
  - It copies `data/site` to `public/map`: 4 basemap webp files, 7 GeoJSON files, `site-meta.json`, `routes.json` and Noto Sans glyph PBFs.
  - It copies `assets/brand` to `public/brand`.
  - It rewrites non-standard `LinearRing` geometries in `site-layout.geojson` to `LineString`.
  - Both target folders are gitignored.
- `public/media/cameras/` holds 8 committed demo mp4 files made with `scripts/cctv.sh` (camera name burned in, no burned-in time: the clock is drawn by the app); for these `/media/` files the grid hides the app name label (sr-only) and shows a live CCTV-style clock top-left; the Live badge stays. Clicking a tile opens `camera-dialog.tsx` (large view, fullscreen, CCTV location map or dashcam unit info + mini map, prev/next).
- `next.config.ts` caches `/map/*` for 1 day (Cache-Control).

## 3. Live data

### 3.1 Stores (Zustand 5)

| Store          | File                             | Shape                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------- | -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useLive`      | `lib/live/store.ts`              | `connection` ('connecting', 'live', 'reconnecting', 'offline'), `clock` (simTime, speed, paused, weather), `clockReceivedAt`, `weather`, `openAlerts`, `muted`, `kpi: KpiShift`, `feed: FeedItem[]` (max 80), `alerts: AlertLite[]` (max 200), `selectedUnitId`, `followUnit`. Setters: `setConnection`, `setClock`, `setWeather`, `setOpenAlerts`, `setMuted`, `setKpi`, `pushFeed`, `upsertAlert`, `select`, `setFollow` |
| `useUnits`     | `lib/live/store.ts`              | `units: Record<id, UnitLive or UnitLite & Partial<UnitLive>>`; `version` (increases on every change); `applySnapshot(list)` replaces all units and clears tracks; `applyLite(list)` merges, reuses unchanged unit objects and leaves state untouched when nothing changed                                                                                                                                                  |
| `useTablet`    | `components/tablet/store.ts`     | `connected`, `me`, `rit`, `messages`, `broadcasts`, `breakdown`, `zone`, `zones`, `orders`, `overlay` ('status', 'breakdown', 'chat', 'menu'), `setOverlay`                                                                                                                                                                                                                                                                |
| `useUnitHover` | `components/live/unit-hover.tsx` | `{ hover: {id, x, y, w, h} or null }`                                                                                                                                                                                                                                                                                                                                                                                      |

Helpers:
- `siteNow()`: simulation clock, moved forward by the simulation speed and aware of pause.
- `useUnitsField(field)`: per-field map built with `useShallow`, so components re-render only when that field changes.
- `tracks`: a module-level Map kept outside React.
- `displayPos(id, now)` and `anyTrackMoving(now)`.

### 3.2 Interpolation (`lib/live/store.ts`)

- Each unit has a `Track { from lon/lat/hdg, to lon/lat/hdg, t0, dur }`.
- A repeated position is ignored.
- A jump of more than 0.003 degrees (|dlon| + |dlat|) snaps instead of animating.
- Heading is interpolated along the shortest arc, and kept as is when `spd < 2`.
- Duration equals the gap since the previous update, clamped to 1050 to 2500 ms. The simulator sends every 2 s; the server throttles `units` to about once per second.
- Covered by tests in `lib/live/store.test.ts`.

### 3.3 SSE client, control room (`lib/live/connector.tsx`, 168 lines)

**Wire format** (server side in `server/realtime/sse.ts`):
- unnamed `data: <json>` messages;
- `retry: 3000`;
- `: ping` every 15 s;
- first message is a `snapshot` with `{units, kpi}`;
- alerts are filtered per role on the server.

**Handled message types:**

| Type                                   | Effect                                               |
| -------------------------------------- | ---------------------------------------------------- |
| `snapshot`                             | Replaces units (and sets KPI)                        |
| `units`                                | Merges unit updates                                  |
| `clock`                                | Updates the simulation clock                         |
| `kpi`                                  | Updates KPIs                                         |
| `cycle`                                | Feed item                                            |
| `zone`                                 | Feed item                                            |
| `alert`, `alert_updated`               | Store, feed, open-alert count                        |
| `message`                              | `fms:message` event; feed item for operator messages |
| `breakdown_updated`                    | `fms:breakdown` event                                |
| `order`, `order_updated`, `suggestion` | `fms:dispatch` event                                 |
| `site_changed`                         | Query invalidation                                   |

Every message passes through `localizeData()` first.

**Reconnect:**
- On an error where `readyState` is CLOSED, the client closes the stream and calls `GET /api/auth/me`.
- A 401 sends the browser to `/login` (`window.location.href`).
- Otherwise it increments `retry` and reconnects after `min(30000, 1000*2^min(retry,5))` ms. The state shows `offline` after 3 retries, `reconnecting` before that.
- On an error where the stream is not CLOSED, the browser retries by itself and the state shows `reconnecting`.
- `onopen` resets `retry` and sets the state to `live`.
- There is one connection per tab, mounted in the `(app)` layout.

**Measured load** (PROGRESS.md, 1 Nov): SSE 7.7 KB/s in total, of which `units` is 6.6 KB/s.

### 3.4 Maps (`components/map/**` and other map users)

**`map/style.ts`** (522 lines). `buildStyle(meta, colors, theme, hiDpi, unitsMaxzoom=12)` returns a complete style:
- 9 sources: the image basemap, 5 static GeoJSON files from `/map/*`, `geofences` (from the API), `trail`, and `units` with `maxzoom` 12.
- 33 layers: background, basemap, contour x3, layout-fill and layout-outline, bench and dump crest/toe, conveyor, boundary, gf-fill, gf-restricted-hatch, gf-line, gf-line-dashed, road-casing, road-fill, road-name, road-sign, zone-sign, km-post, camera, bench-label, place-label, trail, unit-pulse, unit-ovs, unit-selected, units, unit-badge, unit-label.
- Layer groups toggled by `live/map-controls.tsx` (`LAYER_GROUPS`): contours, benches, geofences, roads, km, cameras, trail.
- All colors come from tokens through `readThemeColors()`.
- No tile provider. Glyph fonts are Noto Sans Regular and Medium.

**`map/icons.ts`** (614 lines). Status icons are drawn on a canvas:
- 9 kinds (dump_truck_large, dump_truck_mid, dump_truck_onroad, excavator, dozer, grader, water_truck, fuel_truck, light_vehicle) x 6 statuses x loaded/empty (empty only for dump trucks);
- plus status badges, speed sign, KM posts, hatch pattern and camera.
- Icons are created only when a layer asks for them (`styleimagemissing`) and cached per theme. `ICON_SCALE` is 1.5.
- SVG sprites from `map/truck-sprites.ts` (24 lines, 38.9 KB of inline SVG with hard-coded hex colors) are rasterized asynchronously, then the icons are refreshed.

**`map/site-map.tsx`** (live map):
- A `requestAnimationFrame` loop limited to 20 fps.
- The `units` source gets `setData` only when a track is moving, `useUnits.version` changed, the selection changed or the icon map changed. Measured at about 17 `setData` calls per second while the fleet moves.
- The `trail` source gets `setData` only when the selected unit gets a new trail point (at least 1 s apart, 10-minute window).
- The breakdown pulse uses `setPaintProperty` at 15 fps, only when some unit is in breakdown and reduced motion is off.
- `geofences` gets `setData` when its query changes.
- Follow mode calls `jumpTo` on every frame.
- A click checks for stacked units within 14 px and opens a picker; hover feeds `useUnitHover`; dragging cancels follow mode.
- The map is recreated when `theme` changes. `prefers-reduced-motion` is respected.

**Other map components:**
- `map/points-map.tsx`: small static map for safety events; `setData` when its prop changes.
- `playback/playback-view.tsx`: its own map.
  - The track (built by `trackLines`, merged by speed bucket) and event points get `setData` once per loaded track.
  - The cursor gets `setData` on every `idx` change.
  - While playing, `setIdx` runs on every animation frame, so the whole view re-renders each frame.
- `geofences/editor-map.tsx` (447 lines): its own map.
  - The draft shape gets `setData` on every mouse move while drawing or dragging.
  - Geofences and route get `setData` when their props change.
- `tablet/tablet-map.tsx`: see section 3.5.

**Notes:**
- MapLibre v6 was tried and rejected (PROGRESS.md: "MapLibre v6 tidak cocok (turun ke v5)").
- Each map component imports `maplibre-gl/dist/maplibre-gl.css` itself.

### 3.5 Tablet live data

**Stream.** `components/tablet/tablet-app.tsx` opens its own SSE `/api/tablet/stream`:
- a snapshot of all units, then `units` and `clock` for all units;
- events from the unit's own channel `ui:unit:{id}`: `message`, `order`, `order_updated`, `breakdown_updated`, `cycle`, `zone`.

It reuses `useUnits` and `useLive` from `lib/live/store.ts`, and copies the own unit into `useTablet.me` on every `units` event.

**Reconnect.** When the stream is CLOSED, the tablet calls `GET /api/tablet/state`. A 401 sends it back to the login screen. Otherwise it reconnects after `min(15000, 1000*2^min(retry,4))` ms. The `connected` flag is shown as "Sinyal ok" or "Sinyal putus".

**`TabletMap`:**
- `requestAnimationFrame` at 20 fps. A frame is skipped when no track is moving, `version` is unchanged and the camera is not turning.
- The camera follows the own unit, either course-up (bearing eased 15 % per frame) or north-up, with 35 % top padding.
- Other units are drawn grey (the `standby` icon). The own unit is larger and shows its status color. Tapping another unit colors its icon by status, the camera follows that unit, and a card (`other-unit-card.tsx`) shows code, fleet, status, activity, speed, load, location and distance (no operator name); "Kembali ke unit saya" returns to the own unit.
- The icon kind comes from the unit ID prefix (`iconKindFor`), not from master data.
- `units` maxzoom is 15 and `pixelRatio` is capped at 1.5.
- The route and its end point get `setData` when the prop changes.

**Events:**

| Event               | Effect                                         |
| ------------------- | ---------------------------------------------- |
| `order`             | Order card + sound                             |
| `order_updated`     | Removes the card, refetches state              |
| `breakdown_updated` | Refetches state                                |
| `message`           | Chat list, read receipts, broadcasts (+ sound) |
| `cycle`             | Updates ritase                                 |
| `zone` (enter)      | 6 s banner; warning sound for restricted zones |

## 4. Tablet (`/tablet`)

Files: `app/tablet/page.tsx` (19 lines), `components/tablet/tablet-app.tsx` (309), `setup-screens.tsx` (317), `tablet-main.tsx` (712), `tablet-map.tsx` (231), `store.ts` (38), `types.ts` (69). `TabletApp` moves through the stages `loading`, `pair`, `login`, `p2h`, `main`.

**1. Pairing (`PairScreen`):**
- Grid of units from `GET /api/tablet/units`.
- The choice is saved in localStorage `fms.tablet.unit`, on the device only.
- Has a language switch.

**2. Login (`LoginScreen`):**
- `GET /api/tablet/roster?unit=` returns the shift name, crew and operators (flagged roster or spare).
- PIN keypad with 4 dots; it submits automatically after 4 digits with `POST /api/tablet/login {unitId, operatorId, pin}`. Errors show inline.
- "Ganti unit" unpairs the tablet.
- The hint "PIN demo: 1234" is hard-coded.
- The first tap also unlocks Web Audio.

**3. P2H check (`P2hScreen`):**
- 8 fixed checklist items defined in the UI: ban, rem, lampu, oli, apar, sabuk, klakson, kaca.
- "Semua aman" ticks all; "Mulai kerja" sends `POST /api/tablet/p2h {items}`.

**4. Main screen (`TabletMain`):**
- Header: unit, operator, shift, clock, signal, Menu.
- `TabletMap` with a course-up toggle.
- Banners: a broadcast stays until "Mengerti"; dismissed IDs are kept in localStorage `fms.tablet.dismissed` (last 50). Zone banner.
- `OrderCard`: accept with `POST /api/tablet/orders/{id}/ack`.
- Side panel:
  - speed-limit sign and current speed (112 px);
  - destination with remaining distance and ETA, computed with Turf `lineSlice` and `length` (assumes at least 15 km/h);
  - ritase vs target;
  - status, activity and location.
- Footer buttons:
  - **Laporan Event sheet** (11 Nov, `EventReportSheet` + `event-report.ts`; footer = red Laporan Event + Chat, no 'Sekarang: <status>' chip since 12 Nov; single column, Breakdown box last): `POST /api/tablet/status {status, reasonCode}` for Standby S01, S11, S12, S13, S14, Delay D03 to D06, Idle F/R/P; search box; order = `pinned` first, then `uses` (unit, last 7 days) from state. Breakdown box = free text only, `POST /api/tablet/breakdown {categoryCode: 'B09', note}`; while a breakdown is open the sheet shows progress steps.
  - Truck destination block doubles as a big BERMUATAN/KOSONG indicator. Stage `repaired` in `tablet-app.tsx`: "Perbaikan selesai" screen after the control room resolves the breakdown (session closed `repaired`), then login + P2H again.
  - **Chat sheet:** messages and quick messages; free text is blocked above `rules.chatBlockOverKmh`; `POST /api/tablet/messages` and `POST /api/tablet/messages/read`.
  - **Menu sheet:** language, day/night theme, fullscreen, logout (`POST /api/tablet/logout`).
- Overspeed shows a red inset ring and beeps every 600 ms.

**Initial data:**
- `GET /api/tablet/state` returns `TabletState` (defined in `types.ts`): shift (including `theme`), unit, operator, fleet with haul and return routes, live data, delay codes, quick messages, breakdown categories, messages, broadcasts, breakdown, rules, orders, orderRoute, loaders.
- `GET /api/tablet/geofences`.

**Session and auth, seen from the UI:**
- On login the server sets the httpOnly iron-session cookie `fms_tablet` (13 h lifetime, sameSite lax). The UI never reads it.
- `/tablet` and `/api/tablet/*` bypass the control-room auth in the proxy.
- A 401 from the state endpoint sends the tablet back to login.
- If `state.unit.id` differs from the paired unit, the tablet calls `POST /api/tablet/logout` and goes to login.

**Theme:** comes from `state.shift.theme` (light by day, dark at night) or a manual override saved in localStorage `fms.tablet.theme` as `date|shift|theme`, applied only during the shift it was chosen in. It sets `html[data-theme]` and `html[data-surface="tablet"]`.

**Phone layout:**
- The same components use Tailwind `max-md:` variants (38 uses: `setup-screens` 9, `tablet-main` 29).
- Checked at 390x844, 393x852 and 430x932; the tablet layout targets 1280x800.
- The viewport is device-width without user zoom. The PWA manifest is landscape and fullscreen.

**Not on the tablet:** `LiveConnector`, `AlertToaster` and the demo panel, because they live in the `(app)` layout. The root `Providers` (QueryClient, Toaster, TooltipProvider) is shared.

## 5. i18n

### 5.1 Files

| File                             | Lines | Role                                                                                                                                        |
| -------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web/src/lib/i18n/index.ts` | 96    | `tr`, `translate`, `localized`, data translation helpers                                                                                    |
| `lib/i18n/en.ts`                 | 1124  | English dictionary                                                                                                                          |
| `lib/i18n/i18n.test.ts`          | 109   | Dictionary tests                                                                                                                            |
| `apps/web/src/server/i18n.ts`    | 42    | Server-side locale                                                                                                                          |
| `packages/domain/src/format.ts`  | n/a   | Locale core: `setLocaleResolver`, `currentLocale`; Intl formatters (id-ID or en-US numbers, en-GB dates); `localUnit` (km/jam to km/h etc.) |

### 5.2 How `tr()` and `localized()` work

- **`tr(text, ...args)`:** the Indonesian source string is the key. It calls `translate(currentLocale(), text)`, which returns `EN[text] ?? text` and fills `{0}` placeholders from the arguments. Text without a translation falls back to Indonesian.
- **`localized(value)`:** a recursive `Proxy` over plain objects and arrays that runs `tr()` on string values when they are read. Used for module-level label maps and option lists. Functions and other non-plain values are returned unchanged.
- **Data translation:** `translateData` and `trData` translate by exact match in `EN_DATA` or by regex in `EN_PATTERNS`. In English mode, `localizeData(payload)` walks every API response (`lib/api.ts`) and every SSE message (connector, `tablet-app`) and translates Indonesian strings generated by the backend: alert titles, locations, categories, scenario texts.

### 5.3 Counts (UI scope)

**`tr(`:**
- 715 occurrences, of which 709 are call sites.
- Busiest files: `dispatch-board` 61, `overview-view` 48, `tablet-main` 46, `route-panel` 45, `alerts-view` 44, `production-view` 34, `editor-view` 34, `safety-view` 32, `fuel-view` 30, `master-view` 30.

**`localized(`:**
- 123 occurrences, which come from 44 wrap sites:
  - 33 module constants are wrapped three times: `localized(localized(localized(x)))`;
  - the root `metadata` is wrapped twice;
  - 10 pages use `generateMetadata = localized(localized(pageTitle('...')))`, which does nothing because it wraps a function.

**Server and API code:** `tr(` 136, `localized(` 6.

**Other helpers:** `translate()` 2 (tablet page metadata, proxy), `trData()` 1 (topbar), `localizeData()` 3.

### 5.4 `en.ts` contents

- `EN`: 809 entries, covering UI text and backend error messages.
- `EN_DATA`: 95 data strings: breakdown categories, delay codes, quick messages, demo scenarios and talking points, overspeed levels, shifts, seed notes.
- `EN_PATTERNS`: 16 regex rules: idle, fuel sensor, overspeed, refuel, signal, dispatch suggestion, zone entry, location labels.

### 5.5 Where the language is stored

- **Cookie:** `fms_lang`, value `id` (default) or `en`.
- **Writing:** `components/shell/language-switch.tsx` sets it with `document.cookie` (path=/, max-age 1 year, samesite=lax), then calls `window.location.reload()`.
- **Server reading:** `cookies()` in `server/i18n.ts` (AsyncLocalStorage for route handlers, React `cache` for server components); raw headers in the proxy and route handlers.
- **Client:** receives the locale as a prop: `app/layout.tsx` passes it to `Providers`, which calls `setActiveLocale()` during render to set the global setting.
- **Not used:** localStorage, a locale segment in the URL.
- **Where the switch appears:** topbar (md and up), login page, tablet pairing screen, tablet menu.

### 5.6 Test guards

- `i18n.test.ts`, 8 tests:
  - every `tr('literal')` exists in `EN`;
  - JSX text is scanned for leftover Indonesian words;
  - placeholders match between Indonesian and English;
  - no en or em dashes;
  - demo scenario texts exist in `EN_DATA`;
  - `localizeData` behaves as expected.
- `e2e/i18n.spec.ts`: 5 tests.

## 6. Design system

### 6.1 Tokens: `apps/web/src/styles/tokens.css` (87 lines)

The file header says it is the only place in the UI that holds hex colors.
- **Dark theme** (`:root, :root[data-theme="dark"]`), 29 CSS variables:
  - surfaces and lines: bg, surface-1, surface-2, surface-3, line, line-subtle;
  - text and accent: ink, ink-2, ink-3, accent, accent-ink, accent-text;
  - status: st-operating, st-delay, st-standby, st-breakdown, st-offline, sev-serious;
  - charts and geofences: chart-1, chart-2, gf-loading, gf-dumping;
  - map: road-fill, road-casing, sign-face, sign-rim, sign-ink;
  - misc: shadow-float, status-outline.
- **Light theme:** `:root[data-theme="light"]` overrides 21 of them.
- **Tablet at night:** `:root[data-theme="dark"][data-surface="tablet"]` dims `--ink`.
- **Print:** `@media print` forces light values.

### 6.2 `@theme inline` block: `apps/web/src/app/globals.css`, lines 18 to 68 (file is 149 lines)

- 22 `--color-*` entries mapped to the variables. Not mapped: `sign-*`, `road-*`, `status-outline`.
- `--font-sans: var(--font-archivo)`.
- Type scale: ui 14/20, dense 13/18, label 12/16, section 16/22, title 22/28, kpi 28/32, hero 48/52, speed 112/112.
- Radius: sign 2px, control 6px, float 10px. Plus `--shadow-float`.

The rest of `globals.css`:
- `@custom-variant dark` (defined but never used).
- `@custom-variant rail-wide` (rail set to open, or auto at 1600 px and wider).
- Utilities: `tabular`, `stretch-condensed` (75%), `stretch-dense` (92%), `stretch-wide` (112%).
- Reduced-motion reset and `[data-capture]` / `[data-tour]` styles.
- Imports `tailwindcss`, `tw-animate-css` and `../styles/tokens.css`.

`lib/utils.ts` extends tailwind-merge with the custom font-size and radius groups.

### 6.3 Colors used at runtime and literals outside tokens.css

`lib/theme-colors.ts` reads 27 token names through `getComputedStyle` for MapLibre, canvas icons and ECharts.

Color literals outside `tokens.css`:
- `app/layout.tsx`: themeColor `#1b1a17`.
- `app/manifest.ts`: `#1b1a17` twice.
- `components/map/truck-sprites.ts`: SVG fill colors.
- `components/map/icons.ts`: 18 `rgba()` values for gloss and shadow.
- `lib/charts/theme.ts`: 1 `rgba()`.

The classes `border-sign-rim bg-sign-face` in `tablet-main.tsx` have no `@theme` mapping. An inline `style` with `var()` does the actual work.

### 6.4 Fonts

- Archivo through `next/font/google` in `app/layout.tsx`: latin subset, `wdth` axis, variable `--font-archivo`, display swap. It is fetched from Google at build time.
- Map labels use Noto Sans Regular and Medium PBF glyphs from `public/map/glyphs`.

### 6.5 Theme switching

- The control room has no toggle: `app/layout.tsx` hard-codes `<html data-theme="dark">`.
- The light theme is used only by:
  - the tablet (shift-based with manual override, see section 4);
  - print (`@media print`).
- Maps and charts read colors when they are created. `SiteMap` and `TabletMap` rebuild when the `theme` prop changes.

### 6.6 shadcn/ui and other shared UI

- **Config** (`apps/web/components.json`): style new-york, rsc true, baseColor neutral, cssVariables on, lucide icons. Primitives come from the unified `radix-ui` 1.8.1 package.
- **Components:** `components/ui/` has 14 files, 1079 lines.
  - Used (10): button (custom variants default, secondary, outline, ghost, destructive, link; sizes include `touch` at h-16), input, label, dialog, dropdown-menu, tooltip (+ TooltipProvider), sheet, switch, checkbox, popover.
  - Unused (4): scroll-area, select, separator, tabs. The tabs in `master-view` and the editor are hand-made.
- **Toasts:** `sonner` directly. `Toaster` is in `providers.tsx`; `toast` is called in 14 files. Editor toasts appear bottom-center through `geofences/notify.ts`.
- **Shared non-shadcn UI:**
  - `components/states/states.tsx`: EmptyState, ErrorState, Skeleton, LoadingRows
  - `components/shell/page-header.tsx`: PageHeader, PageBody
  - `components/shell/period-filter.tsx`: shift, today, 7d, 30d, mtd
  - `components/brand/logo.tsx`: Wordmark, PerspectiveMark
  - `components/live/status-badge.tsx`
  - `components/dispatch/mf-gauge.tsx`: SVG gauge
  - Icons: lucide-react.
- **Tables:** 12 hand-written `<table>` elements: breakdown-stats, dispatch-board, the chart table view, alerts-view, master-view, reports-view, fuel-view x2, production-view x2, safety-view x2. `@tanstack/react-table` is installed but never imported.
- **Sound:** `lib/sound.ts` plays Web Audio tones (breakdown, overspeed, message, order, warning), unlocked by a user gesture.

## 7. Charts

- **`apps/web/src/lib/charts/echarts-setup.ts`** (25 lines): `core.use([BarChart, LineChart, ScatterChart, GridComponent, TooltipComponent, LegendComponent, MarkLineComponent, DatasetComponent, CanvasRenderer])`.
  - Series types actually used: `bar` and `line`, plus `markLine` in `fuel-view` and `overview-view`.
  - Scatter and Dataset are registered but unused.
- **`lib/charts/theme.ts`** (56 lines): ECharts theme built from tokens. Uses chart-1 and chart-2 as the palette, hairline grid, id-ID axis numbers through `fmtNumber`, and tooltip styling.
- **`components/charts/chart.tsx`** (172 lines):
  - loads ECharts lazily (`import('@/lib/charts/echarts-setup')`);
  - takes a `build(colors)` option builder;
  - uses a ResizeObserver;
  - calls `setOption(notMerge)` when data changes;
  - draws an optional DOM `marker` line (playback);
  - has a table toggle for accessibility.
- **Usage** (10 instances on 5 pages):

| Page           | Charts                                                                                             |
| -------------- | -------------------------------------------------------------------------------------------------- |
| `/overview`    | 4: production per day or hour, cycle time per fleet, ritase per fleet, time distribution per class |
| `/production`  | 3: OB daily vs target, coal daily vs target, excavator productivity                                |
| `/fuel`        | 1: hourly fuel rate                                                                                |
| `/maintenance` | 1: top breakdown categories (`breakdown-stats.tsx`)                                                |
| `/playback`    | 1: speed line with marker                                                                          |

`/safety` has no charts (map plus tables), and neither does `/reports` (tables only).

## 8. Client-side exports, print, reports

- **No file is generated in the browser.** There is no Blob, CSV, xlsx or PDF library in UI code.
- **Excel:** built on the server (`server/modules/reports/excel.ts`, exceljs) and downloaded through `<a href="/api/reports/{type}?period=&format=xlsx" download>` in `components/reports/reports-view.tsx`. This is the only page with an export.
- **Print:**
  - a `window.print()` button on `/reports` ("Cetak / Simpan PDF");
  - a report letterhead on the page;
  - `print:` variants in the layout, rail, topbar and reports-view;
  - light tokens under `@media print`.

## 9. Tests

### 9.1 Unit tests

**Runner:** Vitest.
- The root `vitest.config.ts` has projects `packages/*` and `apps/*`.
- `apps/web/vitest.config.ts` runs in a node environment, includes `src/**/*.test.ts` and sets the `@` alias.
- There are no component or DOM tests: no jsdom, no Testing Library, no `.test.tsx` files.

**UI scope:** 5 files, 293 lines, 21 cases.

| File                                | Cases | What it checks                                                                                                                                     |
| ----------------------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lib/i18n/i18n.test.ts`             | 8     | Dictionary, `localized`, data translation, `localizeData`, demo texts, dash and placeholder rules, every `tr` literal in `EN`, no untranslated JSX |
| `lib/live/store.test.ts`            | 5     | Interpolation duration, repeated position, nothing moving, `applyLite` object reuse (2)                                                            |
| `lib/live/filter.test.ts`           | 2     | Per-role alert filter                                                                                                                              |
| `lib/nav.test.ts`                   | 3     | `safeNextPath` accept/reject, `homeFor`                                                                                                            |
| `components/playback/track.test.ts` | 3     | `trackLines` merge/split, `nearestPoint`                                                                                                           |

Backend: `server/realtime/sse.test.ts`, 2 cases.

### 9.2 E2E (`e2e/`, Playwright 1.64.1)

The app must be running with seed data and the demo panel enabled; the tests use `/api/demo/*` to reset, set speed and run scenarios.

**`e2e/smoke.spec.ts`** (80 lines, 6 tests):
- wrong password is rejected;
- the live map canvas is visible and fleet speeds change (SSE is flowing);
- scenario SCN-01 shows the DT-204 breakdown alert at KM 5,0;
- scenario SCN-05's dispatch suggestion can be approved;
- the geofence editor list, map and form open, and the Rute tab works;
- settings show default values (Toleransi 3, Ambang idle 5).

**`e2e/i18n.spec.ts`** (123 lines, 5 tests):
- Indonesian is the default and the EN choice survives a reload;
- server error messages follow the language;
- all 15 control-room pages contain no Indonesian words in English mode, and there are no hydration errors;
- the Excel report is in English (file name `daily-production-report`);
- the tablet is in English from pairing through PIN, P2H, main screen, menu and logout. Screenshots go to `output/e2e/i18n/`.

### 9.3 Playwright config (`playwright.config.ts`, repo root)

- testDir `./e2e`, timeout 180 s, `fullyParallel: false`, 1 worker, 1 retry on CI, `list` reporter, outputDir `output/e2e`.
- baseURL from `BASE_URL`, else `http://localhost:3200`. Traces kept on failure.
- Desktop Chrome at 1600x960, launch args `--use-angle=metal --enable-gpu --ignore-gpu-blocklist` (macOS GPU).

Related: `scripts/capture.mjs` (221 lines) takes Playwright chromium screenshots with `?capture=1` (`make capture`).

## 10. Dependencies (`apps/web/package.json`)

| Package                  | Version     | Used by UI?                                     |
| ------------------------ | ----------- | ----------------------------------------------- |
| @date-fns/tz             | 1.5.0       | server only                                     |
| @fms/db                  | workspace:* | server only                                     |
| @fms/domain              | workspace:* | yes (formatters, shift, match factor)           |
| @fms/shared              | workspace:* | yes (types; config/master in server components) |
| @tanstack/react-query    | 5.105.0     | yes                                             |
| @tanstack/react-table    | 9.3.1       | no (unused)                                     |
| @turf/turf               | 7.4.0       | yes (tablet-main, geofences/draw, editor-view)  |
| bcryptjs                 | 3.0.3       | server only                                     |
| class-variance-authority | 0.7.1       | yes                                             |
| clsx                     | 2.1.1       | yes                                             |
| date-fns                 | 4.4.0       | server only                                     |
| echarts                  | 6.1.0       | yes                                             |
| exceljs                  | 4.4.0       | server only                                     |
| hls.js                   | ^1.7.4      | yes (cameras/camera-screen, HLS outside Safari) |
| ioredis                  | 6.0.0       | server only                                     |
| iron-session             | 9.0.1       | proxy.ts + server                               |
| lucide-react             | 1.65.0      | yes                                             |
| maplibre-gl              | 5.24.0      | yes                                             |
| next                     | 16.4.6      | yes                                             |
| pino                     | 10.4.0      | server only                                     |
| radix-ui                 | 1.8.1       | yes                                             |
| react, react-dom         | 19.3.1      | yes                                             |
| server-only              | ^0.0.1      | server only                                     |
| sonner                   | 2.0.8       | yes                                             |
| tailwind-merge           | 3.7.0       | yes                                             |
| tw-animate-css           | 1.4.0       | yes (CSS import)                                |
| zod                      | 4.6.7       | server only                                     |
| zustand                  | 5.0.16      | yes                                             |

Other tooling:
- **Dev dependencies:** @tailwindcss/postcss 4.3.3, @types/geojson ^7946.0.16, @types/react 19.3.0, @types/react-dom ^19, tailwindcss 4.3.3.
- **Root dev dependencies:** @biomejs/biome 2.6.4, @playwright/test 1.64.1, @types/node ^24, esbuild 0.28.2, tsx 4.23.15, typescript 7.0.2, vitest 5.0.5.
- **Engines:** node >= 24, pnpm 12.15.0.
- **Scripts:** `predev` and `prebuild` run sync-assets; `dev` and `start` listen on `WEB_PORT` (3200) and host 0.0.0.0; `typecheck` is `next typegen && tsc`.
- **`next.config.ts`:** standalone output, typedRoutes, transpilePackages, serverExternalPackages, security headers, `allowedDevOrigins` for LAN addresses.

## 11. Size

### 11.1 Totals

UI scope TS/TSX without tests: 16,453 lines in 109 files.
- `components/`: 13,549 (feature components 12,470 + `ui/` 1,079)
- `lib/`: 2,284 (`en.ts` alone is 1,124)
- `app/`: 557 in 25 files
- `src/proxy.ts`: 63
- Tests: 293 lines in 5 files. CSS: 236 lines (globals 149, tokens 87).

### 11.2 By component folder

| Folder        | Lines |
| ------------- | ----- |
| geofences     | 1,890 |
| tablet        | 1,676 |
| reports       | 1,592 |
| map           | 1,584 |
| live          | 1,159 |
| ui            | 1,079 |
| dispatch      | 790   |
| alerts        | 557   |
| shell         | 493   |
| breakdowns    | 491   |
| playback      | 410   |
| chat          | 382   |
| settings      | 362   |
| master        | 336   |
| demo          | 324   |
| charts        | 172   |
| states        | 86    |
| cameras       | 120   |
| providers.tsx | 67    |
| brand         | 31    |

### 11.3 Files over 300 lines (20)

| File                                        | Lines |
| ------------------------------------------- | ----- |
| `lib/i18n/en.ts`                            | 1124  |
| `components/dispatch/dispatch-board.tsx`    | 741   |
| `components/tablet/tablet-main.tsx`         | 712   |
| `components/map/icons.ts`                   | 614   |
| `components/geofences/route-panel.tsx`      | 570   |
| `components/map/style.ts`                   | 522   |
| `components/geofences/editor-view.tsx`      | 522   |
| `components/alerts/alerts-view.tsx`         | 482   |
| `components/geofences/editor-map.tsx`       | 447   |
| `components/reports/overview-view.tsx`      | 441   |
| `components/chat/chat-view.tsx`             | 382   |
| `components/breakdowns/breakdown-board.tsx` | 379   |
| `components/reports/production-view.tsx`    | 371   |
| `components/settings/settings-view.tsx`     | 362   |
| `components/playback/playback-view.tsx`     | 348   |
| `components/master/master-view.tsx`         | 336   |
| `components/map/site-map.tsx`               | 333   |
| `components/tablet/setup-screens.tsx`       | 317   |
| `components/tablet/tablet-app.tsx`          | 309   |
| `components/reports/safety-view.tsx`        | 306   |

Just under the limit: `reports/fuel-view.tsx` (297). `map/truck-sprites.ts` is only 24 lines but 38.9 KB, because its lines are very long.

### 11.4 Functions and components over 50 lines (about 57; approximate line counts)

- **300 and more:** `buildStyle` (map/style.ts) 471, `EditorView` 416, `EditorMap` 360, `OverviewView` 333, `DispatchBoard` 323, `PlaybackView` 302.
- **200 to 299:**
  - `SiteMap` 281 (its init effect is about 207 and its frame closure about 72)
  - `TabletApp` 270 (its SSE effect is about 127)
  - `FuelView` 244, `TabletMain` 243, `MasterView` 243, `SafetyView` 237, `ProductionView` 212
- **100 to 199:**
  - `Thread` (chat) 199, `RoutePanel` 195, `AlertDrawer` 191, `LiveView` 189, `SettingsView` 175, `TabletMap` 174, `LoginScreen` (tablet) 164, `FleetPanel` 162, `UnitDetail` 160, `AlertsView` 159
  - `LiveConnector` 154 (its inner `handle` switch is about 100)
  - `DemoPanel` 150, `Chart` 147, `GeofenceForm` 143, `ChatView` 134, `ReportsView` 129, `SendForm` 111, `Card` (breakdown) 109, `MoveDialog` 108, `TopBar` 104, `BreakdownBoard` 102, `useRouteEditor` 101, `ChatSheet` 101
- **51 to 99:**
  - `LoginForm` 96, `ReportDialog` 88, `BreakdownSheet` 87, `Rail` 84, `TruckCard` 82, `BreakdownStats` 82, `KpiStrip` 74, `UnitCycles` 71, `P2hScreen` 71, `ActivateDialog` 68, `StatusSheet` 68, `PointsMap` 67
  - `EventFeed` 64, `Banners` 64, `MapControls` 63, `loadHeap` (icons) 59, `FeedToaster` 58, `TourRunner` 58, `OrdersPanel` 55, `RouteList` 55, `LoginPage` 54
- **Large non-function blocks:** `DRAW` object in `icons.ts` (78 lines), `MENU` in `nav.ts` (110), `SECTIONS` in `settings-view` (about 85).

## 12. Things that make the port harder

1. **Coupling runs both ways.** 22 UI files import `@/server/**` (2.5), and the backend imports UI `lib/i18n`, `lib/nav`, `lib/orders` and `lib/live/filter` (2.7). `en.ts` mixes UI strings, backend error messages (136 `tr(` calls in server code) and backend data dictionaries.
2. **Backend data is translated in the browser.** `localizeData` runs on every API and SSE payload, using exact matches in `EN_DATA` and 16 regex rules. next-intl has no equivalent, so a decision is needed: either the backend sends codes and parameters, or the FE keeps a data dictionary.
3. **The locale is global module state.** `setLocaleResolver` in `@fms/domain` is set during render, and all number and date formatting reads it. The formatters and the shift and match-factor logic come from `@fms/domain` and must also exist in the FE repo.
4. **The UI assumes the API is on the same origin:**
   - relative `/api/...` paths and `credentials: 'same-origin'`;
   - `EventSource` without `withCredentials`;
   - `<a download>` for Excel;
   - the `/api/auth/me` check.
     A separate origin needs credentials `include`, CORS, a shared cookie domain and CSRF protection (docs/10 item T9).
5. **Page gating depends on server internals.**
   - The proxy decrypts the session cookie (iron-session + `SESSION_SECRET`) and reads the role map from `users.json`.
   - The `(app)` layout and the login page need `currentUser`, `roleAccess`, `loadSiteConfig` and `env()`, and `env()` requires `DATABASE_URL` and `REDIS_URL`.
   - The login page shows `password_demo` from `users.json` for quick login.
6. **No typed client.** Every response type is a hand-written local type, and the `{data}|{error}` envelope is assumed everywhere.
7. **Domain constants are hard-coded in the UI:**
   - `PAYLOAD` per truck model (dispatch-board);
   - `LOADERS` EX-01 to EX-05 (chat-view);
   - standby and delay code lists (tablet-main);
   - P2H checklist (setup-screens);
   - `iconKindFor` by unit ID prefix (tablet-map);
   - dashcam units DT-204 and DT-103 (cameras page);
   - `DEMO_STREAMS` in cameras/page.tsx: 8 external public toll-road HLS URLs (CAM-01..06, dashcam-DT-204, dashcam-DT-103), fallback only when the local mp4 is missing;
   - default playback unit DT-204;
   - alert `ASSIGNEES`;
   - `CLASS_LABEL` (English and not localized);
   - the "PIN demo: 1234" hint.
8. **Static map data pipeline.** `sync-assets.mjs` copies `data/site` and `assets/brand` into `public/` and fixes geometries. MapLibre styles point at `/map/*` URLs, and the cameras page checks files on disk.
9. **Codemod leftovers.** 33 constants use `localized(localized(localized(...)))`, and 10 pages use a `localized(localized(pageTitle(...)))` wrapper that does nothing.
10. **Components talk through globals:** window CustomEvents (`fms:*`) and `window.__fmsMap` (used by the tour and the capture script).
11. **Size vs the template lint rules** (300 lines per file, 50 per function, complexity 10; docs/10-migration-plan.md item B9). In UI scope, 20 files and about 57 functions exceed the limits.
12. **Unused or half-used code:**
    - `@tanstack/react-table`;
    - 4 shadcn components;
    - ScatterChart and DatasetComponent;
    - the `dark:` variant;
    - `safeNextPath()`: tested but not used, and the login `next` check is weaker and accepts `/\host`-style paths;
    - the `?denied=` parameter;
    - `GET /api/breakdowns/[id]/suggestion`.
13. **Very new toolchain.** Next 16.4.6 (`proxy.ts`, generated `PageProps`/`RouteContext` types, typedRoutes), React 19.3, TypeScript 7.0.2, Vitest 5, ECharts 6, Tailwind 4.3. MapLibre is pinned to v5 because v6 broke.
14. **Performance work that the port should keep:**
    - per-field selectors;
    - `applyLite` reusing unchanged objects;
    - map loops limited to 20 fps;
    - `units` source maxzoom;
    - lazy, cached icon generation;
    - lazy ECharts import;
    - the chart marker overlay.
      One hotspot remains: playback calls `setIdx` on every animation frame, which re-renders the whole view.
15. **Thin UI test coverage.** There are no component tests, and the e2e tests depend on the demo endpoints, seed data and macOS GPU flags.
