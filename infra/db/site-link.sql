-- Menghubungkan satu schema site ke core. Dijalankan superuser sesudah migrasi site, dalam satu transaksi
-- (psql -1 -v site=<id>), aman diulang. FK ke akun dialihkan ke core.account, dan app_user, role, role_access
-- jadi view, ditambah view site_self (baris site ini di core.site). Bukan migrasi biasa karena view ke core harus dimiliki superuser, bukan akun site.
SET LOCAL lock_timeout = '10s';
\if :{?import}
\else
  \set import 0
\endif
SELECT set_config('fms.site', :'site', true), set_config('fms.import', :'import', true);
DO $$
DECLARE s text := current_setting('fms.site'); acc text := 'fms_site_' || s; r record; missing text;
BEGIN
  IF (SELECT relkind FROM pg_class WHERE oid = to_regclass(format('%I.app_user', s))) = 'r' THEN
    -- cuma wajar di site yang belum terdaftar. Sesudah itu berarti buatan akun site, dan membacanya sebagai
    -- superuser bisa menjalankan fungsinya (mis. lewat index), apa pun tipe kolomnya. Pengecualian: `-v import=1`,
    -- cuma dikirim transaksi impor, yang baru saja membuat tabel ini dari dump milik superuser
    IF current_setting('fms.import') <> '1' AND EXISTS (SELECT 1 FROM core.site WHERE id = s) THEN
      RAISE EXCEPTION '%.app_user berupa tabel padahal site sudah terdaftar, tabel ini tidak dibaca', s;
    END IF;
    -- tabel ini milik akun site: tipe id buatan sendiri bisa membawa fungsi yang ikut jalan sebagai superuser
    IF (SELECT atttypid FROM pg_attribute WHERE attrelid = to_regclass(format('%I.app_user', s)) AND attname = 'id')
       IS DISTINCT FROM 'pg_catalog.text'::regtype THEN
      RAISE EXCEPTION 'tipe kolom %.app_user.id bukan text, tabel ini tidak dibaca', s;
    END IF;
    EXECUTE format($q$SELECT string_agg(u.id, ', ') FROM %I.app_user u WHERE NOT EXISTS (
      SELECT 1 FROM core.account a LEFT JOIN core.account_site x ON x.account_id = a.id AND x.site_id = %L
      WHERE a.id = u.id AND (a.global_role IS NOT NULL OR x.account_id IS NOT NULL))$q$, s, s) INTO missing;
    IF missing IS NOT NULL THEN RAISE EXCEPTION 'akun belum ada di core untuk site %: %', s, missing; END IF;
    FOR r IN SELECT c.conname, c.conrelid::regclass AS tbl, a.attname, a.atttypid
             FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
             WHERE c.contype = 'f' AND c.confrelid = to_regclass(format('%I.app_user', s))
               AND c.conrelid <> to_regclass(format('%I.role', s))
    LOOP
      IF r.atttypid <> 'pg_catalog.text'::regtype THEN
        RAISE EXCEPTION 'tipe kolom %.% bukan text, FK tidak dialihkan ke core', r.tbl, r.attname;
      END IF;
      EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I, ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES core.account(id)',
                     r.tbl, r.conname, r.conname, r.attname);
    END LOOP;
    -- tanpa CASCADE: kalau masih ada yang merujuk, gagal dan batal semua
    EXECUTE format('DROP TABLE %1$I.role_access, %1$I.role, %1$I.app_user', s);
  END IF;
  -- security_barrier: tanpa ini fungsi buatan akun site bisa jalan sebelum WHERE dan melihat akun site lain.
  -- Harus di CREATE, karena CREATE OR REPLACE tanpa opsi ini menghapusnya
  EXECUTE format($q$CREATE OR REPLACE VIEW %I.app_user WITH (security_barrier) AS
    SELECT a.id, a.full_name, a.title, coalesce(a.global_role, x.role_id) AS role,
           a.is_active AND (a.global_role IS NOT NULL OR x.is_active) AS is_active, a.created_at
    FROM core.account a LEFT JOIN core.account_site x ON x.account_id = a.id AND x.site_id = %L
    WHERE a.global_role IS NOT NULL OR x.account_id IS NOT NULL$q$, s, s);
  EXECUTE format('CREATE OR REPLACE VIEW %I.role AS SELECT id, name, description, sort, full_access, home_key, updated_at, updated_by FROM core.role', s);
  EXECUTE format('CREATE OR REPLACE VIEW %I.role_access AS SELECT role_id, access_key FROM core.role_access', s);
  -- dibaca worker, simulator, mapconv, dan seed saat start: nomor Redis di .env harus milik site ini
  EXECUTE format($q$CREATE OR REPLACE VIEW %I.site_self WITH (security_barrier) AS
    SELECT id, redis_db FROM core.site WHERE id = %L$q$, s, s);
  EXECUTE format('GRANT SELECT ON %1$I.app_user, %1$I.role, %1$I.role_access, %1$I.site_self TO %2$I', s, acc);
  EXECUTE format('GRANT USAGE ON SCHEMA core TO %I', acc);
  -- akun site tidak boleh membuat FK sendiri ke core: pemeriksaannya jalan sebagai superuser, termasuk cast buatan
  -- akun itu. REVOKE membersihkan izin dari versi lama. FK yang sudah ada tetap jalan tanpa izin ini
  EXECUTE format('REVOKE REFERENCES (id) ON core.account FROM %I', acc);
  EXECUTE format('GRANT EXECUTE ON FUNCTION core.purge_auth_log() TO %I', acc);
END $$;
