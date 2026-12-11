# Rencana: Setting fleet pakai front loading, bukan excavator (MoM 5 Des poin 5)

Status: **dikerjakan 9 Des 2026 di `feat/fleet-front`** (catatan lengkap di `PROGRESS.md`, entri 9 Des). Tambahan
keputusan 9 Des: unit excavator dihapus dari data demo dan simulator, waktu muat per truk diisi per front di
Site Editor (`geofence.props.load_min`).

## Keputusan

Bang Kholil 7 Des: excavator benar-benar tidak dipakai karena tidak ada sensor yang dipasang di exca, jadi
Setting fleet memakai pit atau front loading sebagai kuncinya. Produksi cukup dilaporkan per fleet dan per
front, tidak perlu per excavator.

Yang **tidak** dilakukan: menghapus tabel `loader_replacement`, modul `replacements`, atau kolom
`loader_unit_id` yang sudah ada. Semuanya dibiarkan dorman. Alur excavator pengganti sudah dijaga
`isLoader(unit.cls)`, jadi tanpa unit excavator dia tidak pernah jalan. Menghapusnya tidak menambah nilai
dan menghilangkan riwayat.

## Yang berubah: kunci fleet

Sekarang alurnya **pilih excavator, area muatnya ikut**. Buktinya di `fleets.repository.ts` baris 84 sampai
94: daftar alat muat mengambil area muat lewat `WHERE type = 'loading' AND loader_unit_id = u.id`. Daftar
fleet juga `JOIN unit u ON u.id = f.loader_unit_id`, INNER JOIN, jadi fleet tanpa loader langsung hilang
dari daftar.

Sesudahnya: **pilih front loading, selesai.** Tidak ada unit yang ditautkan.

## Surface yang kena

| Lapisan      | Berkas                                                                  | Perubahan                                                                                                                                                           |
| ------------ | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Skema DB     | migration baru                                                          | `fleet.loader_unit_id` jadi nullable, `fleet.load_geofence_id` jadi NOT NULL, indeks `fleet_active_loader_key` jadi satu fleet aktif per front (`load_geofence_id`) |
| Domain       | `packages/domain/src/fleet-draft.ts`                                    | `loaderUnitId` jadi `loadGeofenceId`; kode isu `loader_required`, `loader_in_use`, `loader_no_load_area` jadi `front_*`; `loaders` di konteks jadi `fronts`         |
| Repository   | `fleets.repository.ts`                                                  | daftar fleet LEFT JOIN unit, daftar alat muat jadi daftar front (geofence loading aktif), `fleetForUpdate`, `reassignLoadAreas`                                     |
| Service      | `fleets.service.ts`                                                     | preview, create, update, import semuanya keyed front                                                                                                                |
| Import Excel | `fleet-import.ts`                                                       | kolom loader jadi kolom front                                                                                                                                       |
| UI           | `fleet-editor.tsx` (758 baris), `fleet-setting.tsx`, `fleet-import.tsx` | pemilih excavator jadi pemilih front loading                                                                                                                        |
| Worker       | pengisi `cycle.loader_unit_id`                                          | berhenti diisi, kolomnya dibiarkan untuk riwayat                                                                                                                    |
| Seed         | `data/master/fleets.json`                                               | `loader_id` dilepas, `load_geofence` jadi kuncinya                                                                                                                  |
| Simulator    | `apps/simulator/src/engine.ts`                                          | `loaderId` dan `loaderPos` diambil dari titik tengah front, bukan dari unit                                                                                         |

Match factor tidak perlu disentuh: `matchFactor` di `packages/domain` sudah jatuh ke `loaders ?? 1`, jadi
tanpa data excavator dia berhitung dengan satu alat muat.

Deteksi muat juga tidak perlu disentuh selama tiap front punya kotak destination, karena jalur
berpasangan (`loadPaired`) tidak memakai posisi excavator. `nearestLoaderZone` dan `atLoader` dibiarkan:
keduanya cuma hidup kalau ada unit excavator, dan di site nikel tidak ada.

## Urutan task

1. Migration: nullable `loader_unit_id`, NOT NULL `load_geofence_id`, tukar indeks unik. Cek dulu semua
   baris `fleet` punya `load_geofence_id` (seed demo punya, data WBN harus dicek).
2. `fleet-draft.ts` plus tesnya. Ini lapisan murni, jadi dikerjakan dan dites dulu sebelum yang lain.
3. Repository dan service, ikut `fleets.service.test.ts`.
4. Import Excel dan tesnya.
5. UI: `fleet-editor.tsx` paling besar, pemilih excavator jadi pemilih front.
6. Seed `fleets.json` dan simulator.
7. Worker berhenti mengisi `cycle.loader_unit_id`.
8. `make check` penuh plus e2e, lalu tes manual Setting fleet di `docs/12`.

## Risiko yang disadari

Fleet itu yang menggerakkan dispatch, rute, dan angka produksi. Mengubah kuncinya menyentuh tiga lapisan
yang ada tesnya (domain, service, e2e). Karena itu urutannya lapisan murni dulu, baru naik, dan tidak
dikerjakan di atas basis yang belum pernah lewat `make check`.
