#!/usr/bin/env bash
# Service per site (worker, simulator, mapconv), satu project compose per site dari docker-compose.site.yml.
#   scripts/site-service.sh list              satu baris per site aktif: <id> <nomor redis>
#   scripts/site-service.sh one [id]          satu baris list. Tanpa id: cuma kalau site aktif tepat satu
#   scripts/site-service.sh images build|pull image worker dan simulator, sekali untuk semua site. Tanpa database
#   scripts/site-service.sh up <id>, up-all   siapkan folder peta, cek versi, nyalakan. Service db harus sudah nyala
#   scripts/site-service.sh down <id>, down-all   matikan lewat label. Tanpa database dan .env
#   scripts/site-service.sh compose <id> <args...>   docker compose untuk project site itu
#   scripts/site-service.sh flush <id>        kosongkan nomor Redis site itu. Ditolak kalau worker Docker-nya jalan
# FMS_ENV_FILE mengganti .env. FMS_SITE_LIST mengganti daftar dari database (untuk tes).
set -euo pipefail
cd "$(dirname "$0")/.."

ENV_FILE="${FMS_ENV_FILE:-.env}"
gagal() { echo "$1" >&2; exit 1; }
envget() { [ ! -f "$ENV_FILE" ] || sed -n "s/^$1=//p" "$ENV_FILE" | tail -1; }
pw_key() { echo "FMS_DB_PASSWORD_$(printf '%s' "$1" | tr a-z A-Z)"; }

# stack = project docker-compose.yml, urutan sama dengan compose: variabel shell menang atas .env
FMS_STACK=${COMPOSE_PROJECT_NAME:-$(envget COMPOSE_PROJECT_NAME)}; FMS_STACK=${FMS_STACK:-perspective-fms}
# `fms` ditolak: project site-nya (fms-<id>) akan sama dengan milik stack bawaan
if ! [[ $FMS_STACK =~ ^[a-z0-9][a-z0-9_-]*$ ]] || [ "$FMS_STACK" = fms ]; then
  gagal "COMPOSE_PROJECT_NAME tidak bisa dipakai: '$FMS_STACK'"
fi
if [ "$FMS_STACK" = perspective-fms ]; then AWALAN=fms; else AWALAN=$FMS_STACK; fi
L_STACK="label=perspective-fms.stack=$FMS_STACK"

# cuma dari .env, sama dengan site-db.sh
DB=$(envget FMS_DB_NAME); DB=${DB:-fms_app}

# aturan yang sama dengan TypeScript, dibaca dari satu berkas
cek_id() {
  local f=packages/shared/src/site-id.ts re
  re=$(sed -n 's|^export const SITE_ID_RE = /\(.*\)/$|\1|p' "$f")
  if [ -z "$re" ] || ! [[ $1 =~ $re ]] || grep -qE "^  '$1',\$" "$f"; then gagal "id site tidak sah: '$1'"; fi
}
cek_env() { [ -f "$ENV_FILE" ] || gagal "$ENV_FILE belum ada: jalankan make .env dulu"; }

list() {
  if [ -n "${FMS_SITE_LIST:-}" ]; then echo "$FMS_SITE_LIST"; return; fi
  local user
  user=${POSTGRES_USER:-$(envget POSTGRES_USER)}
  # </dev/null: tanpa itu exec memakan masukan loop pemanggilnya
  docker compose --env-file "$ENV_FILE" -p "$FMS_STACK" exec -T db psql -q -v ON_ERROR_STOP=1 -U "${user:-fms}" -d "$DB" \
    -tA -F ' ' -c "SELECT id, redis_db FROM core.site WHERE is_active ORDER BY sort, id" </dev/null ||
    gagal "Daftar site di database $DB tidak terbaca. Jalankan dulu: make infra, di server make infra-base"
}

# baris <id>: baris list site itu, id sudah pasti sah
baris() {
  local daftar
  daftar=$(list) || return 1
  # nomor kosong atau 0 tidak boleh lolos: itu Redis bersama semua site
  grep -E "^$1 ([1-9]|1[0-5])\$" <<<"$daftar" || gagal "Site $1 belum terdaftar atau tidak aktif: make site-add SITE=$1"
}

one() {
  local daftar
  if [ -n "${1:-}" ]; then cek_id "$1"; baris "$1"; return; fi
  daftar=$(list)
  if [ -z "$daftar" ] || [ "$(wc -l <<<"$daftar")" -ne 1 ]; then
    gagal "Sebut site-nya: SITE=<id> (pilihan: $(cut -d' ' -f1 <<<"$daftar" | xargs))"
  fi
  echo "$daftar"
}

# dc_site <id> <nomor redis> <password> <args...>. Password lewat env, tidak pernah di argumen perintah
dc_site() {
  local id="$1" nomor="$2" pw="$3" key
  shift 3
  key=$(pw_key "$id")
  FMS_STACK="$FMS_STACK" FMS_SITE="$id" FMS_REDIS_DB="$nomor" FMS_DB_NAME="$DB" SITE_KEY="${key#FMS_DB_PASSWORD_}" SITE_DB_PASSWORD="$pw" \
    docker compose --env-file "$ENV_FILE" -p "$AWALAN-$id" -f docker-compose.site.yml "$@"
}

