# Hak akses per aksi (lihat, tambah, ubah, hapus): rancangan

Tanggal: 12 Nov 2026. Branch: `feat/demo-feedback-w2`. Melanjutkan `2026-11-07-hak-akses-developer-design.md` (menu Hak akses `/access`, centang per menu).

Tanda: **[Abel]** = diputuskan Abel. **[Claude]** = keputusan Claude, belum dibacakan ke Abel. Sisanya bebas untuk builder.

## 1. Maksud

Sekarang hak akses cuma "centang menu": punya menu = boleh lihat dan boleh mengubah semua yang ada di menu itu. Abel mau lebih rinci: "gua mau buat lebih rinci seperti ada CRUD gitu2". Jadi tiap role per menu punya 4 izin: **lihat, tambah, ubah, hapus**. Contoh pemakaian: Manajemen boleh lihat Master Data tapi tidak boleh mengubahnya; Safety boleh lihat Breakdown tapi tidak boleh memindah tahapnya. [Abel]

Analogi: dulu kunci pintu ruangan saja. Sekarang di dalam ruangan ada laci yang kuncinya terpisah (tambah, ubah, hapus).

## 2. Tujuan, bukan tujuan, anti tujuan

Tujuan:
- Layar Akses: tiap sel role x menu berisi 4 kotak centang (Lihat, Tambah, Ubah, Hapus), menggantikan satu centang. [Abel]
- Server menolak (403) setiap aksi yang tidak diizinkan, di semua endpoint yang mengubah data.
- Tombol yang tidak boleh dipakai tidak tampil di layar.
- Setelah migration, **tidak ada role yang kehilangan izin yang dia punya hari ini**. Semua menu yang sudah dicentang jadi "semua aksi boleh".
- Kompatibel dengan tab detail unit yang ikut kunci menu aslinya (`2026-11-12-daftar-unit-detail-design.md` bagian "Hak akses per tab"). [Abel]

Bukan tujuan:
- Izin per pengguna (tetap per role).
- Izin per baris data (misal "cuma boleh ubah unit fleet A").
- Tambah atau hapus role dari layar.
- Izin di tablet operator (lihat bagian 9).
- Mengubah default izin role yang ada. Default dibiarkan sama dengan hari ini; Abel atur sendiri lewat layar (lihat pertanyaan 1).

Anti tujuan (gagal walau jalan):
- Developer terkunci keluar dari menu Hak akses, atau ada role tanpa satu menu pun.
- Tombol tampil lalu klik dapat 403. Kalau terjadi (izin baru dicabut saat layar terbuka), pesannya jelas dan layar menyegarkan diri.
- Centang Tambah/Ubah/Hapus tanpa Lihat (izin yang tidak bisa dipakai).
- Kotak centang untuk aksi yang tidak ada di menu itu (misal "Hapus" di Peta Live). Membingungkan.
- Matriks jadi 4x lebih padat sampai susah dibaca.
- Jalan pintas: endpoint yang mengubah data tapi cuma dicek "boleh lihat".

## 3. Aksi dan aksi khusus

Empat aksi: `view` (Lihat), `create` (Tambah), `update` (Ubah), `delete` (Hapus).

Aksi yang bukan CRUD murni dimasukkan ke salah satu dari empat, **tanpa kolom "aksi" kelima**. [Claude] Alasan: Abel minta CRUD, kolom kelima menambah 6 sel per baris dan susah dijelaskan saat pitching. Aturannya:
- Menindaklanjuti sesuatu yang sudah ada (terima alert, tugaskan, selesaikan, tolak; setujui saran dispatch; pindah tahap breakdown; tandai overspeed) = **Ubah**.
- Mengirim sesuatu yang baru ke orang atau unit (perintah dispatch, pesan, broadcast, kirim rute ke unit, lapor breakdown) = **Tambah**.
- Preview (POST tapi tidak menyimpan) = **Lihat**.
- Tandai pesan sudah dibaca = **Lihat** (status pribadi, bukan data bersama).
- Panel demo (skenario, kecepatan, cuaca, reset) = **Ubah** di `dispatch`, sama seperti sekarang yang memakai kunci `dispatch`.

