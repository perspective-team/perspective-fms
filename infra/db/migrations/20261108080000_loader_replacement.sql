-- migrate:up
-- Cari pengganti excavator: excavator pengganti memuat fleet selama excavator aslinya breakdown,
-- lalu dikembalikan persis (alat muat, area muat, kalibrasi). Satu penggantian terbuka per breakdown dan per fleet.
CREATE TABLE loader_replacement (
  id                  bigserial PRIMARY KEY,
  breakdown_id        bigint NOT NULL REFERENCES breakdown(id),
  fleet_id            text NOT NULL REFERENCES fleet(id),
  broken_unit_id      text NOT NULL REFERENCES unit(id),
  replacement_unit_id text NOT NULL REFERENCES unit(id),
  -- fleet aktif asal excavator pengganti (dinonaktifkan saat diganti), null = excavator bebas
  donor_fleet_id      text REFERENCES fleet(id),
  -- area muat milik excavator pengganti yang dilepas sementara (loader_unit_id null)
  freed_area_ids      text[] NOT NULL DEFAULT '{}',
  prev_calibration    jsonb NOT NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  created_by          text REFERENCES app_user(id),
  returned_at         timestamptz,
  returned_by         text REFERENCES app_user(id)
);
CREATE UNIQUE INDEX loader_replacement_open_breakdown_key ON loader_replacement (breakdown_id) WHERE returned_at IS NULL;
CREATE UNIQUE INDEX loader_replacement_open_fleet_key ON loader_replacement (fleet_id) WHERE returned_at IS NULL;

-- migrate:down
DROP TABLE IF EXISTS loader_replacement;
