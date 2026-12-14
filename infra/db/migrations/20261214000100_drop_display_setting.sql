-- migrate:up
-- Meeting 11 Des: satu waktu tanpa konversi. Pilihan zona waktu tampilan (Pengaturan > Umum) dihapus, semua jam
-- memakai zona site profil aktif. Baris lama `display` tidak dibaca lagi: dibuang, dan kuncinya tidak boleh lagi.
DELETE FROM site_setting WHERE key = 'display';
ALTER TABLE site_setting DROP CONSTRAINT site_setting_key_check;
ALTER TABLE site_setting ADD CONSTRAINT site_setting_key_check CHECK (key IN ('rules', 'targets', 'site_profile'));

-- migrate:down
-- pilihan zona lama tidak dikembalikan: tanpa baris `display` aplikasi lama memakai zona site (perilaku bawaan)
ALTER TABLE site_setting DROP CONSTRAINT site_setting_key_check;
ALTER TABLE site_setting ADD CONSTRAINT site_setting_key_check
  CHECK (key IN ('rules', 'targets', 'display', 'site_profile'));
