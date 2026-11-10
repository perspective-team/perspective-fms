import { createDb } from '../packages/db/src/client'
import './helpers'

/** Nama fleet buatan tes e2e. Semua fleet dengan awalan ini dihapus oleh `purgeE2eFleets`. */
export const E2E_FLEET_PREFIX = 'Fleet E2E '

/**
 * Hapus fleet buatan tes e2e beserta riwayatnya (perintah, penugasan, rute, broadcast). Demo reset cuma
 * menonaktifkan fleet, dan API hapus menolak fleet yang punya riwayat, jadi tes membersihkan langsung di DB.
 */
export async function purgeE2eFleets(): Promise<void> {
  const url = process.env.DATABASE_URL
  if (!url) return
  const sql = createDb(url, { max: 1, applicationName: 'e2e-cleanup' })
  try {
    await sql.begin(async (tx) => {
      const ids = (
        await tx<{ id: string }[]>`SELECT id FROM fleet WHERE name LIKE ${`${E2E_FLEET_PREFIX}%`}`
      ).map((r) => r.id)
      if (ids.length === 0) return
      await tx`DELETE FROM dispatch_order
        WHERE fleet_id = ANY(${ids}) OR route_id IN (SELECT id FROM route WHERE fleet_id = ANY(${ids}))`
      await tx`DELETE FROM dispatch_suggestion WHERE from_fleet_id = ANY(${ids}) OR to_fleet_id = ANY(${ids})`
      await tx`DELETE FROM fleet_assignment WHERE fleet_id = ANY(${ids})`
      await tx`DELETE FROM cycle WHERE fleet_id = ANY(${ids})`
      await tx`DELETE FROM loader_replacement WHERE fleet_id = ANY(${ids}) OR donor_fleet_id = ANY(${ids})`
      await tx`DELETE FROM message WHERE conversation_id IN (SELECT id FROM conversation WHERE fleet_id = ANY(${ids}))`
      await tx`DELETE FROM conversation WHERE fleet_id = ANY(${ids})`
      // route_fleet_fk deferred: fleet dulu, lalu rutenya (sama dengan repo `deleteFleet`)
      await tx`DELETE FROM fleet WHERE id = ANY(${ids})`
      await tx`DELETE FROM route WHERE fleet_id = ANY(${ids})`
    })
  } finally {
    await sql.end({ timeout: 5 })
  }
}
