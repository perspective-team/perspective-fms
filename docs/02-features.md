# 02. Fitur dan kriteria selesai

Prioritas:
- **[W] Wajib**: harus ada buat pitching ke Mas Yosa.
- **[S] Sebaiknya**: bikin demo lebih meyakinkan, kerjakan setelah semua [W] beres.
- **[B] Bonus**: kalau waktu masih ada.

Setiap layar punya state: memuat (skeleton, termasuk `app/(app)/loading.tsx` saat pindah halaman), kosong (ajakan bertindak), error (apa yang salah + cara benerin). Tidak ada layar yang cuma nampilin spinner.

---

## A. Control Room (web, laptop/TV)

### A0. Kerangka aplikasi [W]

- **Rail navigasi kiri** (ikon + label, bisa dibuka tutup lewat tombol di bawah rail, pilihan disimpan per browser; default label penuh di layar >= 1600 px). Hover menu menampilkan tooltip nama + isi singkat menu (deskripsi katalog hak akses, ID/EN). Badge merah berangka untuk yang baru, live lewat SSE (tanpa polling): Komunikasi = chat operator belum dibaca, Alert = alert terbuka (angka sama dengan lonceng), Breakdown = breakdown belum selesai. Item (urut katalog `packages/shared/src/access.ts`): Peta Live, Unit (A2b), Ringkasan, Alert, Kehadiran (A7b), Kamera, Dispatch, Komunikasi, Site Monitoring, Site Editor, Breakdown, Produksi, Fuel, Safety, Playback, Laporan, Master Data, Pengaturan, Jam shift (A18), Hak akses. Jam shift dan Hak akses tidak tampil sebagai baris rail sendiri kalau role boleh membuka Pengaturan: keduanya jadi tab di Pengaturan (tab: Aturan alert `/settings`, Target produksi `/settings?tab=targets`, Jam shift `/shifts`, Hak akses `/access`; tiap tab = link, URL lama tetap jalan, tab tampil sesuai hak akses, rail menandai Pengaturan). Item tampil sesuai hak akses role yang tersimpan di database (tabel `role` + `role_access`, diatur developer di menu Hak akses, A17).
- **Bar atas**: logo Perspective, nama site (dropdown, satu site aja dulu), chip shift (nama shift + progress bar jam shift), jam WITA sampai detik (ikut jam simulasi; semua jam kejadian di control room dan tablet juga sampai detik, `fmtTimeSec`/`fmtDateTimeSec`; jadwal shift, laporan, dan sumbu grafik tetap jam:menit), menu cuaca (kondisi + "sejak HH:MM"; role berhak Dispatch mencatat Hujan/Cerah, jam mulai/selesai masuk `weather_log`; isi menu: jam hujan shift ini, EWH shift ini, daftar hujan shift ini; jam hujan dipakai UA dan produktivitas, lihat 03-domain bagian 3), indikator koneksi live (titik + "Live" / "Terputus, mencoba lagi"), lonceng alert dengan jumlah (diklik: dropdown 5 alert belum selesai terbaru dari 24 jam terakhir, tiap baris membuka detailnya di Alert Center, plus tautan Buka Alert Center), nama + role user.
- **Tombol bahasa ID/EN** di bar atas, login, dan tablet. Default Indonesia, tersimpan per perangkat (cookie `fms_lang`). Pesan error server, laporan, dan Excel ikut.
- **Toast alert** pojok kanan bawah buat alert baru sesuai role. Breakdown & overspeed berat: toast tidak hilang sendiri + bunyi (lihat 06-design-system, Suara). Klik toast = buka detail + fokus peta ke lokasi.
- **Level toast**: tiap toast punya ikon + garis warna kiri sesuai level: kritis merah, peringatan kuning, info biru, berhasil hijau (06-design-system, Toast control room).
- **Pintasan keyboard**: `/` cari unit, `Esc` tutup panel, `Ctrl+Shift+D` buka Demo Panel.
- Kriteria: semua halaman pakai kerangka yang sama, tidak ada layout loncat saat data live masuk.

### A1. Login [W]

- Form username + password, ditambah daftar "Masuk cepat" untuk user demo di `data/master/users.json` (cuma tampil kalau `DEMO_PANEL_ENABLED=true`). Akun `developer` punya `quick_login: false`, jadi tidak pernah muncul di Masuk cepat dan memakai password sendiri (`DEVELOPER_PASSWORD`).
- Kriteria: login gagal kasih pesan jelas ("Username atau password salah"). Session pakai cookie terenkripsi.

### A2. Peta Live [W] (halaman utama dispatcher)

Isi:
- Peta site custom (basemap raster + layer vektor dari `data/site`), north-up, bisa zoom/pan/rotate.
- Semua unit tampil real-time (update 1x per detik, gerak dihaluskan di klien). Ikon per jenis alat (gambar asli), cakram + cincin tebal warna status di bawah ikon = status jam kerja plus lencana penuh warna status dengan ikon untuk delay/standby/breakdown (operasi tanpa lencana, offline pudar + cincin putus), unit terpilih bercincin tebal dengan halo dan digambar paling atas, tumpukan material di bak = truk bermuatan, panah arah, label kode unit saat zoom >= 15.
- Layer yang bisa dinyalakan/matikan: geofence (per tipe), jalan + batas speed, KM, STA jalan (zoom dekat), Rambu jalan (zoom dekat), kontur, jenjang pit, kamera, jejak 10 menit terakhir.
- **Panel Armada (kiri)**: daftar unit dikelompokkan per fleet (header fleet: excavator, jumlah truk, MF, antri), lalu grup "Support" dan "Tanpa assignment". Filter status, cari unit. Klik unit = peta terbang ke unit + buka detail.
- **Panel Detail Unit (kanan)**: kode + model, operator & crew (operator yang sedang login lewat tablet atau sesi simulasi; kalau tidak ada, operator roster dengan teks kecil "terjadwal"; berubah live lewat `operator_changed`), status + alasan (live dari event `units`, kunci `rs`; baris Armada dan hover ikut), aktivitas sekarang, speed vs batas, lokasi berlabel (contoh "HR-01 KM 3,2"), payload, fuel (fuel rate sekarang, "Fuel shift ini"), ritase shift ini + target, cycle time rata-rata, HM, snapshot dashcam, tombol cepat: Chat, Kirim perintah, Playback, Ikuti unit (sekali zoom ke 15,6 saat mulai mengikuti), Buka detail (ke `/units/{id}`, A2b; cuma tampil kalau role boleh `units`).
- **Riwayat unit** = tab Riwayat di halaman detail unit (A2b, `/units/{id}?tab=riwayat`, kunci `live`; 11 Nov dibuat sebagai dialog di panel ini, 12 Nov dipindah ke tab, dialognya dihapus): `GET /api/units/:id/history?days=&offset=` (pilihan Hari ini, Kemarin (offset 1, berhenti di akhir kemarin), 7, 30 hari; hari WITA penuh sampai jam site). Isi: baris kartu yang selalu mengisi penuh (jam, % dari total, dan berapa kali per status; ritase + per hari + per jam operasi; jumlah breakdown + operator login), "Status per hari" (satu bar 00 sampai 24 per hari, legenda, potongan di bawah 5 menit digabung ke status sekitarnya, total jam tetap persis, ritase per hari), tabel Kejadian non-operasi (5 menit atau lebih, terbaru dulu, 20 baris lalu Tampilkan semua), kartu breakdown (kategori, keterangan, lapor/selesai, durasi, mekanik, lokasi, HM lapor/selesai, mesin hidup), dan operator yang memakai unit. Memuat, kosong, dan error ditangani.
- **Feed kejadian** (kanan, kalau tidak ada unit dipilih): kejadian terbaru (ritase selesai, masuk/keluar zona, overspeed, breakdown, pesan). Bisa diciutkan supaya peta lebih luas; selama diciutkan (dan tidak ada unit dipilih), ritase, zona, dan perubahan status muncul sebagai toast di kanan atas: ada jam kejadian sampai detik, garis warna di kiri + ikon sesuai isi (hijau ritase, merah area front, kuning area disposal, merah zona terlarang (beda ikon dan teks dari area front), oranye zona speed, abu-abu lainnya; ikon masuk/keluar untuk zona, warna sama dipakai ikon di daftar feed), tampil 5 detik, toast berdekatan disusun ke bawah tanpa saling menimpa, klik kartunya membuka unit, tombol X menutup.
- **Hover unit**: kartu info singkat tanpa klik (kode, fleet, status, operator, durasi kerja jam:menit:detik yang berdetak, aktivitas, speed/batas, payload, lokasi), lebar ikut isi tanpa elipsis. Durasi kerja dihitung sejak login operator (kalau login terjadi sejak halaman dibuka) atau awal shift; operator roster "terjadwal" tanpa durasi.
- **Unit bertumpuk**: klik di titik yang berisi beberapa unit membuka daftar "N unit di titik ini" untuk memilih salah satu (Esc atau geser peta menutup).
- Tombol zoom & kompas ikut pindah ke tepi kanan saat panel kanan disembunyikan.
- **Strip KPI bawah**: satu kotak per material aktif yang punya target atau produksi shift ini ("Produksi {nama} / target", aktual/target + progress warna material, maksimal 3, urut `sort`), Ritase shift, Unit (operasi / delay / standby / breakdown), PA & UA, Fuel ratio material waste utama ("Fuel ratio Overburden", tidak tampil kalau tidak ada waste), Overspeed hari ini. Dengan 3 material label kotak dipendekkan (nama material, "Status unit", "FR {nama}", "Overspeed") supaya muat di 1280 px tanpa terpotong; label lengkap tetap untuk pembaca layar. Angka berubah live tanpa lompatan layout (tabular numbers).
- **Tautan `/live?unit=DT-103`** (12 Nov): memilih dan mengikuti unit itu begitu halaman terbuka. Id divalidasi `^[A-Z]{2}-\d{2,3}$`; id yang salah atau tidak ada diabaikan. Dipakai peta mini di detail unit (A2b).
- Kriteria: 38 unit bergerak halus (interpolasi di klien, render maksimal 20 fps), tidak ada kedipan saat data masuk, klik unit selalu menampilkan data terbaru.

