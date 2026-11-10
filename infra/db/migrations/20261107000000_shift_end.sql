-- migrate:up
-- Penutupan sesi operator: alasan, sumber HM akhir, dan ringkasan yang dibekukan saat sesi ditutup.
ALTER TABLE operator_session
  ADD COLUMN end_reason text CHECK (end_reason IN ('shift_end', 'replaced', 'timeout', 'logout')),
  ADD COLUMN hm_logout_source text CHECK (hm_logout_source IN ('operator', 'next_operator')),
  ADD COLUMN summary jsonb;

-- alert baru: HM akhir belum diisi
ALTER TABLE alert DROP CONSTRAINT alert_type_check;
ALTER TABLE alert ADD CONSTRAINT alert_type_check CHECK (type IN (
  'breakdown', 'overspeed', 'fuel_anomaly', 'geofence_violation', 'idle', 'offline',
  'dispatch_suggestion', 'hm_missing', 'system'
));

-- migrate:down
-- baris hm_missing dihapus dulu supaya constraint lama bisa dipasang lagi
DELETE FROM alert WHERE type = 'hm_missing';
ALTER TABLE alert DROP CONSTRAINT alert_type_check;
ALTER TABLE alert ADD CONSTRAINT alert_type_check CHECK (type IN (
  'breakdown', 'overspeed', 'fuel_anomaly', 'geofence_violation', 'idle', 'offline',
  'dispatch_suggestion', 'system'
));

ALTER TABLE operator_session
  DROP COLUMN IF EXISTS summary,
  DROP COLUMN IF EXISTS hm_logout_source,
  DROP COLUMN IF EXISTS end_reason;
