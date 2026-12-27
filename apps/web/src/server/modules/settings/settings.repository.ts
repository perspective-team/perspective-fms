import 'server-only'
import { loadSettings, saveSetting } from '@fms/db'
import { db, type Tx } from '../../db'

export async function load() {
  return loadSettings(db())
}

export async function save(tx: Tx, key: 'rules' | 'targets' | 'fleet_limit', value: unknown, actor: string) {
  await saveSetting(tx, key, value, actor)
}

/**
 * Ganti target shift berjalan dan shift ke depan (riwayat tidak diubah).
 * Perbandingan leksikal `shift_code >= 'DS'` aman untuk jadwal shift berversi: di `shift_date` yang sama
 * DS selalu mulai sebelum NS (aturan `order` dan `date` di packages/domain/src/shift-plan.ts).
 */
export async function updateTargetsFrom(
  tx: Tx,
  shiftDate: string,
  shiftCode: string,
  perShift: Record<string, number>,
) {
  for (const [materialCode, target] of Object.entries(perShift)) {
    await tx`
      UPDATE shift_target SET target = ${target}
      WHERE material_code = ${materialCode}
        AND (shift_date > ${shiftDate} OR (shift_date = ${shiftDate} AND shift_code >= ${shiftCode}))`
    // material baru belum punya baris shift berjalan; target 0 tidak pernah membuat baris baru
    if (target > 0)
      await tx`
        INSERT INTO shift_target (shift_date, shift_code, material_code, target)
        VALUES (${shiftDate}, ${shiftCode}, ${materialCode}, ${target}) ON CONFLICT DO NOTHING`
  }
}

/** Kode semua material (aktif maupun nonaktif), urut sort lalu kode. */
export async function materialCodes(): Promise<string[]> {
  const rows = await db()<{ code: string }[]>`SELECT code FROM material ORDER BY sort, code`
  return rows.map((r) => r.code)
}

/** Perubahan terakhir aturan dan target (tab Aturan alert dan Target). */
export async function lastUpdate() {
  const [r] = await db()<{ updatedAt: Date | null; updatedBy: string | null }[]>`
    SELECT max(updated_at) AS updated_at, (array_agg(updated_by ORDER BY updated_at DESC))[1] AS updated_by
    FROM site_setting WHERE key IN ('rules', 'targets')`
  return r ?? { updatedAt: null, updatedBy: null }
}

export async function audit(tx: Tx, actor: string, data: Record<string, unknown>) {
  await tx`INSERT INTO audit_log (actor, action, entity, entity_id, data)
           VALUES (${actor}, 'settings_update', 'site_setting', 'site', ${tx.json(data as never)})`
}

/** Dua developer bersamaan: yang kedua membaca nilai lama sesudah yang pertama selesai. */
export async function lockFleetLimitSetting(tx: Tx) {
  await tx`SELECT pg_advisory_xact_lock(hashtext('fleet_limit'))`
}

export async function auditFleetLimit(tx: Tx, actor: string, data: { from: number; to: number }) {
  await tx`INSERT INTO audit_log (actor, action, entity, entity_id, data)
           VALUES (${actor}, 'fleet_limit_update', 'site_setting', 'fleet_limit', ${tx.json(data)})`
}
