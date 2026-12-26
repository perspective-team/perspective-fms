# Perspective FMS. Ketik `make` buat liat daftar perintah.
SHELL := /bin/bash
COMPOSE := docker compose
.DEFAULT_GOAL := help

-include .env
export

.PHONY: help infra up up-prod dev mapconv mapconv-test down restart logs ps psql redis-cli migrate migrate-status migrate-new \
        db-reset seed seed-prod haul-fill haul-fill-prod user-add user-add-prod reset lan-ip capture check sim-check site-data wbn-data \
        site site-prod brand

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

up-prod: infra ## Server: pull image terbaru dari GHCR lalu jalanin (tanpa build, docs/09-deploy.md)
	$(COMPOSE) --profile app pull worker simulator web
	$(COMPOSE) --profile app up -d --no-build --remove-orphans
	docker image prune -f

dev: infra mapconv ## Develop: web + worker + simulator jalan di laptop (hot reload), mapconv di Docker
	pnpm dev

# Mac tidak punya GDAL: konversi peta dasar jalan di container mapconv (image worker). Selalu --build: tag image
# lama dari `make up`/GHCR belum punya GDAL dan dist/mapconv.js. Folder peta di-mount dari data/local/site-maps
# (default SITE_MAPS_DIR web di laptop).
mapconv: infra ## Nyalakan cuma mapconv (konversi peta dasar) di Docker, folder peta di data/local/site-maps
	@mkdir -p data/local/site-maps
	$(COMPOSE) -f docker-compose.yml -f infra/compose.dev-mapconv.yml up -d --build mapconv

# Tes konverter peta butuh GDAL (tidak ada di Mac): jalan di stage `mapconv-test` image worker, pakai DB Docker
# lewat network internal project ini. Di Mac `pnpm test` melewati tes GDAL.
mapconv-test: infra ## Tes konverter peta dasar (GDAL) di container
	docker build -f apps/worker/Dockerfile --target mapconv-test -t fms-mapconv-test .
	docker run --rm --network $(or $(COMPOSE_PROJECT_NAME),perspective-fms)_internal \
	  -e DATABASE_URL=postgres://$(or $(POSTGRES_USER),fms):$(or $(POSTGRES_PASSWORD),fms_dev_pw)@db:5432/$(or $(POSTGRES_DB),fms) \
	  -e REDIS_URL=redis://redis:6379 fms-mapconv-test /repo/node_modules/.bin/vitest run src/mapconv

down: ## Matiin semua container (data DB tetap aman)
	$(COMPOSE) --profile app --profile tools down

restart: down up ## Matiin lalu nyalain lagi (build lokal)

# ---------------------------------------------------------------- infra ---
infra: .env ## Cuma PostGIS + Redis + migration (dipanggil otomatis sama up, up-prod, dev)
	$(COMPOSE) up -d --wait db redis
	$(COMPOSE) run --rm migrate

logs: ## Liat log semua container (Ctrl+C buat keluar)
	$(COMPOSE) --profile app logs -f --tail=100

ps: ## Status container
	$(COMPOSE) --profile app ps

psql: ## Masuk ke database site aktif (psql)
	$(COMPOSE) exec db psql -U $(POSTGRES_USER) -d $(or $(APP_DB),$(POSTGRES_DB))

redis-cli: ## Masuk ke Redis
	$(COMPOSE) exec redis redis-cli

migrate: ## Jalanin migration yang belum jalan
	$(COMPOSE) run --rm migrate --wait up

migrate-status: ## Cek status migration
	$(COMPOSE) run --rm migrate status

migrate-new: ## Bikin file migration baru: make migrate-new name=tambah_kolom_x
	@test -n "$(name)" || (echo "pakai: make migrate-new name=nama_perubahan" && exit 1)
	$(COMPOSE) run --rm migrate new $(name)

db-reset: ## HAPUS database (volume) lalu bikin ulang + migrate. Data hilang!
	$(COMPOSE) --profile app --profile tools down -v
	$(MAKE) --no-print-directory infra

# ----------------------------------------------------------------- data ---
# Seed mengganti isi DB dan Redis. App Docker yang lagi jalan di-restart biar nggak pegang state lama
# (`restart` diam aja kalau container-nya belum ada). Mode `make dev`: restart sendiri (Ctrl+C, make dev).
# Profil site: `SITE_PROFILE=wbn make seed` (bka batubara / wbn nikel). Kosong = profil yang tersimpan di DB
# (default bka), jadi seed ulang tidak mengganti profil. Developer juga bisa ganti dari Pengaturan > Umum.
# Tiap site punya database sendiri (fms_wbn, fms_mbma, ...): `make site SITE=mbma` pindah site tanpa menghapus data
# site lain. Pertama kali: database lama `fms` diberi nama site-nya. `SITE_PROFILE` di seed harus sama dengan
# site aktif (FMS_SITE di .env). Lihat docs/09-deploy.md bagian Ganti site.
site: ## Laptop: pindah site aktif, data site lain tetap: make site SITE=mbma
	@scripts/site.sh "$(SITE)" dev

