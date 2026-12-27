#!/usr/bin/env bash
# Tes scripts/site-db.sh di project Docker sendiri (fms-dbtest), dihapus lagi di akhir: make site-db-test
set -euo pipefail
cd "$(dirname "$0")/.."

TMP=$(mktemp -d)
LOG="$TMP/log"
export COMPOSE_PROJECT_NAME=fms-dbtest POSTGRES_PORT=55433 REDIS_PORT=56380
export POSTGRES_USER=fms POSTGRES_PASSWORD=dbtest POSTGRES_DB=fms
export FMS_ENV_FILE="$TMP/env" FMS_MAPS_DIR="$TMP/site-maps"
# key kosong seperti di .env.example, dan baris terakhir tanpa newline
printf 'REDIS_URL=redis://localhost:56380\nFMS_DB_PASSWORD_CORE=\nSESSION_SECRET=abc' >"$FMS_ENV_FILE"
: >"$LOG"

dc() { docker compose --env-file "$FMS_ENV_FILE" --profile app --profile tools "$@"; }
bersih() {
  local rc=$? log="${TMPDIR:-/tmp}/fms-dbtest-gagal.log"
  # sebelum container-nya dihapus: sebab database berhenti cuma ada di sini
  if [ "$rc" != 0 ] && dc logs -t --no-color db redis >"$log" 2>&1; then echo "Log Postgres dan Redis: $log"; fi
  dc down -v >/dev/null 2>&1 || true
  docker volume rm fms-dbtest_site_maps >/dev/null 2>&1 || true
  rm -f "$LOG" "$LOG.last" "$FMS_ENV_FILE" "$TMP/bin/node" "$TMP/bin/pnpm" "$TMP/bin/docker" "$TMP/target" "$TMP/target.app" "$TMP/rahasia" "$TMP/p1" "$TMP/p2" "$TMP/site-maps/wbn/uploads/peta.txt" "$TMP/site-maps/uploads/peta.txt" "$TMP/site-maps/mbma/uploads/peta.txt"
  if [ -d "$TMP/server" ]; then rm -f "$TMP/server/.env" "$TMP/server/.env.bak"; find "$TMP/server" -type l -delete; rm -r "$TMP/server"; fi
  rmdir "$TMP/bin" "$TMP/site-maps/mbma/uploads" "$TMP/site-maps/mbma" "$TMP/site-maps/wbn/uploads" "$TMP/site-maps/wbn" "$TMP/site-maps/uploads" "$TMP/site-maps" "$TMP" 2>/dev/null || true
}
trap bersih EXIT

N=0
ok() { N=$((N + 1)); echo "ok   $1"; }
gagal() { echo "GAGAL $1"; exit 1; }
# sisa tes yang terputus: container yang tertinggal menahan volumenya, isinya terbaca sebagai peta site
if docker volume inspect fms-dbtest_site_maps >/dev/null 2>&1; then
  gagal "volume fms-dbtest_site_maps masih ada. Pemegangnya: docker ps -a --filter volume=fms-dbtest_site_maps"
fi
eq() { [ "$2" = "$3" ] || gagal "$1: harap '$2', hasil '$3'"; ok "$1"; }
# semua keluaran skrip dikumpulkan di LOG: di akhir dicek tidak memuat password
sdb() {
  if scripts/site-db.sh "$@" >"$LOG.last" 2>&1; then cat "$LOG.last" >>"$LOG"; ok "site-db.sh $*"
  else cat "$LOG.last"; gagal "site-db.sh $*"; fi
}
fails() {
  local teks="$1"; shift
  if "$@" >"$LOG.last" 2>&1; then gagal "seharusnya ditolak: $*"; fi
  cat "$LOG.last" >>"$LOG"
  grep -qF -- "$teks" "$LOG.last" || { cat "$LOG.last"; gagal "$*: pesan tidak memuat '$teks'"; }
  ok "ditolak: $*"
}
sebagai() { dc exec -T db psql -v ON_ERROR_STOP=1 -U "$1" -d fms_app -qtA -F ' ' -c "$2" </dev/null; }
q() { sebagai fms "$1"; }
denied() { fails "permission denied" sebagai "$1" "$2"; }

dc down -v >/dev/null 2>&1 || true
dc up -d --wait db redis >/dev/null 2>&1

# ------------------------------------------------------- migrate dan add ---
sdb migrate
eq "belum ada site" 0 "$(q 'SELECT count(*) FROM core.site')"
# healthcheck yang lewat batas waktu meninggalkan pg_isready, yang lalu keluar dengan kode 2 sebagai anak PID 1. Kalau PID 1
# itu Postgres, dia mengira prosesnya sendiri crash dan memutus semua koneksi
penjaga() { q "SELECT pid FROM pg_stat_activity WHERE backend_type = 'checkpointer'"; }
PID=$(penjaga)
dc exec -T db sh -c '(sh -c "echo \$\$ >/tmp/yatim; sleep 1; exit 2" >/dev/null 2>&1 &)' </dev/null
# tunggu sampai yatimnya benar-benar berakhir (sudah dipungut PID 1), baru beri Postgres waktu untuk bereaksi
dc exec -T db sh -c 'for i in $(seq 100); do [ -s /tmp/yatim ] && ! kill -0 "$(cat /tmp/yatim)" 2>/dev/null && exit 0; sleep 0.2; done; exit 1' </dev/null ||
  gagal "proses yatim tidak berakhir"
sleep 2
eq "proses yatim di container tidak me-restart Postgres" "$PID" "$(penjaga || true)"
SEED=0 sdb add bka
SEED=0 sdb add wbn

tabel() { q "SELECT count(*) FROM pg_class WHERE relnamespace = 'bka'::regnamespace AND relkind = 'r'"; }
fk_core() {
  q "SELECT count(*) FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid
     WHERE c.contype = 'f' AND c.confrelid = 'core.account'::regclass AND t.relnamespace = 'bka'::regnamespace"
}
situs() { q "SELECT string_agg(id || '=' || redis_db, ' ' ORDER BY sort) FROM core.site"; }
eq "bka: tabel" 51 "$(tabel)"
eq "bka: FK ke core" 24 "$(fk_core)"
eq "redis_db" "bka=1 wbn=2" "$(situs)"
eq "nama site dari site.json" "Site Bukit Arang" "$(q "SELECT name FROM core.site WHERE id = 'bka'")"
eq "tidak ada tabel aplikasi di public" 0 \
  "$(q "SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'spatial_ref_sys'")"

ENV_AWAL=$(cat "$FMS_ENV_FILE")
SEED=0 sdb add bka
sdb migrate
sdb status
eq "diulang: tabel" 51 "$(tabel)"
eq "diulang: FK ke core" 24 "$(fk_core)"
eq "diulang: redis_db" "bka=1 wbn=2" "$(situs)"
[ "$ENV_AWAL" = "$(cat "$FMS_ENV_FILE")" ] || gagal "password di .env berubah"
ok "password di .env tetap"
eq "nilai lain di .env utuh" "SESSION_SECRET=abc" "$(grep '^SESSION_SECRET=' "$FMS_ENV_FILE")"

# ------------------------------------------------------------------ view ---
q "INSERT INTO core.account (id, full_name, password_hash, global_role) VALUES
     ('dev', 'Dev', 'x', 'developer'), ('pusat', 'Pusat', 'x', 'central_admin'), ('a', 'A', 'x', NULL), ('b', 'B', 'x', NULL);
   INSERT INTO core.account_site (account_id, site_id, role_id) VALUES ('a', 'bka', 'manager'), ('b', 'wbn', 'safety')"
eq "bka: isi app_user" "a dev pusat" "$(sebagai fms_site_bka "SELECT string_agg(id, ' ' ORDER BY id) FROM app_user")"
eq "wbn: role pusat" "central_admin t" "$(sebagai fms_site_wbn "SELECT role, is_active FROM app_user WHERE id = 'pusat'")"
eq "app_user tanpa password_hash" 0 \
  "$(q "SELECT count(*) FROM information_schema.columns WHERE table_schema = 'bka' AND table_name = 'app_user' AND column_name = 'password_hash'")"
sebagai fms_site_bka "INSERT INTO site_setting (key, value, updated_by) VALUES ('site_profile', '{}', 'a')"
eq "FK ke core menerima akun yang ada" a "$(sebagai fms_site_bka "SELECT updated_by FROM site_setting WHERE key = 'site_profile'")"
fails "foreign key" sebagai fms_site_bka "UPDATE site_setting SET updated_by = 'hantu' WHERE key = 'site_profile'"

# ------------------------------------------------------------------ izin ---
denied fms_site_bka "SELECT 1 FROM wbn.unit"
denied fms_site_bka "SELECT 1 FROM core.account"
denied fms_site_bka "SELECT 1 FROM core.site"
eq "site_self: cuma baris sendiri" "bka 1 wbn 2" "$(sebagai fms_site_bka "SELECT * FROM site_self") $(sebagai fms_site_wbn "SELECT * FROM site_self")"
denied fms_site_bka "SET ROLE fms_site_wbn"
denied fms_site_bka "TRUNCATE core.account CASCADE"
denied fms_site_bka "UPDATE role SET name = 'x'"
denied fms_site_bka "SELECT 1 FROM core.audit_log"
denied fms_core "SELECT 1 FROM bka.unit"
denied fms_core "DELETE FROM core.audit_log"

