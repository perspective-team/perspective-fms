-- migrate:up
-- HM breakdown boleh diisi/dikoreksi manual oleh dispatcher/mekanik (Abel 14 Nov: belum semua unit otomatis).
-- hm_source = 'auto' (telemetri) atau 'manual' (diisi orang di kartu Breakdown, nilai lama tercatat di audit_log).
ALTER TABLE breakdown
  ADD COLUMN hm_source text NOT NULL DEFAULT 'auto' CHECK (hm_source IN ('auto', 'manual'));

-- migrate:down
ALTER TABLE breakdown DROP COLUMN hm_source;