## 4. Aksi yang berlaku per menu

Katalog `ACCESS_CATALOG` dapat field baru `actions` (aksi yang ada di menu itu). Sel layar Akses cuma menampilkan kotak untuk aksi ini; sisanya tanda "-". [Claude]

| Kunci                                                                                             | Aksi                       | Dasar (endpoint yang ada)                                   |
| ------------------------------------------------------------------------------------------------- | -------------------------- | ----------------------------------------------------------- |
| `live`, `overview`, `attendance`, `cameras`, `production`, `fuel`, `playback`, `reports`, `units` | lihat                      | tidak ada endpoint ubah                                     |
| `alerts`                                                                                          | lihat, ubah                | aksi alert                                                  |
| `dispatch`                                                                                        | lihat, tambah, ubah, hapus | perintah, fleet, pengganti loader, saran, demo              |
| `chat`                                                                                            | lihat, tambah              | kirim pesan, broadcast                                      |
| `geofences`                                                                                       | lihat, tambah, ubah, hapus | geofence dan rute                                           |
| `maintenance`                                                                                     | lihat, tambah, ubah        | lapor dan tahap breakdown                                   |
| `safety`                                                                                          | lihat, ubah                | status overspeed                                            |
| `master`                                                                                          | lihat, tambah, ubah, hapus | unit, operator, kode delay, pesan cepat, material, geofence |
| `settings`                                                                                        | lihat, ubah                | simpan pengaturan                                           |
| `shifts`                                                                                          | lihat, ubah                | simpan jadwal, batalkan jadwal                              |
| `access`                                                                                          | lihat, ubah                | simpan hak akses (terkunci ke developer)                    |

Kunci baru nanti wajib mengisi `actions` (tes katalog memastikan tiap kunci punya `view`).

## 5. Peta endpoint ke izin

Aturan "salah satu kunci" yang sekarang dipertahankan: endpoint boleh dipakai kalau role punya aksi itu di **salah satu** kunci yang tercantum. Endpoint GET tetap `requireAccess(...)` (= lihat).

