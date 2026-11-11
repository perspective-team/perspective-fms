# P8: Paritas dan siap serah Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `be-fms` + `fe-fms` terbukti bisa semua yang repo lama bisa (e2e 11 skenario, screenshot berdampingan, angka simulasi), jalan penuh dari image Docker, dan punya panduan server untuk Bang Aldyn.

**Architecture:** sesi BE menutup bagian `be-fms` (stack Docker lengkap + simulator, panduan server), sesi FE menutup bagian `fe-fms` (image web, e2e melawan stack Docker `be-fms`, screenshot). Tidak ada deploy dan tidak ada push: Abel yang membuat repo GitHub dan mendorong `dev`.

**Tech Stack:** Docker Compose (profile `full`), Playwright, template `make build`/`make up`/`make smoke`/`make scan`.

**Spec:** `00-master-plan.md` bagian 1 (target selesai), 8, 10, 11; `perspective-fms/docs/08-demo-script.md` (alur demo), `perspective-fms/docs/09-deploy.md` (contoh panduan server lama), `perspective-fms/e2e/` (11 tes lama).

## Global Constraints

Semua baris di `00-master-plan.md` bagian 5 berlaku. Tambahan fase ini:

- Semua perintah di repo baru lewat `fnm exec --using=26.12.1 <perintah>`.
- Nama image lokal: `be-fms-api:local`, `be-fms-worker:local`, `be-fms-migrator:local`, `be-fms-simulator:local`, `fe-fms-web:local`. Nama GHCR nanti: `ghcr.io/perspective-team/be-fms-<target>` dan `ghcr.io/perspective-team/fe-fms-web`.
- Panduan server tidak berisi host, IP, password, atau secret asli; cuma nama variabel dan cara membuatnya.
- Repo lama `perspective-fms` cuma dibaca. Screenshot repo lama diambil dari demo yang sedang jalan atau `make capture` di repo lama, tanpa mengubah kode di sana.

## Review Focus

1. **Urutan nyala di server:** api atau worker naik sebelum migrator selesai atau sebelum extension PostGIS ada. Yang diharapkan: migrator gagal dengan pesan jelas, api/worker menunggu (healthcheck/`depends_on`), tidak ada tabel setengah jadi. Tes: tugas 1 langkah 4 dan panduan tugas 2.
2. **Reverse proxy dua jalur:** `/api/` langsung ke `be-fms` dan sisanya ke `fe-fms`, atau semua lewat `fe-fms`. Dua-duanya harus sama hasilnya untuk cookie, SSE, dan unduhan Excel. Tes: tugas 4 langkah 3 menjalankan e2e dua kali (lewat proxy web dan langsung).
3. **Restart stack di tengah demo:** `make down` lalu `make up` tanpa hapus volume: simulator melanjutkan dari `sim:state`? (Redis tanpa persistence, jadi tidak.) Yang diharapkan dan ditulis di panduan: simulator mulai ulang dari state bersih, data historis di Postgres tetap. Tes: tugas 1 langkah 5.
4. **Memori laptop/server:** stack lengkap harus muat dengan batas memori lama (db 1 GB, redis 512 MB, worker, web, simulator 512 MB sampai 1 GB). Tes: tugas 1 langkah 6 (`docker stats --no-stream`).
5. **Data seed di image:** stack Docker yang baru dibuat harus bisa di-seed tanpa source code di server. Tes: tugas 1 langkah 3.

---

### Task 1 (sesi BE): Stack Docker lengkap `be-fms`

**Files:**
- Modify: `be-fms/compose.fms.yml` (service `simulator` di profile `full`, env `REDIS_URL` untuk api/worker/simulator di jaringan compose, `depends_on` ke `redis` sehat dan `migrator` selesai, batas memori)
- Modify: `be-fms/project.mk` (target `seed-docker`, `stack-up`, `stack-down` kalau belum ada dari P1/P2)
- Test: `be-fms/tools/stack-smoke.mjs` (atau perluas `make smoke` lewat target proyek)

**Interfaces:**
- Consumes: image dari template (`make build`), `apps/simulator/Dockerfile` + `make sim-build` (P2), CLI seed `@be-fms/seed` (P1).
- Produces: `make stack-up` = `make build` + `make sim-build` + `make up` + tunggu sehat; `make seed-docker` = seed lewat image yang membawa `@be-fms/seed`; api di `http://127.0.0.1:4000`.

