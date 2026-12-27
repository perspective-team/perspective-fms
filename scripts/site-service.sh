#!/usr/bin/env bash
# Service per site (worker, simulator, mapconv), satu project compose per site dari docker-compose.site.yml.
#   scripts/site-service.sh list [id]         satu baris per site aktif: <id> <nomor redis>
#   scripts/site-service.sh one [id]          satu baris list. Tanpa id: cuma kalau site aktif tepat satu
#   scripts/site-service.sh terdaftar <id>    isi core.site.is_active: t, f, atau kosong kalau belum terdaftar
#   scripts/site-service.sh images build|pull image worker dan simulator, sekali untuk semua site. Tanpa database
#   scripts/site-service.sh images cek [jalan] gagal kalau image web, worker, dan simulator di mesin ini beda versi atau tidak ada.
#                                             jalan: juga kalau web yang sedang jalan beda versi dengan image itu, dan lolos
#                                             kalau tidak ada web yang jalan. Tanpa database
#   scripts/site-service.sh web-jalan         id container web stack ini, kosong kalau tidak jalan. Tanpa .env
#   scripts/site-service.sh up <id>, up-all   siapkan folder peta, cek versi, nyalakan. Service db dan redis harus sudah nyala
#   scripts/site-service.sh down <id>, down-all   matikan lewat label. Tanpa database dan .env. down <id> gagal kalau tidak ada yang cocok
#   scripts/site-service.sh compose <id> <args...>   docker compose untuk project site itu
#   scripts/site-service.sh flush <id>        kosongkan nomor Redis site itu. Ditolak kalau ada worker site itu yang jalan
#   scripts/site-service.sh cek-worker [id]   gagal kalau worker site itu jalan, di Docker atau lewat make dev. Tanpa id: worker Docker mana pun
#   scripts/site-service.sh cek-laptop [id]   gagal kalau worker atau simulator di luar Docker (make dev) tersambung ke Redis stack ini.
#                                             Dengan id: cuma nomor Redis site itu. Redis mati: lolos, juga tanpa .env. Tanpa id: tanpa database
#   scripts/site-service.sh cek-stack         gagal kalau --remove-orphans di stack ini akan menghapus service site stack lain. Tanpa .env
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
  [ -n "$1" ] || gagal "Sebut site-nya: SITE=<id>"
  local f=packages/shared/src/site-id.ts re
  re=$(sed -n 's|^export const SITE_ID_RE = /\(.*\)/$|\1|p' "$f")
  if [ -z "$re" ] || ! [[ $1 =~ $re ]] || grep -qE "^  '$1',\$" "$f"; then gagal "id site tidak sah: '$1'"; fi
}
cek_env() { [ -f "$ENV_FILE" ] || gagal "$ENV_FILE belum ada: jalankan make .env dulu"; }

# q <sql>: ke database lewat container db
q() {
  local user
  user=${POSTGRES_USER:-$(envget POSTGRES_USER)}
  # </dev/null: tanpa itu exec memakan masukan loop pemanggilnya
  docker compose --env-file "$ENV_FILE" -p "$FMS_STACK" exec -T db psql -q -v ON_ERROR_STOP=1 -U "${user:-fms}" -d "$DB" \
    -tA -F ' ' -c "$1" </dev/null ||
    gagal "Daftar site di database $DB tidak terbaca. Jalankan dulu: make infra, di server make infra-base"
}

list() {
  if [ -n "${FMS_SITE_LIST:-}" ]; then echo "$FMS_SITE_LIST"; return; fi
  q "SELECT id, redis_db FROM core.site WHERE is_active ORDER BY sort, id"
}

# terdaftar <id>, id sudah pasti sah
terdaftar() { q "SELECT is_active FROM core.site WHERE id = '$1'"; }

