-- migrate:up
-- Papan Dispatch (tiap 20 detik per layar) dan hitungan batas hauler membaca perintah terbuka dan 2 jam terakhir.
-- Tanpa index keduanya membaca seluruh riwayat perintah.
CREATE INDEX dispatch_order_open_idx ON dispatch_order (created_at) WHERE status IN ('sent', 'acknowledged', 'in_progress');
CREATE INDEX dispatch_order_created_idx ON dispatch_order (created_at);

-- migrate:down
DROP INDEX dispatch_order_created_idx;
DROP INDEX dispatch_order_open_idx;