### A2b. Unit (`/units`, `/units/[id]`, kunci `units`) [W]

Satu tempat untuk semua data satu unit (12 Nov, U-3). Rancangan: `docs/superpowers/specs/2026-11-12-daftar-unit-detail-design.md`. Menu Unit di grup Monitoring, tepat setelah Peta Live; default boleh untuk semua role yang punya `live`.

**Daftar `/units`:**
- 4 kotak hitungan: Operasi, Delay, Standby, Breakdown (klik = saring tabel, klik lagi = lepas). Maintenance ikut kotak Breakdown; Offline tidak masuk kotak mana pun tapi tetap tampil di tabel dengan label Offline.
- Saringan: kotak cari (kode unit atau nama operator), chip jenis (Semua, Hauler, Excavator, Support), pilihan fleet.
- Kolom: Unit (kode + model), Status (ikon + label + alasan), Operator (yang login saja, "-" kalau tidak ada), Fleet, Rit, Produksi, HM, Fuel shift. Rit excavator "-" (tanpa rit sendiri); produksi excavator = volume yang dimuat ke truk. Produksi dan Fuel disembunyikan untuk role tanpa `production` / `fuel` (juga dikosongkan di server dan di Excel).
- Semua kolom bisa diurutkan. Urutan baris beku: cuma berubah saat header diklik atau saringan diganti, perubahan live cuma mengganti isi sel. Ringkasan shift dimuat ulang tiap 60 detik.
- Tabel lega dengan belang tipis `--row-alt` (lihat 06-design-system bagian 7). Baris = link ke `/units/{id}`.
- Tombol Export Excel: isi tabel sesuai urutan sekarang (maks 100 unit).
- Memuat, kosong (ada tombol hapus saringan), dan error ditangani.

**Detail `/units/[id]`** (tab dan periode di query: `?tab=kinerja&period=shift`):
- Kolom kiri selalu live: identitas, HM total, status + alasan + sejak kapan, aktivitas, Bermuatan/Kosong, speed vs batas, operator + jam login, fleet + excavator pasangan, fuel L/jam, tombol Chat, Dispatch, Playback (masing-masing cuma kalau role boleh `chat`, `dispatch`, `playback`). Peta mini di bawahnya; klik = buka `/live?unit=ID` dengan unit terpilih dan diikuti.
- Periode (semua tab): Shift ini, Hari ini, Kemarin, 7 hari, 30 hari. Hari = hari produksi (mulai shift siang); tab Riwayat memakai hari kalender WITA.
- Lima tab, tiap tab ikut kunci menu aslinya, tab yang tidak boleh disembunyikan, dan endpoint-nya mengecek `units` dan kunci tab: Kinerja (`production`: ritase, produksi, rit/jam, cycle time per fase, PA/MA/UA/EU, jam per status), Fuel (`fuel`: total liter, L/jam, L/BCM, idle, grafik, daftar isi BBM), Keselamatan (`safety`: overspeed, kelelahan, P2H dan cek bugar per sesi), Perawatan (`maintenance`: daftar breakdown dengan HMBD, MTBF, MTTR), Riwayat (`live`: isi bekas dialog Riwayat).
- MTBF = jam kerja (operasi + delay) dibagi jumlah breakdown; MTTR = rata-rata lama perbaikan breakdown yang sudah selesai. Rumus murni di `packages/domain/src/unit-reliability.ts`. Tanpa breakdown baru yang dilaporkan di periode itu, kartu MTBF/MTTR tampil "Belum ada breakdown baru di periode ini" (tabel tetap memuat breakdown lama yang masih terbuka).
- Unit tidak aktif atau id yang salah = halaman not found dengan link balik ke daftar.
- Kriteria: urutan tabel tidak loncat saat status berubah, status selalu ikon/label + warna, tidak ada polling DB tiap detik dari browser.

### A3. Ringkasan (manajemen) [W]

- Kartu besar: satu "Produksi {nama}" per material yang punya aktual, target, atau ritase di periode (shift ini, hari ini, 7 hari, MTD vs target dari `shift_target`, progress warna material), SR (waste / product), satu fuel ratio per material (target dari `site.json > targets.fuel_ratio`, belum bisa diubah dari Pengaturan; abu-abu "belum ada target" untuk material tanpa entri, misalnya material baru), Fuel consumption (total liter semua unit), PA/MA/UA/EU.
- Kartu Fuel consumption dan PA/MA/UA/EU bisa diklik: dialog per unit (PA/MA/UA/EU: dump truck + excavator, dari yang paling rendah, merah kalau di bawah target; fuel: liter per unit dari yang paling banyak).
- Grafik produksi per jam/hari: satu seri batang per material (warna material), garis target cuma untuk material waste utama (target per jam, atau x24 per hari).
- Grafik ritase per jam per fleet (garis per excavator; shift ini/hari ini = jam sebenarnya, 7 hari/MTD = rata-rata per jam dinding per hari), cycle time rata-rata per fleet (komponen antri/muat/angkut/buang/kembali sebagai batang bertumpuk).
- Distribusi waktu unit (operasi, delay, standby, breakdown) per kelas alat.
- Pareto kendala: batang jam unit per kategori (breakdown per kategori, Standby/Delay per alasan, tanpa ISHOMA/istirahat/sholat/ganti shift), garis persen kumulatif; maks 8 batang, sisanya "Kendala lain".
- Filter periode: shift ini, hari ini, 7 hari, 30 hari, MTD.
- Kriteria: angka di Ringkasan = angka di Laporan untuk periode yang sama (satu sumber query).

### A4. Dispatch [W] (bagian Controlling, ini pembeda utama)

- **Papan dispatch** bergaya "papan magnet": satu kolom per fleet aktif (header: label Front loading, excavator, operator excavator, lokasi front "Front Pit Utara" (pit dari layer `pit` di `data/site/site-layout.geojson` yang memuat titik tengah area muat fleet, diisi server di `/api/dispatch/board`; tidak tampil kalau di luar pit), material, dumping point, jarak, produksi shift + ritase, MF gauge, rata-rata antri), isinya label "Hauler (n)" dan kartu truk (kode, operator yang login atau operator roster + "terjadwal", penanda Bermuatan/Kosong, status + fase siklus, ritase shift ini + perkiraan produksi). Kolom terakhir "Tanpa assignment" (standby/parkir). Truk yang dipegang operator tablet (sesi terbuka) memakai nama operator sesi dan bisa punya lencana ikon + teks: **Siap** (Standby S06, `CircleCheck`) dan **Belum diterima** (punya fleet, penugasan belum diakui operator sesi ini, `Clock`). Truk yang dijalankan simulator tanpa sesi tidak diberi lencana.
- **Pindah truk**: drag kartu ke kolom lain, muncul dialog konfirmasi (fleet tujuan, rute baru, perkiraan efek ke MF & produksi), lalu "Kirim perintah". Tablet operator langsung dapat perintah.
- **Saran dispatch**: kartu saran di atas papan (contoh: "Pindahkan DT-208 & DT-209 dari EX-02 ke EX-04. Antri EX-02 turun dari 6,8 ke 1,1 mnt per rit. Produksi naik ~99 BCM/jam."). Tombol "Setujui" (kirim perintah ke semua truk terkait) dan "Abaikan". Riwayat saran tersimpan.
- **Aktifkan / nonaktifkan fleet** (contoh: aktifkan EX-05, pilih truk dari kolom tanpa assignment). Fleet aktif tanpa truk boleh dinonaktifkan (tidak ada lagi pengecualian F1). Mengaktifkan fleet yang alat muat atau area muatnya dipakai fleet aktif lain ditolak (409 `FLEET_LOADER_IN_USE`).
- **Setting fleet** (tab di halaman Dispatch, `/dispatch?tab=setting`, kunci `dispatch`): kartu per fleet, 2 per baris di layar sedang dan 3 di layar lebar (aktif dulu: Front loading = excavator + area muat, operator alat muat sesuai crew shift, Dumping point, material, jarak angkut, Hauler = jumlah truk + muatan per rit, produksi shift live dari KPI worker, MF rencana, status) dan tombol "Fleet baru". Editor = dialog besar di tengah (form kiri, peta rute + angka perencanaan kanan): nama (unik), alat muat (fleet baru: excavator yang dipakai fleet aktif lain atau tanpa area muat tidak bisa dipilih, dengan alasan; fleet yang sudah ada terkunci ke alat muatnya, baca saja), titik muat ikut area muat excavator (baca saja), material (default material area muat; kalau diganti, material area muat ikut diganti), titik buang (geofence dumping yang materialnya cocok; yang belum terhubung ke jalan abu-abu), rute otomatis lewat graf jalan dengan pratinjau peta, truk (dua daftar: kiri "Hauler tersedia", kanan "Di fleet ini", klik baris untuk memindah; model cocok dengan alat muat dan punya payload material; truk dari fleet lain ditandai "pindah dari"), dan angka perencanaan baca saja (waktu muat, cycle time, MF, produktivitas, per shift, ritase per truk, fuel ratio). Kode fleet `F{n}` otomatis. Rute dan kalibrasi dihitung ulang cuma kalau alat muat, titik muat, atau titik buang berubah. Ubah rute fleet aktif bertruk minta konfirmasi lalu tiap truk mendapat perintah `assign_fleet` penyegaran ("Penugasan diperbarui"). Hapus cuma untuk fleet buatan yang nonaktif dan belum punya riwayat. Truk dipindah lewat perintah `assign_fleet` biasa setelah simpan.
- **Cari pengganti** (dump truck breakdown): tombol di kartu papan Breakdown, kartu truk breakdown di papan Dispatch, dan detail alert breakdown. Panel samping: konteks MF fleet tanpa truk rusak ("Fleet EX-02 masih cukup truk tanpa DT-204, MF 1,20. Pengganti tidak wajib."), kandidat "Truk standby" lalu "Dari fleet lain" (urut MF fleet asal tertinggi, dampak "F1 MF 0,94 jadi 0,80" + tanda kalau fleet asal jadi kurang truk), perkiraan tiba, operator, dan bagian "Tidak bisa dipakai" dengan alasan. Truk yang masih punya perintah `assign_fleet` belum diterima tidak masuk daftar (perintah baru akan membatalkan perintah itu), dicek ulang saat Tugaskan (409 `REPLACE_NOT_ELIGIBLE`). "Tugaskan" mengeluarkan truk rusak dari fleet (assignment `fleet_id` null + `breakdown_id`) dan mengirim perintah `assign_fleet` ke pengganti, sekali jalan (permintaan kedua 409). MF di panel tidak menghitung truk lain yang Breakdown/Maintenance.
- **Cari pengganti excavator** (excavator breakdown yang memuat fleet aktif): pintu masuk sama, plus kotak di header kolom fleet papan Dispatch. Kandidat "Excavator bebas" lalu "Dari fleet lain" (dampak "Fleet EX-04 berhenti, 4 truk jadi tanpa fleet"), waktu muat baru dan MF fleet sesudahnya; yang tidak bisa memuat semua model truk fleet itu masuk "Tidak bisa dipakai". "Tugaskan": excavator pengganti jadi alat muat fleet (titik muat, titik buang, truk tetap; kalibrasi waktu muat dihitung ulang), fleet asal dinonaktifkan dan truknya dapat perintah ke tanpa fleet, simulator memindah excavator pengganti ke titik muat. Kartu breakdown "Diganti EX-05"; setelah selesai "Kembalikan EX-02 ke Fleet EX-02" memulihkan alat muat dan angka lama (fleet asal tetap nonaktif). 409 `REPLACE_ALREADY`, `REPLACE_RETURN_NOT_READY`, `REPLACE_RETURN_CHANGED`.
- **Unit breakdown di MF**: truk Breakdown/Maintenance tetap di kolom fleetnya dengan penanda ikon + label statusnya ("Breakdown" atau "Maintenance") + "di luar MF" dan tidak dihitung di MF, antri, dan saran dispatch (catatan "MF tanpa DT-204 (breakdown)" di papan dan panel Armada). Excavator Breakdown: MF fleet 0 ("Alat muat breakdown") dan fleet itu tidak ikut saran.
- **Perintah lain per unit**: standby (pilih alasan), lanjut kerja, ke workshop, isi BBM, ke titik tertentu (pilih di peta).
- **Status perintah**: terkirim, diterima operator, selesai. Perintah yang belum diterima > 60 detik ditandai.
- Kriteria: dari drag kartu sampai tablet menampilkan perintah < 2 detik. Setelah diterima, unit di simulator benar-benar pindah rute dan ritase berikutnya tercatat di fleet baru.

