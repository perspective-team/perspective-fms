#!/usr/bin/env bash
# Database fms_app: schema core (akun, role, daftar site) dan satu schema per site dengan akun database sendiri.
#   scripts/site-db.sh migrate      migrasi core, lalu semua site terdaftar (tidak pernah membuat site)
#   scripts/site-db.sh status       status migrasi core dan tiap site
#   scripts/site-db.sh add <site>   buat dan daftarkan site, lalu seed (SEED=0: tanpa seed, SEED_ARGS=--only=master: tanpa
#                                   histori). Aman diulang
#   scripts/site-db.sh import <site> <db lama>   salin database lama (satu database per site) ke schema site, tanpa seed.
#                                   SAME="budi": orang yang sama dengan budi di core, bisa login ke kedua site. ROLES=core: pakai menu role di core
#   scripts/site-db.sh active [site]     cetak site aktif (FMS_SITE di .env), gagal dengan perintah berikutnya kalau belum
#                                   terdaftar, atau kalau bukan site yang disebut
#   scripts/site-db.sh cek-isi      peringatan kalau site aktif belum punya unit atau seed terakhirnya tidak selesai
#   scripts/site-db.sh cek-reset    gagal kalau ada database lama berisi yang belum diimpor: volumenya akan dihapus
#   scripts/site-db.sh activate <site>   jadikan site aktif di .env (FMS_SITE, FMS_REDIS_DB, password). App tidak disentuh: pindah site lewat scripts/site.sh
#   scripts/site-db.sh ensure-site  laptop: belum ada site sama sekali, buat FMS_SITE (atau bka) kosong. Lalu sama dengan active
#   scripts/site-db.sh maps <site>  pindahkan peta upload lama ke folder site. Dipanggil import, aman diulang
# Butuh Docker dan bash saja. Seed: pnpm kalau ada node_modules (laptop), selain itu image worker (server). Service db harus sudah nyala.
# FMS_ENV_FILE mengganti .env. Password akun database dibuat di sini dan cuma lewat stdin atau env.
set -euo pipefail
cd "$(dirname "$0")/.."

ENV_FILE="${FMS_ENV_FILE:-.env}"
[ -f "$ENV_FILE" ] || { echo "$ENV_FILE belum ada: jalankan make .env dulu" >&2; exit 1; }

# set -e tetap berlaku di dalam fungsi (tidak seperti `migrate_site x || ...`), nama yang gagal disebut di sini
STEP=
ULANG='Perbaiki lalu ulangi perintah yang sama.'
DUMP=
selesai() {
  local rc=$?
  # beres-beres dulu, baru mencetak: stderr bisa sudah putus (`2>&1 | tee` lalu Ctrl+C), dan pesan yang gagal tidak
  # boleh menghentikan penghapusan. Isi dump memuat hash password
  set +e
  trap '' INT TERM HUP PIPE
  if [ -n "$DUMP" ] && ! dc exec -T db rm -r "$DUMP" </dev/null >/dev/null 2>&1; then
    echo "Hapus manual di container db: $DUMP" >&2
  fi
  if [ "$rc" != 0 ] && [ -n "$STEP" ]; then echo "Gagal di $STEP. $ULANG" >&2; fi
  exit "$rc"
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

# cuma dari .env, seperti password akunnya
DB=$(envget FMS_DB_NAME); DB=${DB:-fms_app}
[[ $DB =~ ^[a-z_][a-z0-9_]*$ ]] || { echo "FMS_DB_NAME di $ENV_FILE tidak sah: '$DB' (huruf kecil, angka, garis bawah)" >&2; exit 1; }
case "$DB" in postgres|template0|template1)
  echo "FMS_DB_NAME di $ENV_FILE adalah database bawaan Postgres ($DB). Isi dengan nama lain, contoh fms_app." >&2; exit 1 ;;
esac

# urutan sama dengan compose: variabel shell menang atas .env
PGUSER_=${POSTGRES_USER:-$(envget POSTGRES_USER)}; PGUSER_=${PGUSER_:-fms}
PGPASS_=${POSTGRES_PASSWORD:-$(envget POSTGRES_PASSWORD)}; PGPASS_=${PGPASS_:-fms_dev_pw}
PGDB_=${POSTGRES_DB:-$(envget POSTGRES_DB)}; PGDB_=${PGDB_:-fms}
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

