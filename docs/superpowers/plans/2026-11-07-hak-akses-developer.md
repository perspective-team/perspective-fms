# Role developer + menu Hak akses: rencana implementasi

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Role baru `developer` dengan akses penuh, dan menu Hak akses tempat developer mengubah menu per role dari layar; hak akses pindah dari `users.json` ke database dan langsung berlaku untuk pengguna yang sedang masuk.

**Architecture:** Katalog kunci di `packages/shared/src/access.ts` jadi satu sumber kunci, grup, label, deskripsi, dan kunci terkunci; aturan murni (cek akses, halaman awal, validasi, diff) di `packages/domain/src/access.ts`. Tabel `role` + `role_access` (migration, seed dari `users.json`) dibaca web lewat cache per proses yang dicek ke versi Redis `KEYS.accessVersion` tiap request. Modul `access` (route -> controller -> service -> repository) menyimpan dengan cek versi (409), menulis `audit_log`, menaikkan versi, publish `site_changed { kind: 'access' }`; klien memanggil `router.refresh()` supaya rail ikut berubah. Layar `/access` = tabel role x menu dengan draft lokal, dialog ringkasan, riwayat.

**Tech Stack:** TypeScript strict, Next.js 16 App Router (`proxy.ts` runtime Node), Zod 4, `postgres` raw SQL, dbmate, ioredis, TanStack Query, sonner, Radix/shadcn, lucide-react, Vitest, Playwright, Biome.

**Spec:** `docs/superpowers/specs/2026-11-07-hak-akses-developer-design.md` (keputusannya final). Fitur berikutnya yang memakai hasil rencana ini: `docs/superpowers/specs/2026-11-07-jam-shift-design.md` (kunci `shifts`, kind `site_changed` baru), lalu kehadiran (kunci `attendance` lewat migration).

## Sebelum mulai

- Branch sudah di-rebase di atas fitur Shift selesai: ada `infra/db/migrations/20261107000000_shift_end.sql`, `packages/db/src/test-db.ts` (`withRollback`, `dbReady`), `packages/domain/src/session.ts`, alert type `hm_missing`. Kalau belum, berhenti dan lapor.
- Stack worktree ini terpisah (`COMPOSE_PROJECT_NAME=perspective-fms-next`): Postgres `localhost:5434`, Redis `localhost:6381`, web `http://localhost:3400`. Jalankan `make infra && make seed`, lalu `make check` harus hijau sebelum Task 1.

## Global Constraints

- Lapisan backend: route -> controller (Zod + `requireAccess`) -> service (logika, transaksi, publish) -> repository (SQL). SQL parameterized lewat tagged template.
- Migration baru `infra/db/migrations/20261108010000_role_access.sql` (urut sesudah `20261108000000_delay_codes_idle.sql`), header `-- migrate:up` / `-- migrate:down`. Jangan edit migration lama.
- Role tetap 6: `dispatcher, safety, manager, maintenance, admin, developer`. Developer `full_access`, tidak bisa diubah. Kunci `access` terkunci untuk developer. `shifts` default cuma developer. Admin semua kunci kecuali `access` dan `shifts`. Tidak ada lagi `'*'`.
- Key Redis cuma dari `packages/shared/src/channels.ts` (`KEYS.accessVersion`). Redis mati: hak akses dimuat ulang paling lama tiap 30 detik.
- Error API: 409 `ACCESS_STALE`, 400 `ACCESS_INVALID`. Semua pesan lewat `tr()` + kamus `apps/web/src/lib/i18n/en.ts`.
- Teks UI lewat `tr()` / `localized()` + entri EN. Tanpa em dash (U+2014) atau en dash (U+2013), sentence case, tanpa panah di tombol.
- Warna cuma token, tanpa hex di komponen, tanpa `backdrop-blur`. Status terbaca tanpa warna (centang vs kosong, ikon gembok). Target klik control room minimal 32 px. Tiap tampilan data punya state memuat dan error (kosong kalau bisa kosong).
- Next 16 berbeda dari ingatan: baca panduannya di `apps/web/node_modules/next/dist/docs/` sebelum memakai API Next yang belum dipakai di repo (`apps/web/AGENTS.md`).
- Tes: `make check` (Makefile mengekspor `.env`, jadi tes integrasi kena DB worktree 5434). Satu file: `DATABASE_URL=postgres://fms:fms_dev_pw@localhost:5434/fms?sslmode=disable pnpm vitest run <file>`; tanpa prefix itu tes jatuh ke DB checkout utama (5433).
- App lokal: `make dev` (web 3400), simpan PID-nya, hentikan lewat PID itu. Jangan `pkill -f "next dev"` atau skill `restart-dev` apa adanya: ikut mematikan stack checkout utama.
- E2E: `BASE_URL=http://localhost:3400 pnpm e2e`. Akun developer butuh `DEVELOPER_PASSWORD` (minimal 12 karakter) di `.env` worktree; `.env` tidak di-commit.
- Shell untuk subagent: baca/cari pakai Read/Grep/Glob, satu perintah sederhana per Bash call, tanpa `$(...)`, backtick, loop, subshell; ubah file pakai Edit/Write; jangan `rm -rf`.
- Commit: conventional commits Inggris singkat, tanpa baris atribusi Claude. Jangan ikut commit `CLAUDE.md`, `docs/10-migration-plan.md`, `docs/migration/` (Abel sedang mengedit).
- Cek per task: `make check` hijau sebelum commit.

## Review Focus

1. `make user-add-prod` dengan argumen salah ketik atau kurang (subcommand `usr`, flag tanpa `user`) tidak boleh jatuh ke seed penuh yang mengosongkan DB server: gagal dengan cara pakai, DB tidak tersentuh. Tes di Task 3.
2. Redis mati atau lambat: halaman dan API tetap menjawab (ioredis di repo ini `maxRetriesPerRequest: null`, jadi `GET` biasa menggantung selamanya), hak akses dimuat ulang paling lama tiap 30 detik, dan saat Redis hidup lagi cache dimuat ulang sekali. Tes di Task 4.
3. Developer A mulai mengubah, developer B menyimpan, halaman A memuat data baru di belakang layar: simpan A tetap 409 (versi dasar draft tidak ikut naik), bukan menimpa diam-diam. Tes di Task 6 dan Task 8.
4. Halaman awal tidak pernah menunjuk halaman yang tidak boleh dibuka (menu halaman awal dicabut, kunci tanpa halaman seperti `shifts`, role tanpa halaman sama sekali): tidak ada redirect berulang. Tes di Task 1 dan Task 2.
5. `make user-add USERNAME=" Developer"` (huruf besar/spasi): akun tersimpan `developer`, karena login mengecilkan username. Tes di Task 3.

## Data default

Katalog, urutan = urutan rail dan baris tabel. `short` cuma dipakai `NAV` di `apps/web/src/lib/nav.ts`.

| key           | grup        | label             | deskripsi                                            | short                                     |
| ------------- | ----------- | ----------------- | ---------------------------------------------------- | ----------------------------------------- |
| `live`        | monitoring  | Peta Live         | Posisi dan status semua unit secara langsung         | Peta                                      |
| `overview`    | monitoring  | Ringkasan         | KPI shift, produksi, dan ketersediaan alat           | Ringkasan                                 |
| `alerts`      | monitoring  | Alert Center      | Daftar alert, terima, tugaskan, dan selesaikan       | Alert                                     |
| `cameras`     | monitoring  | Kamera            | CCTV tambang dan dashcam unit                        | Kamera                                    |
| `dispatch`    | controlling | Dispatch          | Papan dispatch, perintah ke unit, dan saran dispatch | Dispatch                                  |
| `chat`        | controlling | Komunikasi        | Pesan ke operator dan broadcast                      | Chat                                      |
| `geofences`   | controlling | Rute & Geofence   | Ubah geofence dan buat rute                          | Rute                                      |
| `maintenance` | controlling | Breakdown         | Papan breakdown dan perbaikan unit                   | Breakdown                                 |
| `production`  | reporting   | Produksi & Ritase | Produksi, ritase, dan cycle time                     | Produksi                                  |
| `fuel`        | reporting   | BBM               | Pemakaian BBM, isi BBM, dan anomali                  | BBM                                       |
| `safety`      | reporting   | Safety            | Overspeed dan pembinaan operator                     | Safety                                    |
| `playback`    | reporting   | Playback          | Putar ulang jejak unit                               | Playback                                  |
| `reports`     | reporting   | Laporan           | Laporan harian dan export Excel                      | Laporan                                   |
| `master`      | system      | Master Data       | Unit, operator, geofence, dan kode delay             | Master                                    |
| `settings`    | system      | Pengaturan        | Aturan site dan target produksi                      | Atur                                      |
| `shifts`      | system      | Jam shift         | Jam mulai shift dan ISHOMA                           | (belum, halaman dibuat rencana Jam shift) |
| `access`      | system      | Hak akses         | Menu yang boleh dibuka tiap role                     | Akses                                     |

