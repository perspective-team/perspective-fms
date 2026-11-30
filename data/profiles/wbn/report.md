# Laporan bersih-bersih data WBN

Dibuat oleh `tools/wbn/build_wbn.py` dari `data/source/wbn`. Jangan edit manual: jalankan ulang `make wbn-data`.

## LIST UNIT
- Baris data: 281. Unit unik: 280.
- `ADT 140` dobel, baris kedua dibuang (sama: True).
- `LV SANY X97` tanpa TYPE UNIT/departemen/area: dianggap LIGHT VEHICLE (dari namanya).

## Daily Prod -> production.json
- Baris data: 16286 masuk, 16285 keluar. Tanggal 2026-10-29 s/d 2026-11-25 (nama file bilang 27 Nov, data berhenti 25 Nov).
- Dibuang (trip = 0): 2026-11-14 N/S EXC 216 -> ADT 108, WASTE AKSES_TOS_BLB_11.
- Trip: 62967 sumber, 62967 keluar. Ton (WBN): 2,046,427.5 sumber, 2,046,427.5 keluar (self-check lulus; semua baris Ton (WBN) = trip x 32,5).
- Kolom Capacity selalu [33.984] t (kolom Ton = trip x 33,984). Kita pakai 32,5 (ton_wbn); ton asli disimpan di ton_raw.
- **Catatan:** volume di sheet `MTD Outlook` file revenue dihitung dari kolom Ton (33,984 t/trip) / faktor, jadi BCM kita (32,5 t/trip) sekitar 4,4% lebih rendah dari angka Outlook klien.
- Kolom Dome ID selalu kosong ({None}): dibuang. Kode dome ada di kolom NG (`ng`).
- Pit `BLB5` jadi `BLB05`. `status_block` CLOSE BLOCK jadi CLOSE; `status_dome` CLOSE DOME / 'CLOSE ' jadi CLOSE. Remarks '-' jadi null.
- Material BIOMASS (remarks None) jadi WASTE: 1 baris.
- Material WASTE (remarks QUARRY) jadi QUARRY: 3100 baris.
  - QUARRY dipisah dari WASTE karena profil punya material QUARRY sendiri (faktor sama 2,11). BIOMASS (1 baris, block BIOMASS, dibuang ke WD_11) dihitung sebagai WASTE. Material asli ada di `material_raw`.
- Nama dump yang dirapikan:
  - `AKSES_ TOS_TF_STM_04` -> `AKSES_TOS_TF_STM_04` (1 baris)
  - `AKSES_LOADING_ POINT` -> `AKSES_LOADING_POINT` (5 baris)
  - `AKSES_REKLAMASI_AREA23` -> `AKSES_REKLAMASI_AREA_23` (2 baris)
  - `AKSES_RUMAH SAMPEL` -> `AKSES_RUMAH_SAMPEL` (3 baris)
  - `REKLAMASI_AREA23` -> `REKLAMASI_AREA_23` (13 baris)
  - `TOS_TF_PP_07` -> `TOS_TF_PPP_07` (21 baris)
- Trip per material: {'WASTE': 21825, 'SAP': 13556, 'LIM': 12851, 'QUARRY': 10685, 'LAM': 3124, 'TOPSOIL': 926}.
- Pit: {'BLB12': 7054, 'TF5': 3868, 'BLB10': 2636, 'BLB05': 1247, 'BLB09': 939, 'TF9': 541}. Dump unik: 72.

## HM -> hour-meter.json
- Baris data: 13776 masuk, 13776 keluar (tidak ada yang dibuang). Unit: 267.
- Standby negatif (pembulatan) di-clamp ke 0: 48 baris.
- Unit dengan lebih dari 1 baris per shift (`split: true`, semua baris disimpan): 14 baris, [('ADT 117', '2026-11-02', 'DS'), ('ADT 117', '2026-11-23', 'NS'), ('ADT 118', '2026-11-02', 'DS'), ('ADT 118', '2026-11-23', 'NS'), ('ADT 126', '2026-11-02', 'DS'), ('ADT 126', '2026-11-23', 'NS'), ('DTH 1113', '2026-11-18', 'DS')].
- Baris (bukan split) dengan WH + BD + standby != 12 jam (toleransi 0,05): 0.
- Justifikasi breakdown: tanda kutip pembuka/penutup dari Excel dibuang, baris dipertahankan (newline).

