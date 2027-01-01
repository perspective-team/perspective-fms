#!/usr/bin/env bash
# Tes scripts/site-service.sh, scripts/dev.sh, dan perintah make yang memakainya, tanpa menyalakan container: docker dan
# pnpm diganti pencatat, cuma `compose config` yang asli.
set -euo pipefail
cd "$(dirname "$0")/.."

unset COMPOSE_PROJECT_NAME COMPOSE_FILE COMPOSE_PROFILES FMS_STACK FMS_IMAGE_PREFIX FMS_IMAGE_TAG FMS_DB_NAME
TMP=$(mktemp -d)
DEV=
trap '[ -z "$DEV" ] || kill "$DEV" 2>/dev/null || true; rm -r "$TMP"' EXIT
export DOCKER_ASLI CATATAN="$TMP/docker.log" WEB_REV= SIM_REV=bbb SIM_REV_NANTI= ISI_PROJECT= WORKER_JALAN= TANPA_VOLUME= UP_GAGAL= DB_MATI= KOSONG=
export ISI_STACK= WORKER_LAMA= LAMA_SITE= KLIEN= WEB_NYALA=1 TANPA_SITE= APP_MATI=
export NOMOR_DOCKER= REDIS_BARU= REDIS_RUSAK= KLIEN_NANTI=
export STATUS_SITE= SERVICE_JALAN= TANPA_SERVICE= INFRA_MATI= ADD_GAGAL= IMAGE_HILANG=
DOCKER_ASLI=$(command -v docker)
mkdir "$TMP/bin"
cat >"$TMP/bin/docker" <<'STUB'
#!/usr/bin/env bash
echo "$*" >>"$CATATAN"
case "$*" in
  # Redis stack ini: jalan, atau baru dinyalakan perintah yang sedang dites
  "ps "*service=redis*)
    [ -n "$INFRA_MATI" ] && ! grep -q 'up -d --wait' "$CATATAN" || echo "Up ${REDIS_BARU:-3 hours} (healthy)" ;;
  "compose "*"CLIENT LIST")
    [ -z "$REDIS_RUSAK" ] || exit 1
    echo "$KLIEN"
    if grep -q '^sleep 11$' "$CATATAN"; then echo "$KLIEN_NANTI"; fi ;;
  # container worker dan simulator stack ini, satu per nomor Redis di NOMOR_DOCKER. x = tanpa FMS_REDIS_DB
  "ps "*"{{.ID}} {{.Label"*) echo 'cweb web'; for n in $NOMOR_DOCKER; do echo "nomor$n worker"; done ;;
  "inspect "*Config.Env*" nomorx") echo POSTGRES_PASSWORD=rahasia-super ;;
  "inspect "*Config.Env*" nomor"*) printf 'POSTGRES_PASSWORD=rahasia-super\nFMS_REDIS_DB=%s\n' "$(sed "s,.* nomor,," <<<"$*")" ;;
  "compose "*" config"*) exec "$DOCKER_ASLI" "$@" ;;
  "compose "*" exec "*psql*)
    cat >/dev/null # seperti docker asli: menghabiskan stdin pemanggilnya
    [ -z "$DB_MATI" ] || exit 1
    [ -z "$KOSONG" ] || exit 0
    # status satu site di core.site: t, f, atau kosong. Sesudah `site-db.sh add` pasti terdaftar
    case "$*" in *"SELECT is_active FROM core.site WHERE id"*)
      if [ -z "$STATUS_SITE" ] && grep -q '^site-db.sh add' "$CATATAN"; then echo t; else echo "$STATUS_SITE"; fi
      exit ;;
    esac
    printf 'mbma 2\nwbn 1\n' ;;
  "compose "*" up "*) cat >/dev/null; [ -z "$UP_GAGAL" ] || [[ " $* " != *" -p $UP_GAGAL "* ]] ;;
  "compose ps -q --status running "*) [ -n "$INFRA_MATI" ] || echo infra1 ;;
  "image inspect "*) [ -z "$IMAGE_HILANG" ] || [[ $* != *"-$IMAGE_HILANG:"* ]] ;;
  "volume inspect "*) [ -z "$TANPA_VOLUME" ] ;;
  "ps "*--format*compose.service*) [ -z "$SERVICE_JALAN" ] || echo "$SERVICE_JALAN" ;;
  "ps "*service=web*) [ -z "$WEB_NYALA" ] || printf 'web1\nweb2\n' ;;
  "ps -a "*compose.project=*) [ -z "$ISI_PROJECT" ] || echo "$ISI_PROJECT" ;;
  "ps -aq "*compose.project=*) [ -z "$ISI_STACK" ] || echo asing1 ;;
  "ps "*compose.project=*service=worker*) [ -z "$WORKER_LAMA" ] || echo lama1 ;;
  "inspect "*Config.Env*) printf 'POSTGRES_PASSWORD=rahasia-super\nFMS_SITE=%s\n' "$LAMA_SITE" ;;
  "compose "*" ps --services "*) [ -n "$APP_MATI" ] || printf 'worker\nsimulator\n' ;;
  "ps "*service=worker*) [ -z "$WORKER_JALAN" ] || echo worker1 ;;
  "ps "*) [ -n "$TANPA_SERVICE" ] || printf 'c1\nc2\n' ;;
  "inspect "*" web1") echo "$WEB_REV" ;;
  "inspect "*-web:*) echo "${WEB_IMAGE_REV-bbb}" ;;
  # SIM_REV_NANTI: image diganti orang lain selagi site-add mengisi data
  "inspect "*-simulator:*)
    if [ -n "$SIM_REV_NANTI" ] && grep -q '^site-db.sh add' "$CATATAN"; then echo "$SIM_REV_NANTI"; else echo "$SIM_REV"; fi ;;
  "inspect "*) echo bbb ;;
