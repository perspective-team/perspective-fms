# 07. Simulator

Simulator = **emulator alat**. Dia pura-pura jadi GPS tracker + flow meter + sensor level tangki + payload meter + dashcam (event DMS) di 35 unit (bka; wbn 61 ADT, mbma 191 dump truck), plus "fuelman" yang mencatat isi ulang. Dia tidak boleh menulis data turunan (ritase, overspeed, status jam kerja, alert). Semua itu tugas worker, supaya nanti tinggal ganti simulator dengan adapter alat asli.

Yang boleh dikirim simulator:
- `tlm:raw`: telemetri mentah (format `TelemetryV1`, lihat 04-architecture).
- `evt:ops`: hanya data yang di dunia nyata diinput manusia di lapangan, yaitu catatan isi BBM (`refuel_recorded`), login/logout operator simulasi di pergantian shift (`sim_operator_session`, lihat bagian 9), dan aksi tablet tiruan untuk unit yang tidak sedang dipegang tablet asli (lihat bagian 9).
- `sim:clock` + event `clock`.

## 1. Mode jalan

| Mode          | Kapan                                    | Cara                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Live          | normal                                   | tick 1x per detik waktu nyata, tiap tick maju `SIM_SPEED` detik simulasi                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Warm-up       | saat start                               | fast-forward dari awal shift sekarang sampai jam sekarang, kirim semua telemetri dengan `ts` masa lalu ke `tlm:raw` secepatnya (worker memprosesnya seperti buffer device). Sampai 15 menit sebelum jam target (`WARMUP_DENSE_MS`) tiap unit kirim sampel tiap 10 detik (`WARMUP_EMIT_INTERVAL_S`, `engine.coarseEmitUntil`), sesudahnya jeda normal: 5x lebih sedikit pesan, masih di bawah batas jeda interpreter 30 detik, jadi ritase/BBM/status tetap dihitung worker dari data mentah |
| Cek kalibrasi | `pnpm --filter @fms/simulator sim:check` | jalankan 1 shift penuh di memori tanpa Redis, cetak statistik vs `fleets.json > calibration`, overspeed, dan jumlah masuk area terlarang (normal 0)                                                                                                                                                                                                                                                                                                                                         |

Histori 30 hari tidak dibuat simulator (pakai generator statistik di seed, lihat 05-data-model bagian 4).

## 2. Jam dan langkah

- Langkah fisika 1 detik waktu simulasi. Di x10, satu tick nyata = 10 langkah.
- Telemetri dikirim tiap `SIM_EMIT_INTERVAL_S` detik simulasi per unit (default 2). Di x10 berarti 5 pesan per unit per detik nyata: 35 unit bka sekitar 175 pesan/detik total, masih ringan; 191 unit mbma sekitar 955 pesan/detik, belum diukur. Worker menyimpan telemetri ke DB per unit tiap `TELEMETRY_SAVE_INTERVAL_S` detik (default 5) dan membaca stream sebagai consumer `WORKER_CONSUMER` (default `worker-1`).
- `SIM_START_TIME` kosong = mulai dari jam sekarang (WITA). Diisi = jam dimulai dari situ (buat capture).
- Jam site tidak pernah mundur: saat start, `simTime` terakhir di `sim:clock` jadi batas bawah (jam mulai = yang paling akhir dari jam sekarang/`SIM_START_TIME` dan jam itu). Warm-up tetap dari awal shift, tapi telemetri dan event ops yang lebih tua dari batas itu tidak dikirim lagi. `make seed` menghapus `sim:clock`, jadi `SIM_START_TIME` lama berlaku lagi setelah seed. Worker membuang telemetri yang lebih dari 15 menit di depan jam site (jam alat ngaco) dan tidak pernah memotong shift ke belakang.
- Jeda (`pause`) menghentikan jam, semua unit diam, UI menampilkan "Simulasi dijeda".

## 3. Jalan di jaringan jalan

- Graf dari database (`loadFleetWorld` ikut membawa `roads`: semua ruas + simpul, termasuk jalan buatan Site Editor; ruas nonaktif tetap di graf supaya rute lama masih bisa dibangun, tapi tidak dipakai Dijkstra). Tanpa DB (tes, `sim-check`): graf dari `data/site/road-network.geojson` + `road-nodes.geojson`. Saat `cmd:sim roads_changed` graf diganti (`World.setRoads`): path tersimpan yang lewat ruas berubah dan semua hasil Dijkstra dibuang, rute yang putus karena ruas dipecah disambung `repairEdgeRefs` (rute yang tidak bisa disambung dibuang + log peringatan). Truk yang sedang jalan memakai path lama sampai tujuan (truk bermuatan pindah ke alias fleet seperti ganti fleet), jadi tidak melompat. KM HR-01 (skenario) dari rantai ruas `chainRoad`, bukan daftar E01..E07 tetap. Rute fleet dibaca dari tabel `route` (`R-{fleetId}-HAUL` dan `R-{fleetId}-RETURN`, termasuk fleet buatan dispatcher di Setting fleet); `routes.json` cuma isi seed dan cadangan kalau DB tidak bisa dihubungi. Untuk tujuan lain (re-assign, ke workshop, ke titik peta) cari rute pakai Dijkstra di graf (implementasi di `packages/domain/src/graph.ts`).
- Posisi unit = (indeks edge di rute, jarak sepanjang edge). Konversi ke lat/lon pakai interpolasi polyline.
- **Lajur kiri**: geser posisi 6 m ke kiri arah jalan (`site.json > rules.traffic`). Truk isi dan kosong jadi tidak tumpuk.
- Kecepatan target = minimum dari:
  1. kecepatan model sesuai grade & muatan (`equipment-models.json > speed`, interpolasi linier sampai grade 8%),
  2. batas jalan x `speed_compliance` operator; batas jalan = rambu batas speed Site Editor yang berlaku di posisi itu searah perjalanan (S5, `roads.signs` dari `loadFleetWorld`, aturan `signLimit` sama dengan worker), kalau tidak ada batas ruas. Profil batas per path dihitung ulang saat `roads_changed`. Operator melihat rambu 80 m ke depan dan mengerem tepat waktu, jadi rambu 20 km/jam di jalan haul tidak memicu banjir overspeed (tes `rambu 20 km/jam tanpa banjir overspeed`),
  3. batas zona (geofence speed) x `speed_compliance`,
  4. jarak aman: minimal 40 m di belakang unit lain di edge & arah yang sama (antri: 25 m),
  5. perlambatan tikungan (dari sudut belokan polyline) dan sebelum berhenti.
