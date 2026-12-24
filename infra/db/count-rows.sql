-- Jumlah baris tiap tabel satu schema. Schema site dihitung lewat akun site itu, superuser cuma untuk `public` (database lama):
--   psql -U fms_site_mbma -d fms_app -v schema=mbma -tA < infra/db/count-rows.sql
\set ON_ERROR_STOP on
SELECT :'schema' <> 'public' AND bool_or(rolsuper) AS superuser FROM pg_roles WHERE rolname IN (session_user, current_user) \gset
\if :superuser
  DO $$ BEGIN RAISE EXCEPTION 'Superuser tidak boleh membaca schema site. Masuk sebagai fms_site_<id>.'; END $$;
\endif

SELECT count(*) = 0 AS kosong FROM pg_tables WHERE schemaname = :'schema'
  AND tablename NOT IN ('app_user', 'role', 'role_access', 'schema_migrations', 'spatial_ref_sys') \gset
\if :kosong
  DO $$ BEGIN RAISE EXCEPTION 'Schema tidak ada atau tidak punya tabel.'; END $$;
\endif

SELECT c.relname || ' ' || (xpath('/row/n/text()', query_to_xml(
         format('SELECT count(*) AS n FROM %I.%I %s', n.nspname, c.relname,
           -- riwayat hak akses pindah ke core.audit_log saat impor, jadi tidak dihitung di kedua sisi
           CASE WHEN c.relname = 'audit_log' THEN 'WHERE action <> ''access_update''' ELSE '' END),
         false, true, '')))[1]::text
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = :'schema' AND c.relkind = 'r'
  AND c.relname NOT IN ('app_user', 'role', 'role_access', 'schema_migrations', 'spatial_ref_sys')
ORDER BY c.relname;
