-- migrate:up
-- Master material: jenis (waste/product), status aktif, urutan, warna grafik, jejak ubah.
-- Waste wajib BCM, product TON atau WMT (rumus SR dan fuel ratio, docs/03-domain-mining.md).
ALTER TABLE material
  ADD COLUMN kind text NOT NULL DEFAULT 'product' CHECK (kind IN ('waste', 'product')),
  ADD COLUMN is_active boolean NOT NULL DEFAULT true,
  ADD COLUMN sort smallint NOT NULL DEFAULT 0,
  ADD COLUMN color text NOT NULL DEFAULT 'chart-1',
  ADD COLUMN updated_at timestamptz,
  ADD COLUMN updated_by text REFERENCES app_user(id);

-- isi dulu sebelum CHECK satuan: BCM = waste; urutan waste lalu kode (OB 1, COAL 2); warna ikut urutan
UPDATE material SET kind = 'waste' WHERE unit = 'BCM';
UPDATE material m SET sort = s.n, color = 'chart-' || ((s.n - 1) % 6 + 1)
FROM (SELECT code, row_number() OVER (ORDER BY (unit <> 'BCM'), code)::int AS n FROM material) s
WHERE s.code = m.code;

ALTER TABLE material ADD CONSTRAINT material_unit_kind_check
  CHECK ((kind = 'waste' AND unit = 'BCM') OR (kind = 'product' AND unit IN ('TON', 'WMT')));

-- Payload nominal truk per material (satuan material). Dulu di equipment_model.specs->'payload'.
CREATE TABLE model_payload (
  model_id      text NOT NULL REFERENCES equipment_model(id),
  material_code text NOT NULL REFERENCES material(code),
  payload       numeric(8,2) NOT NULL CHECK (payload > 0),
  PRIMARY KEY (model_id, material_code)
);

INSERT INTO model_payload (model_id, material_code, payload)
SELECT em.id, p.key, p.value::numeric
FROM equipment_model em
CROSS JOIN LATERAL jsonb_each_text(
  CASE WHEN jsonb_typeof(em.specs->'payload') = 'object' THEN em.specs->'payload' ELSE '{}'::jsonb END
) AS p(key, value)
WHERE EXISTS (SELECT 1 FROM material m WHERE m.code = p.key)
  AND p.value::numeric > 0;

-- migrate:down
DROP TABLE model_payload;
ALTER TABLE material DROP CONSTRAINT material_unit_kind_check;
ALTER TABLE material
  DROP COLUMN updated_by,
  DROP COLUMN updated_at,
  DROP COLUMN color,
  DROP COLUMN sort,
  DROP COLUMN is_active,
  DROP COLUMN kind;
