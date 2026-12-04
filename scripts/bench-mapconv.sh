#!/bin/sh
# Benchmark konversi peta besar (bukan tes): GeoTIFF dan GeoPDF sekitar 20000 px dari gambar Site Bukit Arang,
# dikonversi di container dengan memori 2 GB. Cetak waktu, hasil, dan puncak memori container (cgroup v2).
# Pemakaian dari root repo (MacBook), setelah `make mapconv-test` membangun image `fms-mapconv-test`:
#   docker volume create fms-mapconv-bench
#   docker run --rm -v fms-mapconv-bench:/bench -v "$PWD/scripts":/repo/scripts:ro -w /repo --entrypoint sh \
#     fms-mapconv-test scripts/bench-mapconv.sh prep
#   docker run --rm --memory 2g -v fms-mapconv-bench:/bench -v "$PWD/scripts":/repo/scripts:ro -w /repo \
#     --entrypoint sh fms-mapconv-test scripts/bench-mapconv.sh tiff     (lalu: ... pdf)
#   docker volume rm fms-mapconv-bench
set -eu
B=/bench
case "$1" in
prep)
  export GDAL_PAM_ENABLED=NO
  # 20000 px lebar untuk 6,4 km (sekitar 0,32 m/px, zoom maks 19)
  gdal_translate -q -a_srs EPSG:4326 -a_ullr 116.82 -0.597268 116.877496 -0.64 -outsize 20000 0 \
    -co COMPRESS=JPEG -co TILED=YES data/site/basemap-light@2x.webp "$B/big.tif"
  # halaman 20000 pt (72 DPI): batas PDF_MAX_PX di convert.ts yang menentukan resolusi render
  gdal_translate -q -of PDF -co DPI=72 "$B/big.tif" "$B/big.pdf"
  ls -l "$B"
  ;;
tiff | pdf)
  cd apps/worker
  node ../../scripts/bundle-app.mjs . ../../scripts/bench-mapconv.ts dist/bench.js >/dev/null 2>&1
  if [ "$1" = pdf ]; then f="$B/big.pdf"; else f="$B/big.tif"; fi
  node dist/bench.js "$f" "$1"
  echo "memory.peak bytes: $(cat /sys/fs/cgroup/memory.peak)"
  ;;
esac
