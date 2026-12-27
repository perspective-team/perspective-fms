-- migrate:up
-- Role buatan sendiri memakai role dasar yang dikenal pengirim alert, dan nama role tidak boleh kembar.
-- Role bawaan berdasar dirinya sendiri, kecuali Admin pusat yang berdasar admin.
ALTER TABLE core.role ADD CONSTRAINT role_base_role_check CHECK (
  (is_builtin AND base_role = CASE id WHEN 'admin_pusat' THEN 'admin' ELSE id END)
  OR (NOT is_builtin AND base_role IN ('dispatcher', 'safety', 'manager', 'maintenance')));
CREATE UNIQUE INDEX role_name_key ON core.role (lower(name));

-- migrate:down
DROP INDEX core.role_name_key;
ALTER TABLE core.role DROP CONSTRAINT role_base_role_check;
