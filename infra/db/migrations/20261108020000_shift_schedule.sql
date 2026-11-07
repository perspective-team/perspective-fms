-- migrate:up
-- Jadwal shift berversi (menu Jam shift, developer). Satu baris = satu versi: berlaku mulai
-- effective_from, perpindahan dari versi sebelumnya lewat satu shift transisi
-- [transition_start, effective_from). Versi awal berlaku sejak awal waktu ('-infinity'), jadi data
-- lama tetap dihitung dengan jam 06:00 / 18:00. Aturan: packages/domain/src/shift.ts + shift-plan.ts.
-- Baris yang dibatalkan tetap disimpan (riwayat); unique cuma untuk baris aktif supaya jam yang sama
-- boleh disimpan lagi setelah dibatalkan.
CREATE TABLE shift_schedule (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  effective_from  timestamptz NOT NULL,
  transition_start timestamptz,
  ds_start        time NOT NULL,
  ns_start        time NOT NULL,
  ds_ishoma_start time NOT NULL,
  ns_ishoma_start time NOT NULL,
  created_by      text REFERENCES app_user(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  cancelled_at    timestamptz,
  cancelled_by    text REFERENCES app_user(id),
  CONSTRAINT shift_schedule_transition_check
    CHECK ((effective_from = '-infinity') = (transition_start IS NULL)),
  CONSTRAINT shift_schedule_transition_order_check
    CHECK (transition_start IS NULL OR transition_start < effective_from),
  CONSTRAINT shift_schedule_order_check CHECK (ds_start < ns_start),
  CONSTRAINT shift_schedule_step_check CHECK (
    extract(epoch FROM ds_start)::int % 900 = 0
    AND extract(epoch FROM ns_start)::int % 900 = 0
    AND extract(epoch FROM ds_ishoma_start)::int % 900 = 0
    AND extract(epoch FROM ns_ishoma_start)::int % 900 = 0
  )
);

CREATE UNIQUE INDEX shift_schedule_effective_from_key ON shift_schedule (effective_from)
  WHERE cancelled_at IS NULL;

INSERT INTO shift_schedule (effective_from, ds_start, ns_start, ds_ishoma_start, ns_ishoma_start)
VALUES ('-infinity', '06:00', '18:00', '11:30', '23:30');

-- migrate:down
DROP TABLE IF EXISTS shift_schedule;
