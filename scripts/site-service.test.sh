#!/usr/bin/env bash
# Tes scripts/site-service.sh tanpa menyalakan container: docker diganti pencatat, cuma `compose config` yang asli.
set -euo pipefail
cd "$(dirname "$0")/.."

unset COMPOSE_PROJECT_NAME COMPOSE_FILE COMPOSE_PROFILES FMS_STACK FMS_IMAGE_PREFIX FMS_IMAGE_TAG FMS_DB_NAME
TMP=$(mktemp -d)
trap 'rm -r "$TMP"' EXIT
export DOCKER_ASLI CATATAN="$TMP/docker.log" WEB_REV= SIM_REV=bbb ISI_PROJECT= WORKER_JALAN= TANPA_VOLUME= UP_GAGAL= DB_MATI= KOSONG=
DOCKER_ASLI=$(command -v docker)
mkdir "$TMP/bin"
cat >"$TMP/bin/docker" <<'STUB'
#!/usr/bin/env bash
echo "$*" >>"$CATATAN"
case "$*" in
  "compose "*" config"*) exec "$DOCKER_ASLI" "$@" ;;
  "compose "*" exec "*psql*)
    cat >/dev/null # seperti docker asli: menghabiskan stdin pemanggilnya
    [ -z "$DB_MATI" ] || exit 1
    [ -z "$KOSONG" ] || exit 0
    printf 'mbma 2\nwbn 1\n' ;;
  "compose "*" up "*) cat >/dev/null; [ -z "$UP_GAGAL" ] || [[ " $* " != *" -p $UP_GAGAL "* ]] ;;
  "volume inspect "*) [ -z "$TANPA_VOLUME" ] ;;
  "ps "*service=web*) printf 'web1\nweb2\n' ;;
  "ps -a "*compose.project=*) [ -z "$ISI_PROJECT" ] || echo "$ISI_PROJECT" ;;
  "ps "*service=worker*) [ -z "$WORKER_JALAN" ] || echo worker1 ;;
  "ps "*) printf 'c1\nc2\n' ;;
  "inspect "*" web1") echo "$WEB_REV" ;;
  "inspect "*-simulator:*) echo "$SIM_REV" ;;
  "inspect "*) echo bbb ;;
esac
STUB
chmod +x "$TMP/bin/docker"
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
ok "site tidak dikenal atau tanpa password"
tolak one; has mbma; has wbn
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
ok "project milik stack lain tidak diambil alih"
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
dipanggil '-p fms-mbma .*up -d'; dipanggil '-p fms-wbn .*up -d'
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
ok "down dan down-all: dua label, tanpa database dan .env"

WORKER_JALAN=1 tolak flush mbma; tidak_dipanggil FLUSHDB
dipanggil '^ps .*label=perspective-fms.stack=perspective-fms .*label=perspective-fms.site=mbma'
jalan flush mbma; dipanggil 'redis-cli -e -n 2 FLUSHDB$'
FMS_SITE_LIST='mbma 0' tolak flush mbma; tidak_dipanggil FLUSHDB
ok "flush"

echo "$N kasus lulus"