| Endpoint                                                                               | Sekarang                          | Jadi                         |
| -------------------------------------------------------------------------------------- | --------------------------------- | ---------------------------- |
| `POST /api/dispatch/orders`                                                            | `dispatch`                        | tambah `dispatch`            |
| `POST /api/dispatch/suggestions/:id/:decision`                                         | `dispatch`                        | ubah `dispatch`              |
| `POST /api/dispatch/replace`, `/replace/return`                                        | `dispatch`                        | ubah `dispatch`              |
| `POST /api/fleets`                                                                     | `dispatch`                        | tambah `dispatch`            |
| `PATCH /api/fleets/:id`, `POST /api/fleets/:id/activate\|deactivate`                   | `dispatch`                        | ubah `dispatch`              |
| `DELETE /api/fleets/:id`                                                               | `dispatch`                        | hapus `dispatch`             |
| `POST /api/fleets/preview`                                                             | `dispatch`                        | lihat `dispatch`             |
| `POST /api/site/routes/:id/send`                                                       | `dispatch`                        | tambah `dispatch`            |
| `POST /api/demo/*` (run, speed, weather, reset)                                        | `dispatch`                        | ubah `dispatch`              |
| `POST /api/alerts/:id/ack\|assign\|note\|resolve\|dismiss`                             | `alerts`, `safety`, `maintenance` | ubah di salah satu dari tiga |
| `POST /api/conversations/:id/messages`, `POST /api/broadcast`                          | `chat`                            | tambah `chat`                |
| `POST /api/conversations/:id/read`                                                     | `chat`                            | lihat `chat`                 |
| `POST /api/site/geofences`                                                             | `geofences`, `master`             | tambah di salah satu         |
| `PATCH /api/site/geofences/:id`                                                        | `geofences`, `master`             | ubah di salah satu           |
| `DELETE /api/site/geofences/:id`                                                       | `geofences`, `master`             | hapus di salah satu          |
| `POST /api/site/routes` / `DELETE /api/site/routes/:id`                                | `geofences`                       | tambah / hapus `geofences`   |
| `POST /api/site/routes/preview`                                                        | `geofences`                       | lihat `geofences`            |
| `POST /api/breakdowns`                                                                 | `maintenance`, `dispatch`         | tambah di salah satu         |
| `PATCH /api/breakdowns/:id` (acknowledge, dispatch, start_repair, resolve, set_eta)    | `maintenance`, `dispatch`         | ubah di salah satu           |
| `PATCH /api/safety/overspeed/:id`                                                      | `safety`                          | ubah `safety`                |
| `POST /api/master/{units,operators,delay-codes,quick-messages}`, `POST /api/materials` | `master`                          | tambah `master`              |
| `PATCH` yang sama + `/:id` atau `/:code`                                               | `master`                          | ubah `master`                |
| `DELETE` yang sama                                                                     | `master`                          | hapus `master`               |
| `PUT /api/settings`                                                                    | `settings`                        | ubah `settings`              |
| `POST /api/shifts`, `DELETE /api/shifts/scheduled`                                     | `shifts`                          | ubah `shifts`                |
| `POST /api/shifts/preview`                                                             | `shifts`                          | lihat `shifts`               |
| `PUT /api/access`                                                                      | `access`                          | ubah `access`                |

Tidak berubah: `/api/auth/*` (login/logout), `/api/tablet/*` (sesi tablet, bukan role), `GET /api/stream` (filter per role tetap pakai lihat).

Catatan: `POST /api/breakdowns` lewat `dispatch` butuh **tambah** di `dispatch` (bukan ubah), supaya "tambah" tetap berarti "membuat data baru". [Claude]

## 6. Data

Migration baru (jangan edit `20261108010000_role_access.sql`), dibuat lewat `make migrate-new name=role_access_actions`, timestamp sesudah migration `units` dari kerja U-3 kalau sudah ada:

```sql
-- migrate:up
ALTER TABLE role_access
  ADD COLUMN can_create boolean NOT NULL DEFAULT true,
  ADD COLUMN can_update boolean NOT NULL DEFAULT true,
  ADD COLUMN can_delete boolean NOT NULL DEFAULT true;
-- migrate:down
ALTER TABLE role_access DROP COLUMN can_create, DROP COLUMN can_update, DROP COLUMN can_delete;
```

- Baris ada = boleh **lihat** (sama seperti sekarang). Tidak ada kolom `can_view`, jadi "tambah tanpa lihat" mustahil di database. [Claude]
- Default `true`: semua baris lama otomatis dapat semua aksi, jadi **tidak ada yang kehilangan izin**. Migration lain yang menyisipkan baris tanpa menyebut kolom ini (misal kunci `units`) juga tetap berperilaku seperti hari ini. [Claude]
- Nilai `true` untuk aksi yang tidak berlaku di menu itu (misal `live.can_delete`) diabaikan: `loadAccessMap` cuma membaca aksi yang ada di katalog.
- Developer tetap `full_access` tanpa baris, otomatis semua aksi termasuk kunci baru.
- Seed `data/master/users.json > role_access`: bentuk `keys` tetap (= lihat + semua aksi yang berlaku). Tambahan opsional per role `"limit": { "master": ["view"] }` untuk membatasi aksi satu kunci. Tanpa `limit` = semua aksi. Default seed tidak memakai `limit`, jadi hasil seed sama dengan migration. Tes kesamaan seed vs migration yang sudah ada ikut membandingkan 3 kolom baru.
- Riwayat: `audit_log` tetap (entity `role`, action `access_update`), payload `RoleChange` dapat `actionsAdded` dan `actionsRemoved` berisi `{ key, action }`.

