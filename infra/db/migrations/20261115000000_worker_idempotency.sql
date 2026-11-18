-- migrate:up
-- Audit #5: replay batch worker setelah crash (state + ACK belum tersimpan) tidak boleh menulis baris kembar.
-- Kunci alami per tabel turunan; worker menulis dengan ON CONFLICT. Baris kembar lama dibuang dulu (yang id-nya
-- paling kecil disimpan). unit_state_log: baris 0 detik sisa bug #1 dan transisi di detik yang sama ikut dibuang.
DELETE FROM unit_state_log a USING unit_state_log b
 WHERE a.unit_id = b.unit_id AND a.started_at = b.started_at AND a.id < b.id;
DELETE FROM cycle a USING cycle b
 WHERE a.unit_id = b.unit_id AND a.dump_end_at = b.dump_end_at AND a.id > b.id;
DELETE FROM geofence_event a USING geofence_event b
 WHERE a.unit_id = b.unit_id AND a.geofence_id = b.geofence_id AND a.entered_at = b.entered_at AND a.id > b.id;
DELETE FROM overspeed_event a USING overspeed_event b
 WHERE a.unit_id = b.unit_id AND a.started_at = b.started_at AND a.id > b.id;
DELETE FROM refuel_event a USING refuel_event b
 WHERE a.unit_id = b.unit_id AND a.ts = b.ts AND a.id > b.id;

CREATE UNIQUE INDEX unit_state_log_unit_start_key ON unit_state_log (unit_id, started_at);
CREATE UNIQUE INDEX cycle_unit_dump_end_key ON cycle (unit_id, dump_end_at);
CREATE UNIQUE INDEX geofence_event_unit_gf_enter_key ON geofence_event (unit_id, geofence_id, entered_at);
CREATE UNIQUE INDEX overspeed_event_unit_start_key ON overspeed_event (unit_id, started_at);
CREATE UNIQUE INDEX refuel_event_unit_ts_key ON refuel_event (unit_id, ts);

-- migrate:down
DROP INDEX unit_state_log_unit_start_key;
DROP INDEX cycle_unit_dump_end_key;
DROP INDEX geofence_event_unit_gf_enter_key;
DROP INDEX overspeed_event_unit_start_key;
DROP INDEX refuel_event_unit_ts_key;
