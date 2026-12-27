-- migrate:up
-- Istilah layar diseragamkan (Abel 27 Des): kode delay dan pesan cepat bawaan ikut berubah.
-- Teks yang sudah diubah pengguna tidak disentuh, hanya baris yang isinya masih persis bawaan yang cocok.
UPDATE delay_code t SET name = v.baru
FROM (VALUES
  ('Standby due to Ready', 'Standby, unit siap'),
  ('Antri muat', 'Antre muat'),
  ('Antri buang', 'Antre buang'),
  ('Isi BBM', 'Isi fuel')
) v(lama, baru) WHERE t.name = v.lama;

UPDATE quick_message t SET text = v.baru
FROM (VALUES
  ('Antri lama di loading', 'Antre lama di loading'),
  ('Minta izin isi BBM', 'Minta izin isi fuel'),
  ('Kurangi kecepatan, perhatikan batas speed', 'Kurangi kecepatan, perhatikan batas kecepatan'),
  ('Isi BBM sekarang di Fuel Station', 'Isi fuel sekarang di Fuel Station')
) v(lama, baru) WHERE t.text = v.lama;

-- migrate:down
UPDATE delay_code t SET name = v.baru
FROM (VALUES
  ('Standby, unit siap', 'Standby due to Ready'),
  ('Antre muat', 'Antri muat'),
  ('Antre buang', 'Antri buang'),
  ('Isi fuel', 'Isi BBM')
) v(lama, baru) WHERE t.name = v.lama;

UPDATE quick_message t SET text = v.baru
FROM (VALUES
  ('Antre lama di loading', 'Antri lama di loading'),
  ('Minta izin isi fuel', 'Minta izin isi BBM'),
  ('Kurangi kecepatan, perhatikan batas kecepatan', 'Kurangi kecepatan, perhatikan batas speed'),
  ('Isi fuel sekarang di Fuel Station', 'Isi BBM sekarang di Fuel Station')
) v(lama, baru) WHERE t.text = v.lama;
