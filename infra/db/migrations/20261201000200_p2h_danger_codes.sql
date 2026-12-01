-- migrate:up
-- Arti kode bahaya per template P2H. Form rev 003 (ADT, DT/WT/FT/ST/MH): AA = stop, A = perbaiki 1 x 24 jam.
-- Form 2017 (Excavator, Dozer/MG/WL/VB): A = stop, B = 1 shift, C = check mingguan. Kode yang sama beda arti,
-- jadi tablet membaca aksinya dari sini: {"AA": {"action": "stop", "label": "..."}}.
ALTER TABLE p2h_template ADD COLUMN danger_codes jsonb NOT NULL DEFAULT '{}';

-- migrate:down
ALTER TABLE p2h_template DROP COLUMN danger_codes;
