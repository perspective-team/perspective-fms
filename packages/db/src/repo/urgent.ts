/** Request material (processor darurat): capaian sejak dinyalakan, dan tutup otomatis begitu target tercapai. */
import { parseUrgentTarget, type UrgentProgress, type UrgentTarget, urgentTargetMet } from '@fms/domain'
import type { Db, DbTx } from '../client'

/**
 * Ritase valid + volume (payload, satuan material) yang dibuang di tiap request material sejak `props.urgentSince`.
 * Geofence tanpa `urgentSince` dapat nol. Satu query untuk semua id.
 */
export async function urgentProgress(sql: Db | DbTx, ids: string[]): Promise<Map<string, UrgentProgress>> {
  if (ids.length === 0) return new Map()
  const rows = await sql<{ id: string; rit: number; volume: number }[]>`
    SELECT g.id, count(c.id)::int AS rit, COALESCE(sum(c.payload), 0)::float8 AS volume
    FROM geofence g
    LEFT JOIN cycle c ON c.dump_geofence_id = g.id AND c.status <> 'suspect'
                     AND c.dump_end_at >= (g.props->>'urgentSince')::timestamptz
    WHERE g.id = ANY(${ids})
    GROUP BY g.id`
  return new Map(rows.map((r) => [r.id, { rit: r.rit, volume: r.volume }]))
}

/**
 * Dipanggil worker sesudah ritase masuk ke processor ini. Kalau processor itu request material aktif dengan
 * target dan targetnya sudah tercapai: nonaktifkan (`props.closedBy = 'target'`), catat audit, kembalikan
 * ringkasannya. Selain itu null. UPDATE bersyarat `is_active`, jadi dua ritase bersamaan tidak menutup dua kali.
 */
export async function closeUrgentIfTargetMet(
  sql: Db | DbTx,
  geofenceId: string,
  closedAt: Date,
): Promise<{ id: string; name: string; target: UrgentTarget; progress: UrgentProgress } | null> {
  const [g] = await sql<{ id: string; name: string; props: Record<string, unknown> }[]>`
    SELECT id, name, props FROM geofence
    WHERE id = ${geofenceId} AND type = 'dumping' AND is_active AND props->>'urgent' = 'true'`
  if (!g) return null
  const target = parseUrgentTarget(g.props.target)
  if (!target) return null
  const progress = (await urgentProgress(sql, [g.id])).get(g.id) ?? { rit: 0, volume: 0 }
  if (!urgentTargetMet(target, progress)) return null
  const [row] = await sql<{ id: string }[]>`
    UPDATE geofence
    SET is_active = false, updated_at = now(),
        props = props || ${sql.json({ closedBy: 'target', closedAt: closedAt.toISOString() } as never)}
    WHERE id = ${g.id} AND is_active
    RETURNING id`
  if (!row) return null
  await sql`INSERT INTO audit_log (actor, action, entity, entity_id, data)
            VALUES ('worker', 'geofence_update', 'geofence', ${g.id},
                    ${sql.json({ fields: ['isActive'], closedBy: 'target', target, progress } as never)})`
  return { id: g.id, name: g.name, target, progress }
}
