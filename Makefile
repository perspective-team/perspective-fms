# Perspective FMS. Ketik `make` buat liat daftar perintah.
SHELL := /bin/bash
COMPOSE := docker compose
# service per site (worker, simulator, mapconv)
SVC := scripts/site-service.sh
.DEFAULT_GOAL := help

# dibaca sebelum .env menimpanya: site yang disebut orang di perintah, lewat SITE atau FMS_SITE
SITE_DIMINTA := $(firstword $(SITE) $(FMS_SITE))

-include .env
export
# ditulis skrip di tengah jalannya make: nilai lama jangan sampai menimpa isi .env yang baru. FMS_SITE dan
# FMS_REDIS_DB di .env lama tidak dipakai lagi. Disebut langsung: `unexport` tanpa nama mematikan `export` di atas
unexport FMS_SITE FMS_REDIS_DB $(filter FMS_DB_%,$(.VARIABLES))

# isi variabel cuma kalau ditulis di baris perintah make, bukan dari shell atau .env
dari_perintah = $(if $(filter command,$(origin $(1))),$($(1)))

# penerima GPS McEasy ikut menyala kalau secret atau token-nya diisi. Spasi di depan disengaja, disambung ke `web`
INGEST = $(if $(strip $(MCEASY_WEBHOOK_SECRET)$(MCEASY_WEBHOOK_TOKEN)), ingest)

# isi $$ids: site yang diminta lewat SITE, atau semua site aktif
AMBIL_IDS = ids=$$($(SVC) list "$(SITE)") && ids=$$(cut -d' ' -f1 <<<"$$ids")

.PHONY: help cek-stack cek-laptop cek-dev cek-dev-redis cek-image infra-base infra up up-prod dev mapconv mapconv-test down restart logs ps psql redis-cli migrate \
        migrate-status migrate-new db-reset seed seed-prod haul-fill haul-fill-prod user-add user-add-prod reset lan-ip capture check sim-check site-data \
        wbn-data site-up site-down site-add site-import site-db-test brand

help: ## Daftar perintah
	@grep -hE '^[a-zA-Z0-9_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[1m%-15s\033[0m %s\n", $$1, $$2}'

.env:
	@cp .env.example .env && sed -i.bak "s/^SESSION_SECRET=.*/SESSION_SECRET=$$(openssl rand -hex 32)/" .env && rm -f .env.bak \
		&& echo ".env dibuat dari .env.example (SESSION_SECRET acak)"

# ------------------------------------------------------------ jalanin app ---
# Pola sama dengan repo lain: `up` = semua nyala di Docker (build lokal), akhiran `-prod` = buat server.
# cek-laptop dua kali: selagi Redis mati, make dev yang masih jalan tidak terlihat
up: cek-stack cek-laptop infra ## Semua jalan di Docker, build dari kode di laptop (pitching / tes sebelum push)
	@$(SVC) cek-laptop
	$(SVC) images build
	$(COMPOSE) --profile app up -d --build --remove-orphans web$(INGEST)
	$(SVC) up-all
	@$(MAKE) --no-print-directory lan-ip

# image diunduh sebelum migrasi: worker lama cuma sebentar bertemu tabel baru. db dan redis yang sudah jalan tidak
# dibuat ulang sebelum semua pemeriksaan lolos
up-prod: .env cek-stack ## Server: pull image terbaru dari GHCR lalu jalanin (tanpa build, docs/09-deploy.md)
	@for s in db redis; do \
	  [ -n "$$($(COMPOSE) ps -q --status running $$s)" ] || $(COMPOSE) up -d --wait $$s || exit 1; done
	@$(SVC) cek-laptop
	@scripts/site-db.sh has-site
	$(COMPOSE) --profile app pull web
	$(SVC) images pull
	@$(SVC) images cek
	@$(MAKE) --no-print-directory infra-base
	$(COMPOSE) --profile app up -d --no-build --remove-orphans web$(INGEST)
	$(SVC) up-all
	docker image prune -f
	@scripts/site-db.sh cek-isi

# --remove-orphans di bawah tidak boleh menghapus service site milik stack lain
cek-stack:
	@$(SVC) cek-stack

