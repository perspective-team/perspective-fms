-- migrate:up
-- Tindakan perbaikan (Analytics: pareto kendala > tindakan > peningkatan).
-- problem_key: 'dc:<kode delay_code>' (Standby/Delay per alasan) atau 'bd:<kode breakdown_category>'.
-- Baseline = jam kendala itu di periode Ringkasan saat tindakan dibuat (baseline_hours dalam baseline_window_h jam),
-- dibandingkan per 24 jam dengan jam sesudah tindakan dibuat (docs/03-domain-mining.md, Peningkatan).
-- Akses memakai kunci `overview` (Ringkasan) yang sudah ada, jadi tidak ada baris role_access baru.
CREATE TABLE corrective_action (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  problem_key       text NOT NULL CHECK (problem_key ~ '^(dc|bd):[A-Z0-9]{2,8}$'),
  problem_label     text NOT NULL,
  title             text NOT NULL CHECK (length(title) BETWEEN 3 AND 120),
  description       text CHECK (length(description) <= 1000),
  pic               text NOT NULL CHECK (length(pic) BETWEEN 2 AND 80),
  due_date          date NOT NULL,
  status            text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'done')),
  baseline_hours    numeric(10,2) NOT NULL CHECK (baseline_hours >= 0),
  baseline_window_h numeric(10,2) NOT NULL CHECK (baseline_window_h > 0),
  created_by        text REFERENCES app_user(id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  done_at           timestamptz,
  CHECK ((status = 'done') = (done_at IS NOT NULL))
);
CREATE INDEX corrective_action_problem_idx ON corrective_action (problem_key);

-- migrate:down
DROP TABLE corrective_action;
