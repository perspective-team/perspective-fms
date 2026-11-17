-- migrate:up
-- Audit #30: index untuk query panas (papan breakdown, alert per referensi, badge chat, flag "dipakai" fleet,
-- ringkasan sesi loader, pemakaian material, "terakhir diubah" operator, BBM shift di KPI), dan buang 3 index nganggur.
-- Di tabel besar production: pecah jadi migration transaction:false + CREATE INDEX CONCURRENTLY.
CREATE INDEX dispatch_order_breakdown_idx ON dispatch_order (((target->>'breakdownId')::bigint)) WHERE kind = 'assign_fleet';
CREATE INDEX dispatch_order_fleet_idx ON dispatch_order (fleet_id) WHERE fleet_id IS NOT NULL;
CREATE INDEX dispatch_order_route_idx ON dispatch_order (route_id) WHERE route_id IS NOT NULL;
CREATE INDEX alert_ref_idx ON alert (ref_table, ref_id);
CREATE INDEX message_unread_idx ON message (conversation_id, sender_kind) WHERE read_at IS NULL;
CREATE INDEX cycle_fleet_idx ON cycle (fleet_id);
CREATE INDEX cycle_loader_idx ON cycle (loader_unit_id, load_end_at);
CREATE INDEX cycle_material_time_idx ON cycle (material_code, dump_end_at);
CREATE INDEX audit_log_entity_idx ON audit_log (entity, entity_id, ts DESC);
CREATE INDEX fuel_hourly_hour_idx ON fuel_hourly (hour_start);
-- 0 scan; tiap tutup interval jadi update non-HOT
DROP INDEX IF EXISTS unit_state_log_shift_idx;
-- predikat `role = ANY(target_roles)` tidak bisa memakai GIN
DROP INDEX IF EXISTS alert_roles_gin;
-- 0 scan, tidak ada query spasial ke overspeed_event
DROP INDEX IF EXISTS overspeed_event_geom_gix;

-- migrate:down
DROP INDEX dispatch_order_breakdown_idx;
DROP INDEX dispatch_order_fleet_idx;
DROP INDEX dispatch_order_route_idx;
DROP INDEX alert_ref_idx;
DROP INDEX message_unread_idx;
DROP INDEX cycle_fleet_idx;
DROP INDEX cycle_loader_idx;
DROP INDEX cycle_material_time_idx;
DROP INDEX audit_log_entity_idx;
DROP INDEX fuel_hourly_hour_idx;
CREATE INDEX unit_state_log_shift_idx ON unit_state_log (shift_date, shift_code);
CREATE INDEX alert_roles_gin ON alert USING gin (target_roles);
CREATE INDEX overspeed_event_geom_gix ON overspeed_event USING gist (geom);