- Percepatan: isi +0,35 m/s2, kosong +0,5 m/s2, rem -0,8 m/s2. Noise speed +-1,5 km/jam.
- Operator `agresif` (`speed_compliance` 1,06 sampai 1,16) sesekali lewat batas di turunan atau saat kosong. Ini sumber overspeed alami (target 2 sampai 6 event per shift untuk semua unit).

## 4. Mesin keadaan

### 4.1 Dump truck

```
PARKED -> SHIFT_START (S04 30 mnt) -> TO_LOADER -> QUEUE_LOAD -> SPOT -> LOADING -> HAUL
       -> QUEUE_DUMP -> DUMP -> RETURN -> (QUEUE_LOAD | TO_LOADER kalau fleet berubah)
interupsi: STANDBY(alasan) | BREAKDOWN | REFUEL | ISHOMA | OFFLINE (tetap jalan, cuma tidak kirim data)
```

- Muat: antri FIFO di front, waktu muat = `calibration.load_min` fleet (dari `props.load_min` area front) +-10%, minimal 75 detik di posisi muat (di UI dihitung Loading); front tanpa unit excavator selalu siap memuat. Rumus lama (manuver 30 sampai 40 detik + `passes` model +-1 x `cycle_s` excavator +-10%) cuma dipakai kalau fleet masih punya unit excavator (tidak ada sejak 9 Des).
- Titik tunggu antrian ada di jalan masuk, di luar area kerja, supaya Queue jatuh di kotak kuning destination (S2): antri muat mulai 80 m dari titik muat lalu 17 m per truk (`QUEUE_LOAD_FIRST_M`, area front radius 70 m), antri buang mulai 95 m dari titik buang lalu 30 m per truk (`QUEUE_DUMP_FIRST_M`, disposal radius 85 m, ROM 75 m), gabung antrian buang di 200 m sebelum titik buang (`DUMP_JOIN_M`). Truk yang langsung dilayani tidak berubah.
- `sim:check -- --paired` memasang kotak antrean tiruan (cincin radius area + 80 m di sekitar simpul tiap area kerja, `ringDestinations`) untuk mengecek aturan 2 kotak; tanpa flag tetap aturan lama (geofence file tanpa kotak). Kotak cincin cuma fixture, bukan `fms_destination_box`. Hasil 13 Nov 2026: Rit dan Produksi sama persis di kedua mode; `!` di F1/F2/F4 sudah ada sebelum S2.
- Payload = nominal x N(1; 0,04), dibatasi 0,90 sampai 1,08. Nominal = `model_payload` model + material fleet dari data fleet (database), cadangan payload model di `equipment-models.json`, lalu payload pertama model, lalu 20 (`world.payload`). Truk dengan `payload_source = plm` mengirim `payload` selama angkut. FMX (timbangan) mengirim payload saat lewat ROM.
- Buang: kapasitas titik buang 2 truk (disposal) atau 1 (ROM). Durasi `dump_s` +-10%. Manuver di titik buang dihitung Dumping di UI.
- Isi fuel: kalau level tangki < 25% setelah buang, rute ke Fuel Station (delay D03, 8 sampai 12 menit), lalu lanjut.
- Perintah assign fleet baru berlaku setelah buang berikutnya (atau langsung kalau sedang kosong/standby). Truk yang sedang breakdown cuma dibukukan (`fleetId` diganti, tidak bergerak, status tetap); setelah diperbaiki truk tanpa fleet ke PARK.
- Truk yang menuju atau antri di titik muat yang sudah tidak cocok dengan fleet-nya (titik muat diubah di Setting fleet) dirutekan ulang ke titik muat baru, kecuali unit bertablet (menunggu perintah penyegaran diterima).

### 4.1b Sumber data fleet