### A5. Site Monitoring + Site Editor [S]

- `/site` Site Monitoring (kunci `geofences`): baca saja. Daftar geofence per tipe, daftar rute, panel info fitur yang diklik, legenda 4 fungsi (Front merah, Processor ungu, Destination kuning, Waypoint jalan biru). Tombol "Buka Site Editor" cuma untuk yang punya `site_editor`. `/geofences` lama dialihkan ke `/site`.
- `/site/editor` Site Editor (kunci `site_editor`, default dispatcher + admin): semua edit di bawah ini.

- Daftar geofence per tipe + toggle aktif. Gambar polygon/lingkaran baru di peta, edit titik, seret bagian dalam polygon untuk menggeser seluruh area, seret pegangan di sudut kotak putus-putus untuk mengubah ukuran dari titik tengah (pegangan 15% di luar kotak, jadi titik sudut persegi tetap bisa digeser sendiri), set tipe, nama, batas speed, material, excavator terkait.
- Geofence bawaan peta cuma bisa dinonaktifkan. Geofence buatan editor bisa dihapus selama belum punya riwayat.
- Area front/disposal yang dipakai fleet aktif: tipe, excavator, dan status aktif tidak bisa diubah di editor (ditolak dengan petunjuk ke Setting fleet); bentuk dan nama tetap boleh.
- Area front dan Processor otomatis disambung ke simpul jalan terdekat saat disimpan (`fillGeofenceNode`: simpul di dalam polygon atau paling jauh 20 m dari tepinya). Form menampilkan "Terhubung ke jalan di {simpul}" atau "Belum terhubung ke jalan. Perluas area sampai mencakup simpul jalan tempat truk berhenti." Processor yang belum terhubung tidak bisa dipilih jadi titik buang di Setting fleet.
- Rute: pilih titik asal & tujuan di jaringan jalan, sistem cari rute tercepat, bisa tambah waypoint (hanya titik jaringan jalan). Simpan, lalu kirim ke unit/fleet: tiap unit dapat perintah `follow_route`, jalan lewat rute, lalu standby di tujuan sampai Lanjut kerja. Setelah operator menekan Terima, tablet menampilkan garis rute itu dan tujuannya (menggantikan rute fleet) sampai ada perintah lain yang diterima atau sudah lewat 12 jam. Rute yang sudah dikirim tidak bisa dihapus.
- Kriteria: geofence baru langsung dipakai worker (ritase/overspeed/zona) tanpa restart.
- **Kotak destination (S2)**: tiap area front dan Processor punya kotak kuning "Destination <nama area>" di jalan masuk (grup "Destination" di daftar, isi 18%, garis 1,5 px). Dibuat otomatis dari jalan yang memotong batas area (migration, seed, dan saat area kerja baru disimpan). Pilih area kerja = kotaknya ikut tersorot. Form area kerja: "Buat ulang dari jalan masuk" (konfirmasi kalau kotak sudah ada), atau "Belum punya kotak destination" + "Gambar kotak destination". Form kotak: tipe terkunci, baris "Area kerja: <nama>", tanpa material, excavator, batas speed, dan tombol Hapus; bentuk boleh diubah. Simpan kotak: bagian yang menimpa area kerjanya dipotong, ditolak kalau lebih dari 30 m dari area atau menimpa area kerja lain. Area kerja baru tanpa jalan memotong: toast peringatan "Gambar kotak destination manual". Label tipe `dumping` sekarang "Processor".
- **Jejak mesin (S3)**: toolbar kanan atas peta Site Editor: "Jejak" (Mati / 1 jam / 8 jam / 24 jam), pilihan fleet ("Semua fleet" atau satu fleet), tombol "Muat ulang". Garis abu terang (casing gelap) di bawah geofence menunjukkan jalur yang benar-benar dilewati dump truck; makin sering dilewati makin tebal dan pekat (legenda "tipis = jarang dilewati, tebal = sering"). Tidak live: data disimpan 5 menit, tekan Muat ulang untuk yang terbaru. Ada pesan memuat, kosong ("Belum ada jejak di jendela ini"), dan gagal (+ Coba lagi). Tidak ada di `/site`. Kriteria: 24 jam semua hauler tampil < 2 s.
- **Jalan custom (S4)**: tab "Jalan" (urutan tab: Geofence, Jalan, Rambu & STA, Rute). Daftar ruas per jalan (kode + ID ruas, panjang, "editor", "nonaktif") dengan toggle aktif. "Jalan baru": klik titik di peta, klik dua kali atau Enter untuk selesai, Esc batal. Ujung jalan **menempel** (radius 25 m, cincin pratinjau di kursor): simpul yang ada menang, lalu tengah ruas aktif (ruas itu **dipecah**: potongan awal tetap ID lama, potongan akhir ID baru `E-001`, kode jalan sama, rute yang lewat ditulis ulang), selain itu jadi simpul ujung baru. Isian: Kode jalan (saran `JC-01`, `JC-02`, ...; kode yang sudah dipakai ditolak), Nama jalan, Jenis (Haul, Rim, Ramp, Ramp disposal, Akses; default Akses), Batas speed, Lebar, Dua arah. Satu gambar = satu ruas, minimal 20 m. Toast "{kode} disimpan, langsung dipakai worker dan simulator" (+ "Ruas {id} dipecah di titik sambungan"). Geometri tidak bisa diubah (hapus lalu gambar ulang). Ruas yang dipakai fleet aktif tidak bisa dinonaktifkan atau dijadikan satu arah (409, arahkan ke Setting fleet), begitu juga ruas yang jadi satu-satunya jalan ke simpul site atau area aktif (409 "Buat jalan pengganti dulu", jaringan site berbentuk pohon); Demo reset mengaktifkan lagi semua jalan site; "Hapus jalan" cuma untuk jalan editor yang belum pernah dipakai rute; jalan bawaan site cuma bisa dinonaktifkan. Ruas nonaktif digambar putus abu-abu di editor dan hilang dari peta lain; perintah rute yang lewat ruas nonaktif ditolak. Ruas baru langsung bisa dipakai Setting fleet, rute custom, worker, dan truk simulasi.
- **STA (S4)**: chainage per jalan utuh (kode jalan, mis. HR-01) dari titik nolnya (HR-01: ROM), menembus simpang, tidak disimpan. Titik biru + label `STA 0+050` searah jalan di luar tepi jalan: kelipatan 100 m mulai zoom 15,5, tiap 50 m mulai zoom 17. Tidak bergeser saat ruas dipecah atau dinonaktifkan. Tab "Rambu & STA": daftar STA manual, "Tambah STA" lalu klik di jalan (tempel ke ruas aktif terdekat <= 30 m, label default = STA di posisi itu, bisa diganti), hapus. STA manual tampil mulai zoom 15. Tombol "STA tampil" di atas legenda menyembunyikan/menampilkan STA (juga di `/site`); Peta Live punya layer "STA jalan (zoom dekat)".
- **Rambu (S5)**: tab "Rambu & STA", "Tambah rambu" lalu klik di jalan (tempel ke ruas aktif <= 30 m, ID `RS-0001`). 10 jenis: Batas speed, Tanjakan, Turunan, Tikungan tajam, Simpang, Stop, Area kerja alat, Debu / jarak pandang, Larangan menyalip, Teks bebas. Isian: Jenis rambu, Batas speed (km/jam, 5 sampai 80, cuma batas speed), Teks (wajib untuk teks bebas), Arah ("Dua arah" default, "Searah ruas ({dari} ke {ke})", "Berlawanan"). Daftar per kode jalan di atas STA manual, klik rambu di daftar atau di peta untuk ubah atau "Hapus rambu". Toast "{ID} disimpan, langsung dipakai worker dan tablet". Rambu batas speed jadi batas resmi ruas itu dari titiknya sampai ujung ruas searah rambu (overspeed worker, angka batas di tablet, truk simulasi), lihat `docs/03-domain-mining.md` bagian batas overspeed; rambu otomatis ruas itu disembunyikan. Rambu tampil di Site Monitoring, Site Editor, Peta Live (layer "Rambu jalan (zoom dekat)"), dan peta tablet mulai zoom 14,5; tombol "Rambu tampil" di sebelah "STA tampil". Role tanpa `site_editor` cuma lihat (info jenis, batas, teks, arah, jalan, sumber).
- **Notifikasi rambu di tablet (S5)**: sekitar 200 m sebelum rambu yang ada di rute unit searah perjalanan, tablet menampilkan toast kuning "Rambu 190 m: Tikungan tajam" (teks bebas: isi teksnya; batas speed: "Batas 20 km/jam dalam 190 m") dengan nada pendek. Sekali per rambu per trip (muat/kosong berganti = trip baru), tidak ada toast kalau unit lebih dari 100 m dari garis rutenya.
- **Pemandu arah tablet (S6)**: truk di rute fleetnya (haul saat bermuatan, kembali saat kosong) atau unit dengan perintah ikuti rute melihat kartu "Arahan" di kiri atas peta: panah, jarak ke manuver berikutnya, dan aksinya ("Belok kiri ke HR-02", "Tiba di Area Front EX-01"). Belokan dihitung server dari graf jalan (simpang = simpul dengan >= 3 ruas aktif; lurus di jalan yang sama bukan langkah). Suara (Web Speech, bahasa aktif ID/EN) sekali per manuver per trip: "300 meter lagi belok kiri ke HR-02" (dilewati kalau pertama terlihat < 120 m), "100 meter lagi ...", "Belok kiri sekarang". Tombol suara di kartu (bisu disimpan per perangkat). Perangkat tanpa suara bahasa itu: nada rambu + pemberitahuan sekali "Suara arahan tidak tersedia di perangkat ini". Lebih dari 40 m dari garis rute selama 10 detik sambil jalan: kartu "Di luar rute", pengumuman berhenti, tanpa reroute; unit diam di luar garis (titik muat, parkir): kartu disembunyikan. Suara dibuka tap login tablet; setelah halaman tablet dimuat ulang, tap pertama di mana saja membuka lagi semua bunyi tablet dan pengumuman yang jatuh tempo menyusul dengan jarak terbaru. Dua simpang berdekatan: yang terdekat diumumkan dulu, berikutnya di update posisi sesudahnya. Selesai: perjalanan haul penuh di data site memberi 300/100/sekarang tepat sekali per simpang yang >= 300 m dari awal rute, simpang yang lebih dekat cuma 100 m dan/atau sekarang, tanpa pengumuman ganda (tes `perjalanan haul penuh` di `packages/domain/src/graph.test.ts`).
- **Import DXF (S5)**: tombol "Import DXF" di tab Rambu & STA (Site Editor saja). Pilih file `.dxf` (maks 5 MB) dan sistem koordinat (default UTM 50S EPSG:32750), "Pratinjau": blok `INSERT` = calon rambu (jenis ditebak dari nama blok, atau dari import sebelumnya), `POINT` = STA manual, teks terdekat <= 10 m = label / angka batas, garis dilewati. Tabel baris (status Oke, Lebih dari 30 m dari jalan, Blok belum dipetakan, Angka batas tidak ditemukan) + titik pratinjau di peta (biru oke, cincin merah bermasalah). Pemetaan blok bisa diganti per blok atau "Lewati". "Simpan {n} baris" menyimpan baris Oke dalam satu batch (`DXF-yyyyMMddHHmmss`), toast "{n} rambu dan {m} STA diimport (batch ...)". Koordinat jauh dari site: peringatan "Cek sistem koordinat (EPSG)". Contoh file: `data/site/sample-import.dxf` (dibuat `scripts/make-sample-dxf.ts`).
- Kriteria S2: status truk otomatis Queue loading (di kotak kuning front) -> Loading -> Travel load -> Queue dump -> Dumping -> Travel empty, 1 putaran = 1 rit (aturan: 03-domain-mining bagian 4).

