# Daftar unit + halaman detail unit (U-3): rancangan

Tanggal: 12 Nov 2026. Sumber: brainstorming dengan Abel (12 Nov dini hari), `docs/14-feedback-meeting-8-nov.md` bagian 7b (U-3), `docs/15-site-editor-meeting-12-nov.md` bagian A.8.
Mockup yang dipilih Abel (tidak di-commit): susunan detail **C** (kiri live, kanan tab), daftar **A** (tabel).

Tanda: **[Abel]** = diputuskan Abel. **[Claude]** = keputusan Claude, Abel tidak menolak saat dibacakan atau belum dibacakan. Sisanya bebas untuk builder.

## 1. Maksud

Dispatcher, supervisor, dan tim maintenance butuh satu tempat untuk "semua data satu unit": sekarang lagi apa, kinerjanya, fuel, keselamatan, perawatan, dan riwayatnya. Saat ini data itu tersebar (panel Armada di Peta Live, Master Data > Unit, dialog Riwayat, laporan). Halaman ini juga bahan pitching: kelihatan seperti FMS asli yang datanya lengkap dan gampang dibaca.

## 2. Tujuan, bukan tujuan, anti tujuan

Tujuan:
- Menu baru **Unit**: tabel semua unit (38) yang live, bisa dicari, disaring, diurutkan, di-export. [Abel]
- Halaman detail per unit `/units/[id]`: kiri kondisi live, kanan 5 tab data per periode. [Abel]
- Data: identitas (termasuk **HM total**), live, kinerja, fuel, keselamatan, perawatan (termasuk **HMBD** tiap breakdown), riwayat. [Abel]

Bukan tujuan (sesi ini):
- Edit data unit (tetap di Master Data).
- Level isi tangki fuel (tidak ada datanya: live cuma `fuelLph`, telemetri cuma totalizer).
- Bandingkan beberapa unit berdampingan, target per unit, cetak PDF.
- Site Monitoring / Site Editor / waypoint / pemandu arah (`docs/15` langkah 2 sampai 5).

Anti tujuan (gagal walau jalan):
- Tabel berdempet dan bikin pusing. [Abel]
- Urutan baris loncat sendiri tiap status unit berubah. [Claude]
- Status cuma warna tanpa label.
- Dua tempat berisi riwayat yang sama (dialog Riwayat lama + tab Riwayat). [Claude]
- Browser polling DB tiap detik; `operator.sim_profile` bocor ke klien.

## 3. Halaman daftar `/units`

- Menu **Unit** di grup Monitoring, kunci akses baru `units`. Default role yang boleh = role yang boleh `live`. [Claude] Ikon menu dipilih builder (lucide).
- **Atas: 4 kotak hitungan** Operasi, Delay, Standby, Breakdown (pengelompokan status sama dengan panel Armada Peta Live; status lain seperti offline ikut kelompok yang dipakai panel Armada). Klik kotak = saring tabel ke status itu, klik lagi = lepas. [Claude]
- **Penyaring:** kotak cari (kode unit atau nama operator), chip jenis (Semua, Hauler, Excavator, Support; dari `unit.class`), pilihan fleet. [Abel]
- **Kolom:** Unit (kode tebal + model), Status (ikon/label + alasan pendek), Operator (yang login, "-" kalau tidak ada), Fleet, Rit (shift ini), Produksi (shift ini, BCM atau ton sesuai material), HM, Fuel shift (liter terpakai shift ini). [Abel, kolom Fuel diganti Claude karena level tangki tidak ada datanya]
- Semua kolom bisa diurutkan. **Urutan dibekukan:** baris hanya pindah saat user klik header atau ganti saringan; perubahan live cuma mengganti isi sel. [Claude]
- **Tampilan:** baris lega (tinggi sekitar 48 px, padding sel horizontal 16 px), **belang tipis selang-seling** (zebra) lewat token, hover lebih terang, kepala tabel lengket. [Abel] Tambah token zebra di `globals.css` + `docs/06-design-system.md` kalau belum ada yang cocok; tidak ada hex di komponen.
- Klik baris (atau Enter saat fokus) = buka `/units/[id]`. Baris berupa link supaya bisa buka di tab baru.
- Tombol **Export Excel** (snapshot isi tabel sesuai saringan). [Claude]
- State memuat, kosong (saringan tidak cocok, ada tombol hapus saringan), error.
- Sumber data:
  - Master: `GET /api/units` (`useUnitsMaster`).
  - Live: store (`useUnitsField('st' | 'rs' | 'rit' | 'fl' | 'hm' | ...)`), langganan per field.
  - Produksi + fuel shift: endpoint ringkasan shift per unit baru (pakai `cyclesByUnit` + `fuelByUnit` untuk jendela shift berjalan), dimuat ulang tiap 60 detik atau saat event ritase. Bukan tiap detik.
  - Nama operator dari `operatorId` lewat data operator yang sudah dipakai halaman lain (tanpa `sim_profile`).

