-- migrate:up
-- Profil site nikel WBN (docs/superpowers/plans/2026-12-01-nickel-wbn-seed.md, Fase 3).
-- 1. Kelas unit baru. Cuma equipment_model.class yang punya CHECK (unit.class tidak), daftar = UNIT_CLASSES
--    di packages/shared/src/domain-enums.ts. support = service/tyre/crane/lowboy/forklift/pompa/kompresor dst.
--    DTH 30T tetap dump_truck.
-- 2. Sesi operator dari histori impor (HM login/logout asli dari Excel klien): source 'import'.
-- 3. cycle.meta: asal data ritase impor {block, category: EXPIT|INPIT, remarks, ton_raw}. Null = ritase live.
-- 4. refuel_event.location_name: lokasi isi BBM dari data impor (JL 09, FS, ...) karena tidak ada koordinat.
-- 5. site_setting key 'site_profile' = {id: 'bka' | 'wbn'}. Tidak ada baris = 'bka' (sama seperti key lain).
-- breakdown.source sudah boleh 'backfill', jadi tidak berubah.
ALTER TABLE equipment_model DROP CONSTRAINT equipment_model_class_check;
ALTER TABLE equipment_model ADD CONSTRAINT equipment_model_class_check
  CHECK (class IN ('dump_truck', 'excavator', 'dozer', 'grader', 'water_truck', 'fuel_truck', 'light_vehicle',
                   'adt', 'wheel_loader', 'compactor', 'tower_light', 'genset', 'manhaul', 'support'));

ALTER TABLE operator_session DROP CONSTRAINT operator_session_source_check;
ALTER TABLE operator_session ADD CONSTRAINT operator_session_source_check
  CHECK (source IN ('tablet', 'sim', 'import'));

ALTER TABLE cycle ADD COLUMN meta jsonb;

ALTER TABLE refuel_event ADD COLUMN location_name text;

ALTER TABLE site_setting DROP CONSTRAINT site_setting_key_check;
ALTER TABLE site_setting ADD CONSTRAINT site_setting_key_check
  CHECK (key IN ('rules', 'targets', 'display', 'site_profile'));

-- migrate:down
DELETE FROM site_setting WHERE key = 'site_profile';
ALTER TABLE site_setting DROP CONSTRAINT site_setting_key_check;
ALTER TABLE site_setting ADD CONSTRAINT site_setting_key_check CHECK (key IN ('rules', 'targets', 'display'));

ALTER TABLE refuel_event DROP COLUMN location_name;

ALTER TABLE cycle DROP COLUMN meta;

DELETE FROM operator_session WHERE source = 'import';
ALTER TABLE operator_session DROP CONSTRAINT operator_session_source_check;
ALTER TABLE operator_session ADD CONSTRAINT operator_session_source_check CHECK (source IN ('tablet', 'sim'));

-- gagal kalau masih ada model kelas nikel: seed ulang profil bka dulu (make reset)
ALTER TABLE equipment_model DROP CONSTRAINT equipment_model_class_check;
ALTER TABLE equipment_model ADD CONSTRAINT equipment_model_class_check
  CHECK (class IN ('dump_truck', 'excavator', 'dozer', 'grader', 'water_truck', 'fuel_truck', 'light_vehicle'));
