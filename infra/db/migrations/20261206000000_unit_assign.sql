-- migrate:up
-- Penugasan unit (Assign di detail unit): titik buang khusus per truk selama assignment fleet ini berlaku.
-- NULL = ikut titik buang fleet. Assignment baru (pindah fleet) otomatis kembali NULL.
ALTER TABLE fleet_assignment ADD COLUMN dump_geofence_id text REFERENCES geofence(id);

-- Jenis perintah baru: next_dump/next_load (berlaku di muat/buang berikutnya), load_now/dump_now (langsung).
ALTER TABLE dispatch_order DROP CONSTRAINT dispatch_order_kind_check;
ALTER TABLE dispatch_order ADD CONSTRAINT dispatch_order_kind_check
  CHECK (kind IN ('assign_fleet','go_to','follow_route','standby','resume','go_to_workshop','refuel',
                  'next_dump','next_load','load_now','dump_now'));

-- migrate:down
DELETE FROM dispatch_order WHERE kind IN ('next_dump','next_load','load_now','dump_now');
ALTER TABLE dispatch_order DROP CONSTRAINT dispatch_order_kind_check;
ALTER TABLE dispatch_order ADD CONSTRAINT dispatch_order_kind_check
  CHECK (kind IN ('assign_fleet','go_to','follow_route','standby','resume','go_to_workshop','refuel'));
ALTER TABLE fleet_assignment DROP COLUMN dump_geofence_id;