## Fuel -> fuel.json
- Baris data: 5739 masuk, 5739 keluar. Liter: 1,389,310.0 sumber = 1,389,310.0 keluar (self-check lulus).
- Baris tanpa HM pengisian: 10. Baris tanpa liter: 0.
- Kolom FUEL RATE dibuang (dihitung ulang sendiri). TYPE UNIT '#N/A' jadi null.
- Lokasi isi: 114 nilai asli jadi 86. Perubahan:
  - `BELAKANG WORKSHOP` -> `BELAKANG WS` (5)
  - `BLB 4` -> `BLB 04` (1)
  - `BLB 5` -> `BLB 05` (152)
  - `BLB 9` -> `BLB 09` (87)
  - `JALAN 09` -> `JL 09` (8)
  - `JL 9` -> `JL 09` (184)
  - `JLN 9` -> `JL 09` (5)
  - `JALAN 21` -> `JL 21` (11)
  - `JLN 21` -> `JL 21` (30)
  - `JLN 21 LAMA` -> `JL 21 LAMA` (3)
  - `MES` -> `MESS` (92)
  - `MES BIRIBIRI` -> `MESS BIRIBIRI` (2)
  - `MES LB` -> `MESS LIMBER` (6)
  - `MES LIMBER` -> `MESS LIMBER` (17)
  - `99` -> `None` (1)
  - `P.WORKSHOP` -> `PLATFORM WS` (17)
  - `P.WS` -> `PLATFORM WS` (6)
  - `PLAT WS` -> `PLATFORM WS` (7)
  - `PLT WS` -> `PLATFORM WS` (34)
  - `PLT.WS` -> `PLATFORM WS` (8)
  - `KUARI` -> `QUARRY` (17)
  - `TODU 03` -> `TOFU 03` (2)
  - `TOFU 3` -> `TOFU 03` (19)
  - `TOFU 4` -> `TOFU 04` (2)
  - `TODU 05` -> `TOFU 05` (1)
  - `TOFU 5` -> `TOFU 05` (142)
  - `TOFU 7` -> `TOFU 07` (2)
  - `TF 09` -> `TOFU 09` (6)
  - `TOFU 9` -> `TOFU 09` (71)
  - `TOS 1` -> `TOS 01` (24)
  - `TOS 1 RIM` -> `TOS 01 RIM` (9)
  - `TOS 2` -> `TOS 02` (9)
  - `TOS 3` -> `TOS 03` (2)
  - `TOS 4` -> `TOS 04` (10)
  - `TOS 5` -> `TOS 05` (1)
  - `TOS 7` -> `TOS 07` (5)
  - `TOS 7 PP` -> `TOS 07 PP` (12)
  - `TOS 9` -> `TOS 09` (4)
  - `WORKSHOP` -> `WS` (29)

## Estimasi Revenue -> target
- `MTD Outlook` baris 5 PLAN (TOFU - BLB, BCM/bulan): SAP 591,097.5, LIM 207,682.9, WASTE 653,547.7.
- `Resume` VOLUME PLAN Limber (BCM/bulan): WASTE 386,078.4, LIM 122,687.1, SAP 349,186.4.
- Target per shift = plan bulanan / 60. Ore (LIM/SAP) diubah ke WMT = BCM x faktor; waste tetap BCM. Target aktif site = TOFU - BLB (pit di Daily Prod cuma TF*/BLB*). Plan Limber disimpan di `targets.plan_by_area`.

