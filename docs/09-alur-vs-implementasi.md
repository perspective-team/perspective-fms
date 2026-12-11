# 09. Alur Kerja vs Implementasi

Cocokin flowchart alur kerja FMS (dari Abel, whiteboard) dengan yang sudah ada di aplikasi.
Tujuannya: lihat mana yang sudah jalan, mana yang beda bentuk, dan mana yang belum ada (jadi daftar to-do).

Sumber: flowchart 5 swimlane (operator, controller/dispatcher, mekanik/base control, supervisor, management).
Status dikonfirmasi dari kode per 2026-11-03.

Legenda: ok selesai, sebagian ada tapi beda bentuk/nama, belum belum ada.

## 1. Operator

| Langkah (flowchart)                                                                                | Implementasi                                                             | Letak                                                           | Status                                          |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------- | ----------------------------------------------- |
| operator, Absen                                                                                    | Login tablet, operator session                                           | `server/modules/auth`, `server/modules/tablet`                  | ok                                              |
| p2h                                                                                                | Checklist P2H 8 item (ban, rem, lampu, oli, apar, sabuk, klakson, kaca)  | `tablet.schema.ts` (`P2H_ITEMS`), `tablet.repository.saveP2h`   | ok                                              |
| ready                                                                                              | Status unit operating/ready                                              | `domain-enums.ts` (`UNIT_STATUSES`)                             | ok                                              |
| arahan penugasan (loading di mana, dumping di mana, bawa material apa)                             | Ditentukan lewat config fleet: loader, titik muat, titik buang, material | `dispatch.repository.ts` (`load_name`, `dump_name`, `material`) | sebagian (per fleet, bukan tiket per ritase)    |
| lapor breakdown, list breakdown                                                                    | Modul breakdown                                                          | `server/modules/breakdowns`                                     | ok                                              |
| update delay status: breakdown (rusak), standby (hujan/demo/istirahat/solat), idle (gas produktif) | Status unit + delay code + kategori breakdown                            | `domain-enums.ts`, `master` (delay_code, breakdown_category)    | ok                                              |
| confirmation, action (yes/no)                                                                      | Ack/konfirmasi order dispatch                                            | `dispatch` (orders, ack, fleets action)                         | sebagian (ack ada, loop persis di diagram beda) |

## 2. Controller / Dispatcher

| Langkah                                                          | Implementasi                               | Letak                                                          | Status |
| ---------------------------------------------------------------- | ------------------------------------------ | -------------------------------------------------------------- | ------ |
| master fleet                                                     | Master data + fleet                        | `server/modules/master`, `dispatch` (fleets)                   | ok     |
| setting fleet (exca xx, dt xx, loading di mana, dumping ke mana) | Papan dispatch + fleet assignment          | `components/live/dispatch-board.tsx`, `dispatch.service.ts`    | ok     |
| dispatcher config, update setting fleet                          | Drag truk antar fleet + saran rebalance    | `dispatch` (board, preview, suggestion)                        | ok     |
| pop up notif                                                     | Alert + toast                              | `server/modules/alerts`, `components/alerts/alert-toaster.tsx` | ok     |
| send notif to base control                                       | Breakdown memicu alert ke role maintenance | `breakdowns.service.ts`, `events.ts`                           | ok     |

## 3. Mekanik / Base control

| Langkah                                                              | Implementasi                                                                               | Letak                                          | Status                    |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------- | ------------------------- |
| breakdown report                                                     | Modul breakdown                                                                            | `server/modules/breakdowns`                    | ok                        |
| create work order / ticketing (date, hm, keterangan, lokasi/longlat) | Field sudah ada (hm, lokasi, kategori, assigned_to), tapi tidak dinamai "work order/tiket" | `breakdowns.repository.ts`, `events.ts` (`hm`) | sebagian                  |
| ticket open, proses perbaikan, send notif                            | Status: reported, acknowledged, mechanic_dispatched, in_repair, resolved                   | `breakdowns.repository.ts`                     | ok (nama beda, alur sama) |

## 4. Supervisor

| Langkah                                                   | Implementasi                       | Letak                                       | Status   |
| --------------------------------------------------------- | ---------------------------------- | ------------------------------------------- | -------- |
| controlling: produksi, productivity                       | Laporan produksi                   | `server/modules/reports`, page `production` | ok       |
| PA (physical availability), UA (utilization availability) | Model waktu PA, MA, UA, EU         | `packages/domain/src/time-model.ts`         | ok       |
| EWH (effective working hour)                              | Belum eksplisit (paling dekat: EU) | -                                           | sebagian |
| pareto problem                                            | Belum ada                          | -                                           | belum    |
| tindakan perbaikan, peningkatan                           | Belum ada tracking follow-up       | -                                           | belum    |

## 5. Management

