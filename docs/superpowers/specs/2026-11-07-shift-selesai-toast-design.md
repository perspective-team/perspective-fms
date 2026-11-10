# Rancangan: Shift selesai + HM akhir + toast tablet

Tanggal: 7 Nov 2026. Branch: `feat/tablet-p2h-breakdown`. Bagian dari flowchart v2 (`docs/11-flow-v2-gap.md` bagian 5, langkah 1 usulan urutan).

## Kenapa

Flowchart v2 Abel menutup alur operator dengan: tombol Shift selesai, konfirmasi, HM akhir. Sekarang tablet cuma punya Menu > Keluar yang langsung logout tanpa konfirmasi dan `hm_logout` diisi HM simulator. Sesi operator juga tidak pernah ditutup kalau operator lupa keluar, jadi ritase shift berikutnya tercatat atas operator lama. Data shift (durasi kerja, HM, ritase) dibutuhkan untuk absen dan laporan operator di langkah berikutnya.

Selain itu Abel minta semua notifikasi yang masuk ke tablet tampil sebagai toast besar supaya operator sadar.

## Tujuan

1. Operator menutup shift sendiri dari layar utama tablet, cuma mengetik HM akhir.
2. Data shift lengkap tersimpan otomatis per sesi.
3. Sesi yang lupa ditutup tetap tertutup dengan benar dan ketahuan di control room.
4. Ritase dan status tidak lagi tercatat atas operator yang sudah selesai.
5. Semua notifikasi tablet tampil sebagai toast besar yang bisa dibuka detailnya.

## Bukan bagian langkah ini

- Setting jam shift lewat layar (langkah berikutnya, role `developer`).
- Role `developer` dan menu tabel role + hak akses yang bisa diubah (langkah sesudahnya).
- Layar absen hadir / belum hadir di control room.
- HM sensor. Unit asli tidak punya sensor HM; semua HM dari ketikan operator.
- Mengubah jam shift atau aturan ISHOMA.

## Anti-goal

- Sesi ditutup paksa tepat di jam ganti shift saat operator masih bekerja (lembur atau sedang bawa muatan).
- Operator harus mengisi apa pun selain HM akhir.
- Toast menutupi informasi penting yang harus diakui (kartu perintah, bingkai overspeed).
- Toast pindah halaman saat ditekan.

## Keputusan Abel

- Tombol Shift selesai langsung di layar utama tablet, tidak lewat Menu.
- Operator cuma mengetik HM akhir. Sisanya otomatis.
- Tidak ada HM sensor.
- Shift "dinamis": tidak ada tutup paksa di jam ganti shift.
- Operator lupa tekan Shift selesai: sesi ditutup saat operator berikutnya login di unit itu; HM akhir diambil dari HM awal yang diketik operator berikutnya di P2H.
- Tidak ada login sama sekali 2 jam setelah shift berakhir: sesi ditutup otomatis, control room dapat tanda "HM akhir belum diisi".
- Setelah Shift selesai unit Standby. Operator berikutnya harus login (nama + PIN sendiri).
- Toast di atas tengah, besar. Ditekan membuka modal detail (tidak pindah halaman). Chat masuk ikut toast.
- Kartu perintah tetap nempel sampai Terima. Setelah Terima muncul toast "Perintah diterima".
- Ready = Standby S06 "Menunggu perintah" (dipakai di langkah arahan penugasan, bukan di sini).

## Perilaku

### Tablet: tombol dan modal

- Bar atas layar utama punya tombol "Shift selesai" (ikon + teks, gaya secondary, ukuran sentuh) di sisi kanan dekat nama operator. Tampil di 1280 px dan 393 px.
- Menu > Keluar dihapus. Satu-satunya jalan keluar adalah Shift selesai, supaya data shift selalu lengkap. (keputusan Claude)
- Tekan tombol: modal layar penuh dengan gaya yang sama seperti P2H.
  - Ringkasan (baca saja): nama operator, unit, shift, jam mulai, durasi kerja sampai sekarang, HM awal, ritase, produksi (BCM atau ton sesuai material), lama per status (Operasi, Standby, Delay, Breakdown).
  - Input HM akhir wajib, kosong (tidak diisi otomatis), format desimal koma yang sama dengan HM awal (`parseHm` / `fmtHmInput`). Kotak HM awal besar di samping input, sama dengan pola P2H.
  - HM akhir < HM awal: input langsung merah, pesan jelas, tombol terkunci.
  - Selisih HM > durasi sesi (jam) + 1: peringatan kuning "Selisih HM X jam, padahal kerja Y jam. Cek lagi HM meter." Tombol tetap bisa ditekan, tapi operator harus menekan konfirmasi kedua. Server menolak selisih besar tanpa flag konfirmasi.
  - Tombol "Kembali" dan "Selesai shift".
