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
printf 'FMS_DB_PASSWORD_CORE=\nSESSION_SECRET=abc' >"$FMS_ENV_FILE"
: >"$LOG"

dc() { docker compose --env-file "$FMS_ENV_FILE" --profile app --profile tools "$@"; }
bersih() {
  dc down -v >/dev/null 2>&1 || true
  docker volume rm fms-dbtest_site_maps >/dev/null 2>&1 || true
  rm -f "$LOG" "$LOG.last" "$FMS_ENV_FILE" "$TMP/bin/node" "$TMP/bin/pnpm" "$TMP/bin/docker" "$TMP/p1" "$TMP/p2" "$TMP/site-maps/wbn/uploads/peta.txt"
  rmdir "$TMP/bin" "$TMP/site-maps/mbma/uploads" "$TMP/site-maps/mbma" "$TMP/site-maps/wbn/uploads" "$TMP/site-maps/wbn" "$TMP/site-maps" "$TMP" 2>/dev/null || true
}
trap bersih EXIT

N=0
ok() { N=$((N + 1)); echo "ok   $1"; }
gagal() { echo "GAGAL $1"; exit 1; }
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
dc up -d --wait db >/dev/null 2>&1

# ------------------------------------------------------- migrate dan add ---
sdb migrate
eq "belum ada site" 0 "$(q 'SELECT count(*) FROM core.site')"
SEED=0 sdb add bka
SEED=0 sdb add wbn

tabel() { q "SELECT count(*) FROM pg_class WHERE relnamespace = 'bka'::regnamespace AND relkind = 'r'"; }
fk_core() {
  q "SELECT count(*) FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid
     WHERE c.contype = 'f' AND c.confrelid = 'core.account'::regclass AND t.relnamespace = 'bka'::regnamespace"
}
situs() { q "SELECT string_agg(id || '=' || redis_db, ' ' ORDER BY sort) FROM core.site"; }
eq "bka: tabel" 48 "$(tabel)"
eq "bka: FK ke core" 23 "$(fk_core)"
eq "redis_db" "bka=1 wbn=2" "$(situs)"
eq "nama site dari site.json" "Site Bukit Arang" "$(q "SELECT name FROM core.site WHERE id = 'bka'")"
eq "tidak ada tabel aplikasi di public" 0 \
  "$(q "SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'spatial_ref_sys'")"

ENV_AWAL=$(cat "$FMS_ENV_FILE")
SEED=0 sdb add bka
sdb migrate
sdb status
eq "diulang: tabel" 48 "$(tabel)"
eq "diulang: FK ke core" 23 "$(fk_core)"
eq "diulang: redis_db" "bka=1 wbn=2" "$(situs)"
[ "$ENV_AWAL" = "$(cat "$FMS_ENV_FILE")" ] || gagal "password di .env berubah"
ok "password di .env tetap"
eq "nilai lain di .env utuh" "SESSION_SECRET=abc" "$(grep '^SESSION_SECRET=' "$FMS_ENV_FILE")"

# ------------------------------------------------------------------ view ---
q "INSERT INTO core.account (id, full_name, password_hash, global_role) VALUES
     ('dev', 'Dev', 'x', 'developer'), ('pusat', 'Pusat', 'x', 'admin_pusat'), ('a', 'A', 'x', NULL), ('b', 'B', 'x', NULL);
   INSERT INTO core.account_site (account_id, site_id, role_id) VALUES ('a', 'bka', 'manager'), ('b', 'wbn', 'safety')"
eq "bka: isi app_user" "a dev pusat" "$(sebagai fms_site_bka "SELECT string_agg(id, ' ' ORDER BY id) FROM app_user")"
eq "wbn: role pusat" "admin_pusat t" "$(sebagai fms_site_wbn "SELECT role, is_active FROM app_user WHERE id = 'pusat'")"
eq "app_user tanpa password_hash" 0 \
  "$(q "SELECT count(*) FROM information_schema.columns WHERE table_schema = 'bka' AND table_name = 'app_user' AND column_name = 'password_hash'")"
sebagai fms_site_bka "INSERT INTO site_setting (key, value, updated_by) VALUES ('site_profile', '{}', 'a')"
eq "FK ke core menerima akun yang ada" a "$(sebagai fms_site_bka "SELECT updated_by FROM site_setting WHERE key = 'site_profile'")"
fails "foreign key" sebagai fms_site_bka "UPDATE site_setting SET updated_by = 'hantu' WHERE key = 'site_profile'"

# ------------------------------------------------------------------ izin ---
denied fms_site_bka "SELECT 1 FROM wbn.unit"
denied fms_site_bka "SELECT 1 FROM core.account"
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
sebagai fms_site_bka "DROP FUNCTION intip(text)"

# unit diganti view yang menaikkan akun site jadi superuser kalau dibaca superuser. Tanpa SEED=0 supaya `seeded`
# jalan. Isinya dibuat tampak sudah di-seed, jadi seed asli tidak dipanggil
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

