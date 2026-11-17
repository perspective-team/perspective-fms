-- migrate:up
-- Versi baris untuk Master Data: form edit mengirim updated_at saat dibuka, beda = 409 (tidak menimpa admin lain).
ALTER TABLE unit ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE operator ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();

-- migrate:down
ALTER TABLE operator DROP COLUMN updated_at;
ALTER TABLE unit DROP COLUMN updated_at;