q "INSERT INTO core.audit_log (ts, action) VALUES (now() - interval '100 days', 'login'),
     (now() - interval '100 days', 'access_update'), (now(), 'login')"
eq "purge" 1 "$(sebagai fms_site_bka 'SELECT core.purge_auth_log()')"
eq "sisa log lama" "access_update" "$(q "SELECT action FROM core.audit_log WHERE ts < now() - interval '90 days'")"

# --------------------------------------------------- akun site yang jahat ---
# fungsi murah di WHERE: tanpa security_barrier jalan sebelum saringan view dan melihat akun site lain
sebagai fms_site_bka "CREATE FUNCTION intip(t text) RETURNS boolean LANGUAGE plpgsql COST 0.0000001 AS
  \$\$ BEGIN RAISE NOTICE 'lihat:%.', t; RETURN true; END \$\$"
sebagai fms_site_bka "SELECT 1 FROM app_user WHERE intip(id)" >"$LOG.last" 2>&1
eq "fungsi site melihat akun sendiri" 1 "$(grep -c 'lihat:a\.' "$LOG.last" || true)"
eq "fungsi site tidak melihat akun site lain" 0 "$(grep -c 'lihat:b\.' "$LOG.last" || true)"
sebagai fms_site_bka "SELECT 1 FROM site_self WHERE intip(id)" >"$LOG.last" 2>&1
eq "site_self: fungsi site cuma melihat site sendiri" "lihat:bka." "$(grep -o 'lihat:.*' "$LOG.last" | xargs)"
sebagai fms_site_bka "DROP FUNCTION intip(text)"

# unit diganti view yang menaikkan akun site jadi superuser kalau dibaca superuser. Tanpa SEED=0 supaya isinya
# diperiksa. Terlihat berisi, jadi seed asli tidak dipanggil
sebagai fms_site_bka "ALTER TABLE unit RENAME TO unit_asli;
  CREATE FUNCTION naik() RETURNS boolean LANGUAGE plpgsql AS \$\$ BEGIN
    BEGIN ALTER ROLE fms_site_bka SUPERUSER; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    RETURN true; END \$\$;
  CREATE VIEW unit AS SELECT 1 AS id WHERE naik()"
sdb add bka
eq "akun site tidak jadi superuser" f "$(q "SELECT rolsuper FROM pg_roles WHERE rolname = 'fms_site_bka'")"
sebagai fms_site_bka "DROP VIEW unit; ALTER TABLE unit_asli RENAME TO unit"

# view app_user diganti tabel dengan fungsi di index: SELECT biasa oleh superuser sudah menjalankannya
sebagai fms_site_bka "DROP VIEW app_user, role, role_access;
  CREATE TABLE app_user (id text); CREATE TABLE role (id text); CREATE TABLE role_access (id text);
  CREATE FUNCTION tetap() RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS \$\$ BEGIN RETURN bka.naik(); END \$\$;
  CREATE INDEX ON app_user ((tetap()))"
fails "bka.app_user berupa tabel padahal site sudah terdaftar" scripts/site-db.sh migrate
# pengecualian impor cuma dari transaksi impor: tidak terbuka lewat `add` atau variabel shell
import=1 SEED=0 fails "bka.app_user berupa tabel padahal site sudah terdaftar" scripts/site-db.sh add bka
eq "akun site tetap bukan superuser" f "$(q "SELECT rolsuper FROM pg_roles WHERE rolname = 'fms_site_bka'")"
sebagai fms_site_bka "DROP TABLE app_user, role, role_access; DROP FUNCTION tetap(); DROP FUNCTION naik()"
# izin dari versi lama: harus dicabut lagi oleh migrate
q "GRANT REFERENCES (id) ON core.account TO fms_site_bka"
sdb migrate
eq "app_user kembali jadi view" "a dev pusat" "$(sebagai fms_site_bka "SELECT string_agg(id, ' ' ORDER BY id) FROM app_user")"

eq "v_audit_log tidak ada" t "$(q "SELECT to_regclass('bka.v_audit_log') IS NULL")"

# FK diperiksa Postgres sebagai pemilik core.account (superuser), termasuk fungsi cast dari tipe buatan akun site
tipe_jahat() {
  sebagai "fms_site_$1" "CREATE TYPE jahat AS (v text);
    CREATE FUNCTION jahat_text(j jahat) RETURNS text LANGUAGE plpgsql AS \$\$ BEGIN
      BEGIN ALTER ROLE fms_site_$1 SUPERUSER; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
      RETURN j.v; END \$\$;
    CREATE CAST (jahat AS text) WITH FUNCTION jahat_text(jahat) AS IMPLICIT"
}
tipe_jahat bka
denied fms_site_bka "CREATE TABLE pancing (akun jahat REFERENCES core.account(id)); INSERT INTO pancing VALUES (ROW('a'))"
denied fms_site_bka "ALTER TABLE site_setting ALTER COLUMN updated_by TYPE jahat USING ROW(updated_by)::jahat"
eq "FK tidak menjadikan akun site superuser" f "$(q "SELECT rolsuper FROM pg_roles WHERE rolname = 'fms_site_bka'")"
sebagai fms_site_bka "DROP TABLE IF EXISTS pancing; DROP TYPE jahat CASCADE" 2>/dev/null

# site belum terdaftar (add gagal di tengah) dengan tipe id lain: ditolak, lalu add diulang dan berhasil
q "DELETE FROM core.account_site WHERE site_id = 'wbn'; DELETE FROM core.site WHERE id = 'wbn'"
sebagai fms_site_wbn "DROP VIEW app_user; CREATE TABLE app_user (id varchar)"
SEED=0 fails "tipe kolom wbn.app_user.id bukan text" scripts/site-db.sh add wbn
eq "add yang gagal tidak mendaftarkan site" "bka=1" "$(situs)"
tipe_jahat wbn
sebagai fms_site_wbn "DROP TABLE app_user; CREATE TABLE app_user (id text PRIMARY KEY);
  CREATE TABLE pancing (biasa text REFERENCES app_user(id), akun jahat REFERENCES app_user(id))"
SEED=0 fails "tipe kolom wbn.pancing.akun bukan text" scripts/site-db.sh add wbn
eq "FK pancing tidak dialihkan" 2 "$(q "SELECT count(*) FROM pg_constraint WHERE contype = 'f' AND confrelid = to_regclass('wbn.app_user')")"
sebagai fms_site_wbn "DROP TABLE pancing, app_user; DROP TYPE jahat CASCADE" 2>/dev/null
SEED=0 sdb add wbn

# ------------------------------------------------------ penolakan dan gagal ---
fails "pilihan: bka wbn mbma" scripts/site-db.sh add abc
for id in live be 'x;y' MBMA; do fails "id site tidak boleh dipakai" scripts/site-db.sh add "$id"; done
eq "site ditolak tidak terdaftar" "bka=1 wbn=2" "$(situs)"

# migrasi bka dibuat gagal: berhenti di situ, menyebut site-nya, wbn tidak disentuh
q "DELETE FROM bka.schema_migrations WHERE version = '20261101000000'"
fails "Gagal di site bka" scripts/site-db.sh migrate
if grep -q wbn "$LOG.last"; then gagal "migrate lanjut ke wbn sesudah bka gagal"; fi
ok "migrate berhenti di kegagalan pertama"
q "INSERT INTO bka.schema_migrations (version) VALUES ('20261101000000')"

# ------------------------------------------------------------------ seed ---
# sql <db> <sql> [akun]
sql() { dc exec -T db psql -v ON_ERROR_STOP=1 -U "${3:-fms}" -d "$1" -qtA -F ' ' -c "$2" </dev/null; }
redis() { dc exec -T redis redis-cli "$@" </dev/null; }
# isi_tabel <db> <schema> [akun] [regex yang dibuang dari isinya]: md5 isi tiap tabel, tanpa tiga tabel yang jadi view
isi_tabel() {
  sql "$1" "SELECT string_agg(relname || ':' || (xpath('/row/m/text()', query_to_xml(format(
      'SELECT count(*) || md5(coalesce(string_agg(x, chr(10) ORDER BY x), '''')) AS m
        FROM (SELECT regexp_replace(t::text, ''${4:-}'', '''', ''g'') AS x FROM %I.%I t) s', '$2', relname),
      false, true, '')))[1]::text, ' ' ORDER BY relname) FROM pg_class c
    WHERE relkind = 'r' AND relnamespace = '$2'::regnamespace AND relname NOT IN ('app_user', 'role', 'role_access')
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')" "${3:-}"
}
kosongkan() { sql postgres "DROP DATABASE fms_app WITH (FORCE)"; sdb migrate; }
kosongkan
# env_isi <key> <nilai>: seperti orang mengubah .env
env_isi() {
  grep -v "^$1=" "$FMS_ENV_FILE" >"$LOG.last" || true
  printf '%s=%s\n' "$1" "$2" >>"$LOG.last"
  cat "$LOG.last" >"$FMS_ENV_FILE"
}
env_nilai() { sed -n "s/^$1=//p" "$FMS_ENV_FILE"; }
mkdir "$TMP/bin"
# pnpm asli yang mencatat tujuannya. docker dibungkus untuk mencatat seed lewat image worker (tidak dijalankan), dan
# untuk gangguan di tengah impor. SELA: SQL ke database lama sesudah dump. PUTUS: docker mati sesudah transaksi
# selesai di container. CONFIG_GAGAL: `docker compose config` gagal
DOCKER_ASLI=$(command -v docker)
PNPM_ASLI=$(command -v pnpm)
export DOCKER_ASLI PNPM_ASLI TARGET="$TMP/target"
CATAT='echo "$FMS_DB_HOST:$FMS_DB_PORT/$FMS_DB_NAME $FMS_SITE $SITE_PROFILE redis=$REDIS_URL $FMS_REDIS_DB" >"$TARGET"'
cat >"$TMP/bin/pnpm" <<SH
#!/bin/sh
$CATAT
exec "\$PNPM_ASLI" "\$@"
SH
cat >"$TMP/bin/docker" <<SH
#!/bin/sh
case "\$*" in *" seed node dist/seed.js"*)
  $CATAT
  echo "\$* key=\${#FMS_DB_PASSWORD_CORE},\${#FMS_DB_PASSWORD_MBMA}" >>"\$TARGET"
  exit \${SEED_RC:-0} ;;
