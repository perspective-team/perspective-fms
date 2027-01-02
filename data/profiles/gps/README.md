# Profil tes GPS (Jabodetabek)

Dipakai site mana pun yang ada di env `GPS_ONLY_SITES`, menggantikan data bawaan site itu. File yang tidak ada di sini diambil dari folder profil site itu, lalu `bka`. Site yang sama tanpa env itu tetap memakai datanya sendiri, jadi demo Bukit Arang tidak berubah.

- `master/site.json`: salinan `data/master/site.json` dengan nama, zona waktu WIB, dan batas offline 180 detik (McEasy mengirim sekitar tiap 1 menit).
- `master/fleets.json`, `site/*.geojson`, `site/routes.json`: kosong. Area dan jalan dibuat sendiri di Site Editor.
- `site/site-meta.json`: batas Jabodetabek. `street.url` = TileJSON peta jalan (OpenFreeMap, data OpenStreetMap, tanpa API key). Ganti alamatnya kalau nanti memakai server peta sendiri.
- `site/basemap-*.webp`: gambar bening, cuma supaya format peta site tetap sama.

Peta jalan diambil browser langsung dari internet: OpenFreeMap menerima alamat IP dan petak peta yang dibuka, bukan data unit. Tanpa internet latarnya kosong, unit tetap tampil. Aplikasi Android belum menampilkan peta jalan ini.
