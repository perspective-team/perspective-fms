#!/usr/bin/env bash
# Tes scripts/bench-sites.sh tanpa container: docker, curl, dan sleep diganti tiruan. Bawaan tiruan = tepat di batas,
# jadi lulus. Tiap kasus menaikkan satu ukuran sedikit dan harus GAGAL dengan nama ukuran itu.
set -euo pipefail
cd "$(dirname "$0")/.."

unset COMPOSE_PROJECT_NAME POSTGRES_USER WEB_DOCKER_PORT BENCH_MAX_LAG BENCH_SKIP
TMP=$(mktemp -d)
trap 'rm -r "$TMP"' EXIT
mkdir -p "$TMP/bin" "$TMP/repo/scripts"
for f in scripts/bench-sites.sh scripts/site-service.sh; do ln -s "$PWD/$f" "$TMP/repo/$f"; done
ln -s "$PWD/packages" "$TMP/repo/packages"

cat >"$TMP/bin/docker" <<'STUB'
#!/usr/bin/env bash
echo "$*" >>"$CATATAN"
S=$(cat "$HITUNG") # sampel ke berapa, 0 = belum mulai
# rusak <perintah>: dari sampel ke-3 perintah itu gagal
rusak() { [ "$RUSAK" = "$1" ] && [ "$S" -ge 3 ]; }
case "$*" in
  "ps "*compose.project=*) printf 'cdb db \ncredis redis \n'; [ -n "$TANPA_WEB" ] || echo 'cweb web ' ;;
  "ps "*perspective-fms.stack=*)
    for s in mbma wbn; do for v in worker simulator mapconv; do echo "c$s$v $v $s"; done; done ;;
  "inspect "*)
    ! rusak inspect || exit 1
    for c in "${@:4}"; do
      jalan=true oom=false ulang=0 mulai=$MULAI
      if [ "$S" -ge 3 ] && [ "$c" = cwbnworker ]; then
        case "$KEJADIAN" in
          hilang) echo "error: no such object: $c" >&2; continue ;;
          mati) jalan=false ;;
          oom) oom=true ;;
          ulang) ulang=1 ;;
          restart) mulai=2026-01-01T00:00:00.5Z ;;
        esac
      fi
      echo "$c $jalan $oom $ulang $mulai"
    done
    [ "$KEJADIAN" != hilang ] || [ "$S" -lt 3 ] ;;
  "logs "*) [ -z "$LOG_MATI" ] || exit 1
    echo "$MULAI {\"live\":false,\"msg\":\"progres\"}"
    case "$*" in *wbn*) [ -z "$TIDAK_LIVE" ] || exit 0 ;; esac
    echo "$LIVE {\"live\":true,\"msg\":\"progres\"}"
    echo "2099-01-01T00:00:00.1Z {\"live\":true,\"msg\":\"progres\"}" ;;
  "stats "*)
    ! rusak stats || exit 1
    [ "$MACET" != stats ] || [ "$S" -lt 5 ] || exec /bin/sleep 60
    for c in "${@:5}"; do
      cpu=0.00% persen=10.00% mem=102400KiB
      case "$c" in
        cdb) cpu=$CPU_DB persen=$PERSEN_DB mem=$MEM_DB ;;
        cmbmaworker) cpu=$CPU_WORKER; [ "$S" -lt 30 ] || mem=$MEM_AKHIR ;;
        cwbnworker) cpu=50.00% ;;
      esac
      [ "$KOSONG" != "$c" ] || { cpu=-- persen=-- mem=--; }
      echo "$c $cpu $persen $mem / 1GiB"
    done ;;
  "exec "*psql*)
    cat >"$SQL"
    ! rusak psql || exit 2
    printf 'umur data|mbma|15\numur data|wbn|%s\n' "$UMUR"
    printf 'koneksi database|fms_core|%s\nkoneksi database|fms_site_mbma|20\nkoneksi database|fms_site_wbn|%s\n' "$K_CORE" "$K_WBN" ;;
  "exec "*redis-cli*)
    ! rusak redis || exit 1
    printf 'mbma 500\nwbn %s\n' "$LAG" ;;
  *) echo "tiruan tidak kenal: $*" >&2; exit 9 ;;
esac
STUB
# dipanggil sekali tiap sampel: penghitung sampelnya di sini
cat >"$TMP/bin/curl" <<'STUB'
#!/usr/bin/env bash
echo "curl $*" >>"$CATATAN"
[ "$RUSAK" = web ] && [ "$(cat "$HITUNG")" -ge 3 ] && { printf 000; exit 7; }
printf '%s' "$WEB"
STUB
# jeda antar sampel dilewati, dan itu tanda sampel berikutnya mulai. Jeda pendek tetap menunggu sungguhan
cat >"$TMP/bin/sleep" <<'STUB'
#!/usr/bin/env bash
case "$1" in 0.*) exec /bin/sleep 0.02 ;; esac
echo $(($(cat "$HITUNG") + 1)) >"$HITUNG"
STUB
chmod +x "$TMP/bin/"*
export PATH="$TMP/bin:$PATH" CATATAN="$TMP/panggilan" HITUNG="$TMP/hitung" SQL="$TMP/sql"

SEKARANG=$(date +%s)
waktu() { node -e 'console.log(new Date((process.argv[1] - process.argv[2]) * 1000).toISOString())' "$SEKARANG" "$1"; }
export MULAI LIVE
MULAI=$(waktu 5000); LIVE=$(waktu 4400) # live tepat 600 detik sesudah nyala
export RUSAK= KEJADIAN= LOG_MATI= TIDAK_LIVE= MACET= KOSONG= TANPA_WEB= WEB=200 UMUR=0.4 LAG=0 K_CORE=5 K_WBN=0
# total memori tepat 4096 MiB (8 x 100 + 3296), total CPU tepat 200%
export CPU_DB=100.00% CPU_WORKER=50.00% PERSEN_DB=80.00% MEM_DB=3.21875GiB MEM_AKHIR=110MiB