Default per role (migration dan `users.json` wajib sama; kunci ditulis urut katalog):

| role        | name        | sort | home        | kunci                                                                                                                        |
| ----------- | ----------- | ---- | ----------- | ---------------------------------------------------------------------------------------------------------------------------- |
| dispatcher  | Dispatcher  | 1    | live        | live, overview, alerts, cameras, dispatch, chat, geofences, maintenance, production, fuel, safety, playback, reports, master |
| safety      | Safety      | 2    | live        | live, alerts, cameras, chat, safety, playback, reports                                                                       |
| manager     | Manajemen   | 3    | overview    | live, overview, maintenance, production, fuel, safety, reports, master                                                       |
| maintenance | Maintenance | 4    | maintenance | live, alerts, maintenance, fuel, reports, master                                                                             |
| admin       | Admin       | 5    | live        | 15 kunci: semua kecuali shifts dan access                                                                                    |
| developer   | Developer   | 6    | live        | full_access, tanpa baris role_access                                                                                         |

`role.description` NULL. Total 50 baris `role_access`.

---

### Task 1: Katalog hak akses + aturan murni

**Files:**
- Create: `packages/shared/src/access.ts`, `packages/shared/src/access.test.ts`, `packages/domain/src/access.ts`, `packages/domain/src/access.test.ts`
- Modify: `packages/shared/src/domain-enums.ts:30` (`ROLES` + `'developer'`), `packages/shared/src/index.ts`, `packages/shared/src/channels.ts`, `packages/shared/src/master.ts:108`, `packages/domain/src/index.ts`, `packages/domain/src/format.ts` + `format.test.ts`, `apps/web/src/lib/nav.ts:149-159`, `apps/web/src/lib/i18n/en.ts`

**Interfaces:**
- Produces (`@fms/shared`):
  - `ACCESS_GROUPS = ['monitoring','controlling','reporting','system'] as const`, `type AccessGroup`
  - `ACCESS_KEYS` (17 kunci urut katalog), `type AccessKey`
  - `type AccessCatalogItem = { key: AccessKey; group: AccessGroup; label: string; description: string; lockedTo: Role | null }`, `ACCESS_CATALOG: readonly AccessCatalogItem[]` (isi tabel Data default, `access.lockedTo = 'developer'`, lainnya null)
  - `accessLockedTo(key: AccessKey): Role | null`
  - `ROLE_NAMES: Record<Role, string>` (kolom name tabel role)
  - `type RoleAccessEntry = { fullAccess: boolean; homeKey: AccessKey; keys: readonly AccessKey[] }`, `type AccessMap = Record<Role, RoleAccessEntry>`
  - `roleAccessSeedEntrySchema` = union `{ full_access: true, home }` | `{ home, keys: AccessKey[] min 1 }`; `roleAccessFileSchema = z.record(z.enum(ROLES), roleAccessSeedEntrySchema)`; `type RoleAccessSeedEntry`
  - `accessMapFromSeed(file: Record<Role, RoleAccessSeedEntry>): AccessMap` (full access: `keys: []`)
  - `type AccessRoleInput = { id: Role; keys: readonly AccessKey[]; homeKey: AccessKey }`
  - `type RoleChange = { roleId: Role; added: AccessKey[]; removed: AccessKey[]; homeFrom: AccessKey; homeTo: AccessKey }`
  - `type AccessIssueCode = 'no_menu' | 'home_not_checked' | 'locked_key' | 'full_access_role' | 'duplicate_role'`, `type AccessIssue = { roleId: Role; code: AccessIssueCode; key?: AccessKey }`
  - Kontrak API: `type AccessRoleData = { id: Role; name: string; fullAccess: boolean; homeKey: AccessKey; userCount: number; keys: AccessKey[] }`, `type AccessData = { roles: AccessRoleData[]; catalog: AccessCatalogItem[]; version: number; updatedAt: string | null; updatedBy: string | null }`, `type AccessHistoryItem = { id: number; at: string; by: string | null; changes: RoleChange[] }`
  - `KEYS.accessVersion = 'access:version'` (counter `INCR` tiap simpan)
- Produces (`@fms/domain`):
  - `canAccess(map: AccessMap, role: Role, key: AccessKey): boolean`: kunci terkunci ke role lain selalu false; lalu `fullAccess || keys.includes(key)`; role tanpa entri false.
  - `accessKeysOf(map: AccessMap, role: Role): AccessKey[]` (urut katalog, lewat `canAccess`)
  - `nextHomeKey(keys: readonly AccessKey[], current: AccessKey, pageKeys: readonly AccessKey[]): AccessKey | null`: `current` kalau masih di `keys ∩ pageKeys`, selain itu kunci pertama urut katalog di irisan itu, kosong null.
  - `diffAccess(current: AccessMap, roles: readonly AccessRoleInput[]): RoleChange[]` (urut `ROLES`, added/removed urut katalog, role tanpa perubahan tidak ikut)
  - `type AccessSaveResult = { ok: true; changes: RoleChange[] } | { ok: false; issues: AccessIssue[] }`
  - `validateAccessSave(current: AccessMap, roles: readonly AccessRoleInput[], pageKeys: readonly AccessKey[]): AccessSaveResult`. Per role, urutan cek: `duplicate_role`, `full_access_role`, `locked_key` (sertakan `key`), `no_menu` (irisan `keys` dan `pageKeys` kosong), `home_not_checked` (`homeKey` tidak di irisan itu; tidak dilaporkan kalau sudah `no_menu`). Kunci input di-dedupe.
  - `seesAllAlerts(role: Role): boolean` (admin dan developer)
  - `fmtList(items: readonly string[]): string` di `format.ts`: `Intl.ListFormat` bahasa aktif (`id`/`en`), `type: 'conjunction'`.

- [ ] **Step 1: Tulis tes gagal.** `packages/shared/src/access.test.ts`:
  - `ACCESS_CATALOG.map(c => c.key)` sama persis dengan `[...ACCESS_KEYS]`, tanpa duplikat.
  - `accessLockedTo('access')` `'developer'`, kunci lain null; grup `shifts` `'system'`.
  - `Object.keys(ROLE_NAMES)` sama dengan `[...ROLES]`, `ROLES` memuat `'developer'`.
  - `roleAccessSeedEntrySchema` terima `{ full_access: true, home: 'live' }` dan `{ home: 'live', keys: ['live'] }`; tolak `keys: []` dan `keys: ['xyz']`.
  - `accessMapFromSeed` (fixture semua role) -> developer `{ fullAccess: true, homeKey: 'live', keys: [] }`.
  - `KEYS.accessVersion` `'access:version'`.

  `packages/domain/src/access.test.ts` (fixture `MAP` = tabel Data default lewat `accessMapFromSeed`, `PAGE` = `ACCESS_KEYS` tanpa `shifts`):
  - `canAccess`: developer true untuk semua `ACCESS_KEYS`; safety `safety` true, `fuel` false; entri admin palsu berisi `access` tetap false.
  - `accessKeysOf(MAP, 'safety')` -> `['live','alerts','cameras','chat','safety','playback','reports']`; developer -> semua kunci.
  - `nextHomeKey(['alerts','live'],'live',PAGE)` `'live'`; `(['safety','alerts'],'live',PAGE)` `'alerts'`; `(['shifts'],'live',PAGE)` null.
  - `validateAccessSave`: safety + `fuel` -> ok, `changes` `[{ roleId: 'safety', added: ['fuel'], removed: [], homeFrom: 'live', homeTo: 'live' }]`; safety `keys: []` -> tepat satu issue `no_menu`; safety `keys: ['shifts'], homeKey: 'shifts'` -> `no_menu` (Review Focus 4); safety `keys: ['live','fuel'], homeKey: 'cameras'` -> `home_not_checked`; admin + `access` -> `{ code: 'locked_key', key: 'access' }`; developer -> `full_access_role`; safety dua kali -> `duplicate_role`; input sama dengan MAP -> ok, `changes: []`.
  - `seesAllAlerts`: admin dan developer true, dispatcher false.

  `format.test.ts`: `fmtList(['BBM'])` `'BBM'`; `['BBM','Kamera']` `'BBM dan Kamera'`; tiga -> `'BBM, Kamera, dan Playback'`; bahasa en, `['Fuel','Cameras','Playback']` -> `'Fuel, Cameras, and Playback'`.
