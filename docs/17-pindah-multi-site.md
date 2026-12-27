# Panduan pindah server ke multi-site

Untuk pengurus server. Semua langkah dijalankan orang, satu per satu, sesudah Abel bilang boleh. Tidak ada yang otomatis.

**Apa yang berubah.** Sekarang tiap site punya database sendiri (`fms_wbn`, `fms_mbma`) dan cuma satu yang bisa hidup.
Sesudah pindah, semua site ada di satu database baru, `fms_app`, dan hidup bareng. Database lama tidak dihapus, jadi
versi lama bisa dinyalakan lagi (bagian C).

**Kapan aplikasi mati.** Cuma di bagian B. Lamanya diperkirakan dari gladi di A8.

**Arti label:**

- **Belum pernah dites**: belum pernah dijalankan dengan server atau data asli. Baca hasilnya baik-baik, jangan cuma lihat
  perintahnya selesai.
- **Dites di laptop**: sudah jalan di Docker laptop atau di tes otomatis, dengan data tiruan. Di server tetap belum.

`make up-prod`, unduh image versi baru, dan impor data asli belum pernah dijalankan sama sekali.

**Syarat mulai:**

- Workflow `Build images` untuk versi baru hijau untuk web, worker, dan simulator.
- Tes beban dua site lulus. Tesnya belum dijalankan (25 Des 2026). Hasilnya nanti ada di `docs/07-simulator.md` bagian 13.
- A1 sampai A10 selesai.

Di tiap terminal server yang dipakai, jalankan ini dulu dari folder repo:

```bash
# server
umask 077; mkdir -p ~/backup-pindah
dbq()    { docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -v ON_ERROR_STOP=1 -d "$0" "$@"' "$@"; }
dbdump() { docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -Fc "$0"' "$1"; }
```

`dbq` masuk sebagai superuser. Pakai cuma untuk database lama dan schema `core`. Data satu site di `fms_app` dibaca sebagai
akun site itu, `fms_site_<id>`, seperti di B6.

## Bagian A: persiapan (aplikasi tetap jalan)

### A1. Kunci versi server, sebelum versi baru masuk `main`. Belum pernah dites

Begitu versi baru masuk `main`, `latest` di GHCR jadi versi baru, yang tidak bisa jalan di kode server yang lama.

```bash
# server
git rev-parse HEAD | tee ~/backup-pindah/commit-lama.txt
docker inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$(docker compose --profile app ps -q web)" | cut -c1-7 | tee ~/backup-pindah/image-lama.txt
sed -i '/^FMS_IMAGE_TAG=/d' .env
printf '\nFMS_IMAGE_TAG=sha-%s\n' "$(cat ~/backup-pindah/image-lama.txt)" >> .env
grep '^FMS_IMAGE_TAG=' .env
```

Harus: `sha-` diikuti 7 huruf yang sama dengan "Versi" di menu profil web. Kosong atau beda: berhenti, isi manual dari menu
profil. Mulai sekarang jangan `git pull` di server sampai B4.

### A2. Cek server. Belum pernah dites

```bash
# server
docker version --format '{{.Server.Version}}'; docker compose version
nproc; free -h; df -h /var/lib/docker
dbq postgres -c "SELECT datname, pg_size_pretty(pg_database_size(datname)) FROM pg_database ORDER BY 1"
docker volume ls
command -v docker-init
```

| Harus                                                                 | Kalau tidak                               |
| --------------------------------------------------------------------- | ----------------------------------------- |
| Docker Engine 26 ke atas dan Docker Compose 2.25.0 ke atas            | update Docker dulu, di hari lain          |
| `fms_wbn` dan `fms_mbma` ada                                          | berhenti, tanya Abel                      |
| Disk kosong minimal 3 kali jumlah kedua database, ditambah 5 GB       | kosongkan disk dulu                       |
| RAM dan CPU sesuai hasil tes beban (`docs/07-simulator.md` bagian 13) | berhenti, bahas dengan Abel               |
| Volume peta bernama `perspective-fms_site_maps`                       | ganti nama itu di semua perintah di bawah |
| `command -v docker-init` mencetak sebuah alamat                       | pasang `docker-ce` resmi, di hari lain    |

