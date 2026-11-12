-- migrate:up
-- Geofence berpasangan: tiap area kerja (front `loading` / processor `dumping`) punya kotak kuning
-- `destination` di jalan masuk. Rumus kotak cuma ada di fungsi `fms_destination_box` (dipakai migration,
-- seed, dan service editor).
ALTER TABLE geofence DROP CONSTRAINT geofence_type_check;
ALTER TABLE geofence ADD CONSTRAINT geofence_type_check
  CHECK (type IN ('loading','dumping','checkpoint','speed_zone','restricted','facility','destination'));

ALTER TABLE geofence ADD COLUMN parent_id text REFERENCES geofence(id) ON DELETE CASCADE;
ALTER TABLE geofence ADD CONSTRAINT geofence_destination_parent_check
  CHECK ((type = 'destination') = (parent_id IS NOT NULL));
CREATE UNIQUE INDEX geofence_destination_parent_key ON geofence (parent_id) WHERE type = 'destination';

-- Kotak destination area kerja `gf_id`: ruas jalan yang memotong batas area, 80 m jalan ke arah luar dari
-- titik potong, buffer lebar jalan / 2 + 5 m ujung datar, dikurangi area kerja aktif dalam 200 m (termasuk
-- area itu sendiri). Hitungan meter di UTM 50S (32750). NULL = tidak ada jalan memotong atau hasil kosong.
-- Ruas pendek terpotong di ujung ruas (tidak menyambung ke ruas berikutnya), cukup untuk jalan masuk site.
CREATE FUNCTION fms_destination_box(gf_id text) RETURNS geometry LANGUAGE sql STABLE AS $$
  WITH w AS (
    SELECT geom AS g4326, ST_Transform(geom, 32750) AS g
    FROM geofence WHERE id = gf_id AND type IN ('loading', 'dumping')
  ),
  hits AS (
    SELECT seg, width_m, p.geom AS p, ST_LineLocatePoint(seg, p.geom) AS f, ST_Length(seg) AS len, w.g
    FROM w,
         LATERAL (
           SELECT ST_Transform(s.geom, 32750) AS seg, coalesce(s.width_m, 20) AS width_m
           FROM road_segment s WHERE ST_Intersects(s.geom, ST_Boundary(w.g4326))
         ) s,
         LATERAL ST_Dump(ST_Intersection(s.seg, ST_Boundary(w.g))) p
    WHERE ST_GeometryType(p.geom) = 'ST_Point'
  ),
  pieces AS (
    SELECT ST_Buffer(
             CASE WHEN ST_Contains(g, ST_LineInterpolatePoint(seg, least(f + 1 / len, 1)))
                  THEN ST_LineSubstring(seg, greatest(f - 80 / len, 0), f)
                  ELSE ST_LineSubstring(seg, f, least(f + 80 / len, 1)) END,
             width_m / 2.0 + 5, 'endcap=flat') AS b
    FROM hits WHERE len > 0
  ),
  box AS (
    SELECT ST_CollectionExtract(ST_Difference(
             (SELECT ST_Union(b) FROM pieces),
             (SELECT ST_Union(ST_Transform(o.geom, 32750))
              FROM geofence o, w
              WHERE o.type IN ('loading', 'dumping') AND (o.is_active OR o.id = gf_id)
                AND ST_DWithin(o.geom::geography, w.g4326::geography, 200))), 3) AS r
  )
  SELECT CASE WHEN r IS NULL OR ST_IsEmpty(r) THEN NULL ELSE ST_Multi(ST_Transform(r, 4326)) END FROM box
$$;

-- DB lama: kotak untuk semua area kerja yang dipotong jalan (seed memanggil `upsertDestinationBox`).
INSERT INTO geofence (id, name, type, parent_id, is_active, props, geom)
SELECT 'GF-DS-' || substr(g.id, 4), 'Destination ' || g.name, 'destination', g.id, true, '{"source":"auto"}', b
FROM geofence g, LATERAL fms_destination_box(g.id) b
WHERE g.type IN ('loading', 'dumping') AND b IS NOT NULL;

-- migrate:down
DELETE FROM geofence_event WHERE geofence_id IN (SELECT id FROM geofence WHERE type = 'destination');
DELETE FROM geofence WHERE type = 'destination';
DROP INDEX geofence_destination_parent_key;
ALTER TABLE geofence DROP CONSTRAINT geofence_destination_parent_check;
ALTER TABLE geofence DROP COLUMN parent_id;
ALTER TABLE geofence DROP CONSTRAINT geofence_type_check;
ALTER TABLE geofence ADD CONSTRAINT geofence_type_check
  CHECK (type IN ('loading','dumping','checkpoint','speed_zone','restricted','facility'));
DROP FUNCTION fms_destination_box(text);
