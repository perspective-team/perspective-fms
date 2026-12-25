/**
 * Ringkasan unit_state_log per hari produksi (tabel unit_state_daily), dipakai worker, seed, dan laporan web.
 * Hari produksi = mulai Shift Siang sampai mulai Shift Siang berikutnya menurut jadwal shift (23/24/25 jam
 * di hari transisi), jadi batasnya dikirim eksplisit ke SQL, bukan langkah 24 jam tetap.
 */
import {
  currentShiftSchedule,
  plusDays,
  productionDayIn,
  productionDaysBetween,
  type ShiftSchedule,
  shiftAtIn,
} from '@fms/domain'
import type { Db, DbTx } from '../client'

/** hari baru diringkas 1 jam setelah tutup, supaya data telat sempat masuk */
const GRACE_MS = 3_600_000

/**
 * Isi ringkasan untuk semua hari produksi yang sudah tutup dan belum ada, dan hitung ulang 2 hari tutup
 * terakhir (data telat, backlog stream setelah worker restart). Aman diulang. Hasil: jumlah hari yang ditulis.
 * `sql` harus koneksi root (pakai `begin`); di tes bungkus dengan `asRootDb`.
 */
export async function refreshStateDaily(
  sql: Db,
  now: Date,
  schedule: ShiftSchedule = currentShiftSchedule(),
): Promise<number> {
  const until = productionDayIn(
    schedule,
    shiftAtIn(schedule, new Date(now.getTime() - GRACE_MS)).shiftDate,
  ).start
  // min(started_at) tanpa index yang cocok = scan seluruh log: cuma dihitung saat ringkasan masih kosong (#29)
  const [r] = await sql<{ last: Date | null; first: Date | null }[]>`
    SELECT d.last, CASE WHEN d.last IS NULL THEN (SELECT min(started_at) FROM unit_state_log) ELSE d.last END AS first
    FROM (SELECT max(day_start) AS last FROM unit_state_daily) d`
  if (!r?.first) return 0
  const startDate = r.last
    ? plusDays(shiftAtIn(schedule, r.last).shiftDate, -1)
    : shiftAtIn(schedule, r.first).shiftDate
  const start = productionDayIn(schedule, startDate).start
  const days = productionDaysBetween(schedule, start, until)
  if (days.length === 0) return 0
  const starts = days.map((d) => d.start.toISOString())
  const ends = days.map((d) => d.end.toISOString())
  await sql.begin(async (tx) => {
    await tx`DELETE FROM unit_state_daily WHERE day_start >= ${start} AND day_start < ${until}`
    await insertDays(tx, starts, ends)
  })
  return days.length
}

/** Tiap interval dipecah ke hari produksi yang dilaluinya. `unitId` kosong = semua unit. */
async function insertDays(tx: DbTx, starts: string[], ends: string[], unitId: string | null = null) {
  await tx`
    INSERT INTO unit_state_daily (day_start, unit_id, status, reason_code, operator_id, seconds)
    SELECT d.day_start, l.unit_id, l.status, l.reason_code, l.operator_id,
           sum(EXTRACT(EPOCH FROM (LEAST(coalesce(l.ended_at, d.day_end), d.day_end)
                                   - GREATEST(l.started_at, d.day_start))))::float8
    FROM unit_state_log l
    JOIN unnest(${starts}::timestamptz[], ${ends}::timestamptz[]) AS d(day_start, day_end)
      ON l.started_at < d.day_end AND (l.ended_at IS NULL OR l.ended_at > d.day_start)
    WHERE l.started_at < ${ends.at(-1) ?? null} AND (l.ended_at IS NULL OR l.ended_at > ${starts[0] ?? null})
      AND (${unitId}::text IS NULL OR l.unit_id = ${unitId})
    GROUP BY 1, 2, 3, 4, 5`
}

/** Hitung ulang ringkasan satu unit di satu hari produksi sesudah riwayat statusnya dibetulkan. */
export async function rebuildStateDay(
  tx: DbTx,
  p: { unitId: string; date: string; schedule?: ShiftSchedule },
): Promise<void> {
  const day = productionDayIn(p.schedule ?? currentShiftSchedule(), p.date)
  // hari yang belum diringkas dibaca langsung dari log, jangan membuat ringkasan setengah jadi
  const [has] = await tx`SELECT 1 FROM unit_state_daily WHERE day_start = ${day.start} LIMIT 1`
  if (!has) return
  await tx`DELETE FROM unit_state_daily WHERE day_start = ${day.start} AND unit_id = ${p.unitId}`
  await insertDays(tx, [day.start.toISOString()], [day.end.toISOString()], p.unitId)
}