Batas memori container: db, redis, dan web masing-masing 1 GB, lalu tiap site 3,5 GB (worker 1, simulator 0,5, mapconv 2).
Itu batas atas, bukan pemakaian biasa.

Cek juga apakah versi Compose di server bisa membaca berkas baru. Perintah ini cuma membaca, tidak menyalakan apa pun:

```bash
# server
git fetch origin
git show origin/main:docker-compose.site.yml > ~/backup-pindah/site.yml
FMS_STACK=x FMS_SITE=x FMS_REDIS_DB=1 SITE_KEY=X SITE_DB_PASSWORD=x docker compose -p cek -f ~/backup-pindah/site.yml config --images worker
```

Harus: tepat satu baris, nama image worker. Muncul `Additional property subpath is not allowed` = Compose terlalu lama.

### A3. Lihat isi kedua database. Belum pernah dites

```bash
# server
for d in fms_wbn fms_mbma; do echo "== $d"
  dbq $d -c "SELECT max(version) AS migrasi_terakhir FROM schema_migrations" \
         -c "SELECT class, count(*) FROM unit GROUP BY 1" \
         -c "SELECT (SELECT max(ts) FROM telemetry) AS data_terakhir, (SELECT count(*) FROM cycle) AS ritase" \
         -c "SELECT id, name, status, tiles_bytes FROM site_basemap ORDER BY id" \
         -c "SELECT id, full_name, role, is_active FROM app_user ORDER BY 1"
  dbq $d -tA -c "SELECT role_id, access_key FROM role_access ORDER BY 1, 2" > ~/backup-pindah/akses-$d.txt
done
diff ~/backup-pindah/akses-fms_wbn.txt ~/backup-pindah/akses-fms_mbma.txt && echo "menu per role sama"
```

`migrasi_terakhir` harus `20261226000000`. Kalau lebih kecil, naikkan sekarang dengan kode terakhir sebelum multi-site
(cuma mengubah database yang disebut), untuk tiap database yang ketinggalan, lalu cek lagi:

```bash
# server
git fetch origin && git checkout 604d6be
make migrate APP_DB=fms_wbn
git checkout -
```

Kirim hasilnya ke Abel. Yang harus diputuskan sebelum hari pindah:

- **WBN dipindah atau dibuat baru.** Datanya kosong atau tidak penting: dibuat baru (B5, pilihan 2).
- **Username yang sama di dua database.** Orangnya memang sama: catat untuk `SAME="<username> <username>"` di B5. Dia jadi bisa
  masuk ke kedua site dengan password dari site yang diimpor pertama. Orangnya beda: buat username baru untuk salah satunya di versi
  lama, dan jangan pakai `SAME` untuk nama itu sebelum bentroknya beres.
- **Menu per role beda** (`diff` mengeluarkan baris): `ROLES=core` di B5 berarti site kedua ikut menu site pertama.

Tanpa keputusan ini impor kedua berhenti dan meminta jawaban, sementara aplikasi sedang mati.

### A4. Cek pemilik berkas di akar volume peta. Belum pernah dites

Peta upload sekarang disimpan per folder site. Berkas yang masih ada di akar volume ikut pindah ke site yang **diimpor
pertama**, jadi pemiliknya harus dipastikan dulu.

```bash
# server
docker run --rm -v perspective-fms_site_maps:/d:ro redis:7-alpine sh -c 'cd /d; ls -ln; for x in uploads tiles tmp; do [ ! -e "$x" ] || find "$x" -type f -exec ls -ln {} \;; done'
```

- Cuma ada folder `wbn` dan `mbma` (atau kosong): tidak perlu apa-apa. Impor MBMA dulu.
- Ada `uploads`, `tiles`, atau `tmp` di akar: cocokkan ukuran `tiles/BM-xxxx.mbtiles` dengan kolom `tiles_bytes` di A3. Nomor `BM-` saja
  tidak cukup, karena dua site bisa punya nomor yang sama. Site pemiliknya diimpor pertama di B5. Tidak yakin: tanya Abel.
- Folder site itu sudah punya `tiles` atau `uploads` sendiri **dan** ada di akar juga: berhenti, tanya Abel. Skrip tidak menimpa.

### A5. Cek akun. Belum pernah dites

