-- migrate:up
-- HM breakdown (docs/14 T-6, keputusan 11 Nov: otomatis, bukan diisi operator).
-- hm_at_report  = HM unit dari telemetri saat breakdown dilaporkan (dipakai work order mekanik)
-- hm_at_resolve = HM unit saat perbaikan selesai
-- engine_seconds = detik mesin hidup selama breakdown terbuka (mekanik menyalakan mesin saat perbaikan/tes)
ALTER TABLE breakdown
  ADD COLUMN hm_at_report numeric(10, 1),
  ADD COLUMN hm_at_resolve numeric(10, 1),
  ADD COLUMN engine_seconds integer CHECK (engine_seconds >= 0);

-- migrate:down
ALTER TABLE breakdown
  DROP COLUMN hm_at_report,
  DROP COLUMN hm_at_resolve,
  DROP COLUMN engine_seconds;
