/**
 * Jejak dump truck: titik telemetri dibulatkan ke sel grid, pasangan titik berurutan per unit (jeda <= 30 s,
 * sel berbeda) jadi ruas, digabung per ruas. Jam yang sudah tutup diringkas ke `trail_hourly` oleh worker (tiap
 * 5 menit), jadi halaman jejak cuma membaca pinggir jendela dari telemetri mentah.
 */
import { HAULER_CLASSES } from '@fms/shared'
import type { Db, DbTx } from '../client'

/** Sel grid per derajat: 0,0001 derajat (sekitar 11 m di lintang site). 24 jam seed < 15.000 ruas. */
export const TRAIL_GRID = 10_000

/**
 * Ruas antar dua sel grid (bilangan bulat, sel / TRAIL_GRID = derajat), arah dinormalkan, `n` = jumlah lintasan.
 * `nu` = jumlah unit yang lewat, `units` = maks 3 unit tersering, `fleets` = fleet unit itu (tanpa NULL).
 */
export type TrailRow = {
  x1: number
  y1: number
  x2: number
  y2: number
  n: number
  nu: number
  units: string[]
  /** lintasan per unit di `units` (urutan sama) */
  unitN: number[]
  fleets: string[]
  /**
   * Ujung garis untuk peta [lon1, lat1, lon2, lat2]: sel / TRAIL_GRID, digeser ke titik terdekat di road kalau sel itu
   * dekat road, supaya garis tidak bertangga di zoom dekat. Sel yang sama selalu jatuh ke titik yang sama.
   */
  pts: [number, number, number, number]
}

const H = 3_600_000
const GAP_MS = 30_000
/** Jam baru diringkas 5 menit setelah tutup, supaya telemetri telat sempat masuk. */
const GRACE_MS = 5 * 60_000
/** Jam ke belakang yang rollup-nya dijaga (jendela jejak terlama 7 hari, lebih lama dari retensi telemetri). */
const KEEP_HOURS = 7 * 24 + 2

type Sql = Db | DbTx

/**
 * Query jejak tanpa JIT: perkiraan biayanya tinggi (tempel ke road per titik), JIT Postgres lalu menghabiskan 2 sampai
 * 4,5 s untuk kompilasi padahal querynya sendiri < 0,5 s. Di dalam transaksi yang sudah ada, SET LOCAL berlaku sampai akhir.
 */
async function noJit<T>(sql: Sql, fn: (tx: DbTx) => Promise<T>): Promise<T> {
  const run = async (tx: DbTx) => {
    await tx`SET LOCAL jit = off`
    return fn(tx)
  }
  // objek transaksi juga punya `begin`, cuma transaksi yang punya `savepoint`
  return 'savepoint' in sql ? run(sql as DbTx) : ((sql as Db).begin(run) as Promise<T>)
}

/**
 * Titik sejauh ini dari road aktif ditempel ke road (derajat, ~20 m).
 * shortcut: derajat = meter cuma dekat khatulistiwa (site sekarang di lintang < 2), pakai geography kalau ada site jauh dari situ.
 */
const SNAP_DEG = 0.00018
/** Jarak titik saat ruas road dipecah (derajat, ~5,5 m = setengah sel), jadi sel berurutan selalu bertetangga. */
const STEP_DEG = 0.00005

/**
 * Ruas `(unit_id, fleet_id, x1, y1, x2, y2)` yang titik keduanya di [from, to); titik pertama boleh sampai 30 s sebelum
 * `from`, jadi jam yang dipotong tidak kehilangan ruas di batasnya. Fleet = penugasan aktif saat titik kedua.
 * Titik dekat road ditempel ke road terdekat; dua titik berurutan di road yang sama jadi potongan road itu (ikut
 * tikungan, dipecah per sel), selain itu garis lurus antar titik.
 */