Sesudah pindah, Masuk cepat **mati**, dan akun demo tidak bisa masuk sama sekali. Username `dispatcher`, `safety`,
`manager`, `maintenance`, dan `admin` jadi akun demo waktu diimpor, **walaupun orangnya sudah memasang password sendiri**.

Minimal sehari sebelum pindah:

1. Siapa pun yang masih memakai username itu untuk kerja dibuatkan akun sendiri di versi lama, supaya ikut pindah:

   ```bash
   # server
   read -rs FMS_NEW_PASSWORD; export FMS_NEW_PASSWORD
   make user-add-prod USERNAME=<username> ROLE=<role> NAME="<nama>"
   unset FMS_NEW_PASSWORD
   ```

   Akun ini masuk ke database site yang sedang aktif. Akses ke site kedua diberikan di halaman Pengguna sesudah pindah.
2. Pastikan ada akun dengan role `developer` yang aktif di daftar A3, dan orangnya baru saja berhasil login. Tidak ada: buat
   sekarang dengan perintah yang sama, `USERNAME=developer ROLE=developer`.
3. Semua orang mencoba akunnya sebelum hari pindah.

### A6. Backup percobaan. Belum pernah dites

```bash
# server
cp -p .env ~/backup-pindah/env-lama
git show origin/main:infra/db/count-rows.sql > ~/backup-pindah/count-rows.sql
for d in fms_wbn fms_mbma; do
  dbdump $d > ~/backup-pindah/$d.dump
  dbq $d -tA -v schema=public < ~/backup-pindah/count-rows.sql > ~/backup-pindah/$d.lama.txt
done
docker run --rm -v perspective-fms_site_maps:/data:ro -v ~/backup-pindah:/backup alpine tar czf /backup/site-maps.tgz -C /data .
ls -lh ~/backup-pindah
```

Harus: tidak ada berkas berukuran 0. `env-lama` berisi password, jangan dikirim lewat chat.

### A7. Buktikan backup bisa dipulihkan, di mesin lain. Belum pernah dites dengan data asli

Salin `*.dump`, `*.lama.txt`, dan `count-rows.sql` ke `~/uji-restore` di laptop. `env-lama` tidak ikut.

```bash
# laptop
cd ~/uji-restore
docker run -d --name fms-uji-restore -e POSTGRES_USER=fms -e POSTGRES_PASSWORD=uji imresamu/postgis:16-3.4
# tunggu Postgres selesai menyiapkan diri. Diam lebih dari 5 menit: Ctrl+C, lihat `docker logs fms-uji-restore`
until docker exec fms-uji-restore pg_isready -q -h 127.0.0.1; do sleep 1; done
for d in fms_wbn fms_mbma; do
  docker exec fms-uji-restore createdb -U fms $d
  docker exec -i fms-uji-restore pg_restore -U fms -d $d --exit-on-error < $d.dump
  docker exec -i fms-uji-restore psql -U fms -d $d -tA -v schema=public < count-rows.sql | diff $d.lama.txt - && echo "$d SAMA"
done
```

Database yang tidak aktif harus `SAMA`. Untuk yang aktif, tabel yang terus ditulis (`telemetry`, `unit_state_log`, `cycle`,
dan sejenisnya) boleh beda sedikit. `pg_restore` error: berhenti, jangan pindah.

### A8. Gladi impor di laptop. Belum pernah dites dengan data asli

Dijalankan Abel, pakai dump dari A7, di worktree terpisah dengan kode versi baru.

1. `make .env`, lalu isi di `.env`: `COMPOSE_PROJECT_NAME=fms-gladi`, `POSTGRES_PORT=5434`, `REDIS_PORT=6382`,
   `REDIS_URL=redis://localhost:6382`, `WEB_DOCKER_PORT=3400`, `FMS_IMAGE_TAG=gladi` (supaya image stack lain di laptop itu tidak tertimpa). Port yang sudah dipakai: ganti angkanya.
2. Nyalakan database, lalu pulihkan dua dump ke sana:

   ```bash
   # laptop
   docker compose up -d --wait db redis
   until docker compose exec -T db pg_isready -q -h 127.0.0.1; do sleep 1; done   # volume baru: `--wait` lolos terlalu cepat
   for d in fms_wbn fms_mbma; do
     docker compose exec -T db createdb -U fms $d
     docker compose exec -T db pg_restore -U fms -d $d --exit-on-error < ~/uji-restore/$d.dump
   done
   time make site-import SITE=mbma FROM=fms_mbma
   time make site-import SITE=wbn FROM=fms_wbn
   ```

   Diam lebih dari 5 menit sebelum impor: Ctrl+C, lihat `docker compose logs db`.
