-- migrate:up
-- alert baru: dashcam mendeteksi operator mengantuk/lelah
ALTER TABLE alert DROP CONSTRAINT alert_type_check;
ALTER TABLE alert ADD CONSTRAINT alert_type_check CHECK (type IN (
  'breakdown', 'overspeed', 'fuel_anomaly', 'geofence_violation', 'idle', 'offline',
  'dispatch_suggestion', 'hm_missing', 'fatigue', 'system'
));

-- migrate:down
-- baris fatigue dihapus dulu supaya constraint lama bisa dipasang lagi
DELETE FROM alert WHERE type = 'fatigue';
ALTER TABLE alert DROP CONSTRAINT alert_type_check;
ALTER TABLE alert ADD CONSTRAINT alert_type_check CHECK (type IN (
  'breakdown', 'overspeed', 'fuel_anomaly', 'geofence_violation', 'idle', 'offline',
  'dispatch_suggestion', 'hm_missing', 'system'
));