- Fleet, rute haul/return, simpul titik muat/buang, assignment terbuka dump truck, dan payload per model dibaca dari **database, baca saja** (`fleet-source.ts`, koneksi `readOnly`, `loadFleetWorld`) saat start (10 x 3 detik, lalu cadangan file seed), saat `cmd:sim fleets_changed` atau `roads_changed`, dan sebelum `reset`. Di tes dan di `sim-check`: file seed (`fleetWorldFromFiles` dari `fleets.json`, `routes.json`, `units.json`, `equipment-models.json`). Simulator tetap tidak menulis DB.
- `applyFleetData` = upsert runtime fleet tanpa membuat truk melompat: fleet baru dibuat (titik buang baru dapat kapasitas), fleet yang jalurnya berubah (rute, titik muat/buang, atau alat muat) disalin dulu ke alias `F1~prev`; truk bermuatan (dan truk yang sedang dimuat kalau titik muat/alat muat berubah) pindah ke alias dengan `pendingFleetId` = fleet aslinya, buang di titik lama, lalu memakai jalur baru. Alias dihapus begitu tidak dirujuk truk mana pun. Fleet yang hilang dari data dihapus. Excavator yang **di sinkron itu** baru jadi alat muat fleet aktif dan sedang standby (bukan bertablet/ditahan) dibangunkan; excavator tanpa fleet atau fleet nonaktif standby S06 (tidak terpakai sejak 9 Des: fleet tidak punya unit excavator).
- Snapshot tidak menyimpan alias (truk alias dipetakan ke fleet aslinya saat restore, bisa melompat sekali kalau restart tepat saat transisi) dan `restore` tidak menimpa status aktif fleet (data DB yang benar).

### 4.2 Excavator

Tidak terpakai sejak 9 Des: data tidak punya unit excavator, fleet dikunci ke front yang selalu siap memuat (4.1). Perilaku di bawah cuma jalan kalau unit alat muat ada lagi.

`WORKING` (memuat truk) / `HANG` (tidak ada truk) / `STANDBY` / `BREAKDOWN`. Posisi bergeser 1 sampai 3 m per jam di sepanjang front. Isi fuel lewat fuel truck (FT-01) tiap 10 sampai 12 jam, berhenti 15 menit.

### 4.3 Unit support

- DZ-01, DZ-02: maju-mundur pelan (3 sampai 6 km/jam) di sekitar titik buang masing-masing.
- GR-01: patroli HR-01 pelan 8 sampai 10 km/jam bolak-balik, sesekali berhenti.
- WT-01: patroli HR-01/HR-02 18 sampai 25 km/jam, isi air di Kolam Pengendapan 2 (berhenti 10 menit).
- FT-01: keliling FS dan front sesuai jadwal, isi BBM excavator fleet di front lalu catat `refuel_recorded`; sejak 9 Des tidak ada unit excavator, jadi cuma keliling.
- LV-01 (pengawas): keliling pit, berhenti 5 sampai 10 menit di front. Dipakai SCN-07.
- LV-02 (mekanik): parkir di Workshop, berangkat kalau ada breakdown yang ditugaskan.

Perilaku per kelas (`setupUnits` + `patrolPlan` di `apps/simulator/src/engine.ts`, berlaku untuk semua profil; bka tidak berubah karena unit support-nya punya rencana tetap di atas):

| Unit                                                                                     | Perilaku                                                                                                                                                                                                                                                          |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| status awal `breakdown` (kelas apa pun)                                                  | diam di titik penempatan (workshop), status tidak diubah simulator                                                                                                                                                                                                |
| `adt`, `dump_truck`                                                                      | punya fleet: siklus muat-angkut-buang; tanpa fleet: parkir                                                                                                                                                                                                        |
| `excavator`, `wheel_loader` dengan fleet                                                 | alat muat; tanpa fleet aktif: standby S06 di front                                                                                                                                                                                                                |
| `tower_light`, `genset`, model pompa/kompresor/mesin las/water fill/forklift/telehandler | diam di titik penempatan. Genset Operasi selalu hidup; tower light Operasi hidup cuma di shift malam (terlihat dari `ign`/HM/BBM di detail unit, ikon peta tidak berubah). Interpreter menghitung tower light dan genset yang hidup sebagai `working`, bukan idle |
| unit support lain dengan status awal Standby                                             | diam di tempatnya                                                                                                                                                                                                                                                 |
| `dozer` Operasi                                                                          | dorong maju-mundur di sekitar titik penempatan (front atau disposal)                                                                                                                                                                                              |
| `grader`, `compactor`, `water_truck` Operasi                                             | patroli jalan angkut: titik awal + 2 sampai 3 simpang/checkpoint/mulut pit acak per unit                                                                                                                                                                          |
| `fuel_truck` Operasi                                                                     | FS, front alat muat fleet aktif, FS, front lain. Tiba di front: isi BBM excavator fleet itu kalau tangki < 60% (`refuel_recorded`, sumber = ID fuel truck)                                                                                                        |
| `light_vehicle`, `manhaul` Operasi                                                       | kantor, pit (mulut pit/front), workshop; berhenti 5 sampai 10 menit                                                                                                                                                                                               |
| `support` bergerak (service, tyre, crane, lowboy, truk barang) Operasi                   | workshop, pit, workshop                                                                                                                                                                                                                                           |

Profil wbn cuma ADT (61 unit; 2 Des 2026 ADT dan excavator, excavator dibuang 9 Des) dan mbma cuma dump truck (191 unit: 107 jalan di F1 sampai F4, 84 cadangan Standby S06 di PARK, `data/profiles/mbma/report.md`), jadi baris kelas lain di tabel ini cuma berlaku untuk profil yang punya unitnya. Tanpa fuel truck terpantau, excavator yang tangkinya < 25% diisi di tempat oleh fuelman FS (`refuel_recorded`, sumber `FS`; tidak terpakai sejak 9 Des); `sim:check` mencetak `Isi fuel (unit@sumber)`.