## P2H -> p2h-templates.json
- P2H-ADT: FR.STM.MO-001 rev 003 (10 Maret 2025), 3 seksi, 32 item, kode {'A': 12, 'AA': 20}, kelas ['adt'].
- P2H-DTH: FR.STM.MO-002 rev 003 (10 Maret 2025), 3 seksi, 27 item, kode {'A': 12, 'AA': 15}, kelas ['dump_truck', 'water_truck', 'fuel_truck', 'support', 'manhaul'].
- P2H-EXC: STM.FR.MO.PROD-003 rev 00 (01 Mei 2017), 4 seksi, 34 item, kode {'B': 23, 'C': 5, 'A': 6}, kelas ['excavator'].
- P2H-DOZER: STM.FR.MO.PROD-004 rev 00 (01 Mei 2017), 4 seksi, 34 item, kode {'B': 23, 'C': 5, 'A': 6}, kelas ['dozer', 'grader', 'wheel_loader', 'compactor'].
- **Peringatan:** isi item PROD-004 (Bulldozer/MG/WL/VB) di kedua file identik dengan PROD-003 (Excavator-Breaker). Kelihatannya salah salin di Excel klien. Dipakai apa adanya + `source_warning`.
- Form 2017 PROD-001 (ADT lama) tidak dipakai: sudah diganti FR.STM.MO-001 rev 003.
- Kode bahaya beda arti: form baru AA = stop operasi, A = perbaiki 1 x 24 jam; form 2017 A = stop, B = 1 shift, C = check mingguan. Arti per template ada di `danger_codes[*].action`.
- Tidak ada template P2H untuk light_vehicle, tower_light, genset (dan support selain service truck) di data klien.
- Typo yang dibetulkan di `label` (11 item, `label_raw` tetap asli): `CISEL BREAKER ( KHUSUS BREAKER )` -> `CHISEL BREAKER ( KHUSUS BREAKER )`; `FRAME / CHASIS DAN BAUT FRAME` -> `FRAME / CHASSIS DAN BAUT FRAME`; `FUNGSI ALARM FATIQUE` -> `FUNGSI ALARM FATIGUE`; `FUNGSI RADIO KOMUNIKASI ( RIQ )` -> `FUNGSI RADIO KOMUNIKASI ( RIG )`; `FUNGSI SWITCH AKTIV PEDAL BREAKER` -> `FUNGSI SWITCH AKTIF PEDAL BREAKER`; `FUNGSI WIPER ( PEMBERSI KACA )` -> `FUNGSI WIPER ( PEMBERSIH KACA )`; `KONDISI APAR / FIRE SUPPRESION` -> `KONDISI APAR / FIRE SUPPRESSION`; `LEVEL OLI HYDROULIC` -> `LEVEL OLI HYDRAULIC`; `LEVEL OLI STERING` -> `LEVEL OLI STEERING`; `SEMUA CONTROL PANEL DASHBORD` -> `SEMUA CONTROL PANEL DASHBOARD`; `TRACKSHOE,LINK,ROLLER,IDDLER DAN BAUT` -> `TRACKSHOE,LINK,ROLLER,IDLER DAN BAUT`

## Unit tambahan (tidak ada di LIST UNIT)
- `BD 5007` (dari HM): BULLDOZER (jenis terbanyak prefix BD di LIST UNIT).
- `BD 5008` (dari HM): BULLDOZER (jenis terbanyak prefix BD di LIST UNIT).
- `CT 05` (dari Fuel): CRANE TRUCK (jenis terbanyak prefix CT di LIST UNIT).
- `D 97` (dari Fuel): ?? (tidak diketahui).
- `D 101` (dari Fuel): ?? (tidak diketahui).
- `D 124` (dari Fuel): ?? (tidak diketahui).
- `EXC 71` (dari HM): EXC 30T (jenis terbanyak prefix EXC di LIST UNIT).
- `EXC 79` (dari HM): EXC 30T (jenis terbanyak prefix EXC di LIST UNIT).
- `EXC 3009` (dari Fuel): EXC 30T (jenis terbanyak prefix EXC di LIST UNIT).
- `FB 001` (dari Fuel): ?? (tidak diketahui).
- `FT 09` (dari HM): FUEL TRUCK (jenis terbanyak prefix FT di LIST UNIT).
- `GN 28` (dari HM): GENSET (jenis terbanyak prefix GN di LIST UNIT).
- `GN 87` (dari HM): GENSET (jenis terbanyak prefix GN di LIST UNIT).
- `GN 88` (dari Fuel): GENSET (jenis terbanyak prefix GN di LIST UNIT).
- `LB T004` (dari Fuel): LOWBOY (jenis terbanyak prefix LB di LIST UNIT).
- `LV 1505` (dari Fuel): LIGHT VEHICLE (jenis terbanyak prefix LV di LIST UNIT).
- `LV 8147` (dari HM): LIGHT VEHICLE (jenis terbanyak prefix LV di LIST UNIT).
- `MH 23` (dari HM): MANHAUL (jenis terbanyak prefix MH di LIST UNIT).
- `MO 76` (dari Fuel): ?? (tidak diketahui).
- `TS 11` (dari HM): TYRE TRUCK (jenis terbanyak prefix TS di LIST UNIT).
- `WF WS TOFU` (dari Fuel): WATER FILL (jenis terbanyak prefix WF di LIST UNIT).
- `WT 32` (dari HM): WATER TRUCK (jenis terbanyak prefix WT di LIST UNIT).