esac
STUB
cat >"$TMP/bin/sleep" <<'STUB'
#!/usr/bin/env bash
[ "$1" = 11 ] || exec /bin/sleep "$@"
echo "sleep 11" >>"$CATATAN"
STUB
chmod +x "$TMP/bin/docker" "$TMP/bin/sleep"
export PATH="$TMP/bin:$PATH"

export FMS_ENV_FILE="$TMP/env" FMS_SITE_LIST=$'mbma 2\nwbn 1'
cat >"$FMS_ENV_FILE" <<'ISI'
SESSION_SECRET=rahasia-sesi
POSTGRES_PASSWORD=rahasia-super
DEVELOPER_PASSWORD=rahasia-dev
FMS_DB_PASSWORD_CORE=rahasia-inti
FMS_DB_PASSWORD_WBN=rahasia-wbn
FMS_DB_PASSWORD_MBMA=pw-mbma
SIM_SPEED=1
SIM_START_TIME=
ISI

N=0
ok() { N=$((N + 1)); echo "ok   $1"; }
gagal() { echo "GAGAL $1"; printf '%s\n' "${out:-}"; exit 1; }
has() { grep -qF -- "$1" <<<"$out" || gagal "tidak ada: $1"; }
hasnt() { if grep -qF -- "$1" <<<"$out"; then gagal "seharusnya tidak ada: $1"; fi; }
svc() { scripts/site-service.sh "$@"; }
# jalan <args>: harus berhasil. tolak <args>: harus exit 1. Keluaran di $out, panggilan docker di $CATATAN
jalan() { : >"$CATATAN"; out=$(svc "$@" 2>&1) || gagal "seharusnya berhasil: $*"; }
tolak() { local rc=0; : >"$CATATAN"; out=$(svc "$@" 2>&1) || rc=$?; [ "$rc" = 1 ] || gagal "seharusnya exit 1: $* (rc $rc)"; }
dipanggil() { grep -qE -- "$1" "$CATATAN" || { cat "$CATATAN"; gagal "docker tidak dipanggil: $1"; }; }
tidak_dipanggil() { if grep -E -- "$1" "$CATATAN"; then gagal "docker seharusnya tidak dipanggil: $1"; fi; }
# cek_json <nama project> <stack>
cek_json() {
  node -e '
    const a = require("node:assert/strict")
    const [project, stack] = process.argv.slice(1)
    const c = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
    a.equal(c.name, project)
    a.deepEqual(Object.keys(c.services).sort(), ["mapconv", "simulator", "worker"])
    for (const s of Object.values(c.services)) {
      a.equal(s.ports, undefined)
      a.equal(s.labels["perspective-fms.site"], "mbma")
      a.equal(s.labels["perspective-fms.stack"], stack)
    }
    const m = c.services.mapconv
    a.deepEqual(Object.keys(m.networks), ["internal"])
    a.equal(m.volumes.length, 1)
    a.equal(m.volumes[0].target, "/data/site-maps/mbma")
    a.equal(m.volumes[0].volume.subpath, "mbma")
    a.equal(c.networks.shared.name, stack + "_default")
    a.equal(c.networks.internal.name, stack + "_internal")
    a.equal(c.volumes.site_maps.name, stack + "_site_maps")
  ' "$@" <<<"$out" || gagal "config $1"
}

# --------------------------------------------------------- isi compose ---
jalan compose mbma config --format json
has '"FMS_SITE": "mbma"'; has '"FMS_REDIS_DB": "2"'; has '"FMS_DB_PASSWORD_MBMA": "pw-mbma"'
ok "env site"
for s in rahasia-sesi rahasia-super rahasia-dev rahasia-inti rahasia-wbn; do hasnt "$s"; done
ok "tidak ada rahasia lain"
cek_json fms-mbma perspective-fms
ok "project, label, network, dan volume stack bawaan"

COMPOSE_PROJECT_NAME=fms-uji jalan compose mbma config --format json
cek_json fms-uji-mbma fms-uji
hasnt perspective-fms_; has '"LOG_LEVEL": "info"'
sed 's/^SESSION_SECRET=.*/COMPOSE_PROJECT_NAME=fms-uji/' "$FMS_ENV_FILE" >"$TMP/env2"
FMS_ENV_FILE="$TMP/env2" jalan compose mbma config --format json
cek_json fms-uji-mbma fms-uji
COMPOSE_PROJECT_NAME='../x' tolak list
COMPOSE_PROJECT_NAME=fms tolak list
ok "stack lain, dari env dan dari .env"

jalan compose mbma -f infra/compose.dev-mapconv.yml config --format json
node -e '
  const a = require("node:assert/strict")
  const v = JSON.parse(require("node:fs").readFileSync(0, "utf8")).services.mapconv.volumes
  a.equal(v.length, 1)
  a.equal(v[0].type, "bind")
  a.equal(v[0].source, process.cwd() + "/data/local/site-maps/mbma")
  a.equal(v[0].target, "/data/site-maps/mbma")
' <<<"$out" || gagal "override dev"
ok "make dev: folder laptop menggantikan volume"

