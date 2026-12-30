# 06. Design system

## 1. Arah desain: "peta survei tambang ketemu control room"

Pemakainya dispatcher yang melototin layar 12 jam (sering shift malam), tim safety, manajemen, dan operator di kabin yang cuma sempat lirik layar sedetik. Jadi:

1. **Peta adalah pahlawannya.** Basemap terrain + garis jenjang (crest/toe) + label RL + rambu speed + patok KM bikin peta terasa seperti peta survei tambang asli, bukan Google Maps. Semua boldness desain dihabiskan di sini.
2. **Warna = status. Yang lain netral.** Chrome UI pakai nada tanah gelap yang tenang. Warna terang cuma muncul kalau ada artinya (status unit, alert, aksi utama).
3. **Kuning haul = "di sini lu bisa bertindak".** Aksen kuning alat berat cuma buat tombol utama, fokus, dan elemen brand. Tidak dipakai buat data.
4. **Angka adalah instrumen.** Selalu ada satuan, angka live pakai tabular numbers supaya tidak goyang, rata kanan di tabel.
5. **Tenang secara default, keras saat penting.** Animasi dan suara hanya untuk breakdown, overspeed, perintah, dan pesan baru.
6. **Satu kejadian = di mana + apa + siapa + langkah berikutnya**, terbaca dalam sekali lirik.

Hindari gaya template: kartu bulat seragam di mana-mana, label kecil ALL CAPS di atas tiap judul, gradasi dekoratif, ikon dalam lingkaran warna-warni, teks meta digabung pakai titik tengah, panah di ujung teks tombol.

## 2. Warna

### 2.1 Token UI

Mode gelap = default control room. Mode terang = laporan/cetak dan tablet shift siang. Control room juga punya tema terang sendiri lewat tombol tema di top bar (bagian 2.6); kolom "Terang" di bawah adalah tablet siang/cetak.

| Token           | Nama            | Gelap      | Terang     | Dipakai untuk                                |
| --------------- | --------------- | ---------- | ---------- | -------------------------------------------- |
| `--bg`          | Coal / Mylar    | `#1B1A17`  | `#EEF0EC`  | latar aplikasi                               |
| `--surface-1`   | Shale           | `#23211D`  | `#F8F9F6`  | panel                                        |
| `--surface-2`   | Slate           | `#2C2925`  | `#FFFFFF`  | panel naik, hover baris                      |
| `--surface-3`   | Ridge           | `#36322D`  | `#E4E7E1`  | elemen terpilih, tombol sekunder             |
| `--line`        | Seam            | `#3A362F`  | `#CDD3CB`  | border 1 px                                  |
| `--line-subtle` |                 | `#2E2B26`  | `#DEE2DC`  | gridline grafik, pemisah tabel               |
| `--row-alt`     |                 | `--ink` 4% | `--ink` 3% | belang tipis baris tabel (`even:bg-row-alt`) |
| `--ink`         | Bone / Graphite | `#EDE6D8`  | `#1D1F1C`  | teks utama                                   |
| `--ink-2`       | Dust            | `#B4AB9B`  | `#4D544D`  | teks sekunder, label                         |
| `--ink-3`       | Silt            | `#847B6D`  | `#6B726A`  | teks tersier (>= 14 px, tidak penting)       |
| `--accent`      | Haul            | `#F2B705`  | `#F2B705`  | tombol utama, fokus, brand                   |
| `--accent-ink`  |                 | `#1D1B17`  | `#1D1B17`  | teks di atas aksen                           |
| `--accent-text` |                 | `#F2B705`  | `#8A6400`  | link/teks aksen                              |

Kontras sudah dicek: `--ink` 12,9:1, `--ink-2` 7,1:1, `--ink-3` 3,9:1 di surface gelap; `--ink-2` terang 7,4:1, `--ink-3` terang 4,7:1; teks gelap di atas aksen 9,5:1. Kuning aksen di latar terang cuma 1,7:1, jadi di mode terang aksen hanya dipakai sebagai isi tombol (teks gelap di atasnya), bukan teks.

### 2.2 Status unit (palet status, selalu dengan ikon + label)

Warna peta unit **hanya** membawa status model waktu. Warna itu ada di cakram status di bawah ikon unit, bukan di badan ikon. Aktivitas (muat, angkut, buang, kembali) dibedakan lewat bentuk ikon, tumpukan muatan, dan label teks, karena 5+ warna di peta tidak lolos tes buta warna (sudah divalidasi).

| Token            | Status                           | Hex                          | Ikon pendamping                  |
| ---------------- | -------------------------------- | ---------------------------- | -------------------------------- |
| `--st-operating` | Operasi                          | `#0CA30C`                    | ikon alat normal                 |
| `--st-delay`     | Delay / antri                    | `#FAB219`                    | jam pasir kecil                  |
| `--st-standby`   | Standby                          | `#8E8778`                    | tanda jeda                       |
| `--st-breakdown` | Breakdown                        | `#D03B3B`                    | kunci pas + cincin berdenyut     |
| `--st-offline`   | Offline                          | `#5C564C`                    | opasitas 50%, cincin putus-putus |
| `--sev-serious`  | Tingkat sedang (alert/overspeed) | `#EC835A`                    |                                  |
| `--info`         | Level info (toast)               | `#3987E5` (terang `#2A78D6`) | `Info`                           |

Di mode terang, warna delay (`#FAB219`) dan aksen kontrasnya rendah: penanda wajib pakai outline gelap 1,5 px.

**Lencana status (wajib, semua halaman control room):** setiap status tampil sebagai pil `Badge` dari `components/live/status-badge.tsx`: `rounded-full border px-2 py-0.5 text-label leading-[normal] font-medium` (line-height 16px bawaan `text-label` bikin teks Archivo turun di pil, jadi pil dan baris ikon + teks satu baris pakai `leading-[normal]`), latar `bg-{token}/15`, garis `border-{token}/50`, titik atau ikon warna token, teks label tetap `text-ink` (supaya terbaca di dua tema; hijau/kuning status sebagai teks kecil kontrasnya kurang). Nada (`Tone` di `lib/status.ts`) cuma dari token yang ada: `operating`, `delay`, `standby`, `breakdown`, `offline` (garis putus-putus), `serious`, `info`, `neutral` (`border-line bg-surface-2 text-ink-2`, tanpa titik). Pemetaan: status unit `StatusBadge` (`STATUS_TONE`), aktivitas `ActivityBadge` (selalu `neutral`, aktivitas bukan status), breakdown `BREAKDOWN_TONE`, alert `ALERT_TONE`, perintah dispatch `ORDER_TONE` (`lib/orders.ts`), kehadiran `STATUS_META[..].tone` + ikon, P2H/Fit (lolos `operating`, tidak lolos `breakdown`, belum `neutral`). Di kolom tabel/daftar (Unit, Kehadiran, Alert, Dispatch, ringkasan sesi Kehadiran; bukan daftar Hauler editor fleet yang sempit) lencana memakai prop `fixed` (`min-w-28`, isi di tengah) supaya lebarnya sama dan sejajar; status kehadiran memakai `min-w-40` karena labelnya lebih panjang. Lencana di dalam teks tetap tanpa `fixed`. Jangan bikin titik + teks polos atau kotak `rounded-sign` sendiri untuk status. Pengecualian: legenda grafik dan tombol filter pakai titik + label (`StatusDot`), tingkat severity alert tetap titik + label, tablet tidak memakai pil.

### 2.3 Geofence di peta (area, bukan titik)

| Tipe           | Gaya                                                                                                                                                     |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| loading        | outline 1,5 px `--gf-loading` merah `#E5484D`, isi 12%                                                                                                   |
| dumping        | processor: outline 1,5 px `--gf-dumping` ungu (nilai `--chart-6`), isi 12%                                                                               |
| destination    | kotak antri: `--gf-destination` kuning `#F0C419`, isi 18%, garis 1,5 px (mulai S2)                                                                       |
| waypoint jalan | Patok STA dan titik jalan: `--gf-waypoint` biru (`--info`) (mulai S4)                                                                                    |
| terpilih       | `--map-select` cyan `#22D3EE` + tepi `--map-select-casing` putih (Feedback 14 Nov)                                                                       |
| desain pit     | overlay DXF: garis `--map-design` magenta (`#F472B6`, terang `#BE185D`) 1 sampai 2 px, titik 2 px, tinggi "{elev} m" mulai zoom 16; sakelar "Desain pit" |
| checkpoint     | garis gerbang `--ink` putus-putus                                                                                                                        |
| speed_zone     | outline putus-putus `--accent`, tanpa isi, rambu angka di tengah                                                                                         |
| restricted     | outline putus-putus `--st-breakdown` + arsir diagonal 45 derajat 15%                                                                                     |
| facility       | outline `--ink-2` tipis                                                                                                                                  |

Warna ikut permintaan klien (demo 8 Nov 2026): Front loading merah, Processor (dumping) ungu sejak Site Editor S1, Destination kuning (kotak antri, mulai S2), waypoint jalan biru (mulai S4). Tidak bentrok dengan status unit karena beda bentuk (area besar transparan vs penanda titik), dan restricted tetap beda karena arsir + garis putus-putus.

Label tipe di UI: "Front loading", "Dumping point" (tipe `dumping`, juga di tablet "Processor: {nama}" dan Master data), "Destination". Nama geofence lama ("Area Disposal ...") tidak diubah. Di Site Editor kotak antrean tampil di grup "Destination" (titik `bg-gf-destination`, ikon `SquareDashed`), isi 18% aktif, ikut tersorot (isi 32%) saat area kerjanya dipilih. Form area kerja punya kartu kecil `border-line-subtle` berisi status kotak + tombol outline "Buat ulang dari jalan masuk" (+ ghost "Gambar kotak antrean" kalau belum ada); form kotak antrean: select tipe `disabled`, baris "Area kerja: {nama}" dengan ikon `MapPin`, tanpa batas speed, material, waktu muat, dan Hapus.

Jejak mesin (Site Editor S3, warna S7): layer `trail` (garis `--accent` kuning) di atas casing `trail-casing` (`--bg`), keduanya di atas isi jalan tapi di bawah nama jalan, patok KM, label tempat, dan geofence. Lebar dan opacity interpolasi linear dari `ln(n)` (titik 0 / 4 / 9: garis 0,6 / 1,8 / 4,5 px, opacity 0,35 / 0,65 / 0,95; casing 2 / 3,4 / 6,5 px). Casing perlu karena isi jalan putih/abu-abu, tanpa casing jejak hilang di atas jalan.

Tampilan peta (S7, Feedback 14 Nov, `MapLayers` di `components/geofences/map-layers.tsx`): panel yang menempel di tepi kiri peta Site Editor dan `/site` (di antara daftar kiri dan peta), tidak pernah menutupi peta; peta menyempit/melebar sendiri lewat ResizeObserver MapLibre. Tersembunyi (default) = strip tegak `w-9 border-r border-line bg-surface-1` setinggi peta, ikon `Layers` + teks tegak "Tampilan peta" (`writing-mode: vertical-rl`), hover `bg-surface-2`. Terbuka = `aside` `w-60 border-r border-line bg-surface-1` setinggi peta, judul + tombol ikon `PanelLeftClose` "Sembunyikan tampilan peta", isi bisa digulir. Di kiri peta karena kanan sudah dipakai kolom form; di 1280 px peta tetap ~330 px saat panel terbuka. Buka/tutup diingat per browser (`useStored`, key `fms:site-map-panel`, localStorage dalam try/catch). Isi: `fieldset` "Lapisan peta" dengan baris sakelar (`Switch size="sm"` 16x28 px, knob 12 px dengan tepi transparan 2 px; ukuran default 20x36 px, knob 16 px; label `text-dense`, hover `bg-surface-2`, tooltip zoom mulai, contoh warna di kiri yang memudar saat off): Patok STA (titik `--gf-waypoint`), Rambu (belah ketupat `--sign-face` tepi `--sign-rim`), Desain pit (garis `--map-design`). Jejak hauler tidak lagi di panel ini (lihat "Jejak hauler" di bawah). Peta dasar upload aktif tampil sebagai tile raster `/api/map/tiles/<id>/{z}/{x}/{y}?v=<versi>` di semua peta (diredupkan `raster-brightness-max` 0,75 di tema gelap); ganti peta dasar/overlay mengganti source di tempat tanpa membangun ulang peta (`components/map/site-map-layers.ts`). Lalu "Legenda" yang cuma memuat yang tergambar: tipe geofence yang ada di peta (kotak warna tipe), Road (`--road-fill` tepi `--road-casing`), Road nonaktif (garis putus `--ink-3`, kalau ada), Rute (tab Rute saat ada garis rute), Terpilih (berdenyut) (`--map-select` tepi `--map-select-casing`). Jejak hauler: tombol `Button size="sm" variant="secondary"` (ikon `Footprints`, teks cuma mulai lebar 1500 px supaya tidak menutupi alat gambar) di kanan atas peta Site Editor, membuka `Popover` (`TrailButton`): sakelar "Tampilkan jejak hauler", lalu saat on (garis `border-line-subtle`) select periode (1/8/24 jam, 3/7 hari), select fleet, tombol ikon muat ulang (`RefreshCw`, berputar saat memuat), lalu baris status (memuat, gagal + Coba lagi, kosong) atau legenda dua garis kecil `bg-accent` "kuning tipis = jarang dilewati, tebal = sering" (periode di atas 24 jam: catatan `text-ink-3` "Periode panjang digambar lebih kasar supaya cepat dimuat"). Garis jejak melebar dari zoom 15 ke 19; layer tak terlihat `trail-hit` (12 px) untuk hover. Tooltip jejak (`TrailHoverCard`, cuma alat pilih, lebar 320 px): kartu `rounded-float border-line bg-surface-1 shadow-float`; kepala "Jejak hauler" `text-label uppercase text-ink-3` + jalan di bawah kursor `text-ui font-semibold` (nama `text-ink-2`, batas km/jam) + lencana Ramai (`bg-accent/15 text-accent-text`) / Sedang / Sepi; tiga angka `text-section font-semibold` (lintasan, unit lewat, jalur disorot) dibatasi `border-y`; daftar "Unit terbanyak lewat" (maks 6, kode `font-semibold`, batang `bg-accent` di `bg-surface-3`, "13x" `text-ink-2`); fleet di kaki `text-label text-ink-2`. Jalur yang di-hover: cuma jalur itu yang tampil (layer `trail` dan `trail-casing` disembunyikan selama hover, tanpa denyut), digambar `trail-path-line` (kuning terang) di atas casing `trail-path-casing` (`--bg`), di bawah `trail-hit`. Perluas peta (11 Des): `Button size="sm" variant="secondary"` (ikon `Maximize2`/`Minimize2`, "Perluas peta" / "Tampilkan panel") di kanan atas peta Site Editor dan `/site`, di sebelah "Jejak hauler"; menyembunyikan panel kiri dan kanan (`hidden`, tetap terpasang), grid jadi satu kolom, diingat di `fms:site-editor-wide`; mulai gambar/ubah geofence memunculkan panel lagi. Di bawah 1500 px kedua tombol cuma ikon (nama tetap lewat `aria-label`).

