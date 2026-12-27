-- migrate:up
-- Koreksi HM terakhir dari control room: HM sesi yang dicatat sebelum jam ini tidak lagi jadi batas bawah HM unit
ALTER TABLE unit ADD COLUMN hm_set numeric(10,1), ADD COLUMN hm_set_at timestamptz;

-- migrate:down
ALTER TABLE unit DROP COLUMN hm_set, DROP COLUMN hm_set_at;
