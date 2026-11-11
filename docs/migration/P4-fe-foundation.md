# P4: Fondasi FE `fe-fms` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `fe-fms` punya fondasi yang dipakai semua halaman P5 dan P7 (token + tema, dua bahasa, format, proxy `/api`, peta dasar, app shell), lalu setelah S1 punya client bertipe, login, dan store live yang tersambung ke `be-fms` lokal lewat SSE.

**Architecture:** Browser cuma bicara ke `fe-fms`; route handler `app/api/[...path]` meneruskan request dan respons apa adanya (stream dua arah, termasuk SSE) ke `BE_API_URL`, jadi cookie `fms_session` tetap first-party. Teks lewat next-intl (`id` default, `en`, locale dari cookie `NEXT_LOCALE`) dengan `messages/*.json` yang dibangun codemod dari kamus lama; teks data dari BE diterjemahkan `createDataLocalizer`. Tugas 1 sampai 9 tidak butuh kontrak `be-fms`; tugas 10 sampai 12 baru mulai setelah baris S1 ada di `be-fms/docs/CONTRACT-LOG.md`.

**Tech Stack:** Next.js 16.4.3 (App Router, `proxy.ts`), React 19.3.1, next-intl 4.14.9, Tailwind 4.3.3, radix-ui 1.8.1 (shadcn), lucide-react 1.65.0, sonner 2.0.8, MapLibre GL 5.24.0 (build CSP), Zustand 5.0.16, TanStack Query 5.105.0, openapi-fetch 0.17.0, openapi-typescript 7.13.0, TypeScript compiler API (codemod), Vitest 5, Playwright 1.64.1.

**Spec:** `00-master-plan.md` D3, D8, D9, D10, D14, D17, D18, D19, D20, bagian 4.2, 5, 6.2, 7.2, 8.2, 8.3, 10; `inventory-frontend.md` bagian 1 sampai 6; `perspective-fms/docs/06-design-system.md` bagian 2, 3, 4, 6, 9, 10.

## Global Constraints

Semua baris di `00-master-plan.md` bagian 5 berlaku. Tambahan fase ini:

- Repo kerja: `/Users/nexiomacbookpro/Desktop/Tools/Perspective/fe-fms`, branch `feat/p4-fe-foundation` dari `dev`. `be-fms` dan `perspective-fms` cuma dibaca; menjalankan proses `be-fms` untuk cek boleh, mengubah file-nya tidak.
- Setiap perintah `make`, `pnpm`, `node`, `npx` ditulis `fnm exec --using=26.12.1 <perintah>`.
- File milik template yang tetap tidak boleh disentuh di fase ini: `apps/web/src/platform/**`, `apps/web/scripts/**`, `scripts/**`, `packages/core/**` (kecuali `packages/core/src/config/project-schema.ts`), `packages/tooling/**`, `Makefile`, `make/**`, `Dockerfile`, `compose.yml`, `e2e/fixtures.ts`, `lint-staged.config.mjs`. Target make proyek masuk `project.mk`, script proyek masuk `tools/`.
- Versi dependency (pin persis, `saveExact` sudah aktif di `pnpm-workspace.yaml`): `radix-ui@1.8.1`, `lucide-react@1.65.0`, `tw-animate-css@1.4.0`, `sonner@2.0.8`, `maplibre-gl@5.24.0`, `@types/geojson@7946.0.16` (dev), `zustand@5.0.16`, `@tanstack/react-query@5.105.0`, `openapi-fetch@0.17.0` (semua di `apps/web`), `openapi-typescript@7.13.0` (dev, root, sama dengan `be-fms`). `@date-fns/tz` ikut versi di `../be-fms/packages/domain/package.json`.
- Kode yang jalan di browser tidak mengimpor nilai runtime dari `@fe-fms/core` (index-nya menarik pino dan undici ke bundle klien); `import type` boleh.
- Tes web cuma `.test.ts`, jalan di node dengan kondisi `react-server` (`vitest.config.ts`): tidak ada render komponen. Uji fungsi murni, store vanilla, route handler; alur browser diuji di `e2e/*.spec.ts` lewat `make e2e`.
- Teks: tiap file `.tsx` memanggil kunci literal lewat satu `t` dari `useTranslations("<namespace>")` (klien) atau `await getTranslations("<namespace>")` (server). Kunci yang disimpan di konstanta (dinamis) boleh lewat translator kedua bernama `t<Namespace>` (contoh `tNav`). Tidak ada namespace `common`. Helper `.ts` mengembalikan `MessageRef`, bukan teks jadi.
- Port lokal: web dev `WEB_PORT=3000` (pakai `3002` kalau repo lama sedang jalan di 3200), `be-fms` api `http://127.0.0.1:4000`.
- Bentuk API tidak ditebak (bagian 8.3): kalau `contract/openapi.json` tidak punya path atau field yang dibutuhkan tugas 10 sampai 12, tulis di `docs/TODO.md` bagian "Needs from be-fms" dan tandai tugas itu `BLOCKED` di `docs/PROGRESS.md`.
- Aturan shell Abel (wajib juga di brief subagent): satu perintah sederhana per langkah, tanpa `$(...)`, backtick, `for`/`while`, subshell `( )`; baca file pakai Read/Grep/Glob; ubah file pakai Edit/Write, bukan sed/heredoc; jangan `rm -rf`.

## Review Focus

1. **SSE lewat proxy tertahan atau bocor.** Kompresi server Next (`compression`) atau buffer membuat event datang berkelompok, atau tab ditutup tapi koneksi ke `be-fms` tetap terbuka. Harapan: frame pertama sampai sebelum frame kedua dikirim, header `cache-control: no-cache, no-transform` + `x-accel-buffering: no`, tanpa `content-encoding` walau browser minta gzip, koneksi upstream tertutup paling lama 1 detik setelah klien pergi, dan setelah api restart klien dapat snapshot baru. Tes: tugas 6 langkah 1 (stub), tugas 12 langkah 6 dan 7 (curl lewat Next asli, restart api).
2. **Session lewat proxy.** Dua `Set-Cookie` dari `be-fms` sampai utuh; logout menghapus cookie; session habis di tengah pakai (pindah halaman, API 401, stream ditutup) berakhir di `/login?next=<halaman tadi>`, bukan layar error. Tes: tugas 6 langkah 1, tugas 11 langkah 1 dan 6, tugas 12 langkah 1 dan 7.
3. **Mode EN bocor Indonesia atau crash.** Teks yang terlewat codemod, pesan ICU rusak (tanda kutip, kurung kurawal literal), data dari BE (judul alert, lokasi), dan angka/tanggal harus ikut bahasa, dan pilihan bertahan setelah reload. Tes: tugas 2 langkah 1 (`messages-quality.test.ts`), tugas 3 langkah 5 (e2e), tugas 4 langkah 1, tugas 5 langkah 1.
4. **Tablet/HP lewat `http://<IP LAN>:3000`.** Bukan secure context: `crypto.randomUUID` tidak ada, jadi request ID tidak boleh memakainya; Origin dari IP LAN harus diterima `be-fms`. Tes: tugas 10 langkah 1 (`request-id.test.ts` tanpa `randomUUID`), tugas 12 langkah 7 (login dari HP di WiFi yang sama).
5. **Peta kosong di build produksi.** Worker MapLibre diblokir CSP, `/map/*` hilang dari folder standalone image, atau warna tidak ikut tema. Harapan: peta tampil di `next start` tanpa error CSP di console, file peta ada di `.next/standalone`, ganti tema membangun ulang style. Tes: tugas 7 langkah 1 (hash worker), langkah 5 (e2e produksi), langkah 6 (cek standalone).

---

### Task 1: Token desain, Archivo, tema gelap/terang, komponen UI yang dipakai

**Files:**
- Modify: `docs/TODO.md` (bagian baru `## Needs from be-fms` dan `## Move to template`)
- Create: `apps/web/src/styles/tokens.css`, `apps/web/src/styles/meta-colors.ts`
- Modify: `apps/web/src/app/globals.css` (isi diganti seluruhnya)
- Modify: `apps/web/src/lib/utils.ts`
- Create: `apps/web/src/lib/theme/theme.ts`, `apps/web/src/lib/theme/theme-colors.ts`, `apps/web/src/components/theme/theme-provider.tsx`
- Modify: `apps/web/src/app/layout.tsx`, `apps/web/src/app/page.tsx`, `apps/web/src/app/not-found.tsx`, `apps/web/src/components/error-notice.tsx` (kelas warna saja)
- Create (mengganti `button.tsx` template): `apps/web/src/components/ui/{button,input,label,dialog,dropdown-menu,tooltip,sheet,switch,checkbox,popover}.tsx`
- Modify: `apps/web/package.json`, `pnpm-lock.yaml` (lewat pnpm), `apps/web/messages/id.json`, `apps/web/messages/en.json` (namespace `ui`)
- Test: `apps/web/src/styles/tokens.test.ts`, `apps/web/src/lib/theme/theme.test.ts`

**Interfaces:**
- Consumes: root layout template (`connection()`, `NextIntlClientProvider`, `ErrorReporter`, `failLayoutOnTestSwitch`).
- Produces: token CSS (29 variabel gelap di `:root, :root[data-theme="dark"]`, 21 override `:root[data-theme="light"]`, tablet malam, `@media print` terang) dan kelas Tailwind dari `@theme inline`: `bg-bg`, `bg-surface-1|2|3`, `border-line`, `border-line-subtle`, `text-ink|ink-2|ink-3`, `bg-accent`, `text-accent-ink`, `text-accent-text`, `*-st-operating|delay|standby|breakdown|offline`, `*-sev-serious`, `*-chart-1|2`, `*-gf-loading|dumping`, `text-ui|dense|label|section|title|kpi|hero|speed`, `rounded-sign|control|float`, `shadow-float`, utilitas `tabular`, `stretch-condensed|dense|wide`, varian `rail-wide`.
- Produces: `type Theme = "dark" | "light"`, `THEMES`, `DEFAULT_THEME = "dark"`, `THEME_COOKIE = "fms_theme"`, `THEME_COOKIE_MAX_AGE_S = 31_536_000`, `parseTheme(value: string | undefined): Theme` (`lib/theme/theme.ts`); `ThemeProvider({ initial, children }: { initial: Theme; children: ReactNode })`, `useTheme(): { theme: Theme; setTheme(next: Theme): void }`; `TOKEN_NAMES`, `type ThemeColors`, `readThemeColors(el?: Element): ThemeColors`; `cn(...inputs: ClassValue[]): string`; komponen `components/ui/*` dengan export sama dengan file lama.

- [ ] **Step 0: Branch dan daftar kebutuhan ke be-fms**

Run: `git checkout dev`, lalu `git checkout -b feat/p4-fe-foundation`.

Tulis di `docs/TODO.md` bagian `## Needs from be-fms` (sesi BE membacanya di awal P3, master plan 8.3), satu butir per kebutuhan:
1. `GET /api/auth/me`: 200 `{ user: { id: string, name: string, role: "dispatcher"|"safety"|"manager"|"maintenance"|"admin" }, access: string[] (menu key dari role_access, admin ["*"]), site: { name: string } }`; 401 `UNAUTHENTICATED` tanpa session valid.
2. `POST /api/auth/login` `{ username, password }`: 200 + `Set-Cookie fms_session`; 401 `INVALID_CREDENTIALS`; 429 kalau terlalu sering. `POST /api/auth/logout`: 204 + cookie dihapus (`Max-Age=0`).
3. `GET /api/auth/login-options` publik: `{ site: { name: string, region: string }, demo: { password: string, users: { username: string, name: string, title: string }[] } | null }` (`demo` cuma kalau `DEMO_PANEL_ENABLED`). Pengganti `masterFiles.users()` + `loadSiteConfig()` yang dulu dibaca `app/login/page.tsx` lama.
4. `GET /api/stream` dengan skema `text/event-stream` di `openapi.json`: frame pertama tiap koneksi `{ type: "snapshot", data: { units, kpi } }`, lalu frame `uiEvent` sebagai `data: <json>`; stream ditutup saat session logout atau kedaluwarsa.
5. Cek Origin menerima origin yang dipakai browser ke `fe-fms`, termasuk IP LAN untuk tablet (daftar origin, atau `Origin` dibandingkan dengan `x-forwarded-proto` + `x-forwarded-host` dari proxy `fe-fms` saat `TRUST_PROXY >= 1`).
6. Semua kode error FMS ada di `packages/core/src/errors/project-codes.ts` (web menerjemahkan dari `code`).

Bagian `## Move to template`: "Dockerfile stage web menyalin `apps/web/public` (proyek memakai `outputFileTracingIncludes`, tugas 7)".

```bash
git add docs/TODO.md
git commit -m "docs: list what fe-fms needs from be-fms"
```

- [ ] **Step 1: Tulis tes yang gagal**

`apps/web/src/styles/tokens.test.ts` (baca file dengan `node:fs`, tanpa render):

```ts
it('components use colors only through tokens', () => {
  // apps/web/src/**/*.{ts,tsx,css} kecuali *.test.ts, *.gen.ts, src/styles/tokens.css, src/styles/meta-colors.ts
  expect(colorLiterals(SRC)).toEqual([]) // /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch)\(/
})
it('every @theme color maps to a token of the dark block', () => {
  expect(missingThemeTokens(GLOBALS_CSS, TOKENS_CSS)).toEqual([])
})
it('every TOKEN_NAMES entry is defined in tokens.css', () => {
  expect(TOKEN_NAMES.filter((name) => !darkTokens(TOKENS_CSS).has(name))).toEqual([])
})
```

`apps/web/src/lib/theme/theme.test.ts`:

```ts
expect(parseTheme(undefined)).toBe('dark')
expect(parseTheme('light')).toBe('light')
expect(parseTheme('blue')).toBe('dark')
expect(THEME_COOKIE).toBe('fms_theme')
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/styles apps/web/src/lib/theme`
Expected: FAIL, `tokens.css` dan `lib/theme/theme.ts` belum ada.

- [ ] **Step 3: Implementasi token, tema, font, komponen UI**

