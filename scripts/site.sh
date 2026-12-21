#!/usr/bin/env bash
# Pindah site aktif: tiap site punya database sendiri (fms_wbn, fms_mbma, ...), jadi data site lain tidak hilang.
#   scripts/site.sh <site> dev    laptop (seed pakai pnpm, app dijalankan ulang sendiri: make dev / make up)
#   scripts/site.sh <site> prod   server (seed lewat image worker, app langsung dinyalakan lagi)
# Dipanggil `make site SITE=..` dan `make site-prod SITE=..`. Lihat docs/09-deploy.md bagian Ganti site.
#
# Langkah: (1) database lama tanpa nama site (`fms`, sebelum 21 Des) diganti nama jadi fms_<profilnya> dan folder
# peta upload dipindah ke subfolder site, sekali saja; (2) app dimatikan; (3) .env diisi FMS_SITE, APP_DB,
# DATABASE_URL; (4) Redis dikosongkan (state live milik site lama); (5) database site dibuat + migrate + seed
# kalau belum ada, kalau sudah ada cuma migrate; (6) app dinyalakan lagi (prod).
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

envget() { sed -n "s/^$1=//p" .env | tail -1; }
envset() {
  if grep -q "^$1=" .env; then
    # | sebagai pemisah: nilai DATABASE_URL berisi /
    sed -i.bak "s|^$1=.*|$1=$2|" .env && rm -f .env.bak
  else
    printf '%s=%s\n' "$1" "$2" >>.env
  fi
}

PGUSER_=$(envget POSTGRES_USER); PGUSER_=${PGUSER_:-fms}
PGPASS_=$(envget POSTGRES_PASSWORD); PGPASS_=${PGPASS_:-fms_dev_pw}
PGDB_=$(envget POSTGRES_DB); PGDB_=${PGDB_:-fms}
PGPORT_=$(envget POSTGRES_PORT); PGPORT_=${PGPORT_:-5433}
CUR_SITE=$(envget FMS_SITE)
CUR_DB=$(envget APP_DB); CUR_DB=${CUR_DB:-$PGDB_}
TARGET_DB="${PGDB_}_${SITE}"

# compose membaca .env untuk interpolasi, tapi variabel shell menang (Makefile meng-export isi .env lama):
# tiap perintah compose diberi APP_DB dan FMS_SITE eksplisit
compose() { APP_DB="$1" FMS_SITE="$2" docker compose "${@:3}"; }
q() { docker compose exec -T db psql -v ON_ERROR_STOP=1 -U "$PGUSER_" -d "$1" -tAc "$2"; }
db_exists() { [ "$(q postgres "SELECT 1 FROM pg_database WHERE datname = '$1'")" = 1 ]; }
# sudah di-seed = ada baris profil site di database itu (seed yang gagal di tengah tidak menulisnya)
seeded() {
  db_exists "$1" && [ "$(q "$1" "SELECT to_regclass('public.site_setting') IS NOT NULL")" = t ] &&
    [ -n "$(q "$1" "SELECT 1 FROM site_setting WHERE key = 'site_profile'")" ] &&
    [ -n "$(q "$1" "SELECT 1 FROM app_user LIMIT 1")" ]
}
stop_apps() { compose "$CUR_DB" "$CUR_SITE" --profile app stop worker simulator web mapconv >/dev/null 2>&1 || true; }
kick() { q postgres "SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity WHERE datname = '$1' AND pid <> pg_backend_pid()" >/dev/null; }

# folder peta upload: akar volume/folder lama -> subfolder site (uid 1000 = user node di image app)
move_maps() {
  local site="$1"
  if docker volume inspect perspective-fms_site_maps >/dev/null 2>&1; then
    docker run --rm -v perspective-fms_site_maps:/d alpine sh -c \
      "cd /d && mkdir -p '$site' && for x in uploads tiles tmp; do [ -e \"\$x\" ] && mv \"\$x\" '$site'/; done; chown -R 1000:1000 '$site'"
  fi
  if [ -d data/local/site-maps ]; then
    mkdir -p "data/local/site-maps/$site"
    for x in uploads tiles tmp; do
      [ -e "data/local/site-maps/$x" ] && mv "data/local/site-maps/$x" "data/local/site-maps/$site/"
    done
  fi
  return 0
}