# baris <id>: baris list site itu, id sudah pasti sah
baris() {
  local daftar status
  daftar=$(list) || return 1
  # nomor kosong atau 0 tidak boleh lolos: itu Redis bersama semua site
  if grep -E "^$1 ([1-9]|1[0-5])\$" <<<"$daftar"; then return; fi
  status=$(terdaftar "$1") || return 1
  [ "$status" != f ] || gagal "Site $1 terdaftar tapi nonaktif di core.site. Kalau mau dipakai lagi, aktifkan lewat make psql: UPDATE core.site SET is_active = true WHERE id = '$1';"
  gagal "Site $1 belum terdaftar: make site-add SITE=$1"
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

# worktree lain bisa punya stack bernama sama dengan project site ini: --remove-orphans akan menghapus db dan web-nya
cek_project() {
  local id="$1" project="$AWALAN-$1" isi
  isi=$(docker ps -a --filter "label=com.docker.compose.project=$project" \
    --format '{{.Label "perspective-fms.stack"}}/{{.Label "perspective-fms.site"}}')
  if [ -n "$isi" ] && grep -qvxF "$FMS_STACK/$id" <<<"$isi"; then
    gagal "Project Docker $project sudah dipakai stack lain, jadi site $id tidak dinyalakan. Ganti COMPOSE_PROJECT_NAME salah satunya."
  fi
}

# arah sebaliknya: nama stack ini sama dengan project site milik stack lain. Project site sendiri tidak pernah bernama begitu
cek_stack() {
  local isi
  isi=$(docker ps -aq --filter "label=com.docker.compose.project=$FMS_STACK" --filter label=perspective-fms.site)
  [ -z "$isi" ] || gagal "Project Docker $FMS_STACK berisi service site milik stack lain, yang akan ikut terhapus. Ganti COMPOSE_PROJECT_NAME di $ENV_FILE."
}

web_jalan() {
  docker ps -q --filter "label=com.docker.compose.project=$FMS_STACK" --filter label=com.docker.compose.service=web \
    --filter label=com.docker.compose.oneoff=False | head -1
}

# images_cek [jalan]: sebelum migrasi dan sebelum web diganti. Image lokal tidak punya label revision: semuanya kosong, jadi lolos
images_cek() {
  local web images i r beda= versi jalan=
  if [ -n "${1:-}" ]; then
    jalan=$(web_jalan)
    [ -n "$jalan" ] || return 0
  fi
  web=$(docker compose --env-file "$ENV_FILE" -p "$FMS_STACK" --profile app config --images web </dev/null | grep -- '-web:')
  images=$(dc_site x 1 x config --images worker simulator </dev/null)
  for i in $web $images; do
    docker image inspect "$i" >/dev/null 2>&1 || gagal "Image $i tidak ada di mesin ini. Jalankan make up-prod, di laptop make up."
  done
  versi=$(rev "$web")
  for i in $web $images; do
    r=$(rev "$i")
    [ "$r" = "$versi" ] || beda=1
    i=${i##*/}; i=${i%:*}
    echo "versi ${i##*-} ${r:-tanpa label}"
  done
  [ -z "$beda" ] || gagal "Image web, worker, dan simulator beda versi, jadi belum ada container web, worker, atau simulator yang diganti. Tunggu workflow \"Build images\" di GitHub hijau semua lalu jalankan make up-prod, atau kunci satu versi lewat FMS_IMAGE_TAG di $ENV_FILE."
  # up-prod yang terputus: image sudah baru, web dan worker site lain masih versi lama
  [ -z "$jalan" ] || [ "$(rev "$jalan")" = "$versi" ] || gagal "Web yang jalan beda versi dengan image di mesin ini. Jalankan make up-prod dulu supaya semua site naik bareng."
}

up() {
  local id="$1" image web images i vol="${FMS_STACK}_site_maps" jalan
  cek_project "$id"
  # koneksi Redis dari service sendiri tidak terbedakan dari make dev, jadi cuma diperiksa kalau service-nya belum jalan
  jalan=$(docker ps --filter "$L_STACK" --filter "label=perspective-fms.site=$id" --format '{{.Label "com.docker.compose.service"}}')
  if grep -qxE 'worker|simulator' <<<"$jalan"; then cek_lama "$id"; else cek_worker "$id"; fi
  image=$(site_compose "$id" config --images worker </dev/null)
  docker volume inspect "$vol" >/dev/null 2>&1 || gagal "Volume $vol belum ada: jalankan make up atau make up-prod dulu"
  # image lokal tidak punya label revision: dua-duanya kosong, jadi lolos
  web=$(web_jalan)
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
  local daftar id rusak= sisa="Tidak ada site yang menyala lengkap."
  daftar=$(list)
  [ -n "$daftar" ] || { echo "Belum ada site aktif, tidak ada yang dinyalakan. Buat dulu: make site-add SITE=<id>"; return; }
  # proses sendiri: set -e tidak berlaku di fungsi yang dipanggil dengan `||`
  for id in $(cut -d' ' -f1 <<<"$daftar"); do
    echo "== site $id"
    if scripts/site-service.sh up "$id"; then sisa="Site lain tetap jalan."; else rusak="$rusak $id"; fi
  done
  [ -z "$rusak" ] || gagal "Gagal menyalakan site:$rusak. $sisa"
}

# matikan <label site> [id]. Dengan id: gagal kalau tidak ada yang cocok. Batas shutdown aplikasi 10 detik (packages/shared/src/runtime.ts)
matikan() {
  local ids
  ids=$(docker ps -aq --filter "$L_STACK" --filter "label=$1")
  [ -n "$ids" ] || [ -z "${2:-}" ] || gagal "Tidak ada service site '$2' di stack $FMS_STACK, tidak ada yang dimatikan. Cek id-nya: make ps"
  echo "stack $FMS_STACK: $(wc -w <<<"$ids" | tr -d ' ') container service site dimatikan"
  [ -n "$ids" ] || return 0
  docker stop -t 15 $ids >/dev/null
  docker rm $ids >/dev/null
}

# service worker bersama dari sebelum ada service per site
worker_lama() {
  docker ps -q --filter "label=com.docker.compose.project=$FMS_STACK" --filter label=com.docker.compose.service=worker \
    --filter label=com.docker.compose.oneoff=False
}

cek_lama() {
  local id="$1" lama site
  lama=$(worker_lama)
  [ -n "$lama" ] || return 0
  site=$(docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' $lama | sed -n 's/^FMS_SITE=//p')
  # site tidak diketahui: dianggap site ini
  if [ -z "$site" ] || grep -qxF "$id" <<<"$site"; then gagal "Worker versi lama masih jalan untuk site $id. Jalankan make down dulu."; fi
}

# nomor Redis yang dipakai worker atau simulator, di Docker maupun make dev. make dev tidak punya container, yang terlihat
# cuma koneksinya. Nama dari createRedis (packages/shared/src/redis.ts)
nomor_klien() {
  docker compose --env-file "$ENV_FILE" -p "$FMS_STACK" exec -T redis redis-cli -e CLIENT LIST </dev/null |
    sed -nE 's/.* name=fms-(worker|simulator)[a-z-]* .* db=([0-9]+) .*/\2/p' | sort -un
}

# tolak_klien <id> <nomor, satu per baris> [sambungan pesan]
tolak_klien() {
  local b
  b=$(baris "$1")
  if grep -qxF "${b#* }" <<<"$2"; then
    gagal "Worker atau simulator site $1 masih tersambung ke Redis (make dev?). Matikan dulu.${3:-}"
  fi
}

# cek_worker [id]
cek_worker() {
  local id="${1:-}" jalan lama klien
  jalan=$(docker ps -q --filter "$L_STACK" --filter "label=perspective-fms.site${id:+=$id}" --filter label=com.docker.compose.service=worker)
  if [ -z "$id" ]; then
    lama=$(worker_lama)
    [ -z "$jalan$lama" ] || gagal "Worker Docker masih jalan, dua worker untuk satu site berarti data diproses dua kali. Jalankan make down dulu."
    return
  fi
  [ -z "$jalan" ] || gagal "Worker site $id masih jalan. Matikan dulu: make site-down SITE=$id"
  cek_lama "$id"
  klien=$(nomor_klien)
  tolak_klien "$id" "$klien"
}

# nomor dari nomor_klien yang bukan milik container stack ini. Dipanggil di dalam $(...), jadi set -e tidak berlaku
nomor_laptop() {
  local klien label isi c svc n punya=
  klien=$(nomor_klien) || return 1
  [ -n "$klien" ] || return 0
  # service per site, lalu worker bersama versi lama: make up memang menggantinya. Tanpa nomor = 0
  for label in "$L_STACK" "label=com.docker.compose.project=$FMS_STACK"; do
    isi=$(docker ps --filter "$label" --format '{{.ID}} {{.Label "com.docker.compose.service"}}') || return 1
    while read -r c svc; do
      case "$svc" in worker|simulator) ;; *) continue ;; esac
      n=$(docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$c" </dev/null | sed -n 's/^FMS_REDIS_DB=//p') || return 1
      punya="$punya ${n:-0}"
    done <<<"$isi"
  done
  for n in $klien; do case " $punya " in *" $n "*) ;; *) echo "$n" ;; esac; done
}

