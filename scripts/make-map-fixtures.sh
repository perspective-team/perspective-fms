#!/bin/sh
# Buat fixture tes konversi peta dasar (mapconv) di e2e/fixtures/maps dari gambar peta Site Bukit Arang.
# Butuh GDAL, jadi jalankan di image worker dari root repo (MacBook):
#   docker run --rm -v "$PWD":/w -w /w --entrypoint sh ghcr.io/perspective-team/perspective-fms-worker:<tag> \
#     scripts/make-map-fixtures.sh
set -eu
# image worker tidak punya driver JPEG GDAL untuk PDF: PDF pakai kompresi bawaan (DEFLATE)
export GDAL_PAM_ENABLED=NO
SRC=data/site/basemap-light@2x.webp
OUT=e2e/fixtures/maps
TMP=$(mktemp -d)
mkdir -p "$OUT"

# GeoTIFF: 4096 px untuk 6,4 km (sekitar 1,56 m/px, zoom maks 17), JPEG supaya kecil
gdal_translate -q -a_srs EPSG:4326 -a_ullr 116.82 -0.597268 116.877496 -0.64 \
  -co COMPRESS=JPEG -co JPEG_QUALITY=85 "$SRC" "$OUT/test-bka.tif"
# GeoPDF: diperkecil 25% (1024 px, halaman 512 pt, 144 DPI); dirender di resolusi aslinya, jadi zoom maks 15
gdal_translate -q -of PDF -outsize 25% 25% -co DPI=144 "$OUT/test-bka.tif" "$OUT/test-bka.pdf"
# PDF tanpa koordinat: dari gambar tanpa SRS (seperti hasil scan biasa). Image worker tidak punya driver PNG,
# jadi gambar antaranya TIFF polos.
gdal_translate -q -outsize 25% 25% "$SRC" "$TMP/plain.tif"
gdal_translate -q -of PDF "$TMP/plain.tif" "$OUT/no-georef.pdf"
# file rusak: header PDF benar, isinya bukan PDF
printf '%%PDF-1.7\nini bukan isi pdf yang utuh\n' > "$OUT/corrupt.pdf"

rm -r "$TMP"
ls -l "$OUT"
