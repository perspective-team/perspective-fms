-- migrate:up
-- Schema core: daftar site, akun, role, dan log yang berlaku untuk semua site.
-- Dijalankan `scripts/site-db.sh migrate` sebagai superuser dengan search_path core,public.
-- Data per site tetap di infra/db/migrations/, view ke core dibuat infra/db/site-link.sql.
CREATE TABLE core.site (
  id         text PRIMARY KEY CHECK (id ~ '^[a-z][a-z0-9]{1,15}$'),
  name       text NOT NULL,
  redis_db   smallint NOT NULL UNIQUE CHECK (redis_db BETWEEN 1 AND 15),
  sort       smallint NOT NULL,
  is_active  boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE core.account (
  id                   text PRIMARY KEY,                   -- username
  full_name            text NOT NULL,
  title                text,
  password_hash        text NOT NULL,
  is_active            boolean NOT NULL DEFAULT true,
  global_role          text CHECK (global_role IN ('developer', 'admin_pusat')),  -- terisi = membuka semua site
  is_demo              boolean NOT NULL DEFAULT false,
  must_change_password boolean NOT NULL DEFAULT false,
  created_at           timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT (is_demo AND global_role IS NOT NULL))
);

CREATE TABLE core.role (
  id          text PRIMARY KEY,
  name        text NOT NULL,
  description text,
  sort        smallint NOT NULL,
  full_access boolean NOT NULL DEFAULT false,
  home_key    text NOT NULL,
  base_role   text NOT NULL,
  is_builtin  boolean NOT NULL DEFAULT false,
  updated_at  timestamptz,
  updated_by  text REFERENCES core.account(id)
);

CREATE TABLE core.role_access (
  role_id    text REFERENCES core.role(id) ON DELETE CASCADE,
  access_key text NOT NULL,
  PRIMARY KEY (role_id, access_key)
);

CREATE TABLE core.account_site (
  account_id text REFERENCES core.account(id),
  site_id    text REFERENCES core.site(id),
  role_id    text NOT NULL REFERENCES core.role(id) ON DELETE RESTRICT
             CHECK (role_id NOT IN ('developer', 'admin_pusat')),
  is_active  boolean NOT NULL DEFAULT true,
  PRIMARY KEY (account_id, site_id)
);
CREATE INDEX account_site_site_idx ON core.account_site (site_id);

CREATE TABLE core.app_setting (
  id                  boolean PRIMARY KEY DEFAULT true CHECK (id),  -- satu baris saja
  quick_login_enabled boolean NOT NULL DEFAULT false,
  updated_by          text,
  updated_at          timestamptz
);
INSERT INTO core.app_setting DEFAULT VALUES;