- Kalau HM awal kosong (P2H belum dikirim), batas bawah memakai HM terakhir unit (aturan sama dengan P2H). Kalau dua-duanya tidak ada, tidak ada batas bawah.
- Sukses: layar "Shift selesai" berisi ringkasan final, lalu tablet kembali ke layar login unit itu (pairing unit tetap).

### Tablet: sudah lewat jam shift

- `state` tablet membawa jam selesai shift milik sesi (dari `shift_date` + `shift_code` sesi, bukan shift sekarang).
- 15 menit sebelum jam itu: toast pengingat sekali per sesi.
- Lewat jam itu: tombol Shift selesai berubah merah + teks kedua "Lewat {n} mnt" dan ada pita merah tipis di bar atas. Operator tetap bisa kerja.

### Server: tutup sesi manual

- Endpoint baru `POST /api/tablet/shift-end` body `{ hm: number, confirmLargeGap?: boolean }`. Lapisan route, controller (Zod + sesi tablet), service, repository sesuai aturan backend.
- Service, dalam satu transaksi:
  1. Validasi HM (bawah, atas + flag). Pesan error lewat `tr()`, ada di kamus EN.
  2. Hitung ringkasan sesi (lihat Data).
  3. `operator_session`: `logout_at`, `hm_logout`, `hm_logout_source = 'operator'`, `end_reason = 'shift_end'`, `summary`.
  4. Status unit Standby S07 "Tidak ada operator" lewat jalur `setStatus` yang sudah ada (evt:ops `status_set`), kecuali unit sedang breakdown (status breakdown tidak diubah).
  5. Publish `operator_session` dengan `operatorId: null` (worker berhenti memakai operator sesi).
  6. `cmd:sim` supaya simulator menahan unit (lihat Simulator).
  7. Hancurkan cookie sesi tablet.
- Sesi yang sudah tertutup: `requireTablet` mengembalikan 401 dan tablet kembali ke login. Itu sudah cukup (tidak perlu 409 terpisah); tablet menampilkan pesan "Sesi sudah ditutup" kalau 401 datang dari tombol Selesai shift. (keputusan Claude)

### Tablet terakhir aktif (keputusan Claude)

- Setiap request API tablet yang lolos `requireTablet` dan setiap SSE `/api/tablet/stream` yang tersambung memperbarui "terakhir aktif" sesi di Redis (kunci baru di `packages/shared/src/channels.ts`, TTL panjang). SSE yang tetap tersambung memperbarui tiap 60 detik.
- Dipakai untuk: syarat timeout (di bawah) dan batas `workSeconds` sesi yang tidak ditutup manual.

### Sesi milik shift mana (keputusan Claude)

- Login dalam 60 menit sebelum shift berikutnya mulai dihitung sebagai shift berikutnya (`shift_date`/`shift_code` sesi). Contoh: operator NS login 17:50 untuk P2H dapat sesi NS, bukan DS, jadi tidak langsung kena pengingat dan tombol merah. Konstanta bernama di `packages/domain`, ada unit test.

### Server: login operator berikutnya (lupa tutup)

- `openSession` sekarang menutup sesi lain tanpa jejak. Ubah: sesi terbuka di unit yang sama atau milik operator yang sama ditutup dengan `end_reason = 'replaced'`, `logout_at` = jam login baru, `summary` dihitung, `hm_logout` null.
- Kalau sesi yang ditutup ada di unit lain (operator pindah unit), unit lama diperlakukan sama seperti Shift selesai: Standby S07, publish `operator_session` null dengan penanda tanpa operator, `cmd:sim` tahan unit. (keputusan Claude)
- Saat P2H operator baru dikirim untuk unit itu: sesi sebelumnya di unit yang sama dengan `hm_logout` null dan `end_reason IN ('replaced','timeout')` diisi `hm_logout` = HM awal P2H, `hm_logout_source = 'next_operator'`. Kalau ada alert "HM akhir belum diisi" untuk sesi itu, alert diselesaikan otomatis.
- Operator yang sama login di unit lain: sesi lamanya ditutup `replaced` juga; HM akhir unit lama diisi saat P2H berikutnya di unit lama.

