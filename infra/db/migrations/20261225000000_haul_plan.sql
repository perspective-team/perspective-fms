-- migrate:up
-- Laporan hauling internal/eksternal (permintaan klien MBMA, 24 Des). Ritase ikut kelompok fleet-nya, waktu unit
-- dan BBM dibagi menurut jarak angkut unit itu di tiap kelompok; kelompok unit dipakai kalau truk belum punya ritase.
-- NULL = site tanpa pembagian (bka, wbn), laporannya tetap satu.
ALTER TABLE unit ADD COLUMN haul_group text CHECK (haul_group IN ('internal', 'external'));
ALTER TABLE fleet ADD COLUMN haul_group text CHECK (haul_group IN ('internal', 'external'));

-- Plan bulanan per kelompok, diisi dari import Excel (Pengaturan > Plan bulanan). Import ulang menimpa.
CREATE TABLE haul_plan (
  haul_group        text NOT NULL CHECK (haul_group IN ('internal', 'external')),
  month             date NOT NULL CHECK (extract(day FROM month) = 1),
  production_ton    numeric(14,2) NOT NULL CHECK (production_ton >= 0),
  distance_m        numeric(10,1) CHECK (distance_m >= 0),
  fuel_l            numeric(14,2) CHECK (fuel_l >= 0),
  fuel_ratio        numeric(10,6) CHECK (fuel_ratio >= 0),      -- liter per ton km
  ewh_h             numeric(12,2) CHECK (ewh_h >= 0),
  pa_units          numeric(8,2) CHECK (pa_units >= 0),         -- jumlah unit, bukan persen
  ua_units          numeric(8,2) CHECK (ua_units >= 0),         -- jumlah unit, bukan persen
  rain_h            numeric(8,2) CHECK (rain_h >= 0),
  fog_h             numeric(8,2) CHECK (fog_h >= 0),
  slippery_h        numeric(8,2) CHECK (slippery_h >= 0),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  updated_by        text REFERENCES app_user(id),
  PRIMARY KEY (haul_group, month)
);

-- migrate:down
DROP TABLE haul_plan;
ALTER TABLE fleet DROP COLUMN haul_group;
ALTER TABLE unit DROP COLUMN haul_group;
