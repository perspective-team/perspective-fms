# Perspective FMS. Ketik `make` buat liat daftar perintah.
SHELL := /bin/bash
COMPOSE := docker compose
.DEFAULT_GOAL := help

# dibaca sebelum .env menimpanya: site yang disebut orang di perintah, lewat SITE atau FMS_SITE
SITE_DIMINTA := $(SITE) $(FMS_SITE)

-include .env
export
# ditulis skrip di tengah jalannya make: nilai lama jangan sampai menimpa isi .env yang baru.
# FMS_SITE disebut langsung: `unexport` tanpa nama mematikan `export` di atas
unexport FMS_SITE FMS_REDIS_DB $(filter FMS_DB_%,$(.VARIABLES))

# isi variabel cuma kalau ditulis di baris perintah make, bukan dari shell atau .env
dari_perintah = $(if $(filter command,$(origin $(1))),$($(1)))

.PHONY: help infra-base infra up up-prod dev mapconv mapconv-test down restart logs ps psql redis-cli migrate migrate-status migrate-new \
        db-reset seed seed-prod user-add user-add-prod reset lan-ip capture check sim-check site-data wbn-data \
        site site-prod site-add site-import site-db-test brand

help: ## Daftar perintah
	@grep -hE '^[a-zA-Z0-9_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[1m%-15s\033[0m %s\n", $$1, $$2}'

.env:
	@cp .env.example .env && sed -i.bak "s/^SESSION_SECRET=.*/SESSION_SECRET=$$(openssl rand -hex 32)/" .env && rm -f .env.bak \
		&& echo ".env dibuat dari .env.example (SESSION_SECRET acak)"

# ------------------------------------------------------------ jalanin app ---
# Pola sama dengan repo lain: `up` = semua nyala di Docker (build lokal), akhiran `-prod` = buat server.
up: infra ## Semua jalan di Docker, build dari kode di laptop (pitching / tes sebelum push)
	$(COMPOSE) --profile app up -d --build
	@$(MAKE) --no-print-directory lan-ip

up-prod: infra-base ## Server: pull image terbaru dari GHCR lalu jalanin (tanpa build, docs/09-deploy.md)
	@scripts/site-db.sh active >/dev/null
	$(COMPOSE) --profile app pull worker simulator web
	$(COMPOSE) --profile app up -d --no-build --remove-orphans
	docker image prune -f
	@scripts/site-db.sh cek-isi

dev: infra mapconv ## Develop: web + worker + simulator jalan di laptop (hot reload), mapconv di Docker
	pnpm dev

# Mac tidak punya GDAL: konversi peta dasar jalan di container mapconv (image worker). Selalu --build: tag image
# lama dari `make up`/GHCR belum punya GDAL dan dist/mapconv.js. Folder peta di-mount dari data/local/site-maps
# (default SITE_MAPS_DIR web di laptop).
mapconv: infra ## Nyalakan cuma mapconv (konversi peta dasar) di Docker, folder peta di data/local/site-maps
	@mkdir -p data/local/site-maps
	$(COMPOSE) -f docker-compose.yml -f infra/compose.dev-mapconv.yml up -d --build mapconv

# Tes konverter peta butuh GDAL (tidak ada di Mac): jalan di stage `mapconv-test` image worker, pakai DB Docker
# lewat network internal project ini. Di Mac `pnpm test` melewati tes GDAL. Tes memakai site bka dan nomor Redis 15:
# nomor site dibagikan dari yang terkecil, jadi 15 paling akhir terpakai.
mapconv-test: infra ## Tes konverter peta dasar (GDAL) di container
	docker build -f apps/worker/Dockerfile --target mapconv-test -t fms-mapconv-test .
	docker run --rm --network $(or $(COMPOSE_PROJECT_NAME),perspective-fms)_internal \
	  --env-file .env -e FMS_DB_HOST=db -e FMS_DB_PORT=5432 \
	  -e FMS_SITE=bka -e FMS_REDIS_DB=15 -e REDIS_URL=redis://redis:6379 fms-mapconv-test /repo/node_modules/.bin/vitest run src/mapconv

down: ## Matiin semua container (data DB tetap aman)
	$(COMPOSE) --profile app --profile tools down