Titik patroli dipilih dengan RNG terpisah per unit (`unit:plan`), jadi gerak unit lain dan `sim:check` bka tidak bergeser. Unit support mengirim GPS tiap `SIM_EMIT_INTERVAL_S` seperti unit lain. Perintah dan telemetri juga memakai `isHauler` (bukan `class = 'dump_truck'`): `assign_fleet`, Standby S06 saat tiba, payload di telemetri, `go_to_workshop` (Maintenance M01), dan penyesuaian fleet saat login, jadi ADT berperilaku sama dengan dump truck di perintah juga.

## 5. Model BBM

```
rate_Lph = idle + (working - idle) x load_factor x N(1; 0,03)
fuel_in_lph  = rate / (1 - return_ratio) x N(1; 0,01)
fuel_out_lph = fuel_in_lph - rate (+ noise sensor 1%)
totalizer   += rate x dt
```

`load_factor` contoh: angkut isi nanjak 1,25; angkut isi datar 0,95; kosong datar 0,55; turunan 0,3; dimuat (diam) 0,15; buang 0,6; antri/idle 0 (jadi idle rate). Kalibrasi supaya rata-rata satu siklus mendekati `working_lph` model.

Level tangki internal mulai acak 40 sampai 95%. Catatan isi ulang = (kapasitas x 0,95 - level) +- 2%.

Sensor level tangki (fuel sender): unit yang modelnya punya flow meter (`fuel`) dan `tank_l` di master mengirim `fuelLevelL` di tiap sampel (`fuelSenderReading`): level internal + goyangan solar N(0; 1,5% tangki) saat jalan atau N(0; 0,3%) saat diam, dikuantisasi per 0,5% tangki seperti sender resistif, dibatasi 0 sampai kapasitas. Jadi semua unit bertangki di master (truk, alat muat, pendukung) punya sensor; unit tanpa `tank_l` tidak. Noise memakai RNG terpisah (`fuel-sender`, seperti `dms`) supaya gerak unit dan `sim:check` tidak bergeser. Simulator tidak menghaluskan apa pun: penghalusan dan persen dihitung worker.

## 6. Shift & jadwal

- 30 menit pertama shift: semua unit standby S04 (serah terima 20 mnt dan P2H 15 mnt, sebagian berjalan bareng; safety talk dilakukan operator sebelum naik unit) di posisi masing-masing (hot seat, tidak balik parkir), kecuali site `schedule.standby_at_park` (lihat ISHOMA di bawah).
- Posisi awal saat warm-up: sebar truk di sepanjang siklus fleet-nya (fase acak dengan seed), jangan numpuk di titik muat. `units.json > initial.node` cuma titik acuan fleet.
- Jam pergantian shift (ganti crew + 30 menit S04) dan ISHOMA mengikuti jadwal shift berversi (menu Jam shift), bukan 06.00/18.00 tetap. Jadwal tidak dibaca dari DB: saat start simulator menunggu `shift:schedule` di Redis sampai 15 detik (kosong = versi awal), lalu membaca ulang saat `cmd:sim shift_schedule`. Jadwal ikut snapshot `sim:state`. Shift transisi bisa 6 sampai 18 jam.
- ISHOMA bergilir 2 grup (unit ganjil/genap), jam mulainya dari versi jadwal yang berlaku untuk shift itu (`ishomaWindowFor`); lebar jendela dan jumlah grup tetap dari `site.json > schedule.ishoma`. Versi awal: siang 11.30 sampai 12.30 dan 12.30 sampai 13.30 WITA, malam 23.30 sampai 00.30 dan 00.30 sampai 01.30. Truk menyelesaikan buang dulu, lalu berhenti di bahu jalan/area aman dekat front. Produksi turun separuh, tidak nol.
- `schedule.standby_at_park` (site.json, opsional, cuma `true` di `mbma`; butuh simpul `PARK`): truk kosong yang ISHOMA (S03) atau serah terima shift (S04) jalan dulu ke simpul PARK (status Operasi selama jalan, Standby saat tiba; S04 30 menit sejak tiba, S03 sampai jendela ISHOMA grupnya selesai), bukan berhenti di bahu jalan. Truk bermuatan saat serah terima tetap hot seat, hujan (S01) tetap berhenti di tempat (`standbyAtPark` di `apps/simulator/src/engine.ts`).
- **Operator simulasi ikut absen** (unit yang punya tablet di `units.json`, bka 33 unit sejak excavator dibuang 9 Des (dulu 38) termasuk truk cadangan DT-108/DT-214/DT-305/DT-306 yang parkir; LV-01/LV-02 tidak): tepat di pergantian shift simulator mengirim `sim_operator_session` logout untuk operator lama, lalu login operator roster crew baru setelah jeda `simLoginDelayMs` (2 sampai 15 menit, 15% 15.01 sampai 28 menit = terlambat) di dalam 30 menit serah terima yang sudah ada. Jeda per unit per shift dari `Rng.fromKey(seed, unit:shiftKey:login)`, jadi gerak unit dan `make sim-check` tidak berubah (cuma baris `Event ops`). Engine baru atau snapshot lama tanpa field sesi: operator roster shift berjalan login dengan jeda yang sama (atau langsung kalau sudah lewat). `simSession` dan `simLoginAt` ikut snapshot. Worker yang menulis `operator_session` `source = 'sim'`; simulator tetap tidak menulis DB. Tidak ada operator simulasi yang absen, jadi produksi demo tidak berubah.
- Hujan (dari menu cuaca topbar, Demo Panel, atau `SIM_RANDOM_WEATHER`): semua unit standby S01 di tempat aman, setelah reda 15 menit jalan licin (S02) atau batas speed diturunkan.

