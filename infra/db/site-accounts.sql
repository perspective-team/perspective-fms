-- Menggabungkan akun dan menu role site yang baru diimpor ke core. Lanjutan transaksi site-import.sql, search_path
-- sudah <site>,public (-v same=<username ...> -v roles=<core|kosong> -v lama=<db lama> -v users=<isi users.json>).
SELECT set_config('fms.same', :'same', true), set_config('fms.roles', :'roles', true),
  set_config('fms.from', :'lama', true);
CREATE TEMP TABLE _demo ON COMMIT DROP AS
  SELECT u->>'username' AS id FROM jsonb_array_elements((:'users')::jsonb->'users') u WHERE u->>'password_env' IS NULL;
DO $$
DECLARE s text := current_setting('fms.site'); same text[] := string_to_array(current_setting('fms.same'), ' '); bad text; ids text;
BEGIN
  -- username yang sudah ada di core bisa saja orang lain, walau namanya sama: berhenti, orang yang memutuskan lewat SAME.
  -- Tanpa SAME cuma akun demo di dua sisi, dan developer di dua sisi yang status aktifnya sama (sudah membuka semua site)
  SELECT string_agg(format('%s (core: %s [%s], site: %s [%s])', u.id, a.full_name,
           coalesce(a.global_role, (SELECT string_agg(x.site_id || ' ' || x.role_id || CASE WHEN x.is_active THEN '' ELSE ' nonaktif' END,
             ', ' ORDER BY x.site_id) FROM core.account_site x WHERE x.account_id = a.id), 'tanpa site')
             || CASE WHEN a.is_active THEN '' ELSE ', akun nonaktif' END,
           u.full_name, u.role || CASE WHEN u.is_active THEN '' ELSE ' nonaktif' END), '; ' ORDER BY u.id),
         string_agg(u.id, ' ' ORDER BY u.id)
    INTO bad, ids FROM app_user u JOIN core.account a USING (id)
    WHERE u.id <> ALL (same) AND NOT (a.full_name = u.full_name AND (
      (u.role = 'developer' AND a.global_role IS NOT DISTINCT FROM 'developer' AND a.is_active = u.is_active)
      OR (u.role <> 'developer' AND a.is_demo AND u.id IN (SELECT id FROM _demo))));
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'username sama dengan akun di core: %. Ditulis di SAME berarti orang yang sama: password dari core yang '
      'dipakai, dan dia bisa login ke kedua site. Kalau salah satunya developer yang aktif, dia jadi developer di SEMUA site. '
      'Kalau memang orang yang sama, jalankan: make site-import SITE=% FROM=% SAME="%"%',
      bad, s, current_setting('fms.from'), concat_ws(' ', VARIADIC same || ids),
      CASE WHEN current_setting('fms.roles') = 'core' THEN ' ROLES=core' ELSE '' END;
  END IF;

  -- `role` di sini tabel lama site itu, belum punya central_admin: menu role itu di core tidak disentuh dan tidak dibandingkan.
  -- Database lama juga belum kenal menu `cutover` dan `p2h`: milik core dipertahankan dan tidak dihitung beda
  IF NOT EXISTS (SELECT 1 FROM core.account_site WHERE site_id <> s) THEN
    -- site pertama: menu yang sudah diatur di site itu jadi milik core
    DELETE FROM core.role_access WHERE role_id IN (SELECT id FROM role) AND access_key NOT IN ('cutover', 'p2h');
    INSERT INTO core.role_access SELECT role_id, access_key FROM role_access;
    UPDATE core.role c SET home_key = r.home_key FROM role r WHERE r.id = c.id;
    -- riwayat perubahannya ikut pindah: panel Hak akses membaca core. Dihapus dari log site, karena Log aktivitas
    -- menampilkan dua-duanya
    INSERT INTO core.audit_log (ts, actor, action, entity, entity_id, data)
      SELECT ts, actor, action, entity, entity_id, data FROM audit_log WHERE action = 'access_update' ORDER BY id;
    DELETE FROM audit_log WHERE action = 'access_update';
  ELSIF current_setting('fms.roles') <> 'core' THEN
    SELECT string_agg(d, '; ') INTO bad FROM (
      (SELECT 'cuma di site: ' || role_id || ' ' || access_key AS d FROM (SELECT role_id, access_key FROM role_access
        EXCEPT SELECT role_id, access_key FROM core.role_access) x)
      UNION ALL (SELECT 'cuma di core: ' || role_id || ' ' || access_key FROM (SELECT role_id, access_key FROM core.role_access
        WHERE role_id IN (SELECT id FROM role) AND access_key NOT IN ('cutover', 'p2h') EXCEPT SELECT role_id, access_key FROM role_access) y)
      UNION ALL (SELECT 'halaman awal ' || r.id || ': core ' || c.home_key || ', site ' || r.home_key
        FROM role r JOIN core.role c USING (id) WHERE r.home_key <> c.home_key)) q;
    IF bad IS NOT NULL THEN RAISE EXCEPTION 'menu per role beda: %. ROLES=core: site ini ikut menu yang sudah ada di core', bad; END IF;
  END IF;

  -- password, nama, dan status akun yang sudah ada di core tidak ditimpa. Developer yang nonaktif di site ini tidak
  -- menjadikan akun yang sudah ada developer (EXCLUDED.is_active cuma bisa false untuk developer)
  INSERT INTO core.account (id, full_name, title, password_hash, is_active, global_role, is_demo, created_at)
    SELECT id, full_name, title, password_hash, role <> 'developer' OR is_active, CASE WHEN role = 'developer' THEN role END,
           role <> 'developer' AND id IN (SELECT id FROM _demo), created_at FROM app_user
    ON CONFLICT (id) DO UPDATE SET
      global_role = CASE WHEN EXCLUDED.is_active THEN coalesce(EXCLUDED.global_role, core.account.global_role) ELSE core.account.global_role END,
      is_demo = core.account.is_demo AND (EXCLUDED.global_role IS NULL OR NOT EXCLUDED.is_active);
  -- akun yang tidak jadi developer tadi tetap butuh baris di site ini, supaya namanya muncul di riwayat. Barisnya
  -- nonaktif, role-nya yang menunya paling sedikit karena `developer` tidak boleh di account_site
  INSERT INTO core.account_site (account_id, site_id, role_id, is_active)
    SELECT u.id, s, CASE WHEN u.role = 'developer' THEN 'maintenance' ELSE u.role END, u.is_active
    FROM app_user u JOIN core.account a USING (id) WHERE u.role <> 'developer' OR a.global_role IS NULL
    ON CONFLICT (account_id, site_id) DO UPDATE SET role_id = EXCLUDED.role_id, is_active = EXCLUDED.is_active;
  -- tanda bahwa database lama ini sudah tersalin, dibaca `site-db.sh cek-reset` sebelum volume dihapus
  EXECUTE format('COMMENT ON SCHEMA %I IS %L', s, 'impor dari ' || current_setting('fms.from'));
END $$;