site-prod: ## Server: pindah site aktif lewat image worker, app nyala lagi: make site-prod SITE=mbma
	@scripts/site.sh "$(SITE)" prod

# Merek (nama + logo di web) dari data/brands, bawaan btp. Menulis FMS_BRAND di .env dan membuat ulang web Docker
# yang jalan (server). make dev: restart sendiri. Tidak perlu seed. Lihat data/brands/README.md.
brand: ## Ganti nama + logo web: make brand BRAND=enigma (balik: BRAND=btp)
	@scripts/brand.sh "$(BRAND)"

seed: infra ## Isi master data, peta, histori 30 hari site aktif (laptop, butuh Node). Data site ini hilang!
	pnpm seed
	$(COMPOSE) --profile app restart worker simulator web

seed-prod: infra ## Server: seed site aktif lewat image worker (tanpa Node). Data site ini hilang!
	$(COMPOSE) --profile app run --rm $(if $(SITE_PROFILE),-e SITE_PROFILE=$(SITE_PROFILE)) worker node dist/seed.js
	$(COMPOSE) --profile app restart worker simulator web

# Database yang sudah di-seed sebelum ada laporan internal/eksternal: isi kelompok unit + fleet dan plan bulanan yang
# masih kosong dari profil site aktif. Tidak menghapus atau menimpa apa pun, aman diulang.
haul-fill: infra ## Laptop: isi kelompok internal/eksternal + plan bulanan tanpa seed ulang
	pnpm --filter @fms/db haul

haul-fill-prod: infra ## Server: sama dengan haul-fill, lewat image worker
	$(COMPOSE) --profile app run --rm worker node dist/seed.js haul

# Satu akun dengan password sendiri (mis. developer), tanpa mengosongkan DB. Password lewat env, tidak di repo:
#   read -rs FMS_NEW_PASSWORD; export FMS_NEW_PASSWORD
#   make user-add USERNAME=developer ROLE=developer NAME="Developer"
# Argumen wajib dari baris perintah ($(origin) "command line"), bukan dari env atau .env.
define user_add_check
	@test "$(origin USERNAME)" = "command line" -a "$(origin ROLE)" = "command line" -a "$(origin NAME)" = "command line" || \
	  (echo 'pakai: make $@ USERNAME=<id> ROLE=<role> NAME="<nama>" [TITLE="<jabatan>"]'; exit 1)
	@test -n "$$FMS_NEW_PASSWORD" || \
	  (echo 'FMS_NEW_PASSWORD kosong. Isi dulu: read -rs FMS_NEW_PASSWORD; export FMS_NEW_PASSWORD'; exit 1)
endef

user-add: infra ## Laptop: buat/perbarui satu akun: make user-add USERNAME=.. ROLE=.. NAME=".."
	$(user_add_check)
	pnpm --filter @fms/db user --username="$(USERNAME)" --role="$(ROLE)" --name="$(NAME)" $(if $(TITLE),--title="$(TITLE)")

user-add-prod: infra ## Server: sama dengan user-add, lewat image worker
	$(user_add_check)
	$(COMPOSE) --profile app run --rm -e FMS_NEW_PASSWORD worker node dist/seed.js user \
	  --username="$(USERNAME)" --role="$(ROLE)" --name="$(NAME)" $(if $(TITLE),--title="$(TITLE)")

reset: db-reset seed ## Reset total: DB kosong, migrate, seed ulang

lan-ip: ## Tampilkan alamat yang dibuka di laptop & tablet (harus satu WiFi)
	@IF=$$(route -n get default 2>/dev/null | awk '/interface:/{print $$2}'); \
	IP=$$( (test -n "$$IF" && ipconfig getifaddr $$IF) 2>/dev/null || ipconfig getifaddr en0 2>/dev/null || hostname -I 2>/dev/null | awk '{print $$1}'); \
	test -n "$$IP" || IP="<IP laptop, cek di System Settings > Network>"; \
	echo ""; \
	PORT=$${WEB_DOCKER_PORT:-$(or $(WEB_PORT),3200)}; \
	echo "  Control room : http://localhost:$$PORT"; \
	echo "  Tablet       : http://$$IP:$$PORT/tablet"; \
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
