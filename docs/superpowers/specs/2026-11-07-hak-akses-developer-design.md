# Rancangan: Role developer + menu Hak akses

> Catatan 14 Nov 2026: Abel memutuskan admin juga boleh membuka Hak akses dan Jam shift. Kunci `access` sekarang terkunci ke admin + developer (`lockedTo: ['admin', 'developer']`), migration `20261114120000_admin_access_shifts.sql`. Bagian di bawah yang menyebut "khusus developer" adalah rancangan awal.

Tanggal: 7 Nov 2026. Branch: `feat/flow-v2-next`. Dibuat malam hari saat Abel tidur dengan izin "eksekusi sisanya semua, proper, best practice, user friendly". Semua keputusan yang bukan dari Abel ditandai (keputusan Claude) dan dirangkum di akhir supaya mudah dicek.

## Kenapa

Abel minta role `developer` dan satu menu berisi tabel semua role beserta hak aksesnya, supaya developer tinggal mengganti hak akses dari layar tanpa ubah kode. Role developer juga dipakai untuk setting jam shift (rancangan terpisah `2026-11-07-jam-shift-design.md`).

Sekarang hak akses ada di `data/master/users.json > role_access` (dibaca dan di-cache per proses, berubah cuma kalau restart). Admin memakai `*`. Role tersimpan di `app_user.role` dengan CHECK 5 nilai.

## Tujuan

1. Role baru `developer` dengan akses penuh, termasuk menu Hak akses dan Jam shift.
2. Menu Hak akses: tabel role x menu, developer mencentang atau menghapus centang, simpan, langsung berlaku untuk semua pengguna yang sedang login.
3. Hak akses tersimpan di database, bukan file, dengan riwayat perubahan.
4. Tidak ada perubahan perilaku untuk role yang sudah ada selama developer belum mengubah apa pun.

## Bukan bagian langkah ini

- Menambah atau menghapus role dari layar (role tetap 6: dispatcher, safety, manager, maintenance, admin, developer). Struktur tabel sudah siap kalau nanti perlu.
- Kelola pengguna (ganti role pengguna, reset password) dari layar.
- Hak akses per tombol (lihat vs ubah). Hak akses tetap per menu seperti sekarang: punya akses menu = boleh melihat dan memakai fitur di menu itu. (keputusan Claude)

## Anti-goal

- Developer bisa mengunci dirinya sendiri keluar (kehilangan akses ke Hak akses).
- Role tanpa satu pun menu, atau halaman awal yang tidak boleh dibuka (redirect berulang).
- Perubahan hak akses cuma terlihat setelah restart server atau login ulang.
- Dua developer menyimpan bersamaan dan perubahan salah satunya hilang diam-diam.

## Perilaku

### Daftar hak akses (katalog)

Katalog ada di kode (`packages/shared/src/access.ts`), satu baris per menu: `key`, grup rail, label, deskripsi singkat. Kunci:

| Grup        | Kunci                                                 | Menu                                                            |
| ----------- | ----------------------------------------------------- | --------------------------------------------------------------- |
| Monitoring  | `live`                                                | Peta Live                                                       |
| Monitoring  | `overview`                                            | Ringkasan                                                       |
| Monitoring  | `alerts`                                              | Alert Center                                                    |
| Monitoring  | `cameras`                                             | Kamera                                                          |
| Controlling | `dispatch`                                            | Dispatch                                                        |
| Controlling | `chat`                                                | Komunikasi                                                      |
| Controlling | `geofences`                                           | Rute & Geofence (baru jadi kunci sendiri, dulu ikut `dispatch`) |
| Controlling | `maintenance`                                         | Breakdown                                                       |
| Reporting   | `production`, `fuel`, `safety`, `playback`, `reports` | Produksi, BBM, Safety, Playback, Laporan                        |
| System      | `master`                                              | Master Data                                                     |
| System      | `settings`                                            | Pengaturan                                                      |
| System      | `shifts`                                              | Jam shift (baru)                                                |
| System      | `access`                                              | Hak akses (baru, khusus developer)                              |

- `access` terkunci: cuma developer, tidak bisa diberikan ke role lain. Ini mencegah role lain menaikkan aksesnya sendiri. (keputusan Claude)
- `shifts` default cuma developer, tapi bisa diberikan ke role lain lewat tabel.
- Fitur berikutnya yang punya menu sendiri menambah kuncinya lewat migration dengan default yang masuk akal (Kehadiran: `attendance`). Material memakai `master` (bagian Master Data) dan Setting fleet memakai `dispatch` (bagian Dispatch).

### Role developer

