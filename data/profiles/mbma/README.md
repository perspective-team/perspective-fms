# Profil site MBMA (hauling saprolite)

Profil ketiga setelah `bka` (fiktif) dan `wbn`. Dibuat `tools/mbma/build_mbma.py` dari Excel klien
`Daily_Report_STM_Site_MBMA_Update_20_Desember_2026_Rev00.xlsx` (taruh di `data/source/mbma/`, di-gitignore).

```
python3 tools/mbma/build_mbma.py data/source/mbma/Daily_Report_STM_Site_MBMA_Update_20_Desember_2026_Rev00.xlsx
```

Cuma peta, jarak, rute, dan fleet (dari JSON yang sudah ada, tanpa Excel):

```
python3 tools/mbma/build_mbma.py --peta
```

Butuh `numpy scipy shapely contourpy networkx pillow openpyxl`. Hasil build tercatat di `report.md`.

## Isi (keputusan Abel 21 Des 2026)

- Cuma jalan hauling saprolite, dua bagian:
  - **Internal** (garis hitam di peta Abel): EXC 209 di Pit BR1 dan EXC 213 di Pit DS, buang ke TSP 15K.
  - **Eksternal** (garis merah): EXC 212 dan EXC 215 muat di TSP 15K, buang ke IMIP.
- 4 fleet (F1 sampai F4), dikunci front excavator. Excavator bukan unit (sama dengan WBN).
- Unit: semua DTS/DTSA yang pernah dimuat 4 excavator itu (191 unit). Fleet awal = excavator terakhir yang
  memuatnya. Payload nominal dari median ton per trip data klien (DTS 46 t, DTSA 46,2 t).
- Operator: nama karangan, dua per unit (crew A shift siang, crew B shift malam), PIN demo 1234.
- Histori asli 1 sampai 20 Des 2026: `production.json` (sheet Prod Hauling Int + Eksternal), `hour-meter.json`
  (HM Hauling), `fuel.json` (Fuel Hauling). Tanggal di sheet Prod Hauling Int terbaca bulan dan hari tertukar,
  dibalik oleh script. Cost code HM Hauling menulis EXC 212 sebagai internal; script ikut sheet produksi.
- P2H: `p2h-templates.json` dari form klien `Timesheet_dan_P2H_DTS.xlsx` (sheet P2H DT, FR.STM.MO-002 rev 02), 33 item untuk dump truck. Argumen kedua script.
- `site.json`: dari WBN, `ritase.max_cycle_min` dinaikkan ke 600 karena satu siklus hauling puluhan km.

## Peta (kerangka, belum survey)

- Koordinat asli (Morowali). Posisi area dari screenshot Google Earth Abel (Hijau IMIP, Merah TSP 15K, Biru
  Pit DS, Kuning Pit BR 23, Hitam Pit BR1), diikat ke tengah KMZ ortofoto `PIT_BR23_180126.kmz` dan PLTU Labota
  di IMIP. Salah posisi bisa sampai ratusan meter.
- Jalan disederhanakan dari jalan yang kelihatan di screenshot: jalan utama Simpang BR1 ke TSP 15K ke gerbang
  IMIP, cabang Pit DS, front BR1, akses Pit BR 23, mess/workshop/fuel/parkir dekat TSP. Node wajib `PARK`, `WS`,
  `FS`, `OFF` ada.
- Panjang jalan disamakan dengan **jarak plan klien** (keputusan Abel 25 Des 2026): rata-rata per ritase internal
  28,0 km (EXC 209 23,9 km, EXC 213 32,6 km karena Pit DS lebih jauh) dan eksternal 33,0 km. Garis dari screenshot
  terlalu halus, jadi HR-01, HR-02, dan HR-03 diliuk (`wind_to`, `TARGET_KM` di script). Posisi pit, TSP, IMIP, dan semua
  simpul tidak bergeser. Bentuk belokannya karangan, ganti dengan garis survey kalau sudah ada.
- Basemap `basemap-{dark,light}[@2x].webp` gaya sama dengan peta bka (hillshade + kanopi), tapi medan dan blok
  bangunan IMIP dikarang. Untuk gambar asli: upload GeoPDF/GeoTIFF di Site Editor > tab Peta.
- Jalan, geofence, dan rute bisa diperbaiki di Site Editor setelah `make site-add SITE=mbma`. Kalau mau dibangun
  ulang dari script, jalankan lagi lalu `make seed SITE=mbma` (data site MBMA diganti).
