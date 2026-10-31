Halo. Kita mau bikin project demo Fleet Management System tambang bernama **Perspective**, buat pitching ke klien tambang (Mas Yosa) dan portofolio gua. Semua spesifikasi, peta site, master data, skema database, Docker, dan Makefile sudah disiapin di repo ini. Tugas lu: bangun project-nya sampai siap demo.

Persiapan (sekali di awal):
1. Baca `CLAUDE.md`, `PROGRESS.md`, `docs/01-brief.md`, `docs/04-architecture.md`, dan `data/README.md`.
2. Cek isi `data/site/`, `data/master/`, dan `infra/db/migrations/`. Skema dan data sudah dites di PostGIS 3.4, jangan diubah kecuali benar-benar perlu (pakai migration baru).
3. Kasih gua rencana singkat: urutan kerja, package beserta versi yang mau dipasang, dan hal yang perlu gua konfirmasi (kalau ada). Setelah gua oke, langsung eksekusi.

Eksekusi:
- Kerjakan fase di `PROGRESS.md` berurutan dari Fase 0 sampai Fase 6. Sebelum mulai tiap fase, baca dokumen di `docs/` yang relevan buat fase itu aja.
- Prioritas fitur ikut `docs/02-features.md`: semua [W] dulu, lalu [S], [B] kalau sempat.
- Pakai versi stabil terbaru tiap library. Kalau Context7 MCP tersedia, pakai buat cek API terbaru.
- Tiap selesai langkah besar: `pnpm typecheck && pnpm lint && pnpm test`. Untuk UI, jalanin app dan liat hasilnya (Playwright MCP kalau ada), bandingkan dengan `docs/06-design-system.md`, rapihin sebelum lanjut.
- Akhir tiap fase: centang `PROGRESS.md` + tulis catatan sesi, commit, lalu kasih gua ringkasan singkat dan cara ngecek hasilnya di browser. Habis itu langsung lanjut fase berikutnya, kecuali ada keputusan yang mahal kalau salah.
- Kalau konteks mulai penuh, pastikan `PROGRESS.md` sudah update sebelum compact supaya bisa lanjut mulus.
- Kalau ada yang ambigu, ambil keputusan paling masuk akal, catat di `PROGRESS.md > Asumsi`, lanjut kerja.

Jawab gua pakai bahasa Indonesia santai dan singkat.