## 7. Tipe dan fungsi domain

`packages/shared/src/access.ts`:
- `ACCESS_ACTIONS = ['view', 'create', 'update', 'delete'] as const`, `type AccessAction`.
- `AccessCatalogItem.actions: readonly AccessAction[]`.
- `RoleAccessEntry` tambah `actions: Partial<Record<AccessKey, AccessAction[]>>` (aksi selain lihat yang diizinkan). `keys` tetap = kunci yang boleh dilihat, jadi `menuFor`, `homeFor`, proxy, dan filter SSE tidak berubah.
- `AccessRoleInput` dan `AccessRoleData` ikut membawa `actions`.
- `AccessIssueCode` tambah `action_without_view` dan `action_not_available`.

`packages/domain/src/access.ts`:
- `canAccess(map, role, key, action: AccessAction = 'view')`. Parameter keempat opsional, jadi semua pemanggil lama (nav, proxy, filter SSE, guard) tetap jalan tanpa diubah. Tidak ganti nama ke `can(...)` supaya diff kecil. [Claude]
- Urutan cek: kunci terkunci ke role lain = false; `fullAccess` = true; kunci tidak di `keys` = false; `view` = true; selain itu aksi harus ada di katalog kunci itu dan di `actions[key]`.
- `validateAccessSave` tambah cek: aksi di kunci yang tidak dicentang lihat (`action_without_view`), aksi di luar `catalog.actions` (`action_not_available`). Cek lama (minimal 1 menu, halaman awal, kunci terkunci, role full access) tetap.
- `diffAccess` mengisi `actionsAdded`/`actionsRemoved`. Kunci yang baru dicentang lihat dengan semua aksi cukup tercatat di `added`, tidak diulang per aksi.

## 8. Penegakan di server

- `apps/web/src/server/auth/guard.ts`: tambah `requireAction(action: AccessAction, ...keys: AccessKey[])`. Isinya sama dengan `requireAccess` tapi memanggil `canAccess(access, role, k, action)`. `requireAccess` tetap untuk endpoint lihat. [Claude]
- Semua controller mutasi di tabel bagian 5 diganti ke `requireAction(...)`. Fungsi `crud()` di `master.controller.ts` cukup diubah sekali (create, update, remove).
- 403 untuk aksi: kode `FORBIDDEN_ACTION`, pesan lewat `tr()`: "Kamu tidak punya izin {aksi} di menu {menu}. Minta developer membuka izinnya di menu Hak akses." + terjemahan EN di `lib/i18n/en.ts`.
- Cache, versi Redis, dan event `site_changed { kind: 'access' }` tetap. Perubahan izin aksi berlaku langsung seperti perubahan menu.

## 9. Tablet dan operator

- Tablet memakai sesi operator (`requireTablet`), bukan role control room. Matriks ini **tidak** berlaku di tablet; operator tetap bisa lapor breakdown, kirim pesan, P2H, dan lainnya. [Claude]
- Konsekuensi yang perlu diketahui: mencabut "tambah" Breakdown dari role Dispatcher tidak menghalangi operator lapor breakdown dari tablet. Itu memang yang diinginkan (operator di lapangan harus selalu bisa lapor).
- Data yang dikirim ke tablet dari control room (perintah dispatch, pesan, rute) dijaga di sisi pengirim (bagian 5).

## 10. Layar Akses (`/access`)

Susunan tetap: baris = menu per grup rail, kolom = role. Yang berubah isi selnya. [Abel untuk 4 centang, Claude untuk rincian]

