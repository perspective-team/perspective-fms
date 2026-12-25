Info baru dari Mas Yosa: tambangnya **[isi: nikel / emas / batubara dengan detail lain]**, armadanya **[isi jenis & jumlah unit kalau tau]**, lokasinya **[isi]**.

Sesuaikan demo supaya terasa seperti site Mas Yosa:
0. Cek dulu `data/profiles/`. Site yang sudah ada (wbn, mbma) cukup dibuat dengan `make site-add SITE=<id>`, tiap site punya schema sendiri di database `fms_app` (`docs/09-deploy.md` bagian Menambah dan mematikan site). Site baru = folder profil baru `data/profiles/<id>/` (contoh `data/profiles/mbma/README.md`) + id-nya di `SITE_PROFILES` (`packages/shared/src/site-profile.ts`). `data/master` itu profil bka, jangan ditimpa.
1. Baca `data/master/commodity-profiles.json`, `data/master/site.json`, `tools/master/generate_master.py`, dan `docs/03-domain-mining.md`.
2. Ganti `commodity_profile` (atau tambah profil baru) beserta material, satuan (contoh nikel: ton jadi WMT, ROM jadi ETO/EFO stockpile), label UI, target, dan fuel ratio target.
3. Sesuaikan armada di generator master (model alat, payload, jumlah unit, nama fleet), jalankan `make site-data`, cek angka kalibrasi yang dicetak masuk akal.
4. Kalau layout site perlu berubah (contoh nikel biasanya bukit dengan banyak front kecil), ubah konstanta di `tools/site/generate_site.py`, generate ulang, cek `data/site/preview.jpg`.
5. `make site-add SITE=<id>`, mengisi ulang sesudahnya `make seed SITE=<id>` (bukan `make reset`, itu menghapus semua site), jalankan app, pastikan semua halaman & laporan memakai istilah dan satuan baru. Update `docs/03-domain-mining.md` dan `PROGRESS.md`.

Kasih gua ringkasan perubahan dan angka-angka baru sebelum lanjut ke hal lain.
