-- migrate:up
-- Kunci akses `attendance` (menu Kehadiran) untuk dispatcher, safety, manager, admin.
-- Developer full_access, jadi tidak punya baris. Isi harus sama dengan users.json > role_access.
-- access-defaults:start
INSERT INTO role_access (role_id, access_key) VALUES
  ('dispatcher', 'attendance'),
  ('safety', 'attendance'),
  ('manager', 'attendance'),
  ('admin', 'attendance')
ON CONFLICT DO NOTHING;
-- access-defaults:end

-- migrate:down
UPDATE role SET home_key = 'live' WHERE home_key = 'attendance';
DELETE FROM role_access WHERE access_key = 'attendance';
