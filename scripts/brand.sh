#!/usr/bin/env bash
# Ganti merek (nama + logo di web): `make brand BRAND=enigma`, balik ke bawaan `make brand BRAND=btp`.
# Menulis FMS_BRAND di .env, lalu web Docker yang sedang jalan dibuat ulang supaya membaca nilai baru (server,
# `make up`). Mode `make dev`: restart sendiri (Ctrl+C, make dev). Data tidak berubah, tidak perlu seed.
# Folder merek: data/brands/<merek> (lihat data/brands/README.md).
set -euo pipefail

BRAND="${1:-}"
cd "$(dirname "$0")/.."

CHOICES=$(for d in data/brands/*/; do [ -f "$d/brand.json" ] && basename "$d"; done | tr '\n' ' ')
if [ -z "$BRAND" ] || ! printf ' %s ' $CHOICES | grep -q " $BRAND "; then
  echo "pakai: make brand BRAND=<merek>  (pilihan: ${CHOICES% })"
  exit 1
fi
[ -f .env ] || { echo ".env belum ada: jalankan make infra dulu"; exit 1; }

if grep -q '^FMS_BRAND=' .env; then
  sed -i.bak "s|^FMS_BRAND=.*|FMS_BRAND=$BRAND|" .env && rm -f .env.bak
else
  printf 'FMS_BRAND=%s\n' "$BRAND" >>.env
fi
NAME=$(sed -n 's/^  "name": "\(.*\)",$/\1/p' "data/brands/$BRAND/brand.json" | head -1)
echo "== merek aktif: $BRAND (${NAME:-?})"

# web Docker yang jalan (server / make up): buat ulang dengan .env baru. Variabel shell menang atas .env
# (Makefile meng-export isi .env lama), jadi FMS_BRAND diberikan eksplisit.
if [ -n "$(docker compose ps -q web 2>/dev/null)" ]; then
  echo "== web dibuat ulang"
  FMS_BRAND="$BRAND" docker compose --profile app up -d --no-build --no-deps web >/dev/null
  echo "Selesai. Refresh browser (Cmd+Shift+R) kalau logo lama masih tampil."
else
  echo "Web Docker tidak jalan. Kalau pakai make dev: Ctrl+C lalu make dev lagi."
fi