### Worker: tutup otomatis

- Job berkala (tiap menit, pakai jam simulasi dari `ts`, sama seperti job lain di `apps/worker/src/main.ts`): sesi terbuka ditutup dengan `end_reason = 'timeout'` kalau dua syarat terpenuhi: jam selesai shift sesi sudah lewat 2 jam, dan tablet tidak aktif selama 30 menit terakhir (jam dinding). Operator yang lembur lebih dari 2 jam dengan tablet menyala tidak ikut ditutup, dan tablet presenter tidak tertutup walau Demo Panel mempercepat jam simulasi. (keputusan Claude)
- `logout_at` = jam job menutup sesi. `summary` dihitung, `hm_logout` null.
- Batas 2 jam dan 30 menit dari konstanta bernama di satu tempat (nanti pindah ke setting).
- Worker membuat alert severity rendah "HM akhir {unit} belum diisi ({operator}, {shift})" lewat repo alert yang sudah ada, dan publish event supaya control room ikut ter-update.
- Worker membersihkan `sessionOperatorId` unit itu dan menandai unit tanpa operator.

### Atribusi operator di worker (perbaikan bug)

- `operatorFor` sekarang: sesi aktif, kalau tidak ada roster. Ubah: kalau unit ditandai "tanpa operator" (setelah Shift selesai atau timeout), hasilnya null sampai ada login baru atau simulator mengambil alih lagi.
- Event `operator_session` membawa cukup informasi untuk membedakan "logout, unit ditahan tanpa operator" dari "logout, simulator ambil alih". Tambah field opsional di skema `opsEventSchema` (`packages/shared/src/events.ts`), jangan ubah arti field lama.
- Penanda ini ikut snapshot `worker:state` supaya restart tidak kehilangan.

### Simulator

- Setelah Shift selesai atau timeout, simulator menahan unit: diam di tempat, status Standby S07, tidak mengambil alih dengan operator roster.
- Ditahan sampai: tablet login lagi (`attached: true`), atau Demo Panel reset.
- Pergantian shift di simulator (`engine.ts` sekitar baris 435) melewati unit yang ditahan.
- Unit tanpa tablet tetap seperti sekarang.

### Toast tablet

- Satu komponen toast tablet (bukan pakai `alert-toaster` control room, karena ukuran dan perilaku berbeda), store Zustand sendiri.
- Posisi atas tengah, lebar maks sekitar 640 px di 1280 dan penuh minus 16 px di 393. Teks besar (judul `text-section`/`text-title`), ikon + warna per jenis, bukan warna saja. Token warna saja, tanpa `backdrop-blur`.
- Hilang sendiri 6 detik, bisa ditutup (X), maksimal 3 bertumpuk, yang baru di atas. Bunyi ikut aturan `play()` yang sudah ada (tidak dobel bunyi).
- Ditekan: modal detail di atas layar utama (tidak pindah halaman). Isi modal per jenis:

| Jenis             | Kapan                                                   | Isi modal                                               |
| ----------------- | ------------------------------------------------------- | ------------------------------------------------------- |
| Chat              | pesan dispatcher masuk                                  | isi pesan + tombol buka Chat                            |
| Breakdown         | `breakdown_updated` untuk unit ini                      | tahap breakdown sekarang + tombol buka Status breakdown |
| Perintah diterima | setelah operator tekan Terima                           | ringkasan perintah                                      |
| Status perintah   | `order_updated` selesai/dibatalkan                      | ringkasan perintah + status                             |
| Ritase            | `cycle` valid untuk unit ini                            | ritase ke-n / target                                    |
| Zona              | masuk zona terlarang, area muat, area buang, speed zone | nama zona + batas speed                                 |
| Pengingat shift   | 15 menit sebelum shift selesai                          | jam selesai + tombol Shift selesai                      |

- Tidak pakai toast: kartu perintah baru (tetap kartu sampai Terima), broadcast (tetap banner sampai "Mengerti", sama seperti kartu perintah karena harus diakui), overspeed (tetap bingkai merah + bunyi). (keputusan Claude untuk broadcast)
- Banner zona yang sudah ada diganti toast supaya tidak dobel. (keputusan Claude)
- Chat sedang terbuka: pesan chat tidak dibuat toast.

## Data

Migration baru (jangan edit migration lama), tabel `operator_session`:

- `end_reason text NULL CHECK (end_reason IN ('shift_end','replaced','timeout','logout'))`. `logout` = keluar teknis lewat `/api/tablet/logout` yang tetap ada (tablet dipasang ulang ke unit lain, e2e, capture), tidak tampil sebagai tombol operator. Perlakuan unit sama seperti Shift selesai. (keputusan Claude)
- `hm_logout_source text NULL CHECK (hm_logout_source IN ('operator','next_operator'))`
- `summary jsonb NULL`

Isi `summary` (dihitung saat sesi ditutup, disimpan supaya laporan operator tidak menghitung ulang dan angka yang dikonfirmasi operator tidak berubah):

```json
{
  "workSeconds": 41400,
  "statusSeconds": { "operating": 30000, "standby": 6000, "delay": 4000, "breakdown": 1400 },
  "cycles": 23,
  "production": [{ "material": "OB", "qty": 1035, "unit": "BCM" }],
  "hmStart": 15780.2,
  "hmEnd": 15791.9
}
```

- Rentang kerja sesi = `login_at` sampai `logout_at` untuk `shift_end`. Untuk `replaced`/`timeout`/`logout`: sampai yang paling awal antara `logout_at` dan tablet terakhir aktif, supaya sesi yang lupa ditutup tidak dapat jam kerja tambahan. (keputusan Claude)
- `workSeconds` = panjang rentang kerja.
- `statusSeconds` dari `unit_state_log` unit itu dalam rentang kerja (dipotong di batasnya).
- Dump truck: `cycles` dan `production` dari `cycle` dengan `unit_id` = unit itu. Alat muat (excavator): dari `cycle` dengan `loader_unit_id` = unit itu, label di modal "Ritase dimuat". Unit support (dozer, grader, dll.): ritase dan produksi tidak ditampilkan. Ritase valid saja. (keputusan Claude)
- Atribusi worker tetap ke operator sesi sampai sesi ditutup (operator yang lembur memang masih bekerja). Yang dibereskan: setelah sesi ditutup, tidak ada lagi yang tercatat atas operator itu.
- `hmEnd` diisi ulang saat HM akhir datang dari P2H operator berikutnya.
- Query ringkasan satu fungsi di `packages/db` supaya web (tutup manual, replaced) dan worker (timeout) memakai SQL yang sama.
- Login tidak lagi mengisi `hm_login` dari HM simulator (tidak ada sensor). `hm_login` cuma dari P2H.
- `docs/05-data-model.md` dan catatan skema untuk repo baru (`docs/10-migration-plan.md`) ikut diperbarui.

## Kualitas

- Unit test: validasi HM akhir (fungsi murni di `packages/domain`), jam selesai sesi + batas timeout, perhitungan potong rentang status.
- Test worker: timeout menutup sesi, `operatorFor` null untuk unit tanpa operator, snapshot membawa penanda.
- Test service: shift-end sukses, HM kurang ditolak, selisih besar tanpa konfirmasi ditolak, sesi tertutup 409, replaced lalu P2H mengisi HM akhir sesi lama.
- `e2e/i18n.spec.ts` dan `scripts/capture.mjs`: jalur keluar lewat Shift selesai.
- Semua teks lewat `tr()` + kamus EN. Tanpa em dash/en dash.
- `pnpm typecheck && pnpm lint && pnpm test`, lalu cek browser 1280 dan 393 px: tombol, modal, HM merah, peringatan selisih, layar sukses, toast tiap jenis + modal detailnya, tombol merah lewat jam shift.
- Docs: `docs/02-features.md`, `docs/03-domain-mining.md` (aturan HM akhir), `docs/04-architecture.md` (endpoint + event), `docs/05-data-model.md`, `docs/06-design-system.md` (toast tablet), `docs/08-demo-script.md` kalau alur demo berubah, `docs/11-flow-v2-gap.md`, `PROGRESS.md`.

## Diserahkan ke builder

- Bentuk persis field tambahan event `operator_session` dan perintah `cmd:sim`.
- Nama fungsi, file, komponen.
- Cara simulator "menahan" unit (fase baru atau pakai fase parked).
- Ikon dan warna per jenis toast dari token yang ada.

## Langkah sesudah ini (urutan Abel)

1. Role `developer` baru + setting jam shift lewat layar untuk role itu (berlaku mulai shift berikutnya).
2. Menu tabel semua role dan hak aksesnya, bisa diubah developer dari layar.
3. Arahan penugasan di tablet + ready (Standby S06).
4. Material, absen, setting fleet (dispatcher bisa ganti unit breakdown dengan unit standby; tempat data siap banyak titik muat/buang).
