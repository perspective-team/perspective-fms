# P0: Bootstrap `be-fms` dan `fe-fms` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** dua repo lokal hasil project-template (commit terkunci) dengan gerbang `make check` hijau, Postgres + PostGIS + Redis lokal jalan untuk `be-fms`, dan keputusan arsitektur tercatat sebagai ADR.

**Architecture:** generate dengan `copier copy` dari `gh:delta-anugrah/project-template` di commit `2ae6feb` (bukan tag terbaru). Ekstensi proyek cuma lewat file milik proyek: `compose.fms.yml`, `db/init-fms/`, `project.mk`, `.env.example`, docs. File di `.template-owned` tidak disentuh, kecuali satu perbaikan bug template di tugas 2 yang dicatat untuk dipindah ke template.

**Tech Stack:** copier 9.19.1, Docker 29 (arm64), Postgres 18 + PostGIS 3.6, Redis 7.4, Node 26.12.1, pnpm 12.15.0.

**Spec:** `00-master-plan.md` (D1, D2, D6, D14, bagian 4 dan 5).

## Global Constraints

Semua baris di `00-master-plan.md` bagian 5 berlaku. Tambahan fase ini:

- Lokasi: `/Users/nexiomacbookpro/Desktop/Tools/Perspective/be-fms` dan `/Users/nexiomacbookpro/Desktop/Tools/Perspective/fe-fms`. Kalau folder sudah ada, berhenti dan laporkan (jangan timpa).
- Jawaban copier: `project_name` = `project_slug` = nama repo, `github_owner=perspective-team`, `github_repo` = nama repo, `github_plan=free`, `visibility=private`, `maintainers=marcoabelz`, sisanya default.
- Port lokal: `be-fms` api `4000`, Postgres `5434`, Redis `6381` (repo lama memakai `5433` dan `6380`).

## Review Focus

1. Volume Postgres lama dari percobaan sebelumnya: init (`db/init-fms`) cuma jalan saat volume kosong. Tes: tugas 3 langkah verifikasi memakai `docker compose down` + hapus volume proyek `be-fms_postgres-data` lewat `docker volume rm be-fms_postgres-data` sebelum `make db-up` pertama (cuma volume proyek ini).
2. `make db-check` memakai database scratch: harus ikut punya PostGIS. Tes: tugas 3 langkah 6.
3. `COMPOSE_FILE` di `project.mk` harus terbaca oleh target template (`make db-up`, `make up`). Tes: tugas 3 langkah 5 cek image yang jalan adalah image PostGIS.

---

### Task 1: Generate dua repo

**Files:**
- Create: `/Users/nexiomacbookpro/Desktop/Tools/Perspective/be-fms/**` (hasil copier)
- Create: `/Users/nexiomacbookpro/Desktop/Tools/Perspective/fe-fms/**` (hasil copier)

**Interfaces:**
- Produces: repo git dengan branch `dev`, commit pertama `chore: start from project-template`, `.copier-answers.yml` yang `_commit`-nya menunjuk ke `2ae6feb`.

- [ ] **Step 1: Generate `be-fms`**

Run (dari `/Users/nexiomacbookpro/Desktop/Tools/Perspective`):

```bash
copier copy --trust --defaults --vcs-ref 2ae6feb71bc026c01c68fa798500dc31557b7e96 --data project_name=be-fms --data project_slug=be-fms --data "components=[api, worker]" --data github_owner=perspective-team --data github_repo=be-fms --data github_plan=free --data visibility=private --data maintainers=marcoabelz gh:delta-anugrah/project-template be-fms
```

Expected: exit 0, folder `be-fms/apps/api`, `be-fms/apps/worker`, `be-fms/db/migrations` ada.

- [ ] **Step 2: Generate `fe-fms`**

Run: perintah yang sama dengan `project_name=fe-fms`, `project_slug=fe-fms`, `"components=[web]"`, `github_repo=fe-fms`, tujuan `fe-fms`.

Expected: exit 0, folder `fe-fms/apps/web` ada, tidak ada `apps/api`.

- [ ] **Step 3: Init git + install di tiap repo**

Run di tiap repo, satu perintah per panggilan: `git init -b dev`, `make setup`, `git add -A`, `git commit -m "chore: start from project-template"`.

Expected: `make setup` exit 0; `git log --oneline` satu commit.

- [ ] **Step 4: Cek gerbang awal**

Run: `make check` di tiap repo.

Expected (kalau shell masih Node 24): gagal cuma di `packages/core/src/http/ssrf.test.ts` tes "a host that rebinds to loopback after the check is refused at connect" (`expected 'UNAVAILABLE' to be 'VALIDATION'`). Tugas 2 menjelaskan sebabnya.

### Task 2: Pastikan semua perintah jalan dengan Node 26

