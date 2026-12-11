-- migrate:up
-- Jejak hauler sekarang ditempel ke road (packages/db/src/repo/trail.ts). Rollup lama belum ditempel, jadi dibuang;
-- worker mengisi ulang jam yang telemetri mentahnya masih ada (TELEMETRY_RETENTION_DAYS).
TRUNCATE trail_hourly;

-- migrate:down
-- Rollup yang sudah ditempel dibuang juga, worker mengisi ulang dengan rumus lama.
TRUNCATE trail_hourly;