- Dependency: `fnm exec --using=26.12.1 pnpm --dir apps/web add radix-ui@1.8.1 lucide-react@1.65.0 tw-animate-css@1.4.0`.
- `tokens.css`: salin `perspective-fms/apps/web/src/styles/tokens.css:1-87` apa adanya (satu-satunya file hex di UI).
- `globals.css`: port `perspective-fms/apps/web/src/app/globals.css:1-149` dengan `@import "../styles/tokens.css"`, tanpa baris 5 (`@custom-variant dark`, tidak dipakai). Variabel template (`--background`, `--primary`, `--muted`, ...) dihapus.
- `utils.ts`: `extendTailwindMerge` dari `perspective-fms/apps/web/src/lib/utils.ts:4-12` (grup `font-size` dan `rounded` kustom).
- `theme-colors.ts`: port `perspective-fms/apps/web/src/lib/theme-colors.ts:1-42` (`'use client'`, kosong jadi `transparent`).
- `theme-provider.tsx` (`"use client"`): state awal dari `initial`; `setTheme` menulis `document.documentElement.dataset.theme` dan `document.cookie = "fms_theme=<t>; path=/; max-age=31536000; samesite=lax"`.
- `layout.tsx`: `Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-archivo", display: "swap" })` dari `next/font/google` (06-design-system bagian 3); `const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value)`; `<html lang={locale} data-theme={theme} className={archivo.variable}>`; `<body>` tanpa kelas warna template (base layer `globals.css` yang mewarnai); `<ThemeProvider initial={theme}>` di dalam `NextIntlClientProvider`; `export const viewport = { themeColor: META_THEME_COLOR, colorScheme: "dark light" }` dengan `META_THEME_COLOR = "#1b1a17"` di `meta-colors.ts` (metadata tidak bisa memakai variabel CSS).
- `page.tsx`, `not-found.tsx`, `error-notice.tsx`: `text-muted-foreground` jadi `text-ink-2`; sisanya sudah ditangani `Button` baru.
- `components/ui/*`: salin 10 file yang dipakai dari `perspective-fms/apps/web/src/components/ui/` (`button`, `input`, `label`, `dialog`, `dropdown-menu`, `tooltip`, `sheet`, `switch`, `checkbox`, `popover`); `scroll-area`, `select`, `separator`, `tabs` tidak disalin (tidak dipakai, inventaris 6.6). Rapikan untuk lint template: teks `Close` (`dialog.tsx:64`, `dialog.tsx:99`, `sheet.tsx:70`) jadi `t("close")` dari `useTranslations("ui")`; tambah `"ui": { "close": "Tutup" }` di `id.json` dan `"ui": { "close": "Close" }` di `en.json`.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/styles apps/web/src/lib/theme` lalu `fnm exec --using=26.12.1 make check`
Expected: PASS; `make check` exit 0 (termasuk `web-build`, butuh internet untuk font Google).

- [ ] **Step 5: Cek browser**

Run (background): `fnm exec --using=26.12.1 make web-dev WEB_PORT=3000`. Buka `http://localhost:3000/` lewat Playwright MCP.
Expected: `getComputedStyle(document.body).backgroundColor` = `rgb(27, 26, 23)`, `font-family` diawali Archivo, tombol "Mulai" kuning dengan teks gelap. Jalankan `document.cookie = "fms_theme=light; path=/"` lalu reload: latar `rgb(238, 240, 236)`. Kembalikan ke `dark`.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/styles apps/web/src/app/globals.css apps/web/src/app/layout.tsx apps/web/src/app/page.tsx apps/web/src/app/not-found.tsx apps/web/src/components/error-notice.tsx apps/web/src/components/ui apps/web/src/components/theme apps/web/src/lib/utils.ts apps/web/src/lib/theme apps/web/messages apps/web/package.json pnpm-lock.yaml
git commit -m "feat(web): add the FMS design tokens, Archivo and dark and light themes"
```

### Task 2: Codemod i18n dan `messages/*.json` dari kamus lama (D9)

**Files:**
- Create: `tools/i18n-codemod.mjs` (CLI), `tools/i18n/keys.mjs`, `tools/i18n/collect.mjs`, `tools/i18n/messages.mjs`, `tools/i18n/rewrite.mjs`, `tools/i18n/old-dictionary.mjs`
- Create: `apps/web/src/lib/i18n/data-key.ts`
- Modify: `apps/web/messages/id.json`, `apps/web/messages/en.json` (hasil `build`)
- Modify: `tsconfig.json` (`include` ditambah `"tools/**/*"`), `vitest.config.ts` (project `unitProject("tools", ".", ["tools/**/*.test.ts"])`), `README.md` (bagian "Teks dan bahasa"), `docs/DOCS-MAP.md` (baris `tools/**` ke `README.md`)
- Test: `tools/i18n/keys.test.ts`, `tools/i18n/collect.test.ts`, `tools/i18n/rewrite.test.ts`, `tools/i18n/build.test.ts`, `apps/web/src/lib/i18n/data-key.test.ts`, `apps/web/src/i18n/messages-quality.test.ts`

**Interfaces:**
- Consumes: `perspective-fms/apps/web/src/lib/i18n/en.ts` (`EN` 809, `EN_DATA` 95; diimpor langsung oleh Node 26 lewat type stripping, modul di-cast dengan JSDoc `@type`), file UI lama di `perspective-fms/apps/web/src/{components,lib,app/login,app/tablet,app/(app)}/**` tanpa `lib/i18n/**` dan `*.test.ts`.
- Produces: `node tools/i18n-codemod.mjs build --from <repo lama>` dan `node tools/i18n-codemod.mjs rewrite --ns <namespace> [--from <repo lama>] <file...>` (dipakai tiap port file di P5 dan P7); `dataKey(text: string): string`; aturan kunci di bawah.

Aturan kunci (tulis juga di `README.md`):
1. Namespace = asal file lama: `components/<dir>/**` jadi `<dir>`; `components/providers.tsx` jadi `providers`; `lib/live/**` jadi `live`; `lib/charts/**` jadi `charts`; `lib/<nama>.ts` jadi `<nama>` camelCase (`theme-colors` jadi `themeColors`); `app/login/**` jadi `login`; `app/tablet/**` jadi `tablet`; `app/(app)/layout.tsx` dan `loading.tsx` jadi `shell`; `pageTitle('X')` di `app/(app)/<seg>/page.tsx` jadi `meta.<seg camelCase>` dan di `app/login/page.tsx` jadi `meta.login`.
2. Kunci = camelCase dari 5 kata pertama teks Inggris (huruf dan angka saja, placeholder dibuang); tanpa terjemahan Inggris pakai teks Indonesia; tetap kosong jadi `text`. Bentrok dengan teks lain di namespace yang sama: akhiran `2`, `3`, ... menurut urutan muncul (path file, lalu baris).
3. Nilai pesan ICU: `'` jadi `''`, `{0}` jadi `{p0}`, kurung kurawal literal lain jadi `'{'`/`'}'`. Tanpa terjemahan Inggris, `en` = teks Indonesia dan masuk laporan.
4. Yang dikumpulkan: argumen literal pertama `tr(...)`; di dalam `localized(...)` hanya string yang ada di `EN`, string di properti `label|short|title|description|name|hint|text|placeholder`, atau semua string sebuah objek datar/array kalau minimal satu nilainya ada di `EN`. `tr(<bukan literal>)` masuk laporan sebagai dinamis.
5. `EN_DATA` masuk `data.text.<dataKey(teks Indonesia)>` dengan nilai mentah (bukan ICU). `dataKey` = teks dengan `%` jadi `%25` lalu `.` jadi `%2E` (next-intl menolak titik di kunci; cocok persis seperti `translateData` lama).
6. `rewrite`: `tr('X', a, b)` jadi `t("<kunci>", { p0: a, p1: b })`; `localized(localized(...))` dibuka, string UI jadi kunci, konstanta diganti nama dengan akhiran `_KEYS` (camelCase: `Keys`) supaya semua pemakainya gagal compile dan wajib memakai `t(...)`; kunci yang belum ada dibuat di dua file dengan aturan 1 sampai 3; impor `@/lib/i18n` lama dihapus. Laporan per file: "tambahkan `const t = useTranslations(\"<ns>\")`", konstanta yang diganti nama, `tr` dinamis, JSXText berhuruf yang tersisa, dan `trData`/`localizeData`/`translate`/`pageTitle` yang harus ditangani manual.
7. Namespace dan kunci template (`meta.title`, `home`, `notFound`, `errorNotice`, `errors`, `ui`) tidak pernah ditimpa. Output diurutkan per namespace lalu kunci.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// tools/i18n/keys.test.ts
expect(keyBase("Try again", "Coba lagi")).toBe("tryAgain");
expect(keyBase("{0} km/h", "{0} km/jam")).toBe("kmH");
expect(keyBase("Breakdown reports from operator tablets. Acknowledge", "x")).toBe("breakdownReportsFromOperatorTablets");
expect(keyBase(undefined, "Alert Center")).toBe("alertCenter");
expect(keyBase("{0} / {1}", "{0} / {1}")).toBe("text");
expect(uniqueKey(new Set(["save", "save2"]), "save")).toBe("save3");
expect(toIcu("Order sent to {0}")).toBe("Order sent to {p0}");
expect(toIcu("Operator's {0}")).toBe("Operator''s {p0}");
expect(toIcu("contoh {loader}")).toBe("contoh '{'loader'}'");

// tools/i18n/collect.test.ts
expect(namespaceOf("components/dispatch/dispatch-board.tsx")).toBe("dispatch");
expect(namespaceOf("lib/theme-colors.ts")).toBe("themeColors");
expect(namespaceOf("app/(app)/alerts/page.tsx")).toBe("meta");
// SOURCE: localized(localized({ cerah: { label: 'Cerah', dot: 'bg-st-operating' } })),
//         localized({ dispatcher: 'Dispatcher', manager: 'Manajemen' }), tr('Kirim ke {0}', id), tr('Simpan'), tr(label)
// EN: { Simpan: "Save", "Kirim ke {0}": "Send to {0}", Manajemen: "Management" }
const found = collectTexts("components/shell/x.tsx", SOURCE, EN);
expect(found.texts.map((c) => c.text)).toEqual(["Cerah", "Dispatcher", "Manajemen", "Kirim ke {0}", "Simpan"]);
expect(found.dynamic).toHaveLength(1);

// tools/i18n/rewrite.test.ts
const keys = { Simpan: "save", "Kirim ke {0}": "sendTo", Cerah: "clear" };
expect(rewriteSource("<p>{tr('Simpan')}</p>", keys).code).toBe('<p>{t("save")}</p>');
expect(rewriteSource("tr('Kirim ke {0}', unit.id)", keys).code).toBe('t("sendTo", { p0: unit.id })');
const out = rewriteSource("const WEATHER = localized(localized({ cerah: { label: 'Cerah', Icon: Sun } }))", keys);
expect(out.code).toBe('const WEATHER_KEYS = { cerah: { label: "clear", Icon: Sun } }');
expect(out.report).toContain("WEATHER renamed to WEATHER_KEYS");

// tools/i18n/build.test.ts: repo lama mini (2 file + en.ts kecil) di folder dari mkdtemp
it("builds both locales with equal keys and keeps the template keys", ...);
it("a second build changes nothing", ...);

// apps/web/src/lib/i18n/data-key.test.ts
expect(dataKey("Ban pecah / bocor")).toBe("Ban pecah / bocor");
expect(dataKey("Hujan. Semua unit")).toBe("Hujan%2E Semua unit");
expect(dataKey("18,8% di KM 5.0")).toBe("18,8%25 di KM 5%2E0");

