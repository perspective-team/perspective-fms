-- migrate:up
-- Plan hauling bulanan dari Excel klien, internal dan external terpisah. Satu schema per site, jadi tanpa kolom site.
-- reported_ton = aktual menurut klien (kolom "Actual Prod"), bukan hitungan ritase FMS. NULL = belum ada.
CREATE TABLE haul_plan (
  month date NOT NULL CHECK (extract(day FROM month) = 1),
  haul_type text NOT NULL CHECK (haul_type IN ('internal', 'external')),
  plan_ton numeric(12,2) NOT NULL CHECK (plan_ton > 0),
  reported_ton numeric(12,2),
  updated_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (month, haul_type)
);

-- migrate:down
DROP TABLE haul_plan;
