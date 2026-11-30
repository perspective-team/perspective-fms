-- migrate:up
-- Template P2H per kelas unit (Fase 7 rencana nikel WBN). Diisi seed dari form klien
-- (FR.STM.MO-001 ADT, FR.STM.MO-002 DT/WT/FT/ST/MH, form 2017 Excavator & Dozer/MG/WL/VB) dan checklist lama.
-- Jawaban tetap di operator_session.p2h (jsonb, key = item_key).
-- danger_code: AA = rusak berarti unit tidak boleh jalan; A = boleh jalan, perbaiki dalam 1 x 24 jam;
-- B dan C = kode form lama (2017).
CREATE TABLE p2h_template (
  id           text PRIMARY KEY,                            -- ADT-R003
  doc_no       text,                                        -- FR.STM.MO-001
  revision     text,                                        -- 003
  title        text NOT NULL,
  unit_classes text[] NOT NULL CHECK (cardinality(unit_classes) > 0),
  notes        jsonb NOT NULL DEFAULT '[]',                 -- catatan kaki form: ["Kode AA: ..."]
  is_active    boolean NOT NULL DEFAULT true,
  sort         smallint NOT NULL DEFAULT 0
);

CREATE TABLE p2h_item (
  template_id   text NOT NULL REFERENCES p2h_template(id) ON DELETE CASCADE,
  item_key      text NOT NULL,                              -- kunci jawaban di operator_session.p2h
  section_code  text,                                       -- A / B / C
  section_title text,
  sort          smallint NOT NULL DEFAULT 0,
  label         text NOT NULL,
  pic           text,                                       -- penanggung jawab (Operator, Mekanik)
  danger_code   text NOT NULL CHECK (danger_code IN ('AA', 'A', 'B', 'C')),
  PRIMARY KEY (template_id, item_key)
);

-- migrate:down
DROP TABLE p2h_item;
DROP TABLE p2h_template;
