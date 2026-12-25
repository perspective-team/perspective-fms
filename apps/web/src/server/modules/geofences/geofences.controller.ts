import 'server-only'
import { parseUrgentTarget } from '@fms/domain'
import { NextResponse } from 'next/server'
import { requireAccess } from '../../auth/guard'
import { ok, parseJson } from '../../http'
import * as repo from './geofences.repository'
import { createGeofenceSchema, geofenceIdSchema, updateGeofenceSchema } from './geofences.schema'
import * as service from './geofences.service'

/** Semua geofence (termasuk nonaktif) sebagai GeoJSON FeatureCollection. */
export async function listController() {
  await requireAccess()
  const rows = await repo.list()
  const progress = await repo.progressOf(rows.filter((g) => g.props.urgent === true).map((g) => g.id))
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
        parentId: g.parentId,
        speedLimitKmh: g.speedLimitKmh,
        materialCode: g.materialCode,
        loaderUnitId: g.loaderUnitId,
        ...(g.type === 'loading'
          ? { loadMin: typeof g.props.load_min === 'number' ? g.props.load_min : null }
          : {}),
        ...(g.type === 'dumping' ? { haulType: g.props.haul_type ?? null } : {}),
        nodeId: g.nodeId,
        nodeManual: g.props.nodeManual === true,
        urgent: g.props.urgent === true,
        ...(g.props.urgent === true
          ? {
              urgentTarget: parseUrgentTarget(g.props.target),
              urgentProgress: progress.get(g.id) ?? { rit: 0, volume: 0 },
              urgentClosedByTarget: g.props.closedBy === 'target',
            }
          : {}),
        isActive: g.isActive,
        source: g.props.source === 'editor' ? 'editor' : 'site',
        shape: g.props.shape ?? { kind: 'polygon' },
        updatedAt: g.updatedAt.toISOString(),
      },
    })),
  }
  return NextResponse.json({ data: fc }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function createController(req: Request) {
  const user = await requireAccess('site_editor', 'master')
  return ok(await service.create(await parseJson(req, createGeofenceSchema), user.userId), 201)
}

export async function updateController(req: Request, rawId: string) {
  const user = await requireAccess('site_editor', 'master')
  const id = geofenceIdSchema.parse(rawId)
  return ok(await service.update(id, await parseJson(req, updateGeofenceSchema), user.userId))
}

export async function rebuildController(rawId: string) {
  const user = await requireAccess('site_editor', 'master')
  return ok(await service.rebuildDestination(geofenceIdSchema.parse(rawId), user.userId))
}

export async function removeController(rawId: string) {
  const user = await requireAccess('site_editor', 'master')
  return ok(await service.remove(geofenceIdSchema.parse(rawId), user.userId))
}
