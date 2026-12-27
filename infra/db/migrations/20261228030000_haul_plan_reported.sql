-- migrate:up
-- Aktual sebulan menurut Excel klien (kolom "Actual Prod"), untuk tabel plan vs aktual 12 bulan di Performance.
-- Bukan hitungan ritase FMS. NULL = klien belum mengisi.
ALTER TABLE haul_plan ADD COLUMN reported_ton numeric(14,2) CHECK (reported_ton >= 0);

-- migrate:down
ALTER TABLE haul_plan DROP COLUMN reported_ton;
