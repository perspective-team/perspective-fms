-- migrate:up
-- Setiap P2H yang dikirim operator, satu baris per kiriman (docs/superpowers/specs/2026-12-30-p2h-approval-design.md).
-- `operator_session.p2h` tetap jadi P2H yang berlaku di sesi itu dan dikosongkan saat ditolak.
CREATE TABLE p2h_submission (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id      bigint NOT NULL REFERENCES operator_session(id) ON DELETE CASCADE,
  -- failed = ada temuan stop operasi: unit breakdown, tidak menunggu approval
  status          text NOT NULL CHECK (status IN ('pending', 'approved', 'rejected', 'failed')),
  operator_name   text NOT NULL,
  form            jsonb NOT NULL,                   -- isi beku: formulir, label, jawaban, HM
  submitted_at    timestamptz NOT NULL,
  decided_by      text,
  decided_by_name text,
  decided_at      timestamptz,
  reject_reason   text,
  token           text UNIQUE,                      -- isi QR, cuma ada kalau disetujui
  CHECK ((status = 'approved') = (token IS NOT NULL)),
  CHECK ((status = 'rejected') = (reject_reason IS NOT NULL)),
  CHECK ((status IN ('approved', 'rejected')) = (decided_at IS NOT NULL AND decided_by IS NOT NULL AND decided_by_name IS NOT NULL))
);
CREATE INDEX p2h_submission_session_idx ON p2h_submission (session_id, id DESC);
CREATE INDEX p2h_submission_pending_idx ON p2h_submission (submitted_at) WHERE status = 'pending';

-- migrate:down
DROP TABLE p2h_submission;