Jalan custom (Site Editor S4, S7): tab "Geofence", "Jalan", "Rambu & STA", "Rute", dan "Peta" (ikon `Map`, Site Editor saja; `/site` tetap 4 tab) = segmented control `Tabs` + `TabsList` default (`grid grid-cols-5`, `grid-cols-4` di `/site`, semua tab sama lebar; label panjang "Rambu & STA" turun ke baris kedua, tidak terpotong) di atas kolom kiri, karena tab mengatur isi daftar kiri dan panel kanan; tiap tab ikon (`Hexagon`, `Spline`, `Signpost`, `Route`, `Map`) di atas label `text-label`, tab aktif kuning `bg-accent text-accent-ink`. Grup daftar kiri (tipe geofence, road per kode, rambu per kode road) = akordeon `ListGroup` (`components/geofences/list-group.tsx`): header sticky berisi chevron (berputar 90 derajat saat terbuka), penanda warna, nama, chip jumlah `bg-surface-3 tabular-nums` (inline-flex, angka di tengah vertikal); `aria-expanded`. Grup geofence default tertutup (yang dibuka diingat di `fms:site-groups:geofence:open`), road dan rambu default terbuka (yang ditutup diingat di `fms:site-groups:<road|sign>`), pencarian membuka semua grup yang cocok, item terpilih dari peta membuka grupnya. Garis yang sedang digambar `--accent` 3 px, titik `--bg` tepi `--accent`, cincin tempel 25 m di kursor (`--ink-2` 1 px, radius ikut zoom), titik tempel (simpul/ruas) `--accent` 7 px tepi `--bg`. Titik STA manual yang dipilih `--gf-waypoint`. Petunjuk menggambar jalan = `RoadDrawBar` di kiri atas peta (`rounded-control border-accent/60 bg-surface-1 shadow-lg px-3 py-2`): ikon `PencilLine` + "Klik untuk tambah titik." tebal + "Enter atau klik dua kali untuk selesai. Esc batal.", chip "{n} titik" (`bg-surface-3 tabular-nums`, `aria-live`), sakelar "Lengkung halus", tombol Batal (ghost) dan Selesai (mati di bawah 2 titik). Petunjuk tab lain di tengah bawah peta; panel Tampilan peta menempel di kiri peta. Fitur terpilih di peta (Feedback 14 Nov, harus terbaca di citra satelit dan di samping zona destination kuning): garis/area = pendar `sel-glow` (`--map-select` cyan 18 px blur 8, opacity berdenyut 0,15 sampai 0,75 lewat `startPulse`), tepi `sel-casing` (`--map-select-casing` putih 7 px), garis `sel-line` (`--map-select` 3,5 px); titik = `sel-glow-pt` (lingkaran `--map-select` 20 px blur, berdenyut) + cincin `sel-pt` (13 px tepi `--map-select` 3 px) + cincin luar `sel-pt-casing` (16 px tepi putih 1,5 px). `prefers-reduced-motion`: pendar statis di nilai tertinggi. Daftar kiri: ruas per jalan (judul = nama jalan + jumlah ruas, baris = kode + ID ruas, panjang, "editor", "nonaktif") + switch aktif. Panel kanan: form (Kode road, Nama road, Jenis, Batas speed, Lebar, Dua arah, Aktif) atau info baca saja di `/site`; "Hapus jalan" ghost merah cuma untuk jalan editor yang belum dipakai rute.

### 2.4 Grafik

Ikuti aturan dataviz (hasil validasi palet di repo ini):
- Satu seri: biru `#3987E5` (gelap) / `#2A78D6` (terang). Kategori nominal (per unit, per fleet) tetap satu warna, panjang batang yang bicara.
- Seri per material: warna dari kolom `material.color` (kunci palet kategori, bukan hex bebas), dipilih di tab Material. Palet kategori berurutan `chart-1` sampai `chart-6`: biru, oranye, hijau tosca, kuning, merah muda, ungu (gelap `#3987E5 #D95926 #199E70 #C98500 #D55181 #9085E9`, terang `#2A78D6 #EB6834 #1BAF7A #EDA100 #E87BA4 #6250D6`). OB = `chart-1`, Batubara = `chart-2` (sama dengan tampilan lama). Lolos validator dataviz (pita lightness, chroma, beda buta warna antar warna bersebelahan, beda normal) di surface gelap `#23211d` dan terang `#f8f9f6`; di terang `chart-3/4/5` kontrasnya di bawah 3:1, jadi grafik material wajib legenda + tampilan tabel (sudah semua). Hijau slot palet referensi sengaja dilewati karena mirip `--st-operating`.
- Progress bar dan swatch material pakai kelas statis `MATERIAL_BG` (`bg-chart-1` dst.) dari `apps/web/src/lib/materials.ts`; warna ECharts lewat `chartColor(theme, color)`. Warna material tidak dipakai untuk teks.
- Model waktu (operasi, delay, standby, breakdown): pakai warna status + legenda + label.
- Komponen cycle time (urut fase): fase antri pakai `--st-delay`, fase produktif pakai satu rampa biru (Loading paling gelap, Travel empty paling terang).
- Pita aktivitas Playback (S7, `playback-view.tsx`): grid kedua setinggi 10 px di bawah grafik speed, sumbu waktu sama (`axisPointer` tertaut), satu batang per titik jejak. Warna per kelompok: Loading `gf-loading`, Antri `chart-5`, Dumping `gf-dumping`, Jalan `chart-3`, Delay `st-delay`, Lainnya `st-standby`; selalu dengan legenda teks di bawahnya dan aktivitas di tooltip (bukan warna saja).
- Garis target: `--ink-2` putus-putus 1,5 px dengan label "Target".
- Tidak boleh dual axis, kecuali garis kumulatif: Pareto kendala (persen) dan Pencapaian produksi per jam (plan dan aktual kumulatif, format permintaan klien). Gridline hairline `--line-subtle`, label sumbu `--ink-3` 12 px.
- Garis 2 px, ujung batang dibulatkan 4 px di sisi data, celah 2 px antar segmen tumpuk.
- Semua grafik punya tooltip hover (crosshair untuk garis), legenda untuk >= 2 seri, dan bisa dilihat versi tabel.
- Tema ECharts dibuat dari token di `apps/web/src/lib/charts/theme.ts` (gelap & terang). Jenis grafik & komponen didaftarkan di `apps/web/src/lib/charts/echarts-setup.ts`: jenis baru wajib ditambah di sana, kalau tidak grafiknya tidak tampil.

### 2.5 Implementasi token

```css
/* apps/web/src/styles/tokens.css */
:root,
:root[data-theme="dark"] {
  color-scheme: dark;
  --bg: #1b1a17;
  --surface-1: #23211d;
  --surface-2: #2c2925;
  --surface-3: #36322d;
  --line: #3a362f;
  --line-subtle: #2e2b26;
  --ink: #ede6d8;
  --ink-2: #b4ab9b;
  --ink-3: #847b6d;
  --accent: #f2b705;
  --accent-ink: #1d1b17;
  --accent-text: #f2b705;
  --st-operating: #0ca30c;
  --st-delay: #fab219;
  --st-standby: #8e8778;
  --st-breakdown: #d03b3b;
  --st-offline: #5c564c;
  --sev-serious: #ec835a;
  --info: #3987e5;
  --chart-1: #3987e5;
  --chart-2: #d95926;
  --chart-3: #199e70;
  --chart-4: #c98500;
  --chart-5: #d55181;
  --chart-6: #9085e9;
  --shift-ds: #d95926;
  --shift-ns: #3987e5;
}
:root[data-theme="light"] {
  color-scheme: light;
  --bg: #eef0ec;
  --surface-1: #f8f9f6;
  --surface-2: #ffffff;
  --surface-3: #e4e7e1;
  --line: #cdd3cb;
  --line-subtle: #dee2dc;
  --ink: #1d1f1c;
  --ink-2: #4d544d;
  --ink-3: #6b726a;
  --accent: #f2b705;
  --accent-ink: #1d1b17;
  --accent-text: #8a6400;
  --info: #2a78d6;
  --chart-1: #2a78d6;
  --chart-2: #eb6834;
  --chart-3: #1baf7a;
  --chart-4: #eda100;
  --chart-5: #e87ba4;
  --chart-6: #6250d6;
  --shift-ds: #eb6834;
  --shift-ns: #2a78d6;
}
@media print {
  :root {
    /* paksa tema terang */
  }
}
```

Komponen tidak boleh pakai hex langsung. Daftarkan token ke Tailwind v4 lewat `@theme` supaya bisa pakai kelas seperti `bg-surface-1 text-ink-2`.

### 2.6 Control room tema terang (14 Nov 2026)

Gelap tetap default. Tombol tema (ikon matahari/bulan) di top bar, sebelah pilihan bahasa, mengganti `data-theme` di `<html>`; pilihan diingat per browser (`localStorage` `fms:theme`, `apps/web/src/lib/theme.ts`) dan dipasang lewat skrip kecil di `<head>` sebelum render supaya tidak berkedip. `/tablet` dilewati (tema tablet tetap dari shift) dan kembali ke pilihan control room saat tablet ditutup.

- Token: blok `:root[data-theme="light"]:not([data-surface])` di `tokens.css`. Tablet siang (`data-surface="tablet"`) tetap memakai blok `light` lama; cetak tetap blok `@media print`.
- Arah: kertas abu hangat (`--bg #e6e4df`, `--surface-1 #f1efea`, `--surface-2 #faf9f6` untuk kartu & dialog, `--surface-3 #dcd8d0` untuk hover/terpilih), bukan putih silau, supaya nyaman dilihat lama di ruang kontrol yang terang.
- Kontras (WCAG AA, dicek per token): `--ink` 13,6:1, `--ink-2` 7,6:1, `--ink-3` 5,2:1 di `--bg`. Warna status dibuat lebih tua dari versi gelap (`--st-operating #136b31`, `--st-delay #8c5200`, `--st-breakdown #a8211b`, `--st-standby #69645a`, `--sev-serious #a13d15`, `--info #1a56a5`) supaya sebagai teks >= 4,5:1 di bg dan surface, dan teks `text-bg` di atas isian status juga >= 4,5:1. `--accent-text #6e4f00`.
- Kuning aksen tetap `#f2b705` sebagai isi tombol utama (teks gelap 9,5:1). Garis aksen (border terpilih, cincin fokus) pakai token baru `--accent-line` (kelas `border-accent-line`, `ring-accent-line`, `outline-accent-line`): di gelap = `--accent`, di terang `#946800` (>= 3:1). Jangan pakai `border-accent` untuk penanda terpilih.
- Grafik: `chart-1..6` terang `#1d6fd1 #c9531f #13865c #9a6600 #c03d72 #5a49c9`, semua >= 3:1 di surface. Tema ECharts membaca token, dan `Chart` dibuat ulang saat tema berganti (`useTheme`).
- Peta: basemap terang (`basemap-light.webp`, atau tile peta dasar upload kalau ada yang aktif: foto drone tidak punya versi gelap, jadi tema gelap dan tablet malam memakai foto yang sama diredupkan `raster-brightness-max` 0,75, tema terang 1; detail di bagian "Tampilan peta" 2.3 dan bagian 6) dan warna layer dari token; semua peta control room (Site Monitor, Site, Site Editor, Playback, peta rute fleet, peta titik) dibuat ulang saat tema berganti. Sorotan terpilih `--map-select #0891b2`.
- Badge angka notifikasi (rail, lonceng) pakai `bg-badge text-badge-ink`: gelap = `--st-breakdown` + `--ink` (sama seperti dulu), terang `#d92d20` + putih (4,8:1).
- Tirai dialog/sheet pakai token `--scrim` (gelap `rgb(0 0 0 / .5)`, terang `rgb(28 27 24 / .35)`).
- Teks gaya CCTV di atas video (jam kamera, `components/cameras/camera-screen.tsx`): `--video-ink` putih + tepi `--video-casing` hitam, sama di semua tema, font mono, ukuran ikut lebar layar kamera (`cqw`) supaya sebanding dengan nama yang tertempel di video. Kotak kamera bisa diklik (ikon perbesar di tengah saat hover) dan membuka modal lebar: video kiri, panel info 20rem kanan, navigasi Sebelumnya/Berikutnya di bawah panel.
- State: hover = `surface-3` atau `surface-2`, terpilih = `bg-accent/10..15` + `border-accent-line`, fokus = outline 2 px `--accent-line`, nonaktif = opasitas 50%. Semua sama di dua tema karena lewat token.