## 7. GPS & sinyal

- Noise posisi +-2,5 m, heading dari arah gerak. Saat diam speed 0, posisi goyang +-1 m.
- `gpsFix: 'weak'` sesekali di lantai pit dalam.
- Offline (SCN-08): unit berhenti kirim data N detik tapi tetap bergerak, lalu mengirim semua sampel yang tertunda dengan `ts` aslinya (meniru buffer device).

## 8. Kejadian acak (`SIM_RANDOM_EVENTS=true`)

- Breakdown: laju 1/MTBF per jam kerja per unit, kategori sesuai bobot di `breakdown-categories.json`. Dibatasi maksimal 1 breakdown acak per 30 menit waktu simulasi supaya demo tidak kacau. Perbaikan selesai setelah mekanik datang + MTTR acak.
- Idle: 2 sampai 3 kali per shift di seluruh armada, unit berhenti 6 sampai 10 menit di bahu jalan.
- Overspeed: alami dari profil operator (bagian 3).
- Dashcam (DMS): unit yang punya `devices.dashcam`, mesin hidup, berjalan (> 3 m/s), status Operasi/Delay. Peluang per detik 1/(40 x 3600) tanda lelah (`dms: 'fatigue'`) dan 1/(200 x 3600) mengantuk (`dms: 'drowsy'`), jadi beberapa event per shift untuk seluruh site. Event ikut sekali di sampel telemetri berikutnya; RNG terpisah (`Rng.fromKey(seed, 'dms')`) supaya gerak unit dan `sim:check` tidak bergeser. Alert dibuat worker.

## 9. Perintah & tablet

