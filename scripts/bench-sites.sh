#!/usr/bin/env bash
# Tes beban semua site aktif, minimal dua: satu sampel tiap 10 detik, cuma membaca. Jalankan sesudah `make up`.
#   scripts/bench-sites.sh <menit>      hasil di output/bench-sites-<waktu>.csv, baris terakhir LULUS atau GAGAL: <batas>
# Memori bocor cuma dinilai mulai 10 menit (5 menit terakhir lawan 5 menit pertama).
# BENCH_SKIP=age mengabaikan batas umur data (SIM_SPEED di atas 1), yang tidak terbaca tetap gagal. BENCH_MAX_LAG mengganti batas antrean (bawaan 500).
# FMS_ENV_FILE dan FMS_SITE_LIST sama dengan scripts/site-service.sh.
set -euo pipefail
cd "$(dirname "$0")/.."
export LC_ALL=C

ENV_FILE="${FMS_ENV_FILE:-.env}"
gagal() { echo "$1" >&2; exit 1; }
envget() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -1; }

MENIT="${1:-}" MAX_LAG="${BENCH_MAX_LAG:-500}" SKIP="${BENCH_SKIP:-}"
[[ $MENIT =~ ^[1-9][0-9]*$ ]] || gagal "pakai: scripts/bench-sites.sh <menit>"
[[ $MAX_LAG =~ ^[0-9]+$ ]] || gagal "BENCH_MAX_LAG harus angka"
case "$SKIP" in '' | age) ;; *) gagal "BENCH_SKIP cuma mengenal: age" ;; esac
N=$((MENIT * 6))
MAX_HANGAT=600 # detik, dari worker nyala sampai live
BATAS_SAMPEL=8 # detik, supaya sampel berikutnya tidak terlambat

# sekalian memeriksa .env dan nama stack
DAFTAR=$(scripts/site-service.sh list)
SITES=$(cut -d' ' -f1 <<<"$DAFTAR")
[ "$(wc -w <<<"$SITES")" -ge 2 ] || gagal "Tes ini butuh minimal 2 site aktif, sekarang: ${SITES:-tidak ada}"
FMS_STACK=${COMPOSE_PROJECT_NAME:-$(envget COMPOSE_PROJECT_NAME)}; FMS_STACK=${FMS_STACK:-perspective-fms}
DB=$(envget FMS_DB_NAME); DB=${DB:-fms_app}
DB_USER=${POSTGRES_USER:-$(envget POSTGRES_USER)}; DB_USER=${DB_USER:-fms}
PORT=${WEB_DOCKER_PORT:-$(envget WEB_DOCKER_PORT)}; PORT=${PORT:-3200}

T=$(mktemp -d)
trap 'rm -r "$T"' EXIT

# baris: <id container> <service> [site]. Container site punya project sendiri, jadi dua daftar tidak tumpang tindih
FORMAT='{{.ID}} {{.Label "com.docker.compose.service"}} {{.Label "perspective-fms.site"}}'
{
  docker ps --filter "label=com.docker.compose.project=$FMS_STACK" --filter label=com.docker.compose.oneoff=False --format "$FORMAT"
  docker ps --filter "label=perspective-fms.stack=$FMS_STACK" --filter label=com.docker.compose.oneoff=False --format "$FORMAT"
} | awk '{ print $1, ($3 == "" ? $2 : $3 "/" $2) }' >"$T/container"
# cid <nama>: id container itu
cid() { awk -v n="$1" '$2 == n { print $1 }' "$T/container"; }
for nama in db redis web $(for s in $SITES; do echo "$s/worker $s/simulator $s/mapconv"; done); do
  [ "$(cid "$nama" | wc -l | tr -d ' ')" = 1 ] || gagal "Container $nama di stack $FMS_STACK tidak jalan atau lebih dari satu. Jalankan make up dulu."
done
C_DB=$(cid db) C_REDIS=$(cid redis)
IDS=$(cut -d' ' -f1 "$T/container")

cek_container() { docker inspect -f '{{slice .Id 0 12}} {{.State.Running}} {{.State.OOMKilled}} {{.RestartCount}} {{.State.StartedAt}}' $IDS; }
cek_container >"$T/awal"

