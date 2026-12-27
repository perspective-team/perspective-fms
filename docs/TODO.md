# TODO

Pekerjaan yang sudah disepakati tapi belum dikerjakan. Yang sudah selesai dipindah ke catatan sesi di `PROGRESS.md`.

## Jejak hauler: garis di simpang harus tetap di jalur (Abel, 11 Des 2026)

Di simpang (contoh HR-01 x AR-04), jejak masih menggambar garis lurus yang memotong keluar road, berbentuk kipas dari road satu ke road lain. Seharusnya kendaraan terlihat lewat sesuai jalur, tidak di luar jalur.

- Sebab di jejak: `edges()` (`packages/db/src/repo/trail.ts`) cuma mengikuti road kalau dua titik berurutan ada di ruas road yang sama. Kalau titik pertama di HR-01 dan titik kedua di AR-04 (jeda simpan ~6 detik, bisa 30 sampai 50 m), yang digambar garis lurus antar dua titik itu.
- Arah perbaikan: kalau dua titik ada di dua ruas yang berbagi simpul (`from_node`/`to_node`), gambar potongan ruas pertama sampai simpul, lalu dari simpul sepanjang ruas kedua. Kalau tidak berbagi simpul, cari jalur terpendek di graf road (sudah ada di `packages/domain/src/graph.ts`, dipakai rute lewat `apps/web/src/server/modules/routes/road-graph.ts`) atau tetap garis lurus.
- Cek juga simulator: kalau di simpang unit memang memotong jalan (tidak lewat titik simpul), garis lurus itu jujur dan yang perlu dibetulkan gerak simulator (`docs/07-simulator.md`).
- Setelah diubah: rollup `trail_hourly` perlu dikosongkan lagi (migration TRUNCATE baru), tes di `packages/db/src/repo/trail.test.ts` ditambah kasus simpang.

## Suara tablet yang lebih bagus (Abel, 27 Des 2026, ditunda)

Suara Indonesia di tablet sekarang ikut suara bawaan perangkat (`apps/web/src/lib/speech.ts`, dan `Speech.kt` di aplikasi Android), jadi mutunya beda di tiap tablet. Abel memilih suara **Ardi** (`id-ID-ArdiNeural`, Azure Speech).

- Arah: kalimatnya dibuat jadi file suara sekali, lalu disimpan di tablet. Biayanya sekali saja, perkiraan 2 sampai 10 dolar, tidak bertambah dengan jumlah tablet, dan tetap bunyi tanpa sinyal. Membuat suara langsung tiap kali dipakai untuk 200 tablet diperkirakan sekitar 750 dolar per bulan. Dasarnya harga dari blog (sekitar 14 dolar per 1 juta huruf), belum dicek di halaman harga Microsoft.
- Kalimat yang isinya berubah (nama lokasi, angka) perlu dipecah jadi potongan, atau tetap memakai suara perangkat.
- Lisensi, cek lagi sebelum beli: hak pakai hasil suara Azure cuma di paket berbayar. `edge-tts` tidak resmi, cuma untuk contoh. Piper Indonesia dan Meta MMS tidak boleh untuk komersial. Google punya jatah gratis bulanan, syarat untuk bagian gratisnya belum dipastikan.
- Butuh dari Abel: akun Azure berbayar.
