-- migrate:up
-- Admin boleh membuka Hak akses dan Jam shift (Abel 14 Nov; sebelumnya cuma Developer).
-- Developer full_access, jadi tidak punya baris. Isi harus sama dengan users.json > role_access.
-- access-defaults:start
INSERT INTO role_access (role_id, access_key) VALUES
  ('admin', 'shifts'),
  ('admin', 'access')
ON CONFLICT DO NOTHING;
-- access-defaults:end

-- migrate:down
UPDATE role SET home_key = 'live' WHERE id = 'admin' AND home_key IN ('shifts', 'access');
DELETE FROM role_access WHERE role_id = 'admin' AND access_key IN ('shifts', 'access');
