# Pertanyaan untuk Abel

Catatan keputusan yang menunggu atau sudah dijawab Abel. Pertanyaan baru ditulis di bagian "Terbuka" bersama asumsi yang dipakai sambil menunggu, supaya kerja tidak berhenti.

## Terbuka

Dari permintaan report 24 Des (`feat/report-24-des`):

- **Dua versi report internal/external (26 Des)**: PR #63 Kholil (`feat/haul-report`, sudah di `dev`) dan `feat/ccr-multi-site` sama-sama punya plan bulanan dengan tabel bernama `haul_plan`, tapi kolomnya beda. **Dijawab Abel 27 Des:** pakai report Kholil ditambah tampilan 12 bulan dari branch ini. Sudah dikerjakan di `feat/ccr-multi-site`.
- **Foto contoh ringkasan, pareto, dan grafik fuel** dari klien belum ada. Asumsi: tampilan pareto dan fuel tidak diubah dulu.

Dari permintaan CCR 24 Des (`feat/ccr-24-des`, rancangan `docs/superpowers/specs/2026-12-25-ccr-edit-cutover-design.md`):

- **Arti "cutover per shift"**: catatan klien cuma "harus ada satu tampilan yang bisa ngedit semua data (cutover per shift)". Asumsi: dispatcher membetulkan data satu shift 12 jam lalu menutup shiftnya, dan cuma admin yang bisa membuka lagi. Mohon Abel konfirmasi ke yang meminta.
- **Fuel dan status yang telat dari alat** masih bisa mengubah shift yang sudah ditutup (ritase telat tidak). Asumsi: cukup untuk sekarang.

Dari cek status tim dan server 23 Des (`docs/team-status-23-des`, lihat `PROGRESS.md > Catatan sesi`):