- [ ] **Step 2:** `pnpm vitest run packages/shared/src/access.test.ts packages/domain/src/access.test.ts packages/domain/src/format.test.ts` -> FAIL (modul belum ada).
- [ ] **Step 3:** Implementasi. Supaya tetap hijau setelah `ROLES` bertambah: `usersFileSchema.role_access` jadi `z.partialRecord(z.enum(ROLES), z.array(z.string()))` sementara (Zod 4 `z.record` berkunci enum wajib lengkap; Task 2 menggantinya), `ROLE_LABEL` di `nav.ts` dapat `developer: 'Developer'`, EN `Developer: 'Developer'`.
- [ ] **Step 4:** Tes Step 2 PASS, `make check` hijau.
- [ ] **Step 5:** Commit `feat(shared): access catalog, developer role and pure access rules`.

---

### Task 2: Menu dan penegakan akses memakai model baru (masih dari `users.json`)

Perilaku semua role tidak berubah. Sumber masih file, Task 4 memindahkannya ke DB.

**Files:**
- Create: `apps/web/src/components/shell/menu-icons.ts`
- Modify: `data/master/users.json` (`role_access` bentuk baru), `tools/master/generate_master.py:314-320` (`ROLE_ACCESS` sama persis, supaya `make site-data` tidak mengembalikan bentuk lama), `packages/shared/src/master.ts:103-110` (`role_access: roleAccessFileSchema`), `packages/shared/src/access.test.ts`, `apps/web/src/server/auth/access.ts`, `apps/web/src/lib/nav.ts`, `apps/web/src/lib/nav.test.ts`, `apps/web/src/components/shell/rail.tsx`, `apps/web/src/server/auth/guard.ts`, `apps/web/src/proxy.ts`, `apps/web/src/app/page.tsx`, `apps/web/src/app/login/page.tsx:19`, `apps/web/src/server/modules/auth/auth.controller.ts`, `apps/web/src/server/modules/geofences/geofences.controller.ts:36,41,47`, `apps/web/src/server/modules/routes/routes.controller.ts:13,18,24`, `apps/web/src/server/modules/alerts/alerts.service.ts:19`, `apps/web/src/server/modules/alerts/alerts.repository.ts:26,40`, `apps/web/src/lib/live/filter.ts:5` + `filter.test.ts`, `apps/web/src/lib/i18n/en.ts`, `apps/web/src/lib/i18n/i18n.test.ts`

**Interfaces:**
- Consumes: semua Produces Task 1.
- Produces:
  - `users.json > role_access`: `{ "<role>": { "home": "live", "keys": [...] } }`, developer `{ "full_access": true, "home": "live" }`, isi = tabel Data default.
  - `roleAccess(): AccessMap` di `server/auth/access.ts` = `accessMapFromSeed(masterFiles.users().role_access)` (sementara, sinkron).
  - `nav.ts`: `type MenuItem = { key: AccessKey; href: Route; label: string; short: string; group: AccessGroup }`; `MENU` = entri `ACCESS_CATALOG` yang punya entri `NAV: Partial<Record<AccessKey, { href: Route; short: string }>>`, urut katalog, dibungkus `localized`; `PAGE_KEYS: readonly AccessKey[]` (kunci `MENU`); `GROUP_LABEL: Record<AccessGroup, string>` (pindah dari rail); `ROLE_LABEL = localized({ ...ROLE_NAMES })`; `menuFor(access: AccessMap, role: Role): MenuItem[]`; `homeFor(access: AccessMap, role: Role): Route | null` (href `homeKey` kalau `canAccess` dan ada di `MENU`, selain itu menu pertama yang boleh, tidak ada null); `menuForPath`, `safeNextPath` tetap. Dihapus: `MENU_KEYS`, `MenuKey`, `RoleAccess`, `canAccess` lokal (pakai domain).
  - `MENU_ICONS: Record<AccessKey, LucideIcon>`: ikon rail yang ada + `shifts: CalendarClock`, `access: KeyRound`. Rail dan tabel Hak akses memakai ini.
  - `requireAccess(...accessKeys: AccessKey[]): Promise<ControlSession>`.
  - Proxy: `homeFor` null -> respon 403 teks `translate(locale, 'Akun ini belum punya menu. Hubungi developer untuk menambah akses.')`; halaman ditolak -> redirect ke `homeFor` + `?denied=<key>` seperti sekarang. Karena `homeFor` cuma mengembalikan halaman yang boleh dibuka, redirect berulang tidak mungkin.
  - `/` dan `/login`: `homeFor` null -> `/login` / tampilkan form tanpa redirect. `loginController`: `redirectTo: homeFor(...) ?? '/login'`. `meController`: `access: accessKeysOf(map, role)`.
  - Geofence create/update/remove `requireAccess('geofences', 'master')`; rute preview/create/remove `requireAccess('geofences')`; kirim rute tetap `requireAccess('dispatch')`.
  - Alert: `alertVisibleTo`, `alerts.service.detail`, `listAlerts`, `countOpen` memakai `seesAllAlerts(role)`.

- [ ] **Step 1: Tulis tes gagal.**
  - `nav.test.ts` (fixture `MAP` dari `masterFiles.users().role_access`): `homeFor(MAP,'manager')` `'/overview'`, `'maintenance'` `'/maintenance'`, `'developer'` `'/live'`; safety dengan `homeKey: 'cameras'` tapi `cameras` tidak dicentang -> `'/live'`; `homeKey: 'shifts'` dengan kunci `['shifts','alerts']` -> `'/alerts'`; kunci cuma `['shifts']` -> null (Review Focus 4). `menuFor(MAP,'safety').map(m => m.key)` -> urutan tabel Data default; admin tanpa `access`, dengan `settings`; dispatcher dengan `geofences`. Setiap item `MENU` punya entri katalog dengan `label` dan `group` sama; `PAGE_KEYS` tanpa `shifts` dan `access`. Tes `safeNextPath` lama tetap.
  - `filter.test.ts`: alert `['dispatcher']` sampai ke developer.
  - `i18n.test.ts`: `it('katalog hak akses dan nama role punya terjemahan')`: setiap `label`/`description` di `ACCESS_CATALOG` dan setiap nilai `ROLE_NAMES` ada sebagai kunci `EN`.
  - `access.test.ts` (shared): `users.json` asli lolos `usersFileSchema`; hasil `accessMapFromSeed` sama dengan tabel Data default (admin 15 kunci tanpa `access`/`shifts`).
- [ ] **Step 2:** `pnpm vitest run apps/web/src/lib packages/shared` -> FAIL.
- [ ] **Step 3:** Implementasi. Kamus EN: deskripsi katalog, `'Jam shift'`, `'Hak akses'`, teks 403, dan entri identitas untuk label Inggris (pola `Admin: 'Admin'` yang sudah ada: Alert Center, Dispatch, Safety, Playback, Breakdown, Master Data, Dispatcher, Maintenance). Cek nama ikon di `lucide-react` terpasang.
- [ ] **Step 4:** PASS, `make check` hijau. `make dev`, cek cepat: rail dispatcher, safety, manager, admin sama seperti sebelum; manager mendarat di `/overview`; dispatcher membuka `/geofences`; safety membuka `/geofences` dialihkan ke `/live`. `BASE_URL=http://localhost:3400 pnpm e2e e2e/smoke.spec.ts` lulus.
- [ ] **Step 5:** Commit `refactor(web): menu and access checks on the access catalog`.

