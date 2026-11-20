/**
 * Catatan cuaca (weather_log) dan standby di jam hujan (S_hujan), dipakai worker (KPI shift), Ringkasan/Laporan,
 * dan detail unit. Rumus di packages/domain (weather.ts, time-model.ts), lihat docs/03-domain-mining.md bagian 3.
 */
import { rainSeconds, rainWindows, type WeatherSpan } from '@fms/domain'
import type { WeatherCondition } from '@fms/shared'
import type { Db } from '../client'
import { stateSeconds } from './state-daily'

/** Catatan cuaca yang menyentuh [from, to), termasuk yang masih berjalan, urut waktu. */
export async function weatherSpans(sql: Db, from: Date, to: Date) {
  return sql<(WeatherSpan & { condition: WeatherCondition })[]>`
    SELECT started_at, ended_at, condition FROM weather_log
    WHERE started_at < ${to} AND (ended_at IS NULL OR ended_at > ${from})
    ORDER BY started_at`
}

/**
 * Jam hujan di [from, to) plus detik standby per unit yang jatuh di dalamnya. Tiap potongan hujan dihitung lewat
 * `stateSeconds` (interval mentah per index), jadi tidak memindai seluruh unit_state_log.
 */
export async function rainTime(sql: Db, from: Date, to: Date, unitId?: string) {
  const spans = await weatherSpans(sql, from, to)
  const rainS = rainSeconds(spans, from, to)
  const windows = rainWindows(spans, from, to)
  if (windows.length === 0) return { rainS, standby: [] }
  // fragment tetap dibungkus objek: fragment postgres thenable, kalau di-await langsung ikut dijalankan
  const parts = await Promise.all(windows.map((w) => stateSeconds(sql, w.from, w.to)))
  const src = parts.map((p) => sql`${p.query}`).reduce((a, b) => sql`${a} UNION ALL ${b}`)
  const standby = await sql<{ unitId: string; cls: string; seconds: number }[]>`
    SELECT s.unit_id, u.class AS cls, sum(s.seconds)::float8 AS seconds
    FROM (${src}) s JOIN unit u ON u.id = s.unit_id
    WHERE s.status = 'standby' ${unitId ? sql`AND s.unit_id = ${unitId}` : sql``}
    GROUP BY 1, 2`
  return { rainS, standby }
}
