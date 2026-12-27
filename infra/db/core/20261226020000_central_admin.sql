-- migrate:up
-- Id role admin_pusat jadi central_admin, sama dengan id role lain yang berbahasa Inggris. Nama tampilannya tetap.
ALTER TABLE core.role DROP CONSTRAINT role_base_role_check;
ALTER TABLE core.account DROP CONSTRAINT account_global_role_check;
ALTER TABLE core.account_site DROP CONSTRAINT account_site_role_id_check;

-- role_access merujuk role(id) tanpa ON UPDATE, jadi barisnya disalin. Nama lama dilepas dulu karena harus unik.
-- access-defaults:start
UPDATE role SET name = 'admin_pusat (lama)' WHERE id = 'admin_pusat';
INSERT INTO role (id, name, description, sort, full_access, home_key, base_role, is_builtin, updated_at, updated_by)
  SELECT 'central_admin', 'Admin pusat', description, sort, full_access, home_key, base_role, is_builtin, updated_at, updated_by
  FROM role WHERE id = 'admin_pusat';
INSERT INTO role_access (role_id, access_key)
  SELECT 'central_admin', access_key FROM role_access WHERE role_id = 'admin_pusat';
DELETE FROM role_access WHERE role_id = 'admin_pusat';
DELETE FROM role WHERE id = 'admin_pusat';
-- access-defaults:end

UPDATE core.account SET global_role = 'central_admin' WHERE global_role = 'admin_pusat';

ALTER TABLE core.role ADD CONSTRAINT role_base_role_check CHECK (
  (is_builtin AND base_role = CASE id WHEN 'central_admin' THEN 'admin' ELSE id END)
  OR (NOT is_builtin AND base_role IN ('dispatcher', 'safety', 'manager', 'maintenance')));
ALTER TABLE core.account ADD CONSTRAINT account_global_role_check
  CHECK (global_role IN ('developer', 'central_admin'));
ALTER TABLE core.account_site ADD CONSTRAINT account_site_role_id_check
  CHECK (role_id NOT IN ('developer', 'central_admin'));

-- migrate:down
ALTER TABLE core.role DROP CONSTRAINT role_base_role_check;
ALTER TABLE core.account DROP CONSTRAINT account_global_role_check;
ALTER TABLE core.account_site DROP CONSTRAINT account_site_role_id_check;
UPDATE core.role SET name = 'central_admin (lama)' WHERE id = 'central_admin';
INSERT INTO core.role (id, name, description, sort, full_access, home_key, base_role, is_builtin, updated_at, updated_by)
  SELECT 'admin_pusat', 'Admin pusat', description, sort, full_access, home_key, base_role, is_builtin, updated_at, updated_by
  FROM core.role WHERE id = 'central_admin';
INSERT INTO core.role_access (role_id, access_key)
  SELECT 'admin_pusat', access_key FROM core.role_access WHERE role_id = 'central_admin';
DELETE FROM core.role WHERE id = 'central_admin';
UPDATE core.account SET global_role = 'admin_pusat' WHERE global_role = 'central_admin';
ALTER TABLE core.role ADD CONSTRAINT role_base_role_check CHECK (
  (is_builtin AND base_role = CASE id WHEN 'admin_pusat' THEN 'admin' ELSE id END)
  OR (NOT is_builtin AND base_role IN ('dispatcher', 'safety', 'manager', 'maintenance')));
ALTER TABLE core.account ADD CONSTRAINT account_global_role_check
  CHECK (global_role IN ('developer', 'admin_pusat'));
ALTER TABLE core.account_site ADD CONSTRAINT account_site_role_id_check
  CHECK (role_id NOT IN ('developer', 'admin_pusat'));
