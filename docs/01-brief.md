# 01. Brief project

## Konteks

Abel, Kholil, dan Bang Aldyn meeting dengan **Mas Yosa** (orang tambang) yang mau bikin **FMS (Fleet Management System)** untuk operasinya. Mas Yosa minta company profile / portofolio. Karena belum ada project sejenis, kita bikin **dashboard demo** yang:

1. bisa ditunjukkan live ke Mas Yosa (laptop sebagai control room + tablet sebagai on-board display),
2. bisa di-screenshot dan direkam jadi video untuk company profile,
3. **semirip mungkin dengan sistem yang nanti benar-benar dibangun** untuk kantor Mas Yosa.

Timeline (diperbarui 20 Nov 2026, feedback meeting 8 Nov): pitching **November 2026**, PoC **Januari 2027**, live awal **Q2 2027**.

Brand: **Perspective**. Site di demo fiktif: **Site Bukit Arang** (tambang batubara open pit, Kutai Kartanegara, Kaltim). Komoditas tambang Mas Yosa belum diketahui; sistem dibuat bisa ganti profil komoditas (lihat `data/master/commodity-profiles.json`).

## Catatan meeting (gabungan catatan Abel & Kholil)

- Vendor yang sekarang dipakai: **Mioto**, tidak sesuai harapan.
- Kandidat vendor dalam budget: Safiens. Top tier tapi di luar budget: Hexagon, MineStar.
- Yang dicari: **1. Monitoring, 2. Controlling (vendor-vendor masih kurang di sini), 3. Reporting.**
- Perangkat yang dibutuhkan sekarang:
  - **Tablet**:
    - GPS seperti Google Maps. Back office sudah set titik, operator tinggal ikuti.
    - Operator bisa kirim pesan ke controller/dispatcher (2 arah).
    - Data breakdown: contoh pecah ban di KM 5. Sekarang lewat WhatsApp, maunya langsung kirim ke control room bahwa unit X bermasalah di titik ini (pop-up notif).
    - Geofence sebagai checkpoint pengganti ceklis/checker. Pertanyaannya: gimana ngitung ritase tanpa checker. Jawabannya geofencing.
    - Data speed (GPS, CCTV, dashcam) masuk dashboard. Kalau overspeed, muncul notif untuk tim safety.
  - **Fuel meter**: konsumsi BBM, rate per jam, rasionya berapa. Alat tidak boleh ngebolongin tangki (garansi hilang). Vendor yang sudah jalan mengambil arus masuk dan arus keluar dari engine untuk dapat datanya, lalu dapat deviasi pemakaian.
- Sudah disediakan kantor Mas Yosa: kamera tambang + GPS (tinggal connect) + kamera di on-board display.

## Apa yang harus dibuktikan demo

| Kebutuhan                | Bukti di demo                                                                                |
| ------------------------ | -------------------------------------------------------------------------------------------- |
| Monitoring               | Peta live 40 unit dengan status, KPI shift, detail unit, kamera, playback                    |
| Controlling              | Papan dispatch + saran otomatis, perintah ke tablet, rute & geofence, broadcast, chat 2 arah |
| Reporting                | Produksi & ritase, BBM & fuel ratio, safety/overspeed, breakdown & PA, export Excel/PDF      |
| Tablet                   | Navigasi rute, speed & batas, lapor breakdown 2 tap, chat, perintah, peringatan              |
| Ritase tanpa checker     | Ritase tercatat otomatis dari geofence + kecepatan                                           |
| Fuel tanpa bolong tangki | Data aliran masuk & balik, rekonsiliasi isi ulang, deviasi                                   |
| Overspeed ke safety      | Notif real-time ke role Safety + event lengkap                                               |
| Siap pakai alat existing | Arsitektur adapter: simulator tinggal diganti data GPS/sensor/kamera asli                    |

## Di luar cakupan demo

- Integrasi hardware asli (tapi arsitektur siap).
- Login enterprise/SSO, multi-site, multi-tenant.
- Aplikasi native Android (tablet pakai web/PWA dulu).
- Optimasi dispatch tingkat lanjut (linear programming). Saran berbasis match factor sudah cukup buat demo.

## Ukuran sukses

- Mas Yosa bisa melihat ketiga kebutuhannya (monitoring, controlling, reporting) jalan nyata dalam 10 menit.
- Tampilan layak masuk portofolio: bersih, profesional, jelas, informatif, terasa "industri tambang", bukan template.
- Angka masuk akal untuk orang tambang (cycle time, payload, fuel ratio, PA/UA).
- Demo bisa diulang berkali-kali tanpa error (ada reset).
