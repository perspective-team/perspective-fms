-- migrate:up
-- Fleet dikunci ke front loading (geofence muat), bukan unit excavator (MoM 5 Des poin 5, keputusan 7 Des:
-- exca tidak punya sensor). Kolom loader_unit_id dibiarkan untuk riwayat, tidak diisi lagi oleh fleet baru.
ALTER TABLE fleet ALTER COLUMN loader_unit_id DROP NOT NULL;
ALTER TABLE fleet ALTER COLUMN load_geofence_id SET NOT NULL;
DROP INDEX IF EXISTS fleet_active_loader_key;

-- migrate:down
CREATE UNIQUE INDEX IF NOT EXISTS fleet_active_loader_key ON fleet (loader_unit_id) WHERE is_active;
ALTER TABLE fleet ALTER COLUMN load_geofence_id DROP NOT NULL;
-- loader_unit_id tidak dikembalikan ke NOT NULL: fleet buatan sesudah migration ini tidak punya excavator