# cek_laptop [id]: sebelum image dibangun dan container aplikasi diganti
cek_laptop() {
  local id="${1:-}" redis nomor
  # make up dan make dev mengulang pemeriksaan ini sesudah db dan Redis dinyalakan dan dimigrasi
  local utuh=" Belum ada image yang dibangun atau container aplikasi yang diganti. Database dan Redis mungkin sudah dinyalakan dan dimigrasi."
  redis=$(docker ps --filter "label=com.docker.compose.project=$FMS_STACK" --filter label=com.docker.compose.service=redis \
    --filter status=running --format '{{.Status}}')
  [ -n "$redis" ] || return 0
  # Redis baru nyala: make dev yang masih jalan mencoba tersambung lagi paling lama tiap 10 detik (packages/shared/src/redis.ts)
  if grep -qE '^Up (Less than a second|1?[0-9] seconds?)' <<<"$redis"; then
    echo "Redis baru menyala, menunggu 11 detik untuk memastikan tidak ada make dev yang masih jalan."
    sleep 11
  fi
  nomor=$(nomor_laptop) ||
    gagal "Redis stack $FMS_STACK tidak bisa diperiksa, jadi belum pasti tidak ada make dev yang jalan. Ulangi, atau jalankan make down dulu."
  [ -n "$nomor" ] || return 0
  if [ -n "$id" ]; then tolak_klien "$id" "$nomor" "$utuh"; return; fi
  gagal "Worker atau simulator di luar Docker masih tersambung ke Redis nomor $(xargs <<<"$nomor") (make dev?). Matikan dulu.$utuh"
}