---

### Task 3: Tabel role + seed + akun developer + `make user-add`

**Files:**
- Create: `infra/db/migrations/20261108010000_role_access.sql`, `packages/db/src/repo/access.ts`, `packages/db/src/repo/access.test.ts`, `packages/db/src/seed/access.ts`, `packages/db/src/seed/args.ts`, `packages/db/src/seed/args.test.ts`, `packages/db/src/seed/user.ts`, `packages/db/src/seed/user.test.ts`
- Modify: `packages/db/src/index.ts`, `packages/db/src/seed/master.ts` (`ALL_TABLES`, role sebelum `app_user`, user `password_env`), `packages/db/src/seed/run.ts`, `packages/db/package.json` (script `"user": "tsx src/seed/run.ts user"`), `packages/shared/src/master.ts` (user: `quick_login?: boolean`, `password_env?: string` regex `^[A-Z][A-Z0-9_]*$`), `data/master/users.json` + `tools/master/generate_master.py:307-313` (user developer), `apps/web/src/app/login/page.tsx:57`, `Makefile`, `.env.example`

**Interfaces:**
- Consumes: Task 1 (`AccessMap`, `ACCESS_KEYS`, `ROLE_NAMES`, `accessMapFromSeed`, `KEYS.accessVersion`).
- Produces:
  - Tabel persis spec: `role (id text PK, name text NOT NULL, description text, sort smallint NOT NULL, full_access boolean NOT NULL DEFAULT false, home_key text NOT NULL, updated_at timestamptz, updated_by text REFERENCES app_user(id))`, `role_access (role_id text REFERENCES role(id) ON DELETE CASCADE, access_key text NOT NULL, PRIMARY KEY (role_id, access_key))`. `app_user.role` jadi FK bernama `app_user_role_fkey`.
  - `loadAccessMap(sql: Db | DbTx): Promise<AccessMap>` (`packages/db/src/repo/access.ts`, diekspor dari index): kunci di luar `ACCESS_KEYS` diabaikan, urut katalog; role yang tidak ada di DB diisi `{ fullAccess: false, homeKey: 'live', keys: [] }`.
  - `type RoleSeedRow = { id: Role; name: string; sort: number; fullAccess: boolean; homeKey: AccessKey }`; `roleSeedRows(users: UsersFile): { roles: RoleSeedRow[]; access: { roleId: Role; accessKey: AccessKey }[] }` (name dari `ROLE_NAMES`, sort = indeks `ROLES` + 1); `seedRoles(sql: Db, users: UsersFile): Promise<{ role: number; role_access: number }>`.
  - `type SeedCommand = { cmd: 'seed'; only: 'master' | null } | { cmd: 'user'; username: string; role: string; name: string; title: string | null }`; `parseSeedCommand(argv: readonly string[]): SeedCommand` (lempar `Error` berisi cara pakai untuk subcommand atau opsi yang tidak dikenal).
  - `checkNewPassword(pw: string | undefined): string | null` (pesan error atau null; minimal 12 karakter, maksimal 72 byte batas bcrypt).
  - `selectSeedUsers(users: UsersFile['users'], env: Record<string, string | undefined>): { create: { user: UsersFile['users'][number]; password: string | null }[]; skipped: { username: string; reason: string }[] }` (`password` null = password demo).
  - `addUser(sql: Db, p: { username: string; role: string; name: string; title: string | null; password: string }): Promise<'created' | 'updated'>`: username di-trim dan dikecilkan, regex `^[a-z0-9._-]{3,32}$`; role wajib di `ROLES`; upsert `app_user` (hash bcrypt, `is_active = true`); `audit_log` actor `'cli'`, action `user_add`/`user_update`.
  - User baru di `users.json`: `{ "username": "developer", "name": "Developer", "role": "developer", "title": "Developer sistem", "quick_login": false, "password_env": "DEVELOPER_PASSWORD" }`.
  - `make user-add USERNAME=... ROLE=... NAME="..."` (laptop, `pnpm --filter @fms/db user --username=... --role=... --name=...`) dan `make user-add-prod` (sama, lewat `$(COMPOSE) --profile app run --rm -e FMS_NEW_PASSWORD worker node dist/seed.js user ...`). Keduanya bergantung `infra`, menolak kalau `$(origin USERNAME)`, `$(origin ROLE)`, atau `$(origin NAME)` bukan `command line`, dan kalau `FMS_NEW_PASSWORD` kosong (pesan contoh `read -rs FMS_NEW_PASSWORD; export FMS_NEW_PASSWORD`).

- [ ] **Step 1: Cek nama CHECK lama.** `make psql`, lalu `\d app_user` (atau `SELECT conname FROM pg_constraint WHERE conrelid = 'app_user'::regclass AND contype = 'c';`). Dugaan `app_user_role_check`; pakai nama yang keluar.
- [ ] **Step 2: Tulis migration.** Up: dua `CREATE TABLE` di atas; blok di antara baris komentar `-- access-defaults:start` dan `-- access-defaults:end` berisi `INSERT INTO role (id, name, sort, full_access, home_key)` dan `INSERT INTO role_access (role_id, access_key)` sesuai tabel Data default (tes Step 3 menjalankan blok ini, jadi jangan menaruh perintah lain di dalamnya); `DROP CONSTRAINT` CHECK lama; `ADD CONSTRAINT app_user_role_fkey FOREIGN KEY (role) REFERENCES role(id)`. Down: `UPDATE app_user SET role = 'admin' WHERE role = 'developer'`, drop FK, pasang lagi CHECK 5 role dengan nama lama, drop `role_access`, drop `role`. Uji: `make migrate` sukses, `docker compose run --rm migrate rollback` sukses, `make migrate` lagi sukses.
- [ ] **Step 3: Tulis tes gagal.**
  - `repo/access.test.ts` (pola skip/`dbReady` seperti `sessions.test.ts`; `beforeAll` gagal dengan pesan `make migrate && make seed` kalau `to_regclass('role')` null), semua di `withRollback`:
    - `default migration sama dengan seed`: `CREATE TEMP TABLE role (LIKE public.role INCLUDING ALL)` dan sama untuk `role_access` (tabel temp menutupi tabel asli di transaksi ini), jalankan lewat `sql.unsafe` blok `access-defaults` dari semua file di `infra/db/migrations/` yang memilikinya, urut nama file (migration berikutnya yang menambah kunci, mis. `attendance`, menaruh INSERT-nya di blok sendiri dan tes ini tetap berlaku), lalu `SELECT id, name, sort, full_access, home_key FROM role ORDER BY sort` dan `role_access` urut `role_id, access_key` sama dengan `roleSeedRows(masterFiles.users())` (diurutkan sama); `loadAccessMap(tx)` sama dengan `accessMapFromSeed(users.role_access)`.
    - `kunci tak dikenal diabaikan`: tambah `('safety','attendance_x')` ke tabel temp -> `loadAccessMap(tx).safety.keys` tidak memuatnya.
  - `seed/args.test.ts`: `[]` -> `{ cmd: 'seed', only: null }`; `['--only=master']` -> only `'master'`; `['--only=xyz']` lempar; `['user','--username=dev','--role=developer','--name=Developer']` -> user, title null; `--title=Developer sistem` terbaca; `['user','--username=dev']` lempar `/--role/`; `['usr']` lempar `/Perintah tidak dikenal: usr/`; `['--username=dev']` lempar (bukan seed, Review Focus 1); `['user', ..., '--bogus=1']` lempar.
  - `seed/user.test.ts`: `checkNewPassword` untuk `undefined`/`''` (pesan isi), 11 karakter (pesan minimal 12), 73 byte (pesan), 12 karakter (null). `selectSeedUsers`: developer + env kosong -> `skipped` dengan alasan menyebut `DEVELOPER_PASSWORD`; env 8 karakter -> `skipped`; env 14 karakter -> `create` dengan password itu; user lain `password: null`. `addUser` (DB, rollback): `' QA.Dev '` -> `'created'`, baris `qa.dev`, `bcrypt.compare` cocok, role `developer` (Review Focus 5); panggilan kedua `'updated'`; role `superuser` lempar `/Role superuser tidak dikenal/`.