# volume baru: healthcheck sudah hijau di server sementara initdb (socket saja), tunggu yang asli lewat TCP
tunggu_db() { dc exec -T db sh -c 'for i in $(seq 30); do pg_isready -q -h 127.0.0.1 && exit; sleep 1; done; exit 1' </dev/null; }

ensure_db() {
  tunggu_db
  db_psql postgres <<SQL
SELECT 'CREATE DATABASE "$DB"' WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = '$DB') \gexec
SQL
  [ "$(q "SELECT to_regclass('public.app_user') IS NULL")" = t ] ||
    { echo "FMS_DB_NAME di $ENV_FILE menunjuk ke database lama ($DB). Isi dengan nama lain, contoh fms_app." >&2; exit 1; }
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

nomor_redis() { q "SELECT redis_db FROM core.site WHERE id = '$1'"; }

# FMS_DB_PASSWORD: salinan untuk mapconv, yang tidak memuat .env
activate() {
  local nomor
  nomor=$(nomor_redis "$1")
  [ -n "$nomor" ] || { echo "site $1 belum terdaftar, jadi belum punya nomor Redis" >&2; exit 1; }
  envset FMS_SITE "$1"
  envset FMS_REDIS_DB "$nomor"
  envset FMS_DB_PASSWORD "$(envget "$(pw_key "$1")")"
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
  # password site aktif bisa baru dibuat ulang di atas, dan .env lama belum punya FMS_REDIS_DB
  if [ "$(envget FMS_SITE)" = "$1" ] && [ -n "$(nomor_redis "$1")" ]; then activate "$1"; fi
  STEP=
}

sites() { q "SELECT id FROM core.site ORDER BY sort, id"; }

# as_site <site> <sql>: jalan sebagai akun site.
as_site() { dc exec -T db psql -q -v ON_ERROR_STOP=1 -U "fms_site_$1" -d "$DB" -tAc "$2" </dev/null; }

# Impor menghapus isi yang ada, jadi cuma boleh kalau pasti kosong: gagal memeriksa dianggap berisi. Data yang diisi orang selalu punya baris di salah satu tabel ini. Superuser tidak pernah SELECT dari objek milik site: isinya
# bisa view dengan fungsi buatan akun itu
berisi() {
  [ "$(q "SELECT to_regnamespace('$1') IS NULL")" != t ] || return 1
  [ "$(as_site "$1" "SELECT EXISTS (SELECT 1 FROM $1.unit) OR EXISTS (SELECT 1 FROM $1.site_setting)
    OR EXISTS (SELECT 1 FROM $1.audit_log)")" != f ]
}

# isi_site <site>: kosong | berisi | setengah. Seed menandai baris site_profile `seeding` sampai langkah
# terakhirnya (packages/db/src/seed/run.ts). Tanpa tanda itu = selesai, termasuk site hasil impor
isi_site() {
  as_site "$1" "SELECT CASE
    WHEN EXISTS (SELECT 1 FROM $1.site_setting WHERE key = 'site_profile' AND value ? 'seeding') THEN 'setengah'
    WHEN EXISTS (SELECT 1 FROM $1.unit) OR EXISTS (SELECT 1 FROM $1.site_setting)
      OR EXISTS (SELECT 1 FROM $1.audit_log) THEN 'berisi' ELSE 'kosong' END"
}

# profil_lama <db lama>: id site di dalamnya
profil_lama() {
  db_psql "$1" -tAc "SELECT coalesce((SELECT value->>'id' FROM public.site_setting WHERE key = 'site_profile'), 'bka')" </dev/null
}

