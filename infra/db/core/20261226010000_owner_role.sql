-- migrate:up
-- Owner: cuma melihat, satu baris account_site per site yang diberikan. Penolakan tulis ada di web (requireUser).
-- access-defaults:start
INSERT INTO role (id, name, sort, full_access, home_key, base_role, is_builtin) VALUES
  ('owner', 'Owner', 8, false, 'overview', 'owner', true);

INSERT INTO role_access (role_id, access_key) VALUES
  ('owner', 'live'),
  ('owner', 'units'),
  ('owner', 'overview'),
  ('owner', 'alerts'),
  ('owner', 'attendance'),
  ('owner', 'operators'),
  ('owner', 'cameras'),
  ('owner', 'geofences'),
  ('owner', 'maintenance'),
  ('owner', 'production'),
  ('owner', 'fuel'),
  ('owner', 'safety'),
  ('owner', 'playback'),
  ('owner', 'reports');
-- access-defaults:end

-- migrate:down
-- gagal kalau masih ada akun yang memakainya
DELETE FROM core.role WHERE id = 'owner';
