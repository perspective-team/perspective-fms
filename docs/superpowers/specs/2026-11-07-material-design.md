# Rancangan: Master material + buang OB/COAL yang ditulis mati

Tanggal: 7 Nov 2026. Branch: `feat/flow-v2-next`. Dibuat malam hari saat Abel tidur ("eksekusi sisanya semua, proper, best practice, user friendly"). Keputusan yang bukan dari Abel ditandai (keputusan Claude).

## Kenapa

Flowchart v2 punya "database material". Tabel `material` sudah ada (OB Overburden BCM, COAL Batubara TON) dan tiap ritase menyimpan materialnya, tapi tidak ada layar untuk mengelolanya, dan OB/COAL ditulis mati di banyak layar (KPI strip, Ringkasan, Produksi, BBM, Pengaturan target, Dispatch, detail unit, feed live, worker, Excel). Material baru apa pun tidak akan tampil di layar-layar itu.

## Tujuan

1. Tab "Material" di Master Data: tambah, ubah, nonaktifkan, hapus (kalau belum dipakai).
2. Semua layar dan hitungan yang sekarang menulis OB/COAL membaca daftar material dari database.
3. Payload truk per material bisa diisi, supaya ritase material baru punya volume yang benar.
4. Perubahan material langsung dipakai worker dan layar tanpa restart.

## Bukan bagian langkah ini

- Material di perintah dispatch dan penugasan fleet baru (fitur Setting fleet memakai daftar material ini).
- Simulator memakai material baru (simulator masih membaca fleet dari JSON sampai fitur Setting fleet) (selesai 8 Nov lewat Setting fleet: simulator membaca fleet dan `model_payload` dari DB).
- Konversi densitas/swell (kolom densitas disimpan, belum dipakai hitungan).

## Anti-goal

- Angka laporan lama berubah karena refactor.
- Material terhapus padahal sudah dipakai ritase, fleet, geofence, atau target (data jadi yatim / error 500 dari FK).
- Layar kosong atau rusak kalau material ketiga ditambahkan.

## Perilaku

### Jenis material (keputusan Claude)

Kolom baru `kind`: `waste` (tanah penutup, contoh OB) atau `product` (hasil tambang, contoh batubara). Aturan supaya rumus tambang tetap benar (`docs/03-domain-mining.md`): waste wajib satuan BCM, product TON atau WMT.

- Stripping ratio = total waste (BCM) dibagi total product (ton), sama dengan sekarang tapi tidak lagi menyebut kode OB/COAL.
- Fuel ratio utama di KPI strip = material waste pertama (urutan `sort`), label "Fuel ratio {nama}". Fuel ratio per material lain tampil di Ringkasan dan BBM.

### Tab Material (Master Data)

- Tabel: urutan, kode, nama, jenis, satuan, densitas, warna grafik (contoh warna), status aktif, dipakai di (jumlah fleet, geofence, ritase 30 hari).
- Tombol "Tambah material" membuka dialog form:
  - Kode: huruf besar/angka/garis bawah, 2 sampai 10 karakter, diawali huruf (`^[A-Z][A-Z0-9_]{1,9}$`), unik, tidak bisa diubah setelah dibuat. Diketik huruf kecil otomatis jadi besar.
  - Nama (2 sampai 60 karakter), jenis (Waste/Product), satuan (pilihan mengikuti jenis), densitas t/BCM opsional, warna grafik (pilihan contoh warna dari palet token grafik, bukan hex bebas), urutan.
  - Payload per model dump truck: tabel model (HD785, HD465, FMX, dari data) dengan input angka dalam satuan material. Boleh kosong; model tanpa payload diberi tanda "belum diisi" dan dispatch tidak bisa memakai model itu untuk material ini (dicek di fitur Setting fleet).
  - Validasi di klien dan server, pesan di bawah field.