# Baris "<site> <db>" per database lama (satu database per site) yang berisi dan site-nya belum terdaftar. `semua`: juga
# yang site-nya sudah terdaftar tapi database itu sendiri tidak pernah diimpor (tandanya komentar schema dari impor).
# `|| return`: set -e tidak berlaku di dalam $(...), dan gagal memeriksa tidak boleh terbaca "tidak ada data lama"
database_lama() {
  local semua="${1:-}" dbs db jenis isi setting id sudah=
  dbs=$(db_psql postgres -tAc "SELECT datname FROM pg_database WHERE (datname = '$PGDB_' OR starts_with(datname, '${PGDB_}_')
    OR datname = '$DB') AND datallowconn ORDER BY datname" </dev/null) || return 1
  if [ -z "$semua" ]; then
    sudah=$(sites) || return 1
  elif grep -qxF "$DB" <<<"$dbs"; then
    sudah=$(q "SELECT obj_description(oid, 'pg_namespace') FROM pg_namespace WHERE obj_description(oid, 'pg_namespace') IS NOT NULL") || return 1
  fi
  for db in $dbs; do
    jenis=$(db_psql "$db" -tAc "SELECT CASE WHEN to_regclass('public.app_user') IS NULL THEN 'bukan'
      WHEN to_regclass('public.site_setting') IS NULL THEN 'tanpa_profil' ELSE 'profil' END" </dev/null) || return 1
    setting=
    case "$jenis" in
      bukan) continue ;;
      tanpa_profil) id=bka ;;
      *)
        id=$(profil_lama "$db") || return 1
        setting="OR EXISTS (SELECT 1 FROM public.site_setting)"
        ;;
    esac
    isi=$(db_psql "$db" -tAc "SELECT EXISTS (SELECT 1 FROM public.unit) OR EXISTS (SELECT 1 FROM public.audit_log) $setting" </dev/null) || return 1
    [ "$isi" != f ] || continue
    if [ -n "$semua" ]; then
      grep -qxF "impor dari $db" <<<"$sudah" || echo "$id $db"
    else
      grep -qxF "$id" <<<"$sudah" || echo "$id $db"
    fi
  done
}

# perintah_impor <baris dari database_lama>
perintah_impor() {
  local id db dipakai
  while read -r id db; do echo "  make site-import SITE=$id FROM=$db"; done <<<"$1"
  # dulu aplikasi memakai APP_DB, atau POSTGRES_DB kalau kosong
  dipakai=$(envget APP_DB); dipakai=${dipakai:-$PGDB_}
  for id in $(cut -d' ' -f1 <<<"$1" | sort | uniq -d); do
    echo "Site $id ada di lebih dari satu database lama. Impor SATU saja, yang datanya dipakai."
    if grep -qxF "$id $dipakai" <<<"$1"; then echo "Kemungkinan besar $dipakai: itu yang terakhir dipakai aplikasi (APP_DB di $ENV_FILE)."; fi
  done
}

# active [site yang diminta ...]: site di .env, kalau memang terdaftar. App yang jalan tanpa ini membuka site yang tidak ada
active() {
  local aktif ada lama diminta
  aktif=$(envget FMS_SITE)
  ada=$(sites) || { echo "Daftar site di database $DB tidak terbaca. Jalankan dulu: make infra, di server make infra-base" >&2; return 1; }
  if [ -n "$aktif" ] && grep -qxF "$aktif" <<<"$ada"; then
    for diminta in "$@"; do
      [ "$diminta" != "$aktif" ] || continue
      echo "Yang diminta site $diminta, tapi site aktif $aktif. Perintah ini mengganti isi site aktif, jadi dibatalkan." >&2
      echo "Pindah dulu: make site SITE=$diminta, di server make site-prod SITE=$diminta" >&2
      return 1
    done
    echo "$aktif"
    return
  fi
  lama=$(database_lama) || return 1
  {
    if [ -n "$aktif" ]; then echo "Site $aktif (FMS_SITE di $ENV_FILE) belum ada di database $DB."; else echo "Belum ada site aktif."; fi
    if [ -n "$lama" ]; then
      echo "Ada database lama yang belum diimpor. Jalankan:"
      perintah_impor "$lama"
    else
      echo "Buat site baru: make site-add SITE=${aktif:-<id>}   (pilihan:$(printf ' %s' $PROFILES))"
    fi
    if [ -n "$ada" ]; then echo "Atau pakai site yang sudah ada ($(echo $ada)): make site SITE=<id>, di server make site-prod SITE=<id>"; fi
  } >&2
  return 1
}

cek_isi() {
  local id isi
  id=$(active)
  isi=$(isi_site "$id")
  if [ "$isi" = setengah ]; then
    echo "PERHATIAN: seed site $id tidak selesai, datanya tidak lengkap. Ulangi: make seed, di server make seed-prod. Semua isi site ini dihapus dulu, termasuk yang sudah diisi orang." >&2
  elif [ "$isi" = kosong ]; then
    echo "PERHATIAN: site $id masih kosong. Isi data awal: make seed, di server make seed-prod. Punya database lama: make site-import SITE=$id FROM=<db lama>" >&2
  elif [ "$(as_site "$id" "SELECT EXISTS (SELECT 1 FROM $id.unit)")" != t ]; then
    echo "PERHATIAN: site $id belum punya unit, jadi layarnya kosong. Isi data awal: make seed, di server make seed-prod. Semua isi site ini diganti." >&2
  fi
}

