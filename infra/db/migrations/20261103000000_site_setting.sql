-- migrate:up
-- Pengaturan site yang diubah dari halaman Pengaturan (A16). Menimpa sebagian data/master/site.json.
-- key 'rules'   = {overspeed:{tolerance_kmh,min_duration_s}, idle:{min_minutes}, fuel:{...}, offline:{timeout_s}}
-- key 'targets' = {OB: 12500, COAL: 2000} (target per shift)
-- Dibaca worker saat start dan saat event rules_changed. Kosong = semua default site.json.
CREATE TABLE site_setting (
  key        text PRIMARY KEY CHECK (key IN ('rules', 'targets')),
  value      jsonb NOT NULL DEFAULT '{}',
  updated_by text REFERENCES app_user(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- migrate:down
DROP TABLE site_setting;
