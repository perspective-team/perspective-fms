-- migrate:up
-- Role dan hak akses per menu pindah dari data/master/users.json ke database supaya developer bisa
-- mengubahnya dari menu Hak akses tanpa restart. Katalog kunci: packages/shared/src/access.ts.
-- Isi default harus sama dengan users.json > role_access (dites di packages/db/src/repo/access.test.ts).
-- Developer full_access (semua kunci, termasuk yang ditambah nanti), jadi tidak punya baris role_access.
CREATE TABLE role (
  id          text PRIMARY KEY,
  name        text NOT NULL,
  description text,
  sort        smallint NOT NULL,
  full_access boolean NOT NULL DEFAULT false,
  home_key    text NOT NULL,
  updated_at  timestamptz,
  updated_by  text REFERENCES app_user(id)
);

CREATE TABLE role_access (
  role_id    text REFERENCES role(id) ON DELETE CASCADE,
  access_key text NOT NULL,
  PRIMARY KEY (role_id, access_key)
);

-- access-defaults:start
INSERT INTO role (id, name, sort, full_access, home_key) VALUES
  ('dispatcher', 'Dispatcher', 1, false, 'live'),
  ('safety', 'Safety', 2, false, 'live'),
  ('manager', 'Manajemen', 3, false, 'overview'),
  ('maintenance', 'Maintenance', 4, false, 'maintenance'),
  ('admin', 'Admin', 5, false, 'live'),
  ('developer', 'Developer', 6, true, 'live');

INSERT INTO role_access (role_id, access_key) VALUES
  ('dispatcher', 'live'),
  ('dispatcher', 'overview'),
  ('dispatcher', 'alerts'),
  ('dispatcher', 'cameras'),
  ('dispatcher', 'dispatch'),
  ('dispatcher', 'chat'),
  ('dispatcher', 'geofences'),
  ('dispatcher', 'maintenance'),
  ('dispatcher', 'production'),
  ('dispatcher', 'fuel'),
  ('dispatcher', 'safety'),
  ('dispatcher', 'playback'),
  ('dispatcher', 'reports'),
  ('dispatcher', 'master'),
  ('safety', 'live'),
  ('safety', 'alerts'),
  ('safety', 'cameras'),
  ('safety', 'chat'),
  ('safety', 'safety'),
  ('safety', 'playback'),
  ('safety', 'reports'),
  ('manager', 'live'),
  ('manager', 'overview'),
  ('manager', 'maintenance'),
  ('manager', 'production'),
  ('manager', 'fuel'),
  ('manager', 'safety'),
  ('manager', 'reports'),
  ('manager', 'master'),
  ('maintenance', 'live'),
  ('maintenance', 'alerts'),
  ('maintenance', 'maintenance'),
  ('maintenance', 'fuel'),
  ('maintenance', 'reports'),
  ('maintenance', 'master'),
  ('admin', 'live'),
  ('admin', 'overview'),
  ('admin', 'alerts'),
  ('admin', 'cameras'),
  ('admin', 'dispatch'),
  ('admin', 'chat'),
  ('admin', 'geofences'),
  ('admin', 'maintenance'),
  ('admin', 'production'),
  ('admin', 'fuel'),
  ('admin', 'safety'),
  ('admin', 'playback'),
  ('admin', 'reports'),
  ('admin', 'master'),
  ('admin', 'settings');
-- access-defaults:end

ALTER TABLE app_user DROP CONSTRAINT app_user_role_check;
ALTER TABLE app_user ADD CONSTRAINT app_user_role_fkey FOREIGN KEY (role) REFERENCES role(id);

-- migrate:down
UPDATE app_user SET role = 'admin' WHERE role = 'developer';
ALTER TABLE app_user DROP CONSTRAINT app_user_role_fkey;
ALTER TABLE app_user ADD CONSTRAINT app_user_role_check
  CHECK (role IN ('dispatcher','safety','manager','maintenance','admin'));
DROP TABLE role_access;
DROP TABLE role;
