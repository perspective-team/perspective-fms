-- migrate:up
-- Ringkasan unit_state_log per hari produksi (06.00 WITA sampai 06.00 besok), hanya hari yang sudah tutup.
-- Laporan 7/30 hari membaca tabel ini + interval mentah hari berjalan, jadi tidak scan seluruh log tiap request.
-- Diisi worker (refreshStateDaily di packages/db) dan seed. Boleh dikosongkan kapan saja, nanti diisi ulang.
CREATE TABLE unit_state_daily (
  day_start   timestamptz NOT NULL,                          -- awal hari produksi (UTC)
  unit_id     text NOT NULL REFERENCES unit(id),
  status      text NOT NULL,
  reason_code text,
  operator_id text,
  seconds     double precision NOT NULL
);
CREATE UNIQUE INDEX unit_state_daily_key ON unit_state_daily (day_start, unit_id, status, reason_code, operator_id) NULLS NOT DISTINCT;

-- interval yang masih berjalan atau berakhir setelah titik tertentu (KPI shift, bagian hari berjalan di laporan)
CREATE INDEX unit_state_log_ended_idx ON unit_state_log (ended_at);

-- migrate:down
DROP INDEX IF EXISTS unit_state_log_ended_idx;
DROP TABLE IF EXISTS unit_state_daily;