cek_reset() {
  local lama
  if [ $# -gt 0 ]; then
    echo "Reset menghapus SEMUA site, bukan cuma $*, jadi dibatalkan. Mengisi ulang satu site: make site SITE=$1, lalu make seed" >&2
    exit 1
  fi
  tunggu_db
  lama=$(database_lama semua)
  [ -n "$lama" ] || return 0
  {
    echo "Reset dibatalkan: volume ini masih menyimpan database lama yang belum diimpor, dan bisa jadi satu-satunya salinan. Impor dulu:"
    perintah_impor "$lama"
    echo "Kalau memang boleh hilang: ulangi dengan FORCE=1"
  } >&2
  exit 1
}

ensure_site() {
  local ada lama id
  ada=$(sites)
  lama=$(database_lama)
  if [ -z "$ada" ] && [ -z "$lama" ]; then
    id=$(envget FMS_SITE)
    id=${id:-bka}
    cek_id "$id"
    SEED=0 add_site "$id"
    echo "Site $id dibuat kosong. Isi dengan make seed."
  fi
  active >/dev/null
}

# Seed mengosongkan tabel, dan nilai yang tidak dikirim diambilnya sendiri dari .env repo: semua alamat disebut di sini.
# Password lewat env, tidak pernah di argumen perintah
seed_site() {
  local key nomor
  echo "== seed site $1 (master, peta, histori)"
  key=$(pw_key "$1")
  # nomor site ini, bukan FMS_REDIS_DB di .env: itu data live site yang sedang aktif
  nomor=$(nomor_redis "$1")
  [ -n "$nomor" ] || { echo "nomor Redis site $1 tidak terbaca" >&2; exit 1; }
  [ -d node_modules ] || ULANG="Kalau image worker masih versi lama: docker compose --profile app pull worker. $ULANG"
  (
    export FMS_SITE="$1" SITE_PROFILE="$1" FMS_DB_NAME="$DB" FMS_REDIS_DB="$nomor" REDIS_URL
    export FMS_DB_PASSWORD_CORE="$(envget FMS_DB_PASSWORD_CORE)" "$key=$(envget "$key")"
    if [ -d node_modules ]; then
      export FMS_DB_HOST=localhost FMS_DB_PORT="$PGPORT_"
      REDIS_URL=$(envget REDIS_URL)
      pnpm seed ${SEED_ARGS:-} </dev/null
    else
      echo "Tidak ada node_modules: seed memakai image worker (FMS_IMAGE_TAG, kosong = latest), yang bisa lebih lama dari kode di folder ini."
      export FMS_DB_HOST=db FMS_DB_PORT=5432
      REDIS_URL=redis://redis:6379
      dc --profile app run --rm -T -e FMS_SITE -e SITE_PROFILE -e FMS_DB_HOST -e FMS_DB_PORT -e FMS_DB_NAME \
        -e FMS_DB_PASSWORD_CORE -e "$key" -e REDIS_URL -e FMS_REDIS_DB worker node dist/seed.js ${SEED_ARGS:-} </dev/null
    fi
  )
}

# Image dari sebelum ada nomor Redis per site membuang data live di nomor 0, milik app yang sedang jalan. Namanya ada di
# pesan error processSite, jadi tetap ada di bundle
cek_image() {
  dc --profile app run --rm -T --no-deps worker grep -q FMS_REDIS_DB dist/seed.js </dev/null || {
    echo "Image worker di mesin ini belum mengenal FMS_REDIS_DB (atau tidak bisa dijalankan), jadi site $1 tidak dibuat dan tidak di-seed." >&2
    echo "Ambil yang baru: docker compose --profile app pull worker. Lalu ulangi perintah yang sama." >&2
    exit 1
  }
}

site_json() { if [ "$1" = bka ]; then cat data/master/site.json; else cat "data/profiles/$1/site.json"; fi; }

add_site() {
  local sitejson lama isi
  sitejson=$(site_json "$1")
  # juga dengan SEED=0: site yang sudah terdaftar tidak ditawari impor lagi, dan mapconv menghapus file peta tanpa baris
  lama=$(database_lama)
  lama=$(grep "^$1 " <<<"$lama" || true)
  if [ -n "$lama" ]; then
    echo "Data lama site $1 belum diimpor, jadi site ini tidak dibuat. Jalankan:" >&2
    perintah_impor "$lama" >&2
    exit 1
  fi
  # sebelum ada yang ditulis. Site yang sudah berisi tidak di-seed, jadi tidak butuh image
  if [ "${SEED:-}" != 0 ] && [ ! -d node_modules ]; then
    case "$(isi_site "$1" 2>/dev/null || true)" in berisi|setengah) ;; *) cek_image "$1" ;; esac
  fi
  migrate_site "$1"
  STEP="site $1"
  # terakhir: site yang gagal di tengah tidak terdaftar, jadi tidak ikut `migrate` dan `add` tinggal diulang
  db_psql "$DB" -v site="$1" -v sitejson="$sitejson" -f - <infra/db/site-register.sql
  # FMS_SITE sudah menunjuk ke sini sebelum site-nya ada (volume baru): nomor Redis baru diketahui sekarang
  [ "$(envget FMS_SITE)" != "$1" ] || activate "$1"
  if [ "${SEED:-}" != 0 ]; then
    isi=$(isi_site "$1")
    case "$isi" in
      kosong)
        ULANG="Perbaiki lalu ulangi perintah yang sama. Kalau lalu ditolak karena seed tidak selesai, ikuti perintah yang dicetak di sana."
        seed_site "$1"
        ;;
      berisi) echo "== site $1 sudah berisi data, tidak di-seed" ;;
      setengah)
        # tidak diulang sendiri: tablet bisa sudah mengisi sesi, P2H, dan HM, dan itu tidak terbedakan dari isi seed
        ULANG="Seed site $1 sebelumnya tidak selesai, datanya tidak lengkap. Skrip ini tidak mengulangnya: seed menghapus semua isi site,