// apps/web/src/i18n/messages-quality.test.ts (MESSAGES dari ./messages)
it("every message outside data formats in both locales", ...); // createTranslator dari "next-intl", nilai dummy untuk tiap {nama}, onError dikumpulkan dan harus []
it("id and en use the same placeholders for each key", ...);
it("no message contains an em dash or en dash", ...); // DASHES = new RegExp(`[${String.fromCodePoint(0x2013, 0x2014)}]`)
it("data.text keys are dataKey of the Indonesian text", ...);
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run tools/i18n apps/web/src/lib/i18n apps/web/src/i18n/messages-quality.test.ts`
Expected: FAIL, modul `tools/i18n/*.mjs` dan `data-key.ts` belum ada (project `tools` baru terdaftar setelah `vitest.config.ts` diubah; ubah dulu bersama `tsconfig.json`).

- [ ] **Step 3: Implementasi codemod**

Pecah per tanggung jawab (tiap file < 300 baris, fungsi < 50 baris, JSDoc type, `checkJs` aktif): `keys.mjs` (aturan 2 dan 3), `collect.mjs` (`namespaceOf`, `collectTexts` dengan `ts.createSourceFile` + `ScriptKind.TSX`, aturan 1 dan 4), `messages.mjs` (baca/gabung/tulis JSON 2 spasi + newline, aturan 5 dan 7, `dataKey` diimpor dari `../../apps/web/src/lib/i18n/data-key.ts` dengan ekstensi `.ts`), `rewrite.mjs` (edit teks dari posisi node AST, dari belakang ke depan, aturan 6), `old-dictionary.mjs` (impor `en.ts` lama lewat `pathToFileURL`), `i18n-codemod.mjs` (CLI dengan guard `import.meta.url === pathToFileURL(entry).href` seperti `scripts/check-env-example.mjs:38-39`). `data-key.ts` tanpa impor apa pun (dipakai Node dan bundle web).

- [ ] **Step 4: Jalankan, pastikan lulus, lalu bangun messages**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run tools/i18n apps/web/src/lib/i18n`
Expected: PASS.

Run: `fnm exec --using=26.12.1 node tools/i18n-codemod.mjs build --from /Users/nexiomacbookpro/Desktop/Tools/Perspective/perspective-fms`
Expected: ringkasan jumlah namespace, kunci, `data 95`, daftar "no English" dan "dynamic tr()". Salin dua daftar itu ke `docs/PROGRESS.md` (bagian catatan P4).

Run berurutan: `fnm exec --using=26.12.1 pnpm exec prettier --write apps/web/messages`, `git add apps/web/messages`, ulangi perintah `build` yang sama, `fnm exec --using=26.12.1 pnpm exec prettier --write apps/web/messages`, lalu `git diff --stat apps/web/messages`.
Expected: diff kosong (idempoten).

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/i18n` lalu `fnm exec --using=26.12.1 make check`
Expected: PASS (tes paritas template dan `messages-quality.test.ts` hijau), `make check` exit 0.

- [ ] **Step 5: Commit**

```bash
git add tools apps/web/src/lib/i18n apps/web/src/i18n/messages-quality.test.ts apps/web/messages tsconfig.json vitest.config.ts README.md docs/DOCS-MAP.md docs/PROGRESS.md
git commit -m "feat(web): add the i18n codemod and build both locales from the old dictionary"
```

### Task 3: Bahasa dari cookie `NEXT_LOCALE` dan tombol ID/EN

**Files:**
- Create: `apps/web/src/i18n/locales.ts`, `apps/web/src/i18n/message-ref.ts`
- Modify: `apps/web/src/i18n/request.ts`, `apps/web/src/i18n/default-locale.ts` (komentar: default saja, cookie memilih)
- Create: `apps/web/src/components/shell/language-switch.tsx`
- Modify: `apps/web/src/app/page.tsx` (sementara memasang `<LanguageSwitch />`; tugas 11 mengganti halaman ini)
- Create: `e2e/language.spec.ts`
- Test: `apps/web/src/i18n/locales.test.ts`, `apps/web/src/i18n/literal-text.test.ts`

**Interfaces:**
- Consumes: `MESSAGES`, `type Locale` (`i18n/messages.ts`), `DEFAULT_LOCALE` (`i18n/default-locale.ts`), kunci namespace `shell` hasil tugas 2.
- Produces: `LOCALES = ["id", "en"] as const`, `LOCALE_COOKIE = "NEXT_LOCALE"`, `LOCALE_COOKIE_MAX_AGE_S = 31_536_000`, `LOCALE_LABEL: Record<Locale, string> = { id: "ID", en: "EN" }`, `parseLocale(value: string | undefined): Locale`; `type MessageRef = { key: string; values?: Record<string, string | number> }`; `LanguageSwitch({ className, itemClassName }: { className?: string; itemClassName?: string })`.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// locales.test.ts
expect(parseLocale(undefined)).toBe('id')
expect(parseLocale('fr')).toBe('id')
expect(parseLocale('en')).toBe('en')
expect(LOCALES).toEqual(['id', 'en'])
expect(LOCALE_COOKIE).toBe('NEXT_LOCALE')

// literal-text.test.ts (.tsx di apps/web/src; lint template cuma melarang JSXText, atribut tidak)
it('no literal text in aria-label, title, placeholder or alt', () => {
  expect(literalAttributes(SRC)).toEqual([]) // /\b(?:aria-label|title|placeholder|alt)="[^"]*\p{L}/u
})
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/i18n/locales.test.ts apps/web/src/i18n/literal-text.test.ts`
Expected: FAIL, `locales.ts` belum ada.

- [ ] **Step 3: Implementasi `parseLocale`, request config, tombol**

- `request.ts`: `getRequestConfig(async () => { const locale = parseLocale((await cookies()).get(LOCALE_COOKIE)?.value); return { locale, messages: MESSAGES[locale] }; })`. Cookie lama `fms_lang` tidak dibaca.
- `language-switch.tsx`: salin `perspective-fms/apps/web/src/components/shell/language-switch.tsx:1-42`, lalu `fnm exec --using=26.12.1 node tools/i18n-codemod.mjs rewrite --ns shell apps/web/src/components/shell/language-switch.tsx`. Bahasa aktif dari `useLocale()`; `choose(l)` menulis `NEXT_LOCALE=<l>; path=/; max-age=31536000; samesite=lax` lalu `window.location.reload()` (sama dengan lama: data API dan event live diterjemahkan saat masuk). Label tombol dari `LOCALE_LABEL` (ekspresi, bukan JSXText).
- `page.tsx` (beranda template): pasang `<LanguageSwitch />` di bawah tombol.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/i18n` lalu `fnm exec --using=26.12.1 make check`
Expected: PASS, exit 0.

- [ ] **Step 5: E2E bahasa**

`e2e/language.spec.ts` (`test` dari `./fixtures.ts`, `TEXT` dari `./i18n.ts`): (1) default `html[lang=id]` dan heading `TEXT.home.title`; (2) klik `EN`: `html[lang=en]`, heading = `en.json > home.title`, `page.context().cookies()` punya `NEXT_LOCALE=en`; reload, masih `en`; (3) klik `ID`: kembali `id`.

Run: `fnm exec --using=26.12.1 make e2e`
Expected: semua spec lulus (desktop dan mobile).

- [ ] **Step 6: Cek browser**

Di `http://localhost:3000/` (dev server tugas 1): klik EN, halaman reload, teks Inggris ("It works"), reload lagi tetap Inggris; klik ID kembali.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/i18n apps/web/src/components/shell/language-switch.tsx apps/web/src/app/page.tsx apps/web/messages e2e/language.spec.ts
git commit -m "feat(web): pick the locale from the NEXT_LOCALE cookie with an ID/EN switch"
```

### Task 4: Terjemahan teks data dari BE (D18)

**Files:**
- Create: `apps/web/src/lib/i18n/data-patterns.ts`, `apps/web/src/lib/i18n/localize-data.ts`, `apps/web/src/lib/i18n/use-localize-data.ts`, `apps/web/src/lib/i18n/get-data-localizer.ts`
- Modify: `apps/web/messages/id.json`, `apps/web/messages/en.json` (`data.pattern.*` 16 kunci, `data.text.Mekanik`)
- Modify: `docs/TODO.md` (utang D18: teks bebas BE yang belum membawa `code`)
- Test: `apps/web/src/lib/i18n/localize-data.test.ts`

**Interfaces:**
- Consumes: `dataKey` (tugas 2), `type Locale`, `DEFAULT_LOCALE`, `MESSAGES`.
- Produces: `type DataMessages = { text: Record<string, string>; pattern: Record<string, string> }`; `interface DataLocalizer { text(value: string): string; value<T>(input: T): T }`; `createDataLocalizer(locale: Locale, data: DataMessages): DataLocalizer`; `useLocalizeData(): DataLocalizer` (klien: `useLocale()` + `useMessages().data`); `getDataLocalizer(): Promise<DataLocalizer>` (server: `getLocale()` + `getMessages()`); `type DataPattern = { name: string; re: RegExp; values(match: RegExpExecArray, text: (s: string) => string): Record<string, string> }`, `DATA_PATTERNS: readonly DataPattern[]`. Pola pakai: API lewat `useQuery({ ..., select: localize.value })`, SSE lewat `LiveConnector` (tugas 12); teks bebas operator tidak diterjemahkan.

- [ ] **Step 1: Tulis tes yang gagal**

Nilai persis dari `perspective-fms/apps/web/src/lib/i18n/i18n.test.ts:49-66`:

```ts
const en = createDataLocalizer('en', MESSAGES.en.data)
expect(en.text('Overspeed DT-103: 52 km/jam di batas 40')).toBe('Overspeed DT-103: 52 km/h at limit 40')
expect(en.text('HR-01 KM 5,0 (dekat J2)')).toBe('HR-01 KM 5.0 (near J2)')
expect(en.text('1,2 km dari Pit Utara')).toBe('1.2 km from Pit Utara')
expect(en.text('Selisih BBM DT-106: 18,8%')).toBe('Fuel difference DT-106: 18.8%')
expect(en.text('Ban pecah / bocor')).toBe('Tire burst / leak')
expect(en.text('Pit Utara')).toBe('Pit Utara')
expect(en.text('tolong cek ban')).toBe('tolong cek ban')
const payload = { alerts: [{ title: 'Sinyal DT-302 hilang', at: 5 }] }
expect(createDataLocalizer('id', MESSAGES.id.data).value(payload)).toBe(payload)
expect(en.value(payload).alerts[0]?.title).toBe('Signal lost on DT-302')
expect(en.value(payload)).not.toBe(payload)
```

Ditambah satu kasus untuk tiap 12 pola lain, hasil yang diharapkan ditulis dari string pengganti lama di `en.ts:1084-1123`, dan satu tes "every pattern name has `data.pattern.<name>` in both locales".

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/lib/i18n/localize-data.test.ts`
Expected: FAIL, `localize-data.ts` belum ada.

- [ ] **Step 3: Implementasi `createDataLocalizer`**

- `data-patterns.ts`: port `perspective-fms/apps/web/src/lib/i18n/en.ts:1078-1124` dengan urutan sama (pola pertama yang cocok menang), regex sama tapi grup bernama. Nama: `idleOver`, `fuelSensorOdd`, `overspeedOver`, `overspeedLevel`, `fuelDifference`, `refuelBurned`, `signalLost`, `noDataFor`, `moveTrucks`, `dispatchSuggestion`, `unitEntered`, `unitBreakdown`, `assignedTo`, `mechanicAssigned`, `kmLocation`, `distanceFrom`. Fungsi pengganti lama jadi `values()`: angka id ke en lewat `num()` dari `en.ts:1078`, level `ringan|sedang|berat` dan kategori breakdown lewat `text()` (sudah ada di `data.text`), `Mekanik` lewat `data.text.Mekanik` = "Mechanic" (tambahkan, id = "Mekanik").
- Template di `en.json > data.pattern.<name>` memakai `{nama}`, diisi replacer sederhana (bukan ICU); `id.json` berisi bentuk Indonesia dengan isian yang sama.
- `localize-data.ts`: `locale === DEFAULT_LOCALE` mengembalikan input apa adanya; `text()` = `data.text[dataKey(s)]`, lalu pola, lalu teks asli; `value()` = port `walk` dari `perspective-fms/apps/web/src/lib/i18n/index.ts:76-91` (cuma objek polos dan array, hasil objek baru).

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/lib/i18n apps/web/src/i18n` lalu `fnm exec --using=26.12.1 make check`
Expected: PASS, exit 0.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/i18n apps/web/messages docs/TODO.md
git commit -m "feat(web): translate backend data strings in English mode"
```

### Task 5: Format angka, satuan, dan waktu WITA (D10)

**Files:**
- Create: `apps/web/src/lib/format/{number.ts,units.ts,duration.ts,wita.ts,format.constants.ts,use-format.ts}`
- Test: `apps/web/src/lib/format/{number,duration,wita}.test.ts`

**Interfaces:**
- Consumes: `type Locale`.
- Produces (nama dari master plan 6.2, `locale` selalu parameter pertama, tanpa state global; pengganti `setLocaleResolver` lama): `EMPTY = "-"`, `SITE_TZ = "Asia/Makassar"`, `TZ_LABEL = "WITA"`; `formatNumber(locale: Locale, n: number | null | undefined, decimals = 0): string`; `formatVolume(locale: Locale, n: number | null | undefined, unit: string, decimals = 0): string` (pengganti `fmtQty`: semua angka + satuan); `formatRatio(locale, n, unit, decimals = 2)`; `formatPercent(locale, fraction, decimals = 0)`; `formatKm(locale, km)`; `formatSpeed(locale, kmh)`; `formatDistance(locale, meters)`; `formatMinutes(locale, minutes, decimals = 1)`; `formatDuration(locale, seconds)`; `localUnit(locale, unit)`; `type WitaKind = "time" | "timeSec" | "date" | "dateShort" | "dateTime"`; `formatWita(locale: Locale, at: Date | string | number, kind: WitaKind = "time"): string`; `type Formatter` dan `useFormat(): Formatter` (klien; method `number`, `volume`, `ratio`, `percent`, `km`, `speed`, `distance`, `minutes`, `duration`, `wita` yang terikat `useLocale()`); server memanggil fungsi langsung dengan `await getLocale()`.

- [ ] **Step 1: Tulis tes yang gagal**

Nilai persis dari `perspective-fms/packages/domain/src/format.test.ts:17-72`:

```ts
expect(formatNumber('id', 12500)).toBe('12.500')
expect(formatVolume('id', 12500, 'BCM')).toBe('12.500 BCM')
expect(formatRatio('id', 0.78, 'L/BCM')).toBe('0,78 L/BCM')
expect(formatNumber('id', null)).toBe('-')
expect(formatPercent('id', 0.92)).toBe('92%')
expect(formatPercent('id', 0.916, 1)).toBe('91,6%')
expect(formatKm('id', 5)).toBe('KM 5,0')
expect(formatKm('id', 5.24)).toBe('KM 5,2')
expect(formatSpeed('id', 31.6)).toBe('32 km/jam')
expect(formatDistance('id', 604)).toBe('600 m')
expect(formatDistance('id', 1240)).toBe('1,2 km')
expect(formatMinutes('id', 6.5)).toBe('6,5 mnt')
expect(formatDuration('id', 45)).toBe('45 dtk')
expect(formatDuration('id', 390)).toBe('6 mnt 30 dtk')
expect(formatDuration('id', 600)).toBe('10 mnt')
expect(formatDuration('id', 7500)).toBe('2 j 05 mnt')
expect(formatWita('id', new Date('2026-11-05T02:42:00Z'))).toBe('10.42')
expect(formatWita('id', '2026-11-05T02:42:00Z', 'date')).toBe('5 Nov 2026')
expect(formatWita('id', '2026-11-05T02:42:00Z', 'dateTime')).toBe('5 Nov 2026 10.42')
expect(formatVolume('en', 12500, 'BCM')).toBe('12,500 BCM')
expect(formatRatio('en', 0.78, 'L/BCM')).toBe('0.78 L/BCM')
expect(formatKm('en', 5)).toBe('KM 5.0')
expect(formatSpeed('en', 32)).toBe('32 km/h')
expect(formatMinutes('en', 6.5)).toBe('6.5 min')
expect(formatDuration('en', 390)).toBe('6 min 30 sec')
expect(formatWita('en', '2026-11-05T02:42:00Z')).toBe('10:42')
expect(formatWita('en', '2026-11-05T02:42:00Z', 'date')).toBe('5 Nov 2026')
expect(
  [
    formatNumber('id', undefined),
    formatVolume('id', null, 'BCM'),
    formatPercent('id', Number.NaN),
    formatKm('id', null),
  ].join(''),
).not.toMatch(DASHES) // DASHES seperti di messages-quality.test.ts
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/lib/format`
Expected: FAIL, modul belum ada.

- [ ] **Step 3: Implementasi formatter**

Port `perspective-fms/packages/domain/src/format.ts:19-162`: buang `resolveLocale`, `setLocaleResolver`, `currentLocale`; cache `Intl.NumberFormat`/`Intl.DateTimeFormat` per kunci `locale:style:min:max` tetap; `NUMBER_LOCALE` (`id-ID`/`en-US`) dan `DATE_LOCALE` (`id-ID`/`en-GB`) tetap; angka 1000, 60, 3600, 10 jadi konstanta bernama di `format.constants.ts`.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/lib/format` lalu `fnm exec --using=26.12.1 make check`
Expected: PASS, exit 0.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/format
git commit -m "feat(web): format numbers, units and WITA time per locale"
```

### Task 6: Proxy `/api/*` ke `be-fms` (D3)

**Files:**
- Modify: `packages/core/src/config/project-schema.ts`, `.env.example`
- Create: `apps/web/src/lib/backend/{config.ts,forward.ts,forward-headers.ts,forward-errors.ts,forward.constants.ts}`
- Create: `apps/web/src/app/api/[...path]/route.ts`
- Modify: `apps/web/src/proxy.ts` (matcher saja)
- Modify: `playwright.config.ts` (env `BE_API_URL` untuk dua server e2e)
- Create: `e2e/api-proxy.spec.ts`
- Modify: `README.md` (bagian `BE_API_URL` dan proxy)
- Test: `apps/web/src/lib/backend/forward.test.ts`, `apps/web/src/lib/backend/config.test.ts`

**Interfaces:**
- Consumes: `loadProcessConfig`, `SAFE_MESSAGES`, `runWithContext`, `type Logger` (`@fe-fms/core`, server); `frontendLogger`, `requestIdFrom` (`platform/frontend-log.ts`).
- Produces: `BE_API_URL` di `projectEnvSchema` = `z.url({ protocol: /^https?$/ }).default("http://127.0.0.1:4000")` (master plan 6.2); `backendBaseUrl(): string` (dibaca saat runtime lewat `loadProcessConfig()`, sekali lalu disimpan); `interface ForwarderOptions { baseUrl: string; timeoutMs?: number; streamHeadersTimeoutMs?: number; logger?: Pick<Logger, "warn"> }`; `createForwarder(options: ForwarderOptions): (request: Request) => Promise<Response>`; `forwardToBackend(request: Request): Promise<Response>`; `UPSTREAM_TIMEOUT_MS = 30_000`, `STREAM_HEADERS_TIMEOUT_MS = 10_000`.

Keputusan perilaku:
- Tujuan = path + query asli di `baseUrl` (path `/api/...` sama dengan `be-fms`, D3). Kalau hasil `new URL` keluar dari origin `baseUrl` atau path tidak diawali `/api/` (contoh `/api/%2e%2e/health`), jawab 404 tanpa memanggil BE.
- Request: `GET`, `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS`; body stream (`body: request.body`, `duplex: "half"`, `null` untuk GET/HEAD); `redirect: "manual"`; `signal` = `request.signal` digabung timeout.
- Header request yang dibuang: hop-by-hop (`connection`, `keep-alive`, `proxy-authenticate`, `proxy-authorization`, `te`, `trailer`, `transfer-encoding`, `upgrade`, plus nama di nilai `connection`), `host`, `content-length`, `expect`. `accept-encoding` jadi `identity`. `cookie`, `origin`, `sec-fetch-*`, `idempotency-key` lewat apa adanya. `x-forwarded-for`, `x-forwarded-host`, `x-forwarded-proto` dari request (server Next mengisinya dari socket kalau kosong, `next/dist/server/base-server.js:598-601`); kalau tetap kosong, `host` dan `proto` diisi dari URL request. `x-request-id` dipakai kalau UUID, selain itu dibuat (`requestIdFrom`).
- Stream = header `accept` berisi `text/event-stream`: timeout cuma sampai header respons datang (`STREAM_HEADERS_TIMEOUT_MS`); request lain timeout total `UPSTREAM_TIMEOUT_MS`. Tidak ada retry.
- Respons: status dan header apa adanya, tiap `Set-Cookie` di-`append` terpisah; hop-by-hop dibuang; kalau ada `content-encoding` (undici sudah membuka body), `content-encoding` dan `content-length` dibuang. `content-type: text/event-stream` diberi `cache-control: no-cache, no-transform` dan `x-accel-buffering: no` (kompresi server Next melewati respons `no-transform`). Status 101/204/205/304 dan request HEAD: body `null`.
- Gagal: koneksi ditolak/DNS jadi 502, timeout jadi 504; body `{ error: { code: "UNAVAILABLE", message: SAFE_MESSAGES.UNAVAILABLE, requestId } }`, header `cache-control: no-store` + `x-request-id`; satu log `warn` di dalam `runWithContext` (pola `app/client-errors/route.ts:45-56`). Alasan `fetch` langsung, bukan `createHttpClient` core: timeout core berlaku untuk seluruh body (memutus SSE) dan retry core bisa mengirim ulang POST.
- `proxy.ts`: entri matcher kedua jadi `"/((?!_next/static|_next/image|favicon.ico|client-errors$|api/|map/|brand/).*)"`. Alasan: middleware menahan body request sampai 10 MB (komentar template `proxy.ts:30`) dan membuat nonce CSP untuk tiap request API/aset. `platform/headers.ts` tidak diubah: `connect-src 'self'` sudah mencakup `/api` dan EventSource karena satu origin.

- [ ] **Step 1: Tulis tes yang gagal**

`forward.test.ts` memakai server stub `node:http` di port 0 (`beforeAll`/`afterAll`) dan `createForwarder({ baseUrl })`:

```ts
it("passes method, body, query and end-to-end headers, and drops hop-by-hop ones", ...); // POST /api/echo?x=1 body stream "hello"; cookie, origin, sec-fetch-site, x-forwarded-for 203.0.113.7 sampai; connection, keep-alive, x-hop tidak
it("fills x-forwarded-host and x-forwarded-proto from the request when missing", ...); // web.test, http
it("keeps every Set-Cookie unchanged", ...); // getSetCookie() = ["fms_session=abc; Path=/; HttpOnly; SameSite=Lax", "fms_tablet=; Path=/; Max-Age=0"]
it("does not follow redirects", ...); // 302, location /login
it("answers 204 and HEAD without a body", ...);
it("streams SSE without buffering and with no-transform", ...); // chunk pertama "data: 1" terbaca < 250 ms, stub baru kirim "data: 2" setelah 300 ms; cache-control berisi no-transform; x-accel-buffering no
it("closes the upstream connection when the client goes away", ...); // abort AbortController request, event close di stub < 1000 ms
it("drops content-encoding after undici decoded the body", ...); // stub kirim gzip
it("answers 404 for a path that leaves /api", ...); // /api/%2e%2e/health, stub tidak menerima request
it("answers 502 UNAVAILABLE when be-fms is down", ...); // port server yang sudah ditutup; error.code UNAVAILABLE, requestId string
it("answers 504 UNAVAILABLE when headers do not arrive in time", ...); // timeoutMs 100, /api/slow menunda 500 ms
```

`config.test.ts` (modul dimuat ulang dengan `vi.resetModules()`, pola `app/client-errors/route.test.ts:10-20`):

```ts
it("reads BE_API_URL at runtime with a local default", ...); // tanpa env: "http://127.0.0.1:4000"; stubEnv "http://be.test:4000": itu
it("rejects a non-http BE_API_URL", ...); // "ftp://x" melempar ConfigError dengan keys ["BE_API_URL"]
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/lib/backend`
Expected: FAIL, modul belum ada.

- [ ] **Step 3: Implementasi forwarder, route, config**

- `project-schema.ts`: tambah `BE_API_URL`; `.env.example`: komentar satu baris + `BE_API_URL=http://127.0.0.1:4000`. Run: `fnm exec --using=26.12.1 make check-env-example` (Expected: ok).
- `route.ts`: `export const dynamic = "force-dynamic"`, lalu `export const GET = forwardToBackend;` dan seterusnya untuk 7 method.
- `playwright.config.ts`: `const E2E_BE_API_URL = process.env.E2E_BE_API_URL ?? "http://127.0.0.1:9"` (dengan komentar `eslint-disable-next-line` + alasan seperti baris 7), masuk `env` kedua `webServer`. Port 9 selalu ditolak, jadi e2e tidak pernah kena `be-fms` yang kebetulan jalan; P8 mengisi `E2E_BE_API_URL=http://127.0.0.1:4000`.
- `e2e/api-proxy.spec.ts`: `request.get("/api/units")` = 502, JSON `error.code` `UNAVAILABLE`, header `x-request-id` ada, header `strict-transport-security` tidak ada (bukti middleware tidak jalan di `/api`).

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/lib/backend`, `fnm exec --using=26.12.1 make check`, lalu `fnm exec --using=26.12.1 make e2e`
Expected: PASS, exit 0, spec `api-proxy` lulus.

- [ ] **Step 5: Cek manual**

Dengan dev server jalan dan `be-fms` mati: `curl -s -i http://localhost:3000/api/units`.
Expected: `HTTP/1.1 502`, body `{"error":{"code":"UNAVAILABLE",...}}`. Cek melawan `be-fms` asli ada di tugas 12.

- [ ] **Step 6: Commit**

```bash
git add packages/core/src/config/project-schema.ts .env.example apps/web/src/lib/backend "apps/web/src/app/api/[...path]/route.ts" apps/web/src/proxy.ts playwright.config.ts e2e/api-proxy.spec.ts README.md
git commit -m "feat(web): forward /api to be-fms with streaming bodies and SSE"
```

### Task 7: Aset peta, MapLibre build CSP, peta dasar (D17)

**Files:**
- Create: `tools/sync-map-assets.mjs`
- Create (hasil tool, di-commit): `apps/web/public/map/{basemap-dark.webp,basemap-dark@2x.webp,basemap-light.webp,basemap-light@2x.webp,contours.geojson,site-layout.geojson,road-network.geojson,road-nodes.geojson,km-markers.geojson,cameras.geojson,site-meta.json,maplibre-gl-csp-worker.gen.js}`, `apps/web/public/map/glyphs/**`, `apps/web/public/brand/{perspective-mark.svg,perspective-app-icon.svg,perspective-app-icon-512.png}`
- Create: `apps/web/src/lib/map/{load-maplibre.ts,maplibre-csp.d.ts,map.constants.ts,site-meta.ts,base-style.ts,frame-loop.ts,source-writer.ts}`, `apps/web/src/components/map/base-map.tsx`, `apps/web/src/app/test-only/map/page.tsx`, `apps/web/src/app/test-only/map/test-map.tsx`
- Modify: `apps/web/package.json`, `apps/web/next.config.ts`, `.prettierignore`, `eslint.config.mjs`, `.jscpd.json`, `README.md`
- Create: `e2e/map.spec.ts`
- Test: `tools/sync-map-assets.test.ts`, `apps/web/src/lib/map/{assets,frame-loop,source-writer,base-style,site-meta}.test.ts`, `apps/web/src/styles/no-backdrop-blur.test.ts`

**Interfaces:**
- Consumes: `Theme`, `useTheme`, `ThemeColors`, `readThemeColors` (tugas 1); `reportThrown` (`platform/report-client.ts`).
- Produces: `node tools/sync-map-assets.mjs [--from <repo lama>]` (default `../perspective-fms`) dengan ekspor murni `MAP_FILES` dan `fixLinearRings(geojson): { geojson; fixed: number }`; `MAP_WORKER_URL = "/map/maplibre-gl-csp-worker.gen.js"`, `MAP_MAX_FPS = 20`, `HI_DPI_MIN_WIDTH = 1100`; `loadMapLibre(): Promise<typeof import("maplibre-gl")>`; `type SiteMeta`, `isSiteMeta(value: unknown): value is SiteMeta`, `fetchSiteMeta(): Promise<SiteMeta>`; `buildBaseStyle(meta: SiteMeta, colors: ThemeColors, theme: Theme, hiDpi: boolean): StyleSpecification`; `createFrameLoop(options: { fps: number; onFrame(now: number): void; shouldRender?(now: number): boolean; raf?: (cb: FrameRequestCallback) => number; caf?: (id: number) => void }): { start(): void; stop(): void }`; `createSourceWriter(getSource: () => { setData(data: GeoJSON.GeoJSON): unknown } | undefined): { write(data: GeoJSON.GeoJSON, version: number): boolean }`; `BaseMap({ theme, className, onReady }: { theme: Theme; className?: string; onReady?: (map: maplibregl.Map) => void })`.
- Aturan peta yang dijaga di sini dan dipakai P5: render lewat `createFrameLoop` maksimal 20 fps dan cuma saat `shouldRender` true; `setData` cuma lewat `createSourceWriter` (versi berubah); tidak ada `backdrop-blur` di `apps/web/src` sama sekali (06-design-system bagian 4).

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// tools/sync-map-assets.test.ts
const geojson = { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "LinearRing", coordinates: [] } }] };
expect(fixLinearRings(geojson).fixed).toBe(1);
expect(MAP_FILES).toContain("site-meta.json");
expect(MAP_FILES).not.toContain("preview.jpg");
expect(MAP_FILES).not.toContain("geofences.geojson");

// apps/web/src/lib/map/assets.test.ts
it("every file the sync tool copies is committed", ...); // tiap MAP_FILES ada di apps/web/public/map
it("the committed worker equals the installed maplibre-gl worker", ...); // sha256 sama dengan node_modules/maplibre-gl/dist/maplibre-gl-csp-worker.js; gagal setelah upgrade sampai tool dijalankan lagi

// frame-loop.test.ts (raf palsu 60 Hz)
it("renders at most 20 frames per second", ...); // 1000 ms simulasi, onFrame <= 20 kali
it("skips frames when nothing changed", ...); // shouldRender false, onFrame 0 kali
it("stop cancels the pending frame", ...);

// source-writer.test.ts
it("calls setData once per version", ...); // write(a, 1) dua kali = 1 panggilan; write(b, 2) = 2
it("retries the same version when the source is not ready", ...); // getSource undefined dulu, lalu ada

// base-style.test.ts
expect(style.layers.map((layer) => layer.id)).toEqual(["background", "basemap"]);
expect(style.sources.basemap).toMatchObject({ type: "image", url: "/map/basemap-dark@2x.webp" }); // theme dark, hiDpi true
expect(style.glyphs).toBe("/map/glyphs/{fontstack}/{range}.pbf");

// site-meta.test.ts
expect(isSiteMeta(JSON.parse(readFileSync(PUBLIC_SITE_META, "utf8")))).toBe(true);
expect(isSiteMeta({})).toBe(false);

// apps/web/src/styles/no-backdrop-blur.test.ts
expect(filesContaining("backdrop-blur", SRC)).toEqual([]);
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run tools/sync-map-assets.test.ts apps/web/src/lib/map apps/web/src/styles/no-backdrop-blur.test.ts`
Expected: FAIL, tool dan modul belum ada.

- [ ] **Step 3: Implementasi tool, aset, MapLibre**

- Dependency: `fnm exec --using=26.12.1 pnpm --dir apps/web add maplibre-gl@5.24.0`, lalu `fnm exec --using=26.12.1 pnpm --dir apps/web add -D @types/geojson@7946.0.16`.
- `sync-map-assets.mjs`: port `perspective-fms/apps/web/scripts/sync-assets.mjs:7-30` dengan daftar file tetap (`MAP_FILES` = 11 file di atas + folder `glyphs`, termasuk `OFL.txt`); tidak menyalin `preview.jpg`, `geofences.geojson`, `routes.json` (geofence dan rute dari API); brand dari `assets/brand`; worker dari `maplibre-gl/dist/maplibre-gl-csp-worker.js` (di-resolve lewat `createRequire(new URL("../apps/web/package.json", import.meta.url))`) ke `public/map/maplibre-gl-csp-worker.gen.js` (akhiran `.gen.js` supaya `scripts/check-comments.mjs` melewatinya).
- Run: `fnm exec --using=26.12.1 node tools/sync-map-assets.mjs --from /Users/nexiomacbookpro/Desktop/Tools/Perspective/perspective-fms`. Expected: jumlah file yang disalin dan jumlah `LinearRing` yang diperbaiki dicetak.
- Abaikan `apps/web/public/` di `.prettierignore`, `eslint.config.mjs` (`[...baseConfig({ tsconfigRootDir: import.meta.dirname }), { ignores: ["apps/web/public/"] }]`) dan `.jscpd.json` (`"apps/web/public/**"`).
- `maplibre-csp.d.ts`: `declare module "maplibre-gl/dist/maplibre-gl-csp.js" { export * from "maplibre-gl"; }`. `load-maplibre.ts`: impor dinamis CSP build sekali, `setWorkerUrl(MAP_WORKER_URL)` sebelum peta pertama (CSP template tidak punya `worker-src blob:`).
- `base-style.ts`: bagian `background` + `basemap` + `glyphs` dari `perspective-fms/apps/web/src/components/map/style.ts:64-72` dan `:496-510`; layer lain ditambah P5.
- `base-map.tsx`: port `perspective-fms/apps/web/src/components/map/site-map.tsx:85-113` tanpa bagian unit/trail; `NavigationControl` + `ScaleControl` tetap; `hiDpi = devicePixelRatio > 1 && innerWidth > HI_DPI_MIN_WIDTH`; peta dibuat ulang saat `theme` berubah (warna dibaca saat dibuat, `site-map.tsx:285`); `map.on("error")` dilaporkan sekali per peta lewat `reportThrown` (pengganti `console.warn`); `map.remove()` saat unmount; `import "maplibre-gl/dist/maplibre-gl.css"` cuma di file ini.
- `next.config.ts`: `outputFileTracingIncludes: { "/**": ["./public/**/*"] }` (Dockerfile template tidak menyalin `public/`); `headers()` untuk `/map/:path*` = `Cache-Control: public, max-age=86400` (sama dengan `perspective-fms/apps/web/next.config.ts:31-34`).
- `test-only/map/page.tsx`: pola `app/test-only/throw/page.tsx` (`testRoutesEnabled()` atau `notFound()`), merender `test-map.tsx` (klien) = `<BaseMap theme={useTheme().theme} className="h-dvh" />`.
- `e2e/map.spec.ts`: `/test-only/map`, `canvas.maplibregl-canvas` terlihat, ada respons 200 untuk `/map/maplibre-gl-csp-worker.gen.js` dan basemap gelap (page guard template gagal kalau ada error CSP di console); `${outsideTestURL}/test-only/map` = 404.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run tools/sync-map-assets.test.ts apps/web/src/lib/map apps/web/src/styles` lalu `fnm exec --using=26.12.1 make check`
Expected: PASS, exit 0.

- [ ] **Step 5: E2E produksi**

Run: `fnm exec --using=26.12.1 make e2e`
Expected: `map.spec.ts` lulus desktop dan mobile tanpa error CSP.

- [ ] **Step 6: Cek standalone**

`make check` sudah menjalankan `web-build`. Cek dengan Glob `apps/web/.next/standalone/**/public/map/site-meta.json`.
Expected: ada di `apps/web/.next/standalone/apps/web/public/map/`. Kalau tidak ada, ganti kunci `"/**"` jadi `"/*"`, ulangi `fnm exec --using=26.12.1 make web-build`, dan catat kunci yang jalan di `docs/PROGRESS.md`.

- [ ] **Step 7: Cek browser**

Run (background): `fnm exec --using=26.12.1 make web-dev WEB_PORT=3000 APP_ENV=test`. Buka `http://localhost:3000/test-only/map`.
Expected: basemap terrain gelap tampil, zoom dan geser jalan, console tanpa error CSP, request worker dari `/map/maplibre-gl-csp-worker.gen.js` (bukan `blob:`). Set cookie `fms_theme=light`, reload: basemap terang.

