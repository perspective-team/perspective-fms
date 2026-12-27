-- migrate:up
-- Kiriman tablet yang membawa client id (status, breakdown, pesan cepat): hasilnya disimpan sekali per sesi, jadi kirim
-- ulang karena balasan hilang tidak pernah dijalankan dua kali. `recorded` = cuma catatan, tidak mengubah apa pun.
CREATE TABLE tablet_sync (
  session_id  bigint NOT NULL REFERENCES operator_session(id) ON DELETE CASCADE,
  client_id   text NOT NULL CHECK (length(client_id) <= 64),
  kind        text NOT NULL CHECK (kind IN ('status', 'breakdown', 'message')),
  payload     jsonb NOT NULL,
  at          timestamptz NOT NULL,                 -- jam operator menekan tombol (jam site, sudah dibatasi server)
  received_at timestamptz NOT NULL,                 -- jam site saat server menerima
  outcome     text NOT NULL CHECK (outcome IN ('applied', 'recorded', 'rejected')),
  code        text,
  message     text,
  PRIMARY KEY (session_id, client_id)
);

-- migrate:down
DROP TABLE tablet_sync;