export FMS_ENV_FILE="$TMP/env" FMS_SITE_LIST=$'mbma 2\nwbn 1'
printf 'POSTGRES_USER=orang\nPOSTGRES_PASSWORD=rahasia-super\nFMS_DB_PASSWORD_MBMA=rahasia-mbma\nFMS_DB_NAME=db_uji\nWEB_DOCKER_PORT=3999\n' >"$FMS_ENV_FILE"

N=0
ok() { N=$((N + 1)); echo "ok   $1"; }
gagal() { echo "GAGAL $1"; printf '%s\n' "${out:-}"; exit 1; }
bench() { rc=0; : >"$CATATAN"; echo 0 >"$HITUNG"; out=$("$TMP/repo/scripts/bench-sites.sh" "$@" 2>&1) || rc=$?; ! grep -q rahasia <<<"$out" || gagal "password tercetak"; }
csv() { sed -n 's/^Hasil: //p' <<<"$out"; }
# baris terakhir layar dan CSV harus sama
akhir() {
  [ "$(tail -1 <<<"$out")" = "$1" ] || gagal "baris terakhir seharusnya: $1"
  [ "$(tail -1 "$TMP/repo/$(csv)")" = "$1" ] || gagal "baris terakhir CSV seharusnya: $1"
}
lulus() { bench "${1:-1}"; [ "$rc" = 0 ] || gagal "seharusnya lulus (rc $rc)"; akhir LULUS; }
jatuh() { bench "${2:-1}"; [ "$rc" = 1 ] || gagal "seharusnya exit 1 (rc $rc): $1"; akhir "GAGAL: $1"; }
tolak() { bench "$@"; [ "$rc" = 1 ] || gagal "seharusnya ditolak: $*"; [ -z "$(csv)" ] || gagal "seharusnya belum mulai: $*"; }
has() { grep -qF -- "$1" <<<"$out" || gagal "tidak ada: $1"; }

lulus
[ "$(grep -c ',web,web,200$' "$TMP/repo/$(csv)")" = 6 ] || gagal "1 menit seharusnya 6 sampel"
has 'memori bocor tidak dinilai'
grep -q '^curl .*http://localhost:3999/api/health$' "$CATATAN" || gagal "port web dari .env"
grep -q '^exec .*default_transaction_read_only=on.* cdb psql .*-U orang -d db_uji' "$CATATAN" || gagal "psql"
grep -q 'label=com.docker.compose.project=perspective-fms ' "$CATATAN" || gagal "stack bawaan"
COMPOSE_PROJECT_NAME=fms-uji lulus
grep -q 'label=com.docker.compose.project=fms-uji ' "$CATATAN" || gagal "stack lain"
grep -q 'label=perspective-fms.stack=fms-uji ' "$CATATAN" || gagal "stack lain"
! grep -qE '^(stop|start|rm|run|restart|kill|compose) ' "$CATATAN" || gagal "docker diubah"
ok "tepat di batas: lulus, container dicari lewat label"

BENCH_MAX_LAG=0 jatuh 'antrean telemetri'
LAG=501 jatuh 'antrean telemetri'
UMUR=15.1 jatuh 'umur data'
UMUR=-600 jatuh 'umur data'
UMUR=99 BENCH_SKIP=age lulus; has 'umur data diabaikan'
PERSEN_DB=80.10% jatuh 'memori per container'
MEM_DB=3.23GiB jatuh 'memori total'
CPU_DB=100.10% jatuh CPU
CPU_WORKER=50.10% CPU_DB=1.00% jatuh CPU
K_CORE=6 jatuh 'koneksi database'
K_WBN=21 jatuh 'koneksi database'
WEB=503 jatuh web
LIVE=$(waktu 4399) jatuh pemanasan
TIDAK_LIVE=1 jatuh pemanasan
ok "tiap batas bisa gagal"

MEM_DB=3GiB lulus 10
MEM_DB=3GiB MEM_AKHIR=111MiB jatuh 'memori bocor' 10
ok "memori bocor: 10% lulus, 11% gagal"

for k in hilang mati oom ulang restart; do KEJADIAN=$k jatuh container; has wbn/worker; done
ok "container hilang, mati, OOM, atau restart"

# mulai dari sampel ke-3, jadi angka sampel lama tidak boleh terpakai lagi
RUSAK=redis jatuh 'antrean telemetri'
RUSAK=psql jatuh 'umur data, koneksi database'
UMUR= jatuh 'umur data'
RUSAK=stats jatuh 'memori per container, memori total, CPU'
KOSONG=cwbnmapconv jatuh 'memori per container, memori total, CPU'
RUSAK=inspect jatuh container
RUSAK=web jatuh web
LOG_MATI=1 jatuh pemanasan
ok "ukuran yang tidak terbaca bukan nol"

LAMA=$SECONDS
FMS_SITE_LIST='mbma 2' MACET=stats jatuh 'memori per container, memori total, CPU, sampel'
[ $((SECONDS - LAMA)) -lt 20 ] || gagal "docker macet tidak dibatasi"
ok "docker yang macet: sampel dihentikan"

tolak; tolak 0; tolak abc; BENCH_SKIP=umur tolak 1; BENCH_MAX_LAG=x tolak 1
TANPA_WEB=1 tolak 1; has web
FMS_SITE_LIST='mbma 2
bka 3' tolak 1; has bka/worker
COMPOSE_PROJECT_NAME='../x' tolak 1
ok "salah pakai dan service yang tidak jalan ditolak sebelum mulai"

echo "$N kasus lulus"
