-- migrate:up
-- Setting fleet: jejak pembuat, nama unik, satu excavator/area muat per fleet aktif, tautan pengganti breakdown.
ALTER TABLE fleet
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS created_by text REFERENCES app_user(id),
  ADD COLUMN IF NOT EXISTS updated_by text REFERENCES app_user(id);
CREATE UNIQUE INDEX fleet_name_key ON fleet (lower(btrim(name)));
CREATE UNIQUE INDEX fleet_active_loader_key ON fleet (loader_unit_id) WHERE is_active;
CREATE UNIQUE INDEX fleet_active_load_area_key ON fleet (load_geofence_id)
  WHERE is_active AND load_geofence_id IS NOT NULL;
ALTER TABLE fleet_assignment ADD COLUMN breakdown_id bigint REFERENCES breakdown(id);
CREATE INDEX fleet_assignment_breakdown_idx ON fleet_assignment (breakdown_id) WHERE breakdown_id IS NOT NULL;

-- migrate:down
DROP INDEX IF EXISTS fleet_assignment_breakdown_idx;
ALTER TABLE fleet_assignment DROP COLUMN IF EXISTS breakdown_id;
DROP INDEX IF EXISTS fleet_active_load_area_key;
DROP INDEX IF EXISTS fleet_active_loader_key;
DROP INDEX IF EXISTS fleet_name_key;
-- updated_by milik migration assignment_ack, dibiarkan
ALTER TABLE fleet DROP COLUMN IF EXISTS created_by, DROP COLUMN IF EXISTS created_at;
