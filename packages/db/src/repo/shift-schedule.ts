import { INITIAL_SCHEDULE, SCHEDULE_ORIGIN, type ShiftSchedule, type ShiftScheduleVersion } from '@fms/domain'
import type { Db, DbTx } from '../client'

type Row = {
  effectiveFrom: Date | null
  transitionStart: Date | null
  dsStart: string
  nsStart: string
  dsIshomaStart: string
  nsIshomaStart: string
}

/**
 * Jadwal shift aktif (tanpa versi yang dibatalkan), urut `effective_from`. Versi awal (`'-infinity'`)
 * jadi `SCHEDULE_ORIGIN`; tabel kosong = `INITIAL_SCHEDULE`.
 */
export async function loadShiftSchedule(sql: Db | DbTx): Promise<ShiftSchedule> {
  // porsager mem-parse '-infinity' jadi Invalid Date, jadi dikirim null lalu diganti SCHEDULE_ORIGIN
  const rows = await sql<Row[]>`
    SELECT CASE WHEN isfinite(effective_from) THEN effective_from END AS effective_from,
           transition_start,
           to_char(ds_start, 'HH24:MI') AS ds_start,
           to_char(ns_start, 'HH24:MI') AS ns_start,
           to_char(ds_ishoma_start, 'HH24:MI') AS ds_ishoma_start,
           to_char(ns_ishoma_start, 'HH24:MI') AS ns_ishoma_start
    FROM shift_schedule
    WHERE cancelled_at IS NULL
    ORDER BY shift_schedule.effective_from`
  if (rows.length === 0) return INITIAL_SCHEDULE
  return rows.map(
    (r): ShiftScheduleVersion => ({
      effectiveFrom: r.effectiveFrom ?? SCHEDULE_ORIGIN,
      transitionStart: r.transitionStart,
      dsStart: r.dsStart,
      nsStart: r.nsStart,
      dsIshomaStart: r.dsIshomaStart,
      nsIshomaStart: r.nsIshomaStart,
    }),
  )
}

/** Isi versi awal (dipakai seed setelah tabel dikosongkan). */
export async function insertInitialShiftSchedule(sql: Db | DbTx): Promise<void> {
  const v = INITIAL_SCHEDULE[0] as ShiftScheduleVersion
  await sql`
    INSERT INTO shift_schedule (effective_from, ds_start, ns_start, ds_ishoma_start, ns_ishoma_start)
    VALUES ('-infinity', ${v.dsStart}, ${v.nsStart}, ${v.dsIshomaStart}, ${v.nsIshomaStart})`
}