/**
 * Fragment SQL berisi baris (unit_id, status, reason_code, operator_id, seconds) untuk [from, to):
 * hari produksi yang utuh di rentang dari unit_state_daily, sisanya (biasanya hari berjalan) dari
 * unit_state_log yang dipotong di batas.
 * Pakai sebagai subquery: `FROM (${(await stateSeconds(sql, from, to)).query}) s`. Dibungkus objek karena
 * fragment postgres bisa di-await (thenable), jadi tidak boleh langsung jadi hasil fungsi async.
 */
export async function stateSeconds(
  sql: Db,
  from: Date,
  to: Date,
  schedule: ShiftSchedule = currentShiftSchedule(),
) {
  // `ended_at > lo` saja cocok ke hampir seluruh tabel (seq scan, #28). Interval satu unit tidak tumpang tindih,
  // jadi dipecah: yang berakhir di dalam jendela (index ended_at) + cuma interval terakhir sebelum `hi` per unit
  // (index unit_id, started_at) kalau masih terbuka atau melewati `hi`.
  const raw = (lo: Date, hi: Date) => sql`
    SELECT unit_id, status, reason_code, operator_id,
           EXTRACT(EPOCH FROM (ended_at - GREATEST(started_at, ${lo}::timestamptz)))::float8 AS seconds
    FROM unit_state_log WHERE ended_at > ${lo} AND ended_at <= ${hi}
    UNION ALL
    SELECT l.unit_id, l.status, l.reason_code, l.operator_id,
           EXTRACT(EPOCH FROM (${hi}::timestamptz - GREATEST(l.started_at, ${lo}::timestamptz)))::float8
    FROM unit u CROSS JOIN LATERAL (
      SELECT unit_id, status, reason_code, operator_id, started_at, ended_at FROM unit_state_log
      WHERE unit_id = u.id AND started_at < ${hi} ORDER BY started_at DESC LIMIT 1) l
    WHERE l.ended_at IS NULL OR l.ended_at > ${hi}`
  const full = productionDaysBetween(schedule, from, to).filter(
    (d) => d.start.getTime() >= from.getTime() && d.end.getTime() <= to.getTime(),
  )
  if (full.length === 0) return { query: raw(from, to) }
  const [span] = await sql<{ cs: Date | null; cm: Date | null }[]>`
    SELECT min(day_start) AS cs, max(day_start) AS cm FROM unit_state_daily
    WHERE day_start = ANY(${full.map((d) => d.start.toISOString())}::timestamptz[])`
  const cs = span?.cs
  const last = span?.cm ? full.find((d) => d.start.getTime() === span.cm?.getTime()) : undefined
  if (!cs || !last) return { query: raw(from, to) }
  const ce = last.end
  const parts = [
    sql`SELECT unit_id, status, reason_code, operator_id, seconds FROM unit_state_daily
        WHERE day_start >= ${cs} AND day_start < ${ce}`,
  ]
  if (from < cs) parts.push(raw(from, cs))
  if (ce < to) parts.push(raw(ce, to))
  return { query: parts.reduce((a, b) => sql`${a} UNION ALL ${b}`) }
}

/** Satu unit di satu jendela waktu. */
export type UnitSpan = { unitId: string; from: Date; to: Date }

/**
 * Seperti `stateSeconds`, tapi cuma unit dan jendela di `spans` (Ringkasan per jenis hauling). Interval satu unit tidak
 * tumpang tindih, jadi cukup yang mulai di dalam jendela + satu interval terakhir sebelumnya (index unit_id, started_at).
 */
export function spanSeconds(sql: Db, spans: readonly UnitSpan[]) {
  return {
    query: sql`
      SELECT w.unit_id, l.status, l.reason_code, l.operator_id,
             EXTRACT(EPOCH FROM (LEAST(coalesce(l.ended_at, w.hi), w.hi) - GREATEST(l.started_at, w.lo)))::float8 AS seconds
      FROM unnest(${spans.map((s) => s.unitId)}::text[], ${spans.map((s) => s.from.toISOString())}::timestamptz[],
                  ${spans.map((s) => s.to.toISOString())}::timestamptz[]) AS w(unit_id, lo, hi)
      CROSS JOIN LATERAL (
        (SELECT status, reason_code, operator_id, started_at, ended_at FROM unit_state_log
         WHERE unit_id = w.unit_id AND started_at >= w.lo AND started_at < w.hi)
        UNION ALL
        (SELECT status, reason_code, operator_id, started_at, ended_at FROM unit_state_log
         WHERE unit_id = w.unit_id AND started_at < w.lo ORDER BY started_at DESC LIMIT 1)
      ) l
      WHERE l.ended_at IS NULL OR l.ended_at > w.lo`,
  }
}
