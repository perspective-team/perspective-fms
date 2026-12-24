-- psql -v schema=mbma -tA < infra/db/count-rows.sql
SELECT c.relname || ' ' || (xpath('/row/n/text()', query_to_xml(
         format('SELECT count(*) AS n FROM %I.%I %s', n.nspname, c.relname,
           -- riwayat hak akses pindah ke core.audit_log saat impor, jadi tidak dihitung di kedua sisi
           CASE WHEN c.relname = 'audit_log' THEN 'WHERE action <> ''access_update''' ELSE '' END),
         false, true, '')))[1]::text
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = :'schema' AND c.relkind = 'r'
  AND c.relname NOT IN ('app_user', 'role', 'role_access', 'schema_migrations', 'spatial_ref_sys')
ORDER BY c.relname;