## Operator -> operators.json
- Baris HM dengan nama: 7031; berisi lebih dari 1 nama: 1309. Nama unik setelah dipecah & dirapikan: 639.
- Ejaan yang digabung (beda spasi/titik saja): 22: MUH ISKANDAR YASIN = MUH. ISKANDAR YASIN; H. MAHFUDZ = H.MAHFUDZ; JUNAIDI M. A MAHU = JUNAIDI M. A. MAHU = JUNAIDI M.A. MAHU; TAMRIN HI NOH S.PD = TAMRIN HI.NOH. S.PD = TAMRIN HI.NOH.S.PD; FIKRAM M ALI = FIKRAM M. ALI; MOHAMAD RIVALDI POTABUGA = MOHAMAD RIVALDIPOTABUGA; RENALDI JURGEN MANARISIP = RENALDI JURGENMANARISIP; TEDDY D. A TEWU = TEDDY D. A. TEWU; YANNI T. S YACUB = YANNI T. S. YACUB; FEBRIAN VIDI JANDRI GUMOGAR = FEBRIAN VIDIJANDRI GUMOGAR; MUH . ACHWAL WAHYUDIN = MUH. ACHWAL WAHYUDIN = MUH.ACHWAL WAHYUDIN; ANDI M. I. STENLY DINAR = ANDI M.I. STENLY DINAR; ADE PUTRA LESMANA = ADEPUTRA LESMANA; MUH MUSLIMIN AHMAD = MUH. MUSLIMIN AHMAD; MUH ASLAM = MUH. ASLAM ...
- Isi kolom nama yang bukan nama orang (dibuang): {'PD': 2}.
- Tanpa penggabungan ejaan: 665 nama; setelah digabung: 639.
- Nama pendek/aneh (dibiarkan, cek manual): ['ADIT', 'ALFA', 'AMIR', 'ARIS', 'DEDI', 'ESA', 'OKTA', 'RAJU'].
- PIN demo semua operator 1234 (sama seperti data/master/operators.json). employee_no dikarang dari nomor id (WBN-0001). crew = slot roster operator itu (lihat Roster); operator tanpa roster: A kalau lebih sering di shift DS, selain itu B. role driver untuk truk/LV/manhaul/support, operator untuk alat berat.

## Fleet -> fleets.json
- Dari Daily Prod 2026-11-25: 17 fleet (loader), 49 ADT.
- ADT yang melayani lebih dari 1 loader di hari itu (16): masuk fleet tempat trip-nya paling banyak. {'ADT 149': {'EXC 248': 16, 'EXC 187': 31}, 'ADT 165': {'EXC 248': 73, 'EXC 290': 2}, 'ADT 163': {'EXC 289': 52, 'EXC 248': 4}, 'ADT 66': {'EXC 246': 33, 'EXC 287': 4, 'EXC 288': 12}, 'ADT 148': {'EXC 246': 2, 'EXC 179': 48}, 'ADT 63': {'EXC 283': 2, 'EXC 282': 55}, 'ADT 118': {'EXC 283': 6, 'EXC 282': 57}, 'ADT 91': {'EXC 283': 6, 'EXC 282': 48}, 'ADT 116': {'EXC 288': 42, 'EXC 282': 22, 'EXC 248': 4}, 'ADT 147': {'EXC 187': 20, 'EXC 179': 34}, 'ADT 85': {'EXC 187': 3, 'EXC 175': 26, 'EXC 181': 15}, 'ADT 90': {'EXC 175': 33, 'EXC 181': 22}, 'ADT 80': {'EXC 175': 25, 'EXC 181': 16}, 'ADT 16': {'EXC 243': 13, 'EXC 3012': 45}, 'ADT 26': {'EXC 243': 17, 'EXC 3012': 11, 'EXC 206': 20}, 'ADT 2002': {'EXC 243': 23, 'EXC 3012': 44}}
- node/geofence/rute masih `TODO-*` (Fase 4).