### A6. Komunikasi [W]

- Daftar percakapan per unit (badge belum dibaca) + kanal broadcast (semua unit / per fleet), dalam 3 tab: **Terbaru** (chat dan broadcast yang punya pesan, campur, terbaru di atas; default), **Chat** (semua percakapan unit), **Broadcast** (kanal broadcast saja).
- Kirim teks bebas atau template cepat (tabel `quick_message`, diatur di Master Data > Pesan cepat; isi awal dari `quick-messages.json`). Template dengan variabel (`{loader}`, `{lokasi}`) diisi otomatis.
- Pesan operator dari tablet muncul real-time + toast info + bunyi pendek (ikut tombol Aktifkan suara / bisu). Status pesan: terkirim, dibaca.
- Broadcast tampil sebagai banner di semua tablet sasaran.
- Kriteria: percakapan 2 arah lancar tanpa refresh, riwayat tersimpan.

### A7. Alert Center [W]

- Tabel alert dengan filter (tipe, tingkat, status, unit, periode). Default: yang masih terbuka, terbaru di atas.
- Detail alert (drawer): ringkasan, peta mini titik kejadian, data pendukung (contoh overspeed: grafik speed vs batas; breakdown: kategori + foto; BBM: angka isi vs terbakar), timeline aktivitas, tombol aksi: Terima, Tugaskan (mekanik/safety), Tambah catatan, Selesaikan.
- Waktu respon dihitung (dibuat sampai diterima, dibuat sampai selesai).
- Tipe **Fatigue operator** (`fatigue`, ikon `EyeOff`): dashcam mendeteksi operator mengantuk (Kritis, toast tetap + bunyi peringatan) atau tanda lelah (Peringatan). Dibuat worker dari event `dms` telemetri, ke safety + dispatcher.
- Alert breakdown: Terima, Tugaskan, dan Selesaikan di Alert Center dijalankan lewat alur breakdown (`alerts.service` memanggil `breakdowns.update`), jadi papan Breakdown, tablet operator, mekanik simulator, dan status unit ikut maju; sebaliknya aksi di papan Breakdown juga memajukan alert. Kalau breakdown sudah lewat tahap itu, cuma alert yang diperbarui. Selesaikan ditutup worker (asinkron), status alert di respon bisa masih yang lama sesaat.
- Estimasi unit ready (D-13): setelah laporan diterima, kartu papan Breakdown punya tautan "Isi estimasi ready" / "Ubah estimasi". Dialog: jam ready (WITA; jam yang sudah lewat hari ini = besok) atau tombol 30 mnt / 1 / 2 / 4 jam dari sekarang. Setelah diisi, kartu menampilkan "Estimasi ready 14.30 (diubah Rizky)" (atau "besok 06.00") menggantikan "Perkiraan perbaikan 30 sampai 150 mnt" dari kategori. Tersimpan di `breakdown.ready_eta_*`, tercatat di `audit_log`, papan control room lain ikut berubah lewat event `breakdown_updated`. Harus setelah sekarang, maks 7 hari.
- Kriteria: alert breakdown dari tablet muncul di control room < 2 detik dengan lokasi berlabel.

### A7b. Kehadiran [W] (`/attendance`, kunci akses `attendance`)

- Pemilih tanggal (maks hari ini) + Shift Siang/Shift Malam (default shift berjalan, tautan "Shift berjalan" kalau sedang melihat shift lain), label crew otomatis, kotak cari nama/NIK, tombol Export Excel. URL `?date=&shift=&op=`.
- Lima kartu yang bisa diklik untuk menyaring tabel (klik lagi = lepas, chip "Filter: ..." dengan X): Terjadwal, Tepat waktu, Terlambat, Belum/Tidak hadir, Di luar jadwal.
- Tabel terjadwal (Operator + NIK lengket kiri, Unit terjadwal, Unit dipakai + label Pindah unit/Pengganti/Di luar jadwal, Masuk, Status ikon + teks + warna, terlambat "+23 mnt", P2H, HM awal, Pulang, HM akhir, Durasi, Keterangan), lalu bagian "Di luar jadwal". Keterangan: Masih bekerja, Pulang 18.05, Keluar, Ditutup otomatis, Diganti {nama}, Pindah ke {unit}.
- Klik baris atau Enter: laci rincian (semua sesi operator di shift itu, sumber Tablet/Simulasi, jam, HM dan sumber HM akhir, P2H dengan poin X + alasan, Bugar selamat (Fit, Belum, atau jawaban berisiko, cuma sesi tablet), ringkasan ritase/produksi/lama per status, sesi terbuka "sampai sekarang").
- Live: event `operator_changed` memicu muat ulang (paling banyak sekali per detik), plus muat ulang tiap 60 detik supaya Belum hadir jadi Tidak hadir saat shift berganti.
- Excel: sheet Shift Siang dan Shift Malam untuk tanggal itu, baris dan teks sama dengan layar, judul dan nama file ikut bahasa (`laporan-kehadiran-operator-YYYY-MM-DD.xlsx`).
- Default akses: dispatcher, safety, manager, admin, developer (full).
- Kriteria: status sama di layar dan Excel; login/Shift selesai di tablet mengubah baris tanpa muat ulang; tanggal rusak 400 dengan pesan jelas.