Temuan 4 Nov 23:11: tes `ssrf.test.ts` gagal karena shell default MacBook ini Node `24.22.1` (default fnm), sedangkan repo minta `26.12.1` (`.nvmrc`). Dengan `fnm exec --using=26.12.1` tes itu lulus. Bukan bug template, **jangan** ubah `packages/core`.

**Files:**
- Modify: `docs/PROGRESS.md` di dua repo (catatan cara menjalankan)

**Interfaces:**
- Produces: aturan untuk semua fase: setiap perintah `make`, `pnpm`, `node` di `be-fms`/`fe-fms` dijalankan sebagai `fnm exec --using=26.12.1 <perintah>` (fnm tidak pindah versi otomatis di shell agen). Contoh: `fnm exec --using=26.12.1 make check`.

- [ ] **Step 1: Pasang ulang dependency dengan Node 26**

Run di tiap repo: `fnm exec --using=26.12.1 make setup`.
Expected: exit 0, lockfile tidak berubah (`git status --short` kosong).

- [ ] **Step 2: Gerbang**

Run di tiap repo: `fnm exec --using=26.12.1 make check`.
Expected: exit 0 (tes `ssrf` ikut lulus).

- [ ] **Step 3: Buat branch fase**

Run di tiap repo: `git checkout -b feat/p0-bootstrap`.

### Task 3: Infra lokal `be-fms`: PostGIS + Redis

**Files:**
- Create: `be-fms/compose.fms.yml`
- Create: `be-fms/db/init-fms/00-fms-init.sh`
- Modify: `be-fms/project.mk`
- Modify: `be-fms/.env.example`
- Modify: `be-fms/db/README.md` (bagian proyek di akhir file, file ini bukan milik template)

**Interfaces:**
- Produces: `make infra-up` (Postgres PostGIS + Redis sehat), `make infra-down`, `REDIS_PORT` default `6381`, `DB_PORT` default `5434`, `API_PORT` default `4000`. Fase P1 memakai `redis://127.0.0.1:6381` sebagai `REDIS_URL` lokal.

- [ ] **Step 1: Pilih image dan digest**

Run: `docker buildx imagetools inspect imresamu/postgis:18-3.6` dan `docker buildx imagetools inspect redis:7.4-alpine`.
Expected: dua-duanya punya `linux/arm64` dan `linux/amd64`. Catat digest index (`Digest: sha256:...`). Kalau `imresamu/postgis:18-3.6` tidak ada, cek `postgis/postgis:18-3.6` dan pastikan ada `linux/arm64`; pakai yang ada dan tulis alasannya di ADR D6.

- [ ] **Step 2: Tulis `compose.fms.yml`**

Isi wajib:
- `services.postgres.image: <image PostGIS>@sha256:<digest>`
- `services.postgres.volumes`: `./db/init-fms:/docker-entrypoint-initdb.d:ro` (mengganti mount init template karena target sama) dan `./db/init:/template-init:ro`
- `services.postgres.shm_size: 256mb` dan `mem_limit: 1g` (sama dengan repo lama: query paralel butuh shm lebih dari 64 MB)
- `services.redis`: image redis terkunci digest, `command: ["redis-server", "--save", "", "--appendonly", "no"]`, `mem_limit: 512m`, `ports: ["127.0.0.1:${REDIS_PORT:-6381}:6379"]`, healthcheck `redis-cli ping` (interval 2s, timeout 3s, retries 30)
- Komentar baris pertama: kenapa file ini ada (compose.yml milik template)

- [ ] **Step 3: Tulis `db/init-fms/00-fms-init.sh`**

Urutan wajib: (1) `CREATE EXTENSION IF NOT EXISTS postgis;` di database `template1` sebagai `$POSTGRES_USER`, (2) source setiap `/template-init/*.sh` (berurutan) supaya role dan database template dibuat **setelah** `template1` punya PostGIS. `set -euo pipefail`. Komentar satu baris: kenapa urutannya begitu.

- [ ] **Step 4: `project.mk` dan `.env.example`**

`project.mk`: `export COMPOSE_FILE := compose.yml:compose.fms.yml`, `export API_PORT ?= 4000`, `export DB_PORT ?= 5434`, `export REDIS_PORT ?= 6381`; target `infra-up` (`docker compose up --detach --wait postgres redis`), `infra-down` (`docker compose stop postgres redis`), masing-masing dengan komentar `## ...` supaya muncul di `make help`; `test-integration coverage: infra-up` (menambah prasyarat ke target template tanpa mengubah `make/**`).
`.env.example`: `API_PORT=4000` dan kedua URL database ke port `5434` (cuma kunci config yang boleh ada di file ini, jadi `DB_PORT`/`REDIS_PORT` tidak ditulis di sini). Jalankan `make check-env-example`.

- [ ] **Step 5: Verifikasi container**

Run satu per satu: `docker compose down`, `docker volume rm be-fms_postgres-data` (boleh gagal kalau belum ada), `make infra-up`, `docker compose ps --format "{{.Service}} {{.Image}} {{.Health}}"`.
Expected: `postgres <image PostGIS>@... healthy`, `redis redis:7.4-alpine@... healthy`.

