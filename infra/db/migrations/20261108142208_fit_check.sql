-- migrate:up
-- Form bugar selamat (fit to work) di tablet, sekali per sesi operator setelah P2H lolos (feedback D-1).
-- Jawaban berisiko tidak mengunci tablet: control room dapat alert `fit_to_work`.
CREATE TABLE fit_check (
  session_id    bigint PRIMARY KEY REFERENCES operator_session(id) ON DELETE CASCADE,
  operator_id   text NOT NULL REFERENCES operator(id),
  unit_id       text NOT NULL REFERENCES unit(id),
  slept_6h      boolean NOT NULL,
  on_medication boolean NOT NULL,
  has_problem   boolean NOT NULL,
  ready         boolean NOT NULL,
  -- kunci pertanyaan yang dijawab berisiko (urut form), kosong = fit
  risks         text[] NOT NULL DEFAULT '{}',
  submitted_at  timestamptz NOT NULL
);

ALTER TABLE alert DROP CONSTRAINT alert_type_check;
ALTER TABLE alert ADD CONSTRAINT alert_type_check CHECK (type IN (
  'breakdown', 'overspeed', 'fuel_anomaly', 'geofence_violation', 'idle', 'offline',
  'dispatch_suggestion', 'hm_missing', 'fatigue', 'fit_to_work', 'system'
));

-- migrate:down
DELETE FROM alert WHERE type = 'fit_to_work';
ALTER TABLE alert DROP CONSTRAINT alert_type_check;
ALTER TABLE alert ADD CONSTRAINT alert_type_check CHECK (type IN (
  'breakdown', 'overspeed', 'fuel_anomaly', 'geofence_violation', 'idle', 'offline',
  'dispatch_suggestion', 'hm_missing', 'fatigue', 'system'
));
DROP TABLE fit_check;