function edges(sql: Sql, from: Date, to: Date) {
  return sql`
    WITH p AS (
      SELECT t.unit_id, t.ts, fa.fleet_id, r.id AS rid, r.f, coalesce(r.g, t.geom) AS g
      FROM telemetry t JOIN unit u ON u.id = t.unit_id
      LEFT JOIN fleet_assignment fa ON fa.unit_id = t.unit_id
        AND t.ts >= fa.started_at AND (fa.ended_at IS NULL OR t.ts < fa.ended_at)
      LEFT JOIN LATERAL (
        SELECT rs.id, ST_LineLocatePoint(rs.geom, t.geom) AS f, ST_ClosestPoint(rs.geom, t.geom) AS g
        FROM road_segment rs WHERE rs.is_active AND ST_DWithin(rs.geom, t.geom, ${SNAP_DEG})
        ORDER BY rs.geom <-> t.geom LIMIT 1
      ) r ON true
      WHERE u.class = ANY(${HAULER_CLASSES}::text[]) AND t.ts >= ${new Date(from.getTime() - GAP_MS)} AND t.ts < ${to}
    ), s AS (
      SELECT unit_id, ts, fleet_id, rid, f, g,
             lag(rid) OVER w AS prid, lag(f) OVER w AS pf, lag(g) OVER w AS pg, ts - lag(ts) OVER w AS gap
      FROM p WINDOW w AS (PARTITION BY unit_id ORDER BY ts)
    ), e AS (
      SELECT s.unit_id, s.fleet_id,
             round(ST_X(ST_StartPoint(v.geom)) * ${TRAIL_GRID})::int AS px,
             round(ST_Y(ST_StartPoint(v.geom)) * ${TRAIL_GRID})::int AS py,
             round(ST_X(ST_EndPoint(v.geom)) * ${TRAIL_GRID})::int AS gx,
             round(ST_Y(ST_EndPoint(v.geom)) * ${TRAIL_GRID})::int AS gy
      FROM s LEFT JOIN road_segment rs ON rs.id = s.rid AND s.rid = s.prid,
           ST_DumpSegments(ST_RemoveRepeatedPoints(ST_SnapToGrid(CASE WHEN rs.id IS NOT NULL
             THEN ST_Segmentize(ST_LineSubstring(rs.geom, least(s.pf, s.f), greatest(s.pf, s.f)), ${STEP_DEG})
             ELSE ST_MakeLine(s.pg, s.g) END, ${1 / TRAIL_GRID}))) v
      WHERE s.ts >= ${from} AND s.gap <= interval '30 seconds'
    )
    SELECT unit_id, fleet_id,
           CASE WHEN (px, py) < (gx, gy) THEN px ELSE gx END AS x1,
           CASE WHEN (px, py) < (gx, gy) THEN py ELSE gy END AS y1,
           CASE WHEN (px, py) < (gx, gy) THEN gx ELSE px END AS x2,
           CASE WHEN (px, py) < (gx, gy) THEN gy ELSE py END AS y2
    FROM e WHERE (px, py) <> (gx, gy)`
}

/**
 * Isi rollup jam yang sudah tutup dan belum ada (26 jam terakhir), buang yang lebih tua. Aman diulang.
 * Jam tanpa data tidak punya baris, jadi dicek ulang tiap run (murah: tidak ada telemetri di rentang itu).
 * Hasil: jumlah jam yang dihitung.
 */
export async function refreshTrailHourly(sql: Db, now: Date): Promise<number> {
  const last = Math.floor((now.getTime() - GRACE_MS) / H) * H
  const first = last - KEEP_HOURS * H
  const done = await sql<{ h: Date }[]>`
    SELECT DISTINCT hour_start AS h FROM trail_hourly
    WHERE hour_start >= ${new Date(first)} AND hour_start < ${new Date(last)}`
  const have = new Set(done.map((r) => r.h.getTime()))
  let n = 0
  for (let h = first; h < last; h += H) {
    if (have.has(h)) continue
    await noJit(
      sql,
      (tx) => tx`
      INSERT INTO trail_hourly (hour_start, unit_id, fleet_id, x1, y1, x2, y2, n)
      SELECT ${new Date(h)}, unit_id, fleet_id, x1, y1, x2, y2, count(*)::int
      FROM (${edges(tx, new Date(h), new Date(h + H))}) e
      GROUP BY 2, 3, 4, 5, 6, 7
      ON CONFLICT DO NOTHING`,
    )
    n++
  }
  await sql`DELETE FROM trail_hourly WHERE hour_start < ${new Date(first)}`
  return n
}

/**
 * Jejak [from, to), opsional satu fleet: jam penuh yang sudah diringkas dari rollup, sisanya dari telemetri.
 * `cell` > 1 = sel digabung `cell` x `cell` (jendela panjang: ruas lebih sedikit, respon tetap kecil); ruas yang
 * kedua ujungnya jatuh di sel gabungan yang sama dibuang, sambungan antar sel tetap utuh.
 */
