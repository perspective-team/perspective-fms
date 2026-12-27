---
name: restart-dev
description: Restart dev stack Perspective FMS dengan bersih (web, worker, simulator) lalu cek sehat. Pakai kalau halaman reload terus, error "X is not a function" dari modul yang baru diubah, hydration mismatch, atau setelah ganti mode dari make up ke make dev.
disable-model-invocation: true
---

# Restart dev stack

Gejala dev server Next basi: halaman reload terus, export baru "is not a function" padahal typecheck lulus, hydration mismatch. `touch` file tidak cukup; cache Turbopack harus dibuang.

1. Matikan proses dev (jangan sentuh proses proyek lain):

   ```bash
   pkill -f "scripts/dev.sh"; pkill -f "pnpm --parallel"; pkill -f "next dev"; pkill -f "tsx watch"
   ```

   Kalau mode pitching (`make up`) sedang jalan, matikan dulu: `make down` (port 3200 bentrok).
   Proses `next-server` bisa lolos dari `pkill` dan tetap memegang port dengan kode basi (dev baru gagal start, tapi port tetap menjawab). Cek `lsof -nP -iTCP:<port web> -sTCP:LISTEN`, pastikan cwd-nya proyek ini (`lsof -a -p <pid> -d cwd -Fn`), baru `kill <pid>`.
2. Buang cache Next: `rm -rf apps/web/.next`
3. Pastikan DB & Redis hidup: `make infra` (sekalian migration core dan semua site). Kalau berhenti karena ada database lama yang belum diimpor, jangan dipaksa: tunjukkan perintah `make site-import` yang dicetak ke Abel. Di mode `make dev`, container `mapconv` (konversi peta dasar) juga harus jalan: `make mapconv` (ikut `make dev`, tapi kalau `pnpm dev` dijalankan langsung seperti langkah 4, jalankan sendiri), kalau tidak upload peta di Site Editor tetap "Menunggu".
4. Jalankan lagi di background, log ke scratchpad:

   ```bash
   nohup pnpm dev > <scratchpad>/dev-all.log 2>&1 &
   ```
5. Tunggu `GET /login` 200, lalu cek `GET /api/health` berisi `"status":"ok"` (bentuk `{"data":{"status":"ok","db":"ok","redis":"ok"}}`).
6. Simulator lanjut dari snapshot Redis (`lanjut dari snapshot` di log). Kalau Redis sempat kosong, ada warm-up beberapa menit (sekitar 2 sampai 5, lebih lama kalau laptop sibuk); angka live belum stabil sebelum itu.
7. Simulator membaca fleet dari DB: log harus berisi `fleet dimuat` dengan `"source":"db"`. Kalau DB belum hidup saat simulator start, sekitar 30 detik kemudian muncul `database tidak bisa dihubungi: fleet dari file seed` dan fleet buatan Setting fleet tidak jalan; nyalakan `make infra` lalu restart lagi.

Catatan: simulator & worker juga reload sendiri saat file `apps/simulator` atau `apps/worker` diubah (tsx watch). Untuk cek skenario setelah ubah simulator, tunggu baris `simulasi live berjalan` baru di log.