## Model -> equipment-models.json
- 30 model generik, satu per TYPE UNIT. Merek/tipe asli tidak ada di data (brand `Generik`). Ukuran dari sheet `Dayrate MTD` (ADT 45T, DT 30T, EXC 20/30/40/50T, Motor Grader 260 HP, Vibratory Roller 12T).
- Konsumsi BBM `fuel.working_lph` = total liter Fuel / total WH HM per jenis (idle 20%, max 150%, return_ratio 0,5: asumsi). tank_l = isi terbesar sekali isi, dibulatkan ke atas per 50 L (perkiraan kasar).
- Payload ADT: 32.5 t/trip (WMT untuk LIM/SAP/LAM, BCM = ton / faktor untuk WASTE/TOPSOIL/QUARRY). DTH 30T: 30 t (asumsi, DTH tidak ada di Daily Prod). Kecepatan hauler, bucket, cycle, passes: asumsi kasar untuk simulator.

## Unit -> units.json
- 302 unit (280 LIST UNIT + 22 tambahan). Per kelas: {'adt': 61, 'excavator': 61, 'tower_light': 38, 'light_vehicle': 33, 'support': 27, 'dozer': 23, 'genset': 14, 'dump_truck': 11, 'fuel_truck': 9, 'water_truck': 6, 'manhaul': 6, 'grader': 5, 'compactor': 5, 'wheel_loader': 3}.
- Unit tanpa model (jenis tidak diketahui, kelas support): ['D 97', 'D 101', 'D 124', 'FB 001', 'MO 76'].
- status_hint: {'scrap': 10, 'demob': 1} dari Remarks HM (PLAN SCRAP / plan peremajaan = scrap, DEMOB KE HJM = demob).
- hm_start = HM Akhir terbesar di HM (kalau tidak ada: HM pengisian terbesar di Fuel, lalu 0). initial.status dari baris HM terakhir (WH > 0 operating, BD > 0 breakdown, selain itu standby). initial.node = null: diisi Fase 4.
- Roster: A = operator paling sering di shift DS unit itu, B = paling sering di NS (beda orang), dan satu operator paling banyak satu slot roster di seluruh site, crew operator = slot itu (klaim dengan jumlah shift terbanyak menang, unit yang kalah pakai operator aslinya berikutnya). Kalau habis: operator unit itu dari shift lain, lalu operator kelas yang sama yang belum dipakai di crew itu, lalu operator mana saja (deterministik dari hash id). Jumlah slot per sumber: {'asli': 312, 'asli:silang': 14, 'pool:kelas': 97, 'pool:semua': 181}.
- devices: IMEI palsu (86 + 13 digit hash id), FFM/DCM/TAB dikarang dari id.

## Site -> site.json + commodity-profiles.json
- Target per shift: {'SAP': 18324.0, 'LIM': 5676.7, 'WASTE': 10892.5} (ore WMT, waste BCM). Strip ratio plan 0.45 BCM/WMT.
- Fuel ratio aktual (dipakai sebagai target): {'WASTE': 1.03, 'TOPSOIL': 1.03, 'QUARRY': 1.03, 'LIM': 0.49, 'SAP': 0.49, 'LAM': 0.49}.
- schedule, availability, rules: disalin dari site batubara (tidak spesifik batubara). Peta (`map_meta`) menunjuk `data/profiles/wbn/site/site-meta.json` yang dibuat Fase 4.
- Profil `nickel_wbn` ditulis ke `data/profiles/wbn/commodity-profiles.json` (bentuk sama dengan data/master). Ada field tambahan `kind`, `waste_materials`, `payload_t_per_trip`. Nama LAM belum diketahui.

## Self-check (assert, semua lulus)
- Total trip dan ton_wbn production = sumber dikurangi baris yang dibuang.
- Total liter fuel = sumber.
- Semua loader/hauler di production dan semua unit di HM/Fuel ada di units.json.
- Roster A/B setiap unit ada di operators.json, A != B, dan tidak ada operator dobel dalam satu crew. Fleet: loader excavator, truk ADT.
- Template P2H ADT 32 item, DTH 27 item; salinan form 2017 di kedua file identik.