export async function trailSegments(
  db: Sql,
  from: Date,
  to: Date,
  fleetId: string | null,
  cell = 1,
): Promise<TrailRow[]> {
  return noJit(db, (sql) => trailIn(sql, from, to, fleetId, cell))
}

async function trailIn(
  sql: DbTx,
  from: Date,
  to: Date,
  fleetId: string | null,
  cell: number,
): Promise<TrailRow[]> {
  const raw = (lo: Date, hi: Date) =>
    sql`SELECT unit_id, fleet_id, x1, y1, x2, y2, 1 AS n FROM (${edges(sql, lo, hi)}) r`
  const h0 = Math.ceil(from.getTime() / H) * H
  const h1 = Math.floor(to.getTime() / H) * H
  const [span] =
    h1 > h0
      ? await sql<{ cs: Date | null; cm: Date | null }[]>`
          SELECT min(hour_start) AS cs, max(hour_start) AS cm FROM trail_hourly
          WHERE hour_start >= ${new Date(h0)} AND hour_start < ${new Date(h1)}`
      : []
  const parts = [raw(from, to)]
  if (span?.cs && span.cm) {
    const cs = span.cs
    const ce = new Date(span.cm.getTime() + H)
    parts.splice(
      0,
      1,
      sql`
      SELECT unit_id, fleet_id, x1, y1, x2, y2, n FROM trail_hourly
      WHERE hour_start >= ${cs} AND hour_start < ${ce}`,
    )
    if (from < cs) parts.push(raw(from, cs))
    if (ce < to) parts.push(raw(ce, to))
  }
  const all = parts.reduce((a, b) => sql`${a} UNION ALL ${b}`)
  return sql<TrailRow[]>`
    WITH c AS (
      SELECT unit_id, fleet_id, n,
             floor(x1::float8 / ${cell})::int * ${cell} AS a, floor(y1::float8 / ${cell})::int * ${cell} AS b,
             floor(x2::float8 / ${cell})::int * ${cell} AS c, floor(y2::float8 / ${cell})::int * ${cell} AS d
      FROM (${all}) e
      WHERE ${fleetId ? sql`fleet_id = ${fleetId}` : sql`true`}
    ), s AS (
      SELECT unit_id, fleet_id, n,
             CASE WHEN (a, b) <= (c, d) THEN a ELSE c END AS x1, CASE WHEN (a, b) <= (c, d) THEN b ELSE d END AS y1,
             CASE WHEN (a, b) <= (c, d) THEN c ELSE a END AS x2, CASE WHEN (a, b) <= (c, d) THEN d ELSE b END AS y2
      FROM c WHERE (a, b) <> (c, d)
    ), u AS (
      SELECT x1, y1, x2, y2, unit_id, min(fleet_id) AS fleet_id, sum(n) AS n
      FROM s GROUP BY x1, y1, x2, y2, unit_id
    ), f AS (
      SELECT x1, y1, x2, y2, sum(n)::int AS n, count(*)::int AS nu,
             (array_agg(unit_id ORDER BY n DESC, unit_id))[1:6] AS units,
             (array_agg(n::int ORDER BY n DESC, unit_id))[1:6] AS unit_n,
             coalesce(array_agg(DISTINCT fleet_id) FILTER (WHERE fleet_id IS NOT NULL), '{}') AS fleets
      FROM u GROUP BY x1, y1, x2, y2
    ), k AS (
      SELECT DISTINCT v.x, v.y, ST_SetSRID(ST_MakePoint(v.x::float8 / ${TRAIL_GRID}, v.y::float8 / ${TRAIL_GRID}), 4326) AS g
      FROM f, LATERAL (VALUES (x1, y1), (x2, y2)) v(x, y)
    ), p AS (
      SELECT k.x, k.y, coalesce(r.g, k.g) AS g FROM k LEFT JOIN LATERAL (
        SELECT ST_ClosestPoint(rs.geom, k.g) AS g FROM road_segment rs
        WHERE rs.is_active AND ST_DWithin(rs.geom, k.g, ${cell / TRAIL_GRID})
        ORDER BY rs.geom <-> k.g LIMIT 1
      ) r ON true
    )
    SELECT f.*, ARRAY[ST_X(p1.g), ST_Y(p1.g), ST_X(p2.g), ST_Y(p2.g)] AS pts
    FROM f JOIN p p1 ON p1.x = f.x1 AND p1.y = f.y1 JOIN p p2 ON p2.x = f.x2 AND p2.y = f.y2
    ORDER BY x1, y1, x2, y2`
}
