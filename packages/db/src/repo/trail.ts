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
}

const H = 3_600_000
const GAP_MS = 30_000
/** Jam baru diringkas 5 menit setelah tutup, supaya telemetri telat sempat masuk. */
const GRACE_MS = 5 * 60_000
/** Jam ke belakang yang rollup-nya dijaga (jendela jejak terlama 7 hari, lebih lama dari retensi telemetri). */
const KEEP_HOURS = 7 * 24 + 2

type Sql = Db | DbTx

/**
 * Ruas `(unit_id, fleet_id, x1, y1, x2, y2)` yang titik keduanya di [from, to); titik pertama boleh sampai 30 s sebelum
 * `from`, jadi jam yang dipotong tidak kehilangan ruas di batasnya. Fleet = penugasan aktif saat titik kedua.
 */
function edges(sql: Sql, from: Date, to: Date) {
  return sql`
    WITH p AS (
      SELECT t.unit_id, t.ts, fa.fleet_id,
             round(ST_X(t.geom) * ${TRAIL_GRID})::int AS gx, round(ST_Y(t.geom) * ${TRAIL_GRID})::int AS gy
      FROM telemetry t JOIN unit u ON u.id = t.unit_id
      LEFT JOIN fleet_assignment fa ON fa.unit_id = t.unit_id
        AND t.ts >= fa.started_at AND (fa.ended_at IS NULL OR t.ts < fa.ended_at)
      WHERE u.class = ANY(${HAULER_CLASSES}::text[]) AND t.ts >= ${new Date(from.getTime() - GAP_MS)} AND t.ts < ${to}
    ), s AS (
      SELECT unit_id, ts, fleet_id, gx, gy, lag(gx) OVER w AS px, lag(gy) OVER w AS py, ts - lag(ts) OVER w AS gap
      FROM p WINDOW w AS (PARTITION BY unit_id ORDER BY ts)
    )
    SELECT unit_id, fleet_id,
           CASE WHEN (px, py) < (gx, gy) THEN px ELSE gx END AS x1,
           CASE WHEN (px, py) < (gx, gy) THEN py ELSE gy END AS y1,
           CASE WHEN (px, py) < (gx, gy) THEN gx ELSE px END AS x2,
           CASE WHEN (px, py) < (gx, gy) THEN gy ELSE py END AS y2
    FROM s WHERE ts >= ${from} AND gap <= interval '30 seconds' AND (px, py) <> (gx, gy)`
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
    await sql`
      INSERT INTO trail_hourly (hour_start, unit_id, fleet_id, x1, y1, x2, y2, n)
      SELECT ${new Date(h)}, unit_id, fleet_id, x1, y1, x2, y2, count(*)::int
      FROM (${edges(sql, new Date(h), new Date(h + H))}) e
      GROUP BY 2, 3, 4, 5, 6, 7
      ON CONFLICT DO NOTHING`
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
  sql: Sql,
  from: Date,
  to: Date,
  fleetId: string | null,
  cell = 1,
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
    )
    SELECT x1, y1, x2, y2, sum(n)::int AS n, count(*)::int AS nu,
           (array_agg(unit_id ORDER BY n DESC, unit_id))[1:6] AS units,
           (array_agg(n::int ORDER BY n DESC, unit_id))[1:6] AS unit_n,
           coalesce(array_agg(DISTINCT fleet_id) FILTER (WHERE fleet_id IS NOT NULL), '{}') AS fleets
    FROM u GROUP BY x1, y1, x2, y2 ORDER BY x1, y1, x2, y2`
}
