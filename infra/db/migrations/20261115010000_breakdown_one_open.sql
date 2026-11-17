-- migrate:up
-- Audit #16: satu breakdown terbuka per unit (dua laporan bersamaan dulu bisa lolos cek "sudah ada?").
-- Sisa kembar lama (kalau ada): yang lebih lama ditutup pada saat laporan yang lebih baru masuk.
UPDATE breakdown a SET status = 'resolved', resolved_at = b.reported_at
  FROM breakdown b
 WHERE a.unit_id = b.unit_id AND a.status <> 'resolved' AND b.status <> 'resolved'
   AND (a.reported_at, a.id) < (b.reported_at, b.id);
CREATE UNIQUE INDEX breakdown_one_open ON breakdown (unit_id) WHERE status <> 'resolved';
DROP INDEX breakdown_open_idx;

-- migrate:down
CREATE INDEX breakdown_open_idx ON breakdown (status) WHERE status <> 'resolved';
DROP INDEX breakdown_one_open;