# ----------------------------------------------------------------- impor ---
# mulai dari fms_app kosong. node dan pnpm palsu: impor harus jalan di server tanpa Node
sql() { dc exec -T db psql -v ON_ERROR_STOP=1 -U fms -d "$1" -qtA -F ' ' -c "$2" </dev/null; }
sql postgres "DROP DATABASE fms_app WITH (FORCE)"
sdb migrate
mkdir "$TMP/bin"
printf '#!/bin/sh\nexit 99\n' | tee "$TMP/bin/node" >"$TMP/bin/pnpm"
# docker dibungkus untuk gangguan di tengah impor. SELA: SQL ke database lama sesudah dump. PUTUS: docker mati sesudah
# transaksi selesai di container. CONFIG_GAGAL: `docker compose config` gagal
DOCKER_ASLI=$(command -v docker)
export DOCKER_ASLI
cat >"$TMP/bin/docker" <<'SH'
#!/bin/sh
case "$*" in *" config") [ -z "$CONFIG_GAGAL" ] || exit 1 ;; esac
"$DOCKER_ASLI" "$@"
rc=$?
case "$*" in
  *pg_restore*) [ -z "$SELA" ] || "$DOCKER_ASLI" exec fms-dbtest-db-1 psql -q -U fms -d fms_mbma -c "$SELA" </dev/null ;;
  *import=1*) [ -z "$PUTUS" ] || exit 137 ;;
esac
exit $rc
SH
chmod +x "$TMP/bin/node" "$TMP/bin/pnpm" "$TMP/bin/docker"
PATH_ASLI=$PATH
export PATH="$TMP/bin:$PATH"

