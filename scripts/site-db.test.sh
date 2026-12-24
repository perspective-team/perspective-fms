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
  rm -f "$LOG" "$LOG.last" "$FMS_ENV_FILE"
  rmdir "$TMP" 2>/dev/null || true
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

# --------------------------------------------------------------- rahasia ---
sed -n 's/^FMS_DB_PASSWORD_[A-Z0-9]*=//p' "$FMS_ENV_FILE" >"$TMP/rahasia"
eq "password core, bka, wbn: 48 hex" 3 "$(grep -cE '^[0-9a-f]{48}$' "$TMP/rahasia")"
bocor=$(grep -cFf "$TMP/rahasia" "$LOG" || true)
rm -f "$TMP/rahasia"
eq "tidak ada password di keluaran" 0 "$bocor"

echo "SEMUA LULUS: $N cek"
