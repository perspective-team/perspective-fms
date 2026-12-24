-- Menggabungkan akun dan menu role site yang baru diimpor ke core. Lanjutan transaksi site-import.sql, search_path
-- sudah <site>,public (-v same=<username ...> -v roles=<core|kosong> -v users=<isi users.json>).
SELECT set_config('fms.same', :'same', true), set_config('fms.roles', :'roles', true);
CREATE TEMP TABLE _demo ON COMMIT DROP AS
  SELECT u->>'username' AS id FROM jsonb_array_elements((:'users')::jsonb->'users') u WHERE u->>'password_env' IS NULL;
DO $$
DECLARE s text := current_setting('fms.site'); same text[] := string_to_array(current_setting('fms.same'), ' '); bad text;
BEGIN
  SELECT string_agg(format('%s (core: %s [%s], site: %s [%s])', u.id, a.full_name, coalesce(a.global_role, 'per site'),
                           u.full_name, u.role), '; ')
    INTO bad FROM app_user u JOIN core.account a USING (id)
    WHERE (a.full_name <> u.full_name OR (a.global_role IS NOT DISTINCT FROM 'developer') <> (u.role = 'developer'))
      AND u.id <> ALL (same);
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'username sama, nama atau peran developer beda: %. Orang yang sama: SAME="<username>" '
    '(nama dan password di core yang dipakai, dan kalau salah satunya developer, dia jadi developer di SEMUA site)', bad; END IF;

  -- `role` di sini tabel lama site itu, belum punya admin_pusat: menu role itu di core tidak disentuh dan tidak dibandingkan
  IF NOT EXISTS (SELECT 1 FROM core.account_site WHERE site_id <> s) THEN
    -- site pertama: menu yang sudah diatur di site itu jadi milik core
    DELETE FROM core.role_access WHERE role_id IN (SELECT id FROM role);
    INSERT INTO core.role_access SELECT role_id, access_key FROM role_access;
    UPDATE core.role c SET home_key = r.home_key FROM role r WHERE r.id = c.id;
  ELSIF current_setting('fms.roles') <> 'core' THEN
    SELECT string_agg(d, '; ') INTO bad FROM (
      (SELECT 'cuma di site: ' || role_id || ' ' || access_key AS d FROM (SELECT role_id, access_key FROM role_access
        EXCEPT SELECT role_id, access_key FROM core.role_access) x)
      UNION ALL (SELECT 'cuma di core: ' || role_id || ' ' || access_key FROM (SELECT role_id, access_key FROM core.role_access
        WHERE role_id IN (SELECT id FROM role) EXCEPT SELECT role_id, access_key FROM role_access) y)
      UNION ALL (SELECT 'halaman awal ' || r.id || ': core ' || c.home_key || ', site ' || r.home_key
        FROM role r JOIN core.role c USING (id) WHERE r.home_key <> c.home_key)) q;
    IF bad IS NOT NULL THEN RAISE EXCEPTION 'menu per role beda: %. ROLES=core: site ini ikut menu yang sudah ada di core', bad; END IF;
  END IF;

  -- password, nama, dan status akun yang sudah ada di core tidak ditimpa
  INSERT INTO core.account (id, full_name, title, password_hash, is_active, global_role, is_demo, created_at)
    SELECT id, full_name, title, password_hash, role <> 'developer' OR is_active, CASE WHEN role = 'developer' THEN role END,
           role <> 'developer' AND id IN (SELECT id FROM _demo), created_at FROM app_user
    ON CONFLICT (id) DO UPDATE SET global_role = coalesce(EXCLUDED.global_role, core.account.global_role),
      is_demo = core.account.is_demo AND EXCLUDED.global_role IS NULL;
  INSERT INTO core.account_site (account_id, site_id, role_id, is_active)
    SELECT id, s, role, is_active FROM app_user WHERE role <> 'developer'
    ON CONFLICT (account_id, site_id) DO UPDATE SET role_id = EXCLUDED.role_id, is_active = EXCLUDED.is_active;
END $$;
