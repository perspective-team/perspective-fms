-- Memindahkan isi dump database lama dari `public` ke schema site. Dijalankan tepat sesudah dump dimuat, di
-- transaksi yang sama (scripts/site-db.sh import, -v site=<id> -v counts=<('tabel',jumlah),...>).
SET LOCAL lock_timeout = '10s';
SELECT set_config('search_path', 'public', true), set_config('fms.site', :'site', true);

-- Schema yang ada akan dihapus, jadi diperiksa lagi di sini sambil dikunci: isinya bisa berubah sejak pemeriksaan skrip.
-- Dibaca lewat koneksi terpisah yang login sebagai akun site. SET ROLE tidak cukup: fungsi buatan akun site (mis. di
-- view) bisa RESET ROLE lalu jalan sebagai superuser. Koneksi yang gagal dianggap berisi,
-- juga yang menunggu kunci: perintah lain bisa antre di belakang kunci di bawah, dan Postgres tidak melihat itu deadlock
SELECT to_regnamespace(:'site') IS NOT NULL AS ada \gset
\if :ada
  SELECT format('LOCK TABLE %1$I.unit, %1$I.site_setting, %1$I.audit_log IN SHARE ROW EXCLUSIVE MODE', :'site') \gexec
  \set isi `PGOPTIONS="-c lock_timeout=5s -c statement_timeout=10s" psql -X -q -tA -U fms_site_:'site' -d :'DBNAME' -c "SELECT EXISTS (SELECT 1 FROM unit) OR EXISTS (SELECT 1 FROM site_setting) OR EXISTS (SELECT 1 FROM audit_log)" </dev/null`
  SELECT :'isi' <> 'f' AS berisi \gset
  \if :berisi
    DO $$ BEGIN RAISE EXCEPTION 'site % sudah berisi data (atau isinya tidak bisa diperiksa)', current_setting('fms.site'); END $$;
  \endif
\endif

CREATE TEMP TABLE _expected (tbl text, n bigint) ON COMMIT DROP;
INSERT INTO _expected VALUES :counts;
DO $$
DECLARE s text := current_setting('fms.site'); o text := 'fms_site_' || s; r record; got bigint; bad text;
BEGIN
  EXECUTE format('DROP SCHEMA IF EXISTS %I CASCADE', s);   -- sudah dipastikan kosong di atas
  EXECUTE format('CREATE SCHEMA %I AUTHORIZATION %I', s, o);
  FOR r IN SELECT c.relname, CASE c.relkind WHEN 'r' THEN 'TABLE' WHEN 'S' THEN 'SEQUENCE' ELSE 'VIEW' END AS kind
           FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'S', 'v')
             AND NOT EXISTS (SELECT 1 FROM pg_depend d   -- e: milik PostGIS. a, i: sequence yang ikut tabelnya
               WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype IN ('e', 'a', 'i'))
  LOOP
    EXECUTE format('ALTER %s public.%I SET SCHEMA %I', r.kind, r.relname, s);
    EXECUTE format('ALTER %s %I.%I OWNER TO %I', r.kind, s, r.relname, o);
  END LOOP;
  FOR r IN SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args FROM pg_proc p
           WHERE p.pronamespace = 'public'::regnamespace AND NOT EXISTS (SELECT 1 FROM pg_depend d
             WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format('ALTER FUNCTION public.%I(%s) SET SCHEMA %I', r.proname, r.args, s);
    EXECUTE format('ALTER FUNCTION %I.%I(%s) OWNER TO %I', s, r.proname, r.args, o);
  END LOOP;

  -- jenis objek yang tidak dipindah di atas (materialized view, tipe, tabel partisi): batal, karena `public`
  -- dipakai bersama semua site
  SELECT string_agg(x.name, ', ') INTO bad FROM (
    SELECT 'pg_class'::regclass AS cls, c.oid, c.relname AS name FROM pg_class c
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'S', 'v', 'm', 'f')
    UNION ALL
    SELECT 'pg_type'::regclass, t.oid, t.typname FROM pg_type t LEFT JOIN pg_class c ON c.oid = t.typrelid
      WHERE t.typnamespace = 'public'::regnamespace AND (t.typtype IN ('e', 'd', 'r') OR c.relkind = 'c')) x
    WHERE NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = x.cls AND d.objid = x.oid AND d.deptype = 'e');
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'tertinggal di public: %', bad; END IF;

  FOR r IN SELECT * FROM _expected LOOP
    EXECUTE format('SELECT count(*) FROM %I.%I', s, r.tbl) INTO got;
    IF got <> r.n THEN bad := concat_ws(', ', bad, format('%s: lama %s, baru %s', r.tbl, r.n, got)); END IF;
  END LOOP;
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'jumlah baris beda: %', bad; END IF;
END $$;
SELECT set_config('search_path', :'site' || ',public', true);
