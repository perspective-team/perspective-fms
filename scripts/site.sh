#!/usr/bin/env bash
# Pindah site aktif: tiap site punya schema sendiri di database fms_app, jadi data site lain tidak hilang.
#   scripts/site.sh <site> dev    laptop (app dijalankan ulang sendiri: make dev / make up)
#   scripts/site.sh <site> prod   server (app langsung dinyalakan lagi)
# Dipanggil `make site SITE=..` dan `make site-prod SITE=..`. Lihat docs/09-deploy.md bagian Ganti site.
#
# Langkah: (1) migrasi, dan site dibuat + seed kalau belum ada; gagal di sini = app dan site aktif tidak berubah;
# (2) app dimatikan; (3) .env menunjuk ke site baru; (4) sekali saja, .env dari sebelum ada FMS_REDIS_DB: Redis nomor 0
# dikosongkan; (5) app dinyalakan lagi (prod). State live tiap site ada di nomor Redis miliknya, jadi tidak dihapus.
set -euo pipefail

SITE="${1:-}"
MODE="${2:-dev}"
cd "$(dirname "$0")/.."

PROFILES=$(sed -n "s/^export const SITE_PROFILES = \[\(.*\)\] as const/\1/p" packages/shared/src/site-profile.ts | tr -d "'" | tr ',' ' ')
if [ -z "$SITE" ] || ! printf ' %s ' $PROFILES | grep -q " $SITE "; then
  echo "pakai: make site SITE=<site>  (pilihan:$(printf ' %s' $PROFILES))"
  exit 1
fi
if [ "$MODE" != dev ] && [ "$MODE" != prod ]; then
  echo "mode harus dev atau prod"
  exit 1
fi
[ -f .env ] || { echo ".env belum ada: jalankan make infra dulu"; exit 1; }
# satu .env untuk skrip ini, compose, dan site-db.sh
unset FMS_ENV_FILE FMS_SITE FMS_REDIS_DB FMS_DB_NAME FMS_DB_PASSWORD

echo "== db dan redis"
docker compose up -d --wait db redis >/dev/null

# dibaca sebelum migrate, yang ikut mengisi FMS_REDIS_DB
NOMOR_LAMA=$(sed -n 's/^FMS_REDIS_DB=//p' .env)

# (1) `add` aman untuk site yang sudah ada, dan berhenti kalau data lama site ini belum diimpor
scripts/site-db.sh migrate
AKTIF=$(scripts/site-db.sh active 2>/dev/null) || AKTIF=
scripts/site-db.sh add "$SITE"

if [ "$AKTIF" = "$SITE" ] && [ -n "$NOMOR_LAMA" ]; then
  scripts/site-db.sh activate "$SITE"
  echo "Site $SITE sudah aktif."
  if [ "$MODE" = prod ]; then
    docker compose --profile app up -d --no-build
  else
    echo "Jalankan lagi app kalau tadi dimatikan: make dev (atau make up)."
  fi
  exit 0
fi

# (2) app mati dulu: tidak ada proses yang masih menulis ke Redis site lama
echo "== matikan app (site ${AKTIF:-lama})"
docker compose --profile app stop worker simulator web mapconv

# (3)
scripts/site-db.sh activate "$SITE"

# (4) nomor 0 dulu berisi state live semua site. Sekarang cuma versi hak akses dan hitungan percobaan login, yang
# dibuat ulang sendiri. `make dev` lama tidak ikut mati di (2) dan masih menulis ke sana
if [ -z "$NOMOR_LAMA" ]; then
  KLIEN=$(docker compose exec -T redis redis-cli CLIENT LIST </dev/null)
  if grep -q ' name=fms-' <<<"$KLIEN"; then
    echo "PERHATIAN: masih ada aplikasi yang tersambung ke Redis (make dev?), jadi data live versi lama belum dibuang."
    echo "Matikan dulu, lalu: docker compose exec redis redis-cli -n 0 FLUSHDB"
  else
    echo "== buang data live versi lama (redis nomor 0)"
    docker compose exec -T redis redis-cli -n 0 FLUSHDB </dev/null >/dev/null
  fi
fi

# (5)
if [ "$MODE" = prod ]; then
  echo "== nyalakan app"
  docker compose --profile app up -d --no-build
else
  echo "Selesai. Jalankan lagi app: make dev (hentikan dulu yang masih jalan), atau make up kalau pakai Docker penuh."
fi
echo "Site aktif: $SITE"
