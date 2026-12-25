-- migrate:up
-- Jenis hauling area dumping (Ringkasan: tab Internal / External). MBMA: internal buang di TSP 15K, external di IMIP.
-- Site lain tidak punya dua area ini, jadi tidak ada baris yang berubah. Pilihan admin yang sudah ada tidak ditimpa.
UPDATE geofence SET props = props || '{"haul_type": "internal"}'
WHERE id = 'GF-DZ-TSP15' AND type = 'dumping' AND NOT props ? 'haul_type';
UPDATE geofence SET props = props || '{"haul_type": "external"}'
WHERE id = 'GF-DZ-IMIP' AND type = 'dumping' AND NOT props ? 'haul_type';

-- migrate:down
UPDATE geofence SET props = props - 'haul_type' WHERE props ? 'haul_type';
