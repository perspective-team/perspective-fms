import 'server-only'
import type { Db, DbTx } from '@fms/db'
import type { ShiftScheduleVersion } from '@fms/domain'

type Sql = Db | DbTx

export type VersionDbRow = {
  id: number
  effectiveFrom: Date | null
  transitionStart: Date | null
  dsStart: string
  nsStart: string
  dsIshomaStart: string
  nsIshomaStart: string
  createdAt: Date
  createdByName: string | null
  cancelledAt: Date | null
  cancelledByName: string | null
}

/** Satu simpan/batal jadwal sekaligus (kunci transaksi, lepas sendiri saat commit/rollback). */
export async function lockSchedule(tx: Sql): Promise<void> {
  await tx`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext('shift_schedule'))) AS l`
}

/**
 * Semua versi termasuk yang dibatalkan, terbaru dulu. Urut `id` (urutan dibuat): `created_at` versi awal
 * diisi jam server saat migration/seed, sedangkan versi lain jam site (bisa jam simulasi).
 */
export async function listVersions(sql: Sql): Promise<VersionDbRow[]> {
  return sql<VersionDbRow[]>`
    SELECT s.id::int AS id,
           CASE WHEN isfinite(s.effective_from) THEN s.effective_from END AS effective_from,
           s.transition_start,
           to_char(s.ds_start, 'HH24:MI') AS ds_start,
           to_char(s.ns_start, 'HH24:MI') AS ns_start,
           to_char(s.ds_ishoma_start, 'HH24:MI') AS ds_ishoma_start,
           to_char(s.ns_ishoma_start, 'HH24:MI') AS ns_ishoma_start,
           s.created_at,
           cu.full_name AS created_by_name,
           s.cancelled_at,
           xu.full_name AS cancelled_by_name
    FROM shift_schedule s
    LEFT JOIN app_user cu ON cu.id = s.created_by
    LEFT JOIN app_user xu ON xu.id = s.cancelled_by
    ORDER BY s.id DESC`
}

export async function insertVersion(
  tx: Sql,
  v: ShiftScheduleVersion,
  actor: string,
  at: Date,
): Promise<number> {
  const [r] = await tx<{ id: number }[]>`
    INSERT INTO shift_schedule
      (effective_from, transition_start, ds_start, ns_start, ds_ishoma_start, ns_ishoma_start,
       created_by, created_at)
    VALUES (${v.effectiveFrom}, ${v.transitionStart}, ${v.dsStart}, ${v.nsStart}, ${v.dsIshomaStart},
            ${v.nsIshomaStart}, ${actor}, ${at})
    RETURNING id::int AS id`
  if (!r) throw new Error('versi jadwal shift gagal disimpan')
  return r.id
}

/** Batalkan perubahan terjadwal (shift transisinya belum mulai). null = tidak ada. */
export async function cancelPending(tx: Sql, now: Date, actor: string): Promise<number | null> {
  const [r] = await tx<{ id: number }[]>`
    UPDATE shift_schedule SET cancelled_at = ${now}, cancelled_by = ${actor}
    WHERE cancelled_at IS NULL AND transition_start > ${now}
    RETURNING id::int AS id`
  return r?.id ?? null
}

export async function audit(
  tx: Sql,
  actor: string,
  action: 'shift_schedule_update' | 'shift_schedule_cancel',
  entityId: number,
  data: Record<string, unknown>,
): Promise<void> {
  await tx`
    INSERT INTO audit_log (actor, action, entity, entity_id, data)
    VALUES (${actor}, ${action}, 'shift_schedule', ${String(entityId)}, ${tx.json(data as never)})`
}
