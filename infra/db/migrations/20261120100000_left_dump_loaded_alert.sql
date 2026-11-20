-- migrate:up
-- alert baru (C-2): truk bermuatan masuk area buang lalu keluar sebelum selesai buang (masih bermuatan)
ALTER TABLE alert DROP CONSTRAINT alert_type_check;
ALTER TABLE alert ADD CONSTRAINT alert_type_check CHECK (type IN (
  'breakdown', 'overspeed', 'fuel_anomaly', 'geofence_violation', 'idle', 'offline',
  'dispatch_suggestion', 'hm_missing', 'fatigue', 'fit_to_work', 'left_dump_loaded', 'system'
));

-- migrate:down
-- baris left_dump_loaded dihapus dulu supaya constraint lama bisa dipasang lagi
DELETE FROM alert WHERE type = 'left_dump_loaded';
ALTER TABLE alert DROP CONSTRAINT alert_type_check;
ALTER TABLE alert ADD CONSTRAINT alert_type_check CHECK (type IN (
  'breakdown', 'overspeed', 'fuel_anomaly', 'geofence_violation', 'idle', 'offline',
  'dispatch_suggestion', 'hm_missing', 'fatigue', 'fit_to_work', 'system'
));
