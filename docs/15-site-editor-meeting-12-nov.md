# 15. Site Monitoring, Site Editor, daftar unit, pemandu arah (feedback 12 Nov)

Sumber: chat Abel 12 Nov dini hari + FigJam "FMS user flow" (3 tangkapan layar hasil meeting). Belum dirancang. Item U-3 dan U-5 di `docs/14-feedback-meeting-8-nov.md` bagian 7b menunjuk ke sini.

Abel minta: dipahami lengkap dulu, proper, best practice, mudah dipakai, semua informasi jelas dan mudah dibaca.

## A. Hasil meeting (disalin dari FigJam, apa adanya)

1. **Dua halaman terpisah.** "Rute & Geofence" diganti jadi **Site Monitoring**, ditambah halaman baru **Site Editor**.
   - Site Monitoring: lihat site (tidak untuk edit berat).
   - Site Editor: tidak menampilkan DT (dump truck live), tapi menampilkan **machine trail** (garis yang ditinggalkan DT) supaya dispatcher tahu titik loading point dan processor sebenarnya.
2. **Jalan / track custom**: "jalan di mapnya bikin sendiri".
3. **Waypoint jalan** (selain polygon geofence): bisa tambah STA10, STA100, STA150, dll. Catatan FigJam: "mau juga perjalan per berapa kilo, 50 meter, sta +01 ... +100".
4. **Rambu online di waypoint jalan**: "tambahin setting rambu dan bisa import via dsf, notifnya masuk ke tablet", "yang masukin dispatcher".
5. **Geofence bisa digeser, dibesarkan, dikecilkan**, bentuk custom sesuai bentuk pabrik/area; polygon yang sudah dibuat bisa digeser utuh (memudahkan dispatcher saat edit).
6. **Konfirmasi geofence 2 kali (2 kotak)** supaya ketahuan dumping dll, dan status unit berubah otomatis sesuai fungsi polygon:
   - Catatan FigJam (layar site monitoring, lingkaran Area Muat EX-01): "config geofence, bisa digeser dan dikecil dan lebarin, atau dibuat 2 kali pembacaan, titik biru pertama point of interest, ketika bikin penugasan exa-01 - dumping timur 2 akan mengarahkan ke titik ini, satu lagi konfirmasi 2 kotak, waypoint".
   - Catatan FigJam (layar editor, kotak kuning "destination" di jalan + lingkaran ungu "dumping processor"): "waypoint (warna biru), mau tau udah dumping atau belum, ketika masuk kotak warna kuning ganti status jadi queuing to dump, pas masuk di ungu ganti status jadi dumping, ketika udah ke dump otomatis jadi 1 rute, ketika balik lagi ke kuning ganti jadi travel empty".
   - "Kalo casenya front loading, logicnya dibalik", lalu "ganti warna jadi merah" (front = merah).
   - Status yang dimaksud: Queuing, Loading, Queuing Dumping, Dumping, Travel Empty, Travel Load, dll. Front loading: logika traversal, dibuat 1 cycle, **1 cycle = 1 rit**.
   - Warna: **Ungu = Processor**, **Kuning = Destination**, **Biru = Waypoint jalan**, **Merah = Front**.
7. **Pemandu arah tablet ala Google Maps** (U-5): "100 m lagi belok kiri", realtime. Berhubungan dengan waypoint jalan + rute custom di atas.
8. **Menu daftar semua unit + halaman detail per unit + riwayatnya** (U-3): supaya data detail tiap unit gampang dibaca dan dilacak. Selesai 12 Nov (`/units`, `/units/[id]`, `docs/02-features.md` A2b), commit lokal, menunggu tes Abel.

## B. Yang sudah ada di kode (titik awal, cek ulang saat merancang)

- Editor geofence `/geofences` (Rute & Geofence): polygon + lingkaran, geser titik, tipe (area front/disposal, checkpoint, zona speed, terlarang, fasilitas), material, excavator terkait, simpul jalan otomatis (`fillGeofenceNode`). Tab Rute.
- Graf jalan + simpul + rute fleet dari `data/site/` (road-nodes, routes), rute fleet dihitung otomatis (Setting fleet).
- Deteksi siklus di worker: `packages/domain/src/detectors.ts` (masuk/keluar area front/disposal, antri, muat, buang, ritase) dan `interpreter.ts` (aktivitas: Loading, Hauling, Queue dump, Travel empty, dst).
- Rambu: zona speed (geofence) + `road-sign` di peta; toast tablet "Mendekati area ...".
- Riwayat unit: tab Riwayat di detail unit (`components/units/tab-history.tsx`, `GET /api/units/:id/history`). Menu Unit (`/units`, `/units/[id]`, sejak U-3): daftar live + detail per unit. Master Data > Unit (data statis). Panel Armada di Peta Live (live).
- Playback (jejak per unit, 24 jam) bisa jadi bahan machine trail.

