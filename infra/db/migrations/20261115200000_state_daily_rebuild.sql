-- migrate:up
-- Ringkasan lama bisa beku dengan hari yang belum lengkap (dulu diringkas sebelum backlog worker habis, tidak
-- pernah dihitung ulang). Dikosongkan sekali; worker dan seed mengisi ulang otomatis dari unit_state_log.
TRUNCATE unit_state_daily;

-- migrate:down
SELECT 1;
