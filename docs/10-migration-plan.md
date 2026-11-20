# Rencana pindah ke repo baru (FE & BE dari project-template)

Rencana yang berlaku sekarang ada di folder [`docs/migration/`](migration/README.md), mulai dari [`00-master-plan.md`](migration/00-master-plan.md) (dibuat 4 Nov 2026).

Yang berubah dari versi 2 Nov 2026:

- Pindah tidak menunggu pitching. Repo ini tetap jadi demo pitching (November 2026; PoC Januari 2027, live awal Q2 2027) dan tidak diubah, sementara `be-fms` dan `fe-fms` dibangun di sebelahnya (`~/Desktop/Tools/Perspective/`).
- Template cuma jadi boilerplate (keputusan Abel 4 Nov). Redis, SSE, PostGIS, login, dan jembatan FE ke BE dikerjakan langsung di repo FMS, bukan ditambahkan ke template dulu. Bagian yang berguna untuk proyek lain dicatat di `docs/TODO.md` repo baru sebagai "move to template".
- FE dan BE tetap dua repo, tapi browser cuma bicara ke `fe-fms` (satu origin). `fe-fms` meneruskan `/api/*` ke `be-fms`, jadi tidak perlu CORS dan cookie login lintas domain.
- Template dikunci ke commit `2ae6feb` (main, sudah ada Docker dan rilis GHCR), bukan tag `v0.4.0`.
- Perubahan skema di repo demo ini yang harus ikut ke repo baru: migration `20261107000000_shift_end.sql` (kolom `operator_session.end_reason`, `hm_logout_source`, `summary` jsonb, dan tipe alert `hm_missing`).
