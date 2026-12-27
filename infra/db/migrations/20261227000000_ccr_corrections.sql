-- migrate:up
-- Edit di Site Monitor dan Cutover shift (docs/superpowers/specs/2026-12-25-ccr-edit-cutover-design.md)

-- selisih HM alat dan HM yang dibenarkan dispatcher: worker menambahkannya ke setiap HM telemetri
ALTER TABLE unit ADD COLUMN hm_offset numeric(10,1) NOT NULL DEFAULT 0;

-- ada baris = shift ditutup (koreksi terkunci); dibuka lagi = baris dihapus, riwayatnya di audit_log
CREATE TABLE shift_close (
  shift_date date NOT NULL,
  shift_code text NOT NULL CHECK (shift_code IN ('DS', 'NS')),
  closed_by text NOT NULL,
  closed_at timestamptz NOT NULL,
  PRIMARY KEY (shift_date, shift_code)
);

-- HM akhir sesi yang dibetulkan control room
ALTER TABLE operator_session DROP CONSTRAINT operator_session_hm_logout_source_check;
ALTER TABLE operator_session ADD CONSTRAINT operator_session_hm_logout_source_check
  CHECK (hm_logout_source IN ('operator', 'next_operator', 'system', 'dispatcher'));

ALTER TABLE alert DROP CONSTRAINT alert_type_check;
ALTER TABLE alert ADD CONSTRAINT alert_type_check CHECK (type IN (
  'breakdown', 'overspeed', 'fuel_anomaly', 'geofence_violation', 'idle', 'offline',
  'dispatch_suggestion', 'hm_missing', 'fatigue', 'fit_to_work', 'left_dump_loaded', 'standby_moving', 'system'
));

-- migrate:down
DELETE FROM alert WHERE type = 'standby_moving';
ALTER TABLE alert DROP CONSTRAINT alert_type_check;
ALTER TABLE alert ADD CONSTRAINT alert_type_check CHECK (type IN (
  'breakdown', 'overspeed', 'fuel_anomaly', 'geofence_violation', 'idle', 'offline',
  'dispatch_suggestion', 'hm_missing', 'fatigue', 'fit_to_work', 'left_dump_loaded', 'system'
));
UPDATE operator_session SET hm_logout_source = 'system' WHERE hm_logout_source = 'dispatcher';
ALTER TABLE operator_session DROP CONSTRAINT operator_session_hm_logout_source_check;
ALTER TABLE operator_session ADD CONSTRAINT operator_session_hm_logout_source_check
  CHECK (hm_logout_source IN ('operator', 'next_operator', 'system'));
DROP TABLE shift_close;
ALTER TABLE unit DROP COLUMN hm_offset;