- `role.full_access = true`: semua kunci selalu lolos, termasuk kunci yang ditambah nanti. Kolom developer di tabel tampil tercentang semua dan terkunci, dengan keterangan "Developer selalu punya semua akses".
- Developer ikut melihat semua alert seperti admin (sekarang `'admin'` ditulis mati di `alerts.service.ts:19`, `alerts.repository.ts:26,40`, `lib/live/filter.ts:5`; diganti satu helper `seesAllAlerts(role)`).
- Pengguna baru di `users.json`: `developer` / nama "Developer" / jabatan "Developer sistem", dengan tanda `quick_login: false` sehingga **tidak** muncul di "Masuk cepat" (server pitching menyalakan Masuk cepat, jadi siapa pun bisa masuk satu klik). Password developer tidak memakai password demo: seed membuat akun developer cuma kalau `DEVELOPER_PASSWORD` diisi di `.env` (kosong = akun developer dilewati dengan pesan di log). `.env.example` mendapat `DEVELOPER_PASSWORD=` kosong dengan komentar. (keputusan Claude)

### Admin

- `*` dihapus. Admin mendapat semua kunci secara eksplisit kecuali `access` dan `shifts`, jadi admin ikut tabel seperti role lain dan bisa diatur developer. (keputusan Claude)

### Halaman awal per role

- Sekarang halaman awal = kunci pertama di daftar JSON. Di database urutan hilang, jadi tiap role punya kolom `home_key`. Default sama dengan sekarang: dispatcher Peta Live, safety Peta Live, manager Ringkasan, maintenance Breakdown, admin Peta Live, developer Peta Live.
- Tabel Hak akses punya baris "Halaman awal" berisi pilihan per role, cuma menu yang dicentang yang bisa dipilih.

### Layar Hak akses (`/access`)

- Menu "Hak akses" di grup System, ikon kunci/perisai, kunci `access`.
- Tabel: baris = menu dikelompokkan per grup rail (judul grup sebagai baris pemisah), kolom = role. Kepala kolom: nama role + jumlah pengguna. Kepala baris: ikon menu + label + deskripsi singkat.
- Sel = checkbox besar (target klik minimal 32 px di control room), status juga terbaca tanpa warna (centang vs kosong, ikon gembok untuk sel terkunci + tooltip alasan).
- Perubahan ditampung dulu. Sel yang berubah diberi penanda (titik/latar token aksen tipis). Bar bawah lengket: "{n} perubahan belum disimpan", tombol "Batalkan" dan "Simpan".
- Simpan membuka dialog ringkasan per role ("Safety: tambah BBM, hapus Kamera; halaman awal jadi Safety"), tombol "Simpan perubahan".
- Validasi di klien dan server: tiap role minimal 1 menu; halaman awal harus menu yang dicentang (kalau menu halaman awal dihapus centangnya, halaman awal otomatis pindah ke menu pertama yang tersisa dan ditandai di dialog); kunci terkunci tidak bisa diubah.
- Pindah halaman dengan perubahan belum disimpan: konfirmasi "Buang perubahan?".
- State memuat, error (dengan tombol coba lagi), dan tabel tetap bisa digulir horizontal di layar sempit (kolom menu lengket di kiri).
- Footer: "Terakhir diubah {waktu} oleh {nama}" dan tautan "Riwayat" yang membuka daftar 20 perubahan terakhir (waktu, oleh, ringkasan).
- Simpan bentrok (data sudah diubah developer lain sejak halaman dibuka): server menolak 409, layar memberi tahu "Hak akses baru saja diubah {nama}. Muat ulang untuk melihat versi terbaru." dengan tombol muat ulang; perubahan lokal tidak dibuang sebelum pengguna memilih. (keputusan Claude)

### Berlaku langsung

- Server membaca hak akses dari database lewat cache per proses. Setiap request mengecek versi di Redis (`KEYS.accessVersion`, dinaikkan tiap simpan); cache dimuat ulang cuma kalau versi berubah. Redis mati: cache dimuat ulang paling lama tiap 30 detik.
- `roleAccess()` yang sekarang sinkron diganti `getRoleAccess(): Promise<AccessMap>` dan semua pemanggilnya (proxy, guard, auth controller, layout, halaman login dan root) jadi async.
- Setelah simpan: publish UI event `site_changed { kind: 'access' }`. Klien control room memanggil `router.refresh()` supaya rail ikut berubah, dan menampilkan toast "Hak akses kamu diperbarui" kalau menu role pengguna itu berubah. Halaman yang tidak boleh dibuka lagi dialihkan ke halaman awal saat navigasi berikutnya, dengan toast "Akses ke {menu} sudah dicabut" (proxy sudah menambah `?denied=`, sekarang dibaca). (keputusan Claude)

## Data

Migration baru `20261108010000_role_access.sql`:

- `role (id text PK, name text NOT NULL, description text, sort smallint NOT NULL, full_access boolean NOT NULL DEFAULT false, home_key text NOT NULL, updated_at timestamptz, updated_by text REFERENCES app_user(id))`
- `role_access (role_id text REFERENCES role(id) ON DELETE CASCADE, access_key text NOT NULL, PRIMARY KEY (role_id, access_key))`
- Isi 6 role dan akses default persis seperti `users.json` sekarang (admin `*` dijabarkan), plus `geofences` untuk dispatcher dan admin, developer `full_access`.
- `app_user.role`: CHECK lama dilepas, diganti FK ke `role(id)`.
- `audit_log` yang sudah ada dipakai untuk riwayat (entity `role`, action `access_update`, payload berisi perubahan per role).
- Seed: `users.json > role_access` jadi sumber `make seed` dengan bentuk baru `{ "<role>": { "home": "live", "keys": [...] } }` dan developer `{ "full_access": true, "home": "live" }`. Tabel `role`, `role_access` masuk `ALL_TABLES`. Migration dan JSON harus sama (ada tes yang membandingkan hasil seed dengan default di migration lewat DB).
- Server yang sudah jalan: migration mengisi role dan akses; akun developer dibuat lewat perintah baru `make user-add-prod USERNAME=... ROLE=developer NAME="..."` (password diminta lewat variabel `FMS_NEW_PASSWORD`, tidak pernah ditulis di repo), memakai `dist/seed.js user ...` di image worker. Lokal: `make user-add` dengan argumen sama. (keputusan Claude)

## API

- `GET /api/access` (kunci `access`): `{ roles: [{ id, name, fullAccess, homeKey, userCount, keys }], catalog: [{ key, group, label, description, lockedTo }], version, updatedAt, updatedBy }`.
- `PUT /api/access` (kunci `access`): `{ version, roles: [{ id, keys, homeKey }] }` untuk role yang bisa diubah. Error: 409 `ACCESS_STALE`, 400 `ACCESS_INVALID` dengan pesan jelas per role. Semua pesan lewat `tr()` + kamus EN.
- `GET /api/access/history` (kunci `access`): 20 baris terakhir.
- `/api/auth/me` ikut mengembalikan `access` dari database.

## Penegakan di server

- Semua `requireAccess(...)` tetap, cuma sumber datanya pindah ke database. Perubahan kunci: di pemeriksaan geofence dan rute, `dispatch` diganti `geofences` dan `master` tetap ada di tempat yang sekarang memakainya. Jadi geofence create/update/remove = `('geofences', 'master')` (tab Geofence di Master Data tetap bisa dipakai manager dan maintenance seperti sekarang), rute preview/create/remove = `('geofences')`, kirim rute ke unit tetap `dispatch`. Dengan default migration (dispatcher dapat `geofences`), tidak ada perilaku yang berubah. (keputusan Claude)
- `requireAccess` dan proxy memakai `getRoleAccess()`.
- Tidak ada lagi `'*'`.

## Kualitas

- Unit test: `canAccess` dengan `full_access`, `homeFor` dengan `home_key`, validasi perubahan (role tanpa menu, halaman awal tidak dicentang, kunci terkunci, role developer tidak bisa diubah), diff untuk dialog ringkasan.
- Integration test (DB asli, rollback): simpan hak akses menulis `role_access` + `audit_log` dan menaikkan versi; simpan dengan versi lama ditolak; hasil seed sama dengan default migration.
- E2E Playwright: developer masuk, buka Hak akses, beri Safety menu BBM, simpan, login sebagai safety, menu BBM muncul dan `/api/reports/fuel` 200; cabut lagi, menu hilang tanpa login ulang (setelah refresh); safety membuka `/access` dialihkan dan `PUT /api/access` 403; dua tab developer, simpan di tab kedua dapat pesan bentrok. Screenshot 1280 px (tabel) dan 1024 px (gulir horizontal) dicek visual.
- `e2e/smoke.spec.ts` dan `e2e/i18n.spec.ts` tetap hijau (role lain tidak berubah).

## Diserahkan ke builder

- Ikon menu Hak akses dan Jam shift (lucide).
- Bentuk persis cache dan nama fungsinya.
- Penanda visual sel berubah (asal dari token dan terbaca tanpa warna).

## Ringkasan keputusan Claude

1. Hak akses per menu, belum dipisah lihat/ubah.
2. `access` khusus developer dan tidak bisa diberikan ke role lain.
3. Admin tidak lagi `*`, dapat semua kunci kecuali `access` dan `shifts`.
4. Rute & Geofence jadi kunci sendiri `geofences`.
5. Halaman awal per role disimpan di database dan bisa diubah di tabel.
6. Simpan bentrok ditolak dengan pesan, bukan menimpa.
7. Akun developer di server dibuat lewat perintah `make user-add-prod`, bukan migration (tanpa password bawaan di repo).
8. Developer tidak muncul di Masuk cepat dan seed cuma membuatnya kalau `DEVELOPER_PASSWORD` diisi.
9. Pemeriksaan geofence/rute: `dispatch` diganti `geofences`, `master` dipertahankan, supaya default tidak mengubah perilaku.
