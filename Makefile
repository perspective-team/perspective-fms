# Perspective FMS. Ketik `make` buat liat daftar perintah.
SHELL := /bin/bash
COMPOSE := docker compose
.DEFAULT_GOAL := help

-include .env
export

.PHONY: help up down restart logs ps psql redis-cli migrate migrate-status migrate-new db-reset seed reset \
        dev demo demo-down deploy seed-docker lan-ip capture check sim-check site-data

help: ## Daftar perintah
	@grep -hE '^[a-zA-Z0-9_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[1m%-15s\033[0m %s\n", $$1, $$2}'

.env:
	@cp .env.example .env && echo ".env dibuat dari .env.example"

# ---------------------------------------------------------------- infra ---
up: .env ## Nyalain PostGIS + Redis di Docker, lalu jalanin migration
	$(COMPOSE) up -d --wait db redis
	$(COMPOSE) run --rm migrate

down: ## Matiin semua container (data DB tetap aman)
	$(COMPOSE) --profile app --profile tools down

restart: down up ## Matiin lalu nyalain lagi

logs: ## Liat log semua container (Ctrl+C buat keluar)
	$(COMPOSE) --profile app logs -f --tail=100

ps: ## Status container
	$(COMPOSE) --profile app ps

psql: ## Masuk ke database (psql)
	$(COMPOSE) exec db psql -U $(POSTGRES_USER) -d $(POSTGRES_DB)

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
	$(MAKE) --no-print-directory up

# ------------------------------------------------------------------ app ---
seed: ## Isi master data, peta, dan histori 30 hari (butuh app dari Fase 0)
	pnpm seed

reset: db-reset seed ## Reset total: DB kosong, migrate, seed ulang

dev: up ## Mode develop: web + worker + simulator jalan di laptop (hot reload)
	pnpm dev

demo: up ## Mode pitching: semua service jalan di Docker (build production)
	$(COMPOSE) --profile app up -d --build
	@$(MAKE) --no-print-directory lan-ip

demo-down: ## Matiin mode pitching
	$(COMPOSE) --profile app down

# ---------------------------------------------------------------- server ---
deploy: up ## Server: pull image terbaru dari GHCR lalu jalanin (tanpa build, docs/09-deploy.md)
	$(COMPOSE) --profile app pull worker simulator web
	$(COMPOSE) --profile app up -d --no-build --remove-orphans
	docker image prune -f

seed-docker: up ## Server: seed lewat image worker (tanpa Node). Isi DB diganti, data lama hilang!
	$(COMPOSE) --profile app run --rm worker node dist/seed.js

lan-ip: ## Tampilkan alamat yang dibuka di laptop & tablet (harus satu WiFi)
	@IF=$$(route -n get default 2>/dev/null | awk '/interface:/{print $$2}'); \
	IP=$$( (test -n "$$IF" && ipconfig getifaddr $$IF) 2>/dev/null || ipconfig getifaddr en0 2>/dev/null || hostname -I 2>/dev/null | awk '{print $$1}'); \
	test -n "$$IP" || IP="<IP laptop, cek di System Settings > Network>"; \
	echo ""; \
	echo "  Control room : http://localhost:$(WEB_PORT)"; \
	echo "  Tablet       : http://$$IP:$(WEB_PORT)/tablet"; \
	echo ""

capture: ## Ambil screenshot otomatis (Playwright) ke output/screenshots
	pnpm capture

check: ## Typecheck + lint + test
	pnpm check

sim-check: ## Jalankan 1 shift simulasi di memori, bandingkan dengan kalibrasi fleets.json
	pnpm sim:check

site-data: ## Generate ulang peta & master data (Python, lihat tools/)
	python3 tools/site/generate_site.py && python3 tools/master/generate_master.py
