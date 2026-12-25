-- migrate:up
-- Menu Cutover shift: koreksi data shift lalu menutupnya. Buka lagi shift yang ditutup dicek di web (role admin).
-- access-defaults:start
INSERT INTO role_access (role_id, access_key) VALUES
  ('dispatcher', 'cutover'),
  ('admin', 'cutover'),
  ('central_admin', 'cutover');
-- access-defaults:end

-- migrate:down
DELETE FROM core.role_access WHERE access_key = 'cutover';