### A8. Produksi & Ritase [W]

- Tabel ritase (per unit, operator, excavator, fleet, shift) dengan total, rata-rata cycle time, payload, rit/jam.
- Grafik cycle time bertumpuk per fleet, tren produksi harian 30 hari vs target, produktivitas excavator (BCM/jam).
- Daftar ritase "perlu dicek" (suspect) dengan alasannya.
- Kriteria: angka per unit bisa ditelusuri sampai daftar ritase individunya (klik angka = daftar rit).

### A9. Fuel [W]

- Kartu Fuel consumption: total liter terbakar semua unit di periode; rinciannya di tabel Fuel consumption per unit.
- Per unit: aliran masuk, aliran balik, terbakar, Hour Meter (HM), fuel rate (L/jam) vs standar, fuel idle, deviasi.
- Per fleet: fuel ratio vs target.
- Reconcile Refueling Unit: riwayat isi ulang + hasil rekonsiliasi (isi vs terbakar) dengan tanda kalau selisih > 5%.
- Grafik fuel rate per jam unit terpilih, ranking unit paling boros.
- Penjelasan singkat di halaman: "Data dari flow meter di jalur masuk & balik mesin, tanpa ngebolongin tangki."
- Kriteria: skenario SCN-03 menghasilkan alert dan baris rekonsiliasi merah yang jelas.

### A10. Safety [W]

- Daftar overspeed (unit, operator, lokasi berlabel, speed tertinggi vs batas, durasi, tingkat, status penanganan).
- Peta titik rawan (heatmap/kumpulan titik overspeed periode terpilih).
- Ranking operator berdasarkan skor safety, pelanggaran per 100 jam.
- Detail event: grafik speed vs batas sepanjang event, jejak di peta, snapshot dashcam, tombol "Sudah dibina" (coaching) + catatan.
- Kejadian masuk area terlarang juga tampil di sini.
- Bagian **Fatigue operator**: event dashcam (alert tipe `fatigue`) per periode, kolom waktu, unit, operator, lokasi, tingkat (Tanda lelah / Mengantuk), tindak lanjut = status alert (tautan ke Alert Center).
- Kriteria: tim Safety (login role safety) dapat notif overspeed real-time dan bisa menutup event dengan catatan.

### A11. Breakdown & Maintenance [W]

- Papan breakdown aktif: dilaporkan, diterima, mekanik berangkat, dalam perbaikan, selesai (kolom). Kartu: unit, kategori, lokasi + koordinat lat/lon, durasi berjalan.
- Tugaskan mekanik (pilih tim / LV-02). LV-02 di simulator jalan ke lokasi.
- Kartu dump truck/excavator yang belum selesai punya tombol "Cari pengganti" (lihat A4). Truk yang sudah diganti menampilkan "Diganti {kode}"; setelah selesai, kartu menyarankan "Kembalikan {unit} ke {fleet}" (perintah `assign_fleet` biasa) selama fleet itu aktif.
- Statistik: MTTR, MTBF, PA per unit, kategori kerusakan terbanyak (30 hari).
- Kriteria: skenario SCN-01 bisa dijalankan sampai "selesai" dan durasi BD masuk hitungan PA.

### A12. Playback [S]

- Pilih unit + rentang waktu (maks 24 jam terakhir). Peta menampilkan jejak berwarna sesuai speed (skala sekuensial), penanda kejadian (masuk zona, overspeed, breakdown).
- Timeline dengan scrubber, tombol play x1/x10/x30, grafik speed di bawah peta yang sinkron dengan posisi.
- Kriteria: geser scrubber = posisi unit di peta ikut berubah tanpa lag.

### A13. Kamera [S]

- Grid kamera: 6 CCTV tetap (`data/site/cameras.geojson`) + dashcam unit terpilih.
- Demo: tile kamera pakai video lokal kalau file ada di `apps/web/public/media/cameras/` (Abel isi sendiri, misalnya rekaman asli atau stock footage berlisensi bebas). Kalau tidak ada, tampilkan placeholder rapi (nama kamera, status "Belum tersambung", ikon).
- Label overlay: nama kamera, jam WITA, status live.
- Kriteria: halaman tetap bagus walau tanpa video sama sekali.

### A14. Laporan & Export [W]

- Jenis: Produksi Harian (per shift, per fleet, per material), Ritase per Unit, Fuel & Fuel Ratio, Overspeed, Breakdown & Ketersediaan (PA/MA/UA/EU), Jam Kerja Unit (model waktu).
- Produksi Harian, tabel per fleet: satu tabel per material (OB, Coal), kolom Fleet, Model alat muat, Excavator, Material, Plan per jam (`fleet.calibration.productivity_per_hour` dari Setting fleet), Actual per jam untuk tiap jam shift (siang 06-07 sampai 17-18, malam 18-19 sampai 05-06; ikut shift terakhir di periode, angka = rata-rata jam itu di semua shift kode yang sama, jam yang belum selesai "-"), Produksi, Problem productivity (alasan Standby/Delay terbesar di unit fleet itu + jam). Actual hijau kalau >= plan, merah kalau di bawah (pratinjau dan Excel).
- Pilih periode & filter, pratinjau tabel, lalu **Export Excel** (`exceljs`, format rapi: judul, periode, header tebal, angka dan teks ikut bahasa pengguna) dan **Cetak / Simpan PDF** (halaman cetak tema terang, kop Perspective + nama site).
- Kriteria: file Excel bisa dibuka rapi di Excel/Numbers tanpa kolom berantakan.

### A15. Master Data [S]

- Tabel unit (model, HM, perangkat terpasang: GPS, flow meter, dashcam, tablet), operator (crew, SIMPER + tanda kalau mau habis < 30 hari), geofence, jaringan jalan (nama jalan, batas speed), kode delay, kategori breakdown.
- Edit ringan untuk geofence (batas speed, aktif/nonaktif); unit, operator (termasuk yang nonaktif), kode delay, pesan cepat, dan material pakai CRUD modal (lihat bawah). `sim_profile` operator tidak boleh tampil.
- Kotak cari per tab (saring di browser, sama dengan Kehadiran dan Peta Live). Kotak cari yang sama juga ada di Alert Center (unit, kejadian, lokasi), papan Breakdown (unit, lokasi, operator, mekanik + filter kategori), dan Komunikasi.
- **CRUD lewat modal** (kunci akses `master`, pola sama dengan Material) untuk Unit, Operator, Kode delay, dan tab **Pesan cepat** (tabel `quick_message`, dulu `quick-messages.json`). Isian wajib bertanda * merah, select untuk model/crew/peran/kategori/arah, tanggal untuk SIMPER, PIN tablet 4 sampai 6 angka (wajib saat tambah, kosong saat ubah = PIN lama, disimpan bcrypt). Validasi Zod yang sama di dialog dan server, audit di `audit_log` (`unit_create` dst., PIN tidak ikut dicatat). Hapus: data bawaan site (`data/master/*.json`, dipakai simulator dan skenario demo) ditolak `MASTER_BUILT_IN`; data yang sudah punya riwayat (FK) ditolak `MASTER_IN_USE`; dialog hapus lalu menawarkan tombol Nonaktifkan. Nonaktifkan unit ditolak kalau masih alat muat fleet aktif atau sedang dipakai login tablet; operator ditolak kalau masih login. Kode delay nonaktif hilang dari pilihan tablet, pesan cepat nonaktif hilang dari tablet dan Komunikasi. Unit baru belum disimulasikan (simulator membaca `data/master/units.json`).
- **Tab Material** (setelah Operator, kunci akses `master`): tabel urutan, kode, nama, jenis (Waste/Product), satuan, densitas, warna grafik, status (switch; terkunci dengan gembok + "Dipakai fleet aktif F1" selama dipakai fleet aktif), dipakai di (fleet, geofence, ritase 30 hari). Tombol "Tambah material" membuka dialog: kode (huruf besar otomatis, 2 sampai 10 karakter, tidak bisa diubah setelah disimpan), nama, jenis + satuan (waste wajib BCM, product TON/WMT; terkunci dengan alasan "Sudah ada N ritase" begitu material punya ritase atau target), densitas t/BCM opsional, warna grafik (6 swatch palet token), urutan, payload per model dump truck (koma atau titik desimal; kosong = "Belum diisi"). Hapus cuma kalau belum dipakai sama sekali (dialog konfirmasi); kalau dipakai, tombol hapus diganti "Dipakai di ... Nonaktifkan saja." Setiap simpan: toast "Material disimpan, langsung dipakai", worker dan layar lain memuat ulang daftar.

### A16. Pengaturan [B]

- Aturan: toleransi overspeed, durasi minimum, ambang idle, ambang deviasi fuel, selisih refueling (bagian Fuel), batas offline, target produksi per shift per material. Perubahan langsung dipakai worker.
- Baris target = material aktif dari Master Data urut `sort` (material baru default 0). Kode material yang tidak ada ditolak 400 `MATERIAL_UNKNOWN`.

### A17. Hak akses [S] (khusus developer)