- [ ] **Step 8: Commit**

```bash
git add tools/sync-map-assets.mjs tools/sync-map-assets.test.ts apps/web/public apps/web/src/lib/map apps/web/src/components/map apps/web/src/app/test-only/map apps/web/src/styles/no-backdrop-blur.test.ts apps/web/package.json pnpm-lock.yaml apps/web/next.config.ts .prettierignore eslint.config.mjs .jscpd.json e2e/map.spec.ts README.md
git commit -m "feat(web): serve the site map assets and a base MapLibre map with the CSP worker"
```

### Task 8: App shell: navigasi per role, top bar, tema, bahasa, state

**Files:**
- Create: `apps/web/src/lib/nav.ts`, `apps/web/src/lib/auth/roles.ts`, `apps/web/src/lib/auth/shell-session.ts`, `apps/web/src/lib/auth/logout.ts`
- Create: `apps/web/src/components/shell/{control-shell,topbar,rail,user-menu,theme-toggle,page-header}.tsx`, `apps/web/src/components/states/states.tsx`, `apps/web/src/components/brand/logo.tsx`, `apps/web/src/components/providers.tsx`
- Modify: `apps/web/src/app/layout.tsx` (pasang `Providers`)
- Create: `apps/web/src/app/test-only/shell/page.tsx`, `apps/web/src/app/test-only/shell/fixtures.ts`
- Modify: `apps/web/package.json` (`sonner`), `apps/web/messages/id.json`, `apps/web/messages/en.json` (kunci baru di bawah)
- Create: `e2e/shell.spec.ts`
- Test: `apps/web/src/lib/nav.test.ts`