- **Repo ini public**: dicek 23 Des, `perspective-team/perspective-fms` bisa dibaca siapa saja, padahal CLAUDE.md menulis private dan catatan 11 Des masih private. Isinya termasuk data turunan Excel klien (profil WBN dan MBMA), logo Enigma, dokumen internal (serah terima, langkah deploy, alamat server), dan akun demo (PIN 1234; server masih menyalakan Masuk cepat sesuai keputusan audit #3). Rahasia asli tidak ada yang ke-commit. GitHub mencatat event "dibuat public" dari akun `dynaldynerd` dan `marcoabelz`. Asumsi: belum tentu disengaja. Mohon putuskan: kembalikan ke private, atau tetap public.
- **Data WBN di server**: server sekarang site MBMA (dicek 23 Des lewat `/api/map/site/site-meta.json`). Kalau `scripts/site.sh` (skrip pindah site versi lama, sudah dihapus) jalan benar, data WBN tetap utuh di database `fms_wbn`, tapi belum ada yang mengecek di server. Asumsi: aman. Minta Bang Aldyn atau Bang Kholil cek daftar database di server (`\l` di psql) dan backup `fms_wbn`.
- **"Keputusan Abel" di catatan sesi Bang Kholil**: sesi Claude Bang Kholil membaca CLAUDE.md yang sama, jadi catatannya menulis "keputusan Abel" untuk HM bisa diketik lagi (16 Des, membalik meeting 11 Des poin 3), cakupan MBMA cuma jalan hauling (21 Des), dan animasi pembuka Enigma 2 sampai 3 detik (22 Des). Asumsi: memang keputusan Abel. Mohon konfirmasi, terutama soal HM.
- **Site untuk PoC Januari**: server demo sekarang site MBMA dengan merek Enigma, sedangkan profil WBN juga dari data asli klien. Asumsi: MBMA untuk demo sekarang, WBN tetap disimpan. Mohon konfirmasi site mana yang dipakai PoC.
- **APK Android**: `main` di GitHub (`992a27b`, 14 Des) masih membaca peta `/map/` statis (selalu peta bka) dan belum punya HM ketik, popup, dan zona waktu site. Perbaikannya ada di branch `feat/meeting-11-des` Bang Kholil yang belum di-push. Asumsi: tablet di lapangan belum memakai APK. Minta Bang Kholil push dan bikin PR sebelum tablet dipasang.

Dari feedback tes manual 7 Des (`feat/meeting-marco`):

- **Teks 'Waste' / 'Product' di Master Data > Material** (`master/material-tab.tsx`): tampil Bahasa Inggris tanpa `tr()`. Asumsi: istilah tambang yang sengaja dibiarkan Inggris; diganti kalau Abel mau.
- **Papan Dispatch di laptop 768 px**: kartu info fleet cuma menempel di layar setinggi >= 720 px (kartunya sekitar 300 px). Asumsi: laptop kecil tetap tampilan lama.
- **Hasil cari cepat Fleet**: membuka Setting fleet tersaring ke fleet itu, dialog Ubah belum langsung terbuka. Asumsi: cukup.

Dari profil nikel WBN (1 Des, `feat/nickel-wbn-seed`, rencana `docs/superpowers/plans/2026-12-01-nickel-wbn-seed.md`):

- **Jam shift WBN**: Excel cuma tulis D/S dan N/S, tiap shift 12 jam. Asumsi: 06:00 dan 18:00 WIT.
- **Material LAM**: muncul 1.015 baris di Daily Prod (remarks BRK), tapi tidak ada di sheet revenue. Asumsi: produk bijih (WMT) dengan faktor seperti LIM (1,64). Mohon konfirmasi artinya.
- **Spek server demo**: belum ada di docs. Perlu CPU/RAM (tanya Bang Aldyn) untuk memastikan semua unit bergerak tetap lancar di server, karena uji beban baru dilakukan di MacBook.
- **(Tidak berlaku sejak 2 Des 2026: P2H-DOZER dibuang dari profil wbn, relevan lagi kalau dozer/WL masuk)** **Form P2H 2017 Dozer/MG/WL/VB**: isinya identik dengan form Excavator-Breaker (ada item arm/boom/breaker), kemungkinan salah salin di Excel klien. Asumsi: dipakai apa adanya, ditandai `source_warning`. Mohon tanyakan form yang benar ke klien.
- **Tonase per trip**: sheet MTD Outlook klien menghitung volume dari 33,984 t/trip, sedangkan penagihan (`Ton (WBN)`) memakai 32,5 t. Diputuskan 3 Des 2026 (Kholil lewat Abel): FMS memakai payload nominal 35 t per rit untuk semua hauler, produksi dalam ton. Histori 7,7% di atas kolom Ton (WBN) 32,5 t.
- **Roster operator**: hampir separuh unit tidak punya operator tetap di Excel. Asumsi: diisi operator lain dengan kelas unit yang sama, dan crew operator mengikuti slot rosternya (A atau B), jadi operator yang di Excel kerja di dua shift tercatat di satu crew saja.
- **(Tidak berlaku sejak 2 Des 2026: LV, tower light, genset dibuang dari profil wbn karena GPS klien cuma di ADT dan excavator)** **Form P2H LV, tower light, genset**: tidak ada formulir di Excel. Asumsi: LV memakai form DTH (FR.STM.MO-002), tower light dan genset cuma diminta HM awal.
- **Koordinat site asli**: tidak ada di Excel. Asumsi: peta fiktif dipakai, nama pit dan dump diganti nama asli. Kalau ada file DXF/peta site WBN, peta bisa dibikin ulang.

Dari perbaikan audit Tahap 1 (15 Nov, `fix/audit-tahap-1`):

- **PIN tablet (#4)**: saat jeda 30 detik keypad tetap bisa ditekan, server menjawab pesan sisa detik tanpa cek PIN (tanpa hitung mundur di layar). Asumsi: cukup untuk demo; hitung mundur di layar bisa ditambah kalau perlu.
- **Alert saat replay worker (#5)**: kunci unik dipasang di unit_state_log, cycle, geofence_event, overspeed_event, refuel_event. Tabel `alert` sendiri belum unik; alert overspeed/BBM tidak dobel karena ikut dilewati kalau event-nya sudah ada, tapi alert idle/offline/zona bisa dobel kalau worker crash di tengah batch. Asumsi: jarang, diterima untuk demo.

Dari perbaikan audit Tahap 2 (15 Nov, `fix/audit-tahap-1`):

- **Perintah diganti (#8)**: perintah lama yang diganti perintah baru diumumkan "dibatalkan", jadi tablet sempat menampilkan toast "Perintah dibatalkan" tepat sebelum kartu perintah baru muncul. Asumsi: jujur dan cukup jelas untuk operator; toast bisa disembunyikan khusus untuk penggantian kalau terasa ramai.
- **Pesan cepat kirim ulang (#17)**: id pesan dipakai ulang selama isi sama dan belum sukses. Kalau operator memang sengaja kirim pesan cepat yang sama dua kali dan yang pertama gagal tanpa respons, yang kedua dianggap kirim ulang (satu pesan). Asumsi: itu yang diinginkan.
- **Lapor breakdown (#50)**: tombol Kirim tetap terkunci sesudah sukses sampai lembar berganti. Kalau ambil ulang state gagal (sinyal putus), tombol tetap terkunci sampai lembar ditutup dan dibuka lagi. Asumsi: lebih baik daripada POST kedua + 409.
- **Index unik perintah (#19)**: kunci advisory per unit dipasang, index unik `dispatch_order (unit_id) WHERE status = 'sent'` (opsional di audit) tidak dipasang. Asumsi: kunci sudah cukup; index bisa menyusul sesudah pitch.

Dari perbaikan audit Tahap 3 dan 4 (15 Nov, `fix/audit-tahap-1`):

- **Edit bentrok (#21)**: cek versi (`expectUpdatedAt`) cuma untuk simpan form penuh (form Site Editor, dialog Master Data unit/operator). Ubah satu isian (sakelar geofence, batas speed langsung di tabel) tetap tanpa cek. Kode delay dan pesan cepat tidak diberi versi. Perlu juga? Asumsi: tidak. (menunggu)
- **Redis sekarang menyimpan data ke disk (#32)**: `make down` lalu `make up` tidak lagi mulai simulator dari nol, tapi lanjut dari kondisi terakhir. Mau mulai bersih: `make seed` atau Reset di Demo Panel. Server perlu `make up-prod` sekali supaya volume `redis_data` dibuat. (bisa diubah)
- **Batas antrian telemetri (#32)**: maks 500 ribu entri (bukan 2 juta saran audit) karena memori Redis cuma 512 MB. Cukup untuk sekitar 28 menit worker mati di 300 unit. Peringatan = log worker saja. (bisa diubah)
- **Ringkasan harian dihitung ulang (#12)**: tiap run cuma 2 hari produksi terakhir. Kalau worker mati lebih dari 2 hari, hari sebelumnya tetap seperti diringkas; kosongkan `unit_state_daily` untuk isi ulang penuh. (bisa diubah)
- **Periode custom (#22)**: batas 92 hari cuma di API; layar laporan belum punya pemilih tanggal custom. (bisa diubah)

Dari feedback 14 Nov (branch `feat/feedback-14-nov`, tes manual docs/12 bagian "Feedback 14 Nov"):

1. **HM breakdown (16.4)**: sekarang semua otomatis dari telemetri: HMBD = HM saat breakdown dilaporkan, HM selesai = HM saat breakdown ditutup, selisihnya = jam mesin hidup selama perbaikan ("Mesin hidup saat breakdown"). **Abel 14 Nov: siapkan juga opsi catat manual karena belum semua unit otomatis.** Sudah dikerjakan: tombol "Isi HM"/"Ubah HM" di kartu Breakdown, nilai otomatis jadi isian awal, sumber ditandai "manual" (migration `20261114130000_breakdown_hm_source.sql`). Asumsi: HM selesai baru bisa diisi setelah breakdown selesai (sebelumnya worker yang mengisi dari telemetri). (bisa diubah)
2. **Hak akses dan Jam shift untuk admin (0)**: dulu cuma Developer (keputusan 7 Nov). **Abel 14 Nov: admin juga boleh.** Sudah dikerjakan: migration `20261114120000_admin_access_shifts.sql`, kunci `access` terkunci ke admin + developer (role lain tetap tidak bisa diberi). Sejak 24 Des role berlaku untuk semua site, jadi admin cuma melihat Hak akses; yang mengubah Admin pusat dan developer (`docs/02-features.md` A17).
3. **Fleet: tambah disposal area (11)**: **Abel 14 Nov: maksudnya cuma info disposal area, sudah ada di kartu fleet.** Tombol "Tambah disposal area" di editor fleet sudah dibatalkan (tombol, `/site/editor?new=dumping`, dan muat ulang saat tab fokus dihapus).
4. **Ganti mekanik saat "Mekanik berangkat"**: waktu respon tetap dihitung dari penugasan pertama. Keputusan sementara: tidak di-reset. (bisa diubah)
5. **Pengganti NIK di layar pilih operator tablet**: NIK + foto seluruh crew ikut dikirim sebelum login (supaya operator yakin memilih namanya). Aman untuk demo; untuk site asli mungkin perlu dibatasi. (bisa diubah)
6. **Belok di cabang (keep left/right)**: rute R-F3-RETURN sekarang punya 3 arahan "Ambil kanan/kiri" di HR-01. Mohon dengar sekali di perjalanan asli, terasa pas atau terlalu sering? (bisa diubah)
7. **Panel Tampilan peta di Site Editor**: default tersembunyi (strip tegak di tepi kiri peta), karena kalau terbuka peta di layar 1280 jadi sempit. Warna sorotan terpilih cyan. (bisa diubah)
8. **Akses Tindakan perbaikan (Ringkasan)**: pakai hak akses Ringkasan untuk lihat dan tulis, tidak ada kunci baru. (bisa diubah)
9. **Satu fleet lebih dari satu disposal**: belum dibangun, satu fleet tetap satu dumping point. Perlu? (menunggu)
10. **Cari rute baru otomatis saat salah jalan**: belum ada (tablet cuma memperingatkan dan menunjukkan jarak ke rute). Saran: dikerjakan setelah demo. (menunggu)

Dari rancangan Site Editor (`docs/superpowers/specs/2026-11-12-site-editor-design.md`, 12 Nov). S1 dan S2 sudah dikodekan; S2 memakai jawaban no. 3 (menunggu di dalam area front = Loading, cuma kotak kuning yang antri). No. 1 dan 4 sudah dijawab tapi belum dikodekan:

1. Rambu batas speed sekaligus jadi batas resmi overspeed? Saran: ya, satu sumber dengan angka di tablet. **Dijawab Abel 12 Nov: ya.** Sudah dikoding di S5 (`feat/site-editor-s5`).
2. Boleh tambah dependency `dxf-parser` untuk import DXF? Koordinat DXF dari klien pakai UTM 50S (EPSG:32750)? **Dijawab Abel 12 Nov: boleh `dxf-parser`; pakai UTM 50S sampai ada contoh file klien. Claude bikin file DXF contoh untuk tes di app.** Sudah dikoding di S5: contoh `data/site/sample-import.dxf`.
3. Truk yang menunggu di dalam area front dihitung Loading (aturan 2 kotak)? Efek: waktu muat di laporan naik, waktu antri turun. **Dijawab Abel 12 Nov: ya, ikut catatan FigJam meeting (kuning = antri, merah/ungu = Loading/Dumping).**
4. STA mulai dari tiap ruas antar simpang (E01, E02, ...) atau dari awal satu jalan utuh (HR-01)? **Dijawab Abel 12 Nov: per jalan utuh (HR-01), STA naik terus dari titik nol jalan, seperti patok KM.**

Dari rancangan hak akses CRUD (`docs/superpowers/specs/2026-11-12-hak-akses-crud-design.md`, 12 Nov). Default dipakai sampai Abel jawab: **Dijawab Abel 12 Nov: pakai semua default.**

1. Default role diubah sekarang (Manajemen/Maintenance cuma lihat di Master Data, Safety cuma lihat di Breakdown)? Default: tidak diubah, semua tetap boleh seperti sekarang.
2. Ack alert dan approve dispatch cukup dihitung "Ubah", atau mau kolom ke-5 "Aksi"? Default: "Ubah".
3. Tombol yang tidak boleh dipakai disembunyikan atau tampil abu-abu? Default: disembunyikan.
4. Demo Panel butuh "Ubah" di Dispatch, atau semua yang login boleh? Default: "Ubah" di Dispatch.

Dari jawaban 8 Nov nomor 2 dan 3 (spec `docs/superpowers/specs/2026-11-08-breakdown-replacement-design.md`):

- Keputusan sementara: truk **Breakdown** dan **Maintenance** tidak dihitung di MF, antri, produksi perkiraan, dan saran dispatch; truk Offline tetap dihitung (sinyal hilang biasanya truk masih kerja, mis. SCN-08). Truknya tetap tampil di kolom fleet dengan penanda Breakdown dan catatan "MF tanpa DT-204 (breakdown)" di bawah MF. (bisa diubah)
- **(Tidak berlaku sejak 9 Des 2026: excavator bukan unit lagi, fleet dikunci ke front)** Keputusan sementara: fleet yang excavatornya Breakdown/Maintenance tidak ikut saran dispatch (tidak dikirimi truk dan tidak jadi asal saran). (bisa diubah)
- Keputusan sementara: SCN-05 dijalankan saat DT-204 masih rusak (SCN-01 belum selesai) sekarang menyarankan cuma DT-209; kalau DT-204 sudah selesai diperbaiki tetap DT-208 + DT-209. (bisa diubah)
- **(Tidak berlaku sejak 9 Des 2026: excavator bukan unit lagi, alur Cari pengganti excavator dorman)** Keputusan sementara: excavator pengganti harus bisa memuat **semua** model truk di fleet itu. Urutan: excavator bebas dulu, lalu dari fleet lain (yang truknya paling sedikit dulu). (bisa diubah)
- **(Tidak berlaku sejak 9 Des 2026: excavator bukan unit lagi, alur Cari pengganti excavator dorman)** Keputusan sementara: mengambil excavator dari fleet lain menonaktifkan fleet itu dan truknya dapat perintah pindah ke tanpa fleet (operator tetap menekan Terima di tablet). Kembalikan tidak mengaktifkan fleet itu lagi; dispatcher mengaktifkan dari papan Dispatch. (bisa diubah)
- **(Tidak berlaku sejak 9 Des 2026: excavator bukan unit lagi, alur Cari pengganti excavator dorman)** Keputusan sementara: selama diganti, waktu muat dan cycle time fleet dihitung ulang dari excavator pengganti (rute tetap); Kembalikan memulihkan angka lama persis. Area muat milik excavator pengganti dilepas sementara supaya ritase tidak salah area. (bisa diubah)
- Feedback poin 1 (kotak cari "Operator lain crew ini"): di stack 3400 pencarian mengembalikan hasil (mis. "ahmad" ketemu Ahmad Fauzi, DT-306), jadi bug tidak tereproduksi. Dugaan: hasil muncul di bawah kotak cari, di tablet tertutup keyboard layar / di bawah lipatan. Sekarang hasil digulir ke tampilan otomatis. Catatan: yang dicari cuma operator **crew shift ini** di unit lain; operator crew lain tidak muncul. Mohon cek lagi di tablet, dan kalau masih kosong tulis nama yang diketik + jam tesnya. (bisa diubah)
- Feedback poin 24 (Kembalikan EX-02): tidak tereproduksi. Penggantian Breakdown #271 (tes Abel 13.15 WITA) masih terbuka dan tidak ada percobaan Kembalikan yang berhasil di audit; malam ini tombol "Kembalikan EX-02 ke Fleet EX-02" di kartu itu langsung berhasil (200), alur lengkap dari tablet juga. Dugaan: dev server basi saat tes (lihat skill restart-dev). Kalau terulang, tolong catat: tombol tidak tampil, atau tampil tapi muncul toast error (isi pesannya), dan dari layar mana (papan Breakdown atau Dispatch).
- **(Tidak berlaku sejak 9 Des 2026: excavator bukan unit lagi, alur Cari pengganti excavator dorman)** Keputusan sementara: excavator pengganti "dipindah" simulator langsung ke titik muat (tanpa animasi jalan, sama dengan Setting fleet); excavator rusak digeser sedikit ke samping supaya ikonnya tidak menumpuk. (bisa diubah)

Dari feedback 8 Nov malam (docs/13) dan PDF review teman Abel (Grup D):

- **Form bugar selamat (Grup D-1), operator jawab berisiko** (mis. "Siap bekerja? Tidak", atau tidur kurang dari 6 jam): pilihannya (a) tablet tetap boleh Mulai kerja, control room dapat alert "DT-103: operator belum fit" dan pengawas yang memutuskan; atau (b) tablet terkunci sampai pengawas mengizinkan dari control room. Keputusan sementara: (a), karena keputusan berhenti kerja biasanya di pengawas lapangan. (bisa diubah)
- **Badge Breakdown di sidebar** menghitung semua breakdown yang belum Selesai (bukan cuma yang baru Dilaporkan). (bisa diubah)
- **Shift lewat waktu**: tombol Shift selesai tetap kuning + "Lewat n mnt" (tidak merah, karena merah khusus breakdown). (bisa diubah)
- **Broadcast hijau** cuma untuk pesan cepat "Kondisi aman" (BC06); kalimat yang sama diketik manual tetap kuning. (bisa diubah)
- **Durasi kerja di hover Site Monitor** dihitung dari jam login operator; setelah halaman dimuat ulang jatuh ke awal shift sampai ada login baru. (bisa diubah)
- **Kartu truk Dispatch tinggi tetap 88 px**: kartu tanpa lencana punya baris kosong kecil di bawah. (bisa diubah)
- **Laporan per fleet (D-18..21), Plan per jam**: Keputusan sementara: Plan = produktivitas per jam dari angka perencanaan Setting fleet (`calibration.productivity_per_hour`, mis. F1 601 BCM/jam, F3 209 ton/jam), sama untuk semua jam shift. Belum ada plan per jam yang diisi manual. (bisa diubah)
- **Laporan per fleet, kolom jam untuk periode lebih dari satu shift** (Hari ini, 7 hari, MTD): Keputusan sementara: kolom jam ikut shift terakhir di periode (malam ini = 18-19 sampai 05-06), angka = rata-rata jam itu di semua shift kode sama di periode; Produksi dan Problem productivity tetap total periode. Jam yang belum selesai "-". (bisa diubah)
- **Problem productivity per fleet**: Keputusan sementara: alasan Standby/Delay dengan jam terbanyak di unit fleet itu (truk ikut fleet tempat ritasenya paling banyak). Di data demo hampir selalu "Antri muat"; breakdown tidak dihitung di kolom ini (masuk pareto Ringkasan). (bisa diubah)
- **D-11/12, nama ROM**: Keputusan sementara: semua "Area Dumping" jadi "Area Disposal", termasuk "Area Disposal ROM". Di lapangan ROM biasanya stockpile batubara, bukan disposal OB; kalau klien mau beda, ganti jadi mis. "ROM Stockpile" lewat Rute & Geofence. (bisa diubah)
- **Ritase per jam per fleet di Ringkasan untuk 7 hari/MTD**: Keputusan sementara: rata-rata per jam ke-n sejak awal hari produksi, per hari, bukan garis waktu panjang. (bisa diubah)

## Sudah dijawab

### 26 Des 2026 (permintaan 24 Des)

1. **Kata "produksi" di site yang punya internal dan external**: diganti "Total diangkut" di halaman Produksi dan KPI Site Monitor. Dipisah per jenis sesudah ada foto contoh.
2. **Breakdown yang baru terkirim sesudah operatornya keluar**: control room dapat alert "laporan breakdown telat". Status unit tidak diubah otomatis.

- **Unit pendukung di zoom jauh** (1 Des): Abel minta tampil semua. Penyaringan dihapus, loop peta 10 fps di zoom jauh tetap.

### 11 Nov 2026 (feedback meeting 8 Nov, docs/14)

1. **Breakdown di tablet tanpa kategori (T-3, Q-3)**: operator cuma menulis kerusakannya, tersimpan sebagai B09 Lainnya; mekanik/dispatcher memilih kategori asli di papan Breakdown (pareto per kategori tetap jalan).
2. **Status setelah perbaikan**: pakai Standby yang ada, tidak ada status baru. Kode baru S14 "Standby due to Ready" (T-4, Q-4: kode baru di samping S06, bukan pengganti).
3. **Setelah perbaikan (T-5)**: sesi tablet ditutup, operator login lagi dan isi P2H dari awal. Unit Standby due to Ready sampai login.
4. **HM breakdown (T-6)**: otomatis dari telemetri (HM saat lapor, HM saat selesai, detik mesin hidup selama breakdown), operator tidak mengisi.
5. **Urutan alasan di Laporan Event (T-2)**: paling sering dipakai unit itu 7 hari terakhir, plus properti "Paling atas di tablet" (Master Data > Kode delay) untuk yang selalu di atas.
6. **Riwayat unit**: timeline status per hari + daftar breakdown, default 7 hari, versi lengkap (14/30 hari, kejadian non-operasi, operator, ritase per hari).
7. **Laporan Event + Problem productivity (Q-2)**: satu lembar, dibuka dari tombol merah "Laporan Event".
8. **Muatan (T-7, Q-1)**: penanda Bermuatan/Kosong di tablet dibuat jelas dan bertulisan.

Keputusan sementara (bisa diubah):

- S01 Hujan disematkan bawaan (data/master/delay-codes.json) supaya fitur Paling atas kelihatan di demo.
- Unit ditinggal operator (Shift selesai) yang breakdown-nya selesai juga jadi S14, bukan S07: unitnya siap, cuma menunggu operator.
- Tombol footer tablet tinggal dua: Laporan Event (merah, status sekarang di baris kedua) dan Chat.

### 8 Nov 2026 malam (Grup D)

- Istilah Inggris (Fuel, Loading, Hauling, Area Front, Area Disposal, Reconcile Refueling Unit, Hour Meter (HM)) dipakai juga di mode Bahasa Indonesia.
- Kolom produktivitas per jam di laporan ikut shift yang dipilih (siang 06-07 sampai 17-18, malam 18-19 sampai 05-06).

### 8 Nov 2026 (dijawab sebelum tidur)

1. **Satu fleet beberapa titik muat/buang?** Untuk saat ini satu titik dulu.
2. **Truk breakdown di MF dan saran dispatch?** Harus dikeluarkan dari hitungan atau diberi penanda, supaya dispatcher tahu truk sedang breakdown dan bisa mencari pengganti atau substitusinya.
3. **Cari pengganti untuk excavator rusak?** Ya, sekalian ditangani untuk excavator. (Tidak berlaku sejak 9 Des 2026: excavator bukan unit lagi, alur Cari pengganti excavator dorman, cuma truk yang dicarikan pengganti.)
4. **Demo Panel boleh dipakai dispatcher?** Boleh.