termasuk yang sudah diisi operator dan kantor. Kalau boleh dihapus: SEED=0 make site SITE=$1, lalu make seed
(di server: SEED=0 make site-prod SITE=$1, lalu make seed-prod)."
        exit 1
        ;;
      *)
        ULANG="Isi site $1 tidak bisa diperiksa, jadi tidak di-seed."
        exit 1
        ;;
    esac
  fi
  # sesudah seed: seed yang gagal tidak meninggalkan site kosong sebagai site aktif
  [ -n "$(envget FMS_SITE)" ] || activate "$1"
  STEP=
}

# versi migrasi terakhir sebelum fms_app: database lama harus sudah sampai sini. LEGACY_COMMIT: kode terakhir sebelum
# fms_app, `make migrate` di sana memigrasi satu database (APP_DB)
LEGACY_LAST=20261214000100
LEGACY_COMMIT=f17cba9

# Peta upload dari sebelum ada folder per site: akar folder/volume ke subfolder site. Aman diulang, folder yang sudah
# ada tidak ditimpa
move_maps() {
  local dir="${FMS_MAPS_DIR:-data/local/site-maps}" vol vols pindah
  pindah='set -e; cd "$1"; for x in uploads tiles tmp; do
    [ -e "$x" ] || continue
    if [ -e "$2/$x" ]; then echo "$1/$2/$x sudah ada" >&2; exit 1; fi
    mkdir -p "$2"; mv "$x" "$2/"
  done'
  if [ -d "$dir" ]; then sh -c "$pindah" sh "$dir" "$1" || return 1; fi
  vol=$(dc config | sed -n 's/^name: //p') || vol=
  [ -n "$vol" ] || { echo "nama project compose tidak terbaca, volume peta tidak diperiksa" >&2; return 1; }
  vol="${vol}_site_maps"
  vols=$(docker volume ls -q) || return 1
  if grep -qxF "$vol" <<<"$vols"; then
    # image redis sudah pasti ada di mesin ini. uid 1000 = user node di image app
    docker run --rm -v "$vol:/d" redis:7-alpine sh -c "$pindah; [ ! -d \"\$2\" ] || chown -R 1000:1000 \"\$2\"" sh /d "$1" || return 1
  fi
}