- [ ] **Step 1: Build semua image**

Run: `fnm exec --using=26.12.1 make build` lalu `fnm exec --using=26.12.1 make sim-build`.
Expected: lima image `be-fms-*:local` ada (`docker image ls be-fms-*`).

- [ ] **Step 2: Nyalakan stack**

Run: `fnm exec --using=26.12.1 make stack-up`.
Expected: `docker compose ps` menunjukkan postgres, redis, api, worker, simulator `healthy` dan migrator `exited (0)`.

- [ ] **Step 3: Seed dari image**

Run: `fnm exec --using=26.12.1 make seed-docker`.
Expected: exit 0; `curl -s http://127.0.0.1:4000/api/health` menjawab status db dan redis `ok`.

- [ ] **Step 4: Urutan nyala salah**

Matikan stack, hapus cuma volume proyek (`docker volume rm be-fms_postgres-data`), lalu jalankan `docker compose up --detach api` (tanpa migrator).
Expected: api tidak menerima trafik sampai migrator selesai (`depends_on: migrator: condition: service_completed_successfully` dari template); catat perilaku persisnya di panduan tugas 2.

- [ ] **Step 5: Restart di tengah jalan**

Run: `fnm exec --using=26.12.1 make down` lalu `fnm exec --using=26.12.1 make stack-up` (volume tetap).
Expected: data Postgres tetap (jumlah baris `cycle` tidak berkurang), simulator mulai lagi, worker lanjut tanpa error di log (`docker compose logs worker --since 2m`).

- [ ] **Step 6: Memori**

Run: `docker stats --no-stream --format "{{.Name}} {{.MemUsage}}"` setelah 10 menit simulasi jalan.
Expected: tiap container di bawah `mem_limit`-nya. Tulis angkanya di `docs/PROGRESS.md`.

- [ ] **Step 7: Smoke + scan**

Run: `fnm exec --using=26.12.1 make smoke` lalu `fnm exec --using=26.12.1 make scan`.
Expected: smoke lulus untuk semua image (non-root, tanpa package manager, sehat, release benar). Scan: tidak ada temuan high/critical yang punya perbaikan; kalau ada, perbaiki dependency dulu, bukan menambah ignore.

- [ ] **Step 8: Commit**

```bash
git add compose.fms.yml project.mk tools/stack-smoke.mjs
git commit -m "feat(infra): run the full be-fms stack with the simulator from images"
```

### Task 2 (sesi BE): Panduan server untuk Bang Aldyn

**Files:**
- Create: `be-fms/docs/server-guide.md`
- Modify: `be-fms/README.md` (tautan), `be-fms/docs/DOCS-MAP.md`

**Interfaces:**
- Produces: panduan yang bisa diikuti tanpa membaca kode. Sesi FE menautkannya dari `fe-fms/docs/server-guide.md` (tugas 5).

- [ ] **Step 1: Tulis panduan**

Isi wajib, berurutan:
1. Gambaran: 6 container (`postgres` PostGIS, `redis`, `migrator` sekali jalan, `api`, `worker`, `simulator`) + `fe-fms-web`, satu origin.
2. Image dan tag (GHCR untuk api/worker/migrator/web; simulator belum di GHCR (D7): cara build lokal di server atau `docker save`/`docker load`).
3. Postgres 18 + PostGIS 3.6 (image multi-arch `imresamu/postgis:18-3.6`), role `migrator` (pemilik skema, `CREATEDB` tidak perlu di server) dan `app` (DML saja), `CREATE EXTENSION postgis` oleh superuser **sebelum** migrator pertama, `shm_size` 256 MB.
4. Redis 7.4 tanpa persistence (alasan: cuma state live).
5. Env per service: tabel nama variabel, contoh nilai aman (`change-me`), mana yang secret. Ambil dari `.env.example`.
6. Urutan nyala: postgres + redis sehat -> migrator (exit 0) -> seed sekali di awal (`make seed-docker` atau perintah `docker run` yang setara) -> worker -> api -> simulator -> web.
7. Reverse proxy: TLS di proxy, `TRUST_PROXY=1` di api dan web, satu domain. Pilihan A semua path ke web (web meneruskan `/api/*`), pilihan B `/api/` langsung ke api (SSE: matikan buffering dan kompresi untuk `/api/stream` dan `/api/tablet/stream`).
8. Batas memori dan healthcheck per container (angka dari tugas 1 langkah 6).
9. Cek setelah nyala: `GET /api/health`, login demo, peta live bergerak.
10. Masalah umum: PostGIS belum ada, migrator gagal, cookie tidak tersimpan (Secure tanpa TLS), SSE putus tiap 60 detik (timeout proxy).