## C. Pertanyaan yang harus dijawab saat brainstorming

- Site Monitoring: isinya apa saja dibanding Peta Live (yang sudah melihat semua unit)?
- Machine trail di Site Editor: berapa lama ke belakang, semua unit atau per fleet/material, heatmap atau garis?
- "Konfirmasi 2 kotak": apakah = geofence antrian (kuning, destination) + geofence kerja (ungu processor / merah front) berpasangan, menggantikan satu polygon per area sekarang? Migrasi data area lama?
- STA: jarak STA dihitung dari mana (awal rute fleet, atau per ruas jalan), satuan tampil (STA 0+100)?
- Rambu online: daftar jenis rambu, "import via dsf" itu format file apa (DXF?), notifikasi tablet kapan (jarak berapa sebelum rambu)?
- Pemandu arah: suara atau teks saja, jarak pengumuman (mis. 300 m, 100 m, sekarang), belokan dihitung dari graf jalan.
- Daftar unit: kolom apa, filter apa, isi halaman detail (status live, riwayat, ritase, BBM, HM, breakdown, operator, P2H, alert).

## D. Urutan kerja yang disarankan (per sesi)

1. U-3 daftar unit + halaman detail (berdiri sendiri, data sudah ada).
2. Site Editor dasar: pisah halaman, geser/skala polygon utuh, warna per fungsi, geofence berpasangan (destination + processor/front) dan status otomatis per cycle. Status: S1 selesai (`feat/site-editor-s1`), S2 geofence berpasangan selesai 13 Nov (`feat/site-editor-s2`), menunggu tes manual Abel.
3. Jalan custom + waypoint STA + rambu online + notifikasi tablet. Status: S4 (jalan custom + STA otomatis dan manual) selesai 13 Nov (`feat/site-editor-s4`), menunggu tes manual Abel; S5 (rambu online 10 jenis, rambu batas speed jadi batas overspeed resmi, toast + nada tablet 200 m sebelum rambu, import DXF dengan pratinjau) selesai 13 Nov (`feat/site-editor-s5`), menunggu tes manual Abel.
4. Machine trail di Site Editor. Status: selesai 12 Nov (S3, `feat/site-editor-s3`), menunggu tes manual Abel.
5. Pemandu arah tablet (pakai jalan + waypoint dari langkah 3).

## E. Jawaban Abel (12 Nov, 02:00, sebelum tidur)

- U-3 (daftar unit + detail): rancangan `docs/superpowers/specs/2026-11-12-daftar-unit-detail-design.md`. Tiap tab detail ikut izin menu aslinya. Selesai = commit lokal, push nunggu Abel tes. Status: kode selesai 12 Nov (commit lokal di `feat/demo-feedback-w2`), menunggu tes manual Abel.
- Site Monitoring = halaman Rute & Geofence mode lihat (peta site + geofence + rute + rambu, tanpa edit, tanpa unit live). Semua edit pindah ke Site Editor.
- Geofence 2 kotak: **berpasangan, ganti area lama.** Tiap area kerja (ungu processor / merah front) punya kotak kuning destination. Area lama dimigrasi jadi area kerja + kotak kuning dari jalan masuk. Status (antri, loading/dumping, travel) dihitung dari 2 kotak, 1 putaran = 1 rit.
- Machine trail: garis 24 jam (pilihan 1 / 8 / 24 jam), semua hauler, saring fleet, makin sering dilewati makin tebal.
- STA: dari awal tiap jalan utuh (mis. HR-01, dikoreksi Abel 12 Nov sore, bukan per ruas antar simpang), otomatis tiap 50 m (STA 0+050), dispatcher bisa tambah STA manual.
- Rambu online: import **DXF** (file CAD), jenis = set standar tambang (batas speed, tanjakan, turunan, tikungan tajam, simpang, stop, area kerja alat, debu/jarak pandang, larangan menyalip) + teks bebas. Notif tablet 200 m sebelum rambu (toast + bunyi), rambu batas speed mengganti angka batas di tablet.
- Pemandu arah tablet: teks + suara (Web Speech browser, Bahasa Indonesia), pengumuman 300 m, 100 m, sekarang.
- Urutan malam ini: kode U-3, lalu **rancangan** (belum kode) Site Monitoring/Site Editor, lalu rancangan hak akses CRUD.
- Hak akses CRUD baru: per menu per role bisa lihat / tambah / ubah / hapus (menggantikan centang menu saja di `/access`).