restart: down up ## Matiin lalu nyalain lagi (build lokal)

# ---------------------------------------------------------------- infra ---
infra-base: .env ## PostGIS + Redis + migrasi core dan semua site terdaftar. Tidak pernah membuat site
	$(COMPOSE) up -d --wait db redis
	@scripts/site-db.sh migrate

infra: infra-base ## Laptop: infra-base, lalu site bka kosong kalau belum ada site sama sekali (dipanggil otomatis up, dev, seed)
	@scripts/site-db.sh ensure-site

logs: ## Liat log semua container (Ctrl+C buat keluar)
	$(COMPOSE) --profile app logs -f --tail=100

ps: ## Status container
	$(COMPOSE) --profile app ps

# akun site aktif, bukan superuser: objek milik akun site tidak boleh dibaca sebagai superuser
psql: ## Masuk ke database site aktif (psql). Belum ada site aktif: schema core
	$(if $(FMS_SITE),@scripts/site-db.sh active >/dev/null)
	$(COMPOSE) exec $(if $(FMS_SITE),,-e PGOPTIONS="-c search_path=core") db psql -U $(if $(FMS_SITE),fms_site_$(FMS_SITE),$(or $(POSTGRES_USER),fms)) -d $(or $(FMS_DB_NAME),fms_app)

redis-cli: ## Masuk ke Redis nomor site aktif (belum ada: nomor 0)
	$(COMPOSE) exec redis redis-cli $(if $(FMS_REDIS_DB),-n $(FMS_REDIS_DB))

migrate: infra-base ## Jalanin migration yang belum jalan: core, lalu tiap site

migrate-status: ## Cek status migration core dan tiap site
	@scripts/site-db.sh status

migrate-new: ## Bikin file migration baru: make migrate-new name=tambah_kolom_x [SCHEMA=core]
	@test -n "$(name)" || (echo "pakai: make migrate-new name=nama_perubahan" && exit 1)
	$(COMPOSE) run --rm $(if $(filter core,$(SCHEMA)),-e DBMATE_MIGRATIONS_DIR=/db/core) migrate new $(name)

db-reset: .env ## HAPUS database (volume) lalu bikin ulang + migrate. Data SEMUA site hilang! Database lama belum diimpor: FORCE=1
	$(if $(filter 1,$(call dari_perintah,FORCE)),,$(COMPOSE) up -d --wait db)
	$(if $(filter 1,$(call dari_perintah,FORCE)),,@scripts/site-db.sh cek-reset $(SITE_DIMINTA))
	$(COMPOSE) --profile app --profile tools down -v
	$(MAKE) --no-print-directory infra

# ----------------------------------------------------------------- data ---
# Seed mengganti isi DB dan Redis. App Docker yang lagi jalan di-restart biar nggak pegang state lama
# (yang mati tidak dinyalakan: container lama bisa masih menunjuk ke database lama). Mode `make dev`: restart sendiri.
# Yang di-seed selalu site aktif (FMS_SITE di .env). `SITE_PROFILE` boleh kosong, kalau diisi harus sama.
# Tiap site punya schema sendiri di database fms_app: `make site SITE=mbma` pindah site tanpa menghapus data site lain.
# Database lama (fms, fms_wbn, ...) dipindah sekali lewat `make site-import`. Lihat docs/09-deploy.md bagian Ganti site.
site-add: infra-base ## Buat site baru dan isi datanya, site aktif tetap: make site-add SITE=mbma
	@scripts/site-db.sh add "$(SITE)"

site-import: infra-base ## Pindahkan database lama ke site: make site-import SITE=wbn FROM=fms_wbn [SAME="budi"] [ROLES=core]
	@SAME="$(SAME)" ROLES="$(ROLES)" scripts/site-db.sh import "$(SITE)" "$(FROM)"

site: ## Laptop: pindah site aktif, data site lain tetap: make site SITE=mbma
	@scripts/site.sh "$(SITE)" dev

site-prod: ## Server: pindah site aktif lewat image worker, app nyala lagi: make site-prod SITE=mbma
	@scripts/site.sh "$(SITE)" prod