site_compose() {
  local id="$1" b pw
  shift
  b=$(baris "$id") || return 1 # di dalam $(...) set -e tidak berlaku
  pw=$(envget "$(pw_key "$id")")
  [ -n "$pw" ] || gagal "Password database site $id tidak ada di $ENV_FILE: make site-add SITE=$id"
  dc_site "$id" "${b#* }" "$pw" "$@"
}

rev() { docker inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$1" 2>/dev/null || true; }

up() {
  local id="$1" project="$AWALAN-$1" image web isi images i vol="${FMS_STACK}_site_maps"
  # worktree lain bisa punya stack bernama sama dengan project site ini: --remove-orphans akan menghapus db dan web-nya
  isi=$(docker ps -a --filter "label=com.docker.compose.project=$project" \
    --format '{{.Label "perspective-fms.stack"}}/{{.Label "perspective-fms.site"}}')
  if [ -n "$isi" ] && grep -qvxF "$FMS_STACK/$id" <<<"$isi"; then
    gagal "Project Docker $project sudah dipakai stack lain, jadi site $id tidak dinyalakan. Ganti COMPOSE_PROJECT_NAME salah satunya."
  fi
  image=$(site_compose "$id" config --images worker </dev/null)
  docker volume inspect "$vol" >/dev/null 2>&1 || gagal "Volume $vol belum ada: jalankan make up atau make up-prod dulu"
  # image lokal tidak punya label revision: dua-duanya kosong, jadi lolos
  web=$(docker ps -q --filter "label=com.docker.compose.project=$FMS_STACK" --filter label=com.docker.compose.service=web \
    --filter label=com.docker.compose.oneoff=False | head -1)
  if [ -n "$web" ]; then
    web=$(rev "$web")
    [ "$web" = "$(rev "$image")" ] || gagal "Versi web dan worker beda. Jalankan make up-prod supaya semua naik bareng."
    images=$(site_compose "$id" config --images simulator </dev/null) # ikut mencetak image worker (depends_on)
    for i in $images; do
      [ "$web" = "$(rev "$i")" ] || gagal "Versi web dan simulator beda. Jalankan make up-prod supaya semua naik bareng."
    done
  fi
  # subpath tidak dibuat sendiri oleh Docker. uid 1000 = user node di image app
  docker run --rm --pull never --user 0 --entrypoint sh -v "$vol:/d" "$image" \
    -c 'mkdir -p "/d/$1" && chown 1000:1000 "/d/$1"' sh "$id" </dev/null
  site_compose "$id" up -d --no-build --pull never --remove-orphans </dev/null
}

up_all() {
  local daftar id rusak=
  daftar=$(list)
  [ -n "$daftar" ] || { echo "Belum ada site aktif, tidak ada yang dinyalakan. Buat dulu: make site-add SITE=<id>"; return; }
  # proses sendiri: set -e tidak berlaku di fungsi yang dipanggil dengan `||`
  for id in $(cut -d' ' -f1 <<<"$daftar"); do
    echo "== site $id"
    scripts/site-service.sh up "$id" || rusak="$rusak $id"
  done
  [ -z "$rusak" ] || gagal "Gagal menyalakan site:$rusak. Site lain tetap jalan."
}

# matikan <label site>. Batas shutdown aplikasi 10 detik (packages/shared/src/runtime.ts)
matikan() {
  local ids
  ids=$(docker ps -aq --filter "$L_STACK" --filter "label=$1")
  echo "stack $FMS_STACK: $(wc -w <<<"$ids" | tr -d ' ') container service site dimatikan"
  [ -n "$ids" ] || return 0
  docker stop -t 15 $ids >/dev/null
  docker rm $ids >/dev/null
}

flush() {
  local b jalan
  b=$(baris "$1")
  jalan=$(docker ps -q --filter "$L_STACK" --filter "label=perspective-fms.site=$1" --filter label=com.docker.compose.service=worker)
  [ -z "$jalan" ] || gagal "Worker site $1 masih jalan. Matikan dulu: make site-down SITE=$1"
  docker compose --env-file "$ENV_FILE" -p "$FMS_STACK" exec -T redis redis-cli -e -n "${b#* }" FLUSHDB </dev/null
}

case "${1:-}" in
  list) cek_env; list ;;
  one) cek_env; one "${2:-}" ;;
  images)
    case "${2:-}" in build|pull) ;; *) gagal "pakai: images build atau images pull" ;; esac
    cek_env
    # nilai isian, supaya jalan sebelum ada site. mapconv memakai image worker
    dc_site x 1 x "$2" worker simulator </dev/null
    ;;
  up) cek_id "${2:-}"; cek_env; up "$2" ;;
  up-all) cek_env; up_all ;;
  down) cek_id "${2:-}"; matikan "perspective-fms.site=$2" ;;
  down-all) matikan perspective-fms.site ;;
  compose) cek_id "${2:-}"; cek_env; site_compose "${@:2}" ;;
  flush) cek_id "${2:-}"; cek_env; flush "$2" ;;
  *) gagal "perintah tidak dikenal: ${1:-} (pakai: list, one [id], images build|pull, up <id>, up-all, down <id>, down-all, compose <id> <args>, flush <id>)" ;;
esac