## 3. Tipografi

Satu keluarga: **Archivo** (variable, sumbu `wght` 100 sampai 900 dan `wdth` 62 sampai 125, punya tabular figures `tnum`). Muat lewat `next/font/local` dari paket `@fontsource-variable/archivo` (file `archivo-latin-wdth-normal.woff2`, lisensi OFL ikut paket) di `app/layout.tsx`, dengan metrik disetel: `ascent-override: 84.6%`, `descent-override: 24.2%`, `line-gap-override: 0%`. Metrik asli (878/210) menaruh tengah kotak teks 334 unit di atas baseline, padahal tengah huruf kecil 263 dan kapital 343, jadi teks di pil, tombol, dan baris ikon terlihat turun; override menaruhnya di 302 tanpa mengubah tinggi baris. Cuma subset latin (huruf latin-ext jatuh ke font cadangan). Lebar huruf dipakai sebagai alat hierarki, bukan ganti font.

| Peran                                              | Ukuran / tinggi baris | Lebar | Berat                               |
| -------------------------------------------------- | --------------------- | ----- | ----------------------------------- |
| Teks UI                                            | 14 / 20               | 100   | 400, 500                            |
| Tabel & panel padat                                | 13 / 18               | 92    | 400, 500                            |
| Label kecil                                        | 12 / 16               | 92    | 500 (sentence case, bukan ALL CAPS) |
| Judul halaman                                      | 22 / 28               | 100   | 600                                 |
| Judul bagian                                       | 16 / 22               | 100   | 600                                 |
| Angka KPI                                          | 28 / 32               | 75    | 600, tabular                        |
| Angka hero (Ringkasan)                             | 48 / 52               | 72    | 600                                 |
| Speed di tablet                                    | 112 / 112             | 68    | 700, tabular                        |
| Rambu & patok (angka rambu, KM, kode unit di peta) | 11 sampai 16          | 75    | 700                                 |
| Wordmark "Perspective"                             | 16                    | 112   | 600                                 |

Label peta MapLibre (nama area, jalan) pakai glyph lokal **Noto Sans** Regular/Medium yang sudah disertakan di `data/site/glyphs/` (MapLibre butuh glyph PBF; tidak bisa pakai web font). Kode unit di peta juga pakai glyph Noto Sans Medium (layer `unit-label`), karena label MapLibre tidak bisa pakai web font.

## 4. Spasi, radius, elevasi

- Spasi kelipatan 4: 4, 8, 12, 16, 20, 24, 32, 40, 48.
- Radius punya arti: 2 px (rambu, tag, patok), 6 px (tombol, input), 10 px (panel melayang di atas peta), penuh (titik status).
- Panel biasa datar dengan border 1 px `--line`. Hanya panel melayang di atas peta yang punya bayangan (satu jenis: `0 8px 24px rgb(0 0 0 / 0.45)` gelap, `0 6px 18px rgb(29 31 28 / 0.18)` terang). Panel tidak pernah memakai `backdrop-blur` (berat di atas peta WebGL dan di tablet).

## 5. Tata letak

### 5.1 Control room (target utama 1920 x 1080, minimal 1280 x 800)

```
+------+------------------------------------------------------------------------------+
| logo | Perspective | Site Bukit Arang v | Shift Siang [=====---] | 10.42 WITA | Cerah | Live | (3) | Rizky |
+------+------------------------------------------------------------------------------+
| rail | +---+ +---+ |
| Peta | | Armada | | Detail unit / | |
| Ring | | [cari] | P E T A S I T E | Feed kejadian | |
| Disp | | F1 EX-01 | (basemap + jenjang + jalan + unit) | | |
| Alert| | DT-101 ..| | | |
| Chat | | F2 EX-02 | | | |
| ... | +---+ [layer] [legenda] [zoom] +---+ |
| | OB 6.840/12.500 BCM | Batubara 1.120/2.000 t | Ritase 164 | Unit 31/3/2/2 | PA 92% | FR 0,78 | Overspeed 3 |
+------+------------------------------------------------------------------------------+
```

- Rail kiri 72 px (ikon + label pendek) atau 200 px (label penuh). Default 200 px di layar >= 1600 px; tombol Ciutkan/Lebarkan di bawah rail, pilihan disimpan di `localStorage` (`fms.rail`). Tooltip kanan tiap menu: nama tebal + deskripsi katalog hak akses (`MenuItem.description`), di rail sempit maupun lebar. Badge angka (`bg-st-breakdown`, gaya sama dengan lonceng, angka penuh dengan pemisah ribuan lewat `fmtNumber` (tidak dipotong `99+`, keputusan Abel 2 Des 2026), plus teks `sr-only` "baru"): pojok kanan atas ikon di rail sempit, ujung kanan baris di rail lebar. Sumber angka di `useRailBadges` (`components/shell/rail.tsx`): `openAlerts` store live, query `['conversations','badge']` dan `['breakdowns','badge']` yang dimuat ulang saat event SSE `fms:message` / `fms:breakdown` (kunci anak sendiri supaya cache rail tidak masuk ke halaman yang sedang hydrate).
- Cari cepat (`components/shell/quick-search.tsx`): tombol `h-8` di kiri menu cuaca, gaya `SearchInput` (`border-line bg-surface-2`, ikon kaca pembesar + "Cari" + `kbd` `⌘K` / `Ctrl K` `text-label text-ink-3`, `kbd` disembunyikan di bawah `md`; mulai `2xl` tombol `w-80` dengan teks lengkap "Cari menu, unit, operator, fleet, area" dan `kbd` di kanan). Dialog shadcn tanpa tombol X, `top-[15%]`, `sm:max-w-xl`, `p-0`: input `h-12` dengan `kbd` Esc, daftar `max-h-[60vh]` berisi label grup `text-label text-ink-3` dan opsi dua baris (judul `text-dense font-medium`, keterangan `text-label text-ink-2`), opsi aktif `bg-surface-3`. ARIA: input `role="combobox"` + `aria-activedescendant`, daftar `role="listbox"`, grup `role="group"`, baris `role="option"`.
- Bar atas 52 px, tidak pernah terpotong: batang progres shift mulai 1400 px, jam dan teks koneksi/suara mulai 1280 px (di bawahnya tinggal titik dan ikon), pilihan bahasa mulai 1024 px, Cari, cuaca, dan tema mulai 768 px. Penjaga: `e2e/smoke.spec.ts`. Jam bar atas diikuti label zona site (`tzLabel()`: WITA di bka, WIT di wbn) `text-label text-ink-2`. Strip KPI 64 px melayang di bawah peta.
- Pemilih site bar atas (`components/shell/site-switcher.tsx`): akun dengan satu site cuma melihat nama site `text-ui text-ink-2`; dua atau lebih = `SearchSelect` `h-8` berlabel "Pilih site". Pindah site memuat ulang penuh halaman yang sama di site itu (detail unit jadi daftar unit, query tidak ikut). Selama memuat tampil layar penuh "Pindah ke <site>" (`lib/use-leaving.ts`, menyerah sesudah 20 detik).
- Menu cuaca bar atas (`components/shell/weather-control.tsx`): tombol ghost `h-9` satu baris ikon + kondisi + "sejak HH.MM" (`text-label text-ink-3`, cuma di layar >= 2xl; di bawahnya "sejak" pindah ke judul dropdown) + chevron, dropdown `w-72`. Role berhak Dispatch melihat pilihan radio Hujan/Cerah; memilih membuka `confirm()` yang menyebut apa yang berubah (jam mulai/selesai hujan, durasi, efek ke UA dan produktivitas) dengan tombol "Catat hujan"/"Catat cerah". Role lain melihat catatan "Hujan/Cerah dicatat role yang punya akses Dispatch." Isi bawah: jam hujan shift ini, jam kerja tanpa hujan, daftar hujan shift ini (`tabular-nums`), dengan state memuat (skeleton), error, dan kosong.
- Panel Armada 320 px, panel kanan 360 px, keduanya melayang di atas peta dan bisa diciutkan.
- Feed kejadian (C-1, `components/live/event-feed.tsx`): ikon kiri tetap berwarna per jenis kejadian, kolom kanan = `Badge` prioritas di atas jam. Nada dari `PRIORITY_TONE` (`lib/live/priority.ts`, token yang ada): Sangat penting `breakdown` merah, Penting `serious` oranye, Normal `info` biru, Aman `operating` hijau, selalu titik + label. Di bawah header: `fieldset` chip filter gaya chip status panel Armada (`h-7 rounded-control border px-2 text-label`, aktif `border-accent-line/60 bg-surface-3`, titik warna + label + jumlah `tabular`), pilihan diingat per browser (`useStored`, key `fms:feed-priority`). Prioritas dihitung sekali per perubahan feed (`useMemo`), bukan per baris.
- Konten rata kiri. Tabel rata kiri untuk teks, rata kanan untuk angka.
- Jarak tepi halaman standar (S7): `PageBody` = `flex w-full flex-col gap-6` + `PAGE_GUTTER` (`px-5 py-5`, `components/shell/page-header.tsx`), selebar layar tanpa `max-w-[1600px]` dan tanpa `mx-auto`, jadi jarak dari rail sama di semua halaman dan lebar layar. Fallback memuat `(app)/loading.tsx` memakai gutter yang sama. Pengaturan, Jam shift, Hak akses, dan Log aktivitas juga selebar layar; tab Pengaturan membagi lebar penuh rata (`flex-1`). Tombol nonaktif: kursor `not-allowed` saat hover (aturan global `button:disabled` di `globals.css`). Halaman peta penuh (Site Monitor, Site, Komunikasi) tidak memakai `PageBody`.
- TV wall 2560 px: perbesar skala root (rem), jangan ubah layout.

### 5.2 Papan dispatch

```
[ Saran: Pindahkan DT-208 & DT-209 dari Fleet EX-02 ke Fleet EX-04. Antri 6,8 -> 1,1 mnt/rit. +99 BCM/jam   (Setujui) (Abaikan) ]

| Area Front EX-01 | Area Front EX-02 | Area Front EX-03 | Area Front EX-04 | Area Front EX-05 | Tanpa fleet |
| Fleet EX-01 | Fleet EX-02 | Fleet EX-03 | Fleet EX-04 | Fleet EX-05 | DT-305 Standby |
| ke Dumping Timur 1 | ke Dumping Barat 1 | ke ROM | ke Dumping Timur 2 | (nonaktif) | DT-306 Standby |
| MF 0,93 (o) | MF 1,36 (!) antri | MF 0,57 nunggu | MF 0,47 nunggu | [Aktifkan] | |
| [DT-101] [DT-102] | [DT-201] ... | [DT-301] ... | [DT-210] ... | | |
```

Kartu truk mirip tag magnet di papan dispatch fisik: kode unit besar, strip warna status di kiri, operator, ritase shift.

Kolom fleet `w-[256px]`, kolom Tanpa fleet `w-[236px]`, papan `overflow-x-auto` (gulir mendatar di papan saja). Header kolom: label Front loading, nama front (`truncate` + `title`), nama fleet, lokasi front (teks dengan ikon `MapPin`, "Front Pit Utara"), lalu `dl` dua kolom `grid-cols-[auto_minmax(0,1fr)]`: label `text-ink-3`, nilai `text-ink` (angka `tabular`) untuk Material, Dumping point, Jarak angkut, Produksi shift ("3.202 BCM, 80 rit"). Blok MF gauge di bawahnya dipisah `border-t border-line-subtle`. Tanpa baris excavator dan operator excavator (dihapus 10 Des: excavator bukan unit, fleet dikunci front).

Kartu truk `shrink-0`: tingginya tetap, kalau tidak muat papan yang di-scroll, kartu tidak ikut gepeng. Kartu truk tiga baris tetap: kode + rit/perkiraan produksi, operator (`truncate` + `title`), chip muatan + status (`flex-wrap`). Baris keempat (aksi/lencana, `flex-wrap`, boleh turun ke baris berikutnya, tidak pernah terpotong) cuma ada kalau ada isinya. Chip muatan (`LoadBadge`, juga dipakai panel unit dan detail unit): garis tipis `rounded-sign`, ikon `PackageCheck` `text-accent-text` + "Bermuatan" dengan `border-accent/70`, ikon `PackageOpen` `text-ink-3` + "Kosong" dengan `border-line`; ukuran dua keadaan sama, ikon sama dengan penanda besar di tablet. Baris status kartu = `Badge` nada status (`py-0`), isi "Operasi, Travel load" atau ikon `Wrench` + "Breakdown, di luar hitungan match factor". Isi baris lencana: tombol "Cari pengganti", status perintah (`Badge` `ORDER_TONE`, "Perintah: Terkirim"), lencana. Lencana kartu truk (cuma truk dengan sesi tablet terbuka, `components/dispatch/truck-badges.ts`): `Badge` `py-0` dengan ikon + teks, tidak pernah warna saja. **Siap** = `CircleCheck` nada `operating`. **Belum diterima** = `Clock` nada `delay`.

Halaman Dispatch punya dua tab (pola tablist Master Data, state di URL `?tab=setting`): **Papan** dan **Setting fleet**. Kartu truk breakdown yang masih punya fleet dapat tombol kecil "Cari pengganti" (`rounded-sign border-line text-label`).

