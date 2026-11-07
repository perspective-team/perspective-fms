import 'server-only'
import { loadSettings, saveSetting } from '@fms/db'
import { db, type Tx } from '../../db'

export async function load() {
  return loadSettings(db())
}

export async function save(tx: Tx, key: 'rules' | 'targets', value: unknown, actor: string) {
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
  }
}

export async function lastUpdate() {
  const [r] = await db()<{ updatedAt: Date | null; updatedBy: string | null }[]>`
    SELECT max(updated_at) AS updated_at, (array_agg(updated_by ORDER BY updated_at DESC))[1] AS updated_by FROM site_setting`
  return r ?? { updatedAt: null, updatedBy: null }
}

export async function audit(tx: Tx, actor: string, data: Record<string, unknown>) {
  await tx`INSERT INTO audit_log (actor, action, entity, entity_id, data)
           VALUES (${actor}, 'settings_update', 'site_setting', 'site', ${tx.json(data as never)})`
}
