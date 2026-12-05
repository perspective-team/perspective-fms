-- migrate:up
CREATE TABLE site_basemap (
  id text PRIMARY KEY CHECK (id ~ '^BM-[0-9]{4,}$'),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  source_name text NOT NULL,
  source_kind text NOT NULL CHECK (source_kind IN ('pdf','tiff')),
  source_bytes bigint NOT NULL CHECK (source_bytes > 0 AND source_bytes <= 1073741824),
  parts_total int NOT NULL CHECK (parts_total BETWEEN 1 AND 128),
  status text NOT NULL CHECK (status IN ('uploading','queued','processing','ready','failed')),
  error_code text,
  bounds geometry(Polygon, 4326),
  min_zoom smallint, max_zoom smallint, tiles_bytes bigint,
  is_active boolean NOT NULL DEFAULT false,
  created_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT is_active OR status = 'ready')
);
CREATE UNIQUE INDEX site_basemap_one_active ON site_basemap ((true)) WHERE is_active;
CREATE SEQUENCE site_basemap_seq;
CREATE TABLE site_overlay (
  id text PRIMARY KEY CHECK (id ~ '^OV-[0-9]{4,}$'),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  source_name text NOT NULL, epsg int NOT NULL,
  features jsonb NOT NULL, line_count int NOT NULL, point_count int NOT NULL,
  elev_min real, elev_max real,
  bounds geometry(Polygon, 4326) NOT NULL,
  is_visible boolean NOT NULL DEFAULT true,
  created_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE SEQUENCE site_overlay_seq;
-- migrate:down
DROP TABLE site_overlay; DROP SEQUENCE site_overlay_seq;
DROP TABLE site_basemap; DROP SEQUENCE site_basemap_seq;