**Unit breakdown di papan**: kartu truk Breakdown/Maintenance tetap di kolom fleetnya, bingkai `border-st-breakdown/60`, garis kiri warna status, baris status jadi `Badge` nada `breakdown` dengan ikon `Wrench` + "Breakdown, di luar hitungan match factor", dan tombol "Cari pengganti" (ikon `Search`, `border-st-breakdown/60`, `h-5`) di baris aksi. Di bawah gauge MF (dan di header fleet panel Armada Site Monitor): catatan `OutTrucksNote` ikon `Wrench` + "MF tanpa DT-204 (breakdown)" `text-label text-ink-2`. Band "Alat muat breakdown" dan kotak "EX-02 breakdown, fleet berhenti muat." dihapus dari papan 10 Des: excavator bukan unit, MF dihitung dari truk yang bekerja saja.

**Setting fleet**: grid kartu `md:grid-cols-2 xl:grid-cols-3` (3 per baris di layar lebar), aktif dulu. Kartu `bg-surface-1 border-line p-4`: nama (`text-section`) + kode (`text-label text-ink-3`), status ikon `Power` + teks ("Aktif" `text-st-operating`, "Nonaktif" `text-ink-3`), daftar `dl` Front loading (nama front), Waktu muat ("{n} mnt per truk"), Dumping point, Material, Jarak angkut, Hauler ("{n} truk, muatan {payload} {satuan}/rit", payload nominal model truk kalibrasi + material), Produksi shift (live), lalu "MF rencana" (`tabular`, warna band MF + label band) dan tombol outline "Ubah" (aria-label "Ubah {nama}"). Editor = `Dialog` besar di tengah (`h-[min(900px,92vh)]`, lebar sampai 1240 px): di layar `lg` dua kolom yang menggulir sendiri, kiri form (nama, Front loading, material, Dumping point, Hauler), kanan peta rute besar + angka perencanaan; layar sempit satu kolom. Footer tetap di bawah (Simpan, Batal, ringkasan "{n} isian perlu dibetulkan", Hapus fleet atau alasan tidak bisa dihapus). Pilihan front loading (cuma fleet baru; fleet lama menampilkan front-nya saja, ganti front = fleet baru) dan titik buang = kartu radio `rounded-control border p-2.5` (terpilih `border-accent-line bg-surface-3`, tidak bisa dipilih `opacity-60` + alasan). Truk = dua daftar berdampingan ("Hauler tersedia" dengan ikon `Plus`, "Di fleet ini" dengan ikon `X`), tiap baris tombol yang memindah truk ke daftar sebelah. Pesan per field `text-sev-serious` dengan ikon `AlertTriangle`. Peta pratinjau rute (`FleetRouteMap`, `h-64`, `lg:h-[min(440px,44vh)]`): angkut garis `accent` 4 px, kembali garis putus-putus `ink` 2,5 px di sisi jalan berlawanan, titik muat `gf-loading`, titik buang `gf-dumping`. Angka perencanaan grid 4 kolom `tabular` + catatan sumber rumus. Konfirmasi ubah rute dan hapus memakai `Dialog`.

**Papan Breakdown** (feedback 14 Nov): warna tahap dari `BREAKDOWN_TONE` (token yang ada, tanpa token baru): Dilaporkan `breakdown` merah, Diterima `serious` oranye, Mekanik berangkat `delay` kuning, Dalam perbaikan `info` biru, Selesai `operating` hijau. Lencana kolom memakai nada itu (jumlah di dalam lencana), kartu `border border-l-4` dengan `border-{token}/50 border-l-{token}`. Header kolom: lencana, tombol ikon `Search` (membuka kotak cari kolom) dan `ArrowDownWideNarrow`/`ArrowUpNarrowWide` (urut waktu), `icon-sm`. Kartu: header (kode `stretch-condensed text-section`, model, lencana lama breakdown `Clock` `rounded-sign`), kategori + chip saran (`Sparkles`, `border-accent/60 bg-accent/10 h-8`), kutipan operator `border-l-2 bg-surface-1 italic`, `dl` dua kolom (label `text-label text-ink-3` + ikon `size-3.5`, isi `text-dense text-ink`), footer `border-t` dengan aksi `size="sm"` dalam `grid grid-cols-2` (tombol `w-full`, `min-h-8`, teks boleh turun baris, tombol sendirian `col-span-2`): aksi utama kuning, Selesaikan `variant="success"` (hijau Operasi), aksi lain `outline` berikon. Grid kolom 1/2/3/5 (`sm`/`lg`/`xl`); tinggi kolom tetap `h-[max(26rem,calc(100dvh-14rem))]`, daftar kartu `overflow-y-auto`. Statistik di bawah papan: judul "Statistik: {periode}" kiri, `PeriodRange` kanan (Shift ini, Hari ini, Rentang tanggal; bawaan rentang 30 hari terakhir).

**Sheet**: tombol tutup (X) di pojok kanan atas; `SheetContent` memberi `pr-12` ke `SheetHeader` anak langsung supaya lencana status (mis. "Ditangani" di detail alert) tidak menabraknya.

**Cari pengganti**: `Sheet` kanan `sm:max-w-[560px]`. Tanpa kandidat: kotak `border-dashed` berisi alasan, "Alasan tiap unit ada di daftar di bawah." (daftar "Tidak bisa dipakai" langsung terbuka), dan tombol "Buka Setting fleet"; unit yang tidak perlu pengganti: alasan + tombol Tutup. Kotak konteks: cukup truk = ikon `Info` + `border-line`, kurang = `AlertTriangle` + `border-sev-serious/60`. Di atas grup ada `SearchBox` "Cari truk, model, operator, atau lokasi" (saring di klien, tanpa beda huruf besar/kecil: kode, model, operator, lokasi, fleet asal); hasil kosong: kotak `border-dashed` + tombol "Hapus filter". Grup "Truk standby" dan "Dari fleet lain" berupa daftar `divide-y` dalam `border-line`; baris kandidat punya garis kiri `border-l-4`: `st-operating` kalau aman, `st-delay` kalau fleet asal jadi kurang truk (alat muat: kalau fleet asal berhenti); isi baris: kode, model, status (`Badge` bawaan), lalu daftar fakta berlabel `<dl>` (`text-label leading-[normal]`, label `text-ink-3`): Posisi sekarang, Estimasi tiba ("Sekitar n mnt"), Operator, Fleet asal (cuma kalau truk dari fleet lain, + "{fleet} jadi kurang truk" `text-sev-serious` dengan ikon, satu baris `inline-flex items-center`), MF fleet ini; tombol "Tugaskan" di tengah vertikal. "Tidak bisa dipakai ({n})" di `<details>` tertutup, tiap unit bergaris kiri `st-breakdown`. Excavator (`LoaderPlan`, tidak terpakai sejak 9 Des karena excavator bukan unit; kodenya masih ada): kotak konteks selalu `AlertTriangle` ("Fleet EX-02 berhenti muat selama EX-02 breakdown, 9 truk menunggu."), grup "Excavator bebas" dan "Dari fleet lain"; baris: kode, model, status, fakta berlabel Posisi sekarang, Waktu muat, MF fleet ini, dampak fleet asal ("Fleet EX-04 berhenti, 4 truk jadi tanpa fleet" `text-sev-serious` + ikon), "Waktu muat 3,2 mnt (sebelumnya 2,8), MF F2 jadi 1,50" `tabular text-ink-3`. Konfirmasi `Dialog` menyebut titik muat/buang/truk tetap dan efek ke fleet asal. Kartu Papan Breakdown yang sudah diganti: "Diganti DT-107", setelah selesai tombol "Kembalikan DT-204 ke Fleet EX-02".

### 5.3 Tablet operator (1280 x 800 landscape, susunan HP di akhir bagian ini)

```
+-------------------------------------------------------------------+
| DT-204 Agus S. Siang 10.42.07 Connected [=] |
| NIK BKA-1928 |
+----------------------------------------+--------------------------+
| | ( 40 ) 32 km/jam |
| +---+
| PETA NAVIGASI (course-up) | Menuju 1,2 km, 4 mnt|
| garis rute tebal, tujuan, unit lain| Dumping Barat 1 |
| +---+---+
| | Ritase | Status |
| | 23 | Operasi |
| | Shift ini 5 / 22 |
| | Unit hari ini 39 (truk) |
| +---+---+
| | Penugasan aktif (ikon + |
| | label per field) |
| | [ Shift selesai ] |
+----------------------------------------+--------------------------+
| [ Chat (2) ] [ ##### Laporan Event (merah) ##### ] |
+-------------------------------------------------------------------+
```

- Target sentuh minimal 64 px, jarak antar tombol minimal 12 px.
- Panel kanan 560 px (peta sekitar 56% di layar 1280), urutan: blok Arahan pemandu arah (kalau ada arahan dan kartu Penugasan tidak tampil; latar `bg-accent/15` + garis kiri `border-l-[6px] border-accent`, di luar rute `st-delay`; disembunyikan bersama blok Menuju selama unit breakdown) dengan kolom rambu + speed sebaris di kanannya (selama blok Arahan tampil: kolom `border-l`, rambu `size-[4.5rem] border-[7px]` di atas angka speed `text-hero` + satuan; tinggi baris 137 px = tinggi dua blok lama, jadi panel 1280x800 tetap muat; HP: arahan lalu baris speed bertumpuk), tanpa arahan: rambu + speed besar satu baris, Menuju (jarak dan ETA sebaris dengan label), Ritase dan Status berdampingan, lalu satu bagian di bawah berisi kartu penugasan (Penugasan aktif, atau Penugasan "Menunggu penugasan dari dispatcher" untuk unit tanpa penugasan) + tombol Shift selesai. Penugasan yang punya penugasan tampil sebagai popup di atas panel (lihat Kartu penugasan). Label tiap blok `text-dense text-ink-2` dengan ikon lucide `size-4` (`Navigation`, `Repeat`, titik status, `ClipboardList`). Panel menggulir sendiri kalau isinya lebih tinggi dari layar.
- Warna tombol tablet (keputusan Abel 8 Nov): kuning (`default`, accent) = Shift selesai dan Lapor kendala, hijau (`success`, `--st-operating` dengan teks `--accent-ink`) = Mulai kerja dan Mengerti di broadcast Kondisi aman, merah (`destructive`) = breakdown.
- Tombol Shift selesai (ikon `LogOut` + teks, `components/tablet/shift-end.tsx`): tablet di panel kanan lebar penuh `h-16`, HP di bar atas `h-11`. Selalu kuning; lewat jam selesai shift milik sesi muncul baris kedua "Lewat n mnt" dan pita merah tipis di bar atas. Ditekan membuka modal konfirmasi "Selesaikan shift sekarang?" (`ShiftEndConfirm`, `role="alertdialog"`, lapisan `LAYER.toastModal`, Batal / Ya, isi HM akhir) baru lembar ringkasan dengan kolom HM akhir (`HmField`, terisi HM sistem, kotak patokan "HM awal shift ini" atau "HM terakhir tercatat" kalau HM awal belum ada, tombol "Pakai HM terakhir"; di bawah patokan ditolak, selisih besar minta tekan kedua "Ya, HM sudah benar"). Standby di tengah shift (kerja sudah pernah dimulai di sesi itu) menampilkan kartu Arahan dengan tombol **Lanjut kerja**. Menu: sebelum kerja pertama dimulai tombol sekunder **Keluar dari unit** (ikon `LogOut`, `LeaveUnitButton` di `setup-screens.tsx`, konfirmasi lewat `confirm()` destruktif, `ConfirmHost` dipasang di `app/tablet/page.tsx`); sesudahnya tombol Shift selesai + catatan "Kerja sudah dimulai: keluar dari unit lewat Shift selesai." Tombol Keluar dari unit yang sama ada di kanan atas layar P2H dan Bugar selamat (HP: di bawah judul).
- Bar bawah dua tombol (`grid-cols-[1fr_2fr]`, urutan dari klien 24 Des): **Chat** `secondary` di kiri, lalu **Laporan Event** `destructive` (ikon `Wrench`, saat breakdown terbuka "Status breakdown"), satu baris tanpa chip status (status cukup di blok Status panel kanan, chip dihapus 12 Nov).
- Penanda muatan truk = blok Menuju: BERMUATAN `bg-accent text-accent-ink` + ikon `PackageCheck` di kotak terisi, KOSONG `bg-surface-2` + ikon `PackageOpen` di kotak garis putus-putus; label `text-title font-bold uppercase` (`role="status"`), baris kedua "Menuju <area>" dan jarak/ETA sebaris. Tinggi sama dengan blok Menuju lama supaya panel kanan 1280 x 800 tetap muat.
- Pita antrean tablet (`QueueBar`): di bawah pita koneksi, ikon + teks. Kuning (`st-delay`) = cuma belum terkirim, merah (`st-breakdown`) = ada breakdown yang belum terkirim atau kiriman yang tidak diterima. Pesan chat yang menunggu bergaris putus-putus dengan teks "Belum terkirim".
- Tema siang (terang kontras tinggi) dan malam (gelap redup, teks `#D8D1C3` biar tidak silau). Otomatis per shift; pilihan manual di Menu cuma berlaku sampai shift berganti (`fms.tablet.theme` = `tanggal|shift|tema`).
- **Kartu penugasan** (`AssignmentPanel` di `components/tablet/assignment-card.tsx`), satu komponen di panel kanan di atas Shift selesai (dipakai juga di dalam popup Penugasan). Kerangka sama: `rounded-control bg-surface-1 p-4`, label `text-dense` dengan ikon `ClipboardList`, judul fleet/tugas `text-section font-semibold`, `dl` 2 kolom (label `text-dense text-ink-2` dengan ikon: Alat muat `Shovel`, Front loading `MapPin`, Dumping point `Flag`, Material `Layers`, Target `Target`, Truk `Truck`, Dari `UserRound`; nilai `text-ui font-semibold`); kode truk alat muat tidak dipotong di tanda hubung.
  - **Penugasan** (Standby S04/S06 tanpa perintah tertunda dan P2H tidak menunggu approval, sebelum Mulai kerja; tidak pernah tampil bersama popup perintah): `border-2 border-accent`, label `text-accent-text`, satu baris penjelasan `text-dense text-ink-2`, baris Dari ikut, lalu Lapor kendala (kuning) dan Mulai kerja (hijau) berdampingan `h-16` (tanpa penugasan: Lapor kendala selebar kartu). Selama kartu ini tampil blok speed dan Menuju disembunyikan (unit ditahan diam). Tanpa penugasan (`kind` `none`) kartu tetap di panel kanan dan muat di 1280 x 800 tanpa gulir.
  - **Popup Penugasan** (`AssignmentModal`, unit punya penugasan, meeting 11 Des): pembungkus `fixed inset-x-0 top-14 bottom-24` (HP `bottom-20`; di antara bar atas `h-14` dan bar bawah, jadi Menu untuk Keluar dari unit dan Chat ke dispatcher tetap bisa dibuka; versi `large` memperbesar judul, nilai, dan tombol `h-20` di tablet) dengan latar `bg-bg/85`, isi di tengah `role="alertdialog"` `aria-modal`, `max-w-[960px]`, kartu `rounded-float p-8 shadow-float` (HP `p-4`, selebar layar) yang menggulir sendiri kalau terlalu tinggi. Esc dan tap latar tidak menutup. Lapisan `LAYER.sheet`: di bawah popup chat dan popup perintah, dan tidak dirender selama lembar (Laporan Event, Chat, Menu) atau alur Shift selesai terbuka.
  - **Popup perintah** (`OrderCard`, meeting 11 Des): pembungkus dan ukuran sama dengan popup Penugasan (`fixed inset-x-0 top-14 bottom-24`, `bg-bg/85`, `max-w-[960px]`, `border-2 border-accent-line`, tombol Terima selebar kartu `h-20`), lapisan `LAYER.orderCard`, tidak tertutup Esc.
  - **Penugasan aktif** (setelah Mulai kerja): `border border-line`, tanpa baris Dari dan tanpa tombol. HP: Material dan Target disembunyikan supaya peta tetap kelihatan.
