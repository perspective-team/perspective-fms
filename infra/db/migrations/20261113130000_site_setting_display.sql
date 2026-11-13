-- migrate:up
-- Key baru 'display' = {timezone: 'Asia/Makassar'}: zona waktu tampilan (WIB/WITA/WIT) dari halaman Pengaturan.
-- Cuma tampilan; jam shift tetap waktu site (site.json).
ALTER TABLE site_setting DROP CONSTRAINT site_setting_key_check;
ALTER TABLE site_setting ADD CONSTRAINT site_setting_key_check CHECK (key IN ('rules', 'targets', 'display'));

-- migrate:down
DELETE FROM site_setting WHERE key = 'display';
ALTER TABLE site_setting DROP CONSTRAINT site_setting_key_check;
ALTER TABLE site_setting ADD CONSTRAINT site_setting_key_check CHECK (key IN ('rules', 'targets'));