# koneksi per akun, tanpa koneksi skrip ini sendiri. Baris yang tidak ada berarti tidak terbaca, jadi nol pun ditulis
for u in fms_core $(sed 's/^/fms_site_/' <<<"$SITES"); do
  echo "SELECT '$u', count(*) FROM pg_stat_activity WHERE datname = current_database() AND usename = '$u' AND application_name <> 'bench-sites';"
done >"$T/query"

# baca_db <akun> <args psql...>: cuma membaca, lewat socket di container db, jadi tanpa password
baca_db() {
  local akun="$1"
  shift
  exec docker exec -i -e PGAPPNAME=bench-sites -e PGOPTIONS='-c default_transaction_read_only=on -c statement_timeout=5000' "$C_DB" \
    psql -q -v ON_ERROR_STOP=1 -U "$akun" -d "$DB" -tA "$@"
}

mkdir -p output
CSV="output/bench-sites-$(date +%Y%m%d-%H%M%S).csv"
echo "waktu,sampel,ukuran,nama,nilai" >"$CSV"
echo "Hasil: $CSV"

# waktu docker (UTC, dengan pecahan detik) jadi detik epoch: date macOS, lalu date GNU
epoch() {
  local t="${1%Z}"
  t="${t%%.*}"
  date -u -j -f %Y-%m-%dT%H:%M:%S "$t" +%s 2>/dev/null || date -u -d "${t}Z" +%s
}

# tunggu "live":true pertama sejak worker nyala. Batasnya dihitung dari worker nyala, bukan dari skrip ini mulai
pemanasan() {
  local s c mulai pertama nilai rc=0
  for s in $SITES; do
    c=$(cid "$s/worker")
    mulai=$(awk -v c="$c" '$1 == c { print $5 }' "$T/awal")
    while :; do
      if ! pertama=$(docker logs -t --since "$mulai" "$c" 2>&1 | awk '/"live":true/ && !t { t = $1 } END { print t }'); then
        nilai="log tidak terbaca"; break
      elif [ -n "$pertama" ]; then
        nilai=$(($(epoch "$pertama") - $(epoch "$mulai"))); break
      elif [ $(($(date +%s) - $(epoch "$mulai"))) -gt "$MAX_HANGAT" ]; then
        nilai="belum live"; break
      fi
      sleep 5
    done
    echo "$(date +%H:%M:%S),0,pemanasan,$s,$nilai" >>"$CSV"
    case "$nilai" in *[!0-9]*) rc=1 ;; *) [ "$nilai" -le "$MAX_HANGAT" ] || rc=1 ;; esac
  done
  return $rc
}