# -------------------------------------------------------- daftar site ---
tolak compose bka config; has 'make site-add SITE=bka'
sed '/^FMS_DB_PASSWORD_MBMA=/d' "$FMS_ENV_FILE" >"$TMP/env3"
FMS_ENV_FILE="$TMP/env3" tolak compose mbma config; has 'make site-add SITE=mbma'
STATUS_SITE=f tolak one bka; has 'nonaktif di core.site'; hasnt 'make site-add'
STATUS_SITE=f tolak up bka; has 'nonaktif di core.site'; tidak_dipanggil '^compose .* up |^run '
ok "site tidak dikenal, nonaktif, atau tanpa password"
tolak one; has mbma; has wbn
jalan list wbn; [ "$out" = "wbn 1" ] || gagal "list dengan id"
tolak list bka; has 'make site-add SITE=bka'
jalan one wbn; [ "$out" = "wbn 1" ] || gagal "one wbn"
FMS_SITE_LIST='wbn 1' jalan one; [ "$out" = "wbn 1" ] || gagal "one dengan satu site"
ok "one"
for id in '' core '../x' "x' OR 1" MBMA 'm.*'; do
  for c in one-id up down compose flush; do
    [ "$c" = one-id ] && { [ -n "$id" ] || continue; c=one; }
    tolak "$c" "$id"
    [ ! -s "$CATATAN" ] || gagal "docker dipanggil untuk $c '$id'"
  done
done
ok "id yang tidak sah ditolak sebelum menyentuh docker"
FMS_SITE_LIST= jalan list; [ "$out" = $'mbma 2\nwbn 1' ] || gagal "list dari database"
dipanggil '-p perspective-fms exec -T db psql'
DB_MATI=1 FMS_SITE_LIST= tolak up mbma; hasnt 'site-add'
ok "list dari database, dan database mati bukan 'belum terdaftar'"

# ------------------------------------------------------ nyala dan mati ---
WEB_REV=aaa tolak up mbma; has 'Versi web dan worker beda. Jalankan make up-prod supaya semua naik bareng.'
tidak_dipanggil '^compose .* up |^run '
dipanggil '^ps -q .*project=perspective-fms .*service=web .*oneoff=False$'
WEB_REV=bbb SIM_REV=aaa tolak up mbma; has 'Versi web dan simulator beda.'
tidak_dipanggil '^compose .* up |^run '
ok "versi web, worker, simulator beda"
# stack lain bernama fms-mbma = project yang sama dengan site mbma: container tanpa label, stack lain, site lain
for isi in / fms-uji/mbma perspective-fms/wbn $'perspective-fms/mbma\n/'; do
  WEB_REV=bbb ISI_PROJECT=$isi tolak up mbma; has 'fms-mbma'
  tidak_dipanggil '^compose .* up |^run '
done
WEB_REV=bbb ISI_PROJECT=perspective-fms/mbma jalan up mbma; dipanggil '^compose .* up '
# perintah compose langsung (make mapconv) lewat pemeriksaan yang sama
ISI_PROJECT=fms-uji/mbma tolak compose mbma up -d mapconv; has 'fms-mbma'; tidak_dipanggil '^compose .* up '
ok "project milik stack lain tidak diambil alih"
ISI_STACK=1 COMPOSE_PROJECT_NAME=fms-mbma tolak cek-stack; has 'COMPOSE_PROJECT_NAME'
dipanggil '^ps -aq .*compose.project=fms-mbma .*label=perspective-fms.site$'
FMS_ENV_FILE="$TMP/tidak-ada" jalan cek-stack
ok "stack yang bernama sama dengan project site stack lain"
TANPA_VOLUME=1 tolak up mbma; has 'jalankan make up atau make up-prod dulu'
tidak_dipanggil '^compose .* up |^run '
ok "volume peta belum ada"
WEB_REV=bbb jalan up mbma
dipanggil '^run .*--user 0 .*-v perspective-fms_site_maps:/d .* mbma$'
dipanggil '^compose .*-p fms-mbma .*up -d --no-build --pull never --remove-orphans$'
hasnt pw-mbma; tidak_dipanggil 'pw-mbma|rahasia'
COMPOSE_PROJECT_NAME=fms-uji WEB_REV=bbb jalan up mbma
dipanggil '^ps -a --filter label=com.docker.compose.project=fms-uji-mbma '
dipanggil '^ps -q .*project=fms-uji .*service=web'
dipanggil '^run .*-v fms-uji_site_maps:/d .* mbma$'; dipanggil '^compose .*-p fms-uji-mbma .*up -d'
tidak_dipanggil 'perspective-fms_|-p fms-mbma |-p perspective-fms '
ok "up, password tidak ada di argumen dan keluaran"
# daftar dari database (stub menghabiskan stdin), site pertama gagal
WEB_REV=bbb UP_GAGAL=fms-mbma FMS_SITE_LIST= tolak up-all; has 'mbma'
dipanggil '-p fms-mbma .*up -d'; dipanggil '-p fms-wbn .*up -d'; has 'Site lain tetap jalan'
KLIEN="$(printf 'id=1 name=fms-worker x db=%s sub=0\n' 1 2)" tolak up-all; hasnt 'Site lain'; has 'Tidak ada site yang menyala lengkap'
ok "up-all: satu site gagal, yang lain tetap nyala"
KOSONG=1 FMS_SITE_LIST= jalan up-all; has 'make site-add'; tidak_dipanggil '^compose .* up |^run '
ok "up-all tanpa site aktif"