- [ ] **Step 2: Cek ulang dengan stack lokal**

Ikuti langkah 6 dan 9 panduan di stack lokal tugas 1. Perbaiki panduan kalau ada langkah yang beda.

- [ ] **Step 3: Commit**

```bash
git add docs/server-guide.md README.md docs/DOCS-MAP.md
git commit -m "docs: add the server guide for running be-fms from images"
```

### Task 3 (sesi FE): Image web

**Files:**
- Modify: `fe-fms/.env.example` (`BE_API_URL`), `fe-fms/project.mk` (target `stack-web` yang menjalankan image web dengan `BE_API_URL=http://host.docker.internal:4000`)

**Interfaces:**
- Consumes: stack `be-fms` dari tugas 1 di `http://127.0.0.1:4000`.
- Produces: `fe-fms-web:local` di `http://127.0.0.1:3001` yang meneruskan `/api/*` ke `be-fms`.

- [ ] **Step 1: Build + smoke**

Run: `fnm exec --using=26.12.1 make build` lalu `fnm exec --using=26.12.1 make smoke`.
Expected: image `fe-fms-web:local`, smoke lulus.

- [ ] **Step 2: Jalankan melawan stack BE**

Run: `fnm exec --using=26.12.1 make stack-web`, lalu buka `http://127.0.0.1:3001/login` di browser (Playwright MCP).
Expected: login demo berhasil, peta live bergerak, `BE_API_URL` dibaca saat runtime (ganti nilainya tanpa build ulang dan cek hasilnya ikut berubah).

- [ ] **Step 3: Commit**

```bash
git add .env.example project.mk
git commit -m "feat(infra): run the web image against a local be-fms stack"
```

### Task 4 (sesi FE): E2E 11 skenario melawan image

**Files:**
- Create/Modify: `fe-fms/e2e/*.spec.ts` (11 skenario lama dari `perspective-fms/e2e/`, ditulis ulang dengan `test` dari `e2e/fixtures.ts`)
- Modify: `fe-fms/playwright.config.ts` hanya kalau template mengizinkan (cek `.template-owned`), atau target `e2e-stack` di `project.mk`

**Interfaces:**
- Consumes: stack `be-fms` (tugas 1) yang sudah di-seed, image web (tugas 3) atau build produksi lokal.

- [ ] **Step 1: Petakan skenario**

Tulis di `docs/PROGRESS.md` tabel 11 tes lama (nama, apa yang dicek) dan spec baru yang menggantikannya. Tes yang sudah ditulis di P5/P7 cukup ditautkan.

- [ ] **Step 2: Lengkapi spec yang belum ada**

Tiap spec: tanpa `waitForTimeout`, tanpa `only`/`skip`, menunggu state lewat `expect`/locator. Data demo diulang dengan endpoint demo reset `be-fms` sebelum tiap file spec.

- [ ] **Step 3: Jalankan dua kali**

Run: `fnm exec --using=26.12.1 make e2e` dengan `BE_API_URL=http://127.0.0.1:4000` (lewat proxy web), lalu sekali lagi melawan reverse proxy lokal yang mengirim `/api/` langsung ke `be-fms` (Caddy di Docker, config di `tools/e2e-proxy/Caddyfile`).
Expected: 11 skenario lulus di dua cara, desktop dan mobile.

- [ ] **Step 4: Commit**

```bash
git add e2e tools/e2e-proxy project.mk docs/PROGRESS.md
git commit -m "test(e2e): cover the 11 demo scenarios against the be-fms stack"
```

### Task 5 (sesi FE): Screenshot berdampingan + panduan web