# sampel <nomor>
sampel() {
  local mulai=$SECONDS lama s
  cek_container >"$T/inspect" 2>/dev/null &
  docker stats --no-stream --format '{{.ID}} {{.CPUPerc}} {{.MemPerc}} {{.MemUsage}}' $IDS >"$T/stats" 2>/dev/null &
  baca_db "$DB_USER" <"$T/query" >"$T/sql" 2>/dev/null &
  # akun site, bukan superuser: isi schema site bisa view dengan fungsi buatan akun itu
  for s in $SITES; do
    baca_db "fms_site_$s" -c "SELECT round(extract(epoch FROM now() - max(ts)), 1) FROM \"$s\".telemetry WHERE ts > now() - interval '5 min'" \
      </dev/null >"$T/umur-$s" 2>/dev/null &
  done
  # argumen: <id> <nomor> berpasangan
  docker exec "$C_REDIS" sh -c 'while [ $# -gt 1 ]; do echo "$1 $(redis-cli -e -n "$2" XLEN tlm:raw)"; shift 2; done' sh $DAFTAR \
    >"$T/redis" 2>/dev/null &
  curl -s -o /dev/null -m 5 -w '%{http_code}' "http://localhost:$PORT/api/health" >"$T/web" 2>/dev/null &
  while [ -n "$(jobs -rp)" ] && [ $((SECONDS - mulai)) -lt "$BATAS_SAMPEL" ]; do sleep 0.2; done
  lama=$((SECONDS - mulai))
  if [ -n "$(jobs -rp)" ]; then
    kill -9 $(jobs -rp) 2>/dev/null || true
    lama="lebih dari $BATAS_SAMPEL detik"
  fi
  wait 2>/dev/null || true

  {
    sed 's/^/C /' "$T/container"
    sed 's/^/M /' "$T/awal"
    sed 's/^/I /' "$T/inspect"
    sed 's/^/S /' "$T/stats"
    sed 's/^/R /' "$T/redis"
    sed 's/^/Q /' "$T/sql"
    for s in $SITES; do sed "s/^/U $s /" "$T/umur-$s"; done
    echo "W $(cat "$T/web")"
  } | awk -v awalan="$(date +%H:%M:%S),$1," -v sites="$(xargs <<<"$SITES")" -v lama="$lama" '
    function tulis(ukuran, nama, nilai) { print awalan ukuran "," nama "," (nilai == "" ? "tidak terbaca" : nilai) }
    # tidak dikenal = kosong, bukan nol
    function persen(x) { return x ~ /^[0-9.]+%$/ ? substr(x, 1, length(x) - 1) : "" }
    function mib(x) {
      if (x !~ /^[0-9.]+[KMG]iB$/) return ""
      return (x + 0) * (x ~ /K/ ? 1 / 1024 : x ~ /G/ ? 1024 : 1)
    }
    $1 == "C" { id[++n] = $2; nama[$2] = $3 }
    $1 == "M" { nyala[$2] = $6 }
    $1 == "I" {
      keadaan[$2] = $3 != "true" ? "mati" : $4 != "false" ? "OOMKilled" : $5 != "0" ? "restart " $5 "x" : $6 != nyala[$2] ? "dinyalakan ulang" : 0
    }
    $1 == "S" { cpu[$2] = persen($3); mp[$2] = persen($4); mm[$2] = mib($5) }
    $1 == "R" { antre[$2] = $3 }
    $1 == "Q" { split($2, q, "|"); koneksi[q[1]] = q[2] }
    # tepat satu angka, selain itu tidak terbaca
    $1 == "U" { umur[$2] = (++baris[$2] == 1 && $3 ~ /^-?[0-9.]+$/) ? $3 : "" }
    $1 == "W" { web = $2 }
    END {
      for (i = 1; i <= n; i++) {
        c = id[i]
        tulis("container", nama[c], c in keadaan ? keadaan[c] : "hilang atau tidak terbaca")
        tulis("CPU", nama[c], cpu[c])
        tulis("memori per container", nama[c], mp[c])
        tulis("memori total", nama[c], mm[c])
      }
      n = split(sites, s, " ")
      tulis("koneksi database", "fms_core", koneksi["fms_core"])
      for (i = 1; i <= n; i++) {
        tulis("antrean telemetri", s[i], antre[s[i]])
        tulis("umur data", s[i], umur[s[i]])
        tulis("koneksi database", "fms_site_" s[i], koneksi["fms_site_" s[i]])
      }
      tulis("web", "web", web)
      tulis("sampel", "lama", lama)
    }' >>"$CSV"
}