3. Cocokkan jumlah baris seperti B6.
4. Jalankan B6a, baris pertamanya diganti `s=mbma` (site yang aktif di server). Redis gladi tidak punya jam lama, jadi jamnya kosong dan diisi lewat
   cara cadangan di sana.
5. `make up`, login, lalu cek jumlah ritase seperti baris terakhir B9.

Harus: selesai tanpa error, jumlah baris sama. Catat lamanya dan semua `SAME` atau `ROLES` yang diminta, karena perintah
yang sama dipakai di B5. Server bisa lebih lambat dari laptop. Sesudahnya hapus container uji, volume `fms-gladi`, dan
`~/uji-restore`, karena isinya data asli.

### A9. Reverse proxy. Belum pernah dites

Cuma kalau web di belakang reverse proxy (nginx atau sejenisnya):

| Alamat                              | Batas ukuran body                                               |
| ----------------------------------- | --------------------------------------------------------------- |
| `/<site>/api/site/*`                | 22 MB (peta dikirim per potongan 8 MB, desain DXF sampai 20 MB) |
| `/<site>/api/fleets/import/preview` | 3 MB                                                            |
| yang lain                           | 1 MB                                                            |

Bawaan nginx 1 MB untuk semua alamat, jadi upload peta ditolak 413 kalau tidak diatur. Alamat diteruskan apa adanya, awalan site jangan
dibuang. `/<site>/api/stream` dan `/<site>/api/tablet/stream` tidak boleh ditahan (`proxy_buffering off`), batas waktu
baca lebih dari 15 detik.

### A10. Pasang APK baru, lalu kabari orang

APK baru (repo `fms-android-tablet`, `feat/multi-site`) jalan di server lama dan baru, jadi dipasang di semua tablet
**sebelum** hari pindah. Alamat servernya dibiarkan tanpa nama site dulu: server lama belum mengenal `/mbma`. Tanpa APK
baru, gambar peta kosong sesudah pindah, karena file peta sekarang cuma diberikan ke tablet yang sudah masuk.

Ke yang mengurus aplikasi Android:

```text
Alamat tablet berubah tanggal <tanggal>. Halaman: /mbma/tablet. API: /mbma/api/tablet/... dan peta /mbma/api/map/...
APK baru dipasang di semua tablet sebelum tanggal itu, alamat server jangan diubah dulu. Tablet MBMA langsung jalan
sesudah pindah, tinggal masuk ulang. Tablet WBN: sesudah pindah, ganti alamat server jadi https://<server>/wbn di layar
pasang tablet. APK lama kehilangan gambar peta.
Sesudah pindah, tablet MBMA juga diganti pelan-pelan jadi https://<server>/mbma, lalu kabari: jalur tanpa nama site mau
dimatikan.
```

Ke semua pemakai:

```text
Tanggal <tanggal> jam <jam> aplikasi mati sebentar. Sesudahnya semua orang masuk ulang, tablet juga: pilih unit lalu masuk
lagi. Tab yang masih terbuka dimuat ulang. Tombol Masuk cepat tidak ada lagi, pakai akun masing-masing.
```

## Bagian B: hari pindah (aplikasi mati)

### B1. Unduh image baru dan lama. Belum pernah dites

Aplikasi masih jalan. Jangan jalankan `make up-prod` dulu. Image harus sudah ada di server sebelum `make site-add` atau
`make up-prod`, supaya waktu mati tidak dipakai untuk mengunduh.

```bash
# server
git fetch origin
echo "sha-$(git rev-parse origin/main | cut -c1-7)" | tee ~/backup-pindah/image-baru.txt
for t in $(cat ~/backup-pindah/image-baru.txt) sha-$(cat ~/backup-pindah/image-lama.txt); do
  for a in web worker simulator; do docker pull ghcr.io/perspective-team/perspective-fms-$a:$t || echo "GAGAL $a $t"; done
done
```