**Files:**
- Create: `fe-fms/tools/capture.mjs` (Playwright, viewport 1920x1080 dan 390x844, halaman sama dengan `make capture` repo lama)
- Create: `fe-fms/docs/server-guide.md` (bagian web saja + tautan ke panduan `be-fms`)
- Modify: `fe-fms/docs/PROGRESS.md`

- [ ] **Step 1: Ambil screenshot dua repo**

Repo lama: pakai demo yang sedang jalan di `http://127.0.0.1:3200` (kalau tidak jalan, tulis "tidak diambil" dan alasannya). Repo baru: stack tugas 3. Simpan ke `fe-fms/.capture/<halaman>-{old,new}-<viewport>.png` (folder diabaikan git).

- [ ] **Step 2: Bandingkan**

Per halaman cek: tata letak, warna token (tema gelap control room, terang laporan, tablet siang/malam), tipografi Archivo + `tabular-nums`, teks ID dan EN, ikon status unit, state kosong/memuat/error. Tulis beda yang ditemukan di `docs/PROGRESS.md`; beda yang disengaja (perbaikan) diberi alasan, sisanya diperbaiki atau masuk `docs/TODO.md`.

- [ ] **Step 3: Panduan web + commit**

`docs/server-guide.md`: env `BE_API_URL`, `TRUST_PROXY`, port, healthcheck, tautan ke panduan `be-fms`.

```bash
git add tools/capture.mjs docs/server-guide.md docs/PROGRESS.md
git commit -m "docs: compare screens with the old demo and add the web server guide"
```

### Task 6 (dua sesi): Sapu docs, skill, dan serah terima

**Files:**
- Modify: `README.md`, `CLAUDE.md` bagian proyek, `docs/api.md` (BE), `docs/DOCS-MAP.md`, `docs/TODO.md`, `docs/PROGRESS.md` di tiap repo
- Modify: `perspective-fms/docs/migration/00-master-plan.md` (status), hanya oleh sesi BE dan cuma baris status

- [ ] **Step 1: Sapu docs**

Jalankan agen `docs-sync` di tiap repo (ada di template) dengan daftar file yang berubah sejak `chore: start from project-template`. Perbaiki semua temuan.

- [ ] **Step 2: Skill proyek**

Pastikan skill `port-api-module` (BE) dan `port-web-page` (FE) ada di `.claude/skills/` (dibuat di P3/P5 lewat `write-skill`); kalau belum, buat sekarang. Skill yang berguna untuk proyek lain dicatat di `docs/TODO.md` sebagai "move to template".

- [ ] **Step 3: Gerbang akhir**

Run di `be-fms`: `fnm exec --using=26.12.1 make ci`. Run di `fe-fms`: `fnm exec --using=26.12.1 make ci` dan `fnm exec --using=26.12.1 make e2e`.
Expected: semua exit 0. Yang tidak bisa jalan (misalnya butuh GitHub) ditulis "tidak dijalankan" + alasan.

- [ ] **Step 4: Daftar "Butuh dari Abel"**

Tulis di `docs/PROGRESS.md` tiap repo, siap salin:
1. Buat repo private `perspective-team/be-fms` dan `perspective-team/fe-fms`, lalu `git remote add origin ...` dan `git push -u origin dev` (Abel yang menjalankan; guard template menolak push dari Claude).
2. Setup GitHub sesuai template (rulesets, secrets workflow) kalau P7 template sudah ada; kalau belum, catat.
3. Konfirmasi keputusan bertanda [cek Abel] di master plan (D4, D12, D13).
4. Kirim `be-fms/docs/server-guide.md` ke Bang Aldyn setelah image ada di GHCR.

- [ ] **Step 5: Commit + merge**

```bash
git add -A
git commit -m "docs: hand over the FMS rebuild"
git checkout dev
git merge --no-ff feat/p8-parity-ops -m "chore: merge p8 parity and ops"
```

## Asumsi

- Simulator belum ikut rilis GHCR (D7), jadi panduan server menjelaskan build lokal. Kalau template sudah mendukung target image proyek, tugas 1 dan 2 disesuaikan.
- Reverse proxy lokal untuk e2e pilihan B pakai Caddy di Docker karena paling sedikit konfigurasi; tidak ikut ke server.
