# Site Editor S6 Pemandu arah tablet Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The tablet shows a turn-by-turn card on the map (arrow, distance, road) for the unit's active route and announces each maneuver by voice (Web Speech, active language) at about 300 m, 100 m and "now", once per maneuver per trip, with a mute button.

**Architecture:** Maneuvers are computed on the server from the road graph by one pure function `routeManeuvers` in `packages/domain/src/graph.ts` and ride in the existing tablet state (`fleet.haulSteps`, `fleet.retSteps`, `orderRoute.steps`). The tablet reuses the S5 helper `alongRoute` for the unit position on the route and a new pure `maneuverCalls` (next to `signsToAnnounce` in `along.ts`) for "what to say now". Voice goes through a tiny `lib/speech.ts` wrapper that never throws when `speechSynthesis` is missing; without a voice for the language the tablet falls back to the S5 `play('sign')` tone.

**Tech Stack:** TypeScript, `@fms/domain` pure functions, Next.js route/service (existing tablet module), React 19 + Zustand (tablet), Web Speech API, Web Audio (`lib/sound.ts`), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-12-site-editor-design.md` section 9 (Pemandu arah tablet), 8.3 (`alongRoute`, route key), 11 step 6. Builds on S5 plan `docs/superpowers/plans/2026-11-12-site-editor-s5.md` (Task 2 `alongRoute`/`signsToAnnounce`, Task 8 tablet sign toast).

## Shell rules for whoever executes this plan (also put them in every subagent brief)

- Read files and search text with the Read/Grep/Glob tools, not `cat`/`grep` chains.
- One simple command per Bash call. No `$(...)`, backticks, `for`/`while` loops or `( )` subshells.
- Change files with Edit/Write, never python/sed through heredocs. No `rm -rf`.
- Never kill or restart the shared dev stack (`:3200`). Web hot reloads; worker/simulator may run older code, tests must not depend on them.
- Commits: conventional, English, no `Co-Authored-By` or any Claude attribution line.

## Global Constraints

- Junction = node with >= 3 active segments (`active !== false`). Turn from bearing 25 m before and 25 m after the junction: |turn| < 25 deg straight, 25 to 150 left/right, > 150 U-turn. Last step = arrive (spec 9).
- Step shape exactly `{ atM, kind, road, lon, lat }` (spec 9), `kind` in `'left' | 'right' | 'straight' | 'uturn' | 'arrive'`.
- Announcements per maneuver per trip: far at <= 300 m (skipped when first seen < 120 m), near at <= 100 m, now at <= 25 m (spec 9).
- Off route = > 40 m from the route line for 10 s: guidance stops, card says "Di luar rute", no reroute (spec 9).
- Voice: `speechSynthesis` + `SpeechSynthesisUtterance`, `lang = 'id-ID'` or `'en-US'` following `currentLocale()`. Mute stored in `localStorage` per device with try/catch. Missing API or missing voice: text + tone, noted once on screen.
- Copy through `tr()` + `apps/web/src/lib/i18n/en.ts`; tokens only, no hex; no em/en dash; `tabular-nums` for numbers; no `backdrop-blur` over the map.
- Simulator untouched (spec 10: "Pemandu arah ... tidak ada dampak"). No migration.

## Decisions (spec left open; Abel can reverse)

1. **Straight on the same road is not a maneuver.** A junction passed straight with the same road code before and after produces no step (would announce "lurus" at every crossing). Straight onto a different road code is a step ("lurus ke HR-03").
2. **Road name in copy** = road code of the segment after the junction (`EdgeInput.road`, e.g. `HR-02`), as in the spec example. Arrive uses the destination name the tablet already shows (`destination` in `tablet-main.tsx`).
3. **Spoken text uses "meter"** ("300 meter lagi belok kiri ke HR-02"); the card shows the distance with `fmtDistance` and the action as a separate line.
4. **One announcement per update, highest stage wins**: at 90 m with nothing said yet only "near" is said and "far" is marked done too, so a late first sight never gives two utterances in a row.
5. **Off route needs movement**: the "Di luar rute" card only shows when the unit is > 40 m off for 10 s **and** moving (>= 5 km/h). Standing still off the line (loading spot inside the front, parking) hides the card instead, so a truck being loaded never reads "Di luar rute".
6. **Who gets guidance**: haulers on their fleet route, and any unit with an acknowledged follow-route order. Loader/support without an order: no card.
7. **Mute button lives on the card** (48 px icon button, `Volume2`/`VolumeX` + aria-label), key `fms.tablet.voice` (`'off'` = muted). Mute silences voice and the fallback tone of guidance only, not other tablet sounds.
8. **Voice unlock**: speech is first spoken only after `audioUnlocked()` (same "Aktifkan suara" tap as `lib/sound.ts`); a silent utterance is spoken from the same `unlock()` call so iOS/Android allow later speech.
9. **No voice for the language** (`getVoices()` has no voice whose `lang` starts with `id`/`en`, after `voiceschanged` or 1 s): one sonner `toast.info` per page load "Suara arahan tidak tersedia di perangkat ini. Arahan tampil sebagai teks dan nada." and tone `play('sign')` instead of voice.
10. **Steps are computed on every tablet state request** (cached road graph, a few junctions per route): no new column, no cache. Unknown edge (route built on a since deleted segment): steps `[]`, card hidden, tablet keeps working.

## Review Focus

- Position jitter around a threshold (unit at 299/301/299 m): must announce once. Test in Task 2 (`jitter di 300 m cuma sekali`).
- Unit passes the junction then the route key does not change (same trip): no repeat of earlier steps, next step becomes current. Test in Task 2 (`langkah yang sudah lewat tidak diumumkan lagi`).
- `speechSynthesis` missing (old WebView) or throwing: tablet renders and guidance text works. Test in Task 3 (`speak tanpa speechSynthesis tidak melempar`) and e2e Task 4 (init script deletes `speechSynthesis`).
- Route geometry where a junction is closer than 25 m to the route start or end: no crash, bearing uses the clamped point. Test in Task 1 (`simpang dekat awal rute`).
- Language switch mid-trip: next utterance uses the new language. Covered by building text and `lang` at speak time from `currentLocale()` (Task 3 test `bahasa EN`).

---

### Task 1: `routeManeuvers` in domain

**Files:**
- Modify: `packages/domain/src/graph.ts`, `packages/domain/src/graph.test.ts`

**Interfaces:**
- Produces:
  - `type ManeuverKind = 'left' | 'right' | 'straight' | 'uturn' | 'arrive'`
  - `type RouteStep = { atM: number; kind: ManeuverKind; road: string; lon: number; lat: number }`
  - `routeManeuvers(g: RoadGraph, edges: EdgeRef[], fromNode: string): RouteStep[]` (sorted by `atM`, last item `arrive` at path length with the end node position; `[]` when `edges` is empty or an edge is unknown). `atM` rounded to 0,1 m, lon/lat to 1e-7.

- [ ] **Step 1: failing tests** in `graph.test.ts`, synthetic graph (projection at `SITE_ORIGIN`, coordinates built from XY with `proj.toLonLat`): A(0,0) - J(0,200) - B(0,400) straight road `HR-01`, branch J - L(-200,200) road `HR-02`, branch J - R(200,200) road `HR-03`.
  - `belok kiri`: A>J>L gives `[{kind:'left', road:'HR-02', atM:200}, {kind:'arrive', atM:400}]`.
  - `belok kanan`: A>J>R gives `right` onto `HR-03`.
  - `lurus jalan sama tidak jadi langkah`: A>J>B gives only `arrive`.
  - `simpul 2 ruas bukan simpang`: deactivate J-R and J-L (`active:false`), A>J>B with a bend at J gives only `arrive`.
  - `simpang dekat awal rute`: route starting 10 m before J does not throw and gives a `left`.
  - `ruas tidak dikenal`: unknown edge id gives `[]`.
- [ ] **Step 2:** `pnpm --filter @fms/domain test graph` fails (`routeManeuvers` not exported).
- [ ] **Step 3: implement** with `g.buildPath`, node degree from `g.edges` (active only), cumulative node `atM` from `path.cum` at each edge end, bearings with `pointAt(path, at -/+ 25)` and the node point, signed diff in (-180, 180] (positive = right, compass headings).
- [ ] **Step 4:** test passes.
- [ ] **Step 5: commit** `feat(domain): route maneuvers from the road graph`

### Task 2: `maneuverCalls` + full haul check

**Files:**
- Modify: `packages/domain/src/along.ts`, `packages/domain/src/along.test.ts`
- Create: `apps/simulator/src/guidance.test.ts`

**Interfaces:**
- Consumes: `RouteStep` (Task 1), `alongRoute` (S5).
- Produces:
  - `type CallStage = 'far' | 'near' | 'now'`
  - `maneuverCalls(steps: readonly { atM: number }[], unitAtM: number, done: Set<string>): { index: number; stage: CallStage; distM: number }[]` (mutates `done`, keys `${index}:${stage}`; stage by `d = atM - unitAtM`: `0 <= d <= 25` now, `<= 100` near, `120 < d <= 300` far; marks lower stages done; returns at most one call per step).
  - `nextStep(steps, unitAtM): number` index of first step with `atM - unitAtM >= 0`, else last index (`-1` if empty).
- [ ] **Step 1: failing tests** in `along.test.ts`:
  - walk 0..1000 m step 8 m over steps at 400 and 800: calls exactly `far, near, now` for each, in order.
  - `pertama terlihat 110 m`: unit starts at 290 for step at 400: no far, then near, now.
  - `jitter di 300 m cuma sekali`: positions 99, 101, 99 (`d` 301, 299, 301, 299) give one far.
  - `langkah yang sudah lewat tidak diumumkan lagi`: after walking past step 0, moving back 5 m gives no call for it.
  - `nextStep` cases.
- [ ] **Step 2: failing test** `packages/domain/src/graph.test.ts` (executed there instead of `apps/simulator`, same routes from `data/site/routes.json`) `perjalanan haul penuh: 300/100/sekarang sekali per simpang`: for each route: `routeManeuvers(world.graph, haul.edges, haul.fromNode)`, path via `world.path(haul.id)`, coords via `world.proj.toLonLat`, walk every 8 m with `pointAt(path, d, 3)` (lane offset), `alongRoute` + `maneuverCalls`; assert every step with `atM >= 300` got exactly `far, near, now`, others got `near, now` or `now`, and no key twice.
- [ ] **Step 3:** implement; run `pnpm --filter @fms/domain test along` and `pnpm --filter @fms/simulator test guidance`, pass.
- [ ] **Step 4: commit** `feat(domain): maneuver announce helper for tablet guidance`

### Task 3: steps in tablet state, speech wrapper, guidance hook

**Files:**
- Modify: `apps/web/src/server/modules/tablet/tablet.repository.ts` (`tabletContext` also selects `h.edges, h.from_node, r.edges, r.from_node`; `activeOrderRoute` selects `r.edges, r.from_node`), `apps/web/src/server/modules/tablet/tablet.service.ts` (`state` maps them through `routeManeuvers(await roadGraph(), ...)` inside try/catch to `haulSteps`/`retSteps`/`steps`, raw edges not sent), `apps/web/src/components/tablet/types.ts`
- Create: `apps/web/src/lib/speech.ts`, `apps/web/src/lib/speech.test.ts`, `apps/web/src/components/tablet/guidance.ts`, `apps/web/src/components/tablet/guidance.test.ts`
- Modify: `apps/web/src/lib/sound.ts` (`unlock()` also calls `primeSpeech()`), `apps/web/src/lib/i18n/en.ts`

**Interfaces:**
- Produces:
  - `TabletState.fleet.haulSteps: RouteStep[]`, `retSteps: RouteStep[]`, `orderRoute.steps: RouteStep[]`.
  - `speech.ts`: `speechSupported(): boolean`, `speak(text: string): boolean` (cancels the previous utterance, `lang` from `currentLocale()`, returns false when unsupported, muted, or it throws), `primeSpeech(): void`, `voiceMuted(): boolean`, `setVoiceMuted(v: boolean): void`, `useVoiceMuted(): [boolean, (v: boolean) => void]`, `hasVoiceFor(locale): Promise<boolean>`.
  - `guidance.ts`: `stepAction(step, dest: string | null): string` (card line, capitalized), `stepSpeech(step, stage: CallStage, distM: number, dest: string | null): string`, `useGuidance({ steps, route, routeKey, me, dest }): { step: RouteStep; distM: number } | { offRoute: true } | null`.
- Copy (Indonesian keys, English in `en.ts`):
  - action: `belok kiri ke {0}` / `turn left onto {0}`, `belok kanan ke {0}` / `turn right onto {0}`, `lurus ke {0}` / `continue straight onto {0}`, `putar balik` / `make a U-turn`, `tiba di {0}` / `arrive at {0}`.
  - ahead: `{0} meter lagi {1}` / `In {0} meters, {1}`.
  - now: `Belok kiri sekarang` / `Turn left now`, `Belok kanan sekarang` / `Turn right now`, `Lurus terus` / `Continue straight`, `Putar balik sekarang` / `Make a U-turn now`, `Tiba di {0}` / `Arriving at {0}`.
  - `Di luar rute` / `Off route`, `Arahan berhenti sampai unit kembali ke rute.` / `Guidance paused until the unit is back on the route.`, `Suara arahan aktif` / `Guidance voice on`, `Suara arahan mati` / `Guidance voice off`, Decision 9 notice.
- [ ] **Step 1: failing tests**
  - `speech.test.ts` (node env, no `window`): `speak tanpa speechSynthesis tidak melempar` returns false; with a stub `globalThis.speechSynthesis` + `SpeechSynthesisUtterance` it speaks with `lang 'id-ID'`; `bahasa EN` after `setActiveLocale('en')` gives `'en-US'`; muted gives false and no call.
  - `guidance.test.ts`: `stepSpeech({kind:'left', road:'HR-02'}, 'far', 300)` = `300 meter lagi belok kiri ke HR-02`; `'now'` = `Belok kiri sekarang`; arrive now = `Tiba di Area Front EX-01`; `stepAction` capitalizes (`Belok kiri ke HR-02`).
- [ ] **Step 2:** `pnpm --filter @fms/web test speech guidance` fails.
- [ ] **Step 3: implement.** `useGuidance` keeps `done` and the off-route timer in refs, reset when `routeKey` changes (pattern of `useSignAlerts`); on each position change runs `alongRoute` + `maneuverCalls`, speaks the last call through `speak(stepSpeech(...))`, falls back to `play('sign')` when `speak` returns false and voice is not muted. Off route per Decision 5.
- [ ] **Step 4:** tests pass; `pnpm typecheck`.
- [ ] **Step 5: commit** `feat(tablet): route steps in tablet state and spoken guidance`

### Task 4: Guidance card on the tablet map + e2e

**Files:**
- Create: `apps/web/src/components/tablet/guidance-card.tsx`, `e2e/tablet-guidance.spec.ts`
- Modify: `apps/web/src/components/tablet/tablet-main.tsx` (pick steps like `route`, call `useGuidance`, render the card top-left on the map with the "Ikut arah" button under it), `apps/web/src/lib/i18n/en.ts`

**Interfaces:**
- Consumes: `useGuidance`, `useVoiceMuted`, `stepAction` (Task 3).
- Produces: `GuidanceCard({ g, dest, muted, onToggleMute })`. Card: `bg-surface-1/95`, `border-line`, `shadow-float`, `rounded-float`; arrow icon per kind (lucide `CornerUpLeft`, `CornerUpRight`, `ArrowUp`, `Undo2`, `Flag`) in a 56 px `bg-accent text-accent-ink` box; distance `fmtDistance` in `text-kpi tabular`; action line `text-section`; off-route variant with `TriangleAlert` and `st-delay` tokens. `role="status"`, `aria-live="polite"`. Max width 440 px; on `max-md` it spans `inset-x-3`.
- [ ] **Step 1: failing e2e** `e2e/tablet-guidance.spec.ts` (`startTabletShift(page, 'DT-103')`, `releaseTablet` in finally, `addInitScript` deleting `window.speechSynthesis`): `tabletState` has non-empty `fleet.haulSteps` and `fleet.retSteps` ending with `arrive`; the card (`getByRole('status', { name: /arahan/i })`) is visible with a distance and a known action; mute button toggles `aria-pressed` and `localStorage['fms.tablet.voice']`; page has no console error. Screenshots `output/e2e/tablet-guidance/card-1280.png`.
- [ ] **Step 2:** run `pnpm e2e e2e/tablet-guidance.spec.ts`, fails (no card).
- [ ] **Step 3: implement** card + wiring.
- [ ] **Step 4:** e2e passes; also `e2e/tablet-signs.spec.ts`, `e2e/site.spec.ts`, `e2e/smoke.spec.ts`.
- [ ] **Step 5:** screenshots 1280 day, 393 px, night into scratchpad `s6-*.png`, check against `docs/06-design-system.md`, fix.
- [ ] **Step 6: commit** `feat(tablet): guidance card with mute button`

### Task 5: Docs + verification

- [ ] `pnpm typecheck && pnpm lint && pnpm test`, `make sim-check`.
- [ ] Docs: 02 (feature + criteria), 04 (tablet state fields), 06 (guidance card, voice), 07 (no simulator impact line), 08 (demo beat), 12 (manual test items S6), spec status line, PROGRESS session note, README tablet line.
- [ ] `docs-sweep` agent over changed files, fix findings. Commit `docs: tablet turn-by-turn guidance (S6)`.
- [ ] Opus review over `feat/site-editor-s5..HEAD`, fix Critical/Important with a failing test first.
- [ ] Dev DB clean: `POST /api/demo/reset` 200; `git log --format=%B feat/site-editor-s5..HEAD` has no "co-authored".
