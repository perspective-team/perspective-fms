# Perspective FMS

A demo Fleet Management System for an open-pit coal mine. It looks and works like a real product. The only difference is the data source: a simulator today, real unit hardware later.

Built for a client pitch (November 2026; PoC January 2027, first go-live Q2 2027) and as a portfolio piece. Two-page team summary: [`docs/internal/perspective-fms-ringkasan-tim.pdf`](docs/internal/perspective-fms-ringkasan-tim.pdf) (Indonesian).

## What's inside

| Part                                   | Who uses it                                | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Control Room** (`/`)                 | Dispatchers, safety, maintenance, managers | Site Monitor (live map) with an event feed that has priority badges and a priority filter, top bar weather control (dispatchers record rain or clear; rain hours lower the standby counted in UA), unit list and per-unit detail (both with Excel export), KPI overview (with EWH), performance (plan vs actual per hour and over 12 months, Pareto with corrective actions, Internal / External / All hauling tabs, monthly haul plan imported from Excel, Excel export), alerts (Fleet Update, Excel export), operator attendance (on time, late, absent, Excel export), operator profiles (photo, name, NIK, Excel export), dispatch board and fleet setting (both with a search box; create or edit fleets with a road-graph route preview and planning figures, or import fleets from an Excel template with a preview; Excel export), find a replacement for a broken-down truck (with return after repair), chat, breakdowns (with expected ready time), production, fuel, safety and P2H and fit-to-work reports (Excel, CSV and print export), live map area name labels and a unit panel where dispatchers change status, operator, front, dumping, trips, payload, fuel and HM, P2H approval (approve or reject a pre-shift check before the unit may work; the approved check gets a QR code that opens a read-only copy without login), cutover shift (correct one shift's data with reasons and history, then close it, Excel export), playback, cameras (looping demo mine videos with a live CCTV-style clock; click a camera for a large view with its location map or the dashcam unit info), Site Editor with a View (read only) and an Editor view (geofences with destination boxes, a truck stop node picked per work area, custom roads drawn on the map, road STA markers, road signs placed on the map or imported from a CAD DXF file (sample: `data/site/sample-import.dxf`), with tablet alerts 200 m before a sign, routes, machine trail of hauler paths (snapped to the road centerline) over 1, 8 or 24 hours or 3 or 7 days (hover shows the road, busy/medium/quiet level and the top units, and pulses the hovered path) with a fleet filter), master data (Excel export), settings, shift hours and access rights (admin, central admin and developer; a site admin can only view access rights), custom roles, users and their access per site (`/users`), an overview of all sites (`/sites`), a Sites overview page for the control room TV (`/tv`), activity log (developer only: who signed in, failed sign-ins, data changes, tablet sign-ins, Excel export), light or dark theme |
| **Operator Tablet** (`/<site>/tablet`) | Operators in the unit cab                  | Login from the unit roster, with a search for same-crew operators moved from other units, pre-shift check (P2H), fit-to-work check, wait for P2H approval, P2H QR code, assignment card with a Start work button (Resume work once the shift has started), speed and limit, route with turn-by-turn guidance (card and voice in ID/EN, mutable), status, breakdown report, chat, dispatcher orders, end of shift with an end hour meter prefilled from the system (editable) and summary (Shift end in the Menu), large toast notifications. Works on tablets and phones                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **Simulator**                          | Nobody directly                            | 35 units moving around a fictional site, "Site Bukit Arang" (East Kalimantan), plus 10 demo scenarios (flat tire, overspeed, rain, queueing, a drowsy operator caught by the dashcam (SCN-10, Fatigue alert), and more) for the coal profile bka. The nickel profile wbn runs 61 ADTs (excavators are not units) and mbma runs 191 dump trucks; the demo tour skips scenarios a profile does not have                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

The UI is in Indonesian by default, with an English toggle (ID/EN) on the top bar, login, and tablet.

## How it works

```text
simulator ──raw telemetry──▶ Redis ──▶ worker ──▶ PostgreSQL + PostGIS
                                         │
                                         └──live events──▶ Redis ──▶ web (SSE) ──▶ Control Room, Tablet
```

- The simulator only sends raw data (GPS, speed, fuel), exactly what real hardware would send.
- The worker turns it into trips (ritase), unit status, overspeed, idle time, fuel use, alerts, KPIs, and dispatch suggestions.
- Browsers get live updates over Server-Sent Events (`/<site>/api/stream`, `/<site>/api/tablet/stream`).
- Every site has its own address (`/<site>/live`, `/<site>/tablet`). One login covers all sites the account may open (more than one: it lands on the overview at `/sites`). The worker and simulator run once per site, side by side.

Because the simulator never writes derived data, connecting real hardware later only means swapping the data source.

## Requirements

- Docker Desktop or OrbStack
- Node 24 LTS (`.nvmrc`)
- pnpm 12, through `corepack enable`

## Quick start

```bash
pnpm install
make up      # pitch mode: everything in Docker as a production build (creates .env with a random SESSION_SECRET, runs migrations; the web refuses the example secret)
make seed    # first time only: master data, site map, 30 days of history plus chat, dispatch orders and alerts (about 30 seconds); also turns quick login on
```

`make seed` restarts the running worker and simulator of that site by itself. With more than one site, name it: `make seed SITE=mbma`. Data already there? `make up` is enough. Stop with `make down`.

Site profiles: `bka` (coal, Site Bukit Arang, WITA, default), `wbn` (nickel, real client data in `data/profiles/wbn`, WIT) and `mbma` (saprolite hauling, real client data in `data/profiles/mbma`, rough map, WITA). All sites live in one database, `fms_app`: a `core` schema (sites, accounts, roles) and one schema per site, each with its own database account. All registered sites run side by side: one web app, and one worker, simulator and map converter per site. Add a site with `make site-add SITE=mbma`, stop or start one with `make site-down SITE=mbma` / `make site-up SITE=mbma`. The scripts write the `FMS_DB_PASSWORD_*` values in `.env`; do not fill them in by hand. `make seed SITE=<id>` and `make seed-prod SITE=<id>` only overwrite that site. Brand (name and logos) comes from `data/brands/<id>`: `make brand BRAND=enigma` (back: `make brand BRAND=btp`).

Data from before 24 Dec 2026 (one database per site) has to be moved once with `make site-import`. `make infra` stops and prints the exact command when it finds such data and no site exists yet. Steps: `docs/09-deploy.md` (Pindahkan data dari versi lama), for a server `docs/17-pindah-multi-site.md`.

To develop instead (web, plus a worker and simulator per site, on your machine with hot reload), use `make dev` (`make dev SITE=mbma` for one site). First time: `make infra && make seed`, then `make dev`. Only one mode can run at a time (both use port 3200).

Site map import: in Site Editor > Peta, upload a GeoPDF or GeoTIFF (up to 1 GB, with coordinates) as the base map and a DXF as a pit design layer. The `mapconv` service converts the upload to tiles (GDAL, no internet access), so it must be running (`make up` and `make dev` start it). Uploaded files live in the Docker volume `site_maps` (`data/local/site-maps` in `make dev`). Details: `docs/02-features.md`, `docs/04-architecture.md`, `docs/09-deploy.md`.

On first start the simulator fast-forwards from the start of the current shift. Live numbers settle after a few minutes (about 2 to 5, longer on a busy laptop).

## Using the app

| What                    | Where                                                                                        | Login                                               |
| ----------------------- | -------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Control Room            | <http://localhost:3200> (then `/<site>/...`, or `/sites` with more than one site)            | "Masuk cepat" (quick login), or password `demo1234` |
| Tablet                  | `http://<laptop IP>:3200/<site>/tablet` on the same Wi-Fi (`make lan-ip` prints the address) | Pick a unit and operator, PIN `1234`                |
| Demo Panel              | `Ctrl+Shift+D` in the Control Room                                                           | Press "Reset" before a demo                         |
| Guided tour (for video) | <http://localhost:3200/bka/live?tour=1>                                                      |                                                     |
| Health check            | <http://localhost:3200/api/health>                                                           | `status` should be `ok`                             |

The `developer` account has full access, is not in quick login and has no demo password. Quick login is off until `make seed` (laptop) or a developer (Pengaturan > Umum > Masuk cepat) turns it on; while it is off, demo accounts cannot log in at all. Only a developer can change the hauler limit per fleet (Pengaturan > Umum, 1 to 200, default 60). Locally, set `DEVELOPER_PASSWORD` in `.env` before the first `make seed`, or use `make user-add`. Seeding never changes the password of an existing account; use `make user-add` for that. The central admin role (`make user-add ROLE=central_admin ...`) opens every site and every menu except the activity log. Only `developer` and `central_admin` can change which menus each role sees ("Hak akses"); a site `admin` can only view that page. The `owner` role can only view: the server rejects every change. On a server, see `docs/09-deploy.md` (Akun developer).

## Commands

| Command                                       | What it does                                                                                                   |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `make`                                        | List every command                                                                                             |
| `make up`                                     | Everything in Docker, built from local code (pitch mode)                                                       |
| `make dev [SITE=<id>]`                        | Database in Docker, apps on the laptop with hot reload, a worker and simulator per site                        |
| `make seed [SITE=<id>]`                       | Load sample data into one site, then restart its Docker worker and simulator; `SITE` is optional with one site |
| `make up-prod`                                | Server: pull GHCR images and run them (no build)                                                               |
| `make seed-prod SITE=<id>`                    | Server: same, through the worker image (no Node); run `make up-prod` first                                     |
| `make site-up SITE=<id>`                      | Start the worker, simulator and map converter of one site                                                      |
| `make site-down SITE=<id>`                    | Stop them; the other sites keep running                                                                        |
| `make site-add SITE=<id>`                     | Create a site and load its sample data; its services start if the Docker web is running                        |
| `make site-import SITE=<id> FROM=<old db>`    | Move an old per-site database into `fms_app` (once)                                                            |
| `make brand BRAND=<id>`                       | Switch the brand (name and logos from `data/brands`, default `btp`); no seed needed                            |
| `make user-add USERNAME=.. ROLE=.. NAME=".."` | Create or update one account; password from `FMS_NEW_PASSWORD`; add `SITE=<id>` with more than one site        |
| `make user-add-prod ...`                      | Server: same as `make user-add`, through the worker image                                                      |
| `make restart`                                | `make down` then `make up`                                                                                     |
| `make check`                                  | Typecheck, lint (Biome), and unit tests (Vitest)                                                               |
| `pnpm e2e`                                    | Playwright smoke tests (the app must be running)                                                               |
| `make sim-check`                              | Run one simulated shift in memory and compare against calibration                                              |
| `make capture`                                | Take the demo screenshots into `output/screenshots/`                                                           |
| `make wbn-data`                               | Clean the WBN client Excel (`data/source/wbn`) into JSON in `data/profiles/wbn` (needs uv)                     |
| `make infra`                                  | Laptop: only PostgreSQL + PostGIS and Redis in Docker, plus migrations; creates an empty site if there is none |
| `make infra-base`                             | Same, but never creates a site (used by the server commands)                                                   |
| `make mapconv`                                | Only the map converter (`mapconv`, GDAL) in Docker; `make dev` runs it for you                                 |
| `make mapconv-test`                           | Map converter tests in a container (GDAL is not on the Mac)                                                    |
| `make down`                                   | Stop every container (database data is kept)                                                                   |
| `make reset`                                  | Delete **every** site and account, migrate, then create and seed `bka` only                                    |
| `make logs [SITE=<id>]` / `make ps`           | Container logs (all, or one site) and status                                                                   |
| `make psql` / `make redis-cli` `[SITE=<id>]`  | Database shell as that site's account, or its Redis; without `SITE`: schema `core`, Redis number 0             |
| `make migrate-new name=...`                   | Create a new SQL migration for the site schemas; add `SCHEMA=core` for `core`                                  |

## Project layout

```text
apps/web          Next.js: Control Room, Tablet, API routes, SSE
apps/worker       Telemetry processing: trips, status, overspeed, idle, fuel, dispatch suggestions
apps/simulator    Hardware emulator and demo scenarios
packages/domain   Pure mining formulas and helpers, with unit tests
packages/shared   Message types and schemas, Redis channel names, config loader
packages/db       Postgres client and seed scripts
data/             Site map and master data of bka (site/, master/), other sites (profiles/), brands (brands/)
infra/db/         SQL migrations (dbmate): migrations/ for each site schema, core/ for the core schema
e2e/              Playwright smoke tests
docs/             Specs 01 to 17, plus docs/internal (team summary)
```

## Tech stack

Node 24, TypeScript (strict), pnpm workspaces, Next.js 16 (App Router), React 19, Tailwind CSS 4 + shadcn/ui, MapLibre GL JS 5, Apache ECharts, Zustand, TanStack Query, Zod, PostgreSQL 16 + PostGIS 3.4 (raw SQL via `postgres`, no ORM), dbmate, Redis 7, pino, Vitest, Playwright, Biome, Docker. Rationale: `docs/04-architecture.md`.

## Documentation

The specs are in Indonesian.

| Doc                                                            | Topic                                                   |
| -------------------------------------------------------------- | ------------------------------------------------------- |
| [`docs/01-brief.md`](docs/01-brief.md)                         | Client context and needs                                |
| [`docs/02-features.md`](docs/02-features.md)                   | Features and acceptance criteria                        |
| [`docs/03-domain-mining.md`](docs/03-domain-mining.md)         | Mining terms and formulas (source of truth for numbers) |
| [`docs/04-architecture.md`](docs/04-architecture.md)           | Architecture, message formats, Redis, API, stack        |
| [`docs/05-data-model.md`](docs/05-data-model.md)               | Tables, seed, queries                                   |
| [`docs/06-design-system.md`](docs/06-design-system.md)         | Colors, typography, layout, map, copy, i18n             |
| [`docs/07-simulator.md`](docs/07-simulator.md)                 | Simulator behavior and demo scenarios                   |
| [`docs/08-demo-script.md`](docs/08-demo-script.md)             | Demo flow, screenshots, video                           |
| [`docs/09-deploy.md`](docs/09-deploy.md)                       | Running the GHCR images on a server                     |
| [`docs/10-migration-plan.md`](docs/10-migration-plan.md)       | Plan to move to `fe-fms` and `be-fms` after the pitch   |
| [`docs/17-pindah-multi-site.md`](docs/17-pindah-multi-site.md) | Moving an old server to all sites in one database       |

`PROGRESS.md` holds the phase checklist and session notes. `CLAUDE.md` holds the coding rules (also read by Claude Code).

## Contributing

1. Read `CLAUDE.md` (rules) and `PROGRESS.md` (current state).
2. Work on a feature branch and open a PR to `main`.
3. Run `make check` before pushing. For UI changes, also run `pnpm e2e` against `make up`.
4. Use Conventional Commits in English. Never commit `.env`.

## Builds and deployment

Every push to `main` that changes code runs `pnpm check` on GitHub Actions and then builds three images (web, worker, simulator) to GHCR (`.github/workflows/docker.yml`). Pushes that only touch `docs/` or `.md` files skip the build. Pull requests to `main` run `pnpm check` only, without building images.

The server is run by the ops side, not from this repo. They pull the images and start them with `make up-prod`. A server that still has one database per site must not be upgraded directly: move it by hand with [`docs/17-pindah-multi-site.md`](docs/17-pindah-multi-site.md). Pin its version (step A1 there) before this version is merged to `main`: the merge publishes a new `latest` image, which an old server checkout cannot start. Steps, required env vars, and server needs are in [`docs/09-deploy.md`](docs/09-deploy.md).

## Troubleshooting

- **Error page or empty numbers:** make sure `make seed` ran, then check <http://localhost:3200/api/health>.
- **Page keeps reloading in `make dev`:** stop it, delete `apps/web/.next`, start again.
- **Port 3200 already in use:** only one of `make dev` and `make up` can run. Each one stops with a message, before it builds or replaces anything, when the workers of the other are still running. Stop the other (`make down` for `make up`, Ctrl+C for `make dev`).
- **Tablet can't open the address:** the tablet and laptop must be on the same Wi-Fi, and the macOS firewall must allow incoming connections.
