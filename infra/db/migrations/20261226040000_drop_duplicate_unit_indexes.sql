-- migrate:up
-- Kembaran index unik dari 20261115000000 (kolom sama, unit_id + waktu). Postgres membaca index unik itu dua arah,
-- jadi urutan DESC tetap terlayani; yang dibuang cuma beban tulis dan ruang.
DROP INDEX unit_state_log_unit_time_idx;
DROP INDEX cycle_unit_idx;
DROP INDEX refuel_event_unit_idx;

-- migrate:down
CREATE INDEX unit_state_log_unit_time_idx ON unit_state_log (unit_id, started_at DESC);
CREATE INDEX cycle_unit_idx ON cycle (unit_id, dump_end_at DESC);
CREATE INDEX refuel_event_unit_idx ON refuel_event (unit_id, ts DESC);
