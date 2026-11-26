Taruh video kamera di sini dengan nama <ID KAMERA>.mp4 (contoh CAM-01.mp4) atau dashcam-<UNIT>.mp4.
Buat lewat scripts/cctv.sh supaya nama kamera tertempel di gambar (label nama app disembunyikan untuk file di sini,
jam live tampil gaya CCTV di kiri atas). Jam dikosongkan ("") karena jam yang tertempel mulai ulang tiap loop:
  (butuh macOS + ffmpeg-full: brew install ffmpeg-full)
  scripts/cctv.sh input.mp4 "CAM-01 PTZ Pit Utara" "" apps/web/public/media/cameras/CAM-01.mp4
Kalau file tidak ada, halaman Kamera memutar stream dummy HLS (DEMO_STREAMS di cameras/page.tsx) atau placeholder.
