-- Mendaftarkan site di core (psql -v site=<id> -v sitejson=<isi site.json>). Nomor Redis: yang terkecil yang kosong.
INSERT INTO core.site (id, name, redis_db, sort)
SELECT :'site', (:'sitejson')::jsonb->'site'->>'name',
       (SELECT min(g) FROM generate_series(1, 15) g WHERE g NOT IN (SELECT redis_db FROM core.site)),
       (SELECT count(*) FROM core.site)
ON CONFLICT (id) DO NOTHING;
