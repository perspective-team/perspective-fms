-- migrate:up
-- Waste boleh dicatat dalam ton (profil WBN: semua material ton). WMT tetap khusus product.
ALTER TABLE material DROP CONSTRAINT material_unit_kind_check;
ALTER TABLE material ADD CONSTRAINT material_unit_kind_check
  CHECK ((kind = 'waste' AND unit IN ('BCM', 'TON')) OR (kind = 'product' AND unit IN ('TON', 'WMT')));

-- migrate:down
ALTER TABLE material DROP CONSTRAINT material_unit_kind_check;
ALTER TABLE material ADD CONSTRAINT material_unit_kind_check
  CHECK ((kind = 'waste' AND unit = 'BCM') OR (kind = 'product' AND unit IN ('TON', 'WMT')));
