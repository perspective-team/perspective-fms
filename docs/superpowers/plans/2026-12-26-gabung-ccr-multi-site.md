# Gabung `feat/ccr-24-des` dengan `feat/multi-site-users`

Dikerjakan 26 Des 2026 di `feat/ccr-multi-site` (`feat/report-24-des` + `feat/multi-site-users` `d20a7e92`): bagian
bentrok dan bagian tidak ketahuan git sudah beres, langkah 2 sampai 4 di bawah dicatat di `PROGRESS.md`.

Hasil cek 26 Des 2026 (baca kode dan `git merge-tree`, belum digabung dan belum dites). Dikerjakan sesudah
`feat/multi-site-users` final. Ulangi dulu, karena kedua branch masih bergerak:
`git merge-tree --write-tree --name-only feat/ccr-24-des feat/multi-site-users`.

## Bentrok di git (12 berkas)

- `apps/web/src/components/geofences/editor-view.tsx`: struktur CCR (`EditorView({ canSwitch })`) + logika cuma melihat
  dari multi-site. `const viewer = useReadOnly()`, `const pathname = useSitePathname()`,
  `const readOnly = viewer || !pathname.startsWith('/site/editor')`. Sakelar View / Editor view tampil kalau
  `canSwitch && !viewer`. Tautan "Buka Site Editor" dibuang.
- `apps/web/src/lib/i18n/en.ts`: pola "Pindahkan ..." dibetulkan di dua sisi, ambil salah satu. Hapus satu assertion
  yang kembar di `i18n.test.ts`.
- `apps/worker/src/sessions.test.ts`, `e2e/quick-search.spec.ts`: simpan tes dari dua sisi.
- `README.md`, `PROGRESS.md`, `docs/02`, `04`, `06`, `08`, `12`: gabung isi, pakai nama menu baru (Site Monitor, Fleet
  Update, Site Editor). Jumlah tes E2E di `docs/04` dihitung ulang dengan `playwright test --list`.
- `docs/internal/perspective-fms-ringkasan-tim.pdf`: buat ulang dengan `pnpm docs:pdf` sesudah HTML-nya memakai nama baru.

## Tidak ketahuan git, betulkan di commit gabungan yang sama

- [x] `infra/db/site-accounts.sql` baris 33 sampai 46: impor database lama menghapus menu `cutover` dari dispatcher dan
  admin, atau berhenti dengan "menu per role beda". Kecualikan `cutover` dari hapus dan dari perbandingan.
- [x] `editor-view.tsx`: `if (!pendingHref) return` jadi `if (pendingHref === null) return`. `use-unsaved-guard.ts`
  mengembalikan teks kosong untuk logout, ganti bahasa, dan cari cepat, jadi dialognya tidak muncul.
- [x] `scripts/site-db.test.sh`: menu `central_admin` 21 jadi 22, tabel site 48 jadi 51.
- [x] `e2e/access.spec.ts` baris 93: `Peta Live` jadi `Site Monitor`, `Alert Center` jadi `Fleet Update`.
- [x] `cutover.repository.ts` (`closesSince`, `history`): nama orang diambil dari `core.account` seperti
  `listAccountNames()`, kalau tidak admin pusat tampil sebagai id.
- [x] `unit-edit.tsx` dan `cutover-view.tsx`: `q.isError` jadi `failed(q)` dari `lib/query-client`, supaya sinyal putus
  sebentar tidak menutup data dan form yang terbuka.
- [x] `read-only-screens.test.ts`: tambah Cutover. Panel unit belum tercakup di tes ini.

## Sebelum `make migrate` di laptop

Skema site yang sudah menjalankan nomor lama `20261226050000_ccr_corrections.sql` akan melewati migration batas truk per
fleet milik multi-site. Cek `schema_migrations` tiap skema site. Kalau nomor itu berasal dari CCR, ganti versinya jadi
`20261227000000` dulu. Site `bka` di database CCR sudah dibetulkan. Server tidak terkena, CCR belum pernah naik.

## Urutan

1. Gabung, bereskan dua daftar di atas.
2. `make migrate`, typecheck, lint, unit test, `scripts/site-db.test.sh`.
3. E2E: access, quick-search, site, cutover, offline, tablet, users, sites.
4. Docs sweep, lalu minta izin Abel untuk push dan PR.
