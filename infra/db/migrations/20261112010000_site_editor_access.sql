-- migrate:up
-- Kunci akses `site_editor` (menu Site Editor) untuk role yang sudah punya `geofences` dan boleh mengedit.
-- Developer full_access, jadi tidak punya baris. Isi harus sama dengan users.json > role_access.
-- access-defaults:start
INSERT INTO role_access (role_id, access_key) VALUES
  ('dispatcher', 'site_editor'),
  ('admin', 'site_editor')
ON CONFLICT DO NOTHING;
-- access-defaults:end

-- Role yang diatur lewat menu Hak akses dan sudah punya `geofences` tetap boleh mengedit.
INSERT INTO role_access (role_id, access_key)
SELECT role_id, 'site_editor' FROM role_access WHERE access_key = 'geofences'
ON CONFLICT DO NOTHING;

-- migrate:down
UPDATE role SET home_key = 'geofences' WHERE home_key = 'site_editor';
DELETE FROM role_access WHERE access_key = 'site_editor';
