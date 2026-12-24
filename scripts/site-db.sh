#!/usr/bin/env bash
# Database fms_app: schema core (akun, role, daftar site) dan satu schema per site dengan akun database sendiri.
#   scripts/site-db.sh migrate      migrasi core, lalu semua site terdaftar (tidak pernah membuat site)
#   scripts/site-db.sh status       status migrasi core dan tiap site
#   scripts/site-db.sh add <site>   buat dan daftarkan site, lalu seed (SEED=0: tanpa seed). Aman diulang
# Butuh Docker dan bash saja (seed di laptop: juga Node). Service db harus sudah nyala.
# FMS_ENV_FILE mengganti .env. Password akun database dibuat di sini dan cuma lewat stdin atau env.
set -euo pipefail
cd "$(dirname "$0")/.."

DB=fms_app
ENV_FILE="${FMS_ENV_FILE:-.env}"
[ -f "$ENV_FILE" ] || { echo "$ENV_FILE belum ada: jalankan make .env dulu" >&2; exit 1; }

# set -e tetap berlaku di dalam fungsi (tidak seperti `migrate_site x || ...`), nama yang gagal disebut di sini
STEP=
selesai() {
  [ $? = 0 ] || [ -z "$STEP" ] || echo "Gagal di $STEP. Perbaiki lalu ulangi perintah yang sama." >&2
}
trap selesai EXIT

envget() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -1; }
envset() {
  if grep -q "^$1=" "$ENV_FILE"; then
    # skrip sed lewat stdin: nilai (password) tidak terlihat di `ps`
    sed -i.bak -f /dev/stdin "$ENV_FILE" <<<"s|^$1=.*|$1=$2|" && rm -f "$ENV_FILE.bak"
  else
    # baris terakhir tanpa newline: jangan sampai menempel ke nilai sebelumnya
    [ -z "$(tail -c1 "$ENV_FILE")" ] || echo >>"$ENV_FILE"
    printf '%s=%s\n' "$1" "$2" >>"$ENV_FILE"
  fi
}

# urutan sama dengan compose: variabel shell menang atas .env
PGUSER_=${POSTGRES_USER:-$(envget POSTGRES_USER)}; PGUSER_=${PGUSER_:-fms}
PGPASS_=${POSTGRES_PASSWORD:-$(envget POSTGRES_PASSWORD)}; PGPASS_=${PGPASS_:-fms_dev_pw}
PGPORT_=${POSTGRES_PORT:-$(envget POSTGRES_PORT)}; PGPORT_=${PGPORT_:-5433}
PROFILES=$(sed -n "s/^export const SITE_PROFILES = \[\(.*\)\] as const/\1/p" packages/shared/src/site-profile.ts | tr -d "'" | tr ',' ' ')

dc() { docker compose --env-file "$ENV_FILE" "$@"; }
# psql sebagai superuser, SQL dari stdin: db_psql <database> [opsi psql]
db_psql() { dc exec -T db psql -q -v ON_ERROR_STOP=1 -U "$PGUSER_" -d "$@"; }
q() { db_psql "$DB" -tAc "$1" </dev/null; }

# aturan yang sama dengan TypeScript, dibaca dari satu berkas
valid_id() {
  local f=packages/shared/src/site-id.ts re
  re=$(sed -n 's|^export const SITE_ID_RE = /\(.*\)/$|\1|p' "$f"); [ -n "$re" ] || return 1
  [[ $1 =~ $re ]] && ! grep -qE "^  '$1',\$" "$f"
}
new_password() { od -An -N24 -tx1 /dev/urandom | tr -d ' \n'; }
pw_key() { echo "FMS_DB_PASSWORD_$(printf '%s' "$1" | tr a-z A-Z)"; }

ensure_db() {
  # volume baru: healthcheck sudah hijau di server sementara initdb (socket saja), tunggu yang asli lewat TCP
  dc exec -T db sh -c 'for i in $(seq 30); do pg_isready -q -h 127.0.0.1 && exit; sleep 1; done; exit 1' </dev/null
  db_psql postgres <<SQL
SELECT 'CREATE DATABASE $DB' WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = '$DB') \gexec
SQL
  db_psql "$DB" <<'SQL'
SET client_min_messages = warning;
CREATE EXTENSION IF NOT EXISTS postgis SCHEMA public;
CREATE SCHEMA IF NOT EXISTS core;
SQL
}