- Simulator subscribe `cmd:sim` dan mematuhi: `set_speed`, `pause`, `resume`, `assign_fleet`, `go_to`, `set_status`, `breakdown`, `repair`, `run_scenario`, `weather`, `reset`, `order` (perintah dispatch), `fleet_active`, `tablet`, `offline`, `shift_schedule` (sinyal saja: baca ulang `shift:schedule` dari Redis; pergantian shift dan ISHOMA berikutnya ikut jadwal baru), `fleets_changed` (sinyal saja: muat ulang fleet dari database lalu `applyFleetData`, lihat 4.1b), `roads_changed` (sama, plus graf jalan, lihat bagian 3), `cancel_order` (dispatcher membatalkan Next to dump/load: kartu yang belum diterima dibuang, penugasan yang menunggu dilupakan).
- **Assign dari detail unit** (perintah `order` yang diterima): `next_dump` disimpan sebagai `pendingDump` dan dipasang saat loading berikutnya selesai (truk yang sedang bermuatan tetap buang di titik lama dulu); `next_load` memakai jalur pindah fleet bermuatan (`pendingFleetId`, pindah sesudah buang berikutnya, truk kosong tetap memuat di front lama dulu); `load_now` = `assign_fleet`; `dump_now` (cuma truk bermuatan) langsung belok dari posisi sekarang ke simpul area baru (`rerouteTo`: simpul di depan pada jalur sekarang, lalu jalan terpendek); truk yang sedang buang menyelesaikannya di tempat dan mengabaikan perintah ini. Dumping point khusus disimpan per truk (`dumpOverride`, dibaca dari `FleetWorldData.dumpOverrides` saat start), dipakai untuk satu muatan saja: dibuang begitu truk selesai buang (lalu kembali ke loader lewat jalan terpendek), saat pindah fleet, atau rutenya putus. `reset()` mengosongkannya dan truk yang sedang menuju ke sana belok ke titik buang fleet (yang sedang buang menyelesaikannya dulu); perjalanan yang sedang diselingi Standby juga diganti ke siklus fleet. Perintah baru membuang Next yang menunggu.
- Perintah `follow_route` (rute dari editor A5): unit jalan lewat jaringan jalan ke awal rute, menjalani edge rute, lalu standby di tujuan (dump truck S06) sampai dispatcher kirim Lanjut kerja atau operator menekan Mulai kerja (truk kosong yang diam di tujuan `go_to` dirutekan lagi ke titik muat fleet-nya). Tanpa `edges`, perilakunya sama dengan `resume`. Kedatangan di tujuan `go_to`/`follow_route` (perintah selesai + Standby S06) dideteksi **worker** dari posisi, bukan dikirim simulator.
- **Unit yang sedang dipegang tablet asli** (ada `operator_session` aktif dari tablet sungguhan): aksi status/breakdown datang dari tablet lewat web, simulator cuma mengikuti (misal berhenti saat breakdown). Perintah dispatch untuk unit ini menunggu tombol "Terima" di tablet. Unit bertablet **tidak pernah bergerak atau ganti status sendiri**: geraknya mengikuti `set_status` dari tablet (login S04 = diam sampai P2H disetujui control room, lalu S06 = diam, Mulai kerja = Operasi lalu jalan ke titik muat) dan perintah yang diterima. Untuk unit ini simulator melewati jeda awal shift, ISHOMA otomatis, berhenti saat hujan, alat muat yang dinyalakan/dimatikan sendiri oleh `fleet_active`/`assign_fleet` (status fleet tetap berubah), `reset()` yang menjalankan ulang unit S04/S06, dan perbaikan otomatis. Saat perbaikan selesai web menutup sesi tablet dulu (`repaired`), jadi unit sampai di `repair` sebagai unit held: Standby S14 "Standby, unit siap", diam sampai operator login lagi + P2H. Operator yang mau istirahat/hujan memakai tombol Standby di tablet (S01, S12, S13).
- **Unit tanpa tablet asli**: simulator bertindak sebagai operator, otomatis "Terima" perintah setelah 4 sampai 10 detik (kirim aksi tiruan lewat `evt:ops` dengan `actor: 'sim_operator'`; di DB tetap dicatat `source = 'tablet'` karena di dunia nyata aksinya datang dari tablet). `status_set` dari `sim_operator` diabaikan worker selama unit punya sesi tablet asli, supaya pesan yang telat (Reset demo tepat sebelum login) tidak menimpa status dari tablet.
- **Unit ditahan (`held`)**: setelah operator tablet menyelesaikan shift atau sesinya habis, perintah `tablet` `{ attached: false, hold: true }` memarkir unit di standby S07 (tetap breakdown kalau sedang breakdown). Simulator tidak mencatat `status_set` untuk ini (web/worker yang mencatat). Unit held dilewati ISHOMA, cuaca, kejadian acak, dan auto-terima perintah, tidak diambil operator roster, sampai tablet login lagi (`attached: true`), `reset`, atau **shift berikutnya mulai**: di pergantian shift unit held dilepas (truk dan unit kerja masuk serah terima S04 30 menit lalu Operasi, unit `parked` kembali ke status awal master, mis. DT-305/306 Standby S06) dan operator crew baru login seperti biasa. Tablet terpasang atau unit ditahan membatalkan sesi simulasi unit itu (login tablet menutup sesi sim di web, `replaced`); tablet lepas tanpa tahan dan `reset` membuat operator roster langsung login lagi. Flag `held` ikut snapshot. Unit held yang sedang breakdown: setelah breakdown selesai (`repair`), unit tetap parkir di Standby S14 "Standby, unit siap" tanpa `status_set` dari simulator (worker yang mencatat S14 saat breakdown selesai, `statusAfterRepair`), tidak lanjut bekerja tanpa operator.
- **Pemandu arah tablet (S6)** tidak mengubah simulator: tablet membaca posisi dari telemetri biasa dan menghitung belokan sendiri dari rute. Tes `perjalanan haul penuh` (`packages/domain/src/graph.test.ts`) menjalankan truk tiap 8 m (sekitar 30 km/jam, 1 Hz, 3 m dari sumbu jalan) di semua rute `data/site/routes.json` dan memastikan tiap simpang yang >= 300 m dari awal rute diumumkan 300/100/sekarang tepat sekali, simpang yang lebih dekat diakhiri "sekarang", dan tidak ada pengumuman ganda.
- **Unit breakdown tidak bergerak**: selama fase `breakdown` simulator mengabaikan `go_to`, `set_status`, dan perintah dispatch yang diterima (perintah lama yang dikirim sebelum rusak lalu ditekan "Terima" sesudahnya); `assign_fleet` cuma pembukuan. Satu-satunya jalan keluar dari breakdown adalah `repair`.
- **Mesin saat perbaikan** (HM breakdown): selama breakdown, mesin mati sampai mekanik tiba (`repairSince` = jam LV mekanik tiba; perbaikan otomatis tanpa LV: lapor + 20 menit), lalu 8 menit bongkar, setelah itu hidup 4 menit tiap 12 menit (`repairTestRun`, deterministik dari waktu). HM telemetri cuma naik saat mesin hidup; worker menjumlah detiknya ke `breakdown.engine_seconds`. `repair` mematikan mesin dan mengosongkan `repairSince`.

## 10. Skenario demo (`data/master/demo-scenarios.json`)

Setiap skenario dijalankan lewat jalur yang sama dengan aksi asli (API dispatch, evt:ops, cmd:sim). Tidak boleh ada jalan pintas yang menulis langsung ke tabel turunan.

