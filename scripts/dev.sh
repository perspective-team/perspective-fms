#!/usr/bin/env bash
# `pnpm dev`, dipanggil `make dev`: web, lalu worker dan simulator tiap site aktif, jalan di laptop (hot reload).
# SITE=<id>: cuma site itu. Log site berawalan [id]. Ctrl+C mematikan semuanya.
set -euo pipefail
cd "$(dirname "$0")/.."

scripts/site-service.sh cek-worker
daftar=$(scripts/site-service.sh list "${SITE:-}")
[ -n "$daftar" ] || { echo "Belum ada site aktif. Buat dulu: make site-add SITE=<id>" >&2; exit 1; }
# termasuk make dev lain yang masih jalan
for id in $(cut -d' ' -f1 <<<"$daftar"); do scripts/site-service.sh cek-worker "$id"; done

# set -m: tiap proses latar punya grup sendiri, jadi semua anaknya bisa dimatikan tanpa ikut mematikan pemanggil skrip ini
set -m
trap 'trap - INT TERM EXIT; kill -- $(jobs -p | sed "s/^/-/") 2>/dev/null; wait' INT TERM EXIT

# kosong, bukan tidak diisi: FMS_SITE lama yang tertinggal di .env tidak boleh terbaca web
FMS_SITE='' FMS_REDIS_DB='' pnpm --filter @fms/web dev </dev/null &
while read -r id nomor; do
  FMS_SITE=$id FMS_REDIS_DB=$nomor pnpm --parallel --filter @fms/worker --filter @fms/simulator dev </dev/null 2>&1 |
    awk -v s="$id" '{ print "[" s "] " $0; fflush() }' &
done <<<"$daftar"
wait
