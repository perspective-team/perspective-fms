-- migrate:up
-- Menu Approval P2H. Bawaan cuma admin: role yang menyetujui dibuat dari menu Hak akses.
-- access-defaults:start
INSERT INTO role_access (role_id, access_key) VALUES
  ('admin', 'p2h'),
  ('central_admin', 'p2h');
-- access-defaults:end

-- migrate:down
UPDATE core.role SET home_key = 'live' WHERE home_key = 'p2h';
DELETE FROM core.role_access WHERE access_key = 'p2h';