- Tiap sel berisi 4 kotak kecil berurutan L, T, U, H dengan label pendek di kepala kolom role (baris kedua kepala tabel: "Lihat Tambah Ubah Hapus" disingkat L T U H, legenda di atas tabel dengan kata lengkap).
- Aksi yang tidak berlaku di menu itu tampil "-" (bukan kotak mati), supaya jelas "memang tidak ada", bukan "dikunci".
- Target klik tiap kotak minimal 28 px; lebar kolom role sekitar 140 px. Di 1280 px muat 6 role tanpa gulir; di 1024 px tabel menggulir horizontal dengan kolom menu lengket di kiri (sudah ada).
- Aturan centang: centang T/U/H otomatis ikut mencentang L. Hapus centang L otomatis menghapus T/U/H di sel itu. Klik nama menu di baris (kepala baris) tidak mengubah apa pun (hindari salah klik massal).
- Pintasan per sel: klik dua kali area sel di luar kotak = toggle "semua aksi" (centang semua yang berlaku, atau kosongkan). Boleh dilewati builder kalau bikin rumit.
- Kolom developer: semua tercentang dan terkunci (gembok + tooltip "Developer selalu punya semua akses"), seperti sekarang. Baris `access` untuk role lain tetap terkunci.
- Aksesibilitas: tiap kotak punya `aria-label` lengkap, misal "Safety, Master Data, ubah". Status terbaca tanpa warna (centang vs kosong).
- Penanda perubahan, bar "{n} perubahan belum disimpan", dialog ringkasan, konflik 409, dan riwayat tetap. Dialog dan riwayat menulis aksi dengan kata, contoh: "Manajemen: Master Data jadi lihat saja", "Safety: Breakdown boleh ubah".
- Baris "Halaman awal" tetap (cuma menu yang boleh dilihat).

## 11. Menyembunyikan tombol di layar

- Layout `(app)/layout.tsx` sudah menghitung hak akses di server. Tambah `AccessProvider` (client) yang menerima `{ fullAccess, keys, actions }` milik role pengguna, dan hook `useCan(key: AccessKey, action: AccessAction): boolean` yang memanggil `canAccess` yang sama dengan server (satu sumber aturan).
- Setelah hak akses diubah, `AccessWatcher` sudah memanggil `router.refresh()`, jadi provider ikut dapat data baru tanpa login ulang.
- Aturan tampilan [Claude]: tombol **disembunyikan**, bukan di-disable. Form edit yang dibuka role tanpa "ubah" tampil hanya baca (field tidak bisa diketik, tombol Simpan tidak ada). Daftar tanpa "tambah" tidak punya tombol "Tambah ...". Tanpa "hapus", menu baris tidak punya "Hapus".
- 403 karena izin baru dicabut saat layar terbuka: toast pesan server + `router.refresh()`. Tidak perlu penanganan khusus per tombol.
- Komponen yang perlu dicek (daftar awal, builder melengkapi lewat pencarian `fetch(` dengan method POST/PATCH/PUT/DELETE di `components/`): Master Data (semua tab + material), Dispatch (papan, setting fleet, pengganti loader, saran), Rute & Geofence (editor), Breakdown (papan + panel tahap), Alert Center + toaster alert (tombol terima/selesaikan), Komunikasi (kotak kirim + broadcast), Safety (tandai overspeed), Pengaturan, Jam shift, panel demo, tombol aksi di panel unit Peta Live.
- Detail unit (U-3): tab tetap tampil berdasarkan **lihat** di kunci aslinya (Kinerja `production`, Fuel `fuel`, Keselamatan `safety`, Perawatan `maintenance`, Riwayat `live`). Kalau nanti tab punya tombol aksi (misal selesaikan breakdown di Perawatan), tombol itu memakai `useCan('maintenance', 'update')`. Tidak ada kunci baru per tab. [Abel untuk kunci tab, Claude untuk aturan tombol]

## 12. Tes