flush() {
  local b
  b=$(baris "$1")
  cek_worker "$1"
  docker compose --env-file "$ENV_FILE" -p "$FMS_STACK" exec -T redis redis-cli -e -n "${b#* }" FLUSHDB </dev/null
}

case "${1:-}" in
  list) cek_env; if [ -n "${2:-}" ]; then one "$2"; else list; fi ;;
  one) cek_env; one "${2:-}" ;;
  terdaftar) cek_id "${2:-}"; cek_env; terdaftar "$2" ;;
  images)
    case "${2:-}" in build|pull|cek) ;; *) gagal "pakai: images build, images pull, atau images cek" ;; esac
    cek_env
    if [ "$2" = cek ]; then images_cek "${3:-}"; exit; fi
    # nilai isian, supaya jalan sebelum ada site. mapconv memakai image worker
    dc_site x 1 x "$2" worker simulator </dev/null
    ;;
  up) cek_id "${2:-}"; cek_env; up "$2" ;;
  up-all) cek_env; up_all ;;
  down) cek_id "${2:-}"; matikan "perspective-fms.site=$2" "$2" ;;
  down-all) matikan perspective-fms.site ;;
  compose) cek_id "${2:-}"; cek_env; cek_project "$2"; site_compose "${@:2}" ;;
  flush) cek_id "${2:-}"; cek_env; flush "$2" ;;
  cek-worker) [ -z "${2:-}" ] || { cek_id "$2"; cek_env; }; cek_worker "${2:-}" ;;
  cek-laptop) [ -z "${2:-}" ] || { cek_id "$2"; cek_env; }; cek_laptop "${2:-}" ;;
  cek-stack) cek_stack ;;
  web-jalan) web_jalan ;;
  *) gagal "perintah tidak dikenal: ${1:-} (pakai: list [id], one [id], terdaftar <id>, images build|pull|cek, up <id>, up-all, down <id>, down-all, compose <id> <args>, flush <id>, cek-worker [id], cek-laptop [id], cek-stack, web-jalan)" ;;
esac