Harus: enam image terunduh, tanpa `GAGAL`. Image baru tidak ada karena commit terakhir cuma mengubah docs: tulis tag terbaru dari halaman
package GHCR ke `image-baru.txt`, lalu ulangi. Image lama gagal: berhenti, karena tidak ada jalan balik.

### B2. Matikan aplikasi. Belum pernah dites

Database dan Redis tetap jalan. Wajib sebelum `git checkout` di B4, karena berkas compose baru tidak mengenal worker lama.
Aplikasi tetap mati sampai B7: impor ditolak kalau masih ada yang tersambung ke database lama.

```bash
# server
docker compose --profile app stop web simulator worker mapconv
docker compose --profile app ps
```

Harus: cuma `db` dan `redis` yang jalan.

### B3. Backup terakhir. Belum pernah dites

Ulangi blok A6 supaya data sampai detik terakhir ikut, lalu:

```bash
# server
for d in fms_wbn fms_mbma; do docker compose exec -T db pg_restore --list < ~/backup-pindah/$d.dump > /dev/null && echo "$d bisa dibaca"; done
sha256sum ~/backup-pindah/*.dump ~/backup-pindah/site-maps.tgz
```

Salin isi `~/backup-pindah` ke mesin lain lewat jalur aman, dan cocokkan `sha256sum` di sana.

### B4. Naikkan kode dan `.env`. Belum pernah dites

```bash
# server
git status --short          # harus kosong
git checkout main && git pull --ff-only
sed -i '/^FMS_SITE=/d;/^FMS_REDIS_DB=/d;/^APP_DB=/d;/^DATABASE_URL=/d;/^FMS_IMAGE_TAG=/d;/^LEGACY_TABLET_SITE=/d' .env
printf '\nFMS_DB_NAME=fms_app\nLEGACY_TABLET_SITE=mbma\nFMS_IMAGE_TAG=%s\n' "$(cat ~/backup-pindah/image-baru.txt)" >> .env
```

`LEGACY_TABLET_SITE` = site untuk tablet Android yang alamat servernya tanpa nama site. Jangan mengisi `FMS_DB_PASSWORD_*`, skrip yang menulisnya.
Web di belakang reverse proxy sendiri (A9): isi `TRUST_PROXY=true`. Kalau `false`, semua orang dianggap satu IP, jadi 8 login salah mengunci username itu 5 menit untuk semua orang di semua site.

### B5. Pindahkan data. Dites di laptop dengan data tiruan, belum pernah dites dengan data asli

Site pertama menentukan password akun yang sama, menu per role, dan pemilik berkas peta di akar volume. Urutannya dari A3 dan A4.
Perintah impor pertama sekalian membuat ulang container `db` dan `redis` sekali (batas memori Redis naik dari 512 MB
jadi 1 GB), datanya tetap. Biasanya MBMA dulu:

```bash
# server
make site-import SITE=mbma FROM=fms_mbma
```

Lalu WBN, salah satu:

**Pilihan 1, datanya dipindah.** `SAME` dan `ROLES` cuma kalau sudah diputuskan di A3:

```bash
# server
make site-import SITE=wbn FROM=fms_wbn
```

**Pilihan 2, dibuat baru.** Selama `fms_wbn` berisi data, `make site-add` menolak, jadi namanya diganti dulu. Peta upload lama WBN yang
tidak tercatat di database baru akan dihapus `mapconv`; salinannya ada di `site-maps.tgz`.

```bash
# server
dbq postgres -c "ALTER DATABASE fms_wbn RENAME TO lama_wbn"
make site-add SITE=wbn
```

`site-add` gagal di tengah: betulkan sebabnya. Kalau pesannya menyebut Redis belum dikosongkan, jalankan ini dulu, baru
ulangi `make site-add SITE=wbn`:

```bash
# server
scripts/site-service.sh flush wbn
```

`site-import` mencetak pesan yang sama: jalankan `flush` untuk site itu, impornya sendiri tidak perlu diulang.

Pesannya menyebut seed tidak selesai: `make site-add` tidak mengulang seed. Site ini belum dipakai siapa pun, jadi boleh diisi ulang dengan
`make seed-prod SITE=wbn`, tapi baru sesudah `make up-prod` di B7.

Impor terputus: ikuti pesan terakhirnya, jangan menebak. Terakhir, cek daftarnya:

```bash
# server
dbq fms_app -c "SELECT id, redis_db, is_active FROM core.site ORDER BY id"
```

Harus: cuma `mbma` dan `wbn`, `is_active` = `t`, nomor Redis beda. Impor mencetak "PERHATIAN: peta upload belum pindah":
datanya sudah masuk, bereskan petanya sesuai pesan itu sebelum B7.

### B6. Cocokkan jumlah baris, sebelum versi baru menulis apa pun. Dites di laptop dengan data tiruan

Dihitung sebagai akun site itu, `fms_site_<id>`. Sebagai superuser skripnya menolak.

```bash
# server
for s in mbma wbn; do
  docker compose exec -T db psql -U fms_site_$s -d fms_app -tA -v schema=$s < infra/db/count-rows.sql \
    | grep -vxE '(shift_close|tablet_sync) 0' | diff ~/backup-pindah/fms_$s.lama.txt - && echo "$s SAMA"
done
dbq fms_app -c "SELECT id, global_role, is_demo, is_active FROM core.account ORDER BY 1"
```

`shift_close` dan `tablet_sync` tabel baru yang masih kosong, jadi baris `0`-nya disaring.

Harus: `mbma SAMA` dan `wbn SAMA` (WBN yang dibuat baru memang beda, lewati). Akun orang dari A5 ada dengan `is_demo` = `f`.
Beda satu baris pun: balik ke versi lama (bagian C). Belum ada yang hilang.

Akun orang ternyata `is_demo` = `t`: buat ulang dengan `make user-add-prod` (B8), itu menjadikannya akun biasa.

### B6a. Teruskan jam simulasi site yang tadi aktif. Salin jam dan query cadangan dites di laptop, sisanya belum pernah

Cuma untuk site yang aktif di versi lama, dan cuma kalau datanya diimpor. Site itu dibuat baru (B5 pilihan 2): lewati.
Site lain tidak perlu, asal tidak ada yang menjalankan `make site-prod` di shift yang sama.

Simulator mengingat sampai jam berapa data sudah dikirim. Catatan itu ada di Redis nomor 0, sedangkan sekarang tiap site punya nomor
sendiri. Tanpa disalin, simulator mengirim ulang data dari awal shift, lalu BBM dan ritase shift itu terhitung dua kali.

```bash
# server
s=$(sed -n 's/^FMS_SITE=//p' ~/backup-pindah/env-lama)
n=$(scripts/site-service.sh one "$s" | cut -d' ' -f2); echo "site $s, nomor Redis $n"
docker compose exec -T redis redis-cli -n 0 COPY sim:clock sim:clock DB "${n:?nomor Redis kosong, berhenti}"
t=$(docker compose exec -T redis redis-cli -n "${n:?nomor Redis kosong, berhenti}" HGET sim:clock simTime); echo "jam: $t"
```

`nomor Redis kosong`: berhenti, betulkan sebabnya (pesan di atasnya), lalu ulangi. Tanpa nomor, `redis-cli` diam-diam
memakai nomor 0.

Harus: site yang benar, nomor 1 sampai 15, dan jam waktu aplikasi dimatikan di B2, dalam UTC (WITA dikurangi 8 jam).

Jamnya kosong berarti catatan lama tidak ada (Redis pernah dikosongkan). Pakai jam telemetri terakhir di database:

```bash
# server, cuma kalau jamnya kosong
t=$(docker compose exec -T db psql -U "fms_site_$s" -d fms_app -tAc "SELECT to_char(max(ts) AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') FROM telemetry"); echo "jam: $t"
[ -z "$t" ] || docker compose exec -T redis redis-cli -n "${n:?nomor Redis kosong, berhenti}" HSET sim:clock simTime "$t" speed 1 paused 0 weather cerah
```

Masih kosong: database tidak punya telemetri, jadi tidak ada yang bisa terhitung dua kali. Langsung ke B7.

Catat jumlah ritase sampai jam itu, untuk dicocokkan di B9:

```bash
# server
docker compose exec -T db psql -U "fms_site_$s" -d fms_app -tAc "SELECT count(*) FROM cycle WHERE dump_end_at < '$t'"
```

`scripts/site-service.sh flush` sesudah ini menghapus jam tadi. Terpaksa dijalankan: ulangi B6a sebelum B7.

### B7. Nyalakan versi baru. Belum pernah dites