site-db-test: ## Tes skema dan impor multi-site di project Docker terpisah
	@scripts/site-db.test.sh

# Merek (nama + logo di web) dari data/brands, bawaan btp. Menulis FMS_BRAND di .env dan membuat ulang web Docker
# yang jalan (server). make dev: restart sendiri. Tidak perlu seed. Lihat data/brands/README.md.
brand: ## Ganti nama + logo web: make brand BRAND=enigma (balik: BRAND=btp)
	@scripts/brand.sh "$(BRAND)"

define restart_app
	@app=$$($(COMPOSE) --profile app ps --services --status running worker simulator web) && \
	  if [ -n "$$app" ]; then $(COMPOSE) --profile app restart $$app; fi
endef

seed: infra ## Isi master data, peta, histori 30 hari site aktif (laptop, butuh Node). Data site ini hilang!
	@scripts/site-db.sh active $(SITE_DIMINTA) >/dev/null
	pnpm seed --quick-login=on
	$(restart_app)

seed-prod: infra-base ## Server: seed site aktif lewat image worker (tanpa Node). Data site ini hilang!
	@scripts/site-db.sh active $(SITE_DIMINTA) >/dev/null
	$(COMPOSE) --profile app run --rm $(if $(SITE_PROFILE),-e SITE_PROFILE=$(SITE_PROFILE)) worker node dist/seed.js
	$(restart_app)

# Satu akun dengan password sendiri (mis. developer), tanpa mengosongkan DB. Password lewat env, tidak di repo:
#   read -rs FMS_NEW_PASSWORD; export FMS_NEW_PASSWORD
#   make user-add USERNAME=developer ROLE=developer NAME="Developer"
# SITE kosong = site aktif. SAME=1: username sudah dipakai di site lain dan orangnya memang sama.
# Argumen wajib dari baris perintah ($(origin) "command line"), bukan dari env atau .env.
define user_add_check
	@test "$(origin USERNAME)" = "command line" -a "$(origin ROLE)" = "command line" -a "$(origin NAME)" = "command line" || \
	  (echo 'pakai: make $@ USERNAME=<id> ROLE=<role> NAME="<nama>" [TITLE="<jabatan>"] [SITE=<id>] [SAME=1]'; exit 1)
	@test -n "$$FMS_NEW_PASSWORD" || \
	  (echo 'FMS_NEW_PASSWORD kosong. Isi dulu: read -rs FMS_NEW_PASSWORD; export FMS_NEW_PASSWORD'; exit 1)
endef
user_add_args = --username="$(USERNAME)" --role="$(ROLE)" --name="$(NAME)" $(if $(TITLE),--title="$(TITLE)") \
  $(if $(call dari_perintah,SITE),--site="$(SITE)") $(if $(filter 1,$(call dari_perintah,SAME)),--same)

user-add: infra ## Laptop: buat/perbarui satu akun: make user-add USERNAME=.. ROLE=.. NAME=".."
	$(user_add_check)
	pnpm --filter @fms/db user $(user_add_args)

user-add-prod: infra-base ## Server: sama dengan user-add, lewat image worker
	@scripts/site-db.sh active >/dev/null
	$(user_add_check)
	$(COMPOSE) --profile app run --rm -e FMS_NEW_PASSWORD worker node dist/seed.js user $(user_add_args)

reset: db-reset seed ## Reset total: DB kosong, migrate, seed ulang

lan-ip: ## Tampilkan alamat yang dibuka di laptop & tablet (harus satu WiFi)
	@IF=$$(route -n get default 2>/dev/null | awk '/interface:/{print $$2}'); \
	IP=$$( (test -n "$$IF" && ipconfig getifaddr $$IF) 2>/dev/null || ipconfig getifaddr en0 2>/dev/null || hostname -I 2>/dev/null | awk '{print $$1}'); \
	test -n "$$IP" || IP="<IP laptop, cek di System Settings > Network>"; \
	echo ""; \
	PORT=$${WEB_DOCKER_PORT:-$(or $(WEB_PORT),3200)}; \
	echo "  Control room : http://localhost:$$PORT"; \
	echo "  Tablet       : http://$$IP:$$PORT/$(or $(FMS_SITE),<site>)/tablet"; \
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
