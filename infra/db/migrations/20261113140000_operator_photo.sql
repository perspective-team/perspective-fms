-- migrate:up
-- Menu Operator: foto profil disimpan di DB (sudah dikecilkan browser jadi JPEG 256 px, maks 200 KB).
-- NIK memakai kolom employee_no yang sudah ada, sekarang unik (kosong boleh lebih dari satu).
ALTER TABLE operator
  ADD COLUMN photo            bytea,
  ADD COLUMN photo_mime       text CHECK (photo_mime IN ('image/jpeg', 'image/png', 'image/webp')),
  ADD COLUMN photo_updated_at timestamptz,
  ADD CONSTRAINT operator_photo_size_check CHECK (octet_length(photo) <= 204800);
CREATE UNIQUE INDEX operator_employee_no_key ON operator (employee_no) WHERE employee_no IS NOT NULL;

-- Kunci akses `operators` (menu Operator) untuk role yang punya Kehadiran.
-- Developer full_access, jadi tidak punya baris. Isi harus sama dengan users.json > role_access.
-- access-defaults:start
INSERT INTO role_access (role_id, access_key) VALUES
  ('dispatcher', 'operators'),
  ('safety', 'operators'),
  ('manager', 'operators'),
  ('admin', 'operators')
ON CONFLICT DO NOTHING;
-- access-defaults:end

-- migrate:down
UPDATE role SET home_key = 'live' WHERE home_key = 'operators';
DELETE FROM role_access WHERE access_key = 'operators';
DROP INDEX operator_employee_no_key;
ALTER TABLE operator
  DROP CONSTRAINT operator_photo_size_check,
  DROP COLUMN photo_updated_at,
  DROP COLUMN photo_mime,
  DROP COLUMN photo;