- Blok Menuju cuma dirender kalau ada tujuan. Blok Status menampilkan alasan: "Standby: Menunggu perintah".
- Lembar **Laporan Event** (`EventReportSheet` di `tablet-main.tsx`, logika urut/cari di `event-report.ts`): satu kolom di semua lebar (12 Nov): "Status sekarang", lalu Lanjut operasi (kuning) dan **Lapor breakdown** (`destructive`, ikon `Wrench`) berdampingan `h-20` (`grid-cols-2`, HP bertumpuk; 14 Nov, supaya breakdown kelihatan tanpa gulir di 1024 x 768), kotak cari `h-16`, Standby, Delay, Idle. Lapor breakdown membuka lembar "Lapor breakdown" (tombol Kembali seperti grup Idle) berisi kotak Breakdown `border-2 border-st-breakdown/70 bg-st-breakdown/10` (textarea autofocus + tombol merah Kirim laporan breakdown). Tombol alasan (`ReasonButton`): kotak kode `size-12` (S abu standby, D/F/R/P kuning delay) + nama, ikon `Pin` + "Disematkan" untuk kode yang disematkan, 4 per baris di tablet mendatar, 2 di layar sedang, 1 di HP. Tombol yang sedang berlaku diberi cincin `ring-ink` + offset dan ikon `Check` (`aria-pressed`), bukan warna saja; grup Idle yang berisi kode aktif juga ditandai.
- **Kartu unit lain** (`OtherUnitCard` di `components/tablet/other-unit-card.tsx`): pencet ikon unit lain di peta (area sentuh 24 px), ikonnya jadi berwarna status dan kamera ikut unit itu. Kartu `rounded-float bg-surface-1 shadow-float` di bawah peta (bukan modal, peta tetap kelihatan; tablet `w-96` kiri bawah, HP selebar peta): kode `text-title`, fleet, status + alasan, aktivitas, speed/batas, muatan, lokasi, jarak dari saya, tanpa nama operator; tombol Kembali ke unit saya `h-14` (ikon `LocateFixed`).
- **Blok Arahan** (S6, dipindah S7; `GuidanceCard` di `components/tablet/guidance-card.tsx`, logika di `guidance.ts`): baris paling atas panel kanan (HP: baris pertama di bawah peta, `col-span-2` + garis bawah), jadi peta bebas sama sekali. `py-1.5 pr-3 pl-4` (HP `pl-3`), tanpa bayangan. Kotak panah `size-16` (HP `size-14`) `bg-accent text-accent-ink` (ikon lucide per manuver: `CornerUpLeft` kiri, `CornerUpRight` kanan, `ArrowUp` lurus, `ArrowUpLeft` ambil kiri, `ArrowUpRight` ambil kanan, `Undo2` putar balik, `Flag` tiba), di sebelahnya jarak `fmtDistance` `text-hero tabular` di atas aksi `text-title` ("Belok kiri ke HR-02"), baris bawah panah kecil langkah sesudahnya + `text-section text-ink-2` ("Lalu lurus 50 m, belok kiri"). Keluar dari rute: latar `bg-st-delay/15`, kotak `bg-st-delay` dengan `TriangleAlert`, jarak ke garis rute + "Kembali ke HR-02", baris bawah "KELUAR DARI RUTE" tebal. Tombol Ikut arah tetap di kiri atas peta. Tombol suara `size-10` di kanan baris bawah (`Volume2` / `VolumeX`, `aria-pressed` = suara aktif). `role="status"` label "Arahan". Pengumuman suara lihat bagian 8.
- **Banner pelanggaran** (S7, `ViolationBanner` di `tablet-main.tsx`): kiri atas peta di atas tombol Ikut arah, tampil selama bingkai merah tampil (overspeed atau di dalam area terlarang). `role="alert"`, `w-full max-w-[560px] rounded-float border-2 border-st-breakdown bg-surface-1 shadow-float p-3` (HP `p-2`), kotak ikon `size-11` (HP `size-9`) `bg-st-breakdown text-bg` dengan `TriangleAlert`, baris `text-title font-semibold` (HP `text-section`): "Overspeed {spd} / {batas} km/jam" (`tabular`) dan/atau "Masuk zona terlarang: {nama}". Tidak bisa dipencet (peta di bawahnya tetap bisa disentuh).
- **Bar atas tablet**: setelah kode unit, `OperatorAvatar` (`size-9`, HP `size-7`, inisial kalau belum ada foto, gambar dekoratif `alt=""`) + nama operator `text-section` dengan "NIK ..." `text-label text-ink-3` di bawahnya (keduanya `sr-only` di HP), nama shift. Jam (`ml-auto`) di kanan tepat sebelum titik `bg-st-operating` + "Connected" atau titik `bg-st-breakdown` + "Terputus" (teks `sr-only` di HP).
- **Pita putus** (24 Des): baris `role="alert"` di bawah bar atas, `border-st-breakdown bg-st-breakdown/15` + ikon `WifiOff` + teks, cuma selama putus. Speed, batas, dan jarak "-" atau hilang, tidak pernah angka terakhir.
- **Cincin unit sendiri** (S7, mati selama putus, layer `me-glow` di `tablet-map.tsx`): lingkaran `--accent` blur 0,6 di bawah ikon unit sendiri, denyut ~1,2 s (opacity 0,15 sampai 0,5, radius 22 sampai 30) di loop frame 20 fps; diam di nilai awal kalau `prefers-reduced-motion`.
- **Perbaikan selesai**: tanpa layar khusus (dihapus 13 Nov). Tablet logout otomatis ke layar login + toast sukses "Perbaikan <unit> selesai. Silakan login lagi."
- Chat tablet (`ChatSheet`, `Sheet` dengan `overMap`): mulai 1024 px dirender di dalam kotak peta (`lg:absolute`, bukan modal) sehingga panel kanan dan bar tetap bisa ditekan, di bawah itu `fixed inset-0`. Satu kolom: riwayat, pesan cepat 2 kolom (`max-h-52`, digulir; HP 1 kolom), lalu kotak Tulis pesan dan Kirim sebaris. Jam bar atas dan jam pesan sampai detik.

Susunan HP (lebar < 768 px, varian `max-md:` Tailwind, layout tablet tidak berubah): peta di atas, panel di bawahnya (blok Arahan pemandu arah selebar penuh kalau ada, lalu speed + tujuan + ritase/status), bar bawah 2 tombol tetap. Popup Penugasan di HP juga tampil (selebar layar, `p-3` di luar kartu). Cuma kartu tanpa penugasan ("Menunggu penugasan dari dispatcher") yang ada di panel bawah peta setelah Ritase/Status, lebar penuh; speed dan Menuju disembunyikan selama Penugasan tampil. Layar pilih unit 2 kolom, login dan keypad PIN bertumpuk atas-bawah (daftar operator satu nama satu baris di semua lebar: `OperatorAvatar` `size-14` + nama + "NIK ..., Operator unit ini"), P2H 1 kolom, sheet (status breakdown, chat, menu) 1 sampai 2 kolom, Laporan Event selalu 1 kolom. Dicek di 390 x 844, 393 x 852, 430 x 932.

#### Notifikasi tablet (modal)

Semua notifikasi yang masuk ke tablet tampil sebagai modal di tengah layar, satu per satu (`components/tablet/tablet-toaster.tsx`, antrean di `toasts.ts`). Sejak 8 Des 2026 tidak ada lagi tumpukan toast atas tengah, dan pesan dispatcher tidak mengambil satu layar penuh (permintaan Bang Kholil; sejak 11 Des popup pesan lebih besar, lihat di bawah). Ini komponen terpisah dari toast control room (`alert-toaster`).

- Kartu lebar maksimal 560 px, latar `bg/70`, judul `text-title`, label jenis `text-dense`, badan `text-section`. Tanpa `backdrop-blur`, warna hanya token.
- Pesan dispatcher (meeting 11 Des) memakai popup besar sendiri, `ChatModal` (`role="alertdialog"`): kartu maks 960 px, tepi `border-2 border-accent-line`, latar `bg/85`, kotak ikon `size-16`, jam pesan di kanan judul, isi pesan `text-kpi` di kotak `bg-surface-2` (HP `text-title`), lalu bagian **Balas cepat**: tombol `touch` per pesan cepat Master Data (grid 3 kolom, 2 di layar sedang, 1 di HP). Satu ketukan = kirim, tandai terbaca, tutup, toast "Balasan terkirim: {teks}" (tanpa sinyal: masuk antrean, peringatan "Belum terkirim"). Di bawahnya OK (tandai terbaca) dan Buka Chat. Selama mengirim semua tombol mati.
- Pesan dispatcher tidak pernah tertutup sendiri: cuma balas cepat, OK, atau Buka Chat yang menutupnya (latar dan Esc tidak berlaku, MoM 5 Des poin 12), dan tidak pernah dibuang dari antrean. Jenis lain tertutup sendiri 5 detik sesudah tampil (`TOAST_MS`), bisa ditutup lebih cepat lewat Tutup, latar, atau Esc.
- Antrean: yang baru langsung tampil di depan, yang tertunda menunggu di belakangnya dan baru mulai hitung mundur saat tampil; "n notifikasi lain menunggu" di atas tombol. Maksimal 3 (`TOAST_MAX`), lewat batas yang dibuang notifikasi lain paling lama, bukan pesan dispatcher. Bunyi tetap dari `play()` yang sudah ada.
- Setiap jenis punya ikon + label + warna token (garis atas dan kotak ikon), tidak pernah warna saja:

| Jenis                                                                                                | Ikon             | Token            | Tombol di modal                                       |
| ---------------------------------------------------------------------------------------------------- | ---------------- | ---------------- | ----------------------------------------------------- |
| Pesan (chat dispatcher, kecuali lembar Chat sedang terbuka)                                          | `MessageSquare`  | `--accent`       | Balas cepat, OK, Buka Chat                            |
| Breakdown (tahap berubah)                                                                            | `Wrench`         | `--st-breakdown` | Buka Status breakdown (tidak ada kalau sudah selesai) |
| Perintah diterima                                                                                    | `ClipboardCheck` | `--st-operating` | tidak ada                                             |
| Status perintah (selesai/dibatalkan)                                                                 | `ClipboardList`  | `--st-standby`   | tidak ada                                             |
| Ritase tercatat                                                                                      | `Repeat`         | `--chart-1`      | tidak ada                                             |
| Zona (area front, disposal, speed zone)                                                              | `MapPin`         | `--st-delay`     | tidak ada                                             |
| Zona terlarang                                                                                       | `TriangleAlert`  | `--st-breakdown` | tidak ada                                             |
| Pengingat shift selesai                                                                              | `AlarmClock`     | `--sev-serious`  | Shift selesai                                         |
| Penugasan baru / selesai                                                                             | `ClipboardList`  | `--accent`       | tidak ada (modal: fleet, alat muat, titik, material)  |
| Rambu ~200 m di depan rute (S5, "Rambu 190 m: Tikungan tajam", nada `play('sign')` 784 lalu 1046 Hz) | `TriangleAlert`  | `--st-delay`     | tidak ada (modal: rambu, jarak, lokasi jalan)         |
| Batas speed otomatis turun ~200 m di depan (S7, "Batas speed 20 km/jam dalam 200 m", nada sama)      | `TriangleAlert`  | `--st-delay`     | tidak ada (modal: rambu, jarak)                       |

