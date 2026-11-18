-- migrate:up
-- Feedback meeting 8 Nov (D-11/12): istilah lapangan klien "Area Front" dan "Area Disposal".
UPDATE geofence SET name = 'Area Front ' || substr(name, length('Area Muat ') + 1)
 WHERE name LIKE 'Area Muat %';
UPDATE geofence SET name = 'Area Disposal ' || substr(name, length('Area Dumping ') + 1)
 WHERE name LIKE 'Area Dumping %';

-- migrate:down
UPDATE geofence SET name = 'Area Muat ' || substr(name, length('Area Front ') + 1)
 WHERE name LIKE 'Area Front %';
UPDATE geofence SET name = 'Area Dumping ' || substr(name, length('Area Disposal ') + 1)
 WHERE name LIKE 'Area Disposal %';
