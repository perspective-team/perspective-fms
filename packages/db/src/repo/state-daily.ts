/** Ringkasan unit_state_log per hari produksi (tabel unit_state_daily), dipakai worker, seed, dan laporan web. */
import { shiftAt, shiftByDate } from '@fms/domain'
import type { Db } from '../client'

const DAY_MS = 86_400_000
/** hari baru diringkas 1 jam setelah tutup, supaya data telat sempat masuk */
const GRACE_MS = 3_600_000

/** Awal hari produksi (shift siang 06.00 WITA) yang memuat `at`. */
export function productionDayStart(at: Date): Date {
  return shiftByDate(shiftAt(at).shiftDate, 'DS').start
}

/** Isi ringkasan untuk semua hari produksi yang sudah tutup dan belum ada. Aman diulang. Hasil: jumlah hari baru. */
export async function refreshStateDaily(sql: Db, now: Date): Promise<number> {
  const until = productionDayStart(new Date(now.getTime() - GRACE_MS))
  const [r] = await sql<{ last: Date | null; first: Date | null }[]>`
    SELECT (SELECT max(day_start) FROM unit_state_daily) AS last, (SELECT min(started_at) FROM unit_state_log) AS first`
  if (!r?.first) return 0
  const start = r.last ? new Date(r.last.getTime() + DAY_MS) : productionDayStart(r.first)
  const days = Math.round((until.getTime() - start.getTime()) / DAY_MS)
  if (days <= 0) return 0
  // tiap interval dipecah ke hari produksi yang dilaluinya (date_bin dengan origin = awal hari produksi)
  await sql`
    INSERT INTO unit_state_daily (day_start, unit_id, status, reason_code, operator_id, seconds)
    SELECT d.day_start, l.unit_id, l.status, l.reason_code, l.operator_id,
           sum(EXTRACT(EPOCH FROM (LEAST(coalesce(l.ended_at, ${until}::timestamptz), ${until}::timestamptz, d.day_start + interval '24 hours')
                                   - GREATEST(l.started_at, d.day_start))))::float8
    FROM unit_state_log l
    CROSS JOIN LATERAL generate_series(
      GREATEST(date_bin('24 hours', l.started_at, ${start}::timestamptz), ${start}::timestamptz),
      LEAST(coalesce(l.ended_at, ${until}::timestamptz), ${until}::timestamptz) - interval '1 microsecond',
      interval '24 hours') AS d(day_start)
    WHERE l.started_at < ${until} AND (l.ended_at IS NULL OR l.ended_at > ${start})
    GROUP BY 1, 2, 3, 4, 5
    ON CONFLICT DO NOTHING`
  return days
}

/**
 * Fragment SQL berisi baris (unit_id, status, reason_code, operator_id, seconds) untuk [from, to):
 * hari tutup dari unit_state_daily, sisanya (biasanya hari berjalan) dari unit_state_log yang dipotong di batas.
 * Pakai sebagai subquery: `FROM (${(await stateSeconds(sql, from, to)).query}) s`. Dibungkus objek karena
 * fragment postgres bisa di-await (thenable), jadi tidak boleh langsung jadi hasil fungsi async.
 */
export async function stateSeconds(sql: Db, from: Date, to: Date) {
  const [span] = await sql<{ cs: Date | null; ce: Date | null }[]>`
    SELECT min(day_start) AS cs, max(day_start) + interval '24 hours' AS ce FROM unit_state_daily
    WHERE day_start >= ${from} AND day_start + interval '24 hours' <= ${to}`
  const raw = (lo: Date, hi: Date) => sql`
    SELECT unit_id, status, reason_code, operator_id,
           EXTRACT(EPOCH FROM (LEAST(coalesce(ended_at, ${hi}::timestamptz), ${hi}::timestamptz) - GREATEST(started_at, ${lo}::timestamptz)))::float8 AS seconds
    FROM unit_state_log WHERE started_at < ${hi} AND (ended_at IS NULL OR ended_at > ${lo})`
  if (!span?.cs || !span.ce) return { query: raw(from, to) }
  const parts = [
    sql`SELECT unit_id, status, reason_code, operator_id, seconds FROM unit_state_daily
        WHERE day_start >= ${span.cs} AND day_start < ${span.ce}`,
  ]
  if (from < span.cs) parts.push(raw(from, span.cs))
  if (span.ce < to) parts.push(raw(span.ce, to))
  return { query: parts.reduce((a, b) => sql`${a} UNION ALL ${b}`) }
}