- Bukan modal notifikasi: perintah dispatch baru (`OrderCard` di `tablet-main.tsx`, popup di tengah layar dengan latar redup yang menghalangi peta sampai Terima, atau sampai dibatalkan/diganti; Esc tidak menutup), broadcast (popup besar di tengah dengan latar redup, `BroadcastModal`, `role="alertdialog"`; garis waktu di atas popup terisi 10 detik (`BROADCAST_MS`) lalu popup tertutup sendiri dan dianggap sudah dibaca, tombol Mengerti menutup lebih cepat; kuning dengan `TriangleAlert`, kecuali pesan cepat BC06 "Kondisi aman" yang hijau `--st-operating` dengan `CircleCheck` dan tombol Mengerti hijau), overspeed (bingkai merah + bunyi). Pesan chat saat lembar Chat terbuka tidak dibuat modal. Laporan breakdown yang baru dikirim operator sendiri tidak dibuat modal (sudah ada konfirmasi kirim).
- Urutan lapisan di `components/tablet/layers.ts` (satu tempat): lembar `z-40`, modal notifikasi `z-50`, popup broadcast `z-60` (`LAYER.toastStack`), popup perintah `z-70` (`LAYER.orderCard`), bingkai overspeed `z-80`. Jadi modal muncul di atas lembar yang terbuka, tapi tidak pernah menutup tombol Mengerti broadcast atau popup perintah.

## 6. Peta: spesifikasi layer (urutan bawah ke atas)

1. Background `--bg`.
2. Basemap raster `basemap-{dark|light}.webp` (image source, koordinat di `site-meta.json`). Versi `@2x` untuk layar 2x yang lebar (> 1100 px), versi biasa untuk layar lain dan tablet. Kalau ada peta dasar upload yang aktif (`GET /api/site/map`, `GET /api/tablet/map`), layer `basemap` yang sama jadi source `raster` dengan `tiles` `/api/map/tiles/<id>/{z}/{x}/{y}?v=<versi>` (`version` = `processed_at` epoch ms; versi baru = source diganti, cache browser lama tidak terpakai), `bounds` + `minzoom`/`maxzoom` dari peta itu (tidak meminta tile di luar area), dan `raster-brightness-max` 0,75 di tema gelap (`basemapSource`, `basemapLayer` di `components/map/style.ts`). Mengganti peta dasar mengganti source di tempat (`site-map-layers.ts`), unit dan layer lain tidak dibangun ulang. Di Site Editor tab Peta, "Lihat" menimpa peta aktif dengan peta yang dilihat (prop `basemapPreview` di `EditorMap`, cuma saat tab Peta aktif), peta lain tidak berubah. Gambar bawaan jadi cadangan kalau tidak ada peta aktif atau file tile hilang. `maxBounds` dan `minZoom` kamera Site Monitor (`site-map.tsx`) = gabungan batas site dan batas peta aktif (`cameraBounds`, `cameraMinZoom`); peta lain (editor, pratinjau, tablet yang kameranya mengikuti unit) tidak dibatasi.
3. Kontur alam (`contours.geojson`): `--ink` opasitas 0,10 (indeks 0,22), 0,5 px; label RL di kontur indeks saat zoom >= 15.
4. Garis jenjang (`site-layout.geojson` layer `bench_crest` padat, `bench_toe` putus-putus), `dump_crest`/`dump_toe`; label `bench_label` ("RL 30").
5. Kolam, seam batubara, stockpile, pad, bangunan, conveyor, batas IUP (putus-putus panjang).
   - Desain pit (overlay DXF, source `design`, layer `design-line`, `design-point`, `design-label`; di atas batas IUP, di bawah geofence): garis dan titik `--map-design`, label "{elev} m" mulai zoom 16. Toggle: sakelar "Desain pit" di Tampilan peta; layer ikut peta yang membangunnya (layer di tiap peta site), data dari `GET /api/site/map`.
6. Geofence (gaya di 2.3).
7. Jalan: casing gelap + isi kerikil `#CFC5B3`, lebar ikut zoom dan `width_m`; ramp sedikit lebih gelap. Data jalan dari `GET /api/site/roads` (file `/api/map/site/road-network.geojson` profil site itu dipakai sampai data datang, jadi peta tidak kosong). Ruas nonaktif (`is_active = false`) tidak digambar di Site Monitor, tablet, dan `/site`; di Site Editor tampil garis putus `--ink-3` 2 px (`ed-road-inactive`).
   - STA jalan (S4, di bawah patok KM supaya patok menang tabrakan label): titik `--gf-waypoint` 2,5 px tepi `--bg` + label `STA 0+050` 10 px `--ink-2` halo `--bg`, diputar searah jalan dan digeser ke luar tepi jalan (offset ikut zoom). Makin rapat saat zoom masuk (S7): kelipatan 500 m (`sta-500`) mulai zoom 15, kelipatan 100 m lainnya (`sta-100`) mulai zoom 16, tiap 50 m (`sta-50`) mulai zoom 17, di bawah 15 tidak ada. STA manual (`sta-manual`) mulai zoom 15: titik 3,5 px, label Medium `--ink`, tanpa rotasi. Saat label bertabrakan yang menang: manual, lalu 500, 100, 50 m. Label boleh hilang kalau bertabrakan (jalan, nama jalan, patok KM tetap terbaca). Toggle: Site Monitor layer "STA jalan (zoom dekat)", Site Editor (View)/Editor sakelar "Patok STA" di Tampilan peta.
   - Rambu Site Editor (S5, source `signs`, layer `rp-sign` mulai zoom 14,5, di atas STA): batas speed = lingkaran `sign` yang sama dengan rambu otomatis + angka `--sign-ink`; stop = segi delapan `--sign-rim` tulisan STOP `--sign-face`; jenis lain = belah ketupat `--st-delay` tepi dan simbol `--sign-ink` (tanjakan ▲, turunan ▼, tikungan ↱, simpang +, area alat EX, debu ≋, larangan menyalip ⇉, teks bebas i), digambar `makeRoadSign` di `components/map/icons.ts` dengan font browser. Ukuran 0,75 di zoom 14,5, 1,1 di 17, 1,35 di 18,5; selalu tampil (`icon-allow-overlap`). Teks bebas punya label di bawah ikon mulai zoom 16 (`rp-sign-label`). Ruas yang punya rambu batas speed tidak lagi menampilkan rambu otomatis `road-sign`. Toggle: Site Monitor layer "Rambu jalan (zoom dekat)", Site Editor (View)/Editor sakelar "Rambu" di Tampilan peta. Ikon yang sama dipakai di pilihan jenis rambu (`signIconUrl` jadi data URL untuk `SearchSelect`).
   - Pratinjau import DXF (Site Editor, source `dxf-preview`): baris oke = titik `--info` 7 px cincin `--ink` (beda dari waypoint yang bercincin gelap), bermasalah = lingkaran kosong `--bg` cincin `--st-breakdown` 9 px; nomor baris di bawah titik. Peta zoom ke titik pratinjau.
   - Pratinjau desain pit (Site Editor tab Peta, source `design-preview`): garis putus `--accent` dengan pendar `design-preview-glow` berdenyut di bawahnya (4 sampai 12 px, opacity 0,15 sampai 0,5, siklus 1,2 s, 20 fps, cuma selama ada pratinjau; `prefers-reduced-motion`: diam 6 px opacity 0,3). Desain di luar site (zona UTM salah): kotak merah transparan `design-misplaced` (`--st-breakdown` isi opacity 0,12, garis 2 px), peta terbang ke kotak itu.
8. Rambu batas speed (lingkaran putih tepi merah + angka) berulang di sepanjang jalan tiap ~600 m, plus di zona speed; kecuali di ruas yang punya rambu batas speed Site Editor (S5, diganti `rp-sign`).
9. Patok KM (`km-post`, mulai zoom 13): kotak kecil `--ink` dengan angka `--bg`, KM bulat lebih besar.
10. Kamera (ikon kecil), label tempat. Nama area Site Monitor (source `area-labels`, di atas label tempat, di bawah jejak dan unit): nama geofence dari Site Editor di satu titik di dalam poligon (`areaLabelPoints` di `components/map/area-labels.ts`: pusat massa kalau di dalam, kalau tidak tengah potongan terlebar garis mendatar; multipolygon cuma bagian terluas; geofence nonaktif tidak diberi nama). Dihitung sekali tiap data geofence berubah, ikut invalidasi `geofence` dari SSE. `area-label` (muat, buang, fasilitas, terlarang) mulai zoom 13,8, Medium 10 sampai 14 px ikut zoom, `--ink`; `area-label-minor` (destination, checkpoint, zona speed) mulai zoom 16, Regular 10,5 px `--ink-2`. Halo `--bg` (terbaca di tema gelap dan terang), label yang bertabrakan disembunyikan. Toggle: Site Monitor layer "Nama area" (default nyala). Peta lain (tablet, playback, Site Editor) tidak mengisi source ini.
11. Jejak 10 menit (opsional), rute tugas (di tablet: garis tebal `--accent` dengan casing gelap).
12. Unit: ikon top-down per jenis (`dump_truck_large`, `dump_truck_mid`, `dump_truck_onroad`, `excavator`, `dozer`, `grader`, `water_truck`, `fuel_truck`, `light_vehicle`; kalau `equipment_model.icon` bukan salah satunya, peta memakai ikon cadangan per kelas lewat `unitIconKind`/`CLASS_ICON` di `components/map/icons.ts`: `adt` = `dump_truck_mid`, `wheel_loader` = `dozer`, `compactor` = `grader`, `tower_light`/`genset`/`manhaul`/`support` = `light_vehicle`; tablet: id `ADT*` = `dump_truck_mid`), 25 sampai 43 px tergantung zoom, diputar sesuai heading, warna asli gambar + halo gelap. Status: cakram warna status di bawah ikon (isi 50%, cincin tepi 4 px supaya tetap terbaca di sela sprite kuning), plus lencana di pojok (cakram penuh warna status, tepi `--bg`, simbol `--accent-ink`) untuk delay (jam pasir), standby (jeda), breakdown & maintenance (kunci pas), operasi tanpa lencana; Legenda (`components/live/map-controls.tsx`) memakai ikon yang sama (`Hourglass`, `Pause`, `Wrench`) dengan tiga bagian berbahasa biasa: "Status unit", "Cara baca unit", "Area di peta" (11 Des: istilah lencana, halo, arsir tidak dipakai di layar). Unit terpilih: cincin `--ink` 3 px + halo isi 18%, radius 17 sampai 27 px, digambar paling atas (bukan kuning, karena kuning = Delay). Offline redup 55% + cincin putus-putus `--ink-2` tanpa cakram. Truk bermuatan: tumpukan material gelap di bak. Truk kosong: gambar polos.
13. Seleksi: cincin putih 2 px + label pill; halo unit terpilih Site Monitor (`unit-selected`) berdenyut terang-redup (S7, `pulseLevel` di `components/map/pulse.ts`). Breakdown: cincin merah berdenyut. Overspeed aktif: cincin `--sev-serious`. Animasi berulang lain di peta: sorotan fitur terpilih Site Editor/`/site` dan cincin unit sendiri di tablet (bagian 8).

Ikon alat dari SVG tampak atas buatan Abel (`components/map/truck-sprites.ts`, dump truck bermuatan dapat tumpukan di atasnya), dirasterisasi ke canvas oleh `icons.ts` bersama cakram status (`statusDisc`), satu gambar per jenis + status + muatan, warna cakram dari token. Kalau SVG gagal dimuat, ikon cadangan digambar di canvas dengan badan berwarna status. Ikon unit digambar 1,5x, dan gambar baru dibuat saat layer memintanya (`styleimagemissing`) lalu di-cache per tema (detail di 04-architecture bagian 11).

## 7. Komponen inti

Komponen bersama yang sudah ada: `Badge` / `StatusBadge` / `ActivityBadge` / `StatusDot` (lencana status, aturan di 2.2), `MatchFactorGauge` (`dispatch/mf-gauge.tsx`, setengah lingkaran, pita 0,85 sampai 1,15 diarsir), `AlertDrawer`, `OrderCard`, `PeriodRange` (`components/shell/period-range.tsx`, logika `lib/period-range.ts`: filter waktu seragam 15 Des, Shift ini / Hari ini / Rentang tanggal dengan popover tanggal + jam, jalan pintas Kemarin, 7 hari, 30 hari, Bulan ini; tombol Terapkan mati + pesan kalau ujung kosong, awal di masa depan, akhir tidak sesudah awal, atau lebih dari 92 hari; akhir di masa depan dipotong ke sekarang; prop `maxMs` dan `shortcuts` untuk Playback 24 jam), `SearchSelect` (semua dropdown, lihat di bawah), `Chart` (ECharts, prop `marker` untuk garis waktu), `EmptyState` (isi di tengah mendatar dan tegak, `flex-1` mengisi sisa ruang induk flex; `className` boleh menambah `min-h-*` saat menggantikan tabel), `ErrorState`, `Skeleton`. Tambahan S7:

