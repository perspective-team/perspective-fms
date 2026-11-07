# Tes manual flow v2 (branch `feat/flow-v2-next`)

Checklist buat dicoba tangan sebelum merge. Semua fitur ini sudah lulus tes otomatis (`make check`, `pnpm e2e`); yang dicek di sini rasa pakainya.

## Siapkan

- Di worktree `perspective-fms-next` (MacBook): `make dev`, buka `http://localhost:3400`.
- Login control room: `dispatcher`, `admin`, `safety`, `manager`, `maintenance` dengan password `demo1234`. `developer` pakai `DEVELOPER_PASSWORD` di `.env` worktree.
- Tablet: buka `http://<ip laptop>:3400/tablet` di tablet atau HP (`make lan-ip`), PIN operator `1234`.
- Kalau halaman aneh atau error "is not a function": ikuti skill `restart-dev` (proses Next lama bisa masih memegang port).

## Tablet operator

- [ ] Pasang unit (mis. DT-103), pilih operator, PIN. Kotak cari "Operator lain crew ini" menemukan operator unit lain.
- [ ] PIN salah 5 kali: terkunci sementara dengan pesan jelas.
- [ ] P2H: semua aman + HM awal, lalu kartu Arahan penugasan (muat, buang, material) tampil, tombol Mulai kerja.
- [ ] P2H dengan satu X + alasan: tidak bisa mulai kerja, unit jadi breakdown.
- [ ] Problem productivity: ganti ke Delay/Standby, lalu Lanjut operasi.
- [ ] Shift selesai: isi HM akhir, konfirmasi kalau selisih besar, layar ringkasan (nama material, bukan kode).
- [ ] Pesan dispatcher masuk jadi toast besar, ketuk buka modal, X menutup. Cek juga di 393 px (HP).

## Control room

- [ ] Peta Live: detail unit menampilkan operator login atau operator "terjadwal".
- [ ] Kehadiran (`/attendance`): kartu tepat waktu/telat/absen, filter, laci per operator ikut berubah saat operator login atau keluar, Export Excel.
- [ ] Dispatch: lencana Siap / belum diakui di kartu truk.
- [ ] Dispatch > Setting fleet: buat fleet baru (pilih excavator, area muat, area buang), peta rute + angka perencanaan muncul, simpan, truk pindah.
- [ ] Breakdown satu truk (Demo Panel SCN-01), lalu Cari pengganti dari papan Breakdown: pilih truk, fleet asal ikut berubah, tombol Kembalikan setelah perbaikan.
- [ ] Master Data > Material: tambah material (kode huruf kecil jadi besar), payload per model, nonaktifkan, hapus. OB terkunci dengan gembok + alasan.
- [ ] Material ketiga dengan target di Pengaturan: strip KPI Live tetap rapi di 1280 px, Ringkasan menampilkan kartunya.
- [ ] Jam shift (`/shifts`, developer): ubah jam, pratinjau, simpan. Pita ISHOMA shift malam benar setelah lewat tengah malam.
- [ ] Hak akses (developer): beri/cabut menu untuk satu role, berlaku tanpa muat ulang di tab role itu. Role tanpa akses Chat tidak menerima pesan chat.
- [ ] Mode EN (tombol bahasa): tidak ada teks Indonesia tersisa di layar baru.
- [ ] Demo Panel: reset mengembalikan fleet bawaan, skenario SCN-05/06/09 tetap jalan.

## Keputusan yang masih menunggu

Lihat `PROGRESS.md > Pertanyaan untuk Abel`.
