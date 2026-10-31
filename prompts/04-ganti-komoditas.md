Info baru dari Mas Yosa: tambangnya **[isi: nikel / emas / batubara dengan detail lain]**, armadanya **[isi jenis & jumlah unit kalau tau]**, lokasinya **[isi]**.

Sesuaikan demo supaya terasa seperti site Mas Yosa:
1. Baca `data/master/commodity-profiles.json`, `data/master/site.json`, `tools/master/generate_master.py`, dan `docs/03-domain-mining.md`.
2. Ganti `commodity_profile` (atau tambah profil baru) beserta material, satuan (contoh nikel: ton jadi WMT, ROM jadi ETO/EFO stockpile), label UI, target, dan fuel ratio target.
3. Sesuaikan armada di generator master (model alat, payload, jumlah unit, nama fleet), jalankan `make site-data`, cek angka kalibrasi yang dicetak masuk akal.
4. Kalau layout site perlu berubah (contoh nikel biasanya bukit dengan banyak front kecil), ubah konstanta di `tools/site/generate_site.py`, generate ulang, cek `data/site/preview.jpg`.
5. `make reset`, jalankan app, pastikan semua halaman & laporan memakai istilah dan satuan baru. Update `docs/03-domain-mining.md` dan `PROGRESS.md`.

Kasih gua ringkasan perubahan dan angka-angka baru sebelum lanjut ke hal lain.
