-- migrate:up
-- Kehadiran operator: sesi punya asal (tablet asli atau operator simulasi yang ditulis worker) dan
-- index untuk query layar Kehadiran per shift. Kunci akses `attendance` ada di migration berikutnya
-- (mendarat bersama halamannya). Lihat docs/superpowers/specs/2026-11-07-kehadiran-design.md.
ALTER TABLE operator_session
  ADD COLUMN source text NOT NULL DEFAULT 'tablet' CHECK (source IN ('tablet', 'sim'));

CREATE INDEX operator_session_shift_idx ON operator_session (shift_date, shift_code);

-- migrate:down
DROP INDEX IF EXISTS operator_session_shift_idx;
ALTER TABLE operator_session DROP COLUMN source;