| Langkah             | Implementasi             | Letak                                            | Status |
| ------------------- | ------------------------ | ------------------------------------------------ | ------ |
| realtime data       | Overview + KPI live      | page `overview`, `components/live/kpi-strip.tsx` | ok     |
| decision            | Belum dimodelkan         | -                                                | belum  |
| peningkatan revenue | Belum ada metrik revenue | -                                                | belum  |

## 6. Tambahan flowchart v2 (2026-11-05)

Revisi flowchart menambah input horse meter, timbangan, konfigurasi rute/fleet lebih rinci,
dan beberapa catatan desain yang masih terbuka.

### 6a. Horse meter & akhir shift (operator)

| Langkah                                | Implementasi                          | Letak                                                                     | Status   |
| -------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------- | -------- |
| input horse meter (hours) saat p2h     | HM dicatat saat login sesi operator   | `tablet.repository.ts` (`hm_login`)                                       | ok       |
| shift selesai, input horse meter akhir | HM akhir dicatat saat tutup sesi      | `tablet.repository.ts` (`closeSession`, `hm_logout`), `tablet.service.ts` | ok       |
| input KM akhir (hour)                  | Belum ada input KM terpisah (baru HM) | -                                                                         | sebagian |

### 6b. Timbangan & validasi produktivitas

| Langkah                                         | Implementasi                                                                        | Letak                                                                                     | Status                                                |
| ----------------------------------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| timbangan (weight bridge), validasi truck count | Jumlah truk per fleet sudah dihitung; timbangan baru sebagai pilihan sumber payload | `dispatch.repository.ts` (`fleetTruckCount`), `master.ts` (`payload_source: weighbridge`) | sebagian (belum ada input/validasi timbangan beneran) |
| database material                               | Tabel material + profil material                                                    | `master.ts` (`materialProfileSchema`), modul `master`                                     | ok                                                    |

### 6c. Konfigurasi fleet & rute (dispatcher)

| Langkah                                               | Implementasi                             | Letak                                                       | Status |
| ----------------------------------------------------- | ---------------------------------------- | ----------------------------------------------------------- | ------ |
| setting fleet pile, configure exca, pilih beberapa DT | Papan dispatch + fleet assignment        | `dispatch.service.ts`, `components/live/dispatch-board.tsx` | ok     |
| konfigurasi rute (master file)                        | Modul routes (buat, preview, kirim rute) | `server/modules/routes`                                     | ok     |
| cabang "if breakdown" dari dispatcher config          | Breakdown memicu alert + update status   | `breakdowns.service.ts`, `events.ts`                        | ok     |

### 6d. Catatan desain yang masih terbuka

Ini pertanyaan desain di flowchart, bukan gap implementasi. Perlu keputusan Abel/Mas Yosa dulu.

- **Max speed per unit**: perlu warning atau cukup dicatat sebagai loss? Dicatat juga buat cari posisi GPS unit. Kekhawatiran: kalau kecepatan tinggi, sinyal GPS bisa kurang akurat. Saat ini overspeed sudah terdeteksi lewat batas speed geofence (`speed_limit_kmh`) + detektor overspeed.
- **"Tanpa Yosa = konfigurasi rute"**: catatan bahwa konfigurasi rute master bisa jalan tanpa input khusus dari klien. Sudah ketutup modul routes.

## Ringkasan gap (to-do)

Urut dari yang paling masuk akal dikerjakan dulu:

- [ ] **Pareto problem** di controlling supervisor: ranking penyebab loss (delay/standby/breakdown) biar kelihatan masalah terbesar. Data mentah sudah ada di reports, tinggal agregasi + tampilan.
- [ ] **EWH (effective working hour)** eksplisit di model waktu, dampingi PA/UA/EU yang sudah ada.
- [ ] **Tindakan perbaikan / follow-up tracking**: status tindak lanjut dari pareto problem (siapa, kapan, hasilnya).
- [ ] **Istilah work order / tiket** di breakdown: fieldnya sudah ada (hm, lokasi, kategori), tinggal dibungkus jadi konsep tiket yang jelas di UI.
- [ ] **Management: decision + peningkatan revenue**: butuh metrik revenue (mis. BCM x harga, atau tonase x harga) yang belum ada sama sekali di data model.
- [ ] **Input & validasi timbangan (weight bridge)**: UI input hasil timbang + cocokkan dengan truck count untuk validasi produktivitas. Sumber payload `weighbridge` sudah ada di skema, tinggal alur inputnya.
- [ ] **Input KM akhir shift**: dampingi input HM akhir yang sudah ada.

## Yang sudah solid

Alur inti operator (absen, p2h, ready, arahan penugasan), lapor breakdown + update delay status, dispatcher/master fleet + papan dispatch, dan alur perbaikan mekanik (report, status perbaikan, notif) sudah jalan sesuai flowchart.
