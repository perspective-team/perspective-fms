import 'server-only'
import type { MaterialUnit } from '@fms/shared'
import { loadSiteConfig } from '@fms/shared/config'
import { db } from '../../db'
import type { RawP2h } from '../attendance/attendance.rows'

export type UnitProduction = {
  ritase: number
  volume: number
  materialUnit: MaterialUnit | null
  avgCycleS: number | null
  queueLoadS: number | null
  loadS: number | null
  haulS: number | null
  queueDumpS: number | null
  dumpS: number | null
  returnS: number | null
}

/** Produksi satu unit di [from, to). Excavator (`asLoader`) = ritase yang dimuatnya. Rata-rata per fase: null diabaikan. */
export async function unitProduction(
  unitId: string,
  from: Date,
  to: Date,
  asLoader: boolean,
): Promise<UnitProduction> {
  const sql = db()
  const [r] = await sql<UnitProduction[]>`
    SELECT count(*)::int AS ritase, coalesce(sum(c.payload), 0)::float8 AS volume, max(m.unit) AS material_unit,
           avg(c.total_s) FILTER (WHERE c.total_s < ${loadSiteConfig().rules.ritase.max_cycle_min * 60})::float8 AS avg_cycle_s,
           avg(c.queue_load_s)::float8 AS queue_load_s, avg(c.load_s)::float8 AS load_s,
           avg(c.haul_s)::float8 AS haul_s, avg(c.queue_dump_s)::float8 AS queue_dump_s,
           avg(c.dump_s)::float8 AS dump_s, avg(c.return_s)::float8 AS return_s
    FROM cycle c JOIN material m ON m.code = c.material_code
    WHERE ${sql(asLoader ? 'c.loader_unit_id' : 'c.unit_id')} = ${unitId}
      AND c.dump_end_at >= ${from} AND c.dump_end_at < ${to} AND c.status <> 'suspect'`
  if (!r) throw new Error('agregat produksi kosong')
  return r
}

/** Sesi operator di unit yang beririsan dengan [from, to), terbaru dulu. */
export async function sessionsForUnit(unitId: string, from: Date, to: Date, limit = 100) {
  return db()<
    {
      id: number
      loginAt: Date
      logoutAt: Date | null
      operatorName: string
      p2h: RawP2h
      fitRisks: string[] | null
    }[]
  >`
    SELECT s.id, s.login_at, s.logout_at, o.full_name AS operator_name, s.p2h, fc.risks AS fit_risks
    FROM operator_session s
    JOIN operator o ON o.id = s.operator_id
    LEFT JOIN fit_check fc ON fc.session_id = s.id
    WHERE s.unit_id = ${unitId} AND s.login_at < ${to} AND coalesce(s.logout_at, ${to}) > ${from}
    ORDER BY s.login_at DESC
    LIMIT ${limit}`
}

/** Ritase dan volume per hari produksi. */
export async function unitDaily(unitId: string, from: Date, to: Date, asLoader: boolean) {
  const sql = db()
  return sql<{ date: string; ritase: number; volume: number }[]>`
    SELECT shift_date AS date, count(*)::int AS ritase, sum(payload)::float8 AS volume
    FROM cycle
    WHERE ${sql(asLoader ? 'loader_unit_id' : 'unit_id')} = ${unitId}
      AND dump_end_at >= ${from} AND dump_end_at < ${to} AND status <> 'suspect'
    GROUP BY shift_date ORDER BY shift_date`
}
