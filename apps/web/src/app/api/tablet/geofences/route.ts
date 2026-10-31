import { loadGeofences } from '@fms/db'
import { db } from '@/server/db'
import { handle, ok } from '@/server/http'
import { requireTablet } from '@/server/modules/tablet/tablet.service'

export const dynamic = 'force-dynamic'

/** Geofence untuk peta & banner zona di tablet (sesi tablet, bukan sesi control room). */
export const GET = handle(async () => {
  await requireTablet()
  const rows = await loadGeofences(db())
  return ok({
    type: 'FeatureCollection',
    features: rows.map((g) => ({
      type: 'Feature',
      id: g.id,
      geometry: g.geometry,
      properties: {
        id: g.id,
        name: g.name,
        type: g.type,
        speedLimitKmh: g.speedLimitKmh,
        isActive: g.isActive,
      },
    })),
  })
})
