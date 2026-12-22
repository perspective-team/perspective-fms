# data/

Data `data/site` dan `data/master` (profil bka) **fiktif** tapi dibuat masuk akal untuk tambang batubara open pit di Kaltim. Koordinat WGS84 (lon/lat), area peta 6,4 x 4,7 km, pojok kiri bawah di (-0,64; 116,82).

## data/site (peta)

| File | Isi |
|---|---|
| `preview.jpg` | gambar cek cepat seluruh site (bukan dipakai app) |
| `site-meta.json` | batas peta, center, zoom awal, koordinat 4 pojok basemap, panjang HR-01, posisi KM tiap node |
| `basemap-dark.webp`, `basemap-dark@2x.webp` | basemap terrain tema gelap (2048 / 4096 px, 1,56 m/px untuk @2x) |
| `basemap-light.webp`, `basemap-light@2x.webp` | basemap tema terang |
| `site-layout.geojson` | layer visual: `pit`, `bench_crest`, `bench_toe`, `bench_label`, `pit_floor`, `coal_seam`, `disposal`, `dump_crest`, `dump_toe`, `reclamation`, `pad`, `stockpile`, `building`, `tank`, `conveyor`, `pond`, `boundary`, `place_label` (properti `layer`) |
| `contours.geojson` | kontur alam tiap 5 m (`rl`, `index` = kelipatan 25 m) |
| `road-nodes.geojson` | 22 node jaringan jalan: simpang, titik muat (LP01 sampai LP05), titik buang, mulut pit, checkpoint, fasilitas. Ada `elev` (RL) |
| `road-network.geojson` | 21 segmen jalan (E01 sampai E21): `road`, `kind`, `length_m`, `speed_limit_kmh`, `width_m`, `grade_pct` |
| `routes.json` | 37 rute siap pakai: haul & return tiap fleet, plus rute dari tiap titik muat/buang ke Fuel Station, Workshop, Parkir |
| `km-markers.geojson` | patok KM HR-01 tiap 0,5 km (KM 0 di ROM). KM 5,0 tepat di jalur Fleet EX-02 (buat skenario ban pecah) |
| `geofences.geojson` | 31 geofence: area front (5), area disposal (4), checkpoint (6), zona speed (5), area terlarang (7: zona peledakan yang default nonaktif, lereng rawan longsor, 3 kolam pengendapan, 2 sump pit), fasilitas (4) |
| `cameras.geojson` | 6 CCTV tetap |
| `glyphs/` | glyph PBF Noto Sans untuk label MapLibre (OFL) |

Ringkasan jaringan jalan:
- **HR-01** Jalan Hauling Utama: ROM (KM 0) ke Simpang Workshop, Simpang Fuel, Simpang Selatan, Simpang Tengah, Mulut Pit Utara Timur (KM 3,55), jalan lingkar Pit Utara, Mulut Pit Utara Barat (KM 4,83), Masuk Disposal Barat (KM 5,58). Batas 40 km/jam, jalan lingkar 30.
- **HR-02** Simpang Tengah ke Disposal Timur. **HR-03** Simpang Selatan ke Pit Selatan.
- Ramp pit batas 20 km/jam (kemiringan 1,5 sampai 7,3%), ramp disposal 25 km/jam (5,8 sampai 8%).

## data/master