- [ ] **Step 4:** `DATABASE_URL=postgres://fms:fms_dev_pw@localhost:5434/fms?sslmode=disable pnpm vitest run packages/db/src/repo/access.test.ts packages/db/src/seed` -> FAIL.
- [ ] **Step 5: Implementasi.**
  - `run.ts`: `parseSeedCommand(process.argv.slice(2))` paling awal di `main`, sebelum `getDb`. `user` -> `checkNewPassword(process.env.FMS_NEW_PASSWORD)` lalu `addUser`, cetak `Akun <username> (<role>) dibuat` / `diperbarui`, selesai tanpa truncate. `seed` -> alur lama, `only` dari hasil parse. `clearLiveState` juga `INCR KEYS.accessVersion` supaya cache web memuat ulang.
  - `master.ts`: `ALL_TABLES` tambah `'role_access'`, `'role'` sesudah `'app_user'`; `seedRoles` sebelum insert `app_user`; user dari `selectSeedUsers` (password sendiri di-hash terpisah dari password demo), tiap `skipped` dicetak `console.info` (contoh: `Akun developer dilewati: DEVELOPER_PASSWORD kosong di .env. Isi lalu make seed lagi, atau pakai make user-add.`).
  - Login: `quickUsers` cuma user dengan `quick_login !== false`.
  - `.env.example`: blok `# --- Akun developer (menu Hak akses, docs/09-deploy.md) ---`, komentar `# Kosong = make seed tidak membuat akun developer. Minimal 12 karakter, jangan pakai password demo.`, lalu `DEVELOPER_PASSWORD=`.
  - `.env` worktree (tidak di-commit): isi `DEVELOPER_PASSWORD` minimal 12 karakter.
- [ ] **Step 6:** Tes Step 3 PASS. `make seed` -> log `role=6 role_access=50`, `app_user=6`. `make user-add ROLE=developer NAME=x` (tanpa USERNAME) -> cara pakai, exit 1. `FMS_NEW_PASSWORD=<isi> make user-add USERNAME=developer ROLE=developer NAME="Developer"` -> `Akun developer (developer) diperbarui`. `make check` hijau.
- [ ] **Step 7:** Commit `feat(db): role tables, developer account and user-add command`.

---

### Task 4: Web membaca hak akses dari DB lewat cache berversi

**Files:**
- Create: `apps/web/src/server/auth/access.test.ts`
- Modify: `apps/web/src/server/auth/access.ts`, `apps/web/src/server/auth/guard.ts`, `apps/web/src/proxy.ts`, `apps/web/src/app/(app)/layout.tsx:19`, `apps/web/src/app/page.tsx`, `apps/web/src/app/login/page.tsx`, `apps/web/src/server/modules/auth/auth.controller.ts`

**Interfaces:**
- Consumes: `loadAccessMap` (Task 3), `KEYS.accessVersion` (Task 1).
- Produces (`apps/web/src/server/auth/access.ts`, menggantikan `roleAccess()`):
  - `ACCESS_FALLBACK_MS = 30_000`, `ACCESS_VERSION_TIMEOUT_MS = 300`
  - `getRoleAccess(): Promise<AccessMap>`, `invalidateRoleAccess(): void`
  - Semua pemanggil `roleAccess()` (guard, proxy, layout, `/`, `/login`, auth controller termasuk `/me`) jadi `await getRoleAccess()`. Proxy tetap tidak menyentuh DB untuk `/api/*`.

Cara kerja cache (tidak ditentukan tes sepenuhnya):
- Baca versi: `redis().status !== 'ready'` -> tidak tersedia; selain itu `GET KEYS.accessVersion` diadu dengan timer `ACCESS_VERSION_TIMEOUT_MS` (kalah = tidak tersedia); error = tidak tersedia.
- Cache `{ map, version: string | null | undefined, loadedAt }`; `undefined` = dimuat saat Redis tidak tersedia.
- Muat ulang kalau: belum ada cache; versi tersedia dan beda dari cache atau `cache.version === undefined`; versi tidak tersedia dan umur cache minimal `ACCESS_FALLBACK_MS`.
- Gagal memuat padahal ada cache: `logger.warn`, pakai cache lama. Tanpa cache: lempar.

- [ ] **Step 1: Tulis tes gagal** `access.test.ts` (mock `server-only`, `@/server/redis` -> objek `{ status, get }` yang bisa diatur, `@/server/db` -> `{ db: () => ({}) }`, `@fms/db` sebagian dengan `loadAccessMap: vi.fn()`, `@/server/logger`; `vi.useFakeTimers()`; `invalidateRoleAccess()` di `beforeEach`):
  - `versi sama: DB dibaca sekali` (3 panggilan, `loadAccessMap` 1x).
  - `versi naik: dimuat ulang`.
  - `Redis tidak ready: cache dipakai, dimuat ulang setelah 30 detik` (29 dtk tetap 1x, 30 dtk 2x).
  - `GET menggantung: selesai dalam 300 ms memakai cache` (`get` tidak pernah resolve, `advanceTimersByTimeAsync(300)`, hasil keluar, jumlah muat tetap) (Review Focus 2).
  - `Redis hidup lagi: dimuat ulang sekali` (setelah muat saat tidak tersedia, status ready dengan nilai null -> 1 muat lagi, panggilan berikutnya tidak).
  - `invalidateRoleAccess memaksa muat ulang`.
  - `DB gagal dengan cache lama: cache lama dipakai`; tanpa cache: lempar.
- [ ] **Step 2:** `pnpm vitest run apps/web/src/server/auth/access.test.ts` -> FAIL. **Step 3:** Implementasi + ubah pemanggil.
- [ ] **Step 4:** PASS, `make check` hijau. Cek manual di `make dev`: masuk sebagai safety, rail normal; `docker compose stop redis`, muat ulang halaman, tetap terbuka dalam 1 detik; `docker compose start redis`.
- [ ] **Step 5:** Commit `feat(web): read role access from the database with a versioned cache`.

---

### Task 5: API hak akses + riwayat

**Files:**
- Create: `apps/web/src/server/modules/access/access.schema.ts`, `access.repository.ts`, `access.service.ts`, `access.controller.ts`, `access.service.test.ts`; `apps/web/src/app/api/access/route.ts` (GET, PUT); `apps/web/src/app/api/access/history/route.ts` (GET); `apps/web/src/lib/access-text.ts`, `apps/web/src/lib/access-text.test.ts`
- Modify: `packages/shared/src/ui-events.ts:128` (kind `'access'`), `apps/web/src/lib/live/connector.tsx:117-120`, `apps/web/src/lib/i18n/en.ts`

**Interfaces:**
- Consumes: Task 1 (tipe, `validateAccessSave`, `accessKeysOf`, `fmtList`), Task 2 (`PAGE_KEYS`, `ROLE_LABEL`), Task 3 (`loadAccessMap`, tabel), Task 4 (`invalidateRoleAccess`).
- Produces:
  - `saveAccessSchema = z.object({ version: z.number().int().nonnegative(), roles: z.array(z.object({ id: z.enum(ROLES), keys: z.array(z.enum(ACCESS_KEYS)).max(ACCESS_KEYS.length), homeKey: z.enum(ACCESS_KEYS) })).min(1).max(ROLES.length) })`, `type SaveAccessInput`.
  - `GET /api/access` -> `{ data: AccessData }` (roles urut `role.sort`, `keys = accessKeysOf`, `userCount` user aktif, `catalog = ACCESS_CATALOG`). `PUT /api/access` -> `{ data: AccessData }` terbaru. `GET /api/access/history` -> `{ data: AccessHistoryItem[] }` maksimal 20, terbaru dulu. Ketiganya `requireAccess('access')`.
  - Versi = `id` baris `audit_log` terakhir dengan `action = 'access_update'` (0 kalau belum ada). `updatedAt`/`updatedBy` dari baris itu (`updatedBy` = `app_user.full_name`).
  - Repository: `lastChange(sql: Db | Tx): Promise<{ version: number; at: Date | null; byName: string | null }>`, `roleRows(): Promise<{ id: Role; name: string; sort: number }[]>`, `userCounts(): Promise<Partial<Record<Role, number>>>`, `lockRoles(tx: Tx): Promise<void>` (`SELECT id FROM role ORDER BY id FOR UPDATE`), `writeRoleAccess(tx: Tx, p: { roleId: Role; keys: readonly AccessKey[]; homeKey: AccessKey; actor: string }): Promise<void>` (hapus lalu isi `role_access`, `role.home_key`, `updated_at = now()`, `updated_by`), `insertAccessAudit(tx: Tx, p: { actor: string; changes: RoleChange[] }): Promise<number>` (entity `'role'`, `entity_id` = id role dipisah koma, `data = { changes }`), `listHistory(limit: number)`.
  - Service: `get(): Promise<AccessData>`, `save(input: SaveAccessInput, actor: string): Promise<AccessData>`, `history(): Promise<AccessHistoryItem[]>`.
  - `site_changed` kind `'access'`; connector meng-invalidate `['access']` dan `['access-history']` (Task 7 menambah `router.refresh()`).
  - `access-text.ts`: `keyLabel(key: AccessKey): string`, `roleLabel(role: Role): string`, `changeText(c: RoleChange & { homeAuto?: boolean }): string`, `issueText(i: AccessIssue): string`. Dipakai pesan server dan layar.

