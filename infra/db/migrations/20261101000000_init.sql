-- migrate:up
-- ============================================================================
-- Perspective FMS: skema awal (raw SQL, tanpa ORM). Dijalankan oleh dbmate.
-- Aturan: semua waktu timestamptz (UTC), geometri WGS84 (SRID 4326).
-- Jangan edit file ini setelah dipakai. Perubahan = file migration baru.
-- ============================================================================
CREATE EXTENSION IF NOT EXISTS postgis;

-- ---------------------------------------------------------------- master ---
CREATE TABLE app_user (
  id            text PRIMARY KEY,                          -- username
  full_name     text NOT NULL,
  role          text NOT NULL CHECK (role IN ('dispatcher','safety','manager','maintenance','admin')),
  title         text,
  password_hash text NOT NULL,
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE material (
  code              text PRIMARY KEY,                      -- OB, COAL (atau LIM/SAP kalau profil nikel)
  name              text NOT NULL,
  unit              text NOT NULL CHECK (unit IN ('BCM','TON','WMT')),
  density_t_per_bcm numeric(6,3)
);

CREATE TABLE equipment_model (
  id     text PRIMARY KEY,                                  -- HD785-7
  class  text NOT NULL CHECK (class IN ('dump_truck','excavator','dozer','grader','water_truck','fuel_truck','light_vehicle')),
  brand  text NOT NULL,
  model  text NOT NULL,
  icon   text NOT NULL,
  specs  jsonb NOT NULL DEFAULT '{}'                        -- payload, speed, fuel, passes (lihat data/master/equipment-models.json)
);

CREATE TABLE unit (
  id         text PRIMARY KEY,                              -- DT-101
  model_id   text NOT NULL REFERENCES equipment_model(id),
  class      text NOT NULL,
  year       smallint,
  hm_start   numeric(10,1) NOT NULL DEFAULT 0,
  role       text,                                          -- loader | support:* | supervisor | mechanic
  devices    jsonb NOT NULL DEFAULT '{}',                   -- gps_imei, fuel_flow_meter, dashcam, tablet, payload_source
  is_active  boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE operator (
  id          text PRIMARY KEY,                             -- OPR-1001 / STF-01
  full_name   text NOT NULL,
  employee_no text,
  crew        text NOT NULL CHECK (crew IN ('A','B')),
  role        text NOT NULL,                                -- operator | operator_spare | supervisor | mechanic
  title       text,
  simper      jsonb,                                        -- {number, permits[], expiry}
  pin_hash    text,                                         -- PIN login tablet (demo: 1234)
  sim_profile jsonb,                                        -- khusus simulator, JANGAN tampil di UI
  is_active   boolean NOT NULL DEFAULT true
);

CREATE TABLE unit_roster (                                   -- operator default per unit per crew
  unit_id     text NOT NULL REFERENCES unit(id),
  crew        text NOT NULL CHECK (crew IN ('A','B')),
  operator_id text NOT NULL REFERENCES operator(id),
  PRIMARY KEY (unit_id, crew)
);

CREATE TABLE delay_code (
  code     text PRIMARY KEY,
  category text NOT NULL CHECK (category IN ('standby','delay','maintenance')),
  name     text NOT NULL
);

CREATE TABLE breakdown_category (
  code         text PRIMARY KEY,
  name         text NOT NULL,
  icon         text,
  mttr_min     int4range,
  can_move     boolean NOT NULL DEFAULT false,
  safety_alert boolean NOT NULL DEFAULT false
);

-- ------------------------------------------------------------- site/geo ---
CREATE TABLE road_node (
  id      text PRIMARY KEY,
  kind    text NOT NULL,                                    -- junction, loading_point, dump_point, facility, pit_exit, checkpoint
  name    text NOT NULL,
  elev_rl numeric(7,2),
  props   jsonb NOT NULL DEFAULT '{}',
  geom    geometry(Point, 4326) NOT NULL
);

CREATE TABLE road_segment (
  id              text PRIMARY KEY,                         -- E01
  road_code       text NOT NULL,                            -- HR-01
  road_name       text NOT NULL,
  from_node       text NOT NULL REFERENCES road_node(id),
  to_node         text NOT NULL REFERENCES road_node(id),
  kind            text NOT NULL CHECK (kind IN ('haul','rim','ramp','dump_ramp','access')),
  length_m        numeric(9,1) NOT NULL,
  speed_limit_kmh smallint NOT NULL,
  width_m         smallint,
  grade_pct       numeric(5,2),
  two_way         boolean NOT NULL DEFAULT true,
  geom            geometry(LineString, 4326) NOT NULL
);
CREATE INDEX road_segment_geom_gix ON road_segment USING gist (geom);

CREATE TABLE km_marker (
  id        text PRIMARY KEY,
  road_code text NOT NULL,
  km        numeric(6,2) NOT NULL,
  label     text NOT NULL,
  geom      geometry(Point, 4326) NOT NULL
);

CREATE TABLE geofence (
  id              text PRIMARY KEY,                         -- GF-LZ-01
  name            text NOT NULL,
  type            text NOT NULL CHECK (type IN ('loading','dumping','checkpoint','speed_zone','restricted','facility')),
  speed_limit_kmh smallint,
  material_code   text REFERENCES material(code),
  loader_unit_id  text REFERENCES unit(id),
  node_id         text REFERENCES road_node(id),
  is_active       boolean NOT NULL DEFAULT true,
  props           jsonb NOT NULL DEFAULT '{}',
  geom            geometry(MultiPolygon, 4326) NOT NULL,   -- insert pakai ST_Multi(...)
  created_by      text REFERENCES app_user(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX geofence_geom_gix ON geofence USING gist (geom);

CREATE TABLE route (
  id         text PRIMARY KEY,                              -- R-F1-HAUL atau buatan editor
  name       text NOT NULL,
  kind       text NOT NULL CHECK (kind IN ('haul','return','facility','custom')),
  fleet_id   text,                                          -- FK ditambah setelah tabel fleet
  from_node  text REFERENCES road_node(id),
  to_node    text REFERENCES road_node(id),
  node_ids   text[] NOT NULL DEFAULT '{}',
  edges      jsonb NOT NULL DEFAULT '[]',                   -- [{edge, dir}]
  waypoints  jsonb NOT NULL DEFAULT '[]',                   -- titik tambahan dari editor [{lon,lat,label}]
  length_m   numeric(9,1),
  geom       geometry(LineString, 4326),
  created_by text REFERENCES app_user(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE camera (
  id           text PRIMARY KEY,
  name         text NOT NULL,
  kind         text NOT NULL CHECK (kind IN ('ptz','fixed','dashcam')),
  unit_id      text REFERENCES unit(id),
  heading_deg  smallint,
  stream_url   text,
  snapshot_url text,
  geom         geometry(Point, 4326)
);

-- ---------------------------------------------------------------- operasi ---
CREATE TABLE fleet (
  id               text PRIMARY KEY,                        -- F1
  name             text NOT NULL,
  loader_unit_id   text NOT NULL REFERENCES unit(id),
  material_code    text NOT NULL REFERENCES material(code),
  load_geofence_id text REFERENCES geofence(id),
  dump_geofence_id text REFERENCES geofence(id),
  haul_route_id    text REFERENCES route(id),
  return_route_id  text REFERENCES route(id),
  is_active        boolean NOT NULL DEFAULT true,
  calibration      jsonb NOT NULL DEFAULT '{}',
  updated_at       timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE route ADD CONSTRAINT route_fleet_fk FOREIGN KEY (fleet_id) REFERENCES fleet(id) DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE fleet_assignment (                              -- riwayat truk ikut fleet mana
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  unit_id     text NOT NULL REFERENCES unit(id),
  fleet_id    text REFERENCES fleet(id),                    -- null = tanpa assignment (standby)
  started_at  timestamptz NOT NULL,
  ended_at    timestamptz,
  assigned_by text REFERENCES app_user(id),                 -- null = sistem/seed
  reason      text
);
CREATE UNIQUE INDEX fleet_assignment_one_open ON fleet_assignment (unit_id) WHERE ended_at IS NULL;

CREATE TABLE operator_session (                              -- login operator di tablet
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  unit_id     text NOT NULL REFERENCES unit(id),
  operator_id text NOT NULL REFERENCES operator(id),
  shift_date  date NOT NULL,
  shift_code  text NOT NULL CHECK (shift_code IN ('DS','NS')),
  login_at    timestamptz NOT NULL,
  logout_at   timestamptz,
  hm_login    numeric(10,1),
  hm_logout   numeric(10,1),
  p2h         jsonb
);
CREATE INDEX operator_session_unit_idx ON operator_session (unit_id, login_at DESC);

CREATE TABLE unit_state_log (                                -- dasar time model (PA/MA/UA/EU)
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  unit_id     text NOT NULL REFERENCES unit(id),
  status      text NOT NULL CHECK (status IN ('operating','delay','standby','breakdown','maintenance','offline')),
  activity    text,                                         -- loading, hauling, dumping, returning, queue_load, queue_dump, spotting, travel, idle, working
  reason_code text REFERENCES delay_code(code),
  started_at  timestamptz NOT NULL,
  ended_at    timestamptz,
  source      text NOT NULL DEFAULT 'auto' CHECK (source IN ('auto','tablet','dispatcher','backfill')),
  operator_id text REFERENCES operator(id),
  shift_date  date NOT NULL,
  shift_code  text NOT NULL CHECK (shift_code IN ('DS','NS'))
);
CREATE INDEX unit_state_log_unit_time_idx ON unit_state_log (unit_id, started_at DESC);
CREATE INDEX unit_state_log_shift_idx ON unit_state_log (shift_date, shift_code);
CREATE UNIQUE INDEX unit_state_log_one_open ON unit_state_log (unit_id) WHERE ended_at IS NULL;

CREATE TABLE telemetry (                                     -- jejak GPS + sensor, disimpan tiap ~5 detik
  unit_id      text NOT NULL REFERENCES unit(id),
  ts           timestamptz NOT NULL,
  geom         geometry(Point, 4326) NOT NULL,
  speed_kmh    real NOT NULL,
  heading_deg  smallint,
  ignition     boolean NOT NULL DEFAULT true,
  fuel_in_lph  real,                                        -- aliran masuk mesin (flow meter)
  fuel_out_lph real,                                        -- aliran balik ke tangki
  fuel_total_l double precision,                            -- totalizer kumulatif (masuk - balik)
  payload      real,
  hm           numeric(10,1),
  PRIMARY KEY (unit_id, ts)
);
CREATE INDEX telemetry_ts_brin ON telemetry USING brin (ts);

CREATE TABLE geofence_event (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  unit_id       text NOT NULL REFERENCES unit(id),
  geofence_id   text NOT NULL REFERENCES geofence(id),
  entered_at    timestamptz NOT NULL,
  exited_at     timestamptz,
  dwell_s       integer,
  max_speed_kmh real
);
CREATE INDEX geofence_event_unit_idx ON geofence_event (unit_id, entered_at DESC);

CREATE TABLE cycle (                                         -- 1 baris = 1 ritase
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  unit_id           text NOT NULL REFERENCES unit(id),
  operator_id       text REFERENCES operator(id),
  loader_unit_id    text REFERENCES unit(id),
  fleet_id          text REFERENCES fleet(id),
  material_code     text NOT NULL REFERENCES material(code),
  load_geofence_id  text REFERENCES geofence(id),
  dump_geofence_id  text REFERENCES geofence(id),
  shift_date        date NOT NULL,
  shift_code        text NOT NULL CHECK (shift_code IN ('DS','NS')),
  queue_load_at     timestamptz,
  load_start_at     timestamptz,
  load_end_at       timestamptz NOT NULL,
  dump_arrive_at    timestamptz,
  dump_start_at     timestamptz,
  dump_end_at       timestamptz NOT NULL,
  cycle_end_at      timestamptz,                            -- tiba lagi di area muat berikutnya
  queue_load_s      integer,
  load_s            integer,
  haul_s            integer,
  queue_dump_s      integer,
  dump_s            integer,
  return_s          integer,
  total_s           integer,
  payload           numeric(8,2) NOT NULL,                  -- BCM atau ton (ikut material.unit)
  payload_source    text NOT NULL DEFAULT 'nominal' CHECK (payload_source IN ('plm','weighbridge','nominal')),
  distance_loaded_m integer,
  distance_empty_m  integer,
  fuel_l            numeric(8,2),
  status            text NOT NULL DEFAULT 'valid' CHECK (status IN ('valid','suspect','manual')),
  suspect_reason    text,
  source            text NOT NULL DEFAULT 'geofence' CHECK (source IN ('geofence','backfill','manual'))
);
CREATE INDEX cycle_shift_idx ON cycle (shift_date, shift_code);
CREATE INDEX cycle_unit_idx ON cycle (unit_id, dump_end_at DESC);
CREATE INDEX cycle_dump_time_idx ON cycle (dump_end_at);

CREATE TABLE fuel_hourly (                                   -- agregat BBM per unit per jam
  unit_id     text NOT NULL REFERENCES unit(id),
  hour_start  timestamptz NOT NULL,
  fuel_in_l   numeric(9,2) NOT NULL DEFAULT 0,
  fuel_out_l  numeric(9,2) NOT NULL DEFAULT 0,
  fuel_used_l numeric(9,2) NOT NULL DEFAULT 0,
  engine_s    integer NOT NULL DEFAULT 0,
  idle_s      integer NOT NULL DEFAULT 0,
  idle_fuel_l numeric(9,2) NOT NULL DEFAULT 0,
  working_s   integer NOT NULL DEFAULT 0,
  distance_m  integer NOT NULL DEFAULT 0,
  PRIMARY KEY (unit_id, hour_start)
);

CREATE TABLE refuel_event (
  id                    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  unit_id               text NOT NULL REFERENCES unit(id),
  ts                    timestamptz NOT NULL,
  liters                numeric(8,1) NOT NULL,
  source                text NOT NULL,                      -- FS (fuel station) | FT-01 (fuel truck)
  hm                    numeric(10,1),
  fuelman               text,
  geom                  geometry(Point, 4326),
  consumed_since_prev_l numeric(9,1),                       -- dari flow meter sejak isi sebelumnya
  deviation_pct         numeric(6,2)                        -- (liters - consumed) / liters * 100
);
CREATE INDEX refuel_event_unit_idx ON refuel_event (unit_id, ts DESC);

CREATE TABLE overspeed_event (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  unit_id         text NOT NULL REFERENCES unit(id),
  operator_id     text REFERENCES operator(id),
  started_at      timestamptz NOT NULL,
  ended_at        timestamptz,
  duration_s      integer,
  max_speed_kmh   real NOT NULL,
  avg_speed_kmh   real,
  speed_limit_kmh smallint NOT NULL,
  severity        text NOT NULL CHECK (severity IN ('minor','major','critical')),
  zone_ref        text,                                     -- id road_segment / geofence sumber batas speed
  location_label  text,                                     -- contoh: HR-01 KM 2,4
  geom            geometry(Point, 4326) NOT NULL,           -- titik speed tertinggi
  path            geometry(LineString, 4326),
  snapshot_url    text,
  status          text NOT NULL DEFAULT 'new' CHECK (status IN ('new','acknowledged','coached','closed')),
  handled_by      text REFERENCES app_user(id),
  handled_at      timestamptz,
  notes           text
);
CREATE INDEX overspeed_event_time_idx ON overspeed_event (started_at DESC);
CREATE INDEX overspeed_event_geom_gix ON overspeed_event USING gist (geom);

CREATE TABLE breakdown (
  id                     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  unit_id                text NOT NULL REFERENCES unit(id),
  operator_id            text REFERENCES operator(id),
  category_code          text NOT NULL REFERENCES breakdown_category(code),
  description            text,
  source                 text NOT NULL CHECK (source IN ('tablet','dispatcher','telematics','backfill')),
  status                 text NOT NULL DEFAULT 'reported' CHECK (status IN ('reported','acknowledged','mechanic_dispatched','in_repair','resolved')),
  location_label         text,
  geom                   geometry(Point, 4326),
  reported_at            timestamptz NOT NULL,
  acknowledged_at        timestamptz,
  mechanic_dispatched_at timestamptz,
  mechanic_arrived_at    timestamptz,
  resolved_at            timestamptz,
  assigned_to            text,                              -- nama tim / unit LV-02
  acknowledged_by        text REFERENCES app_user(id),
  photos                 jsonb NOT NULL DEFAULT '[]'
);
CREATE INDEX breakdown_open_idx ON breakdown (status) WHERE status <> 'resolved';
CREATE INDEX breakdown_time_idx ON breakdown (reported_at DESC);

CREATE TABLE alert (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  type            text NOT NULL CHECK (type IN ('breakdown','overspeed','fuel_anomaly','geofence_violation','idle','offline','dispatch_suggestion','system')),
  severity        text NOT NULL CHECK (severity IN ('info','warning','critical')),
  unit_id         text REFERENCES unit(id),
  ref_table       text,
  ref_id          bigint,
  title           text NOT NULL,
  message         text,
  location_label  text,
  geom            geometry(Point, 4326),
  target_roles    text[] NOT NULL DEFAULT '{dispatcher}',
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open','acknowledged','in_progress','resolved','dismissed')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  acknowledged_by text REFERENCES app_user(id),
  acknowledged_at timestamptz,
  resolved_by     text REFERENCES app_user(id),
  resolved_at     timestamptz,
  payload         jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX alert_open_idx ON alert (created_at DESC) WHERE status IN ('open','acknowledged','in_progress');
CREATE INDEX alert_roles_gin ON alert USING gin (target_roles);

CREATE TABLE alert_activity (
  id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  alert_id bigint NOT NULL REFERENCES alert(id) ON DELETE CASCADE,
  ts       timestamptz NOT NULL DEFAULT now(),
  actor    text,                                            -- username, unit id, atau 'system'
  action   text NOT NULL,                                   -- created, acknowledged, assigned, note, resolved
  note     text
);
CREATE INDEX alert_activity_alert_idx ON alert_activity (alert_id, ts);

CREATE TABLE conversation (
  id              text PRIMARY KEY,                         -- unit:DT-204 | broadcast:all | broadcast:F2
  kind            text NOT NULL CHECK (kind IN ('unit','broadcast')),
  unit_id         text REFERENCES unit(id),
  fleet_id        text REFERENCES fleet(id),
  title           text NOT NULL,
  last_message_at timestamptz
);

CREATE TABLE message (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conversation_id text NOT NULL REFERENCES conversation(id),
  sender_kind     text NOT NULL CHECK (sender_kind IN ('dispatcher','operator','system')),
  sender_user_id  text REFERENCES app_user(id),
  sender_unit_id  text REFERENCES unit(id),
  body            text NOT NULL,
  quick_code      text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  read_at         timestamptz,
  meta            jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX message_conv_idx ON message (conversation_id, created_at DESC);

CREATE TABLE dispatch_suggestion (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at    timestamptz NOT NULL DEFAULT now(),
  kind          text NOT NULL DEFAULT 'rebalance',
  from_fleet_id text REFERENCES fleet(id),
  to_fleet_id   text REFERENCES fleet(id),
  unit_ids      text[] NOT NULL,
  reason        text NOT NULL,
  expected      jsonb NOT NULL DEFAULT '{}',                -- {before, after, gain_per_hour}
  status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open','approved','rejected','expired')),
  decided_by    text REFERENCES app_user(id),
  decided_at    timestamptz
);

CREATE TABLE dispatch_order (                                -- perintah control room ke tablet
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  unit_id         text NOT NULL REFERENCES unit(id),
  kind            text NOT NULL CHECK (kind IN ('assign_fleet','go_to','follow_route','standby','resume','go_to_workshop','refuel')),
  fleet_id        text REFERENCES fleet(id),
  route_id        text REFERENCES route(id),
  target          jsonb NOT NULL DEFAULT '{}',              -- {node_id} atau {lon, lat, label}
  note            text,
  status          text NOT NULL DEFAULT 'sent' CHECK (status IN ('sent','acknowledged','in_progress','completed','cancelled','expired')),
  created_by      text REFERENCES app_user(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  acknowledged_at timestamptz,
  completed_at    timestamptz,
  suggestion_id   bigint REFERENCES dispatch_suggestion(id)
);
CREATE INDEX dispatch_order_unit_idx ON dispatch_order (unit_id, created_at DESC);

CREATE TABLE shift_target (
  shift_date    date NOT NULL,
  shift_code    text NOT NULL CHECK (shift_code IN ('DS','NS')),
  material_code text NOT NULL REFERENCES material(code),
  target        numeric(10,1) NOT NULL,
  PRIMARY KEY (shift_date, shift_code, material_code)
);

CREATE TABLE weather_log (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  started_at  timestamptz NOT NULL,
  ended_at    timestamptz,
  condition   text NOT NULL CHECK (condition IN ('cerah','berawan','hujan_ringan','hujan_lebat','kabut')),
  rainfall_mm numeric(6,1)
);

CREATE TABLE audit_log (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ts        timestamptz NOT NULL DEFAULT now(),
  actor     text,
  action    text NOT NULL,
  entity    text,
  entity_id text,
  data      jsonb NOT NULL DEFAULT '{}'
);

-- ------------------------------------------------------------------ views ---
CREATE VIEW v_unit_last_position AS
SELECT DISTINCT ON (t.unit_id) t.unit_id, t.ts, t.geom, t.speed_kmh, t.heading_deg
FROM telemetry t
ORDER BY t.unit_id, t.ts DESC;

CREATE VIEW v_production_shift AS
SELECT c.shift_date, c.shift_code, c.material_code,
       count(*)          AS ritase,
       sum(c.payload)    AS volume,
       avg(c.total_s)    AS avg_cycle_s,
       avg(c.queue_load_s) AS avg_queue_load_s
FROM cycle c
WHERE c.status <> 'suspect'
GROUP BY c.shift_date, c.shift_code, c.material_code;

-- migrate:down
DROP VIEW IF EXISTS v_production_shift;
DROP VIEW IF EXISTS v_unit_last_position;
DROP TABLE IF EXISTS
  audit_log, weather_log, shift_target, dispatch_order, dispatch_suggestion, message, conversation,
  alert_activity, alert, breakdown, overspeed_event, refuel_event, fuel_hourly, cycle, geofence_event,
  telemetry, unit_state_log, operator_session, fleet_assignment, fleet, camera, route, geofence,
  km_marker, road_segment, road_node, breakdown_category, delay_code, unit_roster, operator, unit,
  equipment_model, material, app_user
CASCADE;
