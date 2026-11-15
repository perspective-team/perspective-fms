-- migrate:up
-- Rollup jejak hauler per jam (diisi worker tiap 5 menit untuk jam yang sudah tutup). Halaman jejak membaca jam
-- penuh dari sini dan cuma pinggir jendela dari telemetri mentah, jadi tidak sort ratusan ribu baris tiap request.
-- fleet_id = fleet unit saat titik kedua ruas (NULL = tanpa fleet). Sel grid sama dengan TRAIL_GRID (1e-4 derajat).
CREATE TABLE trail_hourly (
  hour_start timestamptz NOT NULL,
  fleet_id   text,
  x1         int NOT NULL,
  y1         int NOT NULL,
  x2         int NOT NULL,
  y2         int NOT NULL,
  n          int NOT NULL
);
CREATE UNIQUE INDEX trail_hourly_key ON trail_hourly (hour_start, fleet_id, x1, y1, x2, y2) NULLS NOT DISTINCT;

-- migrate:down
DROP TABLE trail_hourly;