**Interfaces:**
- Consumes: `cn`, `useTheme`, `components/ui/{button,dropdown-menu,tooltip}` (tugas 1); `LanguageSwitch` (tugas 3); kunci `nav`, `shell`, `states` hasil tugas 2.
- Produces: `ROLES = ["dispatcher", "safety", "manager", "maintenance", "admin"] as const`, `type Role`; `type ShellSession = { user: { id: string; name: string; role: Role }; access: readonly string[]; siteName: string }`; dari `lib/nav.ts`: `MENU_KEYS` (15, sama dengan `perspective-fms/apps/web/src/lib/nav.ts:6-22`), `type MenuKey`, `type MenuGroup = "monitoring" | "controlling" | "reporting" | "system"`, `type MenuItem = { key: MenuKey; href: string; labelKey: string; shortKey: string; access: string; group: MenuGroup }` (`labelKey`/`shortKey` = kunci namespace `nav`), `MENU: readonly MenuItem[]`, `ROLE_LABEL_KEYS: Record<Role, string>`, `canAccess(access: readonly string[], accessKey: string): boolean`, `menuFor(access: readonly string[]): MenuItem[]`, `homeFor(access: readonly string[]): string`, `menuForPath(pathname: string): MenuItem | undefined`, `safeNextPath(raw: unknown): string | null`; `ControlShell({ session, status, children }: { session: ShellSession; status?: ReactNode; children: ReactNode })` (server component; fungsi tidak bisa dikirim ke komponen klien, jadi tidak ada prop callback); `TopBar({ session, status })`; `Rail({ items }: { items: MenuItem[] })`; `UserMenu({ user })`; `logout(): Promise<void>` (`lib/auth/logout.ts`; di tugas ini cuma `window.location.assign("/login")`, tugas 11 menambah `POST /api/auth/logout`); `ThemeToggle()`; `PageHeader`, `PageBody`; `EmptyState`, `ErrorState`, `Skeleton`, `LoadingRows`; `Wordmark`, `PerspectiveMark`; `Providers({ children })` (QueryClient ditambah tugas 10).

- [ ] **Step 1: Tulis tes yang gagal**

Port `perspective-fms/apps/web/src/lib/nav.test.ts:1-30` ke bentuk `access` baru:

```ts
const MAINTENANCE = ['maintenance', 'alerts', 'live', 'fuel', 'reports', 'master'] // users.json:70-77
expect(safeNextPath('/live')).toBe('/live')
expect(safeNextPath('/alerts?id=3')).toBe('/alerts?id=3')
for (const bad of ['//evil.com', '/\\evil.com', 'https://evil.com', '/%2F%2Fevil', '/unknown', ' /live', 5]) {
  expect(safeNextPath(bad)).toBeNull()
}
expect(homeFor(['overview', 'live'])).toBe('/overview')
expect(homeFor(['*'])).toBe('/live')
expect(homeFor([])).toBe('/live')
expect(menuFor(MAINTENANCE).map((item) => item.key)).toEqual([
  'live',
  'alerts',
  'maintenance',
  'fuel',
  'reports',
  'master',
])
expect(menuFor(['*'])).toHaveLength(15)
expect(canAccess(['dispatch'], 'dispatch')).toBe(true)
expect(canAccess(['live'], 'settings')).toBe(false)
expect(menuForPath('/live/abc')?.key).toBe('live')
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/lib/nav.test.ts`
Expected: FAIL, `lib/nav.ts` belum ada.

- [ ] **Step 3: Implementasi nav dan shell**