Urutan `save` (wajib):
1. `db().begin(tx => ...)`: `lockRoles`; `lastChange(tx)`; versi beda -> `AppError(409, 'ACCESS_STALE', tr('Hak akses baru saja diubah {0}. Muat ulang untuk melihat versi terbaru.', byName ?? tr('pengguna lain')))`.
2. `loadAccessMap(tx)` + `validateAccessSave(current, input.roles, PAGE_KEYS)`; gagal -> `AppError(400, 'ACCESS_INVALID', issues.map(issueText).join(' '))`.
3. Per `change`: `writeRoleAccess`; ada perubahan -> `insertAccessAudit`. Tanpa perubahan: tidak menulis apa pun (200, versi tetap).
4. Setelah commit dan ada perubahan: `invalidateRoleAccess()`, lalu `INCR KEYS.accessVersion` dan `publishUi({ type: 'site_changed', data: { kind: 'access' } })`, masing-masing dibatasi 1 detik dan error cuma di-log (DB sudah tersimpan; proses lain jatuh ke muat ulang 30 detik).
5. Kembalikan `get()`.

Bentuk teks (`changeText`): `{role}: ` + bagian tambah/hapus dipisah `, ` (`tambah {0}`, `hapus {0}`, daftar lewat `fmtList`) + kalau halaman awal berubah `; halaman awal jadi {0}` (atau `halaman awal pindah otomatis ke {0}` kalau `homeAuto`); tanpa tambah/hapus cukup bagian halaman awal.

- [ ] **Step 1: Tulis tes gagal.**
  - `access-text.test.ts`: `changeText({ roleId: 'safety', added: ['fuel'], removed: ['cameras'], homeFrom: 'live', homeTo: 'safety' })` -> `'Safety: tambah BBM, hapus Kamera; halaman awal jadi Safety'`; `added: ['fuel','cameras']` -> `'Safety: tambah BBM dan Kamera'`; `removed: ['live'], homeTo: 'alerts', homeAuto: true` -> `'Safety: hapus Peta Live; halaman awal pindah otomatis ke Alert Center'`; bahasa en, kasus pertama -> `'Safety: add Fuel, remove Cameras; home page becomes Safety'`. `issueText`: `no_menu` -> `'Safety: pilih minimal satu menu.'`; `home_not_checked` -> `'Safety: halaman awal harus menu yang dicentang.'`; `locked_key` admin `access` -> `'Admin: menu Hak akses khusus developer.'`; `full_access_role` -> `'Developer selalu punya semua akses dan tidak bisa diubah.'`; `duplicate_role` -> `'Safety dikirim dua kali. Muat ulang lalu coba lagi.'`.
  - `access.service.test.ts` (pola `shift-end.test.ts`; mock `server-only`; `@/server/db` -> `db: () => new Proxy(current, { get: (t, k, r) => k === 'begin' ? (fn) => t.savepoint(fn) : Reflect.get(t, k, r) })` supaya `begin` service jadi savepoint di transaksi tes; `@/server/redis` -> `{ status: 'ready', incr: vi.fn(async () => 1), get: vi.fn(async () => null) }`; `@/server/ops` -> `publishUi: vi.fn()`; `@/server/auth/access` -> `invalidateRoleAccess: vi.fn()`; actor `'admin'` karena `role.updated_by` FK ke `app_user`):
    - `simpan menambah BBM ke Safety`: `role_access` memuat `('safety','fuel')`; `role.updated_by = 'admin'`; baris `audit_log` terbaru `access_update` dengan `data.changes` persis `[{ roleId: 'safety', added: ['fuel'], removed: [], homeFrom: 'live', homeTo: 'live' }]`; `version` hasil > sebelum; `incr` dipanggil dengan `KEYS.accessVersion`; `publishUi` dengan `site_changed` `access`; `invalidateRoleAccess` dipanggil.
    - `versi lama ditolak`: sisipkan baris `audit_log` `access_update` actor `'admin'`, simpan dengan versi lama -> `AppError` 409 `ACCESS_STALE`, pesan memuat `Admin Sistem`; `role_access` tidak berubah.
    - `tidak valid`: safety `keys: []` -> 400 `ACCESS_INVALID` pesan `'Safety: pilih minimal satu menu.'`; developer di payload -> 400; admin + `access` -> 400.
    - `tanpa perubahan`: kunci sama -> tidak ada baris audit baru, `incr` tidak dipanggil.
    - `riwayat`: sesudah simpan, `history()[0].changes` sama dengan perubahan tadi, panjang maksimal 20.
- [ ] **Step 2:** `DATABASE_URL=postgres://fms:fms_dev_pw@localhost:5434/fms?sslmode=disable pnpm vitest run apps/web/src/server/modules/access apps/web/src/lib/access-text.test.ts` -> FAIL. **Step 3:** Implementasi + route + entri EN (semua pesan di atas dan bentuk teks).
- [ ] **Step 4:** PASS, `make check` hijau.
- [ ] **Step 5:** Commit `feat(access): access API with version check and history`.

---

### Task 6: Layar Hak akses (`/access`)

**Files:**
- Create: `apps/web/src/app/(app)/access/page.tsx` (`generateMetadata = localized(localized(pageTitle('Hak akses')))`), `apps/web/src/components/access/access-view.tsx`, `access-table.tsx`, `access-dialogs.tsx`, `draft.ts`, `draft.test.ts`; `apps/web/src/lib/use-unsaved-guard.ts`
- Modify: `apps/web/src/lib/nav.ts` (`NAV.access = { href: '/access', short: 'Akses' }`, harus satu commit dengan halaman karena `typedRoutes`), `apps/web/src/lib/nav.test.ts` (`PAGE_KEYS` memuat `access`), `apps/web/src/lib/i18n/en.ts`

**Interfaces:**
- Consumes: `GET/PUT /api/access`, `GET /api/access/history` (Task 5), `changeText`, `issueText`, `keyLabel`, `roleLabel`, `validateAccessSave`, `nextHomeKey`, `PAGE_KEYS`, `GROUP_LABEL`, `MENU_ICONS`.
- Produces (`draft.ts`, murni):
  - `type RoleDraft = { keys: AccessKey[]; homeKey: AccessKey; homeAuto: boolean }`, `type Draft = { baseVersion: number | null; roles: Partial<Record<Role, RoleDraft>> }`, `EMPTY_DRAFT`
  - `mapFromData(d: AccessData): AccessMap`
  - `effectiveRole(d: AccessData, draft: Draft, role: Role): { fullAccess: boolean; keys: AccessKey[]; homeKey: AccessKey; homeAuto: boolean }`
  - `toggleKey(d: AccessData, draft: Draft, role: Role, key: AccessKey): Draft`: role full access atau kunci terkunci -> `draft` yang sama (referensi sama); edit pertama mengisi `baseVersion = d.version`; mencabut halaman awal -> `nextHomeKey(..., PAGE_KEYS)` (null: halaman awal tetap, validasi yang menandai) dengan `homeAuto: true`; mencentang lagi kunci halaman awal server saat `homeAuto` -> halaman awal kembali ke server; role yang sama dengan server dibuang dari draft; draft kosong -> `baseVersion: null`.
  - `setHome(d, draft, role, key): Draft` (`homeAuto: false`, aturan buang sama)
  - `changedCells(d, draft): Set<string>` (`'<role>:<key>'` dan `'<role>:home'`); jumlah perubahan = ukurannya.
  - `draftPayload(d, draft): { version: number; roles: AccessRoleInput[] }` (tipe dari `@fms/shared`, bukan dari modul server; cuma role di draft, `version = draft.baseVersion ?? d.version`)
  - `useUnsavedGuard(active: boolean, onLeave: () => void): { pendingHref: string | null; stay(): void; leave(): void }`: saat `active`, `beforeunload` aktif dan klik `<a>` internal ke path lain dicegat di fase capture `document` (`preventDefault` + `stopPropagation`, abaikan klik dengan modifier atau `target`); `leave()` memanggil `onLeave()` lalu `router.push(pendingHref)`. Tombol Back browser tidak dicegat (catat di PROGRESS Asumsi).