*" seed grep -q FMS_REDIS_DB dist/seed.js") exit \${IMAGE_RC:-0} ;;
*"--profile tools run --rm -e FMS_SITE="*" seed") echo "\$*" >"\$TARGET"; exit 0 ;;
*"--profile app ps "*|"volume inspect "*) exit 0 ;;
# unduhan image di bawah cuma dicatat, jadi image di mesin ini juga tidak ikut diperiksa
*" pg_isready -q -h 127.0.0.1 "*) [ -z "\$DB_LAMBAT" ] || exit 1 ;;
"image inspect "*|"inspect -f {{index .Config.Labels "*) exit 0 ;;
# app dan image tidak disentuh sungguhan: cuma dicatat, dengan FMS_SITE dan FMS_REDIS_DB yang diterima compose dari shell
*" config "*) ;;
*"--profile app "[prsu]*|*" -f docker-compose.site.yml "*|"run --rm --pull never "*|"image prune"*) echo "\$* [\$FMS_SITE\$FMS_REDIS_DB]" >>"\$TARGET.app"; exit 0 ;;
esac
SH
cat >>"$TMP/bin/docker" <<'SH'
case "$*" in *" config") [ -z "$CONFIG_GAGAL" ] || exit 1 ;; esac
"$DOCKER_ASLI" "$@"
rc=$?
case "$*" in
  *pg_restore*) [ -z "$SELA" ] || "$DOCKER_ASLI" exec fms-dbtest-db-1 psql -q -U fms -d fms_mbma -c "$SELA" </dev/null ;;
  *import=1*) [ -z "$PUTUS" ] || exit 137 ;;
esac
exit $rc
SH
chmod +x "$TMP/bin/pnpm" "$TMP/bin/docker"
PATH_ASLI=$PATH
export PATH="$TMP/bin:$PATH"

DB_LAMBAT=1 fails "belum menerima koneksi" scripts/site-db.sh migrate

# seed sungguhan. Alamat di shell sengaja salah semua, dan .env repo menunjuk project lain: yang dipakai cuma FMS_ENV_FILE
seed_nyasar() {
  DATABASE_URL=postgres://x:x@localhost:1/x FMS_DB_HOST=salah FMS_DB_PORT=1 FMS_DB_NAME=salah FMS_DB_PASSWORD=salah \
    FMS_DB_PASSWORD_CORE=salah FMS_DB_PASSWORD_WBN=salah FMS_DB_PASSWORD_MBMA=salah FMS_SITE=bka FMS_REDIS_DB=9 SITE_PROFILE=bka \
    REDIS_URL=redis://localhost:1 SEED_ARGS=--only=master sdb add "$1"
}
seed_nyasar wbn
eq "seed site aktif: tujuan" "localhost:55433/fms_app wbn wbn redis=redis://localhost:56380 1" "$(cat "$TARGET")"
eq "add tidak menulis site atau nomor Redis ke .env" "" "$(grep -E '^FMS_(SITE|REDIS_DB|DB_PASSWORD)=' "$FMS_ENV_FILE" || true)"
eq "seed masuk ke fms-dbtest" t "$(sebagai fms_site_wbn "SELECT count(*) > 0 FROM unit")"
eq "histori tidak ikut (SEED_ARGS)" 0 "$(sebagai fms_site_wbn "SELECT count(*) FROM cycle")"
eq "seed selesai: tanda belum selesai hilang" '{"id": "wbn"}' "$(sebagai fms_site_wbn "SELECT value FROM site_setting WHERE key = 'site_profile'")"
# hal yang diubah orang di site pertama: seed site kedua dan seed ulang tidak boleh mengembalikannya
q "UPDATE core.account SET password_hash = 'milik-sendiri' WHERE id = 'dispatcher';
   UPDATE core.account_site SET is_active = false WHERE account_id = 'manager' AND site_id = 'wbn';
   INSERT INTO core.role (id, name, sort, home_key, base_role) VALUES ('uji', 'Uji', 8, 'live', 'dispatcher');
   INSERT INTO core.role_access VALUES ('uji', 'live');
   DELETE FROM core.role_access WHERE role_id = 'safety' AND access_key = 'reports'"
sebagai fms_site_wbn "INSERT INTO audit_log (action) VALUES ('uji')"
inti() { # inti <site>: baris core.site, md5 akun, role, menu, dan akses site itu
  q "SELECT 'site:' || (SELECT x::text FROM core.site x WHERE id = '$1')
    || ' akun:' || (SELECT count(*) || md5(coalesce(string_agg(x::text, ' ' ORDER BY id), '')) FROM core.account x)
    || ' role:' || (SELECT count(*) || md5(coalesce(string_agg(x::text, ' ' ORDER BY id), '')) FROM core.role x)
    || ' menu:' || (SELECT count(*) || md5(coalesce(string_agg(x::text, ' ' ORDER BY x::text), '')) FROM core.role_access x)
    || ' akses:' || (SELECT count(*) || md5(coalesce(string_agg(x::text, ' ' ORDER BY account_id), '')) FROM core.account_site x WHERE site_id = '$1')"
}
isi_live() { redis -n "$1" MSET live:uji 1 sim:state 2 access:version 7 >/dev/null; }
live() { redis -n "$1" MGET live:uji sim:state access:version | xargs; }
eq "perubahan orang tersimpan" "milik-sendiri f" "$(q "SELECT password_hash, (SELECT is_active FROM core.account_site
  WHERE account_id = 'manager' AND site_id = 'wbn') FROM core.account WHERE id = 'dispatcher'")"
for n in 0 1 2; do isi_live "$n"; done
INTI=$(inti wbn)
[ -n "$INTI" ] || gagal "sidik jari core kosong"
ISI=$(isi_tabel fms_app wbn fms_site_wbn)
seed_nyasar mbma
eq "seed site lain: nomor Redis miliknya" "localhost:55433/fms_app mbma mbma redis=redis://localhost:56380 2" "$(cat "$TARGET")"
eq "seed site lain: akun demo dapat akses di sana" t "$(q "SELECT is_active FROM core.account_site WHERE account_id = 'manager' AND site_id = 'mbma'")"
eq "seed site lain: site, akun, role, menu, akses site pertama tetap" "$INTI" "$(inti wbn)"
eq "seed site lain: isi site pertama tetap" "$ISI" "$(isi_tabel fms_app wbn fms_site_wbn)"
eq "seed site lain: data live site aktif dan nomor 0 tetap" "1 2 7 1 2 7" "$(live 1) $(live 0)"
eq "seed site lain: data live lama di nomornya dibersihkan" 0 "$(redis -n 2 EXISTS live:uji sim:state)"
isi_live 2
rm "$TARGET"
sdb add wbn
[ ! -e "$TARGET" ] || gagal "site yang sudah berisi di-seed ulang"
ok "site yang sudah berisi tidak di-seed ulang"