```bash
# server
make up-prod
make ps
```

`make up-prod` selalu sebelum `make seed-prod`. Seed memakai image yang ada di server dan cuma me-restart container yang sudah jalan.

Kalau Redis baru saja dinyalakan (misalnya server habis restart), perintah ini diam 11 detik dulu. Itu normal.

| Pesan                                                   | Artinya dan yang dilakukan                                                                           |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| "Image web, worker, dan simulator beda versi"           | Belum ada yang diganti. Tunggu workflow hijau semua, atau cek `FMS_IMAGE_TAG`                        |
| "Worker atau simulator di luar Docker masih tersambung" | Belum ada yang diganti. Ada `make dev` atau worker lain yang memakai Redis ini. Matikan, lalu ulangi |
| "Gagal menyalakan site: ..."                            | Web dan site lain sudah jalan. Lihat `make logs`, betulkan sebabnya, lalu ulangi `make up-prod`      |

Laporan internal/eksternal MBMA butuh kelompok unit dan plan bulanan. Kalau di database lama belum pernah diisi, jalankan
sekali (cuma mengisi yang kosong, tidak menghapus apa pun):

```bash
# server
make haul-fill-prod SITE=mbma
```

Jangan `make seed-prod SITE=mbma` di sini: itu menghapus data yang baru dipindah. Trip internal 13 sampai 20 Des yang
hilang di data lama cuma muncul lewat seed (`docs/09-deploy.md`), jadi itu keputusan Abel.

### B8. Pastikan ada akun developer. Belum pernah dites

Masuk cepat mati, jadi tanpa akun developer tidak ada yang bisa membuka akses orang lain. Tidak ada `developer` di daftar B6:

```bash
# server
read -rs FMS_NEW_PASSWORD; export FMS_NEW_PASSWORD
make user-add-prod SITE=mbma USERNAME=developer ROLE=developer NAME="Developer"
unset FMS_NEW_PASSWORD
```

`SITE` wajib disebut kalau site aktif lebih dari satu. Developer tetap bisa membuka semua site. Jangan menyalakan Masuk cepat
sebagai jalan pintas: password demo ada di repo public.

### B9. Cek. Belum pernah dites

Catat jam mulai. Sesudah nyala, worker mengejar data shift berjalan beberapa menit.

| Cek                                                                                                   | Harus                                                          |
| ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `docker inspect -f '{{.Name}} {{.RestartCount}}' $(docker ps -q --filter label=perspective-fms.site)` | 6 container, angka 0                                           |
| `curl -s localhost:3200/api/health`                                                                   | `"status":"ok"`                                                |
| `docker logs --tail 20 fms-mbma-worker-1`, lalu `fms-wbn-worker-1`                                    | ada `"live":true` paling lama 30 menit sesudah nyala           |
| `docker stats --no-stream`, `free -h`                                                                 | sesuai batas di hasil tes beban                                |
| Login akun orang yang cuma punya satu site                                                            | site itu terbuka. Alamat site lain: 404                        |
| Login developer                                                                                       | dua site terbuka, unit bergerak, jam WBN beda 1 jam dari MBMA  |
| Login `dispatcher` dengan password demo                                                               | ditolak                                                        |
| Tablet di `/mbma/tablet`, dan satu aplikasi Android lama                                              | bisa pilih unit dan masuk                                      |
| Peta dasar upload, di site yang punya                                                                 | tampil                                                         |
| Upload satu peta kecil di Site Editor                                                                 | sampai status Siap (menguji `mapconv` dan batas reverse proxy) |
| Perintah hitung ritase di akhir B6a, sesudah site itu `live`                                          | angkanya sama dengan yang dicatat                              |

Admin pusat dapat 403 padahal role-nya benar: web masih memegang daftar role lama. Ini terjadi kalau migration `core` jalan sesudah web
nyala. Nyalakan ulang web:

```bash
# server
docker compose --profile app restart web
```

### B10. Beri akses site kedua. Belum pernah dites

Login developer, buka halaman Pengguna, beri akses WBN ke yang perlu. Orang yang mengurus semua site dijadikan Admin pusat.

## Bagian C: balik ke versi lama. Belum pernah dites