Tata letak (token dan komponen yang sudah ada):
- `PageBody` + `PageHeader` judul `Hak akses`, deskripsi `Atur menu yang boleh dibuka tiap role. Perubahan langsung berlaku untuk semua pengguna yang sedang masuk.`
- Wadah tabel `overflow-auto` dengan tinggi maksimal (sisa layar), `<table>` asli: `thead` dua baris lengket di atas (nama role + `{0} pengguna`; baris `Halaman awal` berisi `Select` per role, opsi = kunci tercentang yang ada di `PAGE_KEYS`, nama aksesibel `Halaman awal {role}`), kolom menu lengket di kiri (`th scope="row"`: `MENU_ICONS` + label + deskripsi), sel pojok di atas keduanya, latar sel lengket `bg-surface-1`. Baris pemisah per grup (`GROUP_LABEL`).
- Sel: target minimal 32 x 32 px berisi `Checkbox` lebih besar, nama aksesibel `{menu} untuk {role}` (contoh `BBM untuk Safety`). Kolom developer: tercentang, terkunci, keterangan `Developer selalu punya semua akses` di kepala kolom. Baris `access` role lain: terkunci, tooltip `Khusus developer, tidak bisa diberikan ke role lain`. Sel terkunci = ikon `Lock` + tooltip yang bisa difokus.
- Sel atau pilihan halaman awal yang berubah: `data-changed="true"`, latar `bg-accent/10` + titik `bg-accent` + teks sr-only `diubah`. Halaman awal yang pindah otomatis diberi lencana `otomatis`.
- Bar bawah lengket cuma saat ada perubahan: `{0} perubahan belum disimpan`, tombol `Batalkan` dan `Simpan`. Ada issue (`validateAccessSave` di klien): teks issue pertama di bar, pesan per role di kepala kolomnya (`aria-describedby`), `Simpan` mati.
- `Simpan` -> dialog judul `Simpan perubahan hak akses?`, satu baris `changeText` per role (dengan `homeAuto` dari draft), tombol `Batal` dan `Simpan perubahan` (mati saat request berjalan). Sukses: `setQueryData(['access'])`, draft kosong, invalidate `['access-history']`, toast `Hak akses disimpan dan langsung berlaku`.
- 409 `ACCESS_STALE`: dialog tertutup, banner `role="alert"` di atas tabel dengan pesan server + tombol `Muat ulang` (buang draft, refetch). Draft tetap tampil sampai tombol ditekan. Error lain: toast pesan server.
- Kaki: `Terakhir diubah {0} oleh {1}` (`fmtDateTime`) atau `Masih pengaturan bawaan, belum pernah diubah.`, plus tombol teks `Riwayat` -> `Sheet` `Riwayat hak akses`: tiap item waktu, `oleh {0}`, baris `changeText`; memuat, kosong (`Belum ada perubahan hak akses.`), error dengan coba lagi.
- Pindah halaman dengan perubahan: dialog `Buang perubahan?`, isi `{0} perubahan belum disimpan akan hilang.`, tombol `Tetap di sini` dan `Buang perubahan`.
- State halaman: memuat `LoadingRows`, error `ErrorState` dengan coba lagi.

- [ ] **Step 1: Tulis tes gagal** `draft.test.ts` (fixture `AccessData` dari tabel Data default, versi 7):
  - centang `fuel` safety -> `changedCells` `{'safety:fuel'}`, `draftPayload` `{ version: 7, roles: [{ id: 'safety', keys: [...safety, 'fuel'], homeKey: 'live' }] }`.
  - centang lagi -> `EMPTY_DRAFT` (`baseVersion` null).
  - cabut `live` safety -> `homeKey 'alerts'`, `homeAuto true`, sel `'safety:live'` dan `'safety:home'`; centang `live` lagi -> draft kosong.
  - toggle kolom developer dan `access` admin -> referensi draft sama.
  - draft dibuat di versi 7, data dimuat ulang jadi versi 8 -> `draftPayload(...).version` tetap 7 (Review Focus 3).
  - cabut semua kunci safety -> `validateAccessSave(mapFromData(d), payload.roles, PAGE_KEYS)` memberi `no_menu` untuk safety.
- [ ] **Step 2:** `pnpm vitest run apps/web/src/components/access/draft.test.ts` -> FAIL. **Step 3:** Implementasi + entri EN semua teks di atas.
- [ ] **Step 4:** PASS, `make check` hijau. Cek manual (`make dev`, masuk developer): 1280 x 800 dan 1024 x 768: tabel, kolom menu dan kepala tetap terlihat saat digulir dua arah, centang dan cabut, halaman awal pindah otomatis, bar bawah, dialog, simpan, riwayat, dua tab (tab kedua mulai mengubah dulu, tab pertama simpan, tab kedua simpan -> banner bentrok), dialog buang perubahan dari klik rail; keyboard: Tab menyusuri sel dengan ring fokus terlihat, Space mencentang.
- [ ] **Step 5:** Commit `feat(access): access control screen for developers`.

---

### Task 7: Berlaku langsung di klien yang sedang terbuka

**Files:**
- Create: `apps/web/src/lib/access-notice.ts`, `apps/web/src/lib/access-notice.test.ts`, `apps/web/src/components/shell/access-watcher.tsx`
- Modify: `apps/web/src/lib/live/connector.tsx` (`site_changed` `access` juga `router.refresh()`), `apps/web/src/app/(app)/layout.tsx` (render `<Suspense fallback={null}><AccessWatcher ... /></Suspense>`), `apps/web/src/lib/i18n/en.ts`

**Interfaces:**
- Consumes: event `site_changed` `access` (Task 5), `menuFor`, `homeFor`, `menuForPath`, `keyLabel`.
- Produces:
  - `compareMenuKeys(prev: readonly string[] | null, next: readonly string[]): { changed: boolean; removed: string[] }` (`prev` null -> tidak berubah)
  - `mergeRevoked(revoked: readonly string[], removed: readonly string[], next: readonly string[]): string[]` (gabungan dikurangi kunci yang diberikan lagi)
  - `deniedNotice(key: string, revoked: readonly string[]): 'revoked' | 'never'`
  - `ACCESS_SEEN_KEY(userId)` = `fms.access.<userId>`, `ACCESS_REVOKED_KEY(userId)` = `fms.access.revoked.<userId>` (sessionStorage, dibungkus try/catch)
  - `AccessWatcher({ userId: string; menuKeys: AccessKey[]; homeHref: string })`, satu efek dengan urutan: (1) bandingkan dengan kunci tersimpan; berubah -> toast `Hak akses kamu diperbarui` (id toast tetap supaya tidak dobel), perbarui `revoked`, simpan kunci; (2) menu halaman sekarang tidak ada lagi di `menuKeys` -> `router.replace('<homeHref>?denied=<key>')`; (3) ada `?denied=` -> toast `Akses ke {0} sudah dicabut` (`revoked`) atau `Akun ini tidak punya akses ke {0}` (`never`), lalu buang parameter dari URL. Layout mengisi `menuKeys` dari `menuFor(...)` dan `homeHref` dari `homeFor(...) ?? '/live'`.