- Role `developer` punya akses penuh (`full_access`), termasuk menu Hak akses dan Jam shift. Menu Hak akses (`/access`, kunci `access`) terkunci untuk developer dan tidak bisa diberikan ke role lain. Admin dapat semua kunci kecuali `access` dan `shifts`.
- Tabel role x menu: baris = menu per grup rail (ikon, label, deskripsi), kolom = role (nama + jumlah pengguna). Kolom menu dan kepala tabel lengket saat digulir. Sel checkbox 32 px, sel terkunci pakai ikon gembok + tooltip. Baris "Halaman awal" berisi pilihan per role (cuma menu yang dicentang).
- Perubahan ditampung dulu: sel berubah diberi titik + latar aksen tipis, bar bawah "{n} perubahan belum disimpan" dengan Batalkan dan Simpan. Simpan membuka dialog ringkasan per role ("Safety: tambah Fuel, hapus Kamera; halaman awal jadi Safety"). Menu halaman awal dicabut: halaman awal pindah otomatis ke menu pertama yang tersisa (lencana "otomatis").
- Validasi klien dan server: tiap role minimal satu menu, halaman awal harus menu yang dicentang, kunci terkunci dan role developer tidak bisa diubah.
- Simpan bentrok (data sudah diubah sejak draft dibuat): server menolak 409, layar menampilkan "Hak akses baru saja diubah {nama}. Muat ulang untuk melihat versi terbaru." dan draft tetap tampil sampai tombol Muat ulang ditekan. Batalkan juga memuat ulang data dari server. Draft role yang setelah dimuat ulang ternyata sudah sama dengan server dibuang otomatis, jadi simpan berikutnya tidak bentrok palsu.
- Pindah halaman lewat link dengan perubahan belum disimpan: dialog "Buang perubahan?". Tombol Back browser tidak dicegat.
- Kaki tabel: "Terakhir diubah {waktu} oleh {nama}" dan Riwayat (20 perubahan terakhir dari `audit_log`).
- Berlaku langsung: pengguna yang sedang masuk mendapat rail baru tanpa muat ulang + toast "Hak akses kamu diperbarui"; halaman yang menunya dicabut langsung dialihkan ke halaman awal dengan toast "Akses ke {menu} sudah dicabut".
- Kriteria: e2e `e2e/access.spec.ts` (beri lalu cabut Fuel untuk Safety, bentrok dua tab, validasi, 1024 px, bahasa Inggris, riwayat).

### A18. Jam shift [S] (khusus developer)

Rancangan: `docs/superpowers/specs/2026-11-07-jam-shift-design.md`. Aturan jadwal: `docs/03-domain-mining.md` bagian 2.

- Menu "Jam shift" (`/shifts`, kunci `shifts`, grup Sistem). Default cuma developer; admin dan role lain tidak melihat menu, API `/api/shifts*` membalas 403.
- Bagian "Jadwal sekarang": kartu Shift Siang dan Shift Malam (jam mulai sampai selesai, panjang, ISHOMA sampai selesai jendela, `2 grup x 60 mnt`) + garis waktu 24 jam berwarna token `--shift-ds`/`--shift-ns`, tiap segmen berlabel.
- Bagian "Ubah jadwal": 4 input jam (Mulai Shift Siang, Mulai Shift Malam, Mulai ISHOMA Shift Siang, Mulai ISHOMA Shift Malam). Bisa diketik (`7`, `730`, `7.30` jadi `07:30` saat keluar input) atau dipilih dari daftar tiap 15 menit. Pratinjau dihitung server (`POST /api/shifts/preview`, debounce 300 ms) supaya sama persis dengan yang disimpan: strip "Jadwal sekarang" vs "Setelah diubah" dengan shift transisi diberi garis aksen + "Transisi 13 jam", plus tiga kalimat ("Berlaku mulai Shift Malam Sabtu 7 Nov 18.00." dst).
- Error validasi tampil di bawah input yang salah (`aria-invalid` + `aria-describedby`), tombol Simpan terkunci selama ada error atau pratinjau belum siap. Form sama dengan jadwal berlaku: tidak ada pratinjau, cuma petunjuk.
- Simpan membuka dialog berisi kalimat yang sama + "Target produksi tetap per shift. Data lama tidak berubah." Shift sudah berganti sejak pratinjau dibuat: server menolak 409 `SHIFT_PLAN_STALE`, layar menampilkan toast dan menghitung ulang pratinjau.
- Perubahan terjadwal tampil di kartu "Terjadwal" dengan tombol "Batalkan perubahan" (dialog konfirmasi). Menyimpan lagi menggantikan yang terjadwal. Setelah shift transisi mulai, kartunya jadi "Shift transisi berjalan" tanpa tombol batal.
- Riwayat: tabel semua versi (Berlaku mulai, Shift Siang, Shift Malam, ISHOMA, Oleh, Kapan, Status ikon + label: Berlaku, Shift transisi berjalan, Terjadwal, Lama, Dibatalkan).
- Berlaku tanpa restart: web, browser (bar atas), worker, simulator, dan laporan memakai jadwal yang sama begitu disimpan.
- Kriteria: unit test domain (`shift-schedule.test.ts`, `shift-plan.test.ts`), tes API (`shifts.service.test.ts`), tes worker/simulator, e2e `e2e/shifts.spec.ts` (developer di zona WIB: jam tetap WITA, error kelipatan 15 menit, pratinjau 13 jam, simpan, Terjadwal, batal; dispatcher dan admin 403). Screenshot 1280 px.

---

## B. Tablet Operator (on-board display)

Target layar: tablet 10 inci landscape (1280 x 800), plus HP posisi berdiri (dicek di iPhone 14, 15, 15 Pro, 15 Pro Max: lebar 390 sampai 430 px). Harus bisa dipakai pakai sarung tangan dan dibaca sekilas (< 1 detik).

### B1. Pasang unit & login operator [W]

- Pertama kali: pilih unit (daftar unit, demo bebas pilih), tersimpan di perangkat.
- Login: pilih nama dari roster crew yang sedang shift + PIN (demo 1234). Tombol besar, satu nama satu baris selebar kolom. PIN salah menampilkan "PIN salah. Coba lagi, atau hubungi pengawas kalau lupa PIN." dan tidak pernah mengunci login. Mulai 60 menit sebelum shift berikutnya (`EARLY_LOGIN_MIN`) roster menampilkan dua crew, dan sesi dihitung ke shift yang crew-nya cocok dengan operator (shift sekarang atau shift berikutnya). Login menutup sesi terbuka milik operator itu dan milik unit itu dengan alasan `replaced` (ringkasan sesi lama dihitung). Kalau operator pindah dari unit lain, unit lama ditahan: Standby S07 "Tidak ada operator", tanpa operator, simulator tidak mengambil alih (sesi simulasi di unit lain cuma ditutup, unitnya tetap dijalankan simulator). Di bawah roster + cadangan ada kotak cari **"Operator lain crew ini"** (operator crew yang sedang shift yang terjadwal di unit aktif lain, cuma role operator tanpa cadangan, di jendela 60 menit login awal dua crew sekaligus; cari nama saja karena daftar ini dipanggil sebelum login dan tidak memuat NIK), untuk operator yang dipindah unit; hasilnya "Terjadwal di {unit}", panel PIN menulis nama yang dipilih. Di Kehadiran operator ini berlabel Pindah unit. Unit yang baru dipegang jadi **Standby S04 "Ganti shift & P2H"** dan truk diam selama operator mengisi P2H (kecuali sedang breakdown).
- P2H [S]: formulir P2H site 2 bagian, A pemeriksaan di luar kabin (24 poin, mesin mati) dan B di dalam kabin (15 poin, mesin menyala), daftar di `apps/web/src/lib/p2h.ts`. Tiap poin dijawab centang (aman) atau X (tidak aman); poin X wajib diberi alasan (maks 200 karakter, disimpan di `p2h.reasons`). "Semua aman" / "Sisanya aman" cuma mengisi poin yang belum dijawab. Lalu isi **horse meter awal (jam)** dari HM meter unit, baru "Kirim P2H". P2H lolos = siap: **Standby S06 "Menunggu perintah"**, lalu form **Bugar selamat** (D-1, "Selamat datang, nama"; Ya/Tidak: tidur 6 jam atau lebih, sedang minum obat, sedang ada permasalahan, siap bekerja, plus centang "Saya menjawab dengan jujur", semua wajib; pertanyaan di `apps/web/src/lib/fit-check.ts`, disimpan per sesi di `fit_check`). Jawaban berisiko (tidur Tidak, obat Ya, masalah Ya, siap Tidak) tidak mengunci tablet: control room dapat alert peringatan "DT-103: operator belum fit (tidur kurang dari 6 jam)" dan jawabannya tampil di laci Kehadiran (keputusan sementara, questions.md). Setelah itu layar utama membuka kartu Arahan penugasan (B2) dan kerja baru dimulai dari tombol Mulai kerja di kartu itu. Format HM satu standar di semua bahasa: tanpa pemisah ribuan, desimal koma, maks 1 angka di belakang koma (`12345,6`); titik yang diketik otomatis jadi koma. Kalau ada poin X, unit **tidak boleh mulai kerja**: tombol jadi "Kirim P2H dan lapor breakdown", P2H tetap tersimpan, server membuat breakdown kategori B09 Lainnya dengan keterangan "P2H tidak lolos (n poin): poin (alasan); ..." lewat jalur yang sama dengan Lapor breakdown (status unit Breakdown, alert ke control room, unit tampil rusak di papan dispatch, dispatcher memindah truk pengganti sendiri). Kalau unit sudah punya breakdown terbuka, tidak dibuat yang baru: rincian P2H ditambahkan ke keterangan breakdown itu dan status Breakdown ditegaskan ulang (`breakdowns.ensureForUnit`). Selama breakdown terbuka, worker mengabaikan perubahan status lain (`status_set`), jadi status cuma lepas dari Breakdown setelah control room menyelesaikan breakdown. Tablet langsung membuka lembar status breakdown (dua kolom di tablet: ringkasan kategori, lokasi, jam lapor, mekanik, rincian poin P2H yang X, tombol Chat dispatcher; kanan progres penanganan 5 tahap; HP bertumpuk); unit baru bisa kerja setelah control room menyelesaikan breakdown. Bar bawah P2H: yang masih kurang ditulis di baris atas tombol, teks tombol pendek dan boleh turun baris di HP. HM awal tidak boleh lebih kecil dari HM terakhir unit (sesi sebelumnya): HM terakhir tampil di kotak besar di samping input (dua kotak sama tinggi), input HM awal terisi otomatis dengan HM terakhir unit (operator tinggal ganti kalau HM meter beda; tap input memilih semua angka), dan kalau angka yang diketik lebih kecil, input langsung merah + peringatan (live, tanpa menunggu kirim) dan tombol terkunci; kalau benar, tampil "Naik n jam dari HM terakhir". Judul bagian A, B, dan HM awal diberi bintang merah (wajib). HM awal disimpan ke `operator_session.hm_login` dan ke `p2h.hm`. Tidak ada HM sensor: `hm_login` kosong saat login dan cuma terisi dari P2H. HM awal ini juga jadi HM akhir sesi sebelumnya di unit itu kalau sesi tersebut ditutup tanpa HM akhir (`replaced` atau `timeout`, sumber `next_operator`), dan alert "HM akhir belum diisi" untuk sesi itu selesai otomatis. Batas bawah HM awal = HM terbesar dari sesi lain unit itu. Halaman dimuat ulang sebelum P2H selesai: tablet balik ke layar P2H (P2H sudah tapi bugar selamat belum: balik ke form bugar selamat).
- Kriteria: login tercatat di `operator_session`, nama operator langsung muncul di control room.