## 4. Halaman detail `/units/[id]`

URL sendiri, bisa dibagikan, tombol Back normal. Tab dan periode disimpan di query (`?tab=kinerja&period=shift`). [Claude] Unit tidak ditemukan = halaman 404 rapi dengan link balik ke daftar.

### 4a. Kolom kiri (selalu live) [Abel]

- Identitas: kode, merek + model, tahun, kelas/peran, payload nominal, **HM total** (live `UnitLive.hm`; kalau unit belum kirim telemetri, HM terakhir dari DB), **HMBD** (S7: HM saat breakdown terakhir dilaporkan, `hmBreakdown` dari `GET /api/units/:id`, "-" kalau belum pernah).
- Sekarang: status + alasan + sejak kapan, aktivitas siklus, Bermuatan/Kosong (pakai `load-badge`), speed / batas, operator + jam login, fleet + excavator pasangan, fuel L/jam sekarang.
- **Peta mini** posisi unit (diam di unit, tanpa interaksi berat) dengan ikon unit asli yang sama dengan Peta Live (S7: jenis alat + status + muatan + arah; render ulang cuma kalau bergeser > ~4 m atau status/muatan berubah). Klik = buka Peta Live dengan unit itu terpilih dan diikuti: Peta Live mulai membaca `?unit=ID` lalu `useLive.select(id, true)`. [Claude]
- Kolom kiri setinggi layar (menggantikan S7 "setinggi kolom kanan"): kartu kiri `sticky` setinggi viewport dan menggulir sendiri, cuma kolom kanan yang ikut gulir halaman. Di tab Kinerja grafik waktu per fase siklus selebar penuh (`xl:col-span-2`).
- Tombol: Chat, Dispatch, Playback (link yang sudah ada di `unit-detail.tsx`).

### 4b. Pilihan periode [Claude]

Di atas tab, berlaku untuk semua tab: **Shift ini, Hari ini, Kemarin, 7 hari, 30 hari**. Waktu ditampilkan WITA, hitung pakai helper shift/waktu `packages/domain`. Tab Riwayat berbasis hari: "Shift ini" ditampilkan sebagai Hari ini.

### 4c. Tab kanan [Abel untuk isi, Claude untuk rincian]

1. **Kinerja:** kartu Ritase, Produksi, Rit/jam, waktu siklus rata-rata; PA, MA, UA, EU (`computeTimeModel` dari `stateTotals`); jam Operasi/Standby/Delay/Breakdown; grafik waktu siklus rata-rata per fase (antri muat, muat, angkut, antri buang, buang, kembali; dari `cycle`, termasuk `queue_dump_s`); untuk 7/30 hari grafik ritase per hari. Excavator: produksi = volume yang dimuat ke truk, tanpa rit sendiri.
2. **Fuel:** total liter, L/jam, L/BCM (fuel terpakai dibagi volume periode yang sama), fuel saat idle, grafik per jam (shift/hari) atau per hari (7/30), daftar isi fuel (`refuel_event` per unit: jam, liter, HM).
3. **Keselamatan:** jumlah + daftar overspeed (jam, lokasi, speed / batas), alert kelelahan, P2H per sesi login (jam, operator, hasil, item yang gagal), cek bugar selamat per sesi.
4. **Perawatan:** daftar breakdown (kategori, keterangan, dilaporkan, selesai, lama, **HMBD** = `hm_at_report`, HM selesai, jam mesin saat perbaikan = kolom `breakdown.engine_seconds` yang sudah ada [Claude], status); **MTBF** (jam kerja dibagi jumlah breakdown; jam kerja = operasi + delay, ikut `docs/03-domain-mining.md` dan `workH` yang sudah ada [Claude]) dan **MTTR** (rata-rata lama perbaikan) unit ini di periode itu. Rumus MTBF/MTTR per unit = fungsi murni baru di `packages/domain` + unit test. Kalau belum ada breakdown di periode itu, tampil "Belum ada breakdown" bukan angka aneh.
5. **Riwayat:** isi dialog Riwayat sekarang (`components/live/unit-history.tsx`: bar status per hari, total per status, kejadian, breakdown, operator) dipindah ke tab ini, plus tombol Playback.