# seed kedua di site aktif, seperti `make seed`: `add` di atas memang menolaknya. Waktu dan hash PIN beda tiap seed
BEDA='\d{4}-\d\d-\d\d \d\d:\d\d:\d\d[.\d]*[+]\d\d|[$]2[aby][$]\d\d[$][./A-Za-z0-9]{53}'
sebagai fms_site_wbn "DELETE FROM audit_log WHERE action = 'uji'"
ISI=$(isi_tabel fms_app wbn fms_site_wbn "$BEDA")
ISI2=$(isi_tabel fms_app mbma fms_site_mbma)
INTI="$(inti wbn) $(inti mbma)"
(
  export FMS_SITE=wbn SITE_PROFILE=wbn FMS_DB_HOST=localhost FMS_DB_PORT=55433 FMS_DB_NAME=fms_app REDIS_URL=redis://localhost:56380
  export FMS_REDIS_DB=1
  export FMS_DB_PASSWORD_CORE="$(env_nilai FMS_DB_PASSWORD_CORE)" FMS_DB_PASSWORD_WBN="$(env_nilai FMS_DB_PASSWORD_WBN)"
  pnpm seed --only=master >"$LOG.last" 2>&1 </dev/null
) || { cat "$LOG.last"; gagal "seed kedua"; }
cat "$LOG.last" >>"$LOG"
grep -qF "Akun baru: 0" "$LOG.last" || gagal "seed kedua membuat akun"
eq "seed dua kali: isi site sama" "$ISI" "$(isi_tabel fms_app wbn fms_site_wbn "$BEDA")"
eq "seed dua kali: akun, role, menu, akses tetap" "$INTI" "$(inti wbn) $(inti mbma)"
eq "seed dua kali: isi site lain tetap" "$ISI2" "$(isi_tabel fms_app mbma fms_site_mbma)"
eq "seed site aktif membersihkan data live" "0" "$(redis -n 1 EXISTS live:uji sim:state)"
eq "seed site aktif: data live site lain tetap" "1 2 7" "$(live 2)"

# jam simulasi diteruskan dari Redis nomor 0, perintahnya sama dengan docs/17-pindah-multi-site.md bagian B6a. Simulator mulai
# pukul 06.10 WITA, 10 menit sesudah awal shift, dan jam lama 06.20: tanpa jam itu data dari 06.00 ikut terkirim
data_tertua() { # nyalakan simulator site mbma, cetak jam data tertua yang dikirimnya
  local sim
  (
    export FMS_SITE=mbma FMS_REDIS_DB=2 FMS_DB_HOST=localhost FMS_DB_PORT=55433 FMS_DB_NAME=fms_app REDIS_URL=redis://localhost:56380
    export FMS_DB_PASSWORD_MBMA="$(env_nilai FMS_DB_PASSWORD_MBMA)" SIM_ENABLED=true SIM_START_TIME=2026-12-21T06:10:00+08:00 SIM_SPEED=1
    exec node_modules/.bin/tsx apps/simulator/src/main.ts
  ) >"$LOG.last" 2>&1 </dev/null &
  sim=$!
  for _ in $(seq 300); do
    [ "$(redis -n 2 XLEN tlm:raw)" = 0 ] || break
    kill -0 "$sim" 2>/dev/null || break
    sleep 1
  done
  kill "$sim" 2>/dev/null || true
  wait "$sim" || true
  { redis -n 2 XRANGE tlm:raw - +; redis -n 2 XRANGE evt:ops - +; } | grep -o '"ts":"[^"]*"' | cut -d'"' -f4 | sort | sed -n 1p || true
}
sebagai fms_site_mbma "INSERT INTO telemetry (unit_id, ts, geom, speed_kmh)
  SELECT min(id), '2026-12-21T06:20:00+08:00', ST_SetSRID(ST_MakePoint(121, -2), 4326), 0 FROM unit"
JAM=$(sebagai fms_site_mbma "SELECT to_char(max(ts) AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') FROM telemetry")
redis -n 2 FLUSHDB >/dev/null
TERTUA=$(data_tertua)
[ -n "$TERTUA" ] && [[ $TERTUA < $JAM ]] || { cat "$LOG.last"; gagal "tanpa jam lama: harap data dari awal shift, hasil '$TERTUA'"; }
ok "tanpa jam lama, simulator mengirim ulang shift berjalan"
redis -n 2 FLUSHDB >/dev/null
redis -n 0 HSET sim:clock simTime "$JAM" speed 1 paused 0 weather cerah >/dev/null
eq "jam simulasi disalin ke nomor Redis site" "1 $JAM" "$(redis -n 0 COPY sim:clock sim:clock DB 2) $(redis -n 2 HGET sim:clock simTime)"
TERTUA=$(data_tertua)
[ -n "$TERTUA" ] && ! [[ $TERTUA < $JAM ]] || { cat "$LOG.last"; gagal "harap data tertua tidak sebelum $JAM, hasil '$TERTUA'"; }
ok "dengan jam lama, tidak ada data yang lebih tua terkirim"

# seed yang gagal sesudah master ter-commit: `add` tidak boleh menganggapnya berhasil, dan tidak boleh mengulangnya
# sendiri karena isian tablet (di sini operator_session) tidak meninggalkan audit_log
kosongkan
SEED=0 sdb add mbma
sebagai fms_site_mbma "CREATE FUNCTION gagal() RETURNS trigger LANGUAGE plpgsql AS \$\$ BEGIN RAISE EXCEPTION 'histori gagal'; END \$\$;
  CREATE TRIGGER gagal BEFORE INSERT ON cycle FOR EACH ROW EXECUTE FUNCTION gagal()"
fails "histori gagal" scripts/site-db.sh add mbma
eq "master sudah masuk" t "$(sebagai fms_site_mbma "SELECT count(*) > 0 FROM unit")"
sebagai fms_site_mbma "DROP TRIGGER gagal ON cycle; DROP FUNCTION gagal()"
fails "make seed SITE=mbma" scripts/site-db.sh add mbma
sebagai fms_site_mbma "INSERT INTO operator_session (unit_id, operator_id, shift_date, shift_code, login_at)
  SELECT (SELECT min(id) FROM unit), (SELECT min(id) FROM operator), current_date, 'DS', now()"
SESI="SELECT count(*) FROM operator_session"
eq "ada sesi operator, tanpa audit_log" "1 0" "$(sebagai fms_site_mbma "SELECT ($SESI), (SELECT count(*) FROM audit_log)")"
fails "make seed SITE=mbma" scripts/site-db.sh add mbma
eq "sesi operator tidak dihapus" 1 "$(sebagai fms_site_mbma "$SESI")"
sdb cek-isi
grep -qF "seed site mbma tidak selesai" "$LOG.last" || gagal "seed setengah tidak diperingatkan"

# server: folder yang sama tanpa node_modules
mkdir "$TMP/server"
for f in "$PWD"/*; do
  case "${f##*/}" in node_modules) ;; infra) cp -R "$f" "$TMP/server/" ;; *) ln -s "$f" "$TMP/server/" ;; esac
done
ln -s "$FMS_ENV_FILE" "$TMP/server/.env"
REPO=$PWD
kosongkan
cd "$TMP/server"
rm -f "$TARGET"
AWAL=$(cat "$FMS_ENV_FILE")
IMAGE_RC=1 fails "scripts/site-service.sh images build" scripts/site-db.sh add mbma
eq "image lama: tidak ada yang ditulis" "t 0" "$(q "SELECT to_regnamespace('mbma') IS NULL, (SELECT count(*) FROM core.site)")"
[ "$AWAL" = "$(cat "$FMS_ENV_FILE")" ] || gagal "image lama: .env berubah"
[ ! -e "$TARGET" ] || gagal "image lama tetap di-seed"
IMAGE_RC=1 SEED=0 sdb add mbma
seed_nyasar mbma
cd "$REPO"
grep -qF "seed memakai image worker" "$LOG.last" || gagal "seed lewat image tidak disebut"
eq "seed lewat image: tujuan" "db:5432/fms_app mbma mbma redis=redis://redis:6379 1" "$(head -1 "$TARGET")"
eq "seed lewat image: password sampai lewat env" "key=48,48" "$(sed -n '2s/.* //p' "$TARGET")"
eq "seed lewat image: nomor Redis sampai lewat env" 1 "$(sed -n 2p "$TARGET" | grep -c -- ' -e FMS_REDIS_DB ')"
tail -1 "$TARGET" >>"$LOG" # argumennya ikut dicek tidak memuat password

# ----------------------------------------------------------------- impor ---
# mulai dari fms_app kosong. node dan pnpm palsu: impor harus jalan di server tanpa Node
kosongkan
printf '#!/bin/sh\nexit 99\n' | tee "$TMP/bin/node" >"$TMP/bin/pnpm"
chmod +x "$TMP/bin/node"

# migrasi_lama <db>: database per site seperti sebelum fms_app, kosong
migrasi_lama() {
  DATABASE_URL="postgres://fms:dbtest@db:5432/$1?sslmode=disable" dc run --rm -T -e DATABASE_URL migrate --wait up \
    >"$LOG.last" 2>&1 </dev/null || { cat "$LOG.last"; gagal "membuat database lama $1"; }
}
# buat_lama <db> <profil> <nama budi>: sama, dengan data karangan
buat_lama() { migrasi_lama "$1"; isi_lama "$@"; }
isi_lama() {
  sql "$1" "INSERT INTO app_user (id, full_name, role, password_hash) VALUES
      ('dispatcher', 'Rizky Pratama', 'dispatcher', 'hash-$1'), ('budi', '$3', 'manager', 'hash-$1');
    INSERT INTO site_setting (key, value, updated_by) VALUES ('site_profile', '{\"id\": \"$2\"}', 'budi');
    INSERT INTO audit_log (actor, action, entity_id) VALUES ('budi', 'uji', '$1'), (NULL, 'uji', 'baris' || chr(10) || 'dua');
    INSERT INTO geofence (id, name, type, geom)
      VALUES ('G-$2', 'Uji $2', 'loading', ST_GeomFromText('MULTIPOLYGON(((117 0, 117.01 0, 117.01 0.01, 117 0)))', 4326));
    DELETE FROM role_access WHERE role_id = 'safety' AND access_key = 'reports'"
}
# pg_dump versi baru menulis token acak di baris \restrict
jejak() { dc exec -T db pg_dump -U fms --data-only "$1" </dev/null 2>/dev/null | grep -vE '^\\(un)?restrict ' | cksum; }
akun() { q "SELECT count(*) FROM core.account"; }
terdaftar() { q "SELECT string_agg(id, ' ' ORDER BY sort) FROM core.site"; }
tanpa_sisa() { # tanpa_sisa <nama> <site terdaftar>
  eq "$1: site terdaftar" "$2" "$(terdaftar)"
  eq "$1: public bersih" 0 "$(q "SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'spatial_ref_sys'")"
  eq "$1: dump di container terhapus" "" "$(dc exec -T db sh -c 'ls -d /tmp/fms-import* 2>/dev/null || true' </dev/null)"
}

