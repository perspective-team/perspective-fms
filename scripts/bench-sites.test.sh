#!/usr/bin/env bash
# Tes scripts/bench-sites.sh tanpa container: docker, curl, dan sleep diganti tiruan. Bawaan tiruan = tepat di batas,
# jadi lulus. Tiap ukuran yang dinaikkan sedikit harus GAGAL dengan namanya. Beberapa ukuran digabung dalam satu putaran
# supaya tes ini singkat, rinciannya dicek satu per satu.
set -euo pipefail
cd "$(dirname "$0")/.."

unset COMPOSE_PROJECT_NAME POSTGRES_USER WEB_DOCKER_PORT BENCH_MAX_LAG BENCH_SKIP
TMP=$(mktemp -d)
trap 'rm -r "$TMP"' EXIT
mkdir -p "$TMP/bin" "$TMP/repo/scripts"
for f in scripts/bench-sites.sh scripts/site-service.sh; do ln -s "$PWD/$f" "$TMP/repo/$f"; done
ln -s "$PWD/packages" "$TMP/repo/packages"

cat >"$TMP/bin/docker" <<'STUB'
#!/bin/bash
echo "$*" >>"$CATATAN"
read -r S <"$HITUNG" # sampel ke berapa, 0 = belum mulai
# dari sampel ke-3 semua perintah gagal
rusak() { [ -n "$RUSAK" ] && [ "$S" -ge 3 ]; }
case "$*" in
  "ps "*compose.project=*) printf 'cdb db \ncredis redis \n'; [ -n "$TANPA_WEB" ] || echo 'cweb web ' ;;
  "ps "*perspective-fms.stack=*)
    for s in mbma wbn; do for v in worker simulator mapconv; do echo "c$s$v $v $s"; done; done ;;
  "inspect "*)
    ! rusak || exit 1
    for c in "${@:4}"; do
      jalan=true oom=false ulang=0 mulai=$MULAI
      [ -z "$KEJADIAN" ] || [ "$S" -lt 3 ] || case "$c" in
        cwbnworker) echo "error: no such object: $c" >&2; continue ;;
        cwbnsimulator) jalan=false ;;
        cwbnmapconv) oom=true ;;
        cmbmaworker) ulang=1 ;;
        cmbmasimulator) mulai=2026-01-01T00:00:00.5Z ;;
      esac
      echo "$c $jalan $oom $ulang $mulai"
    done
    [ -z "$KEJADIAN" ] || [ "$S" -lt 3 ] ;;
  "logs "*) [ -z "$LOG_MATI" ] || exit 1
    echo "$MULAI {\"live\":false,\"msg\":\"progres\"}"
    case "$*" in *wbn*) [ -z "$TIDAK_LIVE" ] || exit 0 ;; esac
    echo "$LIVE {\"live\":true,\"msg\":\"progres\"}"
    echo "2099-01-01T00:00:00.1Z {\"live\":true,\"msg\":\"progres\"}" ;;
  "stats "*)
    ! rusak || exit 1
    [ -z "$MACET" ] || [ "$S" -lt 5 ] || exec /bin/sleep 60
    for c in "${@:5}"; do
      cpu=0.00% persen=10.00% mem=102400KiB
      case "$c" in
        cdb) cpu=$CPU_DB persen=$PERSEN_DB mem=$MEM_DB ;;
        cmbmaworker) cpu=$CPU_WORKER; [ "$S" -lt 30 ] || mem=$MEM_AKHIR ;;
        cwbnworker) cpu=50.00%; [ "$S" -lt 30 ] || mem=110MiB ;;
      esac
      [ "$KOSONG" != "$c" ] || { cpu=-- persen=-- mem=--; }
      echo "$c $cpu $persen $mem / 1GiB"
    done ;;
  # umur data: tiap site lewat akunnya sendiri. Superuser yang menyentuh telemetry ditolak
  "exec "*" -U fms_site_"*)
    akun="$*"
    akun=${akun##* -U fms_site_}
    akun=${akun%% *}
    ! rusak || exit 2
    case "$*" in *" FROM \"$akun\".telemetry "*) ;; *) exit 9 ;; esac
    if [ "$akun" = wbn ]; then printf '%b\n' "$UMUR"; else echo 15; fi ;;
  "exec "*psql*)
    sql=$(cat)
    ! rusak || exit 2
    case "$sql" in *telemetry*) exit 9 ;; *"application_name <> 'bench-sites'"*) ;; *) exit 9 ;; esac
    printf 'fms_core|%s\nfms_site_mbma|20\nfms_site_wbn|%s\n' "$K_CORE" "$K_WBN" ;;
  "exec "*redis-cli*)
    ! rusak || exit 1
    printf 'mbma 500\nwbn %s\n' "$LAG" ;;
  *) echo "tiruan tidak kenal: $*" >&2; exit 9 ;;