CREATE TABLE core.audit_log (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ts        timestamptz NOT NULL DEFAULT now(),
  site_id   text,                                          -- null = berlaku untuk semua site
  actor     text,
  action    text NOT NULL,
  entity    text,
  entity_id text,
  data      jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX audit_log_ts_idx ON core.audit_log (ts DESC);
CREATE INDEX audit_log_action_idx ON core.audit_log (action, id DESC);

-- Isi harus sama dengan users.json > role_access. Nama tabel tanpa `core.`: tes menutupinya dengan tabel temp.
-- access-defaults:start
INSERT INTO role (id, name, sort, full_access, home_key, base_role, is_builtin) VALUES
  ('dispatcher', 'Dispatcher', 1, false, 'live', 'dispatcher', true),
  ('safety', 'Safety', 2, false, 'live', 'safety', true),
  ('manager', 'Manajemen', 3, false, 'overview', 'manager', true),
  ('maintenance', 'Maintenance', 4, false, 'maintenance', 'maintenance', true),
  ('admin', 'Admin', 5, false, 'live', 'admin', true),
  ('admin_pusat', 'Admin pusat', 6, false, 'live', 'admin', true),
  ('developer', 'Developer', 7, true, 'live', 'developer', true);

INSERT INTO role_access (role_id, access_key) VALUES
  ('dispatcher', 'live'),
  ('dispatcher', 'units'),
  ('dispatcher', 'overview'),
  ('dispatcher', 'alerts'),
  ('dispatcher', 'attendance'),
  ('dispatcher', 'operators'),
  ('dispatcher', 'cameras'),
  ('dispatcher', 'dispatch'),
  ('dispatcher', 'chat'),
  ('dispatcher', 'geofences'),
  ('dispatcher', 'site_editor'),
  ('dispatcher', 'maintenance'),
  ('dispatcher', 'production'),
  ('dispatcher', 'fuel'),
  ('dispatcher', 'safety'),
  ('dispatcher', 'playback'),
  ('dispatcher', 'reports'),
  ('dispatcher', 'master'),
  ('safety', 'live'),
  ('safety', 'units'),
  ('safety', 'alerts'),
  ('safety', 'attendance'),
  ('safety', 'operators'),
  ('safety', 'cameras'),
  ('safety', 'chat'),
  ('safety', 'safety'),
  ('safety', 'playback'),
  ('safety', 'reports'),
  ('manager', 'live'),
  ('manager', 'units'),
  ('manager', 'overview'),
  ('manager', 'attendance'),
  ('manager', 'operators'),
  ('manager', 'maintenance'),
  ('manager', 'production'),
  ('manager', 'fuel'),
  ('manager', 'safety'),
  ('manager', 'reports'),
  ('manager', 'master'),
  ('maintenance', 'live'),
  ('maintenance', 'units'),
  ('maintenance', 'alerts'),
  ('maintenance', 'maintenance'),
  ('maintenance', 'fuel'),
  ('maintenance', 'reports'),
  ('maintenance', 'master'),
  ('admin', 'live'),
  ('admin', 'units'),
  ('admin', 'overview'),
  ('admin', 'alerts'),
  ('admin', 'attendance'),
  ('admin', 'operators'),
  ('admin', 'cameras'),
  ('admin', 'dispatch'),
  ('admin', 'chat'),
  ('admin', 'geofences'),
  ('admin', 'site_editor'),
  ('admin', 'maintenance'),
  ('admin', 'production'),
  ('admin', 'fuel'),
  ('admin', 'safety'),
  ('admin', 'playback'),
  ('admin', 'reports'),
  ('admin', 'master'),
  ('admin', 'settings'),
  ('admin', 'shifts'),
  ('admin', 'access'),
  ('admin_pusat', 'live'),
  ('admin_pusat', 'units'),
  ('admin_pusat', 'overview'),
  ('admin_pusat', 'alerts'),
  ('admin_pusat', 'attendance'),
  ('admin_pusat', 'operators'),
  ('admin_pusat', 'cameras'),
  ('admin_pusat', 'dispatch'),
  ('admin_pusat', 'chat'),
  ('admin_pusat', 'geofences'),
  ('admin_pusat', 'site_editor'),
  ('admin_pusat', 'maintenance'),
  ('admin_pusat', 'production'),
  ('admin_pusat', 'fuel'),
  ('admin_pusat', 'safety'),
  ('admin_pusat', 'playback'),
  ('admin_pusat', 'reports'),
  ('admin_pusat', 'master'),
  ('admin_pusat', 'settings'),
  ('admin_pusat', 'shifts'),
  ('admin_pusat', 'access');
-- access-defaults:end

-- Dipanggil worker tiap site, yang tidak punya izin ke core.audit_log
CREATE FUNCTION core.purge_auth_log() RETURNS bigint LANGUAGE sql SECURITY DEFINER SET search_path = core, pg_temp AS $$
  WITH d AS (DELETE FROM core.audit_log WHERE action IN ('login', 'logout', 'login_failed')
             AND ts < now() - interval '90 days' RETURNING 1) SELECT count(*) FROM d $$;
REVOKE ALL ON FUNCTION core.purge_auth_log() FROM PUBLIC;

GRANT USAGE ON SCHEMA core TO fms_core;
GRANT SELECT, INSERT, UPDATE, DELETE ON core.site, core.account, core.account_site, core.role, core.role_access, core.app_setting TO fms_core;
GRANT SELECT, INSERT ON core.audit_log TO fms_core;

-- migrate:down
-- tanpa CASCADE: gagal kalau masih ada site yang merujuk core
DROP FUNCTION core.purge_auth_log();
DROP TABLE core.audit_log, core.app_setting, core.account_site, core.role_access, core.role, core.account, core.site;
REVOKE USAGE ON SCHEMA core FROM fms_core;