Tiap tab: state memuat, kosong, error. Tab dimuat saat dibuka saja.

**Hak akses per tab [Abel]:** tiap tab ikut kunci akses menu aslinya, supaya pengaturan Akses tetap berlaku dan tidak ada jalan pintas. Kinerja = `production`, Fuel = `fuel`, Keselamatan = `safety`, Perawatan = `maintenance`, Riwayat = `live`. Tab yang tidak boleh dibuka disembunyikan, dan endpoint-nya mengecek kunci yang sama (bukan cuma `units`). Kolom kiri live + halaman daftar butuh `units`. Tombol Playback cuma tampil kalau boleh `playback`. Kolom Produksi dan Fuel shift di tabel daftar disembunyikan untuk role tanpa `production` / `fuel`. SSE live dipakai halaman ini: kalau `/api/stream` dijaga `live`, role dengan `units` juga boleh. Tes per role di e2e dan `access.service.test.ts`.

## 5. Perubahan di tempat lain

- Peta Live `components/live/unit-detail.tsx`: tombol **Riwayat** (dialog) diganti **Buka detail** ke `/units/[id]`. [Claude] Dialog `UnitHistoryButton` dihapus kalau sudah tidak dipakai; `e2e/unit-history.spec.ts` ikut diubah.
- Peta Live membaca `?unit=` (lihat 4a).
- Kunci akses baru `units`: ikuti pola commit `7cb4ec3` (attendance): `packages/shared/src/access.ts` + tes, `apps/web/src/lib/nav.ts` + tes, `components/shell/menu-icons.ts`, `lib/i18n/en.ts`, `data/master/users.json`, migration baru isi `role_access`, `access.service.test.ts`.

## 6. Backend (yang sudah ada vs baru)

Sudah ada, dipakai ulang: `GET /api/units`, `GET /api/units/:id` (statistik shift), `GET /api/units/:id/history`, `GET /api/units/:id/track`, `stateTotals`, `breakdownHistory`, `ritasePerDay`, `cyclesForUnit`, `cyclesByUnit`, `fuelByUnit`, `fuelHourlyUnit` (`GET /api/fuel/units/:id/hourly`), `computeTimeModel`, `buildWorkbook` (Excel).

Baru (semua lewat modul `units`, lapisan route, controller (Zod + `requireAccess('units')`), service, repository; SQL parameterized):
- Ringkasan shift per unit untuk tabel daftar + export Excel.
- Per tab detail: kinerja, fuel, keselamatan, perawatan untuk satu unit + periode. Query yang sekarang cuma se-site (`refuels`, `overspeeds`, `fatigueEvents`, P2H/fit_check per sesi) dapat filter `unit_id`.
- Rata-rata per fase siklus per unit (belum ada agregasinya).
- Pembagian endpoint (satu per tab atau digabung) bebas untuk builder.

Tidak ada perubahan skema selain migration `role_access`. Kalau builder butuh kolom/index baru, itu migration baru, jangan edit yang lama.

## 7. Batasan

- Stack, lapisan, token warna, `tr()` + `lib/i18n/en.ts`, format angka dari `packages/domain`, `tabular-nums` untuk angka live, tanpa em dash/en dash, sentence case (CLAUDE.md proyek).
- Grafik ECharts: jenis baru didaftarkan di `lib/charts/echarts-setup.ts`.
- Peta mini: maksimal 20 fps dan cuma render kalau unit bergerak; jangan `backdrop-blur` di atas peta.
- Dua bahasa ID/EN, tema gelap control room.

## 8. Tes yang diharapkan

- Unit test MTBF/MTTR per unit dan rata-rata per fase (domain).
- Tes service untuk query baru yang punya logika (periode, filter unit).
- E2E: `/units` tampil 38 baris, cari + saring jalan, klik baris buka detail, tiap tab tampil tanpa error, tombol Buka detail di Peta Live, `/units` di `e2e/i18n.spec.ts`.
- Cek visual 1280 dan 1920 px tema gelap: jarak tabel lega, zebra kelihatan tipis.

## 9. Docs yang ikut diubah

`docs/02-features.md`, `docs/04-architecture.md` (API), `docs/06-design-system.md` (tabel + zebra), `docs/migration/inventory-*.md`, `docs/14` (U-3), `docs/15` (A.8), `PROGRESS.md`.

## 10. Diserahkan ke builder

Ikon menu, pembagian endpoint, cara ringkasan shift dimuat ulang (60 detik vs event), bentuk grafik persis, isi export Excel (kolom sama dengan tabel), cara peta mini dibuat (instance MapLibre kecil atau gambar statis yang diperbarui).
