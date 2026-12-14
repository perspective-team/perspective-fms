-- migrate:up
-- Meeting 11 Des: operator tidak mengetik HM lagi. HM akhir Shift selesai diambil sistem (HM terakhir tercatat
-- atau telemetri), jadi sumber HM akhir punya nilai baru 'system'. Baris lama tetap 'operator'/'next_operator'.
ALTER TABLE operator_session DROP CONSTRAINT operator_session_hm_logout_source_check;
ALTER TABLE operator_session ADD CONSTRAINT operator_session_hm_logout_source_check
  CHECK (hm_logout_source IN ('operator', 'next_operator', 'system'));

-- migrate:down
-- baris 'system' dianggap HM operator supaya constraint lama bisa dipasang lagi (angkanya tetap ada)
UPDATE operator_session SET hm_logout_source = 'operator' WHERE hm_logout_source = 'system';
ALTER TABLE operator_session DROP CONSTRAINT operator_session_hm_logout_source_check;
ALTER TABLE operator_session ADD CONSTRAINT operator_session_hm_logout_source_check
  CHECK (hm_logout_source IN ('operator', 'next_operator'));
