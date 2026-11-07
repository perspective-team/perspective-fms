# Rencana: unit breakdown di MF + Cari pengganti excavator

Spec: `docs/superpowers/specs/2026-11-08-breakdown-replacement-design.md`. TDD per task (tes merah dulu), commit per task.

1. **PIN lock atomik**: tes Redis sungguhan (counter lama tanpa TTL dapat TTL), lalu `MULTI` INCR + EXPIRE NX. Mock di `tablet-login.test.ts` ikut.
2. **Domain truk kerja**: `splitWorkingTrucks` + tes; SCN-05 dengan/tanpa DT-204 rusak di `match-factor.test.ts`.
3. **Worker**: `Dispatch` dapat `statusOf`, `snapshots()` murni (truk rusak dan fleet excavator rusak keluar) + tes; `main.ts` mengisi `statusOf`; KPI `mf` dari truk kerja + `outTrucks`.
4. **Cari pengganti truk**: MF target/asal tanpa truk rusak lain (`planReplacement` dapat status).
5. **UI papan Dispatch + panel Armada**: penanda Breakdown, MF tanpa truk rusak, catatan "MF tanpa DT-204 (breakdown)", tombol Cari pengganti di header excavator rusak.
6. **Domain excavator**: `planLoaderReplacement` + `loaderSwapCalibration` + tes.
7. **Migration** `loader_replacement`; `restoreSeedFleets` dan `resetSeedFleetState` menutup penggantian terbuka dan memulihkan alat muat.
8. **Server**: `replacements` (kind loader berisi rencana), `replace` excavator, `returnLoader`; tx di `fleets.service` (`replaceFleetLoader` / `returnFleetLoader`) + announce; DTO breakdown (`replacementUnitId`, `returnFleetId` untuk excavator); route `replace/return`; EN entries. Tes DB.
9. **Simulator**: cek excavator pengganti dipindah dan fleet jalan (tes engine kalau perlu), excavator lama digeser supaya ikon tidak menumpuk.
10. **UI**: panel Cari pengganti excavator, kartu breakdown Kembalikan excavator, alert drawer.
11. **E2E** `e2e/breakdown-replacement.spec.ts` + cek visual 1280 px.
12. **Docs**: 02, 03, 04, 05, 06, 07, 08, 11, 12, PROGRESS; sim:check sebelum/sesudah; `make check` + e2e penuh; push.
