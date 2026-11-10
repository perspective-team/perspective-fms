-- migrate:up
-- Master Data CRUD (feedback 25): kode delay bisa dinonaktifkan, pesan cepat pindah dari
-- data/master/quick-messages.json ke tabel supaya bisa diubah dari layar Master Data.
-- Isi awal = isi JSON (make seed juga mengisi dari JSON, jadi teks di sini harus sama).
ALTER TABLE delay_code ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS quick_message (
  code      text PRIMARY KEY,                               -- Q01 / C01 / BC01
  kind      text NOT NULL CHECK (kind IN ('operator_to_dispatcher','dispatcher_to_operator','broadcast')),
  text      text NOT NULL,                                  -- boleh berisi isian {loader} {lokasi} {jam}
  sort      smallint NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true
);

INSERT INTO quick_message (code, kind, text, sort) VALUES
  ('Q01', 'operator_to_dispatcher', 'Siap, laksanakan', 1),
  ('Q02', 'operator_to_dispatcher', 'Antri lama di loading', 2),
  ('Q03', 'operator_to_dispatcher', 'Jalan licin, mohon dicek', 3),
  ('Q04', 'operator_to_dispatcher', 'Ada material tumpah di jalan', 4),
  ('Q05', 'operator_to_dispatcher', 'Minta izin isi BBM', 5),
  ('Q06', 'operator_to_dispatcher', 'Unit kurang enak, minta dicek mekanik', 6),
  ('Q07', 'operator_to_dispatcher', 'Disposal penuh, butuh dozer', 7),
  ('Q08', 'operator_to_dispatcher', 'Visibilitas rendah', 8),
  ('Q09', 'operator_to_dispatcher', 'Selesai, siap kerja lagi', 9),
  ('C01', 'dispatcher_to_operator', 'Setelah dumping, pindah ke {loader}', 1),
  ('C02', 'dispatcher_to_operator', 'Kurangi kecepatan, perhatikan batas speed', 2),
  ('C03', 'dispatcher_to_operator', 'Isi BBM sekarang di Fuel Station', 3),
  ('C04', 'dispatcher_to_operator', 'Merapat ke Workshop', 4),
  ('C05', 'dispatcher_to_operator', 'Standby di tempat aman', 5),
  ('C06', 'dispatcher_to_operator', 'Lanjut kerja, kondisi aman', 6),
  ('C07', 'dispatcher_to_operator', 'Ikuti rute baru di layar', 7),
  ('C08', 'dispatcher_to_operator', 'Hati-hati, ada unit berhenti di {lokasi}', 8),
  ('BC01', 'broadcast', 'Hujan. Semua unit standby di tempat aman sampai ada info lanjut.', 1),
  ('BC02', 'broadcast', 'Jalan licin. Batas kecepatan HR-01 sementara 20 km/jam.', 2),
  ('BC03', 'broadcast', 'Peledakan jam {jam}. Kosongkan Pit Utara radius 500 m.', 3),
  ('BC04', 'broadcast', 'Ganti shift 15 menit lagi. Siapkan P2H.', 4),
  ('BC05', 'broadcast', 'ISHOMA bergilir sesuai jadwal grup.', 5),
  ('BC06', 'broadcast', 'Kondisi aman. Semua unit lanjut kerja.', 6)
ON CONFLICT (code) DO NOTHING;

-- migrate:down
DROP TABLE IF EXISTS quick_message;
ALTER TABLE delay_code DROP COLUMN IF EXISTS is_active;