- `PageBody` + `PAGE_GUTTER` (`components/shell/page-header.tsx`): wadah halaman standar `px-5 py-5`, rata kiri, selebar layar (bagian 5.1).
- `ConfirmDialog` (`components/ui/confirm-dialog.tsx`): panggil `confirm({ title, message, confirmLabel, destructive, onConfirm })` (Promise `true`/`false`), `<ConfirmHost />` dipasang sekali di `(app)/layout.tsx` dan `(core)/layout.tsx`. `role="alertdialog"`, `bg-surface-2 sm:max-w-md`, versi `destructive` = ikon `TriangleAlert` di lingkaran `bg-st-breakdown/15` + tombol `destructive`. `onConfirm` ditunggu sambil tombol memuat (`Loader2`); gagal = dialog tetap terbuka. Saat ditutup fokus kembali ke tombol yang membukanya; kalau dibuka dari isi dropdown atau menu, ke tombol dropdown itu. Pengganti `window.confirm` (jangan pakai `window.confirm` lagi).
- `<select>` native (sisa lama, jangan dipakai di kode baru; sejak 15 Des tidak ada lagi `<select>` di `apps/web`, semua lewat `SearchSelect`): gaya global di `globals.css` (di luar `@layer`, jadi menang atas `px-*` komponen): `appearance: none`, panah token `--select-chevron` (`tokens.css`, warna `--ink-3` per tema), teks pilihan satu baris dan dipotong "..." (`nowrap` + `ellipsis`), di Chrome base-select `align-items: center` supaya label di tengah vertikal, padding kiri 0,5rem dan kanan 2rem (0,5rem jarak tepi + panah 1rem + 0,5rem jarak), sama dengan `SearchSelect`. Komponen cukup kasih tinggi, border, latar, dan ukuran teks. Daftar pilihan yang terbuka juga bergaya FMS lewat CSS `appearance: base-select` (Chrome/Edge 135+, di `@supports`): kotak `--surface-2` + border `--line` + `--shadow-float`, opsi hover `--surface-3`, opsi terpilih `--accent-text` tebal. Gaya ini cuma cadangan supaya `<select>` yang tersisa tetap seragam; Safari/Firefox tetap daftar bawaan OS.
- Tombol tutup toast (sonner): warna lewat `classNames.closeButton` di `providers.tsx` (`--surface-2`, hover `--surface-3` + teks `--ink`), karena bawaan sonner memakai abu tema terang.
- **Semua dropdown pakai `SearchSelect`** (permintaan Abel 15 Des: baris pertama selalu kolom cari, tidak perlu gulir satu per satu). Jangan menambah `<select>` native atau Radix `Select` baru; gaya `<select>` di atas cuma cadangan.
- `SearchSelect` (`components/ui/search-select.tsx`): `Popover` dengan kolom cari di atas daftar, opsi `{ value, label, icon? }`, panah atas/bawah, Enter pilih, Esc tutup. Popover `modal` (daftar tetap bisa di-scroll di dalam Dialog), prop `placeholder` (teks `text-ink-3` saat belum ada pilihan), `aria-invalid` (tepi merah `--st-breakdown`) dan `aria-describedby` (pesan salah). Dipakai semua dropdown control room dan tablet. Tes e2e memilih opsi lewat `pickOption` di `e2e/helpers.ts`.
- Isian wajib (`components/ui/label.tsx`): `<Label required>` untuk label shadcn, `<LabelText required>` di dalam `<label>` yang membungkus input, `<RequiredMark srLabel>` untuk judul kelompok tanpa satu input (mis. bagian P2H). Tanda = bintang `*` `ml-0.5 text-st-breakdown` `aria-hidden`; input-nya wajib `aria-required` (pemanggil yang memasang). Bintang cuma untuk isian yang memang ditolak validasi kalau kosong. Jangan tulis bintang manual.
- `MapLayers` (`components/geofences/map-layers.tsx`): panel "Tampilan peta" yang menempel di kiri peta Site, sakelar layer + legenda, bisa disembunyikan jadi strip tegak (bagian 2.3). Di file yang sama `TrailButton`: tombol "Jejak hauler" + popover di kanan atas peta Site Editor.
- `ListGroup` + `useCollapsed` (`components/geofences/list-group.tsx`): grup akordeon daftar kiri Site Editor, buka/tutup diingat (`useStored` di `lib/use-stored.ts`).
- `Tabs` + `TabsList variant="line"`: tab garis bawah aksen, dipakai detail unit, Site Editor, dan Performance (tab jenis hauling).
- Kartu site di Semua site (`components/sites/sites-view.tsx`): grid 1/2/3 kolom (`md`, `xl`), `rounded-control border-line bg-surface-1 p-4`, nama `text-section` + `Badge` (Online `operating`, Offline `breakdown`), peta kecil `aspect-video` (`site-preview.tsx`, SVG: jalan `road-*`, area `gf-*`, titik area berukuran layar tetap), angka unit `text-kpi` di bawah `StatusDot`, tombol kuning selebar kartu, layar memuat `components/shell/site-loading.tsx`. Umur data ditulis "14 menit lalu" (`lib/data-age.ts`), tanpa jam: halaman lintas site tidak punya zona waktu.
- Sites overview (`components/tv/`): panggung 1920 x 1080 yang diperbesar dengan `transform: scale`, jadi ukuran di `tv-stage.tsx` ditulis dalam px panggung (pengecualian dari skala `text-*`) dan sebanding di TV mana pun. Teks terkecil 24 px, jam 56 px, angka status 60 px (76 px di satu kartu). Peta memakai `SiteMap` dari `site-preview.tsx` dengan titik unit di atasnya, bergeser 10 gambar per detik. Breakdown dan Kritis berbentuk kotak, status lain bulat, Peringatan segitiga.
- Placeholder: setiap isian teks dan angka punya contoh isian (`tr('Contoh: ...')`). Gayanya satu tempat, `::placeholder` di `globals.css`: berat 300, `--ink-3`. Placeholder tidak menggantikan label.
- `usePagination(rows)` (`components/ui/pagination.tsx`): halaman untuk daftar yang datang utuh. Memberi `visible`, `bar` ("1 sampai 25 dari 240", baris per halaman, sebelumnya, berikutnya) dan `toFirst()`, yang dipanggil saat saringan atau urutan berubah. Dipakai halaman Pengguna; daftar baru memakai ini, bukan `useShowAll`.
- `SortHeader` (`components/ui/sort-header.tsx`): kepala kolom yang bisa diurutkan (`label`, `dir`, `onSort`, `num`), dengan panah dan `aria-sort`. Dipakai tabel Unit, Pengguna, dan Laporan (`look="report"`). Jangan menulis kepala urut sendiri.
- `Button` varian `edit` (`border-info/50 text-info hover:bg-info/10`, aksi Ubah di baris tabel) dan `danger` (`border-st-breakdown/50 text-st-breakdown hover:bg-st-breakdown/10`, aksi Hapus di baris tabel; konfirmasinya tetap `destructive` penuh). Dipakai Master Data.

Kartu KPI, chat, tabel, dan timeline dibuat di halaman masing-masing dengan gaya yang sama: angka `tabular-nums`, bubble operator vs dispatcher beda sisi & warna permukaan, header tabel sticky, angka rata kanan.

Pola tabel matriks hak akses (`components/access/`, dipakai lagi untuk tabel centang lain):
- `<table>` asli `border-separate border-spacing-0` di wadah `overflow-auto` yang mengisi sisa layar. `thead` lengket di atas, kolom pertama (`th scope="row"`: ikon + label + deskripsi) lengket di kiri, sel pojok di atas keduanya. Sel lengket wajib buram (`bg-surface-1`); tint di sel lengket ditumpuk lewat span absolut, bukan mengganti latar.
- Baris pemisah grup: `bg-surface-2`, label kecil `text-ink-2` semibold.
- Sel centang: target 32 x 32 px (Radix Checkbox sebagai tombol transparan) dengan kotak visual 20 px, tercentang = isi `accent` + centang `accent-ink`. Fokus keyboard pakai `ring-2 ring-accent` (dengan `outline-none` + `focus-visible:outline-2` outline tidak tampil di checkbox ini).
- Sel terkunci: kotak putus-putus `surface-3` (centang atau kosong) + ikon gembok, berupa tombol `aria-disabled` yang bisa difokus dengan tooltip alasan.
- Sel berubah: `data-changed="true"`, latar `accent/10`, titik `accent` di pojok kanan atas, teks sr-only "diubah" yang dirujuk `aria-describedby` checkbox/pilihan halaman awal (terbaca saat fokus). Halaman awal yang pindah sendiri diberi lencana "otomatis".
- Bar bawah cuma saat ada perubahan: titik aksen + "{n} perubahan belum disimpan", masalah validasi pertama (ikon + teks `st-breakdown`), Batalkan (ghost) dan Simpan (utama, mati kalau ada masalah). Simpan selalu lewat dialog ringkasan. Bentrok versi tampil sebagai banner `role="alert"` warna `st-delay` dengan tombol Muat ulang.

Pola layar Jam shift (`components/shifts/`):
- Token `--shift-ds` (`#d95926` gelap, `#eb6834` terang + cetak) dan `--shift-ns` (`#3987e5` / `#2a78d6`), kelas `bg-shift-ds/20 border-t-2 border-shift-ds` (sama untuk NS). Diambil dari palet grafik dua seri yang lolos tes buta warna; segmen shift selalu berlabel teks, tidak cuma warna. Kartu shift memakai garis kiri 4 px warna shift.
- **Semua isian tanggal pakai `DateField`** (`components/ui/date-field.tsx`) dan semua isian jam pakai `TimeField` (permintaan Abel 27 Des): `type="date"`, `type="time"`, dan `<select>` native ditolak `native-fields.test.ts`. `DateField`: tombol berisi tanggal + ikon kalender di tepi kanan (jarak ke tepi sama kiri kanan), kalender mulai Senin, hari ini bergaris tepi, tanggal terpilih kuning, tombol Hari ini, prop `min` dan `max`, panah / PageUp / PageDown / Enter / Esc (Esc cuma menutup kalender). `TimeField` di filter sempit memakai prop `compact`.
- `TimeField`: input teks jam (`inputMode="numeric"`, placeholder `06:00`, ketikan `7`, `730`, `7.30` dinormalisasi jadi `HH:MM` saat blur) + tombol ikon jam (`aria-label` "Pilih jam") yang membuka `Popover` daftar 96 pilihan tiap 15 menit (`role="listbox"`, nilai aktif di tengah, panah/PageUp/PageDown/Home/End/Enter). Error di bawah input warna `st-breakdown` dengan ikon, terhubung lewat `aria-describedby` + `aria-invalid`; tanpa error tampil hint `ink-3`. Border tetap merah saat fokus.
- `ShiftTimeline`: bar 24 jam (tick tiap 3 jam), segmen DS/NS berlabel (NS terbelah di tengah malam), pita ISHOMA berlabel di bawahnya, `role="img"` + kalimat jadwal.
- `ScheduleStrip` (pratinjau): baris "Jadwal sekarang" vs "Setelah diubah" dari mulai shift berjalan sampai 24 jam setelah jadwal baru berlaku, segmen berlabel "06.00 sampai 18.00", shift transisi diberi `outline-2 outline-accent` + label "Transisi 13 jam" (`accent-text`). Tengah malam ditandai tick di atas dan bawah baris (bukan garis menembus teks) + nama hari di kepala.
- Kartu "Terjadwal" / "Shift transisi berjalan": panel `border-accent/60` dengan ikon + tiga kalimat ringkasan; batal lewat dialog dengan tombol `destructive`.

Pola layar Kehadiran (`components/attendance/`):
- Kartu ringkasan = tombol `aria-pressed` (ikon + label + angka `text-kpi` + baris kecil), yang aktif `border-accent bg-surface-3`; klik lagi melepas filter. Filter aktif tampil sebagai chip di bawah kartu: "Filter: {label}" + tombol X (`aria-label` "Hapus filter {label}"). Hasil saring kosong = EmptyState "Tidak ada operator yang cocok" + tombol Hapus filter.
- Status kehadiran = `Badge` dengan ikon: Tepat waktu `CircleCheck` nada `operating`, Terlambat `Clock` `delay` (menit "+23 mnt" tebal di dalam lencana), Belum hadir `CircleDashed` `neutral`, Tidak hadir `CircleX` `breakdown`, Di luar jadwal `UserRoundPlus` `standby`. Label Pindah unit/Pengganti/Di luar jadwal = chip kecil `rounded-sign border` di sel Unit dipakai (tag, bukan status). P2H = `Badge`: Lolos `operating`, Tidak lolos `breakdown`, Belum `neutral`.
- Tabel dalam wadah `overflow-x-auto bg-surface-1`, kolom Operator (nama + NIK) lengket kiri dengan latar buram yang sama, baris bisa diklik dan Enter (laci rincian pola `AlertDrawer`).
- Daftar panjang di layar (Operator, Unit, Kehadiran, tabel Laporan): 50 baris pertama + "Tampilkan semua (n)" / "Tampilkan lebih sedikit" (`useShowAll`, `SCREEN_ROWS` di `components/ui/show-all.tsx`); cari dan filter tetap mencari semua baris. Tabel Laporan juga punya kotak cari global dan header kolom yang bisa diurut (naik, turun, urutan asli; panah + `aria-sort`) lewat `lib/report-table.ts`; tabel Ringkasan tidak ikut disaring atau diurut; Excel/CSV tidak terpengaruh, Cetak tetap semua baris dengan urutan terpilih.
- Operator di detail unit dan kartu Dispatch: nama operator yang login; kalau tidak ada, nama roster + teks kecil "terjadwal" (`text-ink-3`).
- Tablet, kotak cari "Operator lain crew ini": input 56 px dengan ikon Search, hasil berupa tombol bergaya sama dengan roster (nama + "Terjadwal di {unit}", `aria-pressed`, tinggi 80 px), satu nama satu baris lebar penuh.