# sebelum build dan sebelum web: web Docker dan web make dev bisa berbagi port tanpa error, lalu yang terbuka versi lama
cek-laptop:
	@$(SVC) cek-laptop

# sebelum mapconv: container dari make up atau make dev lain jangan sampai diganti kalau make dev ini lalu batal
cek-dev:
	@$(SVC) cek-worker
	@$(SVC) cek-laptop "$(SITE)"

# sekali lagi sesudah Redis nyala, alasannya sama dengan di `up`
cek-dev-redis: infra
	@$(SVC) cek-laptop "$(SITE)"

dev: cek-dev cek-dev-redis mapconv ## Develop: web + worker + simulator tiap site di laptop (hot reload), mapconv di Docker: make dev [SITE=mbma]
	pnpm dev

# Mac tidak punya GDAL: konversi peta dasar jalan di container mapconv (image worker). Selalu --build: tag image
# lama dari `make up`/GHCR belum punya GDAL dan dist/mapconv.js. Folder peta di-mount dari data/local/site-maps
# (default SITE_MAPS_DIR web di laptop).
mapconv: infra ## Nyalakan cuma mapconv (konversi peta dasar) tiap site di Docker, folder peta di data/local/site-maps
	@$(AMBIL_IDS) && for id in $$ids; do \
	  mkdir -p data/local/site-maps/$$id && \
	  $(SVC) compose $$id -f infra/compose.dev-mapconv.yml up -d --build mapconv || exit 1; done

# Tes konverter peta butuh GDAL (tidak ada di Mac): jalan di stage `mapconv-test` image worker, pakai DB Docker
# lewat network internal project ini. Di Mac `pnpm test` melewati tes GDAL. Tes memakai site bka dan nomor Redis 15:
# nomor site dibagikan dari yang terkecil, jadi 15 paling akhir terpakai.
mapconv-test: infra ## Tes konverter peta dasar (GDAL) di container
	docker build -f apps/worker/Dockerfile --target mapconv-test -t fms-mapconv-test .
	docker run --rm --network $(or $(COMPOSE_PROJECT_NAME),perspective-fms)_internal \
	  --env-file .env -e FMS_DB_HOST=db -e FMS_DB_PORT=5432 \
	  -e FMS_SITE=bka -e FMS_REDIS_DB=15 -e REDIS_URL=redis://redis:6379 fms-mapconv-test /repo/node_modules/.bin/vitest run src/mapconv

# service site dulu: masih memakai network stack ini
down: cek-stack ## Matiin semua container (data DB tetap aman)
	$(SVC) down-all
	$(COMPOSE) --profile app --profile tools down --remove-orphans

restart: down up ## Matiin lalu nyalain lagi (build lokal)

# ---------------------------------------------------------------- infra ---
infra-base: .env ## PostGIS + Redis + migrasi core dan semua site terdaftar. Tidak pernah membuat site
	$(COMPOSE) up -d --wait db redis
	@scripts/site-db.sh migrate

infra: infra-base ## Laptop: infra-base, lalu site bka kosong kalau belum ada site sama sekali (dipanggil otomatis up, dev, seed)
	@scripts/site-db.sh ensure-site

# set -m: tiap `logs -f` punya grup sendiri, jadi ikut mati waktu Ctrl+C. Database mati: log bersama tetap tampil
logs: ## Liat log semua container (Ctrl+C buat keluar), atau satu site: make logs SITE=mbma
	@if [ -n "$(SITE)" ]; then exec $(SVC) compose "$(SITE)" logs -f --tail=100; fi; \
	$(AMBIL_IDS) || ids=; set -m; \
	trap 'trap - INT TERM EXIT; kill -- $$(jobs -p | sed "s/^/-/") 2>/dev/null; true' INT TERM EXIT; \
	$(COMPOSE) --profile app logs -f --tail=100 </dev/null & \
	for id in $$ids; do $(SVC) compose $$id logs -f --tail=100 </dev/null & done; wait

ps: ## Status container
	$(COMPOSE) --profile app ps
	@$(AMBIL_IDS) && for id in $$ids; do echo "== site $$id"; $(SVC) compose $$id ps || exit 1; done

