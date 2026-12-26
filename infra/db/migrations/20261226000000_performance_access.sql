-- migrate:up
-- Menu Performance (Reporting): plan vs aktual, pencapaian per jam, pareto + tindakan perbaikan, dipisah dari
-- Ringkasan yang jadi KPI shift di Monitoring. Isi default harus sama dengan users.json > role_access.
-- access-defaults:start
INSERT INTO role_access (role_id, access_key) VALUES
  ('dispatcher', 'performance'),
  ('manager', 'performance'),
  ('admin', 'performance')
ON CONFLICT DO NOTHING;
-- access-defaults:end

-- hak akses yang sudah diubah admin: yang bisa melihat Ringkasan tetap bisa melihat isi yang dipindah, yang tidak
-- punya Ringkasan tidak ikut dapat
INSERT INTO role_access (role_id, access_key)
SELECT role_id, 'performance' FROM role_access WHERE access_key = 'overview'
ON CONFLICT DO NOTHING;
DELETE FROM role_access p WHERE p.access_key = 'performance'
  AND NOT EXISTS (SELECT 1 FROM role_access o WHERE o.role_id = p.role_id AND o.access_key = 'overview');

-- migrate:down
UPDATE role SET home_key = 'live' WHERE home_key = 'performance';
DELETE FROM role_access WHERE access_key = 'performance';
