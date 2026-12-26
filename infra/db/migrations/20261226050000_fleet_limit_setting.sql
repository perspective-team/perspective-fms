-- migrate:up
-- Batas hauler per fleet diatur developer dari Pengaturan > Umum. key 'fleet_limit' = {"maxTrucks": 60}
ALTER TABLE site_setting DROP CONSTRAINT site_setting_key_check;
ALTER TABLE site_setting ADD CONSTRAINT site_setting_key_check
  CHECK (key IN ('rules', 'targets', 'site_profile', 'fleet_limit'));

-- migrate:down
-- aplikasi lama selalu memakai 60, jadi barisnya dibuang
DELETE FROM site_setting WHERE key = 'fleet_limit';
ALTER TABLE site_setting DROP CONSTRAINT site_setting_key_check;
ALTER TABLE site_setting ADD CONSTRAINT site_setting_key_check CHECK (key IN ('rules', 'targets', 'site_profile'));