# akun site itu, bukan superuser: objek milik akun site tidak boleh dibaca sebagai superuser
psql: ## Masuk ke database satu site (psql): make psql SITE=mbma. Tanpa SITE: schema core
	$(if $(SITE),@$(SVC) one "$(SITE)" >/dev/null)
	$(COMPOSE) exec $(if $(SITE),,-e PGOPTIONS="-c search_path=core") db psql -U $(if $(SITE),fms_site_$(SITE),$(or $(POSTGRES_USER),fms)) -d $(or $(FMS_DB_NAME),fms_app)

redis-cli: ## Masuk ke Redis satu site: make redis-cli SITE=mbma. Tanpa SITE: nomor 0 (bersama)
	@b=0; if [ -n "$(SITE)" ]; then b=$$($(SVC) one "$(SITE)") || exit 1; fi; \
	$(COMPOSE) exec redis redis-cli -n $${b#* }

migrate: infra-base ## Jalanin migration yang belum jalan: core, lalu tiap site

migrate-status: ## Cek status migration core dan tiap site
	@scripts/site-db.sh status

migrate-new: ## Bikin file migration baru: make migrate-new name=tambah_kolom_x [SCHEMA=core]
	@test -n "$(name)" || (echo "pakai: make migrate-new name=nama_perubahan" && exit 1)
	$(COMPOSE) run --rm $(if $(filter core,$(SCHEMA)),-e DBMATE_MIGRATIONS_DIR=/db/core) migrate new $(name)

db-reset: .env cek-stack ## HAPUS database (volume) lalu bikin ulang + migrate. Data SEMUA site hilang! Database lama belum diimpor: FORCE=1
	@[ -z "$(SITE_DIMINTA)" ] || { echo "Reset menghapus SEMUA site, bukan cuma $(SITE_DIMINTA), jadi dibatalkan. Mengisi ulang satu site: make seed SITE=$(SITE_DIMINTA)" >&2; exit 1; }
	$(if $(filter 1,$(call dari_perintah,FORCE)),,$(COMPOSE) up -d --wait db)
	$(if $(filter 1,$(call dari_perintah,FORCE)),,@scripts/site-db.sh cek-reset)
	$(SVC) down-all
	$(COMPOSE) --profile app --profile tools down -v --remove-orphans
	$(MAKE) --no-print-directory infra

# ----------------------------------------------------------------- data ---
# Seed mengganti isi DB dan Redis satu site. Worker dan simulator Docker site itu yang lagi jalan di-restart biar nggak
# pegang state lama (yang mati tidak dinyalakan). Web tidak: cache-nya basi paling lama 10 detik. `make dev`: restart sendiri.
# SITE boleh kosong di laptop kalau site aktif cuma satu. `SITE_PROFILE` boleh kosong, kalau diisi harus sama.
# Tiap site punya schema sendiri di database fms_app. Database lama (fms, fms_wbn, ...) dipindah sekali lewat
# `make site-import`. Lihat docs/09-deploy.md.
# Sebelum migrasi: ditolak berarti database juga belum berubah. Diulang di akhir site-add, karena seed bisa beberapa menit
cek-image: .env
	@$(SVC) images cek jalan

# flush cuma kalau site didaftarkan di sini: nomor Redis yang baru dibagikan bisa berisi sisa site lain, sedangkan
# nomor site yang sudah ada berisi datanya sendiri. Web dan ingest dibuat ulang karena .env (password site baru) cuma dibaca waktu itu
site-add: cek-image infra-base ## Buat site baru, isi datanya, nyalakan kalau app Docker jalan: make site-add SITE=mbma
	@ada=$$($(SVC) terdaftar "$(SITE)") || exit 1; \
	if [ -n "$$ada" ]; then scripts/site-db.sh add "$(SITE)" && $(SVC) one "$(SITE)" >/dev/null || exit 1; \
	elif ! { scripts/site-db.sh add "$(SITE)" && $(SVC) flush "$(SITE)"; }; then \
	  [ -z "$$($(SVC) terdaftar "$(SITE)")" ] || \
	    echo "Site $(SITE) sudah terdaftar tapi Redis-nya belum dikosongkan. Bereskan sebab di atas, lalu: scripts/site-service.sh flush $(SITE), baru ulangi make site-add." >&2; \
	  exit 1; \
	fi
	@web=$$($(SVC) web-jalan) && \
	  if [ -z "$$web" ]; then echo "Site $(SITE) siap. Jalankan make up, make dev, atau di server make up-prod."; exit; fi && \
	  $(SVC) images cek jalan && $(COMPOSE) --profile app up -d --no-build --no-deps web$(INGEST) && $(SVC) up "$(SITE)"

site-up: ## Nyalakan worker, simulator, mapconv satu site: make site-up SITE=mbma
	@$(SVC) up "$(SITE)"

site-down: ## Matikan service satu site, site lain tetap jalan: make site-down SITE=mbma
	@$(SVC) down "$(SITE)"

# flush: alasannya sama dengan di site-add. Impor cuma berhasil di site yang masih kosong, jadi tidak ada data live yang hilang
site-import: infra-base ## Pindahkan database lama ke site: make site-import SITE=wbn FROM=fms_wbn [SAME="budi"] [ROLES=core]
	@SAME="$(SAME)" ROLES="$(ROLES)" scripts/site-db.sh import "$(SITE)" "$(FROM)"
	@$(SVC) flush "$(SITE)" || { \
	  echo "Data site $(SITE) sudah masuk tapi Redis-nya belum dikosongkan. Bereskan sebab di atas, lalu: scripts/site-service.sh flush $(SITE)" >&2; exit 1; }

site-db-test: ## Tes skema dan impor multi-site di project Docker terpisah
	@scripts/site-db.test.sh

# Merek (nama + logo di web) dari data/brands, bawaan btp. Menulis FMS_BRAND di .env dan membuat ulang web Docker
# yang jalan (server). make dev: restart sendiri. Tidak perlu seed. Lihat data/brands/README.md.
brand: ## Ganti nama + logo web: make brand BRAND=enigma (balik: BRAND=btp)
	@scripts/brand.sh "$(BRAND)"

# $$b = baris `one`: <id> <nomor redis>
RESTART_SITE = app=$$($(SVC) compose $${b% *} ps --services --status running worker simulator) && \
  if [ -n "$$app" ]; then $(SVC) compose $${b% *} restart $$app; fi

seed: infra ## Isi master data, peta, histori 30 hari satu site (laptop, butuh Node): make seed SITE=mbma. Data site ini hilang!
	@b=$$($(SVC) one "$(SITE_DIMINTA)") && echo "== seed site $${b% *}" && \
	  FMS_SITE=$${b% *} FMS_REDIS_DB=$${b#* } pnpm seed --quick-login=on && $(RESTART_SITE)

seed-prod: infra-base ## Server: seed satu site lewat image worker (tanpa Node): make seed-prod SITE=mbma. Data site ini hilang!
	@test -n "$(SITE_DIMINTA)" || (echo "pakai: make seed-prod SITE=<id>" && exit 1)
	@b=$$($(SVC) one "$(SITE_DIMINTA)") && echo "== seed site $${b% *}" && \
	  $(COMPOSE) --profile tools run --rm -e FMS_SITE=$${b% *} -e FMS_REDIS_DB=$${b#* } $(if $(SITE_PROFILE),-e SITE_PROFILE=$(SITE_PROFILE)) seed && \
	  $(RESTART_SITE)

# Site yang sudah di-seed sebelum ada laporan internal/eksternal: isi kelompok unit + fleet dan plan bulanan yang masih
# kosong dari profil site itu. Tidak menghapus atau menimpa apa pun, aman diulang.
haul-fill: infra ## Laptop: isi kelompok internal/eksternal + plan bulanan tanpa seed ulang: make haul-fill SITE=mbma
	@b=$$($(SVC) one "$(SITE_DIMINTA)") && FMS_SITE=$${b% *} FMS_REDIS_DB=$${b#* } pnpm --filter @fms/db haul

haul-fill-prod: infra-base ## Server: sama dengan haul-fill, lewat image worker: make haul-fill-prod SITE=mbma
	@test -n "$(SITE_DIMINTA)" || (echo "pakai: make haul-fill-prod SITE=<id>" && exit 1)
	@b=$$($(SVC) one "$(SITE_DIMINTA)") && \
	  $(COMPOSE) --profile tools run --rm -e FMS_SITE=$${b% *} -e FMS_REDIS_DB=$${b#* } seed node dist/seed.js haul

# Satu akun dengan password sendiri (mis. developer), tanpa mengosongkan DB. Password lewat env, tidak di repo:
#   read -rs FMS_NEW_PASSWORD; export FMS_NEW_PASSWORD
#   make user-add USERNAME=developer ROLE=developer NAME="Developer"
# SITE boleh kosong kalau site aktif cuma satu. SAME=1: username sudah dipakai di site lain dan orangnya memang sama.
# Argumen wajib dari baris perintah ($(origin) "command line"), bukan dari env atau .env.
define user_add_check
	@test "$(origin USERNAME)" = "command line" -a "$(origin ROLE)" = "command line" -a "$(origin NAME)" = "command line" || \
	  (echo 'pakai: make $@ USERNAME=<id> ROLE=<role> NAME="<nama>" [TITLE="<jabatan>"] [SITE=<id>] [SAME=1]'; exit 1)
	@test -n "$$FMS_NEW_PASSWORD" || \
	  (echo 'FMS_NEW_PASSWORD kosong. Isi dulu: read -rs FMS_NEW_PASSWORD; export FMS_NEW_PASSWORD'; exit 1)
endef
user_add_args = --username="$(USERNAME)" --role="$(ROLE)" --name="$(NAME)" $(if $(TITLE),--title="$(TITLE)") \
  $(if $(filter 1,$(call dari_perintah,SAME)),--same)

user-add: infra ## Laptop: buat/perbarui satu akun: make user-add SITE=.. USERNAME=.. ROLE=.. NAME=".."
	$(user_add_check)
	@b=$$($(SVC) one "$(call dari_perintah,SITE)") && FMS_SITE=$${b% *} pnpm --filter @fms/db user $(user_add_args)

user-add-prod: infra-base ## Server: sama dengan user-add, lewat image worker
	$(user_add_check)
	@b=$$($(SVC) one "$(call dari_perintah,SITE)") && \
	  $(COMPOSE) --profile tools run --rm -e FMS_NEW_PASSWORD -e FMS_SITE=$${b% *} seed node dist/seed.js user $(user_add_args)

reset: db-reset seed ## Reset total: DB kosong, migrate, seed ulang

lan-ip: ## Tampilkan alamat yang dibuka di laptop & tablet (harus satu WiFi)
	@IF=$$(route -n get default 2>/dev/null | awk '/interface:/{print $$2}'); \
	IP=$$( (test -n "$$IF" && ipconfig getifaddr $$IF) 2>/dev/null || ipconfig getifaddr en0 2>/dev/null || hostname -I 2>/dev/null | awk '{print $$1}'); \
	test -n "$$IP" || IP="<IP laptop, cek di System Settings > Network>"; \
	echo ""; \
	PORT=$${WEB_DOCKER_PORT:-$(or $(WEB_PORT),3200)}; \
	echo "  Control room : http://localhost:$$PORT"; \
	{ $(AMBIL_IDS); } 2>/dev/null || ids="<site>"; \
	for id in $$ids; do echo "  Tablet       : http://$$IP:$$PORT/$$id/tablet"; done; \
	echo ""

capture: ## Ambil screenshot otomatis (Playwright) ke output/screenshots
	pnpm capture

check: ## Typecheck + lint + test
	pnpm check

sim-check: ## Jalankan 1 shift simulasi di memori, bandingkan dengan kalibrasi fleets.json
	pnpm sim:check

site-data: ## Generate ulang peta & master data (Python, lihat tools/)
	python3 tools/site/generate_site.py && python3 tools/master/generate_master.py

wbn-data: ## Bersihkan Excel klien WBN (data/source/wbn) jadi JSON di data/profiles/wbn + peta WBN (butuh uv)
	uv run -q --with openpyxl --with xlrd python -I tools/wbn/build_wbn.py --src data/source/wbn --out data/profiles/wbn
	python3 -I tools/wbn/build_wbn_site.py
