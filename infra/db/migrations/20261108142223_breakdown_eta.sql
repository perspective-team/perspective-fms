-- migrate:up
-- Estimasi unit ready yang diisi dispatcher setelah info mekanik (feedback D-13). Kosong = kartu memakai
-- perkiraan perbaikan dari kategori (MTTR). Riwayat perubahan ada di audit_log (action breakdown.eta).
ALTER TABLE breakdown
  ADD COLUMN ready_eta_at     timestamptz,
  ADD COLUMN ready_eta_by     text REFERENCES app_user(id),
  ADD COLUMN ready_eta_set_at timestamptz;

-- migrate:down
ALTER TABLE breakdown
  DROP COLUMN ready_eta_set_at,
  DROP COLUMN ready_eta_by,
  DROP COLUMN ready_eta_at;