esac
STUB
# dipanggil sekali tiap sampel: penghitung sampelnya di sini
cat >"$TMP/bin/curl" <<'STUB'
#!/bin/bash
read -r S <"$HITUNG"
echo "curl $*" >>"$CATATAN"
[ -n "$RUSAK" ] && [ "$S" -ge 3 ] && { printf 000; exit 7; }
printf '%s' "$WEB"
STUB
# jeda antar sampel dilewati, dan itu tanda sampel berikutnya mulai. Jeda pendek tetap menunggu sungguhan
cat >"$TMP/bin/sleep" <<'STUB'
#!/bin/bash
case "$1" in 0.*) exec /bin/sleep 0.05 ;; esac
read -r S <"$HITUNG"
echo $((S + 1)) >"$HITUNG"
STUB
chmod +x "$TMP/bin/"*
export PATH="$TMP/bin:$PATH" CATATAN="$TMP/panggilan" HITUNG="$TMP/hitung"

SEKARANG=$(date +%s)
waktu() { node -e 'console.log(new Date((process.argv[1] - process.argv[2]) * 1000).toISOString())' "$SEKARANG" "$1"; }
export MULAI LIVE
MULAI=$(waktu 5000); LIVE=$(waktu 4400) # live tepat 600 detik sesudah nyala
export RUSAK= KEJADIAN= LOG_MATI= TIDAK_LIVE= MACET= KOSONG= TANPA_WEB= WEB=200 UMUR=0.4 LAG=0 K_CORE=5 K_WBN=1
# total memori tepat 4096 MiB (8 x 100 + 3296), total CPU tepat 200%
export CPU_DB=100.00% CPU_WORKER=50.00% PERSEN_DB=80.00% MEM_DB=3.21875GiB MEM_AKHIR=100MiB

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
hasnt() { if grep -qF -- "$1" <<<"$out"; then gagal "seharusnya tidak ada: $1"; fi; }

lulus
[ "$(grep -c ',web,web,200$' "$TMP/repo/$(csv)")" = 6 ] || gagal "1 menit seharusnya 6 sampel"
has 'memori bocor tidak dinilai'; has 'Site: mbma wbn'; hasnt BENCH_
grep -q '^curl .*http://localhost:3999/api/health$' "$CATATAN" || gagal "port web dari .env"
for akun in orang fms_site_mbma fms_site_wbn; do
  grep -q "^exec .*default_transaction_read_only=on.* cdb psql .*-U $akun -d db_uji" "$CATATAN" || gagal "psql $akun"
done
! grep -q rahasia "$CATATAN" || gagal "password di argumen"
grep -q 'label=com.docker.compose.project=perspective-fms ' "$CATATAN" || gagal "stack bawaan"
COMPOSE_PROJECT_NAME=fms-uji lulus
grep -q 'label=com.docker.compose.project=fms-uji ' "$CATATAN" || gagal "stack lain"
grep -q 'label=perspective-fms.stack=fms-uji ' "$CATATAN" || gagal "stack lain"
! grep -qE '^(stop|start|rm|run|restart|kill|compose) ' "$CATATAN" || gagal "docker diubah"
ok "tepat di batas: lulus, container dicari lewat label"

# rinci <awal baris rincian>...: ukuran dan nama itu yang dilaporkan
rinci() { local p; for p in "$@"; do has "  $p"; done; }
BENCH_MAX_LAG=0 UMUR=15.1 PERSEN_DB=80.10% CPU_DB=100.10% K_CORE=6 WEB=503 \
  jatuh 'antrean telemetri, umur data, memori per container, CPU, koneksi database, web'