cek_terdaftar() {
  [ "$(q "SELECT count(*) FROM core.site WHERE id = '$1'")" = 1 ] || { echo "site $1 belum terdaftar" >&2; exit 1; }
}

maps_site() {
  cek_terdaftar "$1"
  move_maps "$1" || { echo "Peta upload site $1 belum pindah semua." >&2; exit 1; }
  echo "Peta upload site $1 beres."
}

# import_site <site> <db lama>
import_site() {
  local id="$1" lama="$2" profil versi v kurang sitejson users counts n tulisan demo peta= rc=0
  lama_q() { db_psql "$lama" -tAc "$1" </dev/null; }
  tolak() { echo "$1" >&2; exit 1; }
  cek_aplikasi() {
    [ "$(lama_q "SELECT count(*) FROM pg_stat_activity WHERE datname = '$lama' AND application_name LIKE 'fms%'")" = 0 ] ||
      tolak "masih ada aplikasi yang tersambung ke $lama. Matikan dulu: docker compose --profile app stop web worker simulator mapconv
Di laptop, hentikan juga make dev."
  }
  # jumlah baris yang pernah ditulis: ikut naik oleh UPDATE, yang tidak terlihat dari jumlah baris
  jumlah_tulisan() { lama_q "SELECT coalesce(sum(n_tup_ins + n_tup_upd + n_tup_del), 0) FROM pg_stat_user_tables"; }

  if ! [[ $lama =~ ^[A-Za-z0-9_-]+$ ]] || [ "$(db_psql postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '$lama'" </dev/null)" != 1 ]; then
    tolak "database lama '$lama' tidak ada"
  fi
  [ "$(lama_q "SELECT relkind FROM pg_class WHERE oid = to_regclass('public.app_user')")" = r ] ||
    tolak "$lama bukan database FMS lama (tidak punya tabel app_user)"
  versi=$(ls infra/db/migrations | sed -n 's/^\([0-9]\{14\}\)_.*\.sql$/\1/p')
  kurang=
  for v in $versi; do [ "$v" -gt "$LEGACY_LAST" ] || kurang="$kurang,('$v')"; done
  kurang=$(lama_q "SELECT string_agg(v, ' ') FROM (VALUES ${kurang#,}) x(v) WHERE v NOT IN (SELECT version FROM public.schema_migrations)")
  [ -z "$kurang" ] || tolak "$lama ketinggalan migrasi: $kurang. Jalankan dulu migrasi versi aplikasi lama:
  git checkout $LEGACY_COMMIT
  make migrate APP_DB=$lama
  git checkout -
Lalu ulangi perintah impor yang sama."
  profil=$(profil_lama "$lama")
  [ "$profil" = "$id" ] || tolak "$lama berisi site $profil, bukan $id"
  if berisi "$id"; then tolak "site $id sudah berisi data (atau isinya tidak bisa diperiksa), impor dibatalkan.
Kalau impor sebelumnya terputus, datanya sudah tersimpan. Lanjutkan: scripts/site-db.sh migrate, lalu scripts/site-db.sh maps $id"; fi
  cek_aplikasi

  STEP="impor $lama ke site $id"
  echo "== $STEP"
  sitejson=$(site_json "$id")
  users=$(cat data/master/users.json)
  ensure_role "fms_site_$id" "$(pw_key "$id")" "$id, public"
  tulisan=$(jumlah_tulisan)
  DUMP=$(dc exec -T db mktemp -d /tmp/fms-import.XXXXXX </dev/null)
  dc exec -T db sh -c 'umask 077; pg_dump -U "$1" -Fc -f "$3/lama.dump" "$2" &&
    pg_restore -n public --no-owner --no-privileges -f "$3/lama.sql" "$3/lama.dump"' sh "$PGUSER_" "$lama" "$DUMP" </dev/null
  # dihitung sesudah dump: baris yang masuk di antaranya membuat jumlahnya beda, jadi impor batal
  counts=$(lama_q "SELECT count(*) || '|' || string_agg(format('(%L,%s)', relname, (xpath('/row/c/text()', query_to_xml(
      format('SELECT count(*) AS c FROM public.%I', relname), false, true, '')))[1]::text), ',')
    FROM pg_class c WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace AND NOT EXISTS (
      SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')")
  n=${counts%%|*}
  # berkas, bukan stdin: stdin yang putus di tengah (Ctrl+C) dibaca psql sebagai selesai, lalu setengahnya di-commit
  cat infra/db/site-import.sql infra/db/site-register.sql infra/db/site-accounts.sql infra/db/site-link.sql |
    dc exec -T db sh -c 'cat >"$1/pindah.sql"' sh "$DUMP"
  cek_aplikasi
  [ "$(jumlah_tulisan)" = "$tulisan" ] || tolak "isi $lama berubah selama impor. Pastikan tidak ada yang menulis ke sana"

  # psql di container bisa tetap menyelesaikan transaksinya walau skrip ini mati
  ULANG="Hasil impor belum pasti. Tunggu 1 menit, lalu ulangi perintah yang sama: kalau ditolak karena site $id sudah berisi
data, impornya sudah tersimpan. Lanjutkan: scripts/site-db.sh migrate, lalu scripts/site-db.sh maps $id"
  # kunci: impor lain menunggu, karena semuanya lewat schema public. terse: DETAIL bisa memuat isi baris (hash password)
  db_psql "$DB" -1 -c "SELECT pg_advisory_xact_lock(hashtext('fms_import'))" -v VERBOSITY=terse \
    -v import=1 -v site="$id" -v lama="$lama" -v counts="${counts#*|}" -v same="${SAME:-}" -v roles="${ROLES:-}" \
    -v users="$users" -v sitejson="$sitejson" -f "$DUMP/lama.sql" -f "$DUMP/pindah.sql" </dev/null >/dev/null || rc=$?
  # 3 = SQL gagal, psql sudah membatalkan semuanya
  [ "$rc" != 3 ] || ULANG='Perbaiki lalu ulangi perintah yang sama.'
  [ "$rc" = 0 ] || exit "$rc"
  ULANG="Impornya sudah tersimpan. Lanjutkan: scripts/site-db.sh migrate, lalu scripts/site-db.sh maps $id"

  # peta masih di akar folder cuma sebelum ada folder per site: FMS_SITE belum pernah diisi, atau nama database tanpa site
  if [ -z "$(envget FMS_SITE)" ] || [ "$lama" = "$PGDB_" ]; then peta=1; fi
  [ -n "$(envget FMS_SITE)" ] || activate "$id"
  if [ -n "$peta" ] && ! move_maps "$id"; then
    echo "PERHATIAN: peta upload belum pindah semua. Bereskan sebab di atas, lalu: scripts/site-db.sh maps $id" >&2
  fi
  migrate_site "$id"
  as_site "$id" "SET client_min_messages = error; ANALYZE"
  echo "Site $id: $n tabel cocok jumlah barisnya, $(q "SELECT count(*) FROM core.account_site WHERE site_id = '$id'") akun."
  demo=$(q "SELECT string_agg(a.id, ' ' ORDER BY a.id) FROM core.account a JOIN core.account_site x ON x.account_id = a.id
    WHERE x.site_id = '$id' AND a.is_demo")
  [ -z "$demo" ] || echo "Akun demo: $demo. Cek satu per satu kalau site ini pernah memberi mereka password sendiri."
  echo "Database lama $lama tidak diubah."
}

# cek_id <site>
cek_id() {
  valid_id "$1" || { echo "id site tidak boleh dipakai: '$1' (huruf kecil dan angka, 2 sampai 16, bukan nama halaman)" >&2; exit 1; }
  if ! printf ' %s ' $PROFILES | grep -q " $1 "; then
    echo "site $1 belum punya profil. pilihan:$(printf ' %s' $PROFILES)" >&2
    exit 1
  fi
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
    cek_id "${2:-}"
    add_site "$2"
    ;;
  import)
    cek_id "${2:-}"
    import_site "$2" "${3:-}"
    ;;
  active) active "${@:2}" ;;
  cek-isi) cek_isi ;;
  cek-reset) cek_reset "${@:2}" ;;
  activate)
    cek_id "${2:-}"
    cek_terdaftar "$2"
    activate "$2"
    ;;
  ensure-site) ensure_site ;;
  maps)
    cek_id "${2:-}"
    maps_site "$2"
    ;;
  *)
    echo "perintah tidak dikenal: ${1:-} (pakai: migrate, status, add <site>, import <site> <db lama>, active [site], activate <site>, ensure-site, cek-isi, cek-reset, maps <site>)" >&2
    exit 1
    ;;
esac