echo "== db dan redis"
docker compose up -d --wait db redis >/dev/null

# (1) database lama tanpa nama site: kasih nama site menurut profil yang tersimpan di dalamnya
if [ -z "$CUR_SITE" ] && db_exists "$CUR_DB" && \
   [ "$(q "$CUR_DB" "SELECT to_regclass('public.site_setting') IS NOT NULL")" = t ]; then
  OLD_SITE=$(q "$CUR_DB" "SELECT coalesce((SELECT value->>'id' FROM site_setting WHERE key = 'site_profile'), 'bka')")
  OLD_DB="${PGDB_}_${OLD_SITE}"
  if db_exists "$OLD_DB"; then
    echo "Database $CUR_DB berisi site $OLD_SITE, tapi $OLD_DB juga sudah ada. Cek manual dulu (make psql)."
    exit 1
  fi
  echo "== database lama $CUR_DB (site $OLD_SITE) diganti nama jadi $OLD_DB, data tetap"
  stop_apps
  kick "$CUR_DB"
  q postgres "ALTER DATABASE \"$CUR_DB\" RENAME TO \"$OLD_DB\"" >/dev/null
  move_maps "$OLD_SITE"
  CUR_DB="$OLD_DB"; CUR_SITE="$OLD_SITE"
  envset FMS_SITE "$CUR_SITE"
  envset APP_DB "$CUR_DB"
  envset DATABASE_URL "postgres://$PGUSER_:$PGPASS_@localhost:$PGPORT_/$CUR_DB?sslmode=disable"
fi

if [ "$CUR_SITE" = "$SITE" ] && [ "$CUR_DB" = "$TARGET_DB" ] && [ "${FORCE:-}" != 1 ] && seeded "$TARGET_DB"; then
  echo "Site $SITE sudah aktif (database $TARGET_DB)."
  if [ "$MODE" = prod ]; then
    compose "$TARGET_DB" "$SITE" --profile app up -d --no-build >/dev/null
  else
    echo "Jalankan lagi app kalau tadi dimatikan: make dev (atau make up)."
  fi
  exit 0
fi

# (2) app mati dulu: tidak ada proses yang masih menulis ke database atau Redis site lama
echo "== matikan app (site ${CUR_SITE:-lama})"
stop_apps

# (3) .env menunjuk ke site baru
envset FMS_SITE "$SITE"
envset APP_DB "$TARGET_DB"
envset DATABASE_URL "postgres://$PGUSER_:$PGPASS_@localhost:$PGPORT_/$TARGET_DB?sslmode=disable"

# (4) Redis berisi posisi live, antrean telemetri, dan snapshot simulator site lama
echo "== kosongkan redis"
docker compose exec -T redis redis-cli FLUSHALL >/dev/null

# (5) database site: dbmate membuat database kalau belum ada, lalu migrate
echo "== migrate $TARGET_DB"
compose "$TARGET_DB" "$SITE" --profile tools run --rm migrate --wait up
# belum di-seed (database baru, atau seed sebelumnya gagal di tengah): seed
if ! seeded "$TARGET_DB"; then
  echo "== seed site $SITE (master, peta, histori)"
  if [ "$MODE" = prod ]; then
    compose "$TARGET_DB" "$SITE" --profile app run --rm -e SITE_PROFILE="$SITE" worker node dist/seed.js
  else
    DATABASE_URL="postgres://$PGUSER_:$PGPASS_@localhost:$PGPORT_/$TARGET_DB?sslmode=disable" \
      FMS_SITE="$SITE" SITE_PROFILE="$SITE" pnpm seed
  fi
else
  # simulator dan worker mulai dari state database; Redis kosong dibangun ulang worker
  echo "== database $TARGET_DB sudah ada, data site $SITE dipakai apa adanya"
fi

# (6) app nyala lagi dengan database site baru
if [ "$MODE" = prod ]; then
  echo "== nyalakan app"
  compose "$TARGET_DB" "$SITE" --profile app up -d --no-build
else
  echo "Selesai. Jalankan lagi app: make dev (atau make up kalau pakai Docker penuh)."
fi
echo "Site aktif: $SITE (database $TARGET_DB)"