rinci 'antrean telemetri mbma: 500, maksimal 0' 'umur data wbn: 15.1, maksimal 15' 'memori per container db: 80.1, maksimal 80' \
  'CPU semua: rata-rata 200.10%, maksimal 200%' 'koneksi database fms_core: 6, maksimal 5' 'web web: 503'
has 'batas antrean telemetri diganti jadi 0 (BENCH_MAX_LAG)'
LAG=501 UMUR=-600 MEM_DB=3.23GiB CPU_WORKER=50.10% CPU_DB=1.00% K_WBN=21 \
  jatuh 'antrean telemetri, umur data, memori total, CPU, koneksi database'
rinci 'antrean telemetri wbn: 501, maksimal 500' 'umur data wbn: -600, waktu data di masa depan' 'memori total semua: 4107.5 MiB' \
  'CPU mbma/worker: rata-rata 50.10%, maksimal 50%' 'koneksi database fms_site_wbn: 21, maksimal 20'
UMUR=99 BENCH_SKIP=age K_WBN=0 jatuh 'koneksi database'
rinci 'koneksi database fms_site_wbn: 0, minimal 1'; has 'batas umur data diabaikan (BENCH_SKIP=age)'
LIVE=$(waktu 4399) jatuh pemanasan; rinci 'pemanasan wbn: 601, maksimal 600'
TIDAK_LIVE=1 jatuh pemanasan; rinci 'pemanasan wbn: belum live'
ok "tiap batas bisa gagal"

MEM_DB=3GiB MEM_AKHIR=111MiB jatuh 'memori bocor' 10; rinci 'memori bocor mbma/worker'; hasnt 'memori bocor wbn/worker'
ok "memori bocor: 10% lulus, 11% gagal"

KEJADIAN=1 jatuh container
rinci 'container wbn/worker: hilang' 'container wbn/simulator: mati' 'container wbn/mapconv: OOMKilled' \
  'container mbma/worker: restart 1x' 'container mbma/simulator: dinyalakan ulang'
ok "container hilang, mati, OOM, atau restart"

# rusak mulai dari sampel ke-3, jadi angka sampel lama tidak boleh terpakai lagi
RUSAK=1 jatuh 'container, antrean telemetri, umur data, memori per container, memori total, CPU, koneksi database, web'
rinci 'container db: hilang atau tidak terbaca' 'antrean telemetri mbma: tidak terbaca' 'umur data mbma: tidak terbaca' \
  'memori per container db: tidak terbaca' 'memori total db: tidak terbaca' 'CPU db: tidak terbaca' \
  'koneksi database fms_core: tidak terbaca' 'koneksi database fms_site_mbma: tidak terbaca' 'web web: 0 '
UMUR= BENCH_SKIP=age KOSONG=cwbnmapconv jatuh 'umur data, memori per container, memori total, CPU'
rinci 'umur data wbn: tidak terbaca' 'memori total wbn/mapconv: tidak terbaca'
# akun site cuma bisa mengisi umur datanya sendiri
UMUR='1\nfms_core|0' K_CORE=6 jatuh 'umur data, koneksi database'
LOG_MATI=1 jatuh pemanasan; rinci 'pemanasan mbma: log tidak terbaca'
ok "ukuran yang tidak terbaca bukan nol"

LAMA=$SECONDS
MACET=1 jatuh 'memori per container, memori total, CPU, sampel'
[ $((SECONDS - LAMA)) -lt 20 ] || gagal "docker macet tidak dibatasi"
ok "docker yang macet: sampel dihentikan"

tolak; tolak 0; tolak abc; BENCH_SKIP=umur tolak 1; BENCH_MAX_LAG=x tolak 1
TANPA_WEB=1 tolak 1; has web
FMS_SITE_LIST='mbma 2' tolak 1; has 'minimal 2 site aktif'
FMS_SITE_LIST='mbma 2
bka 3' tolak 1; has bka/worker
COMPOSE_PROJECT_NAME='../x' tolak 1
ok "salah pakai dan service yang tidak jalan ditolak sebelum mulai"

echo "$N kasus lulus"
