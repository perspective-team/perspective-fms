import 'server-only'
import { NextResponse } from 'next/server'
import { requireAccess } from '../../auth/guard'
import { ok } from '../../http'
import { fleets, geofences } from './site.repository'

/** Geofence dari DB (bisa diubah editor) sebagai GeoJSON FeatureCollection. */
export async function geofencesController() {
  await requireAccess()
  const rows = await geofences()
  const fc = {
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
        materialCode: g.materialCode,
        isActive: g.isActive,
      },
    })),
  }
  return NextResponse.json({ data: fc }, { headers: { 'Cache-Control': 'private, max-age=10' } })
}

export async function fleetsController() {
  await requireAccess()
  return ok(await fleets())
}
