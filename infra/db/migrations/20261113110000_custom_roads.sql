-- migrate:up
-- Jalan custom dari Site Editor (S4): asal data, status aktif, audit; titik di jalan (STA manual, nanti rambu).
ALTER TABLE road_node
  ADD COLUMN source text NOT NULL DEFAULT 'site' CHECK (source IN ('site','editor')),
  ADD COLUMN is_active boolean NOT NULL DEFAULT true,
  ADD COLUMN created_by text REFERENCES app_user(id),
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE road_segment
  ADD COLUMN source text NOT NULL DEFAULT 'site' CHECK (source IN ('site','editor')),
  ADD COLUMN is_active boolean NOT NULL DEFAULT true,
  ADD COLUMN created_by text REFERENCES app_user(id),
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE road_point (
  id              text PRIMARY KEY,                         -- STA-0001, RS-0001
  kind            text NOT NULL CHECK (kind IN ('sta','sign')),
  segment_id      text NOT NULL REFERENCES road_segment(id),
  offset_m        numeric(9,1) NOT NULL,                    -- dari from_node ruas
  direction       text NOT NULL DEFAULT 'both' CHECK (direction IN ('forward','reverse','both')),
  sign_type       text,
  speed_limit_kmh smallint,
  label           text,
  source          text NOT NULL DEFAULT 'editor' CHECK (source IN ('editor','dxf')),
  is_active       boolean NOT NULL DEFAULT true,
  props           jsonb NOT NULL DEFAULT '{}',
  geom            geometry(Point, 4326) NOT NULL,
  created_by      text REFERENCES app_user(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (sign_type <> 'speed_limit' OR speed_limit_kmh IS NOT NULL),
  CHECK ((kind = 'sta') = (sign_type IS NULL))
);
CREATE INDEX road_point_segment_idx ON road_point (segment_id);
CREATE INDEX road_point_geom_gix ON road_point USING gist (geom);

-- Kotak destination cuma dari ruas aktif (sama dengan S2, tambah `AND s.is_active`).
CREATE OR REPLACE FUNCTION fms_destination_box(gf_id text) RETURNS geometry LANGUAGE sql STABLE AS $$
  WITH w AS (
    SELECT geom AS g4326, ST_Transform(geom, 32750) AS g
    FROM geofence WHERE id = gf_id AND type IN ('loading', 'dumping')
  ),
  hits AS (
    SELECT seg, width_m, p.geom AS p, ST_LineLocatePoint(seg, p.geom) AS f, ST_Length(seg) AS len, w.g
    FROM w,
         LATERAL (
           SELECT ST_Transform(s.geom, 32750) AS seg, coalesce(s.width_m, 20) AS width_m
           FROM road_segment s WHERE ST_Intersects(s.geom, ST_Boundary(w.g4326)) AND s.is_active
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

-- migrate:down
CREATE OR REPLACE FUNCTION fms_destination_box(gf_id text) RETURNS geometry LANGUAGE sql STABLE AS $$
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
DROP TABLE road_point;
ALTER TABLE road_segment
  DROP COLUMN source, DROP COLUMN is_active, DROP COLUMN created_by, DROP COLUMN created_at, DROP COLUMN updated_at;
ALTER TABLE road_node
  DROP COLUMN source, DROP COLUMN is_active, DROP COLUMN created_by, DROP COLUMN created_at, DROP COLUMN updated_at;