- Dependency: `fnm exec --using=26.12.1 pnpm --dir apps/web add sonner@2.0.8`.
- `nav.ts`: port `perspective-fms/apps/web/src/lib/nav.ts:1-193`. Fungsi menerima `access` dari `/api/auth/me` (bukan `RoleAccess` + role); label dari `localized(...)` jadi `labelKey`/`shortKey` dengan kunci yang dibangun tugas 2 (cari nilai "Peta Live" dan seterusnya di `messages/id.json > nav`); `ROLE_LABEL` jadi `ROLE_LABEL_KEYS`.
- Salin file lama ke path baru, lalu `fnm exec --using=26.12.1 node tools/i18n-codemod.mjs rewrite --ns <namespace> <file>` dan rapikan sesuai laporannya: `rail.tsx` dari `components/shell/rail.tsx:1-163` (ns `shell`, label menu lewat `tNav = useTranslations("nav")`); `topbar.tsx` dari `components/shell/topbar.tsx:99-206` tanpa cuaca, suara, bel alert (P5) dan tanpa `ShiftClock`/status koneksi (tugas 12, lewat slot `status`); `user-menu.tsx` dari `topbar.tsx:179-202` (nama, role lewat `tNav(ROLE_LABEL_KEYS[role])`, item Keluar memanggil `logout()`); `page-header.tsx` dari `components/shell/page-header.tsx:1-32`; `states.tsx` dari `components/states/states.tsx:1-86` (ns `states`); `logo.tsx` dari `components/brand/logo.tsx:1-31` (teks "Perspective" jadi `t("name")` ns `brand`); `providers.tsx` dari `components/providers.tsx:10-67` tanpa QueryClient dan tanpa `setActiveLocale` (mode capture dan `Toaster` tetap).
- `theme-toggle.tsx`: tombol ikon `Sun`/`Moon`, `aria-label` `t("themeLight")`/`t("themeDark")`, memanggil `setTheme`.
- `control-shell.tsx`: tata letak `perspective-fms/apps/web/src/app/(app)/layout.tsx:22-40` (top bar, rail `menuFor(session.access)`, `<main id="main">`).
- Kunci baru (id / en): `brand.name` "Perspective" / "Perspective"; `shell.themeLight` "Ganti ke tema terang" / "Switch to light theme"; `shell.themeDark` "Ganti ke tema gelap" / "Switch to dark theme".
- `test-only/shell/page.tsx`: 404 di luar `APP_ENV=test`; baca `?role=` (default `dispatcher`), render `ControlShell` dengan `fixtures.ts` (nama dan `access` per role disalin dari `perspective-fms/data/master/users.json:3-81`, khusus tes) dan `PageHeader` + `EmptyState` contoh di `main`.
- `e2e/shell.spec.ts` (tiap tes mulai dengan `page.setViewportSize({ width: 1600, height: 960 })` supaya project desktop dan mobile sama): (1) `?role=maintenance` punya 6 link rail (label dari `TEXT.nav` untuk live, alerts, maintenance, fuel, reports, master) dan tidak ada link `/dispatch`; (2) `?role=admin` punya 15 link; (3) tombol tema membuat `html[data-theme=light]` dan bertahan setelah reload; (4) tombol `EN`, reload, `html[lang=en]` dan link pertama = padanan "Peta Live" di `en.json > nav`; (5) axe tanpa pelanggaran (pola `e2e/home.spec.ts:20-25`).

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/lib/nav.test.ts`, `fnm exec --using=26.12.1 make check`, lalu `fnm exec --using=26.12.1 make e2e`
Expected: PASS, exit 0, `shell.spec.ts` lulus.

- [ ] **Step 5: Cek browser**

Dev server dengan `APP_ENV=test` (tugas 7 langkah 7). Buka `http://localhost:3000/test-only/shell?role=dispatcher` di 1920x1080 lalu 1280x800.
Expected: rail lebar otomatis di >= 1600 px dan sempit di 1280 px, tombol Ciutkan/Lebarkan menyimpan `fms.rail` di localStorage, tooltip label di rail sempit, user menu menampilkan nama + role, ganti tema langsung tanpa reload. Bandingkan dengan screenshot shell repo lama (kalau demo lama jalan di 3200, jalankan dev ini di 3002).

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/lib/nav.ts apps/web/src/lib/nav.test.ts apps/web/src/lib/auth apps/web/src/components/shell apps/web/src/components/states apps/web/src/components/brand apps/web/src/components/providers.tsx apps/web/src/app/layout.tsx apps/web/src/app/test-only/shell apps/web/messages apps/web/package.json pnpm-lock.yaml e2e/shell.spec.ts
git commit -m "feat(web): add the control room shell with role menus, theme and language toggles"
```

### Task 9: Salinan fungsi domain murni dari `be-fms` (D19)

Tugas terakhir sebelum S1. Butuh `packages/domain` hasil P1 `be-fms`, bukan kontrak.

**Files:**
- Create: `apps/web/src/lib/domain/*.ts` (file `be-fms` yang mendefinisikan `shiftAt`, `shiftProgress`, `fleetFigures`, `classifyMatchFactor`, file relatif yang diimpornya, dan `.test.ts`-nya), `tools/check-vendored-domain.mjs`
- Modify: `project.mk` (target `check-vendored-domain`, `check: check-vendored-domain`, `BE_REPO ?= ../be-fms`), `apps/web/package.json` (`@date-fns/tz`), `README.md`, `docs/DOCS-MAP.md` (baris `project.mk` ke `README.md`)
- Test: `tools/check-vendored-domain.test.ts` (+ tes domain yang ikut disalin)

**Interfaces:**
- Consumes: `/Users/nexiomacbookpro/Desktop/Tools/Perspective/be-fms/packages/domain/src/` (P1).
- Produces: nama dan signature sama persis dengan `be-fms` (`shiftAt`, `shiftProgress`, `fleetFigures`, `classifyMatchFactor`, tipe yang diekspor file itu); format salinan: baris 1 `// copied from be-fms packages/domain at <sha pendek>`, baris 2 kosong, lalu isi file `be-fms` persis; `node tools/check-vendored-domain.mjs [--write] [--be <path>]`: tanpa folder `be-fms` mencetak "skipped" dan exit 0 (CI); isi beda, sha bukan commit terakhir file itu, file hilang di `be-fms`, atau impor ke luar `lib/domain` selain paket di `apps/web/package.json` exit 1; `--write` menyalin ulang dan memperbarui sha; `make check-vendored-domain`.

- [ ] **Step 0: Cek prasyarat**

Run: `git -C /Users/nexiomacbookpro/Desktop/Tools/Perspective/be-fms log -1 --format=%h -- packages/domain/src`
Expected: satu sha. Kalau kosong, P1 belum commit domain: tulis "tugas 9 menunggu P1 be-fms" di `docs/PROGRESS.md`, lanjut tugas 10 kalau S1 sudah ada, kalau belum berhenti (master plan 8.3).

- [ ] **Step 1: Tulis tes yang gagal**

Folder `be-fms` dan `fe-fms` tiruan dibuat di `mkdtemp`; sha git disuntik lewat fungsi (tes tidak memanggil git):

```ts
it("passes when every copy equals be-fms after the header", ...);
it("fails on a changed body, a stale sha, or a file missing in be-fms", ...);
it("fails on an import that leaves lib/domain and is not a web dependency", ...); // "@be-fms/site-data"
it("skips without the be-fms folder", ...);
it("--write copies the file and sets the header sha", ...);
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run tools/check-vendored-domain.test.ts`
Expected: FAIL, tool belum ada.

- [ ] **Step 3: Implementasi tool dan salinan**

Tool: file di `lib/domain/` dipetakan per nama ke `<be>/packages/domain/src/<nama>`; sha lewat `execFileSync("git", ["-C", be, "log", "-1", "--format=%h", "--", <path>])`. Cari file sumber dengan Grep `export function (shiftAt|shiftProgress|fleetFigures|classifyMatchFactor)` di `be-fms/packages/domain/src`, buat file kosong bernama sama di `apps/web/src/lib/domain/` untuk tiap file sumber + file relatif yang diimpornya + `.test.ts`-nya, lalu `fnm exec --using=26.12.1 node tools/check-vendored-domain.mjs --write`. `@date-fns/tz`: `fnm exec --using=26.12.1 pnpm --dir apps/web add @date-fns/tz@<versi be-fms>`. Kalau file `be-fms` mengimpor `@be-fms/*`, jangan diubah: tulis di TODO "Needs from be-fms: file domain yang disalin web bebas impor workspace" dan tandai tugas ini `BLOCKED`.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run tools/check-vendored-domain.test.ts apps/web/src/lib/domain`, `fnm exec --using=26.12.1 make check-vendored-domain`, lalu `fnm exec --using=26.12.1 make check`
Expected: PASS (tes domain `be-fms`, termasuk batas shift WITA, lulus di web), `check-vendored-domain: ok (<n> files)`, exit 0.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/domain tools/check-vendored-domain.mjs tools/check-vendored-domain.test.ts project.mk apps/web/package.json pnpm-lock.yaml README.md docs/DOCS-MAP.md
git commit -m "feat(web): vendor the pure be-fms domain functions with a drift check"
```

### Task 10: Kontrak `be-fms`, client bertipe, pesan error, TanStack Query (D8)

Mulai cuma setelah S1.

**Files:**
- Create: `tools/contract-sync.mjs`, `contract/openapi.json`, `contract/VERSION`, `contract/error-codes.json` (dua terakhir hasil tool)
- Create: `apps/web/src/lib/api/schema.gen.ts` (hasil openapi-typescript), `apps/web/src/lib/api/{client.ts,server-client.ts,request-id.ts,result.ts,error-message.ts,use-error-message.ts,query-client.ts,types.ts}`
- Modify: `project.mk`, `package.json` (root), `apps/web/package.json`, `pnpm-lock.yaml`, `apps/web/src/components/providers.tsx` (`QueryClientProvider`), `apps/web/messages/id.json`, `apps/web/messages/en.json` (`errors.NETWORK` + kode BE), `README.md`, `docs/DOCS-MAP.md` (baris `contract/**` ke `README.md`)
- Test: `tools/contract-sync.test.ts`, `apps/web/src/lib/api/{request-id,result,error-message,query-client}.test.ts`

**Interfaces:**
- Consumes: baris S1 di `be-fms/docs/CONTRACT-LOG.md`; `../be-fms/packages/contracts/openapi.json`; `PROJECT_ERROR_CODES` dari `../be-fms/packages/core/src/errors/project-codes.ts`; `backendBaseUrl()` (tugas 6).
- Produces: `make contract-sync` (`node tools/contract-sync.mjs --be $(BE_REPO)` lalu `contract-types`); `make contract-types` (`pnpm exec openapi-typescript contract/openapi.json --output apps/web/src/lib/api/schema.gen.ts` lalu `pnpm exec prettier --write` file itu, sama dengan `be-fms/make/api.mk:24-25`); `make contract-check` (`contract-types` lalu `git diff --exit-code` dan cek file tak ter-track untuk `schema.gen.ts` dan `contract/`, pola `be-fms/make/api.mk:27-29`) dan `check: contract-check`; `contract/VERSION` = `<sha pendek commit be-fms terakhir yang mengubah openapi.json> <YYYY-MM-DD>`; `contract/error-codes.json` = `{ "<CODE>": <status> }` terurut.
- Produces (master plan 6.2): `apiClient(): Client<paths>` (`createClient<paths>({ baseUrl: "" })` sekali per modul + middleware `onRequest` yang mengisi `x-request-id` dari `newRequestId()`); `serverApiClient(): Promise<Client<paths>>` (`import "server-only"`, `baseUrl: backendBaseUrl()`, header `cookie`, `x-forwarded-for`, `x-forwarded-host`, `x-forwarded-proto` dari request masuk dan `x-request-id` (`requestIdFrom`), `fetch` lewat `createHttpClient({ timeoutMs: 10_000, retries: 1, clock: systemClock })` dari core, PROD-3); `errorMessageKey(code: unknown): string` (`errors.<code>` kalau cocok `/^[A-Z][A-Z0-9_]*$/`, selain itu `errors.generic`).
- Produces: `newRequestId(source: Pick<Crypto, "getRandomValues"> = crypto): string` (UUID v4, tanpa `crypto.randomUUID`); `class ApiError extends Error { readonly status: number; readonly code: string; readonly requestId: string | undefined }`; `unwrap<T>(call: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T>` (gagal jaringan jadi `ApiError(0, "NETWORK")`); `useErrorMessage(): (error: unknown) => string` (`t.has(key)`, jatuh ke `errors.generic`); `createQueryClient(options?: { onUnauthenticated?: () => void }): QueryClient` (`staleTime` 15000, `refetchOnWindowFocus: false`, retry dari `perspective-fms/apps/web/src/components/providers.tsx:41`: `ApiError` 1 sampai 499 tidak di-retry, lainnya maksimal 2); tipe turunan di `types.ts` lewat indexed access dari `paths` dan `Extract<..., { type: "..." }>`: `Me`, `LoginOptions`, `UiEvent`, `StreamSnapshot`, `UnitLive`, `UnitLite`, `KpiShift`, `AlertLite`, `ClockEvent`.

- [ ] **Step 0: Cek S1**

Read `/Users/nexiomacbookpro/Desktop/Tools/Perspective/be-fms/docs/CONTRACT-LOG.md`.
Expected: ada baris `<tanggal> <commit> packages/contracts/openapi.json`. Kalau belum, tulis status di `docs/PROGRESS.md` dan berhenti.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// tools/contract-sync.test.ts (be-fms tiruan di mkdtemp, sha dan tanggal disuntik)
it("copies openapi.json, writes VERSION and the sorted error codes", ...); // VERSION "abc1234 2026-11-05\n"; {"INVALID_CREDENTIALS":401,"TOO_MANY_ATTEMPTS":429}
it("refuses when openapi.json has uncommitted changes in be-fms", ...);

// request-id.test.ts
const noRandomUuid = { getRandomValues: <T extends ArrayBufferView>(array: T) => webcrypto.getRandomValues(array) };
expect(newRequestId(noRandomUuid)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

// result.test.ts
it("returns data", ...);
it("throws ApiError with status, code and requestId from the error envelope", ...);
it("turns a network failure into ApiError 0 NETWORK", ...);

// error-message.test.ts
expect(errorMessageKey("INVALID_CREDENTIALS")).toBe("errors.INVALID_CREDENTIALS");
expect(errorMessageKey("NETWORK")).toBe("errors.NETWORK");
expect(errorMessageKey("x y")).toBe("errors.generic");
expect(errorMessageKey(undefined)).toBe("errors.generic");
it("every code in contract/error-codes.json and NETWORK has a message in both locales", ...);

// query-client.test.ts
it("does not retry a 4xx ApiError and retries a 503 or a network error twice", ...); // panggil getDefaultOptions().queries.retry
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run tools/contract-sync.test.ts apps/web/src/lib/api`
Expected: FAIL, modul belum ada.

- [ ] **Step 3: Implementasi kontrak dan client**

- Dependency: `fnm exec --using=26.12.1 pnpm add -D -w openapi-typescript@7.13.0`, lalu `fnm exec --using=26.12.1 pnpm --dir apps/web add openapi-fetch@0.17.0 @tanstack/react-query@5.105.0`.
- `contract-sync.mjs`: salin openapi.json, tulis VERSION dari `git -C <be> log -1 --format=%h -- packages/contracts/openapi.json`, impor `project-codes.ts` `be-fms` lewat `pathToFileURL` (Node 26 type stripping), tolak kalau `git -C <be> status --porcelain -- packages/contracts/openapi.json` tidak kosong.
- Run: `fnm exec --using=26.12.1 make contract-sync`. Expected: `contract/*` dan `schema.gen.ts` terbentuk.
- Pesan kode BE di dua locale: teks dari `perspective-fms/apps/web/src/lib/i18n/en.ts:809-944` yang artinya sama (`INVALID_CREDENTIALS` = baris 830-831, `TOO_MANY_ATTEMPTS` = 828-829, `INVALID_PIN` = 938-939, `TABLET_LOGIN_REQUIRED` = 935-936, `NO_ROUTE` = 926-927); kode tanpa padanan: tulis apa + kenapa + cara (06-design-system bagian 9). `errors.NETWORK` = `en.ts:763-764`.
- `types.ts`: kalau gagal compile karena path atau field yang dibutuhkan tidak ada di kontrak, jangan diakali: tulis di TODO "Needs from be-fms" dan tandai `BLOCKED`.
- `providers.tsx`: `QueryClientProvider` dengan `useState(() => createQueryClient())`.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run tools/contract-sync.test.ts apps/web/src/lib/api`, `fnm exec --using=26.12.1 make contract-check`, lalu `fnm exec --using=26.12.1 make check`
Expected: PASS, `contract-check` exit 0 (tipe tidak basi), `make check` exit 0.

- [ ] **Step 5: Commit**

```bash
git add tools/contract-sync.mjs tools/contract-sync.test.ts contract apps/web/src/lib/api apps/web/src/components/providers.tsx apps/web/messages project.mk package.json apps/web/package.json pnpm-lock.yaml README.md docs/DOCS-MAP.md
git commit -m "feat(web): type the api client from the be-fms contract"
```

### Task 11: Login, guard halaman, logout, session habis

**Files:**
- Create: `apps/web/src/lib/auth/{cookies.ts,gate.ts,login-url.ts,page-decision.ts,session.ts,probe.ts}`
- Modify: `apps/web/src/proxy.ts` (cek cookie + header `x-next-path`)
- Create: `apps/web/src/app/login/{page.tsx,login-form.tsx,quick-login.tsx}`
- Create: `apps/web/src/app/(control)/{layout.tsx,loading.tsx,error.tsx}`, `apps/web/src/app/(control)/live/page.tsx`, `apps/web/src/components/live/live-map.tsx`
- Modify: `apps/web/src/app/page.tsx` (redirect), `apps/web/src/app/layout.tsx` (`generateMetadata` judul), `apps/web/src/lib/auth/logout.ts` (panggil API), `apps/web/src/components/providers.tsx` (`onUnauthenticated`), `apps/web/messages/id.json`, `apps/web/messages/en.json` (hapus `home`; `meta.title` = "Perspective FMS"; tambah `meta.titleTemplate` = "%s | Perspective FMS", `login.username` = "Username", `login.password` = "Password" di dua locale)
- Modify: `e2e/home.spec.ts`, `e2e/security.spec.ts`, `e2e/errors.spec.ts`, `e2e/language.spec.ts` (`/` sekarang ke `/login`; `TEXT.home` hilang, jadi `tsc -p e2e` wajib ikut diperbaiki)
- Create: `e2e/login.spec.ts`
- Test: `apps/web/src/lib/auth/{gate,login-url,page-decision}.test.ts`, `apps/web/src/lib/api/query-client.test.ts` (tambah kasus 401)

**Interfaces:**
- Consumes: `Me`, `LoginOptions`, `apiClient`, `serverApiClient`, `unwrap`, `ApiError`, `useErrorMessage`, `createQueryClient` (tugas 10); `safeNextPath`, `homeFor`, `canAccess`, `MENU`, `type MenuKey`, `ControlShell`, `type ShellSession`, `LanguageSwitch`, `BaseMap` (tugas 3, 7, 8).
- Produces: `SESSION_COOKIE = "fms_session"`, `TABLET_COOKIE = "fms_tablet"`, `NEXT_PATH_HEADER = "x-next-path"`; `gateRequest(input: { pathname: string; search: string; hasSession: boolean }): { redirect: string } | null` (publik beserta subpath: `/login`, `/tablet`, `/health`, `/client-errors`, `/test-only`, `/manifest.webmanifest`, `/icon.svg`, `/favicon.ico`; tanpa cookie: `/` jadi `/login`, lainnya `loginUrl(path + query)`); `loginUrl(path: string | null): string` (`/login?next=<encodeURIComponent(safeNextPath)>` atau `/login`); `pageDecision(session: ShellSession | null, key: MenuKey, path: string): { redirect: string } | null`; `getSession(): Promise<ShellSession | null>` (React `cache`, `GET /api/auth/me`, 401 jadi `null`, error lain dilempar); `currentPath(): Promise<string>` (dari `x-next-path`); `requirePage(key: MenuKey): Promise<ShellSession>` (memakai `pageDecision` + `redirect`; dipanggil di awal tiap `page.tsx` kontrol P5/P7 karena layout tidak dirender ulang saat navigasi klien); `getLoginOptions(): Promise<LoginOptions | null>` (gagal apa pun jadi `null`); `probeControlSession(): Promise<boolean>` (`fetch("/api/auth/me")`, false cuma untuk 401); `LiveMap()` (klien, `BaseMap` dengan tema aktif).

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// gate.test.ts
expect(gateRequest({ pathname: "/live", search: "", hasSession: false })).toEqual({ redirect: "/login?next=%2Flive" });
expect(gateRequest({ pathname: "/alerts", search: "?id=3", hasSession: false })).toEqual({ redirect: "/login?next=%2Falerts%3Fid%3D3" });
expect(gateRequest({ pathname: "/", search: "", hasSession: false })).toEqual({ redirect: "/login" });
expect(gateRequest({ pathname: "/live", search: "", hasSession: true })).toBeNull();
for (const pathname of ["/login", "/tablet", "/tablet/x", "/health", "/client-errors", "/test-only/shell"]) {
  expect(gateRequest({ pathname, search: "", hasSession: false })).toBeNull();
}
// login-url.test.ts
expect(loginUrl("/live")).toBe("/login?next=%2Flive");
expect(loginUrl("//evil.com")).toBe("/login");
expect(loginUrl("/")).toBe("/login");
expect(loginUrl(null)).toBe("/login");
// page-decision.test.ts
expect(pageDecision(null, "live", "/live")).toEqual({ redirect: "/login?next=%2Flive" });
expect(pageDecision(SAFETY, "settings", "/settings")).toEqual({ redirect: "/live" }); // access safety users.json:51-59
expect(pageDecision(ADMIN, "settings", "/settings")).toBeNull();
// query-client.test.ts
it("calls onUnauthenticated once for 401 errors from queries and mutations, never for 403 or 500", ...);
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/lib/auth apps/web/src/lib/api/query-client.test.ts`
Expected: FAIL, modul `lib/auth/*` baru belum ada dan `onUnauthenticated` belum dipanggil.

- [ ] **Step 3: Implementasi login dan guard**

- `proxy.ts`: halaman yang kena matcher dicek `gateRequest` (`request.cookies.has(SESSION_COOKIE)`); lolos: set request header `x-next-path` = path + query lalu header keamanan seperti sekarang. Cek role tidak di sini (middleware tidak bisa membaca session DB).
- `app/page.tsx`: `const session = await getSession(); redirect(session ? homeFor(session.access) : "/login")`.
- `app/login/page.tsx`: port `perspective-fms/apps/web/src/app/login/page.tsx:16-69`. Session valid: `redirect(safeNextPath(next) ?? homeFor(session.access))`; error saat cek session dianggap tanpa session. Panel kiri (basemap `/map/basemap-dark.webp`, nama site, region) dan `quick-login.tsx` cuma kalau `getLoginOptions()` tidak `null`. Teks `/tablet` jadi konstanta `TABLET_PATH` (bukan JSXText). `LanguageSwitch` tetap. `searchParams` diketik manual seperti `app/test-only/throw/page.tsx:7`. `generateMetadata` = `{ title: t("login") }` dari namespace `meta`.
- `login-form.tsx`: port `perspective-fms/apps/web/src/app/login/login-form.tsx:15-110` lalu `rewrite --ns login`. `apiClient().POST("/api/auth/login", { body })` lewat `unwrap`; sukses `router.replace(safeNextPath(next) ?? "/")` lalu `router.refresh()` (home dihitung server dari `access`; `redirectTo` lama tidak dipakai); gagal tampilkan `useErrorMessage()(error)`; label pakai `t("username")`, `t("password")`.
- Root `layout.tsx`: `generateMetadata` = `{ title: { default: t("title"), template: t("titleTemplate") } }`.
- `(control)/layout.tsx`: `getSession()` null jadi `redirect(loginUrl(await currentPath()))`; render `<ControlShell session={session}>`. `loading.tsx` port `perspective-fms/apps/web/src/app/(app)/loading.tsx:4-11`. `error.tsx` pola `app/error.tsx` template (`ReportedError` + `ErrorState` generik + digest, tanpa pesan error asli, PROD-1).
- `(control)/live/page.tsx`: `await requirePage("live")`, render `<LiveMap />` penuh. Halaman sementara supaya home dispatcher, safety, admin ada; P5 menggantinya dengan Peta Live.
- `logout.ts`: `apiClient().POST("/api/auth/logout")`, apa pun hasilnya lalu `window.location.assign("/login")` (navigasi penuh menutup SSE dan membuang cache).
- `providers.tsx`: `createQueryClient({ onUnauthenticated: () => window.location.assign(loginUrl(location.pathname + location.search)) })`.
- E2E template: `home.spec.ts` membuka `/`, mengharapkan URL `/login`, judul `TEXT.meta.titleTemplate` dengan `%s` diganti `TEXT.meta.login`, heading login; `security.spec.ts` memakai `/login`; `errors.spec.ts` bagian "test route is absent outside the test env" memakai `${outsideTestURL}/login` dan heading login; `language.spec.ts` memakai `/login`.
- `e2e/login.spec.ts` (tanpa `be-fms`, `BE_API_URL` port 9): (1) `/live` jadi `/login?next=%2Flive`; (2) isi username/password lalu Masuk: alert berisi `TEXT.errors.UNAVAILABLE` (`test.use({ allowedConsoleErrors: /status of 502/ })`); (3) panel masuk cepat tidak tampil saat `login-options` gagal.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/lib/auth apps/web/src/lib/api`, `fnm exec --using=26.12.1 make check`, lalu `fnm exec --using=26.12.1 make e2e`
Expected: PASS, exit 0, semua spec lulus.

- [ ] **Step 5: Siapkan be-fms lokal**

Kalau `be-fms` belum jalan, jalankan api + worker + simulator di background dengan perintah dari `/Users/nexiomacbookpro/Desktop/Tools/Perspective/be-fms/README.md` (bagian dev lokal) lewat `fnm exec --using=26.12.1`. Catat `APP_PUBLIC_ORIGIN` dari `../be-fms/.env.example`; buka web di origin itu (biasanya `http://localhost:3000`). Run (background): `fnm exec --using=26.12.1 make web-dev WEB_PORT=3000`.

- [ ] **Step 6: Cek browser melawan be-fms**

Expected, berurutan: (1) `/` jadi `/login`, panel site + masuk cepat tampil; (2) password salah: pesan `errors.INVALID_CREDENTIALS` Indonesia, EN setelah ganti bahasa; (3) masuk cepat `dispatcher`: `/live` dengan rail sesuai role dan peta dasar; (4) `context.clearCookies({ name: "fms_session" })` lalu reload: `/login?next=%2Flive`, login lagi kembali ke `/live`; (5) cookie `fms_session=bogus` lalu reload `/live`: `/login?next=%2Flive` (jalur session kedaluwarsa); (6) Keluar: `/login`, lalu buka `/live`: dialihkan ke login lagi.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/lib/auth apps/web/src/lib/api/query-client.ts apps/web/src/lib/api/query-client.test.ts apps/web/src/proxy.ts apps/web/src/app/login "apps/web/src/app/(control)" apps/web/src/app/page.tsx apps/web/src/app/layout.tsx apps/web/src/components/live apps/web/src/components/providers.tsx apps/web/messages e2e
git commit -m "feat(web): add login, page guards, logout and expired session handling"
```

### Task 12: Store live dan klien SSE, tersambung ke `be-fms` lokal

**Files:**
- Create: `apps/web/src/lib/time/browser-clock.ts`
- Create: `apps/web/src/lib/live/{live.constants.ts,tracks.ts,store.ts,site-time.ts,handle-event.ts,sse.ts,use-live-event.ts,live-connector.tsx}`
- Create: `apps/web/src/components/shell/shift-clock.tsx`, `apps/web/src/components/shell/connection-status.tsx`, `apps/web/src/components/live/live-summary.tsx`
- Modify: `apps/web/src/app/(control)/layout.tsx` (pasang `LiveConnector`, isi slot `status`), `apps/web/src/app/(control)/live/page.tsx` (tambah `LiveSummary`), `apps/web/package.json` (`zustand`)
- Test: `apps/web/src/lib/live/{tracks,store,site-time,handle-event,sse,no-window-bus}.test.ts`

**Interfaces:**
- Consumes: `UiEvent`, `StreamSnapshot`, `UnitLive`, `UnitLite`, `KpiShift`, `AlertLite`, `ClockEvent` (tugas 10); `DataLocalizer`, `useLocalizeData` (tugas 4); `formatVolume`, `formatWita`, `TZ_LABEL` (tugas 5); `shiftAt`, `shiftProgress` (tugas 9); `probeControlSession`, `loginUrl` (tugas 11); `MessageRef` (tugas 3); `type Clock` (`import type` dari `@fe-fms/core`).
- Produces (master plan 6.2): `connectStream<S, E extends { type: string }>(path: string, handlers: StreamHandlers<S, E>, deps?: StreamDeps): () => void` dengan `type StreamStatus = "connecting" | "live" | "reconnecting" | "offline" | "unauthenticated"`, `interface StreamHandlers<S, E> { onSnapshot(snapshot: S): void; onEvent(event: E): void; onStatus(status: StreamStatus): void; checkSession(): Promise<boolean> }`, `interface StreamDeps { createSource(url: string): EventSourceLike; schedule(run: () => void, ms: number): () => void }` dengan `type EventSourceLike = Pick<EventSource, "close"> & { onopen: (() => void) | null; onmessage: ((message: { data: string }) => void) | null; onerror: (() => void) | null }` (default `new EventSource(url)` dan `setTimeout`/`clearTimeout`), `RECONNECT_BACKOFF_MS = [1000, 2000, 5000, 10_000]`, `OFFLINE_AFTER_FAILURES = 4`; `useLiveStore<T>(selector: (state: LiveState) => T): T` dan `useUnitsField<K extends keyof UnitState>(field: K): Record<string, UnitState[K]>` dengan `type UnitState = UnitLive | (UnitLite & Partial<UnitLive>)` (`store.ts:89` lama).
- Produces: `createLiveStore(): StoreApi<LiveState>`, `liveStore`; `LiveState` = field `perspective-fms/apps/web/src/lib/live/store.ts:22-45` + `units`, `version` (`store.ts:104-110`) + `lastEvent: { seq: number; event: UiEvent } | null`, dengan `setClock(clock, receivedAt: number)`, `applySnapshot(list, now)`, `applyLite(list, now)`, `pushEvent(event)`; `type ConnectionState = "connecting" | "live" | "reconnecting" | "offline"`; `type FeedItem` (`store.ts:9-20` dengan `title: MessageRef | string`, kunci relatif ke namespace `live`); `FEED_MAX = 80`, `ALERTS_MAX = 200`; `liveTracks`, `updateTrack(tracks, unit, now)`, `displayPos(tracks, id, now)`, `anyTrackMoving(tracks, now)`; `siteNow(state: Pick<LiveState, "clock" | "clockReceivedAt">, perfNow: number, fallback: Clock): Date`; `applyUiEvent(event: UiEvent, deps: { store: StoreApi<LiveState>; queryClient: Pick<QueryClient, "invalidateQueries">; localize: DataLocalizer; locale: Locale; now: number }): void`; `useLiveEvent<T extends UiEvent["type"]>(type: T, handler: (event: Extract<UiEvent, { type: T }>) => void): void` (pengganti `window` event `fms:*`, D20); `LiveConnector(): null`; `browserClock: Clock` (`new Date(performance.timeOrigin + performance.now())`, satu-satunya pembuat waktu di browser).

Pemetaan event (port `perspective-fms/apps/web/src/lib/live/connector.tsx:24-125`, tiap event lewat `localize.value()` dulu):
- `units` jadi `applyLite(data, now)`; `clock` jadi `setClock(data, now)`; `kpi` jadi `setKpi(data)`.
- `cycle` status `valid` jadi feed `{ key: <kunci '{0} selesai ritase ke-{1}'>, values: { p0: unitId, p1: rit } }` dengan detail `formatVolume(locale, payload, material === "COAL" ? "ton" : "BCM", 1)`; `zone` jadi feed masuk/keluar (`connector.tsx:61-77`).
- `alert` jadi `upsertAlert` + `openAlerts + 1` + feed (judul dan lokasi sudah diterjemahkan `localize`); `alert_updated` jadi `upsertAlert`.
- `message` jadi `invalidateQueries({ queryKey: ["conversations"] })` + `pushEvent` + feed kalau `senderKind === "operator"` dan bukan `kind: "read"`.
- `breakdown_updated` jadi invalidate `["breakdowns"]` + `pushEvent`; `order`, `order_updated`, `suggestion` jadi invalidate `["dispatch"]` + `pushEvent`.
- `site_changed` jadi invalidate `["geofences"]`, `["routes"]`, atau `["settings"]` sesuai `kind` (`connector.tsx:117-121`); tipe lain diabaikan.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// tracks.test.ts: port perspective-fms/apps/web/src/lib/live/store.test.ts:8-42 (3 kasus) dengan now eksplisit, tanpa spy performance
// store.test.ts: port store.test.ts:44-62 (objek unit dan state dipakai ulang kalau sama, cuma unit yang berubah diganti, version +1),
//   feed maksimal 80, alerts maksimal 200, applySnapshot mengosongkan tracks
// site-time.test.ts
const FALLBACK = { now: () => new Date("2026-11-05T00:00:00.000Z") };
const running = { simTime: "2026-11-05T02:00:00.000Z", speed: 10, paused: false };
expect(siteNow({ clock: null, clockReceivedAt: 0 }, 5000, FALLBACK).toISOString()).toBe("2026-11-05T00:00:00.000Z");
expect(siteNow({ clock: running, clockReceivedAt: 1000 }, 2000, FALLBACK).toISOString()).toBe("2026-11-05T02:00:10.000Z");
expect(siteNow({ clock: { ...running, paused: true }, clockReceivedAt: 1000 }, 9000, FALLBACK).toISOString()).toBe("2026-11-05T02:00:00.000Z");
// sse.test.ts (EventSource tiruan + schedule tiruan)
it("waits 1, 2, 5, 10, 10 seconds between failed attempts", ...); // status reconnecting 3 kali lalu offline
it("resets the backoff after a successful open", ...); // status live, kegagalan berikutnya menunggu 1000
it("stops and reports unauthenticated when the session check fails", ...); // tidak ada jadwal ulang
it("sends the snapshot frame to onSnapshot and other frames to onEvent, skipping bad frames", ...); // "not json" dan {} dilewati
it("stop closes the source and cancels the pending reconnect", ...);
// handle-event.test.ts: satu kasus per baris pemetaan di atas (store vanilla + queryClient tiruan)
// no-window-bus.test.ts
expect(filesMatching(/new CustomEvent\(\s*["']fms:|__fmsMap/, SRC)).toEqual([]);
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/lib/live`
Expected: FAIL, modul belum ada.

- [ ] **Step 3: Implementasi store dan SSE**

- Dependency: `fnm exec --using=26.12.1 pnpm --dir apps/web add zustand@5.0.16`.
- `tracks.ts`: port `store.ts:87-166` (lompatan > 0,003 derajat langsung pindah, heading tetap saat `spd < 2`, durasi 1050 sampai 2500 ms dari jeda nyata); angka jadi konstanta di `live.constants.ts`.
- `store.ts`: `createStore` dari `zustand/vanilla`; `useLiveStore` = `useStore(liveStore, selector)`; `useUnitsField` port `store.ts:204-219` dengan `useShallow`; `applyLite` memakai ulang objek unit yang sama (`store.ts:180-202`).
- `sse.ts`: tiap `onerror` menutup source (backoff diatur sendiri, bukan retry bawaan EventSource), lalu `checkSession()`: false jadi `unauthenticated` dan berhenti; lainnya hitung gagal, status `reconnecting` atau `offline` (mulai kegagalan ke-4), jadwal ulang `RECONNECT_BACKOFF_MS[min(gagal - 1, 3)]`; `onopen` reset hitungan dan status `live`; frame `type: "snapshot"` ke `onSnapshot(frame.data)`, frame lain dengan `type` string ke `onEvent`, sisanya dilewati (sama dengan `connector.tsx:135-141`). Tiap koneksi baru dapat snapshot dari `be-fms`, jadi unit dan KPI selalu diganti saat nyambung lagi.
- `live-connector.tsx`: `connectStream<StreamSnapshot, UiEvent>("/api/stream", ...)` dengan `onSnapshot` jadi `applySnapshot(localize.value(snapshot.units), performance.now())` + `setKpi`, `onEvent` jadi `applyUiEvent`, `onStatus` `unauthenticated` jadi `window.location.assign(loginUrl(location.pathname + location.search))`, lainnya `setConnection`, `checkSession: probeControlSession`.
- `shift-clock.tsx`: port `perspective-fms/apps/web/src/components/shell/topbar.tsx:59-97` (ticker 1 detik, `siteNow(liveStore.getState(), performance.now(), browserClock)`, `shiftAt` + `shiftProgress`, nama shift lewat `localize.text(shift.name)`, `formatWita` + `TZ_LABEL`, angka `tabular`). `connection-status.tsx`: port `topbar.tsx:48-57` dan `:139-145` (titik warna + label, `aria-live="polite"`).
- `live-summary.tsx`: panel melayang di atas `LiveMap` (`rounded-float shadow-float bg-surface-1 border-line`, tanpa `backdrop-blur`) berisi status koneksi, jumlah unit di store, jam site; P5 menggantinya.

- [ ] **Step 4: Jalankan, pastikan lulus**

Run: `fnm exec --using=26.12.1 pnpm exec vitest run apps/web/src/lib/live` lalu `fnm exec --using=26.12.1 make check`
Expected: PASS, exit 0.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/time apps/web/src/lib/live apps/web/src/components/shell/shift-clock.tsx apps/web/src/components/shell/connection-status.tsx apps/web/src/components/live/live-summary.tsx "apps/web/src/app/(control)" apps/web/package.json pnpm-lock.yaml
git commit -m "feat(web): add the live store and the SSE client with backoff and snapshots"
```

- [ ] **Step 6: Cek SSE lewat proxy dengan curl**

`be-fms` dan web dev jalan seperti tugas 11 langkah 5. Satu perintah per langkah (ganti origin kalau `APP_PUBLIC_ORIGIN` berbeda):

1. `curl -s -c e2e/.output/cookies.txt -H "Origin: http://localhost:3000" -H "Content-Type: application/json" -d '{"username":"dispatcher","password":"demo1234"}' -o /dev/null -w "%{http_code}" http://localhost:3000/api/auth/login`
   Expected: `200`.
2. `curl -sN -b e2e/.output/cookies.txt -H "Accept: text/event-stream" -H "Accept-Encoding: gzip, br" -D - --max-time 4 http://localhost:3000/api/stream`
   Expected: header `content-type: text/event-stream`, `cache-control` berisi `no-transform`, tidak ada `content-encoding`; baris data pertama `data: {"type":"snapshot"`, lalu `data: {"type":"units"` muncul bertahap sekitar tiap detik (bukan sekaligus di akhir); exit 28 (batas waktu) normal.
3. `curl -sI http://localhost:3000/api/health`
   Expected: `strict-transport-security` bernilai milik `be-fms` (helmet), bukan `max-age=63072000` (middleware web tidak jalan di `/api`).

- [ ] **Step 7: Cek browser melawan be-fms**

Expected, berurutan: (1) login dispatcher, `/live`: status "Live", jam site berjalan sesuai kecepatan simulasi, jumlah unit 38, nama shift; (2) hentikan proses api `be-fms` (yang dijalankan sesi ini di langkah 5 tugas 11; kalau prosesnya milik Abel, minta Abel): status "Menyambung ulang" lalu "Terputus" setelah gagal ke-4; nyalakan lagi: "Live" dalam <= 10 detik setelah api siap dan jumlah unit terisi lagi dari snapshot; (3) logout di tab lain: tab ini pindah ke `/login?next=%2Flive` setelah `be-fms` menutup stream dan percobaan berikutnya (<= 10 detik); (4) EN lalu reload: status dan nama shift Inggris ("Day Shift" atau "Night Shift"); (5) HP di WiFi yang sama: alamat dari `ipconfig getifaddr en0`, buka `http://<IP>:3000/login`, login dispatcher berhasil dan `/live` berstatus "Live". Kalau login dari IP LAN ditolak karena Origin, catat di TODO "Needs from be-fms" butir 5 dan lapor di PROGRESS.

### Task 13: Gerbang P4, docs, merge

**Files:**
- Modify: `docs/PROGRESS.md`, `docs/TODO.md`, `README.md`, `CLAUDE.md` (bagian proyek FMS), `docs/DOCS-MAP.md`, kotak centang file ini

- [ ] **Step 1: Gerbang otomatis**

Run: `fnm exec --using=26.12.1 make check` lalu `fnm exec --using=26.12.1 make e2e`
Expected: dua-duanya exit 0; `make check` termasuk `contract-check`, `check-vendored-domain`, `web-build`; e2e lulus desktop dan mobile (template, `language`, `api-proxy`, `map`, `shell`, `login`).

- [ ] **Step 2: Gerbang melawan be-fms (master plan 8.2)**

Ulangi tugas 12 langkah 6 dan langkah 7 butir 1 sampai 4. Tulis hasil tiap butir (lulus/gagal, waktu reconnect, jumlah unit) di `docs/PROGRESS.md`. Butir yang tidak bisa dijalankan sesi ini (restart api milik Abel, HP di LAN) masuk bagian "Needed from you".

- [ ] **Step 3: Docs**

- `README.md` (bagian proyek): teks dan bahasa (aturan kunci, `i18n-codemod build|rewrite`, `NEXT_LOCALE`), `BE_API_URL` dan proxy `/api`, aset peta (`tools/sync-map-assets.mjs`), kontrak (`make contract-sync`, `make contract-check`), `make check-vendored-domain`, port lokal.
- `CLAUDE.md` bagian FMS: satu `t` per namespace per file, `MessageRef` di helper, `useFormat`, `useLocalizeData`, `requirePage(key)` di awal tiap halaman kontrol, tanpa bus `window`, aturan peta (`createFrameLoop`, `createSourceWriter`, tanpa `backdrop-blur`), kontrak tidak ditebak.
- `docs/DOCS-MAP.md`: baris `tools/**`, `contract/**`, `project.mk` (kalau belum dari tugas 2, 9, 10).
- `docs/TODO.md`: "Needs from be-fms" yang masih terbuka, "Move to template" (Dockerfile `public`), utang D18.
- Jalankan agen `docs-sync` (ada di `.claude/agents/`) dengan daftar file yang berubah sejak `dev`; perbaiki semua temuannya.

- [ ] **Step 4: PROGRESS**

Entri format template (`docs/PROGRESS.md:5-30`): Result, Tests (perintah persis + hasil), Needed from you, Next (P5), Decisions (asumsi di bawah yang berlaku).

- [ ] **Step 5: Commit + merge**

```bash
git add docs README.md CLAUDE.md
git commit -m "docs: record the p4 web foundation"
git checkout dev
git merge --no-ff feat/p4-fe-foundation -m "chore: merge p4 fe foundation"
```

- [ ] **Step 6: Laporan ke Abel**

Format 4 bagian (Hasil, Tes, Butuh dari lu, Next), Bahasa Indonesia santai, tanpa em dash.

## Interface baru untuk master plan

Dibuat P4, dipakai P5, P7, P8 (tambahan tabel 6.2):

| Nama                                                                                                                                                                           | Tempat                                         | Bentuk                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------- | ------------------------------------------------------------------ |
| `formatNumber`, `formatVolume`, `formatRatio`, `formatKm`, `formatWita` (+ `formatPercent`, `formatSpeed`, `formatDistance`, `formatMinutes`, `formatDuration`, `useFormat()`) | `apps/web/src/lib/format/`                     | `locale` parameter pertama; `formatWita(locale, at, kind)`         |
| `createDataLocalizer`, `useLocalizeData()`, `getDataLocalizer()`, `dataKey(text)`                                                                                              | `apps/web/src/lib/i18n/`                       | `DataLocalizer { text(s); value(v) }`, data dari `messages > data` |
| `MessageRef`                                                                                                                                                                   | `apps/web/src/i18n/message-ref.ts`             | `{ key; values? }`, helper `.ts` tidak memanggil `t`               |
| `i18n-codemod rewrite --ns <ns> <file...>`                                                                                                                                     | `tools/i18n-codemod.mjs`                       | dipakai tiap port file UI lama                                     |
| `ShellSession`, `getSession()`, `requirePage(key)`, `loginUrl(path)`, `probeControlSession()`, `logout()`                                                                      | `apps/web/src/lib/auth/`                       | lihat tugas 8 dan 11                                               |
| `MENU`, `homeFor(access)`, `canAccess(access, key)`, `ROLES`, `type Role`                                                                                                      | `apps/web/src/lib/nav.ts`, `lib/auth/roles.ts` | `access` dari `/api/auth/me`                                       |
| `ControlShell`, `PageHeader`, `PageBody`, `EmptyState`, `ErrorState`, `Skeleton`, `LoadingRows`                                                                                | `apps/web/src/components/`                     | lihat tugas 8                                                      |
| `BaseMap`, `loadMapLibre()`, `buildBaseStyle()`, `createFrameLoop()`, `createSourceWriter()`, `fetchSiteMeta()`, `MAP_WORKER_URL`                                              | `apps/web/src/lib/map/`, `components/map/`     | lihat tugas 7                                                      |
| `ApiError`, `unwrap()`, `useErrorMessage()`, `createQueryClient()`, `newRequestId()`, tipe di `lib/api/types.ts`                                                               | `apps/web/src/lib/api/`                        | lihat tugas 10                                                     |
| `liveStore`, `useLiveEvent(type, handler)`, `applyUiEvent`, `siteNow`, `browserClock`                                                                                          | `apps/web/src/lib/live/`, `lib/time/`          | lihat tugas 12                                                     |
| `contract/error-codes.json`, `make contract-sync`, `make contract-types`, `make contract-check`, `make check-vendored-domain`                                                  | `fe-fms` root, `project.mk`                    | lihat tugas 9 dan 10                                               |
| `E2E_BE_API_URL`                                                                                                                                                               | `playwright.config.ts`                         | default `http://127.0.0.1:9`; P8 mengisi `http://127.0.0.1:4000`   |
| `app/(control)/live/page.tsx` sementara                                                                                                                                        | `fe-fms`                                       | P5 menggantinya dengan Peta Live                                   |

Permintaan ke `be-fms` (sudah ditulis tugas 1 langkah 0 di `fe-fms/docs/TODO.md`): bentuk `GET /api/auth/me` (`user`, `access`, `site.name`), `GET /api/auth/login-options` publik, `/api/stream` dengan frame snapshot pertama dan stream ditutup saat session berakhir, cek Origin yang menerima IP LAN, semua kode error FMS di `project-codes.ts`.

## Asumsi

1. Placeholder `{N}` jadi `{pN}`: next-intl butuh nama argumen ICU, dan kunci objek angka kena `no-magic-numbers`.
2. Tanpa namespace `common`: satu `t` per file membuat tes paritas template (`messages.test.ts:52-66`) memeriksa kunci dengan tepat; teks kembar antar fitur boleh.
3. Kunci `data.text` = teks Indonesia dengan `%` dan `.` di-escape: next-intl menolak titik di kunci, dan pencocokan tetap persis seperti `EN_DATA`.
4. Ganti bahasa = reload penuh (perilaku lama), karena data API dan event live diterjemahkan saat masuk.
5. Cookie bahasa `NEXT_LOCALE` menggantikan `fms_lang`; cookie lama tidak dibaca (pengguna memilih ulang sekali).
6. Tema disimpan di cookie `fms_theme` dan dirender server (CSP nonce melarang skrip inline anti-kedip); control room default gelap; toggle ini baru (repo lama tidak punya).
7. Archivo lewat `next/font/google` sesuai 06-design-system bagian 3, jadi `next build` butuh internet.
8. Aset peta dan worker MapLibre di-commit di `apps/web/public/` (Docker dan CI tidak punya repo lama); `outputFileTracingIncludes` membawa `public/` ke standalone karena Dockerfile template tidak menyalinnya (TODO "move to template").
9. `/api/*`, `/map/*`, `/brand/*` keluar dari matcher middleware: body tidak ditahan, nonce tidak dihitung untuk aset; header keamanan respons API datang dari helmet `be-fms`.
10. `x-forwarded-for` diteruskan seperti diisi server Next; `be-fms` memakai `TRUST_PROXY=1` untuk satu reverse proxy, baik lewat web maupun langsung (P8 menulisnya di panduan server).
11. Cek role per halaman pindah dari middleware ke `requirePage()` di tiap `page.tsx`: middleware tidak bisa membaca session DB dan layout tidak dirender ulang saat navigasi klien.
12. Setelah login, home dihitung server dari `access` di `/api/auth/me`; `redirectTo` lama tidak dipakai.
13. `/live` sementara dibuat di P4 supaya home dispatcher, safety, admin ada; home manager (`/overview`) dan maintenance (`/maintenance`) masih 404 sampai P5/P7.
14. Kode error BE untuk web disalin ke `contract/error-codes.json`, bukan ke `PROJECT_ERROR_CODES` web (itu untuk error web sendiri).
15. Tanpa augmentasi `AppConfig` next-intl di P4: kunci dari konstanta itu dinamis; penjaganya tes paritas template + `messages-quality.test.ts`.
16. `formatVolume` = `fmtQty` lama (nama dari master plan 6.2), dipakai untuk semua angka + satuan.
17. Proxy memakai `fetch` langsung (timeout core memutus stream, retry core mengirim ulang POST); `serverApiClient()` memakai `createHttpClient` core.
18. Bagian top bar untuk alert, suara, dan cuaca pindah ke P5 (butuh store alert dan toast).
19. `crypto.randomUUID` tidak dipakai di browser karena tidak ada di `http://<IP LAN>`.
