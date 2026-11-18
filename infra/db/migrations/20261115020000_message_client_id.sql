-- migrate:up
-- Audit #17: kirim ulang pesan/broadcast (sinyal putus, ketuk dua kali) tidak menggandakan pesan.
-- Klien membuat id sekali per pesan dan memakainya ulang saat retry.
ALTER TABLE message ADD COLUMN client_id text CHECK (length(client_id) <= 64);
CREATE UNIQUE INDEX message_client_id_key ON message (conversation_id, client_id) WHERE client_id IS NOT NULL;

-- migrate:down
DROP INDEX message_client_id_key;
ALTER TABLE message DROP COLUMN client_id;