jalan images build; dipanggil '^compose .*build worker simulator$'
FMS_SITE_LIST= DB_MATI=1 jalan images pull; dipanggil '^compose .*pull worker simulator$'; tidak_dipanggil psql
tolak images hapus
ok "images tanpa database"

for stack in perspective-fms fms-uji; do
  for c in 'down mbma' down-all; do
    COMPOSE_PROJECT_NAME=$stack FMS_ENV_FILE="$TMP/tidak-ada" FMS_SITE_LIST= DB_MATI=1 jalan $c
    dipanggil "^ps -aq --filter label=perspective-fms.stack=$stack --filter label=perspective-fms.site$([ "$c" = down-all ] || echo =mbma)\$"
    has "stack $stack: 2 container"
    dipanggil '^stop -t 15 c1 c2$'; dipanggil '^rm c1 c2$'
    tidak_dipanggil '^compose|psql'
  done
done
TANPA_SERVICE=1 tolak down mbma; has mbma; tidak_dipanggil '^(stop|rm) '
TANPA_SERVICE=1 jalan down-all; tidak_dipanggil '^(stop|rm) '
ok "down dan down-all: dua label, tanpa database dan .env"

WORKER_JALAN=1 tolak flush mbma; tidak_dipanggil FLUSHDB
dipanggil '^ps .*label=perspective-fms.stack=perspective-fms .*label=perspective-fms.site=mbma'
jalan flush mbma; dipanggil 'redis-cli -e -n 2 FLUSHDB$'
FMS_SITE_LIST='mbma 0' tolak flush mbma; tidak_dipanggil FLUSHDB
ok "flush"

# worker lama bersama: ditolak kalau site-nya sama atau tidak diketahui
for site in mbma ''; do
  WORKER_LAMA=1 LAMA_SITE=$site tolak flush mbma; has 'make down'; hasnt rahasia; tidak_dipanggil FLUSHDB
done
WORKER_LAMA=1 LAMA_SITE=wbn jalan flush mbma; dipanggil FLUSHDB
dipanggil '^ps .*compose.project=perspective-fms .*service=worker .*oneoff=False$'
# make dev di laptop: cuma terlihat dari koneksi Redis-nya. Web memang tersambung ke nomor yang sama
klien() { echo "id=7 addr=172.18.0.1:5 laddr=172.18.0.2:6379 fd=9 name=$1 age=5 idle=0 flags=N db=$2 sub=0"; }
for n in fms-worker fms-worker-reader fms-simulator; do
  KLIEN=$(klien $n 2) tolak flush mbma; has 'make dev'; tidak_dipanggil FLUSHDB
done
KLIEN="$(klien fms-worker 1)
$(klien fms-worker 12)
$(klien fms-web 2)
$(klien fms-mapconv 2)" jalan flush mbma; dipanggil FLUSHDB
ok "flush ditolak selagi ada worker site itu, di Docker atau di laptop"

# up: service site itu belum jalan (mapconv dari make dev tidak dihitung), jadi make dev diperiksa
for s in '' mapconv; do
  SERVICE_JALAN=$s KLIEN=$(klien fms-worker 2) tolak up mbma; has 'make dev'; tidak_dipanggil '^compose .* up |^run '
done
KLIEN=$(klien fms-worker 1) WEB_REV=bbb jalan up mbma; dipanggil '^compose .* up '
# service sendiri sudah jalan: koneksinya memang ada, tapi worker lama bersama tetap ditolak
SERVICE_JALAN=$'worker\nsimulator' KLIEN=$(klien fms-worker 2) WORKER_JALAN=1 WEB_REV=bbb jalan up mbma; dipanggil '^compose .* up '
for s in '' worker; do
  SERVICE_JALAN=$s WORKER_LAMA=1 LAMA_SITE=mbma tolak up mbma; has 'Worker versi lama'; tidak_dipanggil '^compose .* up |^run '
done
ok "up tidak menyalakan worker kedua"

jalan cek-worker
WORKER_JALAN=1 tolak cek-worker; has 'make down'
dipanggil '^ps -q --filter label=perspective-fms.stack=perspective-fms --filter label=perspective-fms.site --filter'
WORKER_LAMA=1 LAMA_SITE=wbn tolak cek-worker; has 'make down'
ok "cek-worker tanpa id: worker Docker site mana pun"

# worker di luar Docker, tanpa id: nomor Redis yang bukan milik container stack ini
KEDUA="$(klien fms-worker 1)
$(klien fms-simulator 2)"
KLIEN="$(klien fms-web 2)
$(klien fms-mapconv 2)" jalan cek-laptop
KLIEN=$(klien fms-worker 2) tolak cek-laptop; has 'make dev'; has 'nomor 2'
NOMOR_DOCKER='1 2' KLIEN=$KEDUA jalan cek-laptop
NOMOR_DOCKER=1 KLIEN=$KEDUA tolak cek-laptop; has 'nomor 2'; hasnt rahasia
NOMOR_DOCKER=x KLIEN=$(klien fms-worker 0) jalan cek-laptop
dipanggil '^ps .*label=perspective-fms.stack=perspective-fms '; dipanggil '^ps .*compose.project=perspective-fms --format'
REDIS_RUSAK=1 tolak cek-laptop; has 'tidak bisa diperiksa'
# Redis mati: lolos tanpa .env. Redis baru nyala: make dev butuh sampai 10 detik untuk tersambung lagi
INFRA_MATI=1 KLIEN=$KEDUA FMS_ENV_FILE="$TMP/tidak-ada" FMS_SITE_LIST= DB_MATI=1 jalan cek-laptop; tidak_dipanggil 'exec|^sleep'
for t in 'Less than a second' '1 second' '9 seconds' '19 seconds'; do
  REDIS_BARU=$t KLIEN_NANTI=$(klien fms-worker 1) tolak cek-laptop; dipanggil '^sleep 11$'