- [ ] **Step 6: Verifikasi PostGIS di semua database**

Run: `docker exec be-fms-postgres-1 psql -U postgres -d be-fms -tAc "select postgis_lib_version()"` lalu sama untuk `-d be-fms_test`. Lalu `make db-migrate`.
Expected: dua versi PostGIS `3.6.1`; `db-migrate` menulis ulang `db/schema.sql` dengan tambahan `CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA public;`.
Commit dulu (`git add db/schema.sql compose.fms.yml db/init-fms project.mk .env.example` lalu `git commit -m "feat(infra): add PostGIS and Redis for local development"`), karena `make db-check` membandingkan dengan `db/schema.sql` di `HEAD`. Lalu `make db-check` dan `make test-integration`.
Expected: dua target exit 0.

Status 4 Nov 23:35 (sesi perencanaan): langkah 1 sampai 5 sudah dikerjakan di branch `feat/p0-bootstrap` (`compose.fms.yml`, `db/init-fms/00-fms-init.sh` mode 755, `project.mk`, `.env.example`, container sehat, PostGIS 3.6.1 di `be-fms` dan `be-fms_test`, `make db-migrate` jalan). Docs langkah 7 juga sudah diperbarui lewat sapuan `docs-sweep` (README.md, CLAUDE.md, db/README.md, docs/api.md, docs/DOCS-MAP.md, tests/load/README.md, docs/PROGRESS.md, docs/TODO.md) dan `make format` sudah jalan. Semua belum di-commit: sesi BE mulai dari commit di langkah 6, lalu commit docs di langkah 7. Catatan: script init harus mode 755 seperti `db/init/00-roles.sh`; kalau 644, entrypoint gagal dengan `bad interpreter: Permission denied` dan volume harus dihapus lalu dibuat ulang.

- [ ] **Step 7: Docs + commit**

`db/README.md`: tambah bagian "FMS: PostGIS and Redis" (3 sampai 6 baris: kenapa `compose.fms.yml`, cara extension dibuat, server harus `CREATE EXTENSION postgis` sebagai superuser sebelum migrator jalan).

```bash
git add db/README.md
git commit -m "docs(db): explain the PostGIS and Redis setup"
```

### Task 4: Docs proyek dan ADR

**Files:**
- Modify: `CLAUDE.md` di dua repo (tambah bagian proyek setelah bagian 9; bagian template tidak diubah)
- Modify: `README.md`, `docs/PROGRESS.md`, `docs/TODO.md`, `docs/DOCS-MAP.md` di dua repo
- Create: `docs/adr/0001-*.md` dst. di dua repo

**Interfaces:**
- Produces: tiap repo menjelaskan dirinya dan menunjuk ke rencana di `/Users/nexiomacbookpro/Desktop/Tools/Perspective/perspective-fms/docs/migration/`.

- [ ] **Step 1: ADR**

Pakai format `docs/adr/0000-template.md`. `be-fms`: D1, D2, D3, D4, D5, D6, D7, D8, D11, D12, D13, D14. `fe-fms`: D1, D2, D3, D8, D9, D10, D14. Isi dari `00-master-plan.md` bagian 2, status `Accepted (default, owner to confirm)` untuk yang bertanda [cek Abel].

- [ ] **Step 2: `CLAUDE.md` bagian proyek**

Bagian "10. FMS" berisi: produk apa (dua layar control room + tablet + simulator 38 unit, site fiktif "Site Bukit Arang"), repo pasangannya, rencana migrasi (path absolut di atas), port lokal, aturan domain dari `perspective-fms/CLAUDE.md` yang tetap berlaku (bagian "Aturan data & realtime" dan "Aturan UI", disesuaikan nama file baru), dan "laporan akhir dalam Bahasa Indonesia".

- [ ] **Step 3: README, PROGRESS, TODO, DOCS-MAP**

README: satu paragraf produk + cara jalan lokal (`make infra-up`, `make dev`), sisanya biarkan dari template. PROGRESS: entri P0 (tanggal, yang dikerjakan, hasil tes). TODO: "move to template" (ssrf, project image targets, compose extension point, PostGIS option, Redis option, web-only typed client dari OpenAPI repo lain) + daftar fase P1 sampai P8. DOCS-MAP: baris untuk `compose.fms.yml`, `db/init-fms`, `project.mk`.

- [ ] **Step 4: Gerbang + merge**

Run di tiap repo: `make check`. Untuk `be-fms` juga `make test-integration`.
Expected: semua exit 0.

```bash
git add -A
git commit -m "docs: describe the FMS project, decisions and local setup"
git checkout dev
git merge --no-ff feat/p0-bootstrap -m "chore: merge p0 bootstrap"
```

- [ ] **Step 5: Laporan fase**

Isi kotak centang file ini, tulis hasil di `docs/PROGRESS.md` tiap repo.