Diputuskan paling lambat 4 jam sesudah B7, di hari yang sama. Data yang masuk sesudah B7 tidak ikut ke versi lama. Lewat
hari itu, masalah diperbaiki di versi baru.

Balik kalau salah satu terjadi: jumlah baris beda, orang bisa melihat site lain, salah satu site tidak `live` dalam 30 menit,
container mati berulang, atau tablet tidak bisa masuk sesudah dicoba 30 menit.

`make down` dijalankan **dengan versi baru dulu**, baru kode dimundurkan. Versi lama tidak mengenal container per site: kalau kebalik,
worker baru tetap jalan di belakang.

```bash
# server
dbdump fms_app > ~/backup-pindah/fms_app-gagal.dump
make down
docker ps -a --filter label=perspective-fms.site     # harus kosong
git checkout "$(cat ~/backup-pindah/commit-lama.txt)"
cp ~/backup-pindah/env-lama .env
grep '^FMS_IMAGE_TAG=' .env                          # harus versi lama, dari A1
```

WBN dibuat baru (B5 pilihan 2): kembalikan nama databasenya **sebelum** `make up-prod`. Kalau kebalik, versi lama bisa membuat `fms_wbn`
kosong, dan nama itu tidak bisa dipakai lagi.

```bash
# server, cuma untuk B5 pilihan 2
docker compose up -d --wait db
dbq postgres -c "ALTER DATABASE lama_wbn RENAME TO fms_wbn"
```

Peta upload WBN juga diambil lagi dari `site-maps.tgz`, sebelum site WBN dinyalakan di versi lama:

```bash
# server, cuma untuk B5 pilihan 2
docker run --rm -v perspective-fms_site_maps:/data -v ~/backup-pindah:/backup:ro alpine tar xzf /backup/site-maps.tgz -C /data ./wbn
```

`tar` bilang `./wbn` tidak ditemukan: backup tidak punya folder peta WBN, lewati. Lalu nyalakan:

```bash
# server
make up-prod
```

Harus: `docker compose --profile app ps` menampilkan `web`, `worker`, `simulator`, dan `mapconv`, "Versi" di menu profil versi
lama, dan `/live` jalan. Semua orang masuk ulang, alamat tablet kembali `/tablet`.

`fms_app` dibiarkan dulu untuk dicari salahnya. Sebelum pindah lagi, database itu harus dihapus, karena impor menolak site
yang sudah berisi. Hapus cuma sesudah Abel setuju.

## Bagian D: sesudah pindah

- [ ] **Hari yang sama:** backup terjadwal diganti dari database lama ke `fms_app`, ditambah volume peta dan `.env`. Kalau lupa, backup
  tetap hijau tapi isinya data lama. Cara backup dan pulihkan: `docs/09-deploy.md` bagian Backup dan restore database.
- [ ] **Hari ke-2 dan ke-7:** ulangi baris restart, memori, dan `live` dari B9, lalu `df -h`.
- [ ] **Sebelum update berikutnya:** kosongkan `FMS_IMAGE_TAG` di `.env`, atau isi versi yang dituju. Kalau lupa, `make up-prod` terus
  memakai versi hari pindah.
- [ ] **Sesudah yakin tidak balik:** buang sisa data live versi lama di Redis nomor 0, lalu nyalakan ulang web. Belum pernah dites.

      ```bash
      # server
      docker compose exec redis redis-cli -n 0 FLUSHDB
      docker compose --profile app restart web
      ```

- [ ] **Sesudah alamat server di semua tablet memakai nama site (`/mbma`, `/wbn`):** kosongkan `LEGACY_TABLET_SITE` di `.env`, lalu `make up-prod`.
- [ ] **Sesudah 2 minggu dan Abel menulis setuju:** simpan dump terakhir di luar server, lalu hapus database lama. Tidak bisa dibatalkan.
  Belum pernah dites. Database lama WBN bernama `fms_wbn` (B5 pilihan 1) atau `lama_wbn` (pilihan 2). Perintah ini menghapus yang ada:

      ```bash
      # server
      dbq postgres -c "DROP DATABASE IF EXISTS fms_wbn" -c "DROP DATABASE IF EXISTS lama_wbn" -c "DROP DATABASE IF EXISTS fms_mbma"
      dbq postgres -c "SELECT datname FROM pg_database ORDER BY 1"     # ketiganya sudah tidak ada
      ```
