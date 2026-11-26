#!/bin/bash
# butuh macOS (date -j) + ffmpeg-full (brew install ffmpeg-full)
# pakai: scripts/cctv.sh input.mp4 "CAM-01 PTZ Pit Utara" "" output.mp4
# Jam ("" = tanpa jam) sengaja dikosongkan untuk halaman Kamera: app menampilkan jam live di atas video,
# karena jam yang ditempel di video mulai ulang tiap loop dan tidak ikut shift. Isi "2026-11-26 19:04:50"
# kalau butuh jam tertempel (mis. video untuk presentasi di luar app).
IN="$1"; NAME="$2"; START="$3"; OUT="$4"
FF=/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg
FONT=/System/Library/Fonts/Menlo.ttc

# font 64 supaya masih kebaca saat video tampil kecil (~450 px) di grid halaman Kamera
STYLE="fontfile=$FONT:fontsize=64:fontcolor=white:borderw=3:bordercolor=black"
TEXT="drawtext=$STYLE:text='$NAME':x=40:y=h-100"

TF=""
if [ -n "$START" ]; then
  EPOCH=$(date -j -u -f "%Y-%m-%d %H:%M:%S" "$START" "+%s")
  # teks jam ditaruh di file biar nggak ribet escape
  TF=$(mktemp /tmp/cctvtime.XXXXXX)
  printf '%s' "%{pts:gmtime:${EPOCH}:%Y-%m-%d %H\\:%M\\:%S}" > "$TF"
  TEXT="$TEXT,drawtext=$STYLE:textfile=$TF:x=40:y=40"
fi

$FF -y -i "$IN" -vf "scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,eq=saturation=0.85:contrast=1.05,noise=alls=8:allf=t,$TEXT" -r 15 -c:v libx264 -crf 28 -preset veryfast -pix_fmt yuv420p -an "$OUT"

[ -n "$TF" ] && rm -f "$TF"
