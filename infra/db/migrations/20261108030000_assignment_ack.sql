-- migrate:up
-- Penugasan diterima operator di tablet (Mulai kerja / Terima perintah), dan siapa yang terakhir mengubah fleet.
ALTER TABLE fleet_assignment
  ADD COLUMN IF NOT EXISTS acknowledged_at timestamptz,
  ADD COLUMN IF NOT EXISTS acknowledged_by text REFERENCES operator(id);

ALTER TABLE fleet
  ADD COLUMN IF NOT EXISTS updated_by text REFERENCES app_user(id);

-- migrate:down
ALTER TABLE fleet DROP COLUMN IF EXISTS updated_by;

ALTER TABLE fleet_assignment
  DROP COLUMN IF EXISTS acknowledged_by,
  DROP COLUMN IF EXISTS acknowledged_at;