- Ubah: dialog yang sama (kode terkunci). Satuan dan jenis juga terkunci begitu material punya ritase atau target, karena `cycle.payload` tidak menyimpan satuan sendiri (ikut `material.unit`) dan mengubahnya akan mengubah arti data lama. Field terkunci diberi ikon gembok + alasan ("Sudah ada 31.048 ritase"); server menolak dengan 409. (keputusan Claude)
- Nonaktifkan/aktifkan: switch di baris. Material nonaktif hilang dari pilihan (editor geofence, target, setting fleet) tapi tetap tampil di laporan lama. Selama masih dipakai fleet aktif, menonaktifkan ditolak 409 `MATERIAL_IN_ACTIVE_FLEET` (switch terkunci gembok + daftar fleet).
- Hapus: cuma kalau tidak dipakai sama sekali. Kalau dipakai, tombol hapus diganti penjelasan "Dipakai di 2 fleet, 3 geofence, 1.240 ritase. Nonaktifkan saja." Dialog konfirmasi sebelum hapus.
- Setiap perubahan: toast "Material disimpan, langsung dipakai", audit_log, worker memuat ulang, layar lain memperbarui daftar.
- Kunci akses: `master` (sama dengan tab Master lain). (keputusan Claude)

### Layar yang dibuat dinamis (daftar dari audit 7 Nov)

| Tempat                                                                                             | Sekarang                                            | Jadi                                                                                                                      |
| -------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `components/live/kpi-strip.tsx:43-66, 96-99`                                                       | 2 kotak OB + COAL, fuel ratio OB                    | kotak per material aktif yang punya target atau produksi shift ini (maks 3, urut `sort`), fuel ratio material waste utama |
| `components/reports/overview-view.tsx` (banyak baris, termasuk target 12.500 ditulis mati di :143) | kartu, seri, legend, strip/fuel ratio OB/COAL       | per material dari data, target dari `shift_target`, warna dari material                                                   |
| `components/reports/production-view.tsx:87-234`                                                    | 2 grafik tetap OB + Batubara                        | satu grafik per material yang punya data di periode                                                                       |
| `components/reports/fuel-view.tsx:133`                                                             | satuan dari kode COAL                               | satuan dari material fleet                                                                                                |
| `components/settings/settings-view.tsx:125-132, 284-301`                                           | baris target OB/COAL dari default site.json         | baris per material aktif                                                                                                  |
| `components/dispatch/dispatch-board.tsx:78`                                                        | payload per model ditulis mati                      | dari payload per model per material                                                                                       |
| `components/live/unit-hover.tsx:51`, `unit-detail.tsx:134`                                         | satuan dari id fleet (F3/F5 = ton)                  | satuan dari material fleet                                                                                                |
| `lib/live/connector.tsx:57`                                                                        | satuan feed dari kode COAL                          | dari daftar material                                                                                                      |
| `components/geofences/editor-view.tsx:68-72`                                                       | pilihan material dari fleet yang ada                | dari material aktif                                                                                                       |
| `server/modules/dispatch/dispatch.service.ts:51`                                                   | payload pratinjau ditulis mati                      | dari payload per model per material                                                                                       |
| `server/modules/reports/reports.service.ts:67, 106-108`, `reports.controller.ts:136`               | `['OB','COAL']`, SR OB/COAL, label Excel            | per material, SR dari `kind`, label dari nama + satuan                                                                    |
| `apps/worker/src/kpi.ts:84-85`, `processor.ts:458`, `dispatch.ts:196`                              | label "Produksi OB", default 'OB', satuan dari kode | nama material, default material fleet, satuan dari material                                                               |

- Teks yang dulu "Produksi OB" jadi "Produksi {nama}" (nama dari data; Overburden dan Batubara tetap punya terjemahan EN lewat kamus data).
- Regex kunci target `^[A-Z_]{2,10}$` (`packages/shared/src/site-settings.ts:36`) disamakan dengan regex kode material, dan server menolak target untuk kode yang tidak ada.

## Data

Migration `20261108040000_material_master.sql`:

- `material`: tambah `kind text NOT NULL DEFAULT 'product' CHECK (kind IN ('waste','product'))`, `is_active boolean NOT NULL DEFAULT true`, `sort smallint NOT NULL DEFAULT 0`, `color text NOT NULL DEFAULT 'chart-1'` (kunci palet token grafik), `updated_at timestamptz`, `updated_by text REFERENCES app_user(id)`, CHECK satuan sesuai jenis. Isi: OB waste urutan 1, COAL product urutan 2, warna sesuai warna grafik sekarang.
- `model_payload (model_id text REFERENCES equipment_model(id), material_code text REFERENCES material(code), payload numeric(8,2) NOT NULL CHECK (payload > 0), PRIMARY KEY (model_id, material_code))`, diisi dari `equipment_model.specs->'payload'`.
- Worker, dispatch, tablet membaca payload dari `model_payload` (bukan `specs.payload`) lewat satu helper `nominalPayload(modelId, materialCode)`. Kalau pasangan model + material belum diisi: pakai payload pertama model itu (perilaku sekarang di `processor.ts:459` dan `dispatch.ts:131`) dan catat peringatan di log; tidak pernah 0, supaya MF dan produksi tidak jadi nol. `kpi.ts:114` (sekarang `?? 0`) dan pratinjau dispatch (sekarang 30/40/24 ditulis mati) memakai helper yang sama. (keputusan Claude)
- Payload terukur dari telemetri tetap diutamakan seperti sekarang. Batasan yang diterima: di dunia simulasi, payload terukur dihitung simulator dari material fleet di `fleets.json`, jadi volume ritase material baru baru akurat setelah simulator membaca fleet dan payload dari database (fitur Setting fleet). Dicatat di Asumsi. (Selesai 8 Nov lewat Setting fleet: simulator membaca fleet dan `model_payload` dari DB.)
- Simulator tetap membaca JSON sampai fitur Setting fleet (selesai 8 Nov lewat Setting fleet: simulator membaca fleet dan `model_payload` dari DB).
- Seed: `commodity-profiles.json` (waste/product material) mengisi `kind`, urutan, warna; `equipment-models.json > payload` mengisi `model_payload`. `ALL_TABLES` ikut `model_payload`.

API (`/api/materials`):

- `GET` (login apa pun): daftar material + payload per model + jumlah pemakaian. Dipakai hook klien `useMaterials()` (React Query, dimuat ulang saat `site_changed { kind: 'materials' }`).
- `POST`, `PATCH /:code`, `DELETE /:code` (kunci `master`): validasi Zod, cek pemakaian sebelum hapus (409 `MATERIAL_IN_USE` dengan rincian), kode error lain: `MATERIAL_EXISTS`, `MATERIAL_LOCKED`, `MATERIAL_IN_ACTIVE_FLEET`, `PAYLOAD_LAST` (409, mengosongkan payload terakhir sebuah model), `MATERIAL_UNIT_KIND`, `MATERIAL_MODEL_UNKNOWN` (400), audit_log, publish ops `materials_changed` (worker memuat ulang `ctx.materials` + payload) dan UI `site_changed { kind: 'materials' }`.
- Pengaturan target menolak kode material yang tidak ada (400).

## Kualitas

- Unit test: validasi form (kode, satuan vs jenis), rumus SR dari `kind` (hasil sama dengan rumus lama untuk OB/COAL), pemilihan kotak KPI (maks 3, urutan).
- Integration test (DB): CRUD + audit, hapus material terpakai ditolak dengan rincian, worker memuat ulang daftar setelah `materials_changed` (tes fungsi reload), angka laporan Ringkasan/Produksi/BBM untuk 30 hari histori sama persis sebelum dan sesudah refactor (snapshot angka dari API sebelum perubahan, dibandingkan sesudah).
- E2E: tambah material "LIMESTONE"/"Batu gamping" product TON dengan payload, muncul di tab, pilihan editor geofence, baris target Pengaturan; nonaktifkan, hilang dari pilihan; hapus berhasil karena belum dipakai; coba hapus OB, ditolak dengan penjelasan. KPI strip dan Ringkasan tetap tampil benar (screenshot 1280 px dibanding sebelum).

## Ringkasan keputusan Claude

1. Kolom `kind` waste/product, waste wajib BCM dan product TON/WMT, SR dihitung dari jenis.
2. Warna grafik material dari palet token, bukan hex bebas.
3. Payload per model per material di tabel baru `model_payload`.
4. Material terpakai tidak bisa dihapus, cukup dinonaktifkan.
5. Kunci akses tetap `master` (material bagian dari Master Data, tidak perlu kunci sendiri).
6. KPI strip maksimal 3 kotak material.
7. Satuan dan jenis terkunci setelah material dipakai.
8. Payload yang belum diisi jatuh ke payload pertama model (tidak pernah 0).
9. Material yang dipakai fleet aktif tidak bisa dinonaktifkan (`MATERIAL_IN_ACTIVE_FLEET`).
10. Payload terakhir sebuah model dump truck tidak bisa dikosongkan (`PAYLOAD_LAST`), supaya fallback nomor 8 selalu ada.