### B2. Layar utama [W]

- **Peta navigasi (kiri ~65%)**: mode ikut arah (course-up) default, bisa north-up. Posisi unit di tengah agak ke bawah, garis rute tugas sekarang menonjol, titik tujuan, unit lain di sekitar (abu-abu), zona speed & area terlarang. **Pencet unit lain** (12 Nov): ikonnya jadi berwarna status, kamera meluncur halus (0,9 detik, posisi dan arah putar bareng, digambar tiap frame layar) lalu ikut unit itu, dan kartu info muncul di bawah peta (kode, fleet, status + alasan, aktivitas, speed/batas, muatan, lokasi, jarak dari saya; tanpa nama operator) dengan tombol **Kembali ke unit saya**. Kiri atas peta: kartu **Arahan** pemandu arah (S6: panah, jarak, aksi, tombol suara; lihat Site Editor "Pemandu arah tablet"), tombol Ikut arah / Utara di atas di bawahnya.
- **Kartu Arahan penugasan** (tampil saat unit Standby S04/S06 dan tidak ada perintah yang harus diakui): kartu di panel kanan, di tempat yang sama dengan Penugasan aktif, di atas tombol Shift selesai (HP: di bawah peta setelah Ritase/Status); peta tidak tertutup. Selama kartu tampil blok speed dan Menuju disembunyikan (unit ditahan diam, tujuan sama dengan isi kartu) supaya kartu dan tombolnya muat di 1280 x 800 tanpa gulir. Setelah Mulai kerja kartu yang sama jadi **Penugasan aktif** (kartu bergaris tepi, tanpa baris Dari dan tanpa tombol; HP menyembunyikan Material dan Target). Isi per jenis unit: dump truck = fleet, alat muat (kode + nama operatornya kalau ada sesi), titik muat, titik buang, material, target rit per shift, dari siapa + jam ("Penugasan awal shift" kalau dari seed); excavator = fleet, titik muat/buang, material, jumlah + kode truk, target produksi shift; unit support = tugas tetap dari `unit.role` ("Perawatan jalan", "Dozing disposal timur/barat", "Penyiraman debu", "Isi BBM lapangan"); tanpa penugasan (atau fleet alat muat belum aktif) = "Menunggu arahan dispatcher" tanpa tombol Mulai kerja. Baris "Unit tetap diam sampai Mulai kerja ditekan." Tombol utama **Mulai kerja** (`POST /api/tablet/start-work`, dikunci selama request, kartu langsung mengecil) dan **Lapor kendala** (membuka lembar Laporan Event).
- **Panel kanan**: rambu batas speed (lingkaran merah seperti rambu jalan), speed sekarang besar, kartu tujuan ("Menuju: Dumping Barat 1", jarak, perkiraan waktu; cuma tampil kalau ada tujuan, jadi alat muat dan unit support tidak melihat "Menunggu perintah" palsu), counter ritase shift (aktual / target) berdampingan dengan status sekarang dan alasannya ("Standby: Menunggu perintah"), lalu satu bagian berisi "Penugasan aktif" setelah Mulai kerja (fleet/tugas, lalu Alat muat, Titik muat, Titik buang, Material, Target masing-masing dengan label + ikon) dan tombol kuning **Shift selesai**. Mulai kerja hijau, Lapor kendala kuning.
- Penugasan berubah (Terima pindah fleet, fleet alat muat diaktifkan, penugasan dicabut): kartu/panel ambil ulang isinya dan muncul toast Penugasan ("Penugasan baru: Fleet EX-02" atau "Penugasan selesai. Tunggu arahan dispatcher.").
- **Bar bawah**: dua tombol, **Laporan Event** (merah, besar; saat breakdown terbuka jadi "Status breakdown"; chip "Sekarang: <status>" dihapus 12 Nov, status cukup di panel kanan) dan Chat (badge pesan baru). Dulu tiga tombol (Problem productivity, Lapor breakdown, Chat), digabung 11 Nov (docs/14 T-1).
- **Penanda muatan** (truk, docs/14 T-7): blok Menuju sekaligus penanda besar BERMUATAN (latar kuning, ikon kotak terisi) atau KOSONG (latar abu, ikon garis putus-putus) dengan tujuan "Menuju <area>" dan jarak/ETA sebaris; sumbernya `ld` dari worker (geofence muat/buang).
- Kriteria: semua teks penting terbaca dari jarak 60 cm, target sentuh minimal 64 px.

### B3. Status & alasan [W]

- **Laporan Event** (lembar dari tombol merah, docs/14 T-1..T-3; satu kolom lagi sejak 12 Nov, alasan 4 per baris di tablet mendatar, 2 di layar sedang, 1 di HP): "Status sekarang", Lanjut operasi, kotak cari (semua kata harus cocok dengan kode, nama, label Idle seperti F2/D3, atau nama grup; hasil cari satu daftar dengan jenisnya, kosong = saran tulis di Breakdown), lalu Standby (Hujan S01, Demo S11, Istirahat S12, Sholat S13, Standby due to Ready S14), Delay (Isi BBM, Perbaikan jalan, Menunggu dozer di disposal, Cek unit ringan), dan **Idle** (pilih Front, Road, atau Disposal, lalu masalahnya: Front F1 sampai F9, Road R1 sampai R5, Disposal D1 sampai D6), lalu paling bawah kotak **Breakdown** (tulis kerusakannya, 3 sampai 500 karakter, tanpa pilih kategori, lokasi otomatis; tersimpan sebagai B09 Lainnya, kategori asli dipilih mekanik/dispatcher di papan Breakdown). Urutan tiap bagian: kode yang **disematkan** dulu (`delay_code.pinned`, diatur di Master Data > Kode delay, kolom "Paling atas di tablet"; bawaan S01 Hujan), lalu paling sering dipakai unit itu 7 hari terakhir (jumlah baris `unit_state_log`), lalu kode. Idle disimpan sebagai status `delay` dengan kode `F01..F09`, `R01..R05`, `P01..P06` (di layar D1 dst). Istirahat dan Sholat tidak masuk grafik standby per alasan, sama seperti ISHOMA. Tombol status yang sedang berlaku ditandai cincin + centang (`aria-pressed`), termasuk grup Idle.
- Status langsung tercermin di control room dan dicatat di `unit_state_log` dengan `source = tablet`.
- "Lanjut operasi" dari status apa pun sama dengan Mulai kerja (syarat P2H terkirim, tanpa breakdown terbuka, ada penugasan; penugasan dicatat diterima), jadi Delay lalu Operasi tidak melewati P2H. Saat sudah Operasi tidak mengubah apa pun. P2H cuma sekali per sesi (kirim ulang 409).

### B4. Lapor breakdown [W] (pengganti WhatsApp)

- Dari lembar Laporan Event: tulis kerusakannya di kotak Breakdown, Kirim laporan breakdown. Tanpa pilih kategori (keputusan 11 Nov): tersimpan sebagai B09 Lainnya dengan tulisan operator; mekanik/dispatcher memilih kategori asli di papan Breakdown (pilihan Kategori di kartu, ditandai "Belum dikategorikan" selama masih B09; bisa dikoreksi juga setelah selesai), jadi pareto per kategori tetap jalan. Foto dan catatan suara [B] belum ada.
- Lokasi GPS & label KM otomatis terlampir, juga **HM saat lapor** dari telemetri (`breakdown.hm_at_report`).
- Setelah kirim: lembar "Status breakdown" yang update sendiri. Dua kolom di tablet (kiri ringkasan: kategori, lokasi, jam lapor, mekanik, rincian P2H kalau ada, tombol Chat dispatcher; kanan progres 5 tahap: Terkirim, Diterima control room, Mekanik berangkat, Dalam perbaikan, Selesai, dengan penanda "Tahap sekarang"), bertumpuk di HP.
- **HM breakdown otomatis** (T-6): worker menghitung detik mesin hidup selama breakdown terbuka (`engine_seconds`, mekanik menyalakan mesin untuk tes; simulator menyalakan mesin 4 menit tiap 12 menit setelah 8 menit bongkar sejak mekanik tiba) dan HM saat selesai (`hm_at_resolve`). Tampil di kartu papan Breakdown (HM lapor, Mesin hidup saat breakdown) dan Riwayat unit.
- **Perbaikan selesai** (T-5): sesi tablet unit itu ditutup (`end_reason = 'repaired'`, HM akhir kosong lalu diisi HM awal login berikutnya), tablet menampilkan layar "Perbaikan <unit> selesai" dengan 3 langkah (login, P2H lagi, Mulai kerja) dan tombol Login lagi. Unit Standby S14 "Standby due to Ready" (tanpa operator) sampai operator login; login = S04, P2H lolos = S06, lalu Mulai kerja. Kehadiran menulis "Keluar setelah perbaikan <jam>".
- Kriteria: laporan muncul sebagai pop-up di control room < 2 detik.

