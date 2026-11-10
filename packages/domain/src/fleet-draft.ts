/**
 * Validasi editor Setting fleet. Dipakai klien (pesan langsung per field) dan server (sebelum simpan).
 */
import type { UnitStatus } from '@fms/shared'

export type FleetDraft = {
  name: string
  loaderUnitId: string | null
  materialCode: string | null
  dumpGeofenceId: string | null
  truckIds: string[]
  isActive: boolean
}

export type FleetDraftContext = {
  editingId: string | null
  fleets: {
    id: string
    name: string
    isActive: boolean
    loaderUnitId: string
    loadGeofenceId: string | null
  }[]
  loaders: {
    unitId: string
    passes: Record<string, number>
    loadArea: { id: string; nodeId: string | null; isActive: boolean } | null
  }[]
  dumps: { id: string; nodeId: string | null; materialCode: string | null; isActive: boolean }[]
  materials: { code: string; isActive: boolean }[]
  trucks: {
    unitId: string
    modelId: string
    fleetId: string | null
    status: UnitStatus | null
    payloads: Record<string, number>
  }[]
}

export type FleetIssueField = 'name' | 'loader' | 'material' | 'dump' | 'trucks'
export type FleetIssueCode =
  | 'name_required'
  | 'name_taken'
  | 'loader_required'
  | 'loader_in_use'
  | 'loader_no_load_area'
  | 'load_area_no_node'
  | 'material_required'
  | 'material_inactive'
  | 'dump_required'
  | 'dump_inactive'
  | 'dump_no_node'
  | 'dump_material_mismatch'
  | 'dump_same_as_load'
  | 'truck_model_incompatible'
  | 'truck_no_payload'
  | 'truck_unavailable'
  | 'trucks_need_active'

export type FleetIssue = { field: FleetIssueField; code: FleetIssueCode; ref?: string; unitIds?: string[] }

/** Status yang membuat truk tidak bisa dimasukkan ke fleet. */
export const UNAVAILABLE_STATUSES: readonly UnitStatus[] = ['breakdown', 'offline', 'maintenance']

/** Truk cocok dengan alat muat (passes) dan punya payload material itu. */
export function truckFit(
  t: { modelId: string; payloads: Record<string, number> },
  passes: Record<string, number>,
  material: string,
): 'ok' | 'model_incompatible' | 'no_payload' {
  if (!((passes[t.modelId] ?? 0) > 0)) return 'model_incompatible'
  if (!((t.payloads[material] ?? 0) > 0)) return 'no_payload'
  return 'ok'
}

const norm = (s: string) => s.trim().toLowerCase()

export function validateFleetDraft(d: FleetDraft, ctx: FleetDraftContext): FleetIssue[] {
  const out: FleetIssue[] = []
  const others = ctx.fleets.filter((f) => f.id !== ctx.editingId)

  const name = d.name.trim()
  if (name.length < 3) out.push({ field: 'name', code: 'name_required' })
  else {
    const taken = others.find((f) => norm(f.name) === norm(name))
    if (taken) out.push({ field: 'name', code: 'name_taken', ref: taken.name })
  }

  const loader = d.loaderUnitId ? ctx.loaders.find((l) => l.unitId === d.loaderUnitId) : undefined
  let loadNode: string | null = null
  if (!d.loaderUnitId || !loader) out.push({ field: 'loader', code: 'loader_required' })
  else if (!loader.loadArea?.isActive) out.push({ field: 'loader', code: 'loader_no_load_area' })
  else if (!loader.loadArea.nodeId)
    out.push({ field: 'loader', code: 'load_area_no_node', ref: loader.loadArea.id })
  else {
    loadNode = loader.loadArea.nodeId
    if (d.isActive) {
      const areaId = loader.loadArea.id
      const busy = others.find(
        (f) => f.isActive && (f.loaderUnitId === loader.unitId || f.loadGeofenceId === areaId),
      )
      if (busy) out.push({ field: 'loader', code: 'loader_in_use', ref: busy.name })
    }
  }

  const material = d.materialCode
  if (!material) out.push({ field: 'material', code: 'material_required' })
  else if (!ctx.materials.some((m) => m.code === material && m.isActive))
    out.push({ field: 'material', code: 'material_inactive', ref: material })

  const dump = d.dumpGeofenceId ? ctx.dumps.find((x) => x.id === d.dumpGeofenceId) : undefined
  if (!dump) out.push({ field: 'dump', code: 'dump_required' })
  else if (!dump.isActive) out.push({ field: 'dump', code: 'dump_inactive', ref: dump.id })
  else if (!dump.nodeId) out.push({ field: 'dump', code: 'dump_no_node', ref: dump.id })
  else if (material && dump.materialCode && dump.materialCode !== material)
    out.push({ field: 'dump', code: 'dump_material_mismatch', ref: dump.materialCode })
  else if (loadNode && dump.nodeId === loadNode) out.push({ field: 'dump', code: 'dump_same_as_load' })

  if (loader && material) {
    const incompatible: string[] = []
    const noPayload: string[] = []
    const unavailable: string[] = []
    for (const id of d.truckIds) {
      const t = ctx.trucks.find((x) => x.unitId === id)
      if (!t) {
        incompatible.push(id)
        continue
      }
      const fit = truckFit(t, loader.passes, material)
      if (fit === 'model_incompatible') incompatible.push(id)
      else if (fit === 'no_payload') noPayload.push(id)
      else if (
        (ctx.editingId === null || t.fleetId !== ctx.editingId) &&
        t.status !== null &&
        UNAVAILABLE_STATUSES.includes(t.status)
      )
        unavailable.push(id)
    }
    if (incompatible.length)
      out.push({ field: 'trucks', code: 'truck_model_incompatible', unitIds: incompatible })
    if (noPayload.length) out.push({ field: 'trucks', code: 'truck_no_payload', unitIds: noPayload })
    if (unavailable.length) out.push({ field: 'trucks', code: 'truck_unavailable', unitIds: unavailable })
  }
  if (d.truckIds.length > 0 && !d.isActive) out.push({ field: 'trucks', code: 'trucks_need_active' })
  return out
}