# buat_lama <db> <profil> <nama budi>: database per site seperti sebelum fms_app, data karangan
buat_lama() {
  DATABASE_URL="postgres://fms:dbtest@db:5432/$1?sslmode=disable" dc run --rm -T -e DATABASE_URL migrate --wait up \
    >"$LOG.last" 2>&1 </dev/null || { cat "$LOG.last"; gagal "membuat database lama $1"; }
  sql "$1" "INSERT INTO app_user (id, full_name, role, password_hash) VALUES
      ('dispatcher', 'Rizky Pratama', 'dispatcher', 'hash-$1'), ('budi', '$3', 'manager', 'hash-$1');
    INSERT INTO site_setting (key, value, updated_by) VALUES ('site_profile', '{\"id\": \"$2\"}', 'budi');
    INSERT INTO audit_log (actor, action, entity_id) VALUES ('budi', 'uji', '$1'), (NULL, 'uji', 'baris' || chr(10) || 'dua');
    INSERT INTO geofence (id, name, type, geom)
      VALUES ('G-$2', 'Uji $2', 'loading', ST_GeomFromText('MULTIPOLYGON(((117 0, 117.01 0, 117.01 0.01, 117 0)))', 4326));
    DELETE FROM role_access WHERE role_id = 'safety' AND access_key = 'reports'"
}
# isi_tabel <db> <schema>: md5 isi tiap tabel, tanpa tiga tabel yang jadi view
isi_tabel() {
  sql "$1" "SELECT string_agg(relname || ':' || (xpath('/row/m/text()', query_to_xml(format(
      'SELECT count(*) || md5(coalesce(string_agg(t::text, chr(10) ORDER BY t::text), '''')) AS m FROM %I.%I t', '$2', relname),
      false, true, '')))[1]::text, ' ' ORDER BY relname) FROM pg_class c
    WHERE relkind = 'r' AND relnamespace = '$2'::regnamespace AND relname NOT IN ('app_user', 'role', 'role_access')
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')"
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
JEJAK=$(jejak fms_wbn)
ISI=$(isi_tabel fms_wbn public)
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
grep -qF "Akun demo: dispatcher. Cek" "$LOG.last" || gagal "akun demo tidak disebut di ringkasan"
tanpa_sisa "impor wbn" wbn
eq "budi di wbn" "manager t" "$(sebagai fms_site_wbn "SELECT role, is_active FROM app_user WHERE id = 'budi'")"
eq "dispatcher is_demo" t "$(q "SELECT is_demo FROM core.account WHERE id = 'dispatcher'")"
eq "budi is_demo" f "$(q "SELECT is_demo FROM core.account WHERE id = 'budi'")"
eq "safety punya reports di core" 0 "$(q "SELECT count(*) FROM core.role_access WHERE role_id = 'safety' AND access_key = 'reports'")"
eq "menu admin_pusat di core" 21 "$(q "SELECT count(*) FROM core.role_access WHERE role_id = 'admin_pusat'")"
eq "impor: FK ke core" 23 "$(q "SELECT count(*) FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid
  WHERE c.contype = 'f' AND c.confrelid = 'core.account'::regclass AND t.relnamespace = 'wbn'::regnamespace")"
eq "impor: tabel" 48 "$(q "SELECT count(*) FROM pg_class WHERE relnamespace = 'wbn'::regnamespace AND relkind = 'r'")"
eq "baris audit_log" 2 "$(sebagai fms_site_wbn "SELECT count(*) FROM audit_log")"
eq "isi semua tabel sama" "$ISI" "$(isi_tabel fms_app wbn)"
eq "semua milik akun site" "" "$(q "SELECT string_agg(relname, ' ') FROM pg_class WHERE relnamespace = 'wbn'::regnamespace
  AND relkind IN ('r', 'S', 'v') AND relowner <> 'fms_site_wbn'::regrole AND relname NOT IN ('app_user', 'role', 'role_access')")"
eq "nomor id lanjut" 3 "$(sebagai fms_site_wbn "INSERT INTO audit_log (action) VALUES ('uji') RETURNING id")"
eq "fungsi dan view jalan" 0 "$(sebagai fms_site_wbn "SELECT count(fms_destination_box('x')) + (SELECT count(*) FROM v_production_shift)")"
eq "database lama tidak berubah" "$JEJAK" "$(jejak fms_wbn)"
eq "peta di folder pindah" peta "$(cat "$FMS_MAPS_DIR/wbn/uploads/peta.txt")"
eq "peta di volume pindah" "ubin 1000" "$(di_volume 'echo $(cat /d/wbn/tiles/a) $(stat -c %u /d/wbn/tiles/a)')"

fails "scripts/site-db.sh maps wbn" scripts/site-db.sh import wbn fms_wbn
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
SAME='budi dev' fails "SAME='budi dev dispatcher' scripts/site-db.sh import mbma fms_mbma" scripts/site-db.sh import mbma fms_mbma
sql fms_mbma "UPDATE app_user SET full_name = 'Rizky Pratama' WHERE id = 'dispatcher'"

sql fms_mbma "DELETE FROM schema_migrations WHERE version = '20261101000000'"
fails "ketinggalan migrasi" scripts/site-db.sh import mbma fms_mbma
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

SEED=0 sdb add mbma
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
sebagai fms_site_mbma "DROP VIEW unit; DROP FUNCTION naik(); ALTER TABLE unit_asli RENAME TO unit;
  INSERT INTO audit_log (action) VALUES ('uji')"
SAME=budi fails "sudah berisi data" scripts/site-db.sh import mbma fms_mbma
sebagai fms_site_mbma "DELETE FROM audit_log"
# skrip mati tepat sesudah commit: hasilnya disebut belum pasti, mengulang ditolak dengan perintah lanjutannya
mkdir "$FMS_MAPS_DIR/uploads"
export PUTUS=1
SAME='budi dev' fails "belum pasti" scripts/site-db.sh import mbma fms_mbma
export PUTUS=
SAME='budi dev' fails "scripts/site-db.sh maps mbma" scripts/site-db.sh import mbma fms_mbma
sdb migrate
CONFIG_GAGAL=1 fails "nama project" scripts/site-db.sh maps mbma
sdb maps mbma
[ -d "$FMS_MAPS_DIR/mbma/uploads" ] || gagal "peta mbma tidak pindah"
sdb maps mbma
fails "belum terdaftar" scripts/site-db.sh maps bka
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
grep -qF "SAME='budi' scripts/site-db.sh import bka fms_bka" "$LOG.last" || gagal "perintah ulang tidak dicetak persis"
if grep -qE "dispatcher|Dev" "$LOG.last"; then gagal "akun demo atau developer ikut ditanya"; fi
ok "cuma budi yang ditanya, dengan perintah ulangnya"
eq "akun di core tidak berubah" "$SEBELUM" "$(q "SELECT string_agg(a::text, ' ' ORDER BY id) FROM core.account a")"
tanpa_sisa "nama sama persis" "wbn mbma"

SAME=budi fails "menu per role beda" scripts/site-db.sh import bka fms_bka
grep -qF "cuma di site: safety fuel" "$LOG.last" || gagal "beda menu tidak disebut"
if grep -q admin_pusat "$LOG.last"; then gagal "admin_pusat ikut dibandingkan"; fi
ok "beda menu disebut, tanpa admin_pusat"
tanpa_sisa "impor bka gagal" "wbn mbma"
mkdir -p "$FMS_MAPS_DIR/uploads" "$FMS_MAPS_DIR/bka/uploads"
q "UPDATE core.account SET is_active = false WHERE id = 'dev'"
ROLES=core fails "SAME='budi dev' ROLES=core scripts/site-db.sh import bka fms_bka" scripts/site-db.sh import bka fms_bka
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
sed -n 's/^FMS_DB_PASSWORD_[A-Z0-9]*=//p' "$FMS_ENV_FILE" >"$TMP/rahasia"
eq "password core, bka, wbn, mbma: 48 hex" 4 "$(grep -cE '^[0-9a-f]{48}$' "$TMP/rahasia")"
bocor=$(grep -cFf "$TMP/rahasia" "$LOG" || true)
rm -f "$TMP/rahasia"
eq "tidak ada password di keluaran" 0 "$bocor"

echo "SEMUA LULUS: $N cek"