Pola layar daftar Unit (`components/units/`):

- Tabel lega: baris 48 px (`h-12`), padding sel 16 px (`px-4`), belang `even:bg-row-alt`, hover `bg-surface-2`, kepala `sticky top-0` (menempel mulai `2xl`; di bawahnya tabel digulir mendatar). Header = tombol urut dengan `aria-sort`; urutan baris beku (cuma dihitung ulang saat header diklik atau saringan berubah), isi sel ikut live.
- Baris = link ke `/units/{id}` (link di kode unit diregangkan menutupi baris lewat `after:absolute after:inset-0`), jadi Enter dan buka tab baru jalan.
- Kotak hitungan Operasi, Delay, Standby, Breakdown = tombol `aria-pressed` (`StatusBadge` + angka `text-kpi`); Maintenance ikut Breakdown, Offline tidak masuk kotak. Operator = yang sedang login saja, "-" kalau tidak ada (beda dengan detail unit dan Dispatch).
- Chip "Berhenti pada saat status Operasi" (S7): tombol `aria-pressed` `h-9` dengan ikon `CirclePause` + label + jumlah `tabular`, aktif `border-accent/60 bg-surface-3`. Di sel Status, setelah lencana: alasan `text-dense text-ink-2` ("Berhenti tanpa alasan" `text-st-delay`) + ikon `Timer` dan lama diam `tabular text-ink-3`.
- Kosong dan hasil saring kosong: `EmptyState` `min-h-96` di tengah.
- Detail unit `/units/[id]`: di layar `lg` ke atas kartu kiri (`UnitLiveColumn`) `sticky` setinggi layar (`h-[calc(100dvh-126px)]`, tidak ikut tinggi kolom kanan), header dan tombol bawah diam, isi tengah menggulir sendiri; cuma kolom kanan (periode + tab) yang ikut gulir halaman. Layar sempit: satu kolom biasa.

Basis komponen dari shadcn/ui, tapi gaya disesuaikan token di atas (jangan biarkan tampilan default shadcn).

## 8. Gerak & suara

- Gerak hanya untuk perubahan: toast alert masuk, cincin breakdown berdenyut, kamera peta `flyTo` 600 sampai 900 ms. Angka KPI berubah langsung (tanpa animasi menghitung).
- Sorotan berdenyut (S7): fitur terpilih di Site Editor dan `/site` (`startPulse` di `components/map/pulse.ts`, paint property opacity naik-turun kosinus ~1,2 s, maks 20 fps, cuma jalan selama ada yang dipilih), halo unit terpilih Site Monitor (`pulseLevel` di loop frame peta), dan cincin cahaya unit sendiri di tablet (`me-glow`). Tujuannya supaya yang dipilih cepat ketemu, bukan hiasan.
- Hormati `prefers-reduced-motion`: matikan denyut (sorotan dan cincin tampil statis), kamera pindah instan.
- Suara via Web Audio (tanpa file): breakdown = dua nada 880/660 Hz x3; overspeed (tablet) = bip 1 kHz tiap 600 ms; pesan & perintah = dua nada lembut; rambu di depan (tablet) = dua nada naik segitiga 784/1046 Hz. Tombol bisu di bar atas. Audio baru aktif setelah interaksi pertama (aturan browser), jadi halaman pertama punya tombol "Aktifkan suara" (berbunyi pendek sekali sebagai tanda aktif, lalu berubah jadi tombol bisu). Muat ulang halaman = klik lagi. Yang berbunyi: alert (breakdown, overspeed, zona terlarang, alert warning), pesan operator, rambu di depan (toast tablet jenis `sign`), dan tahap baru status breakdown di tablet (`play('order')`); toast ritase & zona biasa tidak berbunyi.
- Suara pemandu arah tablet (S6, `lib/speech.ts`): Web Speech `speechSynthesis`, `lang` `id-ID` atau `en-US` ikut bahasa aktif, dibuka tap login tablet (`setup-screens.tsx` memanggil `unlock()`, yang juga memanggil `primeSpeech()`); halaman tablet dimuat ulang dengan sesi tetap = tap pertama di mana saja membuka lagi semua bunyi tablet (`pointerdown` sekali di `tablet-main.tsx`), pengumuman yang jatuh tempo menyusul dengan jarak terbaru. Kalimat (S7, `callSpeech` di `guidance.ts`, jarak dibulatkan 50 m): "Dalam 300 meter belok kiri ke HR-02", "Dalam 100 meter ...", "Belok kiri sekarang ke HR-02", "Lurus terus 400 meter" (sekali sesudah belok kalau manuver berikutnya > 150 m), dua manuver < 100 m digabung "..., lalu belok kiri", "Tiba di Area Front EX-01" (EN "In 300 meters, turn left onto HR-02", "Turn left now onto HR-02", "Continue straight for 400 meters"). Bisu lewat tombol di blok Arahan, disimpan `localStorage` `fms.tablet.voice` (`off`), cuma membisukan arahan. Browser tanpa `speechSynthesis` atau tanpa suara bahasa itu: nada rambu `play('sign')` + toast sekali per halaman "Suara arahan tidak tersedia di perangkat ini. Arahan tampil sebagai teks dan nada."

## 9. Penulisan (copy)

- Bahasa Indonesia, sentence case. Istilah lapangan tetap: Breakdown, Standby, Dispatch, Fleet, Ritase, Payload, Fuel ratio, Overspeed.
- **Satu hal, satu nama** (Abel 27 Des, dijaga `lib/i18n/terms.test.ts`): Front loading (bukan area front, titik muat, loading point), Dumping point (bukan titik buang, area dumping, processor), Jalan dan Ruas (bukan road), Kecepatan (bukan speed), Fuel (bukan BBM), Performance (bukan performa, kinerja), Antre dan Antrean, hanya (bukan cuma), setelah (bukan sesudah), import (bukan impor), "gagal dimuat" (bukan "belum bisa dimuat"). Penugasan = pindah kerja, Perintah = standby, workshop, isi fuel. Sengaja tetap: Next to dump, Next to load, Laporan Event, Problem productivity, engsel road. Overspeed tetap satu kata.
- **Jangan pakai em dash atau en dash** di UI dan dokumen. Pakai koma, titik dua, atau kalimat baru.
- Jangan gabungkan meta pakai titik tengah. Pisahkan jadi elemen sendiri (chip, kolom).
- Tombol pakai kata kerja hasil: "Kirim perintah", "Setujui saran", "Selesaikan", "Export Excel". Toast pakai kata yang sama: "Perintah terkirim ke DT-208".
- Level toast control room (sonner, diatur sekali di `components/providers.tsx`, bukan per pemanggil): `toast.error` = kritis (`OctagonAlert`, garis kiri `--st-breakdown`), `toast.warning` = peringatan (`TriangleAlert`, `--st-delay`), `toast.info` = info (`Info`, `--info`), `toast.success` = berhasil (`CircleCheck`, `--st-operating`). Jangan pakai `toast()` polos. Pemetaan: alert ikut severity (critical, warning, info), pesan operator dan shift selesai = info, aksi berhasil = berhasil, gagal = kritis. Warna dasar toast lewat variabel sonner (`--normal-bg/--normal-border/--normal-text` = token surface), karena CSS sonner menang atas kelas utilitas. Toast feed Site Monitor (`toast.custom`) tetap punya gaya sendiri. Kalau ada 2 toast atau lebih, tombol "Tutup semua notifikasi (n)" muncul di kanan atas di bawah bar atas (`DismissAllToasts` di `providers.tsx`, `toast.dismiss()`), untuk semua jenis toast control room. Tidak tampil di `/tablet` (tablet punya tata letak dan toast sendiri).
- Toast di halaman yang punya form di kanan bawah (Site Editor `/site/editor`) tampil di tengah bawah supaya tidak menutup tombol Simpan/Hapus (`components/geofences/notify.ts`). Peringatan yang bisa berulang cepat (zona UTM DXF) pakai `notify.warningOnce(id, m)` supaya toast baru menggantikan yang lama, `notify.dismiss(id)` menutupnya.
- Error = apa + kenapa + cara: "Perintah ke DT-208 belum terkirim. Koneksi ke server putus. Coba lagi saat indikator Live hijau."
- Kosong = ajakan: "Belum ada breakdown hari ini. Laporan dari tablet operator akan muncul di sini."
- Angka & satuan id-ID: `12.500 BCM`, `0,78 L/BCM`, `HR-01 KM 5,0`, `Batas 40 km/jam`, `Antri 6,8 mnt/rit`.

### Dua bahasa (ID/EN)

- Default Indonesia. Tombol ID/EN (`components/shell/language-switch.tsx`) ada di bar atas, halaman login, layar pairing tablet, dan Menu tablet. Pilihan disimpan di cookie `fms_lang` selama satu tahun, per perangkat.
- Teks Indonesia di kode jadi kunci: `tr('Perintah terkirim ke {0}', id)`. Terjemahannya di `apps/web/src/lib/i18n/en.ts`. Tanpa library. Teks baru wajib masuk kamus; `i18n.test.ts` gagal kalau ada `tr()` yang kuncinya tidak ada.
- Konstanta tingkat modul (peta label, daftar opsi) dibungkus `localized(...)`, jangan panggil `tr()` saat modul dimuat.
- Kode enum (kelas unit, status overspeed, alasan ritase, jenis jalan) tidak pernah tampil mentah di layar maupun export: pakai peta label di `lib/status.ts` (`CLASS_LABEL`, `OVERSPEED_STATUS`, `SUSPECT_REASON`, `STATUS_LABEL`, dst.) lewat `labelOf(map, code)` (kode yang belum terpetakan tampil apa adanya); jenis jalan `KIND_LABEL` di `components/geofences/road-panel.tsx`.
- Kata Indonesia yang artinya beda (homonim) pakai kunci berkonteks: akhiran `|konteks` tidak tampil di bahasa Indonesia, Inggrisnya dari kunci lengkap. Contoh `tr('Kembali|nav')` untuk tombol kembali ("Back"), terpisah dari `tr('Kembali')` biasa.
- Teks dari data (alert worker, label lokasi, kategori, kode delay, pesan cepat, skenario demo) diterjemahkan di pintu masuk klien lewat `localizeData` memakai `EN_DATA` dan `EN_PATTERNS`. Teks bebas operator tidak diterjemahkan.
- Mode Inggris memakai istilah berikut. Tetap: Breakdown, Standby, Delay, Dispatch, Fleet, Payload, Fuel ratio, Overspeed, Idle, P2H, ISHOMA, KM, BCM, OB, MF, PA/UA/EU. Diterjemahkan: Ritase jadi Trips, BBM jadi Fuel, Armada jadi Fleet. Nama tempat tetap (Pit Utara, Area Front EX-01).
- Angka mode Inggris: `12,500 BCM`, `0.78 L/BCM`, `KM 5.0`, `32 km/h`, `6.5 min`, jam `10:42`, tanggal `5 Nov 2026`, zona sama dengan mode Indonesia (zona site profil).

## 10. Aksesibilitas

- Status tidak pernah cuma warna: selalu ada ikon atau label.
- Fokus keyboard kelihatan: ring 2 px `--accent`, offset 2 px.
- Dialog, menu, tabel bisa dipakai keyboard (Radix).
- Target klik control room >= 32 px, tablet >= 64 px.
- Peta punya alternatif teks: daftar unit di panel Armada.

## 11. Brand

- Nama produk dan logo ikut merek aktif dari `data/brands/<id>/brand.json` (bawaan `btp` = Beyond The Pit, tersedia juga `enigma`). Pilihan: env `FMS_BRAND` > `btp`; ganti dengan `make brand BRAND=<id>`. File disajikan `GET /api/brand/<file>?v=<merek>` (tanpa login). Nama dipakai di judul halaman, manifest PWA, kop laporan, dan pembuat file Excel. Logo lewat `components/brand/logo.tsx`: `Wordmark` (24 px, bar atas dan 404), `FullLogo` (36 px di login, 32 px di tablet), `PerspectiveMark` (logo kecil `mark`, bawaan 20 px, 28 px di kop laporan), tiap logo dua `<img>` (`on_dark`, `on_light`) dipilih lewat varian `light:` (custom variant di `globals.css`) dan `print:`. Favicon `favicon.svg` dan ikon PWA `app-icon-512.png` ada di folder merek. Enigma punya animasi pembuka di /login dan /tablet (`components/brand/intro.tsx`), sekali per tab. Format folder: `data/brands/README.md`. `assets/brand/` cuma sumber asli logo BTP (masih disalin `sync-assets.mjs` ke `public/brand/`, tidak dipakai komponen).
- Lockup di bar atas: logo merek aktif setinggi 24 px (`Wordmark`). Nama site dipisah pemisah vertikal tipis, bukan titik tengah.
- Favicon & ikon PWA tablet dari ikon app.
- Logo asli: ganti file di `data/brands/<id>/` (atau salin folder `btp` jadi merek baru) tanpa ubah kode. File ikut image web, jadi server butuh image baru; `make dev` langsung memakainya.

## 12. Referensi (inspirasi fungsi, jangan ditiru tampilannya)

- Fungsi FMS: Hexagon OP Pro, Cat MineStar Fleet, Wenco (dispatch, analitik, match factor).
- Kerapian fleet UI: Samsara.
- Estetika: peta survei & rencana tambang (garis crest/toe, label RL), rambu jalan tambang, papan dispatch magnet.
- Kalau Abel punya referensi dari awwwards atau tempat lain, taruh screenshot di `docs/references/` dan sebut di PROGRESS.md.
