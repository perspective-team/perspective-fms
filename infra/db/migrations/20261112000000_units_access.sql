-- migrate:up
-- Kunci akses `units` (menu Unit) untuk semua role yang punya `live`.
-- Developer full_access, jadi tidak punya baris. Isi harus sama dengan users.json > role_access.
-- access-defaults:start
INSERT INTO role_access (role_id, access_key) VALUES
  ('dispatcher', 'units'),
  ('safety', 'units'),
  ('manager', 'units'),
  ('maintenance', 'units'),
  ('admin', 'units')
ON CONFLICT DO NOTHING;
-- access-defaults:end

-- migrate:down
UPDATE role SET home_key = 'live' WHERE home_key = 'units';
DELETE FROM role_access WHERE access_key = 'units';