- [ ] **Step 1: Tulis tes gagal** `access-notice.test.ts`: `compareMenuKeys(null, ['live'])` tidak berubah; `(['live','fuel'], ['live'])` -> `{ changed: true, removed: ['fuel'] }`; urutan beda isi sama -> tidak berubah; `mergeRevoked(['fuel'], ['cameras'], ['fuel','live'])` -> `['cameras']`; `deniedNotice('fuel', ['fuel'])` `'revoked'`, `deniedNotice('access', [])` `'never'`.
- [ ] **Step 2:** `pnpm vitest run apps/web/src/lib/access-notice.test.ts` -> FAIL. **Step 3:** Implementasi + entri EN.
- [ ] **Step 4:** PASS, `make check` hijau. Cek manual dengan dua browser (developer dan safety): beri safety BBM -> rail safety bertambah tanpa muat ulang + toast; safety di `/fuel` lalu BBM dicabut -> pindah ke `/live` + toast `Akses ke BBM sudah dicabut`.
- [ ] **Step 5:** Commit `feat(access): apply access changes live for signed-in users`.

---

### Task 8: E2E + cek visual

**Files:**
- Create: `e2e/helpers.ts`, `e2e/access.spec.ts`
- Modify: `e2e/i18n.spec.ts` (tiga `addCookies` dengan `url: 'http://localhost:3200'` jadi `BASE_URL`; `INDONESIAN` dan `PASSWORD` diimpor dari helpers)

**Interfaces:**
- Consumes: app jalan (`make dev`), seed, akun developer.
- Produces (`e2e/helpers.ts`): muat `.env` root tanpa menimpa variabel yang sudah ada (cara sama dengan `loadRootEnv`, pakai `process.loadEnvFile`); `BASE_URL = process.env.BASE_URL ?? 'http://localhost:3200'`; `PASSWORD` (password demo dari `users.json`); `DEVELOPER_PASSWORD = process.env.DEVELOPER_PASSWORD ?? ''`; `INDONESIAN` (regex dari i18n.spec); `login(page: Page, username: string, password?: string): Promise<void>` (isi form, tunggu URL bukan `/login`). Context tambahan dibuat dengan `browser.newContext({ baseURL: BASE_URL })`.

- [ ] **Step 1: Tulis spec** `access.spec.ts`:
  - Tanpa akun developer: `Masuk cepat` di `/login` tidak memuat `developer`; safety membuka `/access` -> URL bukan `/access` + toast `Akun ini tidak punya akses ke Hak akses`; `PUT /api/access` sebagai safety dan admin -> 403; rail admin tanpa `Hak akses`.
  - `describe` developer dengan `test.skip(!DEVELOPER_PASSWORD, 'Isi DEVELOPER_PASSWORD di .env lalu jalankan make seed atau make user-add supaya akun developer ada')`. `beforeAll`: simpan isi `GET /api/access` lewat request context developer; `afterAll`: kembalikan role yang berbeda lewat `PUT` dengan versi terbaru, supaya spec lain tetap memakai default.
  - Beri lalu cabut BBM: context safety di `/live`; `page.goto('/fuel')` dialihkan (URL bukan `/fuel`, toast `Akun ini tidak punya akses ke BBM`). Developer di `/access` (1280 x 800): screenshot; kotak `BBM untuk Safety` minimal 32 x 32; centang -> `1 perubahan belum disimpan`; `Simpan` -> dialog memuat `Safety: tambah BBM`; screenshot; `Simpan perubahan` -> toast. Safety: link BBM muncul di rail dalam 15 detik tanpa muat ulang + toast `Hak akses kamu diperbarui`; buka BBM -> URL `/fuel`; `GET /api/reports/fuel` 200 (spec; safety sudah lolos lewat `reports`, jadi pembuktian sisi server ada di gerbang halaman `/fuel` tadi). Safety tetap di `/fuel`, developer mencabut BBM -> dalam 15 detik URL safety pindah dari `/fuel` + toast `Akses ke BBM sudah dicabut`, link BBM hilang.
  - Bentrok dua tab: dua page developer di context yang sama membuka `/access`; tab 2 mencentang satu sel lebih dulu (draft di versi lama); tab 1 mengubah sel lain dan menyimpan; tab 2 `Simpan` lalu `Simpan perubahan` -> teks `Hak akses baru saja diubah Developer. Muat ulang untuk melihat versi terbaru.` dan tombol `Muat ulang`, sel tab 2 masih `data-changed`; screenshot; `Muat ulang` -> bar bawah hilang.
  - Validasi dan penjaga: cabut semua menu safety -> `Simpan` mati + `Safety: pilih minimal satu menu.`; `Batalkan`; cabut `Peta Live` safety -> lencana `otomatis`; klik `Peta Live` di rail -> dialog `Buang perubahan?`; `Tetap di sini` -> masih `/access`; ulangi, `Buang perubahan` -> pindah halaman.
  - 1024 x 768: `document.documentElement.scrollWidth <= innerWidth`; wadah tabel `scrollWidth > clientWidth`; gulir wadah penuh ke kanan, sel kolom menu baris pertama tetap di dalam wadah; screenshot sebelum dan sesudah gulir.
  - Bahasa Inggris: cookie `fms_lang=en` (`url: BASE_URL`), `/access` tanpa baris yang cocok `INDONESIAN`; screenshot.
  - Riwayat: buka `Riwayat`, item teratas memuat `oleh Developer` dan satu baris ringkasan role; screenshot.
  - Screenshot ke `output/screenshots/e2e-access-*.png`.
- [ ] **Step 2:** `BASE_URL=http://localhost:3400 pnpm e2e` -> semua lulus (smoke, i18n, shift-end, access).
- [ ] **Step 3:** Lihat screenshot satu per satu terhadap `docs/06-design-system.md`: token warna, tipografi Archivo, spasi, kontras, gembok dan penanda sel berubah terbaca tanpa warna, kolom lengket tidak tembus pandang, tidak ada teks terpotong di 1024. Perbaiki yang jelek, ulangi Step 2.
- [ ] **Step 4:** Commit `test(e2e): access control flow and developer role`.

---

### Task 9: Docs + progress

**Files:** `docs/02-features.md` (A0 item rail + hak akses dari database, A1 Masuk cepat tanpa developer, bagian baru A17 Hak akses), `docs/04-architecture.md` (bagian 4.4 kind `access`, bagian 5 `access:version`, bagian 6 endpoint Access, bagian 7: sumber DB + cache berversi + fallback 30 detik, role developer, kunci terkunci, halaman awal, 403 tanpa menu, cara menambah kunci baru: entri katalog + `NAV` + ikon + EN + `INSERT role_access` di blok `access-defaults` migration baru + `users.json`), `docs/05-data-model.md` (tabel `role`, `role_access`; `users.json` ke `app_user` + `role` + `role_access`, `quick_login`, `password_env`, `DEVELOPER_PASSWORD`; `audit_log` `access_update`), `docs/06-design-system.md` (bagian 7: pola tabel hak akses), `docs/09-deploy.md` (Update versi: migration `20261108010000_role_access.sql` mengisi role dan akses tanpa seed ulang, admin tidak lagi `*`; bagian baru Akun developer: `read -rs FMS_NEW_PASSWORD; export FMS_NEW_PASSWORD` lalu `make user-add-prod USERNAME=developer ROLE=developer NAME="Developer"`), `README.md` (tabel perintah `make user-add` / `make user-add-prod`, catatan akun developer), `data/README.md` (bentuk `role_access`), `PROGRESS.md` (catatan sesi, Asumsi: tombol Back tidak dicegat, halaman yang menunya dicabut langsung dialihkan, versi = id `audit_log`; Keputusan: ringkasan keputusan spec + keputusan rencana ini; catatan bahwa skema `role`/`role_access` perlu masuk catatan repo baru). Jangan sentuh `CLAUDE.md` dan `docs/10-migration-plan.md`.

- [ ] **Step 1:** Perbarui docs di atas.
- [ ] **Step 2:** Jalankan agen `docs-sweep` dengan daftar file dari `git diff --name-only <commit sebelum Task 1>..HEAD`, perbaiki temuannya.
- [ ] **Step 3:** `make check` hijau, `BASE_URL=http://localhost:3400 pnpm e2e` hijau.
- [ ] **Step 4:** Commit `docs: developer role and access control`.
