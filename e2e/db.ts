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

/** Kode jalan buatan tes e2e. `purgeE2eRoads` menghapus jalan berawalan ini + STA uji. */
export const E2E_ROAD_PREFIX = 'E2E'

/** Hapus titik di jalan (rambu/STA) per ID, mis. hasil import DXF tes. */
export async function purgeRoadPoints(ids: string[]): Promise<void> {
  const url = process.env.DATABASE_URL
  if (!url || ids.length === 0) return
  const sql = createDb(url, { max: 1, applicationName: 'e2e-cleanup' })
  try {
    await sql`DELETE FROM road_point WHERE id = ANY(${ids})`
  } finally {
    await sql.end({ timeout: 5 })
  }
}

/** Hapus jalan editor buatan e2e (ruas, titik di jalan, simpul editor yatim) dan STA manual uji. */
export async function purgeE2eRoads(): Promise<void> {
  const url = process.env.DATABASE_URL
  if (!url) return
  const sql = createDb(url, { max: 1, applicationName: 'e2e-cleanup' })
  try {
    await sql.begin(async (tx) => {
      await tx`DELETE FROM road_point WHERE label LIKE 'STA Uji%' OR label LIKE 'E2E%'
        OR segment_id IN (SELECT id FROM road_segment WHERE road_code LIKE ${`${E2E_ROAD_PREFIX}%`})`
      const ends = await tx<{ fromNode: string; toNode: string }[]>`
        DELETE FROM road_segment WHERE road_code LIKE ${`${E2E_ROAD_PREFIX}%`} AND source = 'editor'
        RETURNING from_node, to_node`
      const ids = ends.flatMap((e) => [e.fromNode, e.toNode])
      await tx`DELETE FROM road_node n WHERE n.source = 'editor' AND n.id = ANY(${ids})
        AND NOT EXISTS (SELECT 1 FROM road_segment s WHERE s.from_node = n.id OR s.to_node = n.id)
        AND NOT EXISTS (SELECT 1 FROM route r WHERE r.from_node = n.id OR r.to_node = n.id)`
    })
  } finally {
    await sql.end({ timeout: 5 })
  }
}