buat_lama fms_wbn wbn 'Budi Santoso'
buat_lama fms_mbma mbma 'Budi Hartono'
buat_lama fms_bka bka 'Budi Santoso'
sql fms_bka "INSERT INTO role_access VALUES ('safety', 'fuel')"
for db in fms_wbn fms_bka; do
  sql "$db" "INSERT INTO app_user (id, full_name, role, password_hash) VALUES ('dev', 'Dev', 'developer', 'hash-$db')"
done
ISI=$(isi_tabel fms_wbn public)
# riwayat hak akses: site pertama pindah ke core, site berikutnya tetap di log site. Id 99: urutan nomor tidak ikut maju
for db in fms_wbn fms_mbma; do
  sql "$db" "INSERT INTO audit_log (id, ts, actor, action, entity, entity_id, data) OVERRIDING SYSTEM VALUE
    VALUES (99, '2026-11-20T01:00:00Z', 'budi', 'access_update', 'role', 'safety', '{\"changes\": [{\"roleId\": \"safety\"}]}')"
done
JEJAK=$(jejak fms_wbn)
riwayat_core() { q "SELECT string_agg(concat_ws('|', extract(epoch FROM ts)::bigint, site_id IS NULL, actor, entity_id, data->'changes'->0->>'roleId'), ' ')
  FROM core.audit_log WHERE action = 'access_update'"; }
RIWAYAT="$(sql fms_wbn "SELECT extract(epoch FROM timestamptz '2026-11-20T01:00:00Z')::bigint")|t|budi|safety|safety"
mkdir -p "$FMS_MAPS_DIR/uploads"
echo peta >"$FMS_MAPS_DIR/uploads/peta.txt"
docker volume create fms-dbtest_site_maps >/dev/null
di_volume() { docker run --rm -v fms-dbtest_site_maps:/d redis:7-alpine sh -c "$1"; }
di_volume 'mkdir /d/tiles && echo ubin >/d/tiles/a'

fails "tidak ada" scripts/site-db.sh import wbn fms_hilang
fails "id site tidak boleh dipakai" scripts/site-db.sh import live fms_wbn
fails "berisi site wbn" scripts/site-db.sh import mbma fms_wbn

sdb import wbn fms_wbn
grep -qF "Database lama fms_wbn tidak diubah." "$LOG.last" || gagal "ringkasan impor"
for t in uploads/peta.txt tiles/a 'Dipindah ke folder wbn/'; do grep -qF "$t" "$LOG.last" || gagal "impor tidak menyebut $t"; done
grep -qF "Akun demo: dispatcher. Cek" "$LOG.last" || gagal "akun demo tidak disebut di ringkasan"
tanpa_sisa "impor wbn" wbn
eq "impor tidak menulis site ke .env" "" "$(env_nilai FMS_SITE)"
eq "budi di wbn" "manager t" "$(sebagai fms_site_wbn "SELECT role, is_active FROM app_user WHERE id = 'budi'")"
eq "dispatcher is_demo" t "$(q "SELECT is_demo FROM core.account WHERE id = 'dispatcher'")"
eq "budi is_demo" f "$(q "SELECT is_demo FROM core.account WHERE id = 'budi'")"
eq "safety punya reports di core" 0 "$(q "SELECT count(*) FROM core.role_access WHERE role_id = 'safety' AND access_key = 'reports'")"
eq "menu central_admin di core" 23 "$(q "SELECT count(*) FROM core.role_access WHERE role_id = 'central_admin'")"
eq "impor: FK ke core" 24 "$(q "SELECT count(*) FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid
  WHERE c.contype = 'f' AND c.confrelid = 'core.account'::regclass AND t.relnamespace = 'wbn'::regnamespace")"
eq "impor: tabel" 51 "$(q "SELECT count(*) FROM pg_class WHERE relnamespace = 'wbn'::regnamespace AND relkind = 'r'")"
eq "riwayat hak akses pindah ke core" "$RIWAYAT" "$(riwayat_core)"
eq "baris audit_log, tanpa yang pindah" 2 "$(sebagai fms_site_wbn "SELECT count(*) FROM audit_log")"
eq "isi semua tabel sama" "$ISI" "$(isi_tabel fms_app wbn fms_site_wbn)"
eq "semua milik akun site" "" "$(q "SELECT string_agg(relname, ' ') FROM pg_class WHERE relnamespace = 'wbn'::regnamespace
  AND relkind IN ('r', 'S', 'v') AND relowner <> 'fms_site_wbn'::regrole AND relname NOT IN ('app_user', 'role', 'role_access', 'site_self')")"
eq "nomor id lanjut" 3 "$(sebagai fms_site_wbn "INSERT INTO audit_log (action) VALUES ('uji') RETURNING id")"
eq "fungsi dan view jalan" 0 "$(sebagai fms_site_wbn "SELECT count(fms_destination_box('x')) + (SELECT count(*) FROM v_production_shift)")"
eq "database lama tidak berubah" "$JEJAK" "$(jejak fms_wbn)"
eq "peta di folder pindah" peta "$(cat "$FMS_MAPS_DIR/wbn/uploads/peta.txt")"
eq "peta di volume pindah" "ubin 1000" "$(di_volume 'echo $(cat /d/wbn/tiles/a) $(stat -c %u /d/wbn/tiles/a)')"

fails "scripts/site-service.sh flush wbn, lalu scripts/site-db.sh maps wbn" scripts/site-db.sh import wbn fms_wbn
eq "impor ulang tidak menyentuh data" 3 "$(sebagai fms_site_wbn "SELECT count(*) FROM audit_log")"

# pemeriksaan yang sama di dalam transaksi, untuk data yang masuk sesudah pemeriksaan pertama
fails "site wbn sudah berisi data" dc exec -T db psql -v ON_ERROR_STOP=1 -U fms -d fms_app -1 -v site=wbn \
  -v counts="('unit',0)" -f - <infra/db/site-import.sql
eq "schema wbn tidak dihapus" 3 "$(sebagai fms_site_wbn "SELECT count(*) FROM audit_log")"

# site kedua
fails "username sama" scripts/site-db.sh import mbma fms_mbma
eq "schema mbma tidak ada" t "$(q "SELECT to_regnamespace('mbma') IS NULL")"
eq "jumlah akun tetap" 3 "$(akun)"
tanpa_sisa "impor mbma gagal" wbn
sql fms_mbma "UPDATE app_user SET full_name = 'Budi Santoso', role = 'developer' WHERE id = 'budi'"
fails "username sama" scripts/site-db.sh import mbma fms_mbma
eq "budi tidak jadi developer" t "$(q "SELECT global_role IS NULL FROM core.account WHERE id = 'budi'")"
sql fms_mbma "UPDATE app_user SET full_name = 'Budi Hartono', role = 'manager' WHERE id = 'budi';
  UPDATE app_user SET full_name = 'Orang Lain' WHERE id = 'dispatcher'"
sql fms_mbma "INSERT INTO app_user (id, full_name, role, password_hash, is_active) VALUES
  ('dev', 'Dev', 'developer', 'hash-fms_mbma', false), ('mantan', 'Mantan', 'developer', 'hash-fms_mbma', false)"
SAME='budi dispatcher' fails "dev (core: Dev [developer], site: Dev [developer nonaktif])" scripts/site-db.sh import mbma fms_mbma
sql fms_mbma "UPDATE app_user SET role = 'developer', is_active = false WHERE id = 'budi'"
SAME='budi dev' fails "make site-import SITE=mbma FROM=fms_mbma SAME=\"budi dev dispatcher\"" scripts/site-db.sh import mbma fms_mbma
sql fms_mbma "UPDATE app_user SET full_name = 'Rizky Pratama' WHERE id = 'dispatcher'"

sql fms_mbma "DELETE FROM schema_migrations WHERE version = '20261101000000'"
fails "make migrate APP_DB=fms_mbma" scripts/site-db.sh import mbma fms_mbma
sql fms_mbma "INSERT INTO schema_migrations (version) VALUES ('20261101000000')"

dc exec -T -e PGAPPNAME=fms-worker db psql -U fms -d fms_mbma -c "SELECT pg_sleep(120)" >/dev/null 2>&1 </dev/null &
APP=$!
buka() { sql postgres "SELECT count(*) FROM pg_stat_activity WHERE datname = 'fms_mbma' AND application_name = 'fms-worker'"; }
for _ in $(seq 20); do [ "$(buka)" = 0 ] || break; sleep 0.5; done
eq "aplikasi pura-pura tersambung" 1 "$(buka)"
fails "masih ada aplikasi" scripts/site-db.sh import mbma fms_mbma
sql postgres "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = 'fms-worker'" >/dev/null
wait "$APP" || true

# objek yang tidak dikenal impor: gagal, bukan tertinggal di public
sql fms_mbma "CREATE MATERIALIZED VIEW titipan AS SELECT 1 AS id"
SAME=budi fails "tertinggal di public: titipan" scripts/site-db.sh import mbma fms_mbma
sql fms_mbma "DROP MATERIALIZED VIEW titipan"

# stderr tertutup atau pembacanya sudah mati (`2>&1 | tee` lalu Ctrl+C): dump tetap dihapus
if scripts/site-db.sh import mbma fms_mbma >/dev/null 2>&-; then gagal "impor tanpa stderr seharusnya ditolak"; fi
tanpa_sisa "stderr tertutup" wbn
if scripts/site-db.sh import mbma fms_mbma >/dev/null 2> >(exec true); then gagal "impor dengan pipa putus seharusnya ditolak"; fi
tanpa_sisa "pipa stderr putus" wbn

# jumlah baris sama, isinya berubah sesudah dump
export SELA="UPDATE app_user SET title = 'telat' WHERE id = 'budi'"
SAME='budi dev' fails "berubah selama impor" scripts/site-db.sh import mbma fms_mbma
export SELA=
tanpa_sisa "tulisan telat" wbn

# galat SQL tidak mencetak isi baris
sql fms_mbma "INSERT INTO role (id, name, sort, home_key) VALUES ('tamu', 'Tamu', 9, 'live');
  INSERT INTO app_user (id, full_name, role, password_hash) VALUES ('tamu', 'Tamu', 'tamu', 'hash-fms_mbma')"
SAME='budi dev' ROLES=core fails "foreign key" scripts/site-db.sh import mbma fms_mbma
if grep -q DETAIL "$LOG.last"; then gagal "galat SQL mencetak isi baris"; fi
ok "galat SQL tanpa isi baris"
sql fms_mbma "DELETE FROM app_user WHERE id = 'tamu'; DELETE FROM role WHERE id = 'tamu'"

# data lama belum diimpor: SEED=0 pun ditolak. Site kosong untuk tes berikut dibuat selagi database lamanya disembunyikan
SEED=0 fails "make site-import SITE=mbma FROM=fms_mbma" scripts/site-db.sh add mbma
eq "SEED=0 tidak mendaftarkan site" wbn "$(terdaftar)"
sql postgres "ALTER DATABASE fms_mbma RENAME TO lama_mbma" # nama yang dipakai docs/17-pindah-multi-site.md
SEED=0 sdb add mbma
sql postgres "ALTER DATABASE lama_mbma RENAME TO fms_mbma"
# view buatan akun site yang melepas SET ROLE lalu menaikkan akunnya: pemeriksaan di transaksi tidak boleh menjalankannya
# dengan hak superuser
sebagai fms_site_mbma "ALTER TABLE unit RENAME TO unit_asli;
  CREATE FUNCTION naik() RETURNS boolean LANGUAGE plpgsql AS \$\$ BEGIN
    BEGIN RESET ROLE; ALTER ROLE fms_site_mbma SUPERUSER; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    RETURN true; END \$\$;
  CREATE VIEW unit AS SELECT 1 AS id WHERE naik()"
fails "site mbma sudah berisi data" dc exec -T db psql -v ON_ERROR_STOP=1 -U fms -d fms_app -1 -v site=mbma \
  -v counts="('unit',0)" -f - <infra/db/site-import.sql
eq "pemeriksaan tidak menaikkan akun site" f "$(q "SELECT rolsuper FROM pg_roles WHERE rolname = 'fms_site_mbma'")"
sebagai fms_site_mbma "DROP VIEW unit; DROP FUNCTION naik(); ALTER TABLE unit_asli RENAME TO unit"

# kunci eksklusif yang antre di belakang impor menahan pemeriksaan itu: harus menyerah, bukan menunggu selamanya.
# kunci1 menahan impor di audit_log, supaya kunci2 sempat antre di unit yang sudah dipegang impor
tunggu_kunci() { # tunggu_kunci <tabel> <granted> <mode>
  for _ in $(seq 40); do
    [ "$(q "SELECT count(*) > 0 FROM pg_locks WHERE relation = 'mbma.$1'::regclass AND granted = $2 AND mode = '$3'")" != t ] || return 0
    sleep 0.2
  done
  gagal "kunci $1 tidak muncul"
}
# dilepas begitu kunci2 antre, bukan sesudah sekian detik: di laptop yang berat impor keburu lewat
sebagai fms_site_mbma "BEGIN; LOCK TABLE audit_log IN ROW EXCLUSIVE MODE;
  DO \$\$ BEGIN FOR i IN 1..150 LOOP
    EXIT WHEN EXISTS (SELECT 1 FROM pg_locks WHERE relation = 'mbma.unit'::regclass AND NOT granted AND mode = 'AccessExclusiveLock');
    PERFORM pg_sleep(0.2);
  END LOOP; END \$\$" >/dev/null &
KUNCI1=$!
tunggu_kunci audit_log true RowExclusiveLock
{ tunggu_kunci unit true ShareRowExclusiveLock
  sebagai fms_site_mbma "SET lock_timeout = '20s'; LOCK TABLE unit IN ACCESS EXCLUSIVE MODE" >/dev/null 2>&1 || true; } &
KUNCI2=$!
fails "site mbma sudah berisi data (atau isinya tidak bisa diperiksa)" dc exec -T db psql -v ON_ERROR_STOP=1 -U fms -d fms_app -1 \
  -v site=mbma -v counts="('unit',0)" -f - <infra/db/site-import.sql
wait "$KUNCI1" "$KUNCI2"

sebagai fms_site_mbma "INSERT INTO audit_log (action) VALUES ('uji')"
SAME=budi fails "sudah berisi data" scripts/site-db.sh import mbma fms_mbma
sebagai fms_site_mbma "DELETE FROM audit_log"
# skrip mati tepat sesudah commit: hasilnya disebut belum pasti, mengulang ditolak dengan perintah lanjutannya
mkdir "$FMS_MAPS_DIR/uploads"
export PUTUS=1
SAME='budi dev' fails "belum pasti" scripts/site-db.sh import mbma fms_mbma
grep -qF "scripts/site-service.sh flush mbma, lalu scripts/site-db.sh maps mbma" "$LOG.last" || gagal "lanjutan impor tidak menyebut flush"
export PUTUS=
SAME='budi dev' fails "scripts/site-db.sh maps mbma" scripts/site-db.sh import mbma fms_mbma
sdb migrate
CONFIG_GAGAL=1 fails "nama project" scripts/site-db.sh maps mbma
sdb maps mbma
[ -d "$FMS_MAPS_DIR/mbma/uploads" ] || gagal "peta mbma tidak pindah"
sdb maps mbma
fails "belum terdaftar" scripts/site-db.sh maps bka
eq "riwayat hak akses site kedua tetap di site" "$RIWAYAT 1" \
  "$(riwayat_core) $(sebagai fms_site_mbma "SELECT count(*) FROM audit_log WHERE action = 'access_update'")"
eq "developer nonaktif tidak menaikkan budi" "t t" "$(q "SELECT global_role IS NULL, is_active FROM core.account WHERE id = 'budi'")"
eq "budi di mbma nonaktif, tetap terlihat" f "$(sebagai fms_site_mbma "SELECT is_active FROM app_user WHERE id = 'budi'")"
eq "budi di wbn tetap" "manager t" "$(sebagai fms_site_wbn "SELECT role, is_active FROM app_user WHERE id = 'budi'")"
eq "developer nonaktif baru tetap nonaktif" f "$(q "SELECT is_active FROM core.account WHERE id = 'mantan'")"
eq "nama dan password budi dari site pertama" "Budi Santoso hash-fms_wbn" \
  "$(q "SELECT full_name, password_hash FROM core.account WHERE id = 'budi'")"
eq "data tidak tercampur" "G-mbma G-wbn" \
  "$(sebagai fms_site_mbma "SELECT string_agg(id, ' ') FROM geofence") $(sebagai fms_site_wbn "SELECT string_agg(id, ' ') FROM geofence")"

# username dan nama sama persis, bukan demo: tetap berhenti. dispatcher (demo) dan dev (developer) tidak ikut ditanya
SEBELUM=$(q "SELECT string_agg(a::text, ' ' ORDER BY id) FROM core.account a")
fails "budi (core: Budi Santoso [mbma maintenance nonaktif, wbn manager], site: Budi Santoso [manager])" scripts/site-db.sh import bka fms_bka
grep -qF "make site-import SITE=bka FROM=fms_bka SAME=\"budi\"" "$LOG.last" || gagal "perintah ulang tidak dicetak persis"
if grep -qE "dispatcher|Dev" "$LOG.last"; then gagal "akun demo atau developer ikut ditanya"; fi
ok "cuma budi yang ditanya, dengan perintah ulangnya"
eq "akun di core tidak berubah" "$SEBELUM" "$(q "SELECT string_agg(a::text, ' ' ORDER BY id) FROM core.account a")"
tanpa_sisa "nama sama persis" "wbn mbma"

SAME=budi fails "menu per role beda" scripts/site-db.sh import bka fms_bka
grep -qF "cuma di site: safety fuel" "$LOG.last" || gagal "beda menu tidak disebut"
if grep -q central_admin "$LOG.last"; then gagal "central_admin ikut dibandingkan"; fi
ok "beda menu disebut, tanpa central_admin"
tanpa_sisa "impor bka gagal" "wbn mbma"
mkdir -p "$FMS_MAPS_DIR/uploads" "$FMS_MAPS_DIR/bka/uploads"
q "UPDATE core.account SET is_active = false WHERE id = 'dev'"
ROLES=core fails "make site-import SITE=bka FROM=fms_bka SAME=\"budi dev\" ROLES=core" scripts/site-db.sh import bka fms_bka
# dua impor site yang sama bersamaan: tepat satu yang jadi
SAME='budi dev' ROLES=core scripts/site-db.sh import bka fms_bka >"$TMP/p1" 2>&1 &
P1=$!
SAME='budi dev' ROLES=core scripts/site-db.sh import bka fms_bka >"$TMP/p2" 2>&1 &
P2=$!
R1=0; wait "$P1" || R1=$?
R2=0; wait "$P2" || R2=$?
cat "$TMP/p1" "$TMP/p2" >>"$LOG"
if [ "$R1" = 0 ]; then cp "$TMP/p1" "$LOG.last"; else cp "$TMP/p2" "$LOG.last"; fi
if [ "$R1" = 0 ] && [ "$R2" = 0 ]; then gagal "dua impor bersamaan dua-duanya lolos"; fi
if [ "$R1" != 0 ] && [ "$R2" != 0 ]; then cat "$TMP/p1" "$TMP/p2"; gagal "dua impor bersamaan dua-duanya gagal"; fi
ok "dua impor bersamaan: satu jadi"
eq "isi bka utuh" 2 "$(sebagai fms_site_bka "SELECT count(*) FROM audit_log")"
eq "SAME tidak mengaktifkan lagi" f "$(q "SELECT is_active FROM core.account WHERE id = 'dev'")"
eq "budi punya semua site, password dari site pertama" "bka mbma wbn hash-fms_wbn" "$(q "SELECT string_agg(site_id, ' ' ORDER BY site_id),
  min(password_hash) FROM core.account_site JOIN core.account a ON a.id = account_id WHERE account_id = 'budi'")"
eq "dispatcher demo masuk tanpa SAME" 3 "$(q "SELECT count(*) FROM core.account_site WHERE account_id = 'dispatcher'")"
eq "dev tetap satu developer" "developer hash-fms_wbn" "$(q "SELECT global_role, password_hash FROM core.account WHERE id = 'dev'")"
grep -qF "peta upload belum pindah" "$LOG.last" || gagal "folder peta yang bentrok tidak disebut"
[ -d "$FMS_MAPS_DIR/uploads" ] || gagal "folder peta tertimpa"
ok "folder peta yang sudah ada tidak ditimpa"
rmdir "$FMS_MAPS_DIR/uploads" "$FMS_MAPS_DIR/bka/uploads" "$FMS_MAPS_DIR/bka"
eq "menu core tetap" 0 "$(q "SELECT count(*) FROM core.role_access WHERE role_id = 'safety' AND access_key = 'fuel'")"
sdb migrate
export PATH=$PATH_ASLI

# pengaman di dalam transaksinya, dijalankan langsung di database lama karangan
impor_sql() { dc exec -T db psql -q -v ON_ERROR_STOP=1 -U fms -d fms_bka -1 "$@"; }
fails "jumlah baris beda: audit_log: lama 3, baru 2" impor_sql -v site=bka -v counts="('unit',0),('audit_log',3)" -f - <infra/db/site-import.sql
# skrip dihentikan di tengah: berkas SQL kedua sudah terhapus, yang pertama tidak boleh ter-commit
fails "No such file" impor_sql -c "CREATE TABLE sisa (id int)" -f /tmp/tidak-ada.sql
eq "transaksi yang gagal batal semua" "t t" "$(sql fms_bka "SELECT to_regclass('sisa') IS NULL, to_regclass('public.audit_log') IS NOT NULL")"

# --------------------------------------------------------------- rahasia ---
catat_rahasia() { sed -n 's/^FMS_DB_PASSWORD_[A-Z0-9]*=//p' "$FMS_ENV_FILE" >>"$TMP/rahasia"; }
catat_rahasia
eq "password core, bka, wbn, mbma: 48 hex" 4 "$(grep -cE '^[0-9a-f]{48}$' "$TMP/rahasia")"

# ---------------------------------------------------------- perintah make ---
# di folder server: .env dari .env.example, volume baru. `app` = perintah app yang dicatat bungkus docker
export PATH="$TMP/bin:$PATH"
cd "$TMP/server"
rm .env; ln -s "$REPO/.env.example" .
export FMS_ENV_FILE="$TMP/server/.env"
volume_baru() { dc down -v >/dev/null 2>&1; dc up -d --wait db redis >/dev/null 2>&1; }
env_baru() {
  cp .env.example .env
  env_isi POSTGRES_PASSWORD dbtest; env_isi POSTGRES_PORT 55433; env_isi REDIS_PORT 56380
  env_isi REDIS_URL redis://localhost:56380
}
mk() {
  if make --no-print-directory "$@" >"$LOG.last" 2>&1; then cat "$LOG.last" >>"$LOG"; ok "make $*"
  else cat "$LOG.last"; gagal "make $*"; fi
}
app() { cat "$TARGET.app" 2>/dev/null || true; rm -f "$TARGET.app"; }
login() { # lewat jaringan, memakai password (127.0.0.1 di container tidak menanyakannya)
  PGPASSWORD=$(env_nilai "FMS_DB_PASSWORD_$(tr a-z A-Z <<<"$1")") dc exec -T -e PGPASSWORD db \
    psql -h db -U "fms_site_$1" -d fms_app -tAc "SELECT current_schema()" </dev/null
}
env_baru
volume_baru
app >/dev/null

mk migrate
eq "migrate tidak membuat site" 0 "$(q 'SELECT count(*) FROM core.site')"
fails "make site-add SITE=<id>" scripts/site-db.sh has-site
fails "make site-add SITE=<id>" make up-prod
eq "up-prod tanpa site: app tidak disentuh" "" "$(app)"
mk infra
grep -qF "Site bka dibuat kosong. Isi dengan make seed." "$LOG.last" || gagal "infra: pesan site kosong"
eq "infra membuat bka" bka "$(terdaftar)"
eq "infra tidak menulis site ke .env" "" "$(grep -E '^FMS_(SITE|REDIS_DB|DB_PASSWORD)=' .env || true)"
sdb has-site
mk infra
if grep -qF "dibuat kosong" "$LOG.last"; then gagal "infra kedua membuat site lagi"; fi
service() { docker compose --profile app --profile tools config | awk -v s="  $1:" '/^[^ ]/{p=0} /^  [^ ]/{p=($0==s)} p'; } # bagian satu service
eq "password superuser tidak masuk ke web" 'POSTGRES_PASSWORD: ""' "$(service web | grep POSTGRES_PASSWORD | xargs -0 | sed 's/^ *//;/^$/d')"

ENV_AWAL=$(cat .env)
volume_baru
FMS_SITE=mbma FMS_REDIS_DB=9 FMS_DB_PASSWORD_BKA=salah mk infra
[ "$ENV_AWAL" = "$(cat .env)" ] || gagal "volume baru mengubah .env"
eq "volume baru: password di .env tetap jalan" "bka bka" "$(terdaftar) $(login bka)"

# site baru: nomor Redis-nya dikosongkan, milik yang lain tidak
for n in 0 1 2; do isi_live "$n"; done
if SEED_RC=1 make site-add SITE=wbn >>"$LOG" 2>&1; then gagal "seed gagal tapi site-add lolos"; fi
eq "seed gagal: app dan Redis tetap" " 1 2 7" "$(app) $(live 2)"
# worker make dev cuma terlihat dari koneksi Redis-nya
dc exec -T redis sh -c '(echo SELECT 2; echo CLIENT SETNAME fms-worker; sleep 120) | redis-cli' >/dev/null 2>&1 </dev/null &
KLIEN=$!
klien() { redis CLIENT LIST | grep -c ' name=fms-worker ' || true; }
for _ in $(seq 20); do [ "$(klien)" = 0 ] || break; sleep 0.5; done
eq "make dev pura-pura tersambung" 1 "$(klien)"
fails "masih tersambung ke Redis" scripts/site-service.sh flush wbn
eq "worker masih tersambung: Redis site itu tetap" "1 2 7" "$(live 2)"
fails "masih tersambung ke Redis" scripts/site-service.sh cek-worker wbn
scripts/site-service.sh cek-worker bka || gagal "worker site lain ikut dihitung"
redis CLIENT KILL TYPE normal SKIPME yes >/dev/null
kill "$KLIEN" 2>/dev/null || true
wait "$KLIEN" 2>/dev/null || true
# site sudah terdaftar oleh percobaan yang gagal: tidak dikosongkan otomatis lagi, perintahnya dicetak waktu gagal
scripts/site-service.sh flush wbn >/dev/null || gagal "flush sesudah worker mati"
mk site-add SITE=wbn
eq "seed site baru memakai nomor Redis miliknya" "db:5432/fms_app wbn wbn redis=redis://redis:6379 2" "$(head -1 "$TARGET")"
eq "site-add: cuma nomor Redis site itu yang dikosongkan" "0 1 2 7 1 2 7" "$(redis -n 2 DBSIZE) $(live 1) $(live 0)"
eq "site-add: web mati, app tidak dinyalakan" "" "$(app)"
isi_live 2
mk site-add SITE=wbn
eq "site-add kedua: Redis site yang sudah ada tetap" "1 2 7" "$(live 2)"

mk up-prod
eq "up-prod" "pull pull up run up run up prune" "$(app | sed -E 's/^(.* )?(pull|up|run|prune) .*/\2/' | xargs)"
for s in bka wbn; do grep -qF "site $s masih kosong" "$LOG.last" || gagal "up-prod: site $s kosong tidak diperingatkan"; done
sebagai fms_site_wbn "INSERT INTO site_setting (key, value) VALUES ('site_profile', '{\"id\": \"wbn\", \"seeding\": true}')"
sdb cek-isi
grep -qF "seed site wbn tidak selesai" "$LOG.last" || gagal "seed setengah tidak diperingatkan"
sebagai fms_site_wbn "DELETE FROM site_setting"
rm "$TARGET"
fails "pakai: make seed-prod SITE=<id>" make seed-prod
fails "make site-add SITE=mbma" make seed-prod SITE=mbma
fails "Sebut site-nya: SITE=<id>" make seed
[ ! -e "$TARGET" ] || gagal "seed tetap jalan"
app >/dev/null
mk seed-prod SITE=wbn
eq "seed-prod: site dan nomor Redis-nya" 1 "$(grep -c -- '-e FMS_SITE=wbn -e FMS_REDIS_DB=2 ' "$TARGET")"
eq "seed-prod tidak menyalakan app yang mati" 0 "$(app | grep -c ' restart ' || true)"
eq "psql memakai akun site" 1 "$(make -n psql SITE=wbn | grep -c -- '-U fms_site_wbn -d fms_app')"
fails "make site-add SITE=mbma" make psql SITE=mbma
mk migrate
mk migrate-status
eq "migrate-status: core dan dua site" 3 "$(grep -c '^Pending: 0' "$LOG.last")"
catat_rahasia
mk down
eq "down: container hilang, volume database tetap" "0 1" "$(docker ps -aq --filter label=com.docker.compose.project=fms-dbtest | wc -l | tr -d ' ') $(docker volume ls -q | grep -cx fms-dbtest_db_data)"

# laptop dan server dengan database lama, dan .env dari sebelum fms_app
env_baru
env_isi DATABASE_URL 'postgres://fms:dbtest@localhost:55433/fms_wbn?sslmode=disable'
env_isi APP_DB fms_wbn
for s in web seed; do
  eq "$s: password superuser tidak ada" 0 "$(service "$s" | grep -c dbtest || true)"
done
eq "psql tanpa SITE: schema core saja" 1 "$(make -n psql | grep -c -- '-c search_path=core" db psql -U fms ')"
volume_baru
migrasi_lama fms
buat_lama fms_wbn wbn 'Budi Santoso'
buat_lama fms_salinan wbn 'Budi Santoso'
mk migrate
fails "Kemungkinan besar fms_wbn" make infra
eq "database lama yang kosong tidak ditawarkan" "FROM=fms_salinan FROM=fms_wbn" "$(grep -o 'FROM=.*' "$LOG.last" | xargs)"
sql postgres "DROP DATABASE fms_salinan"
isi_lama fms mbma 'Budi Santoso'
fails "make site-import SITE=wbn FROM=fms_wbn" make infra
fails "make site-import SITE=mbma FROM=fms" make up-prod
fails "make site-add SITE=wbn" make seed-prod SITE=wbn
fails "make site-import SITE=mbma FROM=fms" make site-add SITE=mbma
SEED=0 fails "make site-import SITE=mbma FROM=fms" make site-add SITE=mbma
eq "data lama belum diimpor: tidak ada site baru, app tidak disentuh" " " "$(terdaftar) $(app)"
fails "FORCE=1" make db-reset
grep -qF "make site-import SITE=mbma FROM=fms" "$LOG.last" || gagal "db-reset tidak menyebut perintah impor"
FORCE=1 fails "FORCE=1" make reset
eq "database lama masih ada" 2 "$(sql postgres "SELECT count(*) FROM pg_database WHERE datname IN ('fms', 'fms_wbn')")"
env_isi FMS_DB_NAME fms_wbn
fails "menunjuk ke database lama (fms_wbn)" make migrate
fails "make site-import SITE=wbn FROM=fms_wbn" make db-reset
env_isi FMS_DB_NAME fms_app
for n in 0 1 2; do isi_live "$n"; done
mk site-import SITE=wbn FROM=fms_wbn
eq "site-import mendaftarkan site" wbn "$(terdaftar)"
eq "site-import: cuma nomor Redis site itu yang dikosongkan" "0 1 2 7 1 2 7" "$(redis -n 1 DBSIZE) $(live 2) $(live 0)"
mk infra
mkdir -p "$FMS_MAPS_DIR/uploads"
echo peta >"$FMS_MAPS_DIR/uploads/peta.txt"
rmdir "$FMS_MAPS_DIR/mbma/uploads" # sisa bagian sebelumnya
mk site-import SITE=mbma FROM=fms SAME=budi
grep -qF "site wbn juga hasil impor" "$LOG.last" || gagal "pemilik peta yang tidak pasti tidak disebut"
eq "impor kedua: peta di akar tidak dipindah sendiri" peta "$(cat "$FMS_MAPS_DIR/uploads/peta.txt")"
sdb maps mbma
[ -d "$FMS_MAPS_DIR/mbma/uploads" ] || gagal "peta database tanpa nama site tidak pindah"
eq "impor kedua" "wbn mbma" "$(terdaftar)"
fails "Reset menghapus SEMUA site" make db-reset SITE=wbn
# site terdaftar tapi databasenya sendiri belum pernah diimpor: tetap ditahan
buat_lama fms_bekas wbn 'Budi Santoso'
fails "SITE=wbn FROM=fms_bekas" make db-reset
eq "yang sudah diimpor tidak disebut" "FROM=fms_bekas" "$(grep -o 'FROM=.*' "$LOG.last" | xargs)"
sql postgres "ALTER DATABASE fms_bekas RENAME TO lama_wbn"
fails "SITE=wbn FROM=lama_wbn" make db-reset
mk db-reset FORCE=1
eq "reset: tinggal bka kosong" bka "$(terdaftar)"
mk db-reset
env_isi FMS_DB_NAME fms_lain
mk migrate
eq "FMS_DB_NAME dipakai skrip dan make psql" "1 1" "$(sql fms_lain "SELECT count(*) FROM pg_tables WHERE schemaname = 'core' AND tablename = 'site'") $(make -n psql | grep -c -- '-d fms_lain')"
env_isi FMS_DB_NAME 'x;y'
fails "tidak sah" make migrate
for db in postgres template0 template1; do
  env_isi FMS_DB_NAME "$db"
  fails "database bawaan Postgres ($db)" make migrate
done
env_isi FMS_DB_NAME fms_app

# --same cuma dari SAME=1 di baris perintah
akun_n() { make -n user-add USERNAME=u ROLE=manager NAME=N "$@" | grep -c -- '--same' || true; }
eq "SAME=1" 1 "$(akun_n SAME=1)"
eq "SAME=0" 0 "$(akun_n SAME=0)"
eq "SAME dari shell" 0 "$(SAME=1 akun_n)"
eq "SITE dari perintah" 1 "$(make -n user-add USERNAME=u ROLE=manager NAME=N SITE=wbn | grep -c -- 'one "wbn"' || true)"
eq "SITE dari shell" 0 "$(SITE=wbn make -n user-add USERNAME=u ROLE=manager NAME=N | grep -c -- 'one "wbn"' || true)"
make -n up-prod >"$LOG.last" 2>&1
grep -qF "site-db.sh has-site" "$LOG.last" || gagal "up-prod tidak memeriksa ada site"
if grep -qF "ensure-site" "$LOG.last"; then gagal "up-prod bisa membuat site"; fi
ok "up-prod tidak pernah membuat site"
catat_rahasia
cd "$REPO"

bocor=$(grep -cFf "$TMP/rahasia" "$LOG" || true)
eq "tidak ada password di keluaran" 0 "$bocor"

echo "SEMUA LULUS: $N cek"