| File | Isi |
|---|---|
| `site.json` | brand (opsional `brand.profile`: merek di `data/brands` untuk site ini, env `FMS_BRAND` menang), site, zona waktu WITA, shift (kode, nama, crew; jam mulai sekarang di tabel `shift_schedule`, menu Jam shift), jadwal (serah terima, P2H, safety talk, lebar jendela dan jumlah grup ISHOMA; opsional `standby_at_park`: simulator membawa truk kosong ke Parkir Unit saat ISHOMA dan serah terima, dipakai MBMA), target, aturan (overspeed, idle, antri, ritase, BBM, offline, chat) |
| `commodity-profiles.json` | profil `coal` (aktif) dan `nickel` (cadangan) |
| `equipment-models.json` | 12 model alat: payload, kecepatan, BBM (kerja, idle, aliran balik), pass excavator, MTBF |
| `units.json` | 35 unit: 8 HD785, 14 HD465 (DT-108 dan DT-214 cadangan standby di PARK tanpa fleet), 6 Volvo FMX, 2 dozer, grader, water truck, fuel truck, 2 LV. Excavator bukan unit sejak 9 Des (fleet dikunci area front). Perangkat terpasang & operator crew A/B |
| `operators.json` | 84 operator (76 roster crew A/B, 10 di antaranya operator excavator yang sejak 9 Des tanpa unit, + 8 cadangan `operator_spare`, 4 per crew: HD465, HD785, FMX; cadangan tampil di login tablet semua unit crew-nya) + 4 staff (pengawas & mekanik). `sim_profile` khusus simulator |
| `users.json` | akun control room demo (password `demo1234`; `developer` pakai `password_env: DEVELOPER_PASSWORD` dan `quick_login: false`) + hak akses bawaan per role di `role_access`: `{ "<role>": { "home": "live", "keys": [...] } }`, developer `{ "full_access": true, "home": "live" }`. Harus sama dengan blok `access-defaults` di migration `20261108010000_role_access.sql` plus `20261114120000_admin_access_shifts.sql` (admin dapat `access` dan `shifts`). Setelah seed, hak akses diatur di menu Hak akses (tabel `role`, `role_access`) |
| `fleets.json` | 5 fleet + `calibration` (cycle time, MF, produksi, fuel ratio perkiraan dari rute asli). Sekarang cuma isi seed, patokan Reset demo untuk F1 sampai F5 (`restoreSeedFleets`), dan cadangan simulator kalau DB tidak bisa dihubungi. Fleet yang dipakai saat jalan ada di DB (diubah lewat Dispatch > Setting fleet) |
| `delay-codes.json`, `breakdown-categories.json` | kode standby/delay (termasuk S11 Demo, S12 Istirahat, S13 Sholat dan kode Idle F front, R road, P disposal di lembar "Problem productivity" tablet, disimpan sebagai status `delay`) & kategori breakdown (MTTR). Kode baru juga ditambahkan lewat migration supaya server yang sudah jalan ikut dapat. Sesudah seed, kode delay diatur di Master Data (bisa dinonaktifkan) |
| `quick-messages.json` | isi awal tabel `quick_message` (pesan cepat operator, dispatcher, broadcast; migration `20261108090000_master_crud.sql` + seed). Sesudahnya diatur di Master Data > Pesan cepat; skenario demo masih membaca teks dari file ini |
| `demo-scenarios.json` | 10 skenario Demo Panel + angka yang diharapkan (SCN-05 +99 BCM/jam, DT-208 + DT-209, cuma berlaku kalau DT-204 tidak sedang breakdown; SCN-10 operator DT-205 mengantuk, dashcam, alert Fatigue) |

## Folder lain

| Folder | Isi |
|---|---|
| `data/profiles/wbn/` | profil nikel WBN dari Excel klien (`make wbn-data`), format di README folder itu |
| `data/profiles/mbma/` | profil hauling saprolite MBMA dari Excel klien (`tools/mbma/build_mbma.py`), lihat README folder itu |
| `data/brands/` | merek web (nama + logo), satu folder per merek, bawaan `btp`; ganti pakai `make brand BRAND=<id>`, format di `data/brands/README.md` |

## Generate ulang

```bash
pip install -r tools/requirements.txt
python3 tools/site/generate_site.py      # peta (sekitar 1 menit)
python3 tools/master/generate_master.py  # master data + cetak kalibrasi
```

Atau `make site-data`. Hasil deterministik (seed tetap). File JSON boleh juga diedit langsung, tapi kalau generate ulang editan manual akan tertimpa.