| ID                        | Yang dilakukan simulator/web                                                                                                                                                                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| SCN-01 Ban pecah KM 5     | Taruh DT-204 200 m sebelum KM 5,0 di rute angkut, biarkan jalan ke KM 5,0, berhenti, lalu kirim laporan breakdown B01 (atau tunggu Abel tekan di tablet kalau DT-204 dipegang tablet). Setelah 60 detik muncul saran tugaskan LV-02. |
| SCN-02 Overspeed HR-02    | Taruh DT-103 di E08 arah ke Simpang Tengah (kosong), naikkan speed ke puncak 52 km/jam selama 9 detik di batas 40.                                                                                                                   |
| SCN-03 Selisih BBM DT-106 | Atur baseline totalizer supaya terbakar sejak isi sebelumnya = 520 L, lalu catat isi ulang 640 L di Fuel Station. Worker yang menghitung selisih 18,8%.                                                                              |
| SCN-04 Hujan              | Cuaca hujan 180 detik: semua unit S01, broadcast BC01, lalu BC06 dan lanjut kerja.                                                                                                                                                   |
| SCN-05 Antri EX-02        | Kondisi dasar sudah membuat F2 antri dan F4 nunggu. Tombol ini memaksa worker mengevaluasi saran sekarang. Truk Breakdown/Maintenance tidak dihitung: kalau DT-204 masih rusak (SCN-01), saran cuma DT-209 (+49 BCM/jam).            |
| SCN-06 Aktifkan EX-05     | Panggil service dispatch: aktifkan F5, assign DT-305 & DT-306.                                                                                                                                                                       |
| SCN-07 Zona rawan longsor | Taruh LV-01 120 m di luar tepi `GF-RZ-WALL` yang paling dekat jalan, jalan lurus masuk 40 m, berhenti 30 detik, keluar. Alert sekitar 30 detik setelah tombol.                                                                       |
| SCN-08 Sinyal hilang      | DT-302 berhenti kirim 90 detik di Pit Utara, lalu kirim buffer.                                                                                                                                                                      |
| SCN-09 Peledakan          | Aktifkan `GF-RZ-BLAST`, broadcast BC03, unit di Pit Utara ke mulut pit & standby S08 selama 240 detik, lalu nonaktifkan & lanjut.                                                                                                    |
| SCN-10 Operator mengantuk | Dashcam DT-205 mengirim `dms: 'drowsy'` di sampel telemetri berikutnya. Worker membuat alert Fatigue operator Kritis (toast tetap + bunyi peringatan) atas nama operator yang login, terisi di Safety > Fatigue operator.            |

**Ganti alat muat (Cari pengganti excavator)**, tidak terpakai sejak 9 Des (tidak ada unit excavator): saat `fleets_changed` membawa fleet dengan excavator lain, excavator baru langsung ditaruh di titik muat fleet itu (tanpa animasi jalan, sama dengan Setting fleet) dan dinyalakan kalau sedang standby; truk antri muat sampai alat muat berstatus kerja. Excavator lama yang masih di titik itu pindah ke titik muat fleet nonaktif miliknya (mis. EX-05 kembali ke Area Front EX-05), kalau tidak ada digeser 40 m ke samping supaya ikon tidak menumpuk. Excavator yang tidak memuat fleet aktif berhenti sendiri (Standby S06).

**Reset ke kondisi awal**: web menutup penggantian excavator yang masih terbuka, mengembalikan F1 sampai F5 persis seed dan menonaktifkan fleet buatan dispatcher di DB, simulator memuat ulang fleet dari DB lalu mengembalikan assignment (dari DB, cadangan `units.json`), F5 nonaktif, perbaiki semua breakdown, akhiri standby skenario, nonaktifkan zona peledakan, tutup alert & saran yang dibuat skenario. Posisi unit lanjut dari posisi sekarang. Truk yang sedang menjalankan perintah jalan (ke titik, ke Workshop, ikut rute) ikut dibatalkan: belok di simpang berikutnya, kembali ke titik muat fleet (kosong) atau titik buang (bermuatan). Truk bertablet yang tidak Operasi tidak disentuh.

## 11. Determinisme

- PRNG ber-seed (`SIM_SEED`), satu stream per unit supaya menambah unit tidak mengubah perilaku unit lain.
- Dengan `SIM_START_TIME` + seed yang sama, warm-up menghasilkan kondisi yang sama (penting buat screenshot).

## 12. Target hasil (cek dengan `sim:check`)

Setelah 1 shift penuh, per fleet harus dekat (+-10%) dengan `fleets.json > calibration`: cycle time, MF, antri per rit, produksi per jam, ritase per truk. Total per shift kira-kira: OB ~11.600 BCM (target 12.500), batubara ~1.980 ton (target 2.000). Setelah SCN-05 disetujui, OB naik ~940 BCM per shift.

## 13. Beban semua unit bergerak (uji 1 Des 2026)

Tes beban beberapa site sekaligus: sesudah `make up` dengan minimal dua site aktif, jalankan `scripts/bench-sites.sh <menit>`. Hasilnya di `output/bench-sites-<waktu>.csv`, baris terakhir LULUS atau GAGAL. Memori bocor baru dinilai mulai 10 menit.

Diukur di MacBook Pro Apple M2, 8 core, RAM 16 GB, DB + Redis di Docker Desktop, worker + simulator `tsx` (dev), web `next start` (build produksi). Profil `wbn` waktu itu 302 unit (pagi 05.30 WIT, sekitar 120 unit bergerak: 37 ADT, 16 dozer, 30 support, sisanya diam; sejak 2 Des 122 unit ADT + EXC, sejak 9 Des 61 ADT saja; mbma 191 dump truck; belum diukur ulang), `bka` waktu itu 40 unit (sejak 9 Des 35, excavator dibuang). SSE diukur 60 detik login dispatcher, snapshot awal tidak dihitung. Main thread = persen waktu main thread browser (CDP `TaskDuration`) selama 30 detik di Site Monitor zoom seluruh site (13,6); "4x" = CPU browser diperlambat 4x (meniru laptop/PC TV kelas bawah).