### B5. Chat [W]

- Saat unit jalan (> 5 km/jam): cuma tombol pesan cepat besar, keyboard diblokir dengan penjelasan "Ketik pesan saat unit berhenti". Saat diam, kotak Tulis pesan (textarea, Enter kirim, Shift+Enter baris baru) mengisi sisa tinggi kolom kanan di bawah pesan cepat (pesan cepat maksimal setengah kolom, digulir), tombol Kirim di bawahnya; HP tetap sebaris.
- Saat berhenti: bisa ketik bebas.
- Broadcast tampil sebagai banner di atas layar sampai ditekan "Mengerti".

### B6. Perintah dari control room [W]

- Kartu perintah muncul dengan bunyi (contoh: "Setelah dumping, pindah ke EX-04. Rute baru sudah di peta."). Tombol "Terima". Rute di peta berganti setelah diterima. Selama kartu perintah tampil, kartu Arahan penugasan disembunyikan.
- Status saat Terima: pindah fleet (ke fleet), ikuti rute, ke titik, lanjut kerja = Operasi; standby = Standby dengan kode perintah (default S06); pindah ke tanpa fleet, ke workshop, isi BBM tidak mengubah status. Ke titik dan ikuti rute selesai saat unit tiba (30 m, <= 5 km/jam), lalu unit Standby S06. Terima pindah fleet memunculkan toast "Penugasan baru".
- Kriteria: status "diterima" langsung terlihat di papan dispatch.

### B7. Peringatan [W]

- Overspeed: bingkai layar merah + angka speed berkedip pelan + bunyi bip sampai speed turun.
- Masuk area terlarang: toast Zona (ikon `TriangleAlert`, garis merah) dengan nama zona. Zona speed baru: toast Zona dengan nama zona + batasnya.
- Masuk area front/Processor: toast berjudul "Area front: {nama}" atau "Processor: {nama}" (kotak destination tidak memunculkan toast).

### B8. Mode siang/malam [S]

- Shift siang: tema terang kontras tinggi (lebih terbaca kena matahari). Shift malam: tema gelap redup. Bisa dipaksa manual.

### B9. Mode tanpa sinyal [B]

- Kalau koneksi putus: banner "Offline, data disimpan di tablet", antrian aksi dikirim ulang saat online.

### B10. Shift selesai + HM akhir [W]

- Tombol kuning "Shift selesai" (ikon + teks, ukuran sentuh): tablet di panel kanan satu bagian dengan Penugasan aktif, HP (393 px) di bar atas. Satu-satunya jalan keluar operator: Menu > Keluar sudah dihapus.
- Lewat jam selesai shift milik sesi: tombol tetap kuning dengan baris kedua "Lewat n mnt", plus pita merah tipis di bar atas. Operator tetap bisa kerja. 15 menit sebelum jam selesai muncul toast pengingat (sekali per sesi).
- Tekan tombol (atau tombol Shift selesai di modal toast pengingat): modal konfirmasi "Selesaikan shift sekarang?" dengan Batal dan "Ya, isi HM akhir". Ya: lembar layar penuh. Ringkasan baca saja (operator, unit, shift, jam mulai, durasi kerja, HM awal, ritase, produksi, lama per status), input **HM akhir** wajib (kosong, format sama dengan HM awal), kotak HM awal di sampingnya. Tombol **Pakai HM terakhir** (juga di HM awal P2H) mengisi input dengan HM unit dari telemetri (`live.hm`; kalau tertinggal dari HM patokan, dipakai HM patokan), operator tetap bisa mengubah dan cek di bawah tetap berlaku; HM telemetri belum ada = tombol mati dengan alasan singkat. HM akhir di bawah HM awal: input merah dan tombol terkunci. Selisih HM lebih besar dari jam kerja + 1: peringatan kuning dan operator harus menekan konfirmasi kedua (server menolak tanpa `confirmLargeGap`). Tanpa HM awal (P2H belum), batas bawah memakai HM terakhir unit dan cek selisih besar tidak jalan.
- Pesan HM di bawah batas: kalau sesi punya HM awal, "lebih kecil dari HM awal"; kalau belum (batas bawah = HM terakhir unit), "lebih kecil dari HM terakhir unit" (server dan layar sama).
- Sukses: layar "Shift selesai" berisi ringkasan final ("Unit X sekarang Standby", atau "tetap Breakdown sampai diperbaiki" kalau unit sedang breakdown), lalu tablet kembali ke layar login unit itu. Sesi ditutup dengan `end_reason shift_end`, ringkasan dibekukan di `operator_session.summary`, unit Standby S07 (kecuali breakdown), simulator menahan unit. Operator dilepas dari unit lebih dulu (event `operator_session` hold), baru status Standby S07, supaya masa parkir tidak tercatat atas nama operator itu. Control room dapat toast info "DT-103 shift selesai, Edi Wahyono" (UI event `shift_ended`).
- Operator lupa menekan Shift selesai: sesi ditutup saat operator berikutnya login di unit itu (`replaced`, HM akhir dari HM awal P2H operator berikutnya). Kalau tidak ada yang login: sesi ditutup otomatis (`timeout`) setelah jam selesai shift + 2 jam DAN tablet tidak aktif 30 menit (jam dinding), unit ditahan Standby S07, dan dispatcher dapat alert "HM akhir {unit} belum diisi" (`hm_missing`, info). Operator yang lembur dengan tablet menyala tidak ikut ditutup.
- Unit ditahan sampai operator berikutnya login, shift berikutnya mulai (simulator melepas unit lewat `releaseHeld` di `apps/simulator/src/engine.ts`, operator crew baru login seperti biasa), atau Demo Panel reset.

### B11. Toast tablet [W]

- Semua notifikasi masuk ke tablet tampil sebagai toast besar di atas tengah: pesan chat, tahap breakdown, perintah diterima, status perintah, ritase, zona, pengingat shift, penugasan baru atau selesai. Ditekan membuka modal detail (tidak pindah halaman). Detail tampilan: `docs/06-design-system.md` (Toast tablet).
- Pesan chat dispatcher: unit diam (speed 0) dan tidak ada lembar lain terbuka = modal pesan di tengah layar (Pesan dari pengirim, isi pesan, Pengirim, Waktu, tombol Tutup dan Buka Chat) tanpa toast; unit jalan (atau operator sedang di lembar lain) = toast kecil dulu demi keselamatan.
- Bukan toast: kartu perintah baru (nempel sampai Terima), broadcast (banner sampai Mengerti; "Kondisi aman" hijau dengan centang, broadcast lain kuning dengan segitiga peringatan), bingkai overspeed. Semua yang harus diakui selalu di atas toast.

---

## C. Demo Panel & tur otomatis

### C1. Demo Panel [W] (cuma tampil kalau `DEMO_PANEL_ENABLED=true`, buka dengan `Ctrl+Shift+D`)

- Daftar skenario dari `data/master/demo-scenarios.json` dengan tombol "Jalankan" + status berjalan.
- Kecepatan simulasi: Jeda, x1, x2, x5, x10.
- Cuaca: cerah / hujan (memicu SCN-04). Lewat service cuaca yang sama dengan menu cuaca topbar, jadi jam hujan ikut tercatat.
- SCN-10 Operator mengantuk: dashcam DT-205 mengirim event `drowsy`, worker membuat alert Fatigue operator Kritis.
- **Reset ke kondisi awal**: kembalikan assignment fleet, tutup alert demo, perbaiki unit breakdown, nonaktifkan zona peledakan. Wajib ada supaya demo bisa diulang.
- Kriteria: tiap skenario bisa dijalankan berkali-kali (setelah reset) dengan hasil sama.

### C2. Tur otomatis [S] (buat rekam video)

- `?tour=1` di Peta Live menjalankan urutan 75 sampai 90 detik: overview site, zoom ke Pit Utara, ikuti satu truk, breakdown SCN-01 muncul, buka detail alert, pindah ke Dispatch dan setujui saran SCN-05, tampilkan Ringkasan, akhiri di logo.
- Kursor disembunyikan, transisi kamera peta halus.

### C3. Mode capture [S]

- `?capture=1`: animasi & transisi dimatikan, kursor, tooltip hover, Demo Panel, dan overlay dev disembunyikan, supaya screenshot konsisten. Berlaku per tab sampai `?capture=0`.
- Angka konsisten: isi `SIM_START_TIME` di `.env` lalu restart simulator (dibaca saat start). `make capture` juga menjeda simulasi saat memotret halaman laporan.

---

## D. Ringkasan mapping ke kebutuhan Mas Yosa

| Kebutuhan dari meeting                                             | Fitur                                                                                             |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| Monitoring                                                         | A2 Peta Live, A2b Unit, A3 Ringkasan, A13 Kamera, A12 Playback                                    |
| Controlling (vendor lain kurang)                                   | A4 Dispatch + saran, A5 Site Monitoring + Site Editor, A6 Broadcast & chat, B6 Perintah di tablet |
| Reporting                                                          | A8, A9, A10, A11, A14                                                                             |
| Tablet GPS kayak Google Maps, ikutin titik dari back office        | B2, A5 (rute & waypoint)                                                                          |
| Operator kirim pesan ke controller                                 | B5, A6                                                                                            |
| Lapor breakdown tanpa WA, pop-up di control room                   | B4, A7, A11                                                                                       |
| Geofence pengganti checker (hitung ritase)                         | Ritase otomatis (03-domain bagian 4), A8                                                          |
| Data speed (GPS/dashcam), notif overspeed ke safety                | B7, A10, alert role Safety                                                                        |
| Fuel meter tanpa bolong tangki: konsumsi, rate/jam, rasio, deviasi | A9, skenario SCN-03                                                                               |
| Kamera tambang & GPS existing tinggal connect                      | A13 + arsitektur adapter (04-architecture bagian 8)                                               |
