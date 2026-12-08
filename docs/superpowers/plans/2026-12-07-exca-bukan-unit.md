# Rencana: excavator bukan unit yang dilacak (MoM 5 Des poin 5)

Status: **belum dikerjakan, menunggu keputusan Bang Kholil.** Langkah 1 (ikon penanda) sudah selesai di
`fix/site-editor`, lihat `PROGRESS.md` gelombang 4.

## Permintaan aslinya

MoM 5 Des: "exca jangan di treat sebagai unit jadi bisa di tempatin aja ikutin si merah aja jadi begitu
gambar lingkaran merah langsung ada excanya aja." Jawaban 7 Des lewat kartu pilihan: exca jadi ikon
pemanis di peta, karena di setiap front loading pasti ada exca.

Tujuan yang kelihatan dari kalimat itu ada dua, dan dua-duanya bisa dipisah:

1. **Kemudahan setup.** Gambar lingkaran merah, excanya langsung kelihatan, tidak perlu menautkan unit.
2. **Exca berhenti dilacak sebagai unit.** Exca keluar dari master, simulator, worker, dan Setting fleet.

Nomor 1 sudah jalan. Layer `gf-loader-icon` menggambar ikon exca di titik tengah tiap area front yang
belum punya unit excavator terkait, jadi front baru langsung ada excanya tanpa tautan unit apa pun.

Nomor 2 adalah pekerjaan di bawah ini, dan dia menghapus fitur yang sudah jalan. Per CLAUDE.md itu butuh
izin Bang Kholil lebih dulu, dengan harganya disebut jelas.

## Harga nomor 2: yang hilang kalau exca bukan unit

| Yang hilang                                                          | Letak sekarang                                                                          |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| P2H excavator, HM, jam operasi, dan laporan kesiapan kerja exca      | tablet, `p2h-templates.json`, laporan poin 7                                            |
| Breakdown excavator dan seluruh alur excavator pengganti             | tabel `loader_replacement`, modul `replacements` (5 berkas), migration `20261108080000` |
| Produksi dan ritase per excavator                                    | `cycle.loader_unit_id`, laporan produksi                                                |
| Match factor per fleet dengan jumlah exca sebenarnya                 | `matchFactor` di `packages/domain` (jatuh ke `loaders ?? 1`, jadi degradasinya mulus)   |
| Fleet wajib punya excavator                                          | `fleet.loader_unit_id NOT NULL`, indeks `fleet_active_loader_key`                       |
| Deteksi muat dari jarak ke excavator (front tanpa kotak destination) | `nearestLoaderZone` dan `atLoader` di `interpreter.ts` dan `detectors.ts`               |

Luas sentuhannya: 133 pemakaian `atLoader`, `nearestLoaderZone`, dan `loaderUnitId` di luar berkas tes,
tiga tabel dengan kolom `loader_unit_id` (`geofence`, `fleet`, `cycle`), plus tabel `loader_replacement`.

`detectors.test.ts` punya sekitar seratus kasus di sekitar deteksi muat, jadi perubahan di jalur itu wajib
dijalankan lawan tes penuh, bukan dicek mata.

## Satu hal yang bikin ini mungkin

Sejak poin 11, tiap area front otomatis dapat kotak destination (`upsertDestinationBox` di
`geofences.service.create`). Jalur siklus berpasangan (`loadPaired`) tidak butuh posisi excavator, dia
pakai kotak kuning dan area front. Jadi `nearestLoaderZone`, yang memang cuma dipakai untuk front tanpa
kotak destination, bisa dilepas tanpa mengubah angka, **asal** semua front di site asli benar-benar punya
kotak destination. Itu yang harus dicek di data klien dulu, bukan diasumsikan.

## Pilihan

**A. Berhenti di sini.** Ikon penanda sudah jalan, setup front sudah tidak butuh tautan unit. Exca tetap
unit yang dilacak buat yang mau melacaknya. Nol risiko, nol kerjaan lagi.

**B. Fleet boleh tanpa excavator.** `fleet.loader_unit_id` jadi nullable, Setting fleet boleh kosong,
MF jatuh ke 1 exca. Exca yang masih ada tetap dilacak. Sedang: satu migration, Setting fleet, dan
pengecekan `replacements` kalau fleet tidak punya loader.

**C. Exca keluar sepenuhnya.** Semua baris di tabel harga di atas hilang. Besar, dan sebagian tidak bisa
dibalik untuk data histori yang sudah ada.

## Urutan task kalau pilih C

1. Cek data klien: semua area front punya kotak destination? Kalau belum, bikin dulu, soalnya deteksi
   muat pindah seluruhnya ke jalur berpasangan.
2. Migration: `fleet.loader_unit_id` nullable, indeks `fleet_active_loader_key` disesuaikan.
3. `interpreter.ts` dan `detectors.ts`: `nearestLoaderZone` dan `atLoader` dilepas, jalur `reload` dipindah
   ke area front. Jalankan `detectors.test.ts` penuh, perbaiki ekspektasi yang memang berubah artinya.
4. Setting fleet dan modul `replacements`: fleet tanpa loader, dan alur excavator pengganti dinonaktifkan
   atau dihapus beserta tabelnya.
5. Master dan simulator: kelas `excavator` keluar dari unit yang di-seed dan yang mengirim telemetri.
   Profil WBN ikut disesuaikan (sekarang ADT + EXC, 122 unit).
6. Laporan: kolom per excavator dan laporan P2H/kesiapan kerja exca dibuang dari tampilan.
7. Tablet: template P2H kelas excavator dan sesi operator exca dibuang.

## Yang perlu dijawab dulu

1. Pilih A, B, atau C.
2. Kalau C: data P2H, HM, dan breakdown excavator yang sudah terkumpul mau diapakan? Disimpan sebagai
   riwayat yang tidak bisa ditambah lagi, atau ikut dihapus?
3. Kalau C: klien masih butuh angka produksi per excavator di laporan, atau cukup per fleet dan per area
   front?