- Unit (domain): `canAccess` per aksi (full access, kunci terkunci, lihat saja, aksi tidak berlaku, default parameter = lihat); `validateAccessSave` dengan dua kode baru; `diffAccess` dengan perubahan aksi saja; katalog: tiap kunci punya `view`, aksi urut sesuai `ACCESS_ACTIONS`.
- Unit (web): `draft.ts` aturan centang (T/U/H mencentang L, lepas L mengosongkan sel); `useCan` dengan provider.
- Integration (DB asli, rollback): migration membuat semua baris lama punya 3 kolom `true`; seed sama dengan migration; simpan dengan Master Data lihat saja menulis `can_*` false + `audit_log`; `requireAction` 403 untuk role tanpa aksi.
- Tabel bagian 5 dicek otomatis: tes kecil di `apps/web` yang membaca semua `route.ts` dengan POST/PUT/PATCH/DELETE dan memastikan controller-nya tidak memanggil `requireAccess(` untuk mutasi (kecuali daftar pengecualian preview, read, auth, tablet). Supaya endpoint baru tidak lupa dijaga. [Claude]
- E2E Playwright: developer set Manajemen Master Data = lihat saja, simpan; login manager: tab Unit di Master Data tanpa tombol Tambah/Hapus, form tidak bisa disimpan, `POST /api/master/units` 403; developer kembalikan, tombol muncul setelah refresh. Satu skenario aksi khusus: Safety tanpa ubah `alerts` tidak melihat tombol Terima alert. `e2e/smoke.spec.ts` dan `e2e/i18n.spec.ts` tetap hijau tanpa diubah (default tidak berubah).
- Cek visual layar Akses 1280 px dan 1024 px tema gelap.

## 13. Urutan kerja

Tiap langkah bisa di-commit sendiri dan aplikasi tetap jalan sama seperti sekarang sampai langkah 5.
1. Migration + tipe shared + `canAccess`/validasi/diff + tes domain.
2. `loadAccessMap`, repository simpan, seed `users.json` + tes seed vs migration.
3. `requireAction` + ganti semua controller mutasi sesuai bagian 5 + tes penjaga endpoint.
4. `AccessProvider` + `useCan` + sembunyikan tombol per halaman.
5. Layar Akses: sel 4 kotak, dialog ringkasan, teks riwayat, i18n EN.
6. E2E + cek visual + docs.

## 14. Docs yang ikut diubah

- `2026-11-07-hak-akses-developer-design.md`: poin "Hak akses per tombol" di "Bukan bagian langkah ini" dan keputusan Claude no. 1 diberi catatan "diganti oleh 2026-11-12-hak-akses-crud-design.md".
- `docs/04-architecture.md` (guard, kode error `FORBIDDEN_ACTION`, bentuk `GET/PUT /api/access`), `docs/05-data-model.md` (kolom `role_access`), `docs/02-features.md` (fitur Hak akses), `docs/06-design-system.md` (sel matriks 4 kotak), `docs/migration/` inventory hak akses, `PROGRESS.md`.

## 15. Diserahkan ke builder

Singkatan atau ikon per aksi di kepala kolom, pintasan klik dua kali sel, bentuk persis `AccessProvider`, nama kode error, nama file migration.

## 16. Pertanyaan untuk Abel (urut paling penting)

1. Mau langsung ubah default? Usul: Manajemen dan Maintenance jadi lihat saja di Master Data, Safety lihat saja di Breakdown. Kalau tidak dijawab: default tetap sama dengan hari ini.
2. Terima/selesaikan alert dan setujui saran dispatch cukup dihitung "Ubah", atau mau kolom kelima "Aksi"? Kalau tidak dijawab: "Ubah".
3. Tombol yang tidak boleh dipakai disembunyikan atau tampil abu-abu dengan keterangan? Kalau tidak dijawab: disembunyikan.
4. Panel demo ikut izin Ubah di Dispatch, atau cukup siapa pun yang login (karena cuma alat pitching)? Kalau tidak dijawab: ikut Ubah Dispatch.