# ensure_role <akun> <key .env> <search_path>
ensure_role() {
  local pw
  pw=$(envget "$2")
  if [ -z "$pw" ]; then
    pw=$(new_password)
    envset "$2" "$pw"
  fi
  db_psql "$DB" -v acc="$1" <<SQL
\set pw '$pw'
SELECT format('CREATE ROLE %I LOGIN', :'acc') WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'acc') \gexec
ALTER ROLE :"acc" PASSWORD :'pw';
ALTER ROLE :"acc" SET search_path = $3;
SQL
}

core_url() { echo "postgres://$PGUSER_:$PGPASS_@db:5432/$DB?sslmode=disable&search_path=core,public"; }
site_url() { echo "postgres://fms_site_$1:$(envget "$(pw_key "$1")")@db:5432/$DB?sslmode=disable&search_path=$1,public"; }

# run_dbmate <url> <folder> [perintah dbmate]
run_dbmate() {
  DATABASE_URL="$1" DBMATE_MIGRATIONS_DIR="$2" dc --profile tools run --rm -T \
    -e DATABASE_URL -e DBMATE_MIGRATIONS_DIR migrate --wait "${3:-migrate}" </dev/null
}

migrate_core() {
  STEP=core
  echo "== core"
  ensure_db
  ensure_role fms_core FMS_DB_PASSWORD_CORE "core, public"
  run_dbmate "$(core_url)" /db/core
  STEP=
}

migrate_site() {
  STEP="site $1"
  echo "== site $1"
  ensure_role "fms_site_$1" "$(pw_key "$1")" "$1, public"
  db_psql "$DB" -v site="$1" <<'SQL'
SET client_min_messages = warning;
SELECT format('CREATE SCHEMA IF NOT EXISTS %I AUTHORIZATION %I', :'site', 'fms_site_' || :'site') \gexec
SQL
  run_dbmate "$(site_url "$1")" /db/migrations
  db_psql "$DB" -1 -v site="$1" -f - <infra/db/site-link.sql >/dev/null
  STEP=
}

sites() { q "SELECT id FROM core.site ORDER BY sort, id"; }

# sudah di-seed = ada baris profil site dan unit (seed yang gagal di tengah tidak menulisnya).
# Superuser tidak pernah SELECT dari objek milik site: isinya bisa view dengan fungsi buatan akun itu
seeded() {
  [ "$(dc exec -T db psql -q -v ON_ERROR_STOP=1 -U "fms_site_$1" -d "$DB" -tAc \
    "SELECT EXISTS (SELECT 1 FROM $1.site_setting WHERE key = 'site_profile') AND EXISTS (SELECT 1 FROM $1.unit)" </dev/null)" = t ]
}

seed_site() {
  echo "== seed site $1 (master, peta, histori)"
  DATABASE_URL="postgres://fms_site_$1:$(envget "$(pw_key "$1")")@localhost:$PGPORT_/$DB?sslmode=disable" \
    FMS_SITE="$1" SITE_PROFILE="$1" pnpm seed
}

add_site() {
  local json="data/profiles/$1/site.json" sitejson
  [ "$1" != bka ] || json=data/master/site.json
  sitejson=$(cat "$json")
  migrate_site "$1"
  STEP="site $1"
  # terakhir: site yang gagal di tengah tidak terdaftar, jadi tidak ikut `migrate` dan `add` tinggal diulang
  db_psql "$DB" -v site="$1" -v sitejson="$sitejson" -f - <infra/db/site-register.sql
  if [ "${SEED:-}" != 0 ] && ! seeded "$1"; then seed_site "$1"; fi
  STEP=
}

case "${1:-}" in
  migrate)
    migrate_core
    ids=$(sites)
    for id in $ids; do migrate_site "$id"; done
    ;;
  status)
    echo "== core"
    run_dbmate "$(core_url)" /db/core status
    ids=$(sites)
    for id in $ids; do
      echo "== site $id"
      run_dbmate "$(site_url "$id")" /db/migrations status
    done
    ;;
  add)
    id="${2:-}"
    valid_id "$id" || { echo "id site tidak boleh dipakai: '$id' (huruf kecil dan angka, 2 sampai 16, bukan nama halaman)" >&2; exit 1; }
    if ! printf ' %s ' $PROFILES | grep -q " $id "; then
      echo "site $id belum punya profil. pilihan:$(printf ' %s' $PROFILES)" >&2
      exit 1
    fi
    add_site "$id"
    ;;
  *)
    echo "perintah tidak dikenal: ${1:-} (pakai: migrate, status, add <site>)" >&2
    exit 1
    ;;
esac