done
REDIS_BARU='5 seconds' jalan cek-laptop; dipanggil '^sleep 11$'; has 'menunggu 11 detik'
REDIS_BARU='21 seconds' jalan cek-laptop; tidak_dipanggil '^sleep'
KLIEN=$(klien fms-worker 2) jalan cek-laptop wbn
KLIEN=$(klien fms-worker 2) tolak cek-laptop mbma; has 'site mbma masih tersambung'
KLIEN=$(klien fms-worker 2) FMS_SITE_LIST= DB_MATI=1 tolak cek-laptop wbn; has 'tidak terbaca'
ok "cek-laptop: make dev terlihat, container sendiri tidak dihitung"

# -------------------------------------------------------- perintah make ---
# folder tiruan: .env sendiri, site-db.sh dan pnpm cuma mencatat
REPO="$TMP/repo"
mkdir -p "$REPO/scripts" "$REPO/data"
for f in "$PWD"/*; do case "${f##*/}" in scripts | data | node_modules) ;; *) ln -s "$f" "$REPO/" ;; esac; done
for f in "$PWD"/scripts/*; do ln -s "$f" "$REPO/scripts/"; done
rm "$REPO/scripts/site-db.sh"
cat >"$REPO/scripts/site-db.sh" <<'STUB'
#!/usr/bin/env bash
echo "site-db.sh $*" >>"$CATATAN"
case "$1" in add | import) [ -z "$ADD_GAGAL" ] || exit 1 ;; esac
[ "$1" != has-site ] || [ -z "$TANPA_SITE" ]
STUB
cat >"$TMP/bin/pnpm" <<'STUB'
#!/usr/bin/env bash
echo "pnpm $* site=${FMS_SITE-tidak-diisi} redis=${FMS_REDIS_DB-tidak-diisi} pid=$$" >>"$CATATAN"
case "$*" in *" dev") echo "baris log"; exec sleep 300 ;; esac
STUB
chmod +x "$REPO/scripts/site-db.sh" "$TMP/bin/pnpm"
# FMS_SITE lama yang masih tertinggal di .env tidak boleh dipakai siapa pun
{ cat "$FMS_ENV_FILE"; printf 'LEGACY_TABLET_SITE=mbma\nFMS_SITE=bka\nFMS_REDIS_DB=9\nFMS_DB_PASSWORD=rahasia-lama\n'; } >"$REPO/.env"
export FMS_ENV_FILE="$REPO/.env" WEB_REV=bbb WEB_NYALA=
mk() { : >"$CATATAN"; out=$(make --no-print-directory -C "$REPO" "$@" 2>&1 </dev/null) || gagal "make $*"; hasnt rahasia; hasnt pw-mbma; }
mk_tolak() { : >"$CATATAN"; if out=$(make --no-print-directory -C "$REPO" "$@" 2>&1 </dev/null); then gagal "seharusnya ditolak: make $*"; fi; }
# urut <pola...>: semuanya dipanggil, dalam urutan ini
urut() {
  local p n=0 m
  for p in "$@"; do
    m=$(grep -nE -- "$p" "$CATATAN" | cut -d: -f1 | awk -v n="$n" '$1 > n && !x { print; x = 1 }' || true)
    [ -n "$m" ] || { cat "$CATATAN"; gagal "tidak dipanggil, atau urutannya salah: $p"; }
    n=$m
  done
}

out=$(cd "$REPO" && docker compose --profile app --profile tools config --format json)
node -e '
  const a = require("node:assert/strict")
  const c = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
  a.deepEqual(Object.keys(c.services).sort(), ["db", "ingest", "migrate", "redis", "seed", "web"])
  const { web, seed, redis, ingest } = c.services
  for (const k of ["POSTGRES_PASSWORD", "DATABASE_URL", "DEVELOPER_PASSWORD", "FMS_SITE", "FMS_REDIS_DB"]) a.equal(web.environment[k], "", k)
  a.equal(web.environment.LEGACY_TABLET_SITE, "mbma")
  a.equal(web.environment.FMS_DB_PASSWORD_WBN, "rahasia-wbn")
  a.equal(seed.environment.POSTGRES_PASSWORD, "")
  a.equal(seed.environment.DEVELOPER_PASSWORD, "rahasia-dev")
  a.match(seed.image, /-worker:/)
  // penerima GPS dibuka ke internet lewat reverse proxy: tanpa rahasia yang tidak dipakai, port cuma di mesin ini
  for (const k of ["POSTGRES_PASSWORD", "DATABASE_URL", "SESSION_SECRET", "DEVELOPER_PASSWORD", "FMS_SITE", "FMS_REDIS_DB"])
    a.equal(ingest.environment[k], "", k)
  a.match(ingest.image, /-worker:/)
  a.deepEqual(ingest.ports.map((p) => p.host_ip), ["127.0.0.1"])
  a.equal(Number(redis.mem_limit), 1024 ** 3)
' <<<"$out" || { out=; gagal "docker-compose.yml"; }
ok "compose bersama: tanpa service site, web tanpa site bawaan dan rahasia skrip"

mk up
urut '^ps -aq .*compose.project=perspective-fms ' 'up -d --wait db redis' 'site-db.sh migrate' 'site-db.sh ensure-site' \
  ' build worker simulator$' '^compose --profile app up -d --build --remove-orphans web$' '-p fms-mbma .*up -d' '-p fms-wbn .*up -d'
has '/mbma/tablet'; has '/wbn/tablet'
ISI_STACK=1 mk_tolak up; tidak_dipanggil '^compose '
UTUH='^(run|stop|rm) |site-db.sh|^compose .*(up|build|pull) |FLUSHDB' # tidak ada yang dibangun, diganti, atau dimigrasi
KLIEN=$KEDUA mk_tolak up; has 'make dev'; tidak_dipanggil "$UTUH"
NOMOR_DOCKER='1 2' KLIEN=$KEDUA SERVICE_JALAN=worker mk up; dipanggil '-p fms-wbn .*up -d'
# Redis mati selagi make dev jalan: baru terlihat sesudah db dan redis nyala
INFRA_MATI=1 mk up; urut 'up -d --wait db redis' ' build worker simulator$'
INFRA_MATI=1 KLIEN=$KEDUA mk_tolak up; has 'make dev'; dipanggil 'up -d --wait db redis'; dipanggil 'site-db.sh migrate'
has 'Belum ada image yang dibangun'; has 'mungkin sudah dinyalakan dan dimigrasi'; hasnt 'atau diganti'
tidak_dipanggil ' build |--profile app up|-p fms-'
# penerima GPS McEasy cuma menyala kalau secret atau token-nya diisi
for v in MCEASY_WEBHOOK_SECRET MCEASY_WEBHOOK_TOKEN; do
  mk up $v=abc; dipanggil '^compose --profile app up -d --build --remove-orphans web ingest$'
  mk up-prod $v=abc; dipanggil '^compose --profile app up -d --no-build --remove-orphans web ingest$'
  WEB_NYALA=1 mk site-add SITE=mbma $v=abc; dipanggil '^compose --profile app up -d --no-build --no-deps web ingest$'
done
ok "make up"
mk up-prod
urut 'site-db.sh has-site' '^compose --profile app pull web$' ' pull worker simulator$' 'site-db.sh migrate' \
  '^compose --profile app up -d --no-build --remove-orphans web$' '-p fms-mbma .*up -d' '-p fms-wbn .*up -d' '^image prune' 'site-db.sh cek-isi'
tidak_dipanggil ensure-site
[ "$(grep -nE 'up -d --wait|has-site' "$CATATAN" | head -1 | cut -d: -f2-)" = 'site-db.sh has-site' ] || gagal "db yang sudah jalan disentuh sebelum has-site"
INFRA_MATI=1 mk up-prod; urut 'up -d --wait db$' 'up -d --wait redis$' 'site-db.sh has-site'
KLIEN=$KEDUA mk_tolak up-prod; has 'make dev'; tidak_dipanggil "$UTUH"
INFRA_MATI=1 KLIEN=$KEDUA mk_tolak up-prod; has 'make dev'; tidak_dipanggil 'pull|--profile app|site-db.sh'
TANPA_SITE=1 mk_tolak up-prod; tidak_dipanggil 'pull|--profile app|migrate'
for v in 'SIM_REV=aaa' 'WEB_IMAGE_REV=aaa' 'WEB_IMAGE_REV='; do
  (export "$v"; mk_tolak up-prod; has 'Build images'; has FMS_IMAGE_TAG; dipanggil ' pull worker simulator$'
    tidak_dipanggil 'site-db.sh migrate|(^| )up -d')
done
SIM_REV=aaa mk_tolak up-prod; has 'simulator aaa'
# up-prod memang mengganti web yang jalan dengan versi lain
out=$(WEB_NYALA=1 WEB_REV=aaa "$REPO/scripts/site-service.sh" images cek 2>&1) || gagal "images cek membandingkan web yang jalan"
for i in web worker simulator; do
  IMAGE_HILANG=$i mk_tolak up-prod; has "perspective-fms-$i:latest tidak ada"; tidak_dipanggil 'site-db.sh migrate|(^| )up -d'
done
ok "make up-prod"
mk down
urut '^ps -aq .*compose.project=perspective-fms ' '^stop -t 15 ' '^rm ' '^compose --profile app --profile tools down --remove-orphans$'
DB_MATI=1 mk down
ISI_STACK=1 mk_tolak down; tidak_dipanggil '^(stop|rm|compose) '
mk db-reset
urut 'site-db.sh cek-reset' '^stop ' '^compose --profile app --profile tools down -v --remove-orphans$' 'site-db.sh ensure-site'
for t in db-reset reset; do
  mk_tolak $t SITE=mbma FORCE=1; has 'SEMUA site'; has 'make seed SITE=mbma'; tidak_dipanggil '^(stop|rm|compose|pnpm) '
done
mk db-reset FORCE=1; dipanggil 'down -v'
ok "make down dan db-reset: service site dulu"

mk site-up SITE=mbma; dipanggil '-p fms-mbma .*up -d'; tidak_dipanggil '-p fms-wbn .*up -d'
mk site-down SITE=mbma; dipanggil '^ps -aq .*label=perspective-fms.site=mbma$'
for t in site-up site-down seed-prod; do mk_tolak $t; has 'SITE='; tidak_dipanggil '^(stop|rm) |^compose .*(up -d --no-build| run )'; done
mk site-add SITE=mbma
urut 'site-db.sh add mbma' 'redis-cli -e -n 2 FLUSHDB'; tidak_dipanggil '-p fms-mbma .*up -d'; has 'make up,'; has 'make up-prod'
# web membaca password site baru cuma waktu container-nya dibuat
WEB_NYALA=1 mk site-add SITE=mbma
urut 'SELECT is_active' 'site-db.sh add mbma' 'redis-cli -e -n 2 FLUSHDB' '^compose --profile app up -d --no-build --no-deps web$' '-p fms-mbma .*up -d'
# versi dibandingkan sebelum migrasi: ditolak berarti belum ada yang berubah
WEB_NYALA=1 SIM_REV=aaa mk_tolak site-add SITE=mbma; has 'Build images'; has 'make up-prod'; tidak_dipanggil "$UTUH"
WEB_NYALA=1 IMAGE_HILANG=worker mk_tolak site-add SITE=mbma; has 'worker:latest tidak ada'; tidak_dipanggil "$UTUH"
IMAGE_HILANG=worker mk site-add SITE=mbma; tidak_dipanggil '^image inspect'
# image lokal sudah lebih baru dari web yang jalan: up-prod yang terputus
WEB_NYALA=1 WEB_REV=aaa mk_tolak site-add SITE=mbma; has 'Web yang jalan'; has 'make up-prod'; tidak_dipanggil "$UTUH"
# beda versi baru ketahuan di akhir: site sudah ada, jadi pesannya cuma soal container
WEB_NYALA=1 SIM_REV_NANTI=aaa mk_tolak site-add SITE=mbma; dipanggil 'FLUSHDB'; tidak_dipanggil 'up -d --no-build'
has 'belum ada container web, worker, atau simulator yang diganti'; hasnt 'belum ada yang diganti'
# site-add pertama di laptop baru: .env belum ada
cp .env.example "$REPO/"; mv "$REPO/.env" "$TMP/env-simpan"; mk cek-image; [ -f "$REPO/.env" ] || gagal "cek-image tidak membuat .env"; mv "$TMP/env-simpan" "$REPO/.env"
WORKER_JALAN=1 WEB_NYALA=1 mk_tolak site-add SITE=mbma; tidak_dipanggil 'FLUSHDB|up -d --no-build'
has 'scripts/site-service.sh flush mbma'
ADD_GAGAL=1 mk_tolak site-add SITE=mbma; tidak_dipanggil FLUSHDB; has 'scripts/site-service.sh flush mbma'
# site yang sudah terdaftar: Redis-nya berisi data site itu sendiri
STATUS_SITE=t mk site-add SITE=mbma; tidak_dipanggil FLUSHDB
STATUS_SITE=t WEB_NYALA=1 SERVICE_JALAN=worker WORKER_JALAN=1 KLIEN=$(klien fms-worker 2) mk site-add SITE=mbma
urut 'no-deps web$' '-p fms-mbma .*up -d'; tidak_dipanggil FLUSHDB
STATUS_SITE=t ADD_GAGAL=1 mk_tolak site-add SITE=mbma; hasnt 'site-service.sh flush'
STATUS_SITE=f WEB_NYALA=1 mk_tolak site-add SITE=bka; has 'nonaktif di core.site'; tidak_dipanggil 'FLUSHDB|up -d --no-build'
FMS_SITE_LIST= DB_MATI=1 mk_tolak site-add SITE=mbma; tidak_dipanggil 'site-db.sh add|FLUSHDB'
# volume Redis bertahan dari percobaan sebelumnya, jadi nomor yang dibagikan impor juga bisa berisi sisa
mk site-import SITE=mbma FROM=fms_mbma; urut 'site-db.sh import mbma fms_mbma' 'redis-cli -e -n 2 FLUSHDB'
ADD_GAGAL=1 mk_tolak site-import SITE=mbma FROM=fms_mbma; tidak_dipanggil FLUSHDB
WORKER_JALAN=1 mk_tolak site-import SITE=mbma FROM=fms_mbma; tidak_dipanggil FLUSHDB; has 'scripts/site-service.sh flush mbma'
ok "make site-up, site-down, site-add, site-import"

mk_tolak seed; has 'SITE=<id>'; tidak_dipanggil pnpm
mk seed SITE=mbma
urut '^pnpm seed --quick-login=on site=mbma redis=2 ' '-p fms-mbma .*restart worker simulator$'; tidak_dipanggil 'FLUSHDB|restart.*web'
APP_MATI=1 mk seed SITE=wbn; dipanggil '^pnpm seed --quick-login=on site=wbn redis=1 '; tidak_dipanggil ' restart '
mk seed FMS_SITE=wbn; dipanggil '^pnpm seed --quick-login=on site=wbn redis=1 '
FMS_SITE_LIST='wbn 1' mk seed; dipanggil '^pnpm seed --quick-login=on site=wbn redis=1 '
mk_tolak seed SITE=bka; tidak_dipanggil pnpm
mk seed-prod SITE=mbma
urut '^compose --profile tools run --rm -e FMS_SITE=mbma -e FMS_REDIS_DB=2 seed$' '-p fms-mbma .*restart worker simulator$'
tidak_dipanggil ensure-site
ok "make seed dan seed-prod: satu site, yang mati tidak dinyalakan"

export FMS_NEW_PASSWORD=rahasia-baru
mk user-add SITE=mbma USERNAME=u ROLE=manager NAME=N; dipanggil '^pnpm --filter @fms/db user .* site=mbma '
mk_tolak user-add USERNAME=u ROLE=manager NAME=N; has 'SITE=<id>'; tidak_dipanggil pnpm
SAME=1 mk user-add-prod SITE=mbma USERNAME=u ROLE=manager NAME=N
dipanggil '^compose --profile tools run --rm -e FMS_NEW_PASSWORD -e FMS_SITE=mbma seed node dist/seed.js user '; tidak_dipanggil '--same'
mk user-add-prod SITE=mbma SAME=1 USERNAME=u ROLE=manager NAME=N; dipanggil '--same'
unset FMS_NEW_PASSWORD
ok "make user-add"

mk mapconv
urut '-p fms-mbma .*-f infra/compose.dev-mapconv.yml up -d --build mapconv$' '-p fms-wbn .*-f infra/compose.dev-mapconv.yml up -d --build mapconv$'
[ -d "$REPO/data/local/site-maps/mbma" ] && [ -d "$REPO/data/local/site-maps/wbn" ] || gagal "folder peta make mapconv"
mk mapconv SITE=wbn; tidak_dipanggil '-p fms-mbma .*up -d'
mk ps; urut '^compose --profile app ps$' '-p fms-mbma .* ps$' '-p fms-wbn .* ps$'
mk logs SITE=mbma; dipanggil '-p fms-mbma .*logs -f'; tidak_dipanggil '-p fms-wbn|--profile app'
mk logs; dipanggil '--profile app logs -f'; dipanggil '-p fms-mbma .*logs -f'; dipanggil '-p fms-wbn .*logs -f'
FMS_SITE_LIST= DB_MATI=1 mk logs; dipanggil '--profile app logs -f'
mk redis-cli SITE=mbma; dipanggil 'redis redis-cli -n 2$'
mk redis-cli; dipanggil 'redis redis-cli -n 0$'
mk_tolak redis-cli SITE=bka; tidak_dipanggil 'redis-cli'
mk lan-ip SITE=wbn; has '/wbn/tablet'; hasnt '/mbma/tablet'
FMS_SITE_LIST= DB_MATI=1 mk lan-ip; has '/<site>/tablet'
ok "make mapconv, ps, logs, redis-cli, lan-ip"

# --------------------------------------------------------------- make dev ---
WORKER_JALAN=1 mk_tolak dev; has 'make down'; tidak_dipanggil 'mapconv|pnpm'
# make dev kedua: mapconv yang sedang bekerja tidak dibuat ulang
for s in '' SITE=mbma; do KLIEN=$(klien fms-worker 2) mk_tolak dev $s; has 'make dev'; tidak_dipanggil "$UTUH|mapconv|pnpm"; done
KLIEN=$(klien fms-worker 2) mk dev SITE=wbn; dipanggil '^pnpm dev '; tidak_dipanggil '-p fms-mbma .*up -d'
mk dev SITE=wbn; urut 'up -d --build mapconv$' '^pnpm dev '; tidak_dipanggil '-p fms-mbma .*up -d'
# Redis mati selagi make dev lain jalan: baru terlihat sesudah Redis nyala, dan mapconv-nya tetap utuh
for s in '' SITE=mbma; do
  INFRA_MATI=1 KLIEN=$(klien fms-worker 2) mk_tolak dev $s; has 'make dev'; dipanggil 'up -d --wait db redis'; tidak_dipanggil 'mapconv|pnpm'
done
INFRA_MATI=1 mk dev SITE=wbn; urut 'up -d --wait db redis' 'CLIENT LIST' 'up -d --build mapconv$' '^pnpm dev '
grep -q '"dev": "bash scripts/dev.sh"' package.json || gagal "pnpm dev tidak memanggil scripts/dev.sh"
: >"$CATATAN"
if out=$(KLIEN=$(klien fms-worker 1) bash "$REPO/scripts/dev.sh" 2>&1); then gagal "make dev kedua seharusnya ditolak"; fi
has 'site wbn masih tersambung'; tidak_dipanggil '^pnpm '
# dev <jumlah proses pnpm> [SITE]: nyalakan, tunggu semua proses, matikan, pastikan tidak ada yang tersisa
dev() {
  local pid pids
  : >"$CATATAN"
  (cd "$REPO" && SITE="${2:-}" exec bash scripts/dev.sh) >"$TMP/dev.log" 2>&1 &
  DEV=$!
  for _ in $(seq 100); do [ "$(grep -c '^pnpm ' "$CATATAN")" -lt "$1" ] || break; sleep 0.1; done
  sleep 0.5
  out=$(cat "$TMP/dev.log")
  pids=$(sed -n 's/^pnpm .* pid=//p' "$CATATAN")
  [ "$(wc -w <<<"$pids" | tr -d ' ')" = "$1" ] || gagal "jumlah proses make dev"
  kill "$DEV"; wait "$DEV" || true
  DEV=
  for pid in $pids; do if kill -0 "$pid" 2>/dev/null; then gagal "proses make dev tertinggal"; fi; done
}
dev 3
dipanggil '^pnpm --filter @fms/web dev site= redis= '
dipanggil '^pnpm --parallel --filter @fms/worker --filter @fms/simulator dev site=mbma redis=2 '
dipanggil '^pnpm --parallel --filter @fms/worker --filter @fms/simulator dev site=wbn redis=1 '
has '[mbma] baris log'; has '[wbn] baris log'
dev 2 wbn; dipanggil 'dev site=wbn '; tidak_dipanggil 'dev site=mbma '
ok "make dev: satu worker per site, berhenti tanpa sisa"

echo "$N kasus lulus"
