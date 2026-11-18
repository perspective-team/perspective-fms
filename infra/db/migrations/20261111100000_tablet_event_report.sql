-- migrate:up
-- Feedback meeting 8 Nov (docs/14, T-1..T-5):
-- 1. Standby baru S14 "Standby due to Ready": unit siap (mis. perbaikan selesai) tapi belum kerja.
--    make seed tetap mengisi ulang dari data/master/delay-codes.json, jadi nama di sini harus sama.
-- 2. delay_code.pinned: alasan yang selalu tampil paling atas di lembar Laporan Event tablet
--    (diatur di Master Data > Kode delay). Sisanya diurutkan dari yang paling sering dipakai unit itu.
-- 3. Sesi tablet bisa ditutup karena perbaikan selesai ('repaired'): operator login lagi dan isi P2H.
INSERT INTO delay_code (code, category, name) VALUES ('S14', 'standby', 'Standby due to Ready')
ON CONFLICT (code) DO NOTHING;

ALTER TABLE delay_code ADD COLUMN pinned boolean NOT NULL DEFAULT false;
UPDATE delay_code SET pinned = true WHERE code = 'S01';

ALTER TABLE operator_session DROP CONSTRAINT operator_session_end_reason_check;
ALTER TABLE operator_session ADD CONSTRAINT operator_session_end_reason_check
  CHECK (end_reason IN ('shift_end', 'replaced', 'timeout', 'logout', 'repaired'));

-- migrate:down
ALTER TABLE operator_session DROP CONSTRAINT operator_session_end_reason_check;
UPDATE operator_session SET end_reason = 'logout' WHERE end_reason = 'repaired';
ALTER TABLE operator_session ADD CONSTRAINT operator_session_end_reason_check
  CHECK (end_reason IN ('shift_end', 'replaced', 'timeout', 'logout'));
ALTER TABLE delay_code DROP COLUMN pinned;
-- S14 sengaja tidak dihapus: bisa sudah dipakai unit_state_log (FK).
