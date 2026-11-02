Kita masuk tahap akhir buat pitching. Baca `CLAUDE.md`, `PROGRESS.md`, `docs/06-design-system.md`, dan `docs/08-demo-script.md`.

1. **Gladi demo**: jalankan alur di `docs/08-demo-script.md` bagian 2 dari awal sampai akhir pakai browser (Playwright MCP kalau ada), termasuk sisi tablet (viewport 1280 x 800). Catat semua yang error, lambat, angkanya aneh buat orang tambang, atau jelek.
2. **Audit visual** tiap halaman control room & tablet terhadap `docs/06-design-system.md`:
   - token warna dipakai konsisten, tidak ada hex nyasar, tidak ada gaya default shadcn yang tersisa
   - hierarki tipografi Archivo (lebar & berat) sesuai tabel, angka live tabular
   - state memuat/kosong/error ada dan copy-nya membantu
   - status selalu ada ikon/label, kontras teks aman, fokus keyboard kelihatan
   - tidak ada em dash, en dash, titik tengah penggabung meta, atau panah di teks tombol
   - peta: urutan layer & gaya sesuai bagian 6, unit bergerak halus (render maks 20 fps dengan interpolasi)
3. Perbaiki semuanya. Urutan prioritas: error > angka tidak masuk akal > alur demo > visual.
4. Pastikan dari repo bersih `make demo` + `make seed` jalan, tablet bisa akses lewat LAN (`make lan-ip`), Reset ke kondisi awal di Demo Panel berfungsi.
5. `make capture`: ambil semua screenshot di `docs/08-demo-script.md` bagian 3 ke `output/screenshots/`. Liat satu-satu, ulangi yang kurang bagus (angka nol, panel kepotong, tooltip nyangkut).
6. Siapkan tur otomatis `/live?tour=1` sesuai storyboard video di bagian 4.
7. Update `PROGRESS.md` dan kasih gua ringkasan: apa yang sudah siap, apa yang masih kurang, dan saran urutan demo kalau ada perubahan.
