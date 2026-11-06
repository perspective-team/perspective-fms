-- migrate:up
-- Kode baru di data/master/delay-codes.json (6 Nov 2026): standby tambahan dan Idle tablet
-- (F = front, R = road, P = disposal; status unit tetap 'delay'). Server yang sudah jalan
-- mendapat kodenya lewat migration ini, tanpa make seed-prod yang mengganti seluruh isi DB.
-- make seed tetap mengisi ulang dari JSON, jadi nama di sini harus sama dengan JSON.
INSERT INTO delay_code (code, category, name) VALUES
  ('S11', 'standby', 'Demo'),
  ('S12', 'standby', 'Istirahat'),
  ('S13', 'standby', 'Sholat'),
  ('F01', 'delay', 'Front bergelombang'),
  ('F02', 'delay', 'Front licin'),
  ('F03', 'delay', 'Front sempit'),
  ('F04', 'delay', 'Front melorong'),
  ('F05', 'delay', 'Tinggi jenjang tidak standar'),
  ('F06', 'delay', 'Front lunak'),
  ('F07', 'delay', 'Front crowded'),
  ('F08', 'delay', 'Front berair'),
  ('F09', 'delay', 'Front miring'),
  ('R01', 'delay', 'Jalan bergelombang'),
  ('R02', 'delay', 'Jalan licin'),
  ('R03', 'delay', 'Jalan sempit'),
  ('R04', 'delay', 'Jalan berdebu/berkabut'),
  ('R05', 'delay', 'Jalan crowded'),
  ('P01', 'delay', 'Disposal bergelombang'),
  ('P02', 'delay', 'Disposal licin'),
  ('P03', 'delay', 'Disposal sempit'),
  ('P04', 'delay', 'Disposal lunak'),
  ('P05', 'delay', 'Disposal crowded'),
  ('P06', 'delay', 'Disposal berair')
ON CONFLICT (code) DO NOTHING;

-- migrate:down
-- Sengaja tidak menghapus: kode bisa sudah dipakai unit_state_log (FK), jadi rollback cukup
-- melewati migration ini. Hapus manual kalau memang belum pernah dipakai.
SELECT 1;