# baca CSV, cetak ringkasan, lalu LULUS atau GAGAL di baris terakhir
nilai() {
  awk -F, -v n="$N" -v maxlag="$MAX_LAG" -v maxhangat="$MAX_HANGAT" -v skip="$SKIP" -v sites="$(xargs <<<"$SITES")" '
    # rincian dicetak sekali per ukuran dan nama, sisanya di CSV
    function langgar(ukuran, nama, isi) {
      rusak[ukuran] = 1
      if (!((ukuran, nama) in sudah)) print "  " ukuran " " nama ": " isi
      sudah[ukuran, nama] = 1
    }
    function batas(maks) { if (v > maks) langgar(u, $4, v ", maksimal " maks " (" $1 ")") }
    BEGIN { bocor = n >= 60 }
    NR == 1 { next }
    {
      u = $3; k = u FS $4
      if ($5 !~ /^-?[0-9]+(\.[0-9]+)?$/) { langgar(u, $4, $5 " (" $1 ")"); next }
      v = $5 + 0
      if (!(k in puncak)) { urut[++m] = k; puncak[k] = v }
      if (v > puncak[k]) puncak[k] = v
      jumlah[k] += v; banyak[k]++
    }
    u == "pemanasan" { batas(maxhangat) }
    u == "antrean telemetri" { batas(maxlag) }
    # jauh di masa depan = sisa simulasi yang dipercepat, umur aslinya tidak kelihatan
    u == "umur data" && skip != "age" { batas(15); if (v < -15) langgar(u, $4, v ", waktu data di masa depan (" $1 ")") }
    u == "memori per container" { batas(80) }
    u == "memori total" {
      total[$2] += v
      if ($4 ~ /\/worker$/) { if ($2 <= 30) awal[$4] += v; if ($2 > n - 30) akhir[$4] += v }
    }
    u == "koneksi database" { batas($4 == "fms_core" ? 5 : 20); if (v == 0 && $4 != "fms_core") langgar(u, $4, "0, minimal 1 (" $1 ")") }
    u == "web" && v != 200 { langgar(u, $4, v " (" $1 ")") }
    END {
      for (i in total) if (total[i] > tmaks) tmaks = total[i]
      if (tmaks > 4096) langgar("memori total", "semua", sprintf("%.1f MiB, maksimal 4096", tmaks))
      if (bocor) for (w in awal) if (akhir[w] > awal[w] * 1.1 + 0.001)
        langgar("memori bocor", w, sprintf("naik %.1f%%, maksimal 10%%", (akhir[w] / awal[w] - 1) * 100))
      for (i = 1; i <= m; i++) {
        split(urut[i], a, FS)
        if (a[1] != "CPU") continue
        rata = jumlah[urut[i]] / banyak[urut[i]]; semua += rata
        if (a[2] ~ /\/worker$/ && rata > 50.0001) langgar("CPU", a[2], sprintf("rata-rata %.2f%%, maksimal 50%%", rata))
      }
      if (semua > 200.0001) langgar("CPU", "semua", sprintf("rata-rata %.2f%%, maksimal 200%%", semua))

      print "Site: " sites
      print "Puncak (CPU: rata-rata):"
      for (i = 1; i <= m; i++) {
        split(urut[i], a, FS)
        if (a[1] == "container" || a[1] == "web") continue
        printf "  %-21s %-16s %.1f\n", (a[1] == "memori total" ? "memori MiB" : a[1]), a[2], (a[1] == "CPU" ? jumlah[urut[i]] / banyak[urut[i]] : puncak[urut[i]])
      }
      printf "  %-21s %-16s %.1f\n  %-21s %-16s %.1f\n", "CPU", "semua", semua, "memori MiB", "semua", tmaks
      if (skip == "age") print "batas umur data diabaikan (BENCH_SKIP=age)"
      if (maxlag != 500) print "batas antrean telemetri diganti jadi " maxlag " (BENCH_MAX_LAG)"
      if (!bocor) print "memori bocor tidak dinilai: butuh minimal 10 menit"

      j = split("pemanasan,container,antrean telemetri,umur data,memori per container,memori total,memori bocor,CPU,koneksi database,web,sampel", nama, ",")
      for (i = 1; i <= j; i++) if (nama[i] in rusak) daftar = daftar (daftar == "" ? "" : ", ") nama[i]
      print (daftar == "" ? "LULUS" : "GAGAL: " daftar)
    }' "$CSV"
}

if pemanasan; then
  echo "Semua worker live. $N sampel, $MENIT menit."
  T0=$SECONDS
  for ((i = 1; i <= N; i++)); do
    jeda=$((T0 + (i - 1) * 10 - SECONDS))
    [ "$jeda" -le 0 ] || sleep "$jeda"
    sampel "$i"
  done
fi
HASIL=$(nilai)
echo "$HASIL"
tail -1 <<<"$HASIL" >>"$CSV"
[ "$(tail -1 "$CSV")" = LULUS ]
