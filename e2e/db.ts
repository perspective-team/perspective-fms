import { createDb } from '../packages/db/src/client'
import { siteDbUrl } from '../packages/db/src/site-db'
import { E2E_SITE } from './helpers'

/** Melempar error kalau password site belum ada: pembersihan tidak boleh dilewati diam-diam. */
const cleanupDb = () => createDb(siteDbUrl(E2E_SITE), { max: 1, applicationName: 'e2e-cleanup' })

/** Isi QR P2H terakhir yang disetujui di unit ini. */
export async function p2hToken(unitId: string): Promise<string> {
  const sql = cleanupDb()
  try {
    const [r] = await sql<{ token: string }[]>`
      SELECT a.token FROM p2h_submission a JOIN operator_session s ON s.id = a.session_id
      WHERE s.unit_id = ${unitId} AND a.token IS NOT NULL ORDER BY a.id DESC LIMIT 1`
    if (!r) throw new Error(`belum ada P2H ${unitId} yang disetujui`)
    return r.token
  } finally {
    await sql.end({ timeout: 5 })
  }
}

/** Nama fleet buatan tes e2e. Semua fleet dengan awalan ini dihapus oleh `purgeE2eFleets`. */
export const E2E_FLEET_PREFIX = 'Fleet E2E '

/**
 * Hapus fleet buatan tes e2e beserta riwayatnya (perintah, penugasan, rute, broadcast). Demo reset cuma
 * menonaktifkan fleet, dan API hapus menolak fleet yang punya riwayat, jadi tes membersihkan langsung di DB.
 */
export async function purgeE2eFleets(): Promise<void> {
  const sql = cleanupDb()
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
  if (ids.length === 0) return
  const sql = cleanupDb()
  try {
    await sql`DELETE FROM road_point WHERE id = ANY(${ids})`
  } finally {
    await sql.end({ timeout: 5 })
  }
}

/** Hapus jalan editor buatan e2e (ruas, titik di jalan, simpul editor yatim) dan STA manual uji. */
export async function purgeE2eRoads(): Promise<void> {
  const sql = cleanupDb()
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

/**
 * Truk F2 yang sekarang ada di rutenya dan masih punya sisa rute. Truk tetap (misal DT-201) bisa sedang isi BBM di luar rute.
 * F2: "Cari pengganti" di fleet-setting.spec mengambil truk dari luar F2.
 */
export async function truckOnRoute(): Promise<string> {
  const sql = cleanupDb()
  try {
    for (let i = 0; i < 60; i++) {
      const [row] = await sql<{ id: string }[]>`
        SELECT a.unit_id AS id FROM fleet_assignment a JOIN fleet f ON f.id = a.fleet_id
        CROSS JOIN LATERAL (SELECT geom, payload FROM telemetry t WHERE t.unit_id = a.unit_id ORDER BY ts DESC LIMIT 1) t
        JOIN route r ON r.id = CASE WHEN t.payload > 1 THEN f.haul_route_id ELSE f.return_route_id END
        WHERE a.fleet_id = 'F2' AND a.ended_at IS NULL AND a.dump_geofence_id IS NULL
          AND ST_DWithin(t.geom::geography, r.geom::geography, 30)
          AND ST_LineLocatePoint(r.geom, t.geom) BETWEEN 0.05 AND 0.6
          AND NOT EXISTS (SELECT 1 FROM dispatch_order o WHERE o.unit_id = a.unit_id
            AND o.status IN ('sent', 'acknowledged', 'in_progress'))
          AND NOT EXISTS (SELECT 1 FROM breakdown b WHERE b.unit_id = a.unit_id AND b.status <> 'resolved')
        ORDER BY a.unit_id LIMIT 1`
      if (row) return row.id
      await new Promise((r) => setTimeout(r, 2_000))
    }
    throw new Error('tidak ada truk F2 di rutenya selama 2 menit')
  } finally {
    await sql.end({ timeout: 5 })
  }
}