| Ukuran                                     | wbn sebelum                                                | wbn sesudah                                    | bka sebelum      | bka sesudah      |
| ------------------------------------------ | ---------------------------------------------------------- | ---------------------------------------------- | ---------------- | ---------------- |
| Warm-up sampai worker live (shift ~11 jam) | 1.815 dtk (Fase 4)                                         | 152 dtk (344 dtk saat tes jalan bareng)        | 122 dtk (Fase 4) | 31 dtk           |
| SSE total / `units` (KB/detik)             | 56,2 / 55,4                                                | 9,3 / 8,5                                      | ~7 / 7,0 (7 Nov) | 2,3 / 2,0        |
| Unit per event `units`                     | 302                                                        | 43                                             | 40               | 10               |
| Snapshot awal SSE                          | 135 KB                                                     | 135 KB                                         | 19 KB            | 19 KB            |
| Main thread browser 1x / 4x                | 21% / 83 sampai 89% (8 sampai 13 frame > 50 ms per 30 dtk) | 15% / 39 sampai 56% (0 sampai 5 frame > 50 ms) | tidak diukur     | 13% / 42%        |
| Main thread zoom 15,5 (semua unit) 4x      | tidak diukur                                               | 66% (1 frame > 50 ms)                          | tidak diukur     | tidak diukur     |
| CPU worker / simulator / web (rata-rata)   | 6% / 1% / 2%                                               | 8% / 1% / < 1%                                 | tidak diukur     | 2% / 0,4% / < 1% |
| RSS worker / simulator / web               | 260 / 142 / 119 MB                                         | 247 / 110 / 77 MB                              | tidak diukur     | 227 / 89 / 77 MB |
| Perintah Redis per detik                   | 478                                                        | 476                                            | tidak diukur     | 81               |

Satu run 4x wbn sesudah punya satu frame 3 detik (tidak terulang di run berikutnya, dicatat sebagai pencilan). Pergantian shift (S04 30 menit) SSE turun ke ~1,7 KB/detik karena hampir semua unit diam.

Yang diubah, urut tangga di rencana nikel Fase 6:

1. **Warm-up**: `shiftAtIn` di-cache per jadwal (`packages/domain/src/shift.ts`; TZDate tiap sampel makan 65% CPU worker saat mengejar data), histori warm-up dikirim tiap 10 detik sampai 15 menit terakhir (bagian 1). Worker sekarang dibatasi tulis DB (`pt.flush` di log progres), bukan CPU.
2. **(a) unit diam tidak kirim update**: worker mengirim di event `units` cuma unit yang berubah sejak terakhir dikirim (`apps/worker/src/live-delta.ts`); unit diam yang bergeser < ~3 m (noise GPS) memakai posisi lama. Klien baru tetap dapat semua unit dari snapshot. Ini sudah cukup: SSE 9,3 KB/detik di bawah batas baru 25 KB/detik (docs/04-architecture.md bagian 11).
3. **(b) support tiap 5 detik** dan **(c) kirim field yang berubah saja**: tidak dikerjakan, SSE sudah di bawah batas.
4. **(d) loop peta lebih jarang saat zoom jauh**: dikerjakan karena beban browser, bukan SSE. Biaya utama di browser adalah render MapLibre per `setData`, bukan ukuran data. Untuk site > 100 unit dan zoom < 14,5 loop peta 10 fps, bukan 20 (`FAR_MINZOOM`, `FAR_FRAME_MS` di `components/map/site-map.tsx`); semua unit tetap digambar (keputusan Abel 1 Des: unit pendukung tampil semua; versi awal menyembunyikan unit support di zoom jauh). bka (waktu itu 40 unit, sekarang 35) tidak berubah. Sesudahnya (1 Des sore) loop peta live memakai `promoteId` + `updateData` (cuma unit yang berubah dikirim), lihat `docs/04-architecture.md`; peta tablet masih `setData`. Angka bagian 13 diukur sebelum perubahan ini, belum diukur ulang. Sejak itu juga worker menghitung `liteUnits` sekali per tick dan menulis `live:unit:{id}` hanya untuk unit yang berubah + tulis ulang penuh tiap 60 dtk (`apps/worker/src/main.ts`), jadi "Perintah Redis per detik" di tabel sekarang lebih tinggi dari aslinya.

Server demo: spesifikasinya belum diketahui. Proses server (worker + simulator + web) memakai < 10% satu core M2 dan ~450 MB RAM saat live, jadi beban live 302 unit (wbn lama) kecil. Yang berat adalah warm-up setelah start/restart: worker menulis ~1,3 juta pesan ke DB dalam 2,5 sampai 6 menit (Postgres sibuk). Server yang dulu sempat CPU 100% / RAM 3 GB kemungkinan besar sedang warm-up atau build image; kalau core-nya 2 vCPU atau kurang, perkirakan warm-up wbn 2 sampai 3x lebih lama dari angka di atas. Selama warm-up worker tetap mengirim posisi unit tiap detik (jam simulasi yang sedang dikejar), jadi peta tidak kosong: unit terlihat bergerak cepat lalu normal begitu `live: true`. KPI dan alert baru akurat setelah itu, jadi sebelum demo tetap nyalakan stack minimal 10 menit lebih awal dan cek log worker `live: true`. Browser yang dipakai demo (laptop/PC TV) lebih menentukan kelancaran peta daripada server.
