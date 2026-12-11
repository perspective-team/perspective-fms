-- migrate:up
-- Rollup jejak per unit: tooltip jejak di Site Editor menyebut unit yang lewat, dan jendela jejak sampai 7 hari.
-- Isi lama (tanpa unit) dibuang; worker mengisi ulang jam yang telemetri mentahnya masih ada (TELEMETRY_RETENTION_DAYS).
TRUNCATE trail_hourly;
DROP INDEX trail_hourly_key;
ALTER TABLE trail_hourly ADD COLUMN unit_id text NOT NULL;
CREATE UNIQUE INDEX trail_hourly_key ON trail_hourly (hour_start, unit_id, fleet_id, x1, y1, x2, y2) NULLS NOT DISTINCT;

-- migrate:down
TRUNCATE trail_hourly;
DROP INDEX trail_hourly_key;
ALTER TABLE trail_hourly DROP COLUMN unit_id;
CREATE UNIQUE INDEX trail_hourly_key ON trail_hourly (hour_start, fleet_id, x1, y1, x2, y2) NULLS NOT DISTINCT;
