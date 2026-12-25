# Serah terima: Perspective FMS / Beyond The Pit (17 Des 2026)

Ringkasan untuk lanjut kerja di akun Claude baru. Baca ini dulu, lalu `PROGRESS.md` di masing-masing repo.

**Status 23 Des 2026:** bagian web di bawah sudah di-commit dan di-merge ke `main` (PR #53 sampai #56, 20 Des), lalu menyusul satu database per site + profil MBMA (PR #57/#58, 21 Des) dan merek (PR #59/#60, 22 Des). Server jalan `main` `0b04318` dengan site MBMA dan merek Enigma. Bagian Android (`feat/meeting-11-des`) belum ada di GitHub (`main` masih `992a27b`). Status terbaru: `PROGRESS.md` dan `questions.md`.

## Konteks singkat

- Produk: Fleet Management System tambang, nama produk **Beyond The Pit (BTP)**. Perusahaan: PT Persahabatan Pemuda Kreatif (Perspective).
- Dua repo di MacBook (`~/Works/FMS/`):
  - `perspective-fms` (repo web gede): `github.com/perspective-team/perspective-fms`. Next.js + worker + simulator, monorepo pnpm.
  - `fms-tablet-android` (tablet operator native): `github.com/perspective-team/fms-android-tablet`. Kotlin + Jetpack Compose.
- Marco (= Abel, author commit `Abel <marcoabel25@gmail.com>`) mengerjakan sebagian item MoM di repo web.
- Server produksi pakai profil site **wbn** (nikel, zona WIT). Lokal: `make site-add SITE=wbn`, isi ulang dengan `make seed SITE=wbn` (sejak 24 Des `SITE_PROFILE` tidak dipakai lagi untuk memilih site).
- (Tidak berlaku lagi sejak 24 Des, lihat peringatan di atas `docs/09-deploy.md`.) Deploy server (setelah GitHub "Build images" hijau), di server: `git pull && make up-prod && SITE_PROFILE=wbn make seed-prod`.
- Aturan komunikasi di kedua `CLAUDE.md`: Bahasa Indonesia santai, singkat, jangan pakai em dash / en dash, kasih label perintah dijalankan di MacBook atau server.
- Sumber kebenaran per repo: `CLAUDE.md`, `PROGRESS.md`, plus `docs/16-feedback-meeting-11-des.md` (web) dan `docs/MIGRATION.md` (Android).

## Status repo web `perspective-fms`

- `main` = `773f3d0` (sudah berisi fleet pakai front, exca dihapus, kerjaan Marco meeting 11 Des: HM sistem, popup chat/arahan/perintah, ritase per operator, satu zona waktu, peta tidak goyang).
- Branch kerja: **`feat/tablet-hm-manual`** (dari `main`), **belum di-commit**. Isinya:
  1. **Zona waktu site ke tablet**: `GET /api/tablet/state` kirim `shift.timeZone` + `shift.tzLabel`, roster juga (`tablet.service.ts`, `components/tablet/types.ts`). Dipakai aplikasi Android.
  2. **HM bisa diketik lagi, terisi HM sistem** (keputusan Abel 16 Des, membalik meeting 11 Des poin 3):
     - P2H: kolom HM awal terisi `state.p2h.lastHm` (HM sistem), batas bawah `state.p2h.prevHm` (field baru).
     - Shift selesai: kolom HM akhir terisi `shift-summary.hmEnd`; `prevHm`/`liveHm` dikirim lagi; validasi `checkHmEnd` (tidak di bawah HM awal, selisih besar perlu konfirmasi) aktif lagi.
     - `hm` di `POST /api/tablet/p2h` dan `POST /api/tablet/shift-end` opsional. Tidak dikirim atau body kosong = HM sistem (tablet lama tetap jalan). Helper baru `parseJsonOrEmpty` di `server/http.ts`.
     - Sumber HM: `operator` kalau isian beda dari HM sistem, `system` kalau sama atau tidak dikirim. Migration `20261214000000` tetap dipakai, tidak ada migration baru.
     - `checkHmEnd` + `HM_GAP_TOLERANCE_H` dikembalikan di `packages/domain/src/session.ts` (plus tes).
     - UI web `hm-field.tsx`, `setup-screens.tsx`, `shift-end.tsx` dikembalikan ke versi sebelum `c59b2fa` lalu diberi isian awal HM sistem; kamus `en.ts` dan teks pengingat shift ikut.
     - Tes: `shift-end.test.ts` dan `start-work.test.ts` ditambah kasus HM ketik; e2e `tablet-helpers`, `attendance`, `i18n`, `shift-end` dikembalikan ke alur ketik HM.
  3. `docs/16-feedback-meeting-11-des.md` poin 3 dan bagian "Kekurangan aplikasi Android" diperbarui.
- Sudah dicek di VM: typecheck (selain error typegen basi), Biome, tes `packages/domain/src/session.test.ts`, tes kamus i18n. **Belum**: tes server yang butuh DB, e2e.
- Jangan ikut di-commit: `.gitignore` (perubahan bukan dari sesi ini) dan `.claude/settings.local.json`.

Langkah berikutnya (MacBook, di `perspective-fms`):
```bash
make infra && make seed
make check
pnpm e2e
git add apps/web docs/16-feedback-meeting-11-des.md e2e packages/domain
git commit -m "feat(tablet): editable HM prefilled with system HM, site time zone in tablet state"
git push -u origin feat/tablet-hm-manual
```
Lalu PR ke `dev`/`main`, deploy. Tanpa deploy ini: tablet Android tetap WITA dan HM ketikan dari Android dibuang server.

## Status repo Android `fms-tablet-android`

- `main` = `992a27b` (sudah di-force push sebelumnya; clone lain perlu `git fetch origin && git reset --hard origin/main`).
- Branch kerja: **`feat/meeting-11-des`**, **belum di-commit**. Isinya (detail di `PROGRESS.md` dan `docs/MIGRATION.md` bagian 4 poin 13 sampai 18):
  - HM: `HmField` ketik, terisi HM sistem (`p2h.lastHm`, `summary.hmEnd`), batas bawah P2H `p2h.prevHm`.
  - Popup pesan dispatcher `ChatModal` (maks 960 dp) dengan **Balas cepat**, OK, Buka Chat; `TabletRepository.markDispatcherRead()`.
  - Popup penghalang Arahan penugasan (`AssignmentModal`) dan Perintah (`OrderCard`), lewat `ui/main/CenterPopup.kt`; bar atas dan bawah tetap aktif.
  - Ritase per operator: `state.ritase` + event `cycle.operatorId/operatorRit` (server lama: ritase unit).
  - Zona waktu dari server (`shift.timeZone`), disimpan di Prefs; server lama tetap WITA.
  - Peta tidak goyang: toleransi frame 4 ms, geser < 5 m saat diam diabaikan.
  - Assign 6 Des: kalimat `next_dump`/`dump_now`/`next_load`/`load_now`, baris "Menunggu selesai ...", Dump "(diubah)", perintah dibatalkan = ambil ulang state.
  - Font Archivo variable (`res/font/archivo.ttf`, lisensi OFL `docs/licenses/`).
  - Build 17 Des: `@OptIn(ExperimentalTextApi::class)` di `Type.kt`, nama tes `EventReportTest` tanpa `;`, lint error lama dibetulkan (`OnBackPressedCallback`, 12 string `translatable="false"`).
  - Nama APK `btp-android-v<versionName>[-debug].apk`, versi otomatis dari git: `versionCode` = jumlah commit, `versionName` = `VERSION_BASE.<jumlah commit>` (`VERSION_BASE = "0.1"` di `app/build.gradle.kts`).
  - Dokumen baru: `PROGRESS.md`; `CLAUDE.md` sekarang minta baca `PROGRESS.md` dulu.
- Status build: compile aplikasi dan unit test sudah lolos di MacBook. **Lint ulang setelah perbaikan belum dicek**, emulator belum dicoba.
- Jangan commit: `.kotlin/sessions/`, `local.properties`, keystore.

Langkah berikutnya (MacBook, di `fms-tablet-android`):
```bash
./gradlew lint test
./gradlew assembleDebug        # app/build/outputs/apk/debug/btp-android-v0.1.<n>-debug.apk
./gradlew installDebug         # kalau tablet nyambung USB
```
Cek di emulator/tablet landscape lawan server `make dev` profil wbn: popup pesan + Balas cepat, popup arahan dan perintah, ritase naik, jam WIT, kolom HM terisi dan bisa diganti. Lalu commit per langkah (conventional commits, Inggris singkat) dan PR ke `main`.

## Tawaran yang belum dikerjakan (repo web)

- Playback default masih `DT-204` (tidak ada di profil wbn), perbaikan lama hilang saat pull.
- Halaman Kamera: dashcam; tur Demo Panel.
- Alarm palsu "Keluar dari rute" sesudah isi BBM: 25 dari 49 truk WBN keluar rute sekali per shift di perjalanan FS ke front lewat AR-04 (7 truk sekitar 1,24 km: ADT 63, 82, 91, 113, 150, 151, 166).
- 12 ADT tanpa fleet di WBN (ADT 27, 29, 31, 37, 38, 58, 73, 78, 79, 101, 110, 2005); F16, F17 tidak aktif.
- Ganti nama "Fleet EXC 246" / "Area Front EX-01" setelah exca dihapus.
- TODO jejak di simpang; DB tes terpisah untuk profil bka.
- Android: release APK belum punya keystore; layer rambu/zona di peta dan sumbu lebar Archivo belum.

## Ditahan

- Login cukup PIN (Abel 15 Des), daftar P2H baru (menunggu klien), filter laporan per shift, manual book.
