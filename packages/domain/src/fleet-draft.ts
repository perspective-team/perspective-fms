/**
 * Validasi editor Setting fleet. Dipakai klien (pesan langsung per field) dan server (sebelum simpan).
 */
import type { UnitStatus } from '@fms/shared'

export type FleetDraft = {
  name: string
  /** front loading (geofence muat). Kunci fleet sejak 9 Des 2026, menggantikan excavator. */
  loadGeofenceId: string | null
  materialCode: string | null
  dumpGeofenceId: string | null
  truckIds: string[]
  isActive: boolean
}

/** Perintah pindah fleet yang belum berlaku (`fleetId` null = dilepas dari fleet). */
export type FleetMove = { unitId: string; fleetId: string | null }

export type FleetDraftContext = {
  editingId: string | null
  /** hauler terbanyak per fleet (Pengaturan, developer) */
  maxTrucks: number
  moves: FleetMove[]
  fleets: {
    id: string
    name: string
    isActive: boolean
    loadGeofenceId: string
  }[]
  fronts: { id: string; nodeId: string | null; isActive: boolean }[]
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

export type FleetIssueField = 'name' | 'front' | 'material' | 'dump' | 'trucks'
export type FleetIssueCode =
  | 'name_required'
  | 'name_taken'
  | 'front_required'
  | 'front_in_use'
  | 'front_inactive'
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
  | 'too_many_trucks'

export type FleetIssue = { field: FleetIssueField; code: FleetIssueCode; ref?: string; unitIds?: string[] }

/** Status yang membuat truk tidak bisa dimasukkan ke fleet. */
export const UNAVAILABLE_STATUSES: readonly UnitStatus[] = ['breakdown', 'offline', 'maintenance']

/**
 * Truk punya payload material itu. `passes` = cocok dengan alat muat tertentu (alur lama Cari pengganti
 * excavator); `null` = fleet dikunci front tanpa excavator, model truk tidak dicek.
 */
export function truckFit(
  t: { modelId: string; payloads: Record<string, number> },
  passes: Record<string, number> | null,
  material: string,
): 'ok' | 'model_incompatible' | 'no_payload' {
  if (passes && !((passes[t.modelId] ?? 0) > 0)) return 'model_incompatible'
  if (!((t.payloads[material] ?? 0) > 0)) return 'no_payload'
  return 'ok'
}

/**
 * Batas hauler per fleet, satu-satunya hitungan (editor, server, import, aktivasi). `asked` = isi fleet yang diminta.
 * Tiap truk dihitung sekali, di fleet tujuannya: yang sedang menuju fleet ini ikut, yang sedang keluar tidak, karena
 * tempatnya boleh langsung diisi. Batas bisa diturunkan di bawah isi fleet: tetap boleh asal tidak ditambah truk.
 * Kembali null = boleh, selain itu truk di luar `asked` yang sedang menuju fleet ini.
 */
export function fleetOverLimit(p: {
  fleetId: string | null
  inFleet: string[]
  asked: string[]
  moves: FleetMove[]
  max: number
}): string[] | null {
  const here = new Set(p.inFleet)
  const asked = new Set(p.asked)
  const coming = new Set(p.moves.filter((m) => p.fleetId && m.fleetId === p.fleetId).map((m) => m.unitId))
  const leaving = new Set(p.moves.filter((m) => m.fleetId !== p.fleetId).map((m) => m.unitId))
  const waiting = [...coming].filter((id) => !here.has(id) && !asked.has(id))
  const staying = [...asked].filter((id) => !(here.has(id) && leaving.has(id)))
  const adds = staying.some((id) => !here.has(id) && !coming.has(id))
  return adds && staying.length + waiting.length > p.max ? waiting : null
}

/** Truk fleet ini tanpa yang sudah diperintah keluar (ke fleet lain atau tanpa fleet). */
export const stayingTrucks = (fleetId: string, truckIds: string[], moves: FleetMove[]) =>
  truckIds.filter((id) => !moves.some((m) => m.unitId === id && m.fleetId !== fleetId))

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

  const front = d.loadGeofenceId ? ctx.fronts.find((f) => f.id === d.loadGeofenceId) : undefined
  let loadNode: string | null = null
  if (!front) out.push({ field: 'front', code: 'front_required' })
  else if (!front.isActive) out.push({ field: 'front', code: 'front_inactive', ref: front.id })
  else if (!front.nodeId) out.push({ field: 'front', code: 'load_area_no_node', ref: front.id })
  else {
    loadNode = front.nodeId
    if (d.isActive) {
      const busy = others.find((f) => f.isActive && f.loadGeofenceId === front.id)
      if (busy) out.push({ field: 'front', code: 'front_in_use', ref: busy.name })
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

  if (material) {
    const incompatible: string[] = []
    const noPayload: string[] = []
    const unavailable: string[] = []
    for (const id of d.truckIds) {
      const t = ctx.trucks.find((x) => x.unitId === id)
      if (!t) {
        incompatible.push(id)
        continue
      }
      const fit = truckFit(t, null, material)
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
  const waiting = fleetOverLimit({
    fleetId: ctx.editingId,
    inFleet: ctx.trucks.filter((t) => t.fleetId && t.fleetId === ctx.editingId).map((t) => t.unitId),
    asked: d.truckIds,
    moves: ctx.moves,
    max: ctx.maxTrucks,
  })
  if (waiting)
    out.push({ field: 'trucks', code: 'too_many_trucks', ref: String(ctx.maxTrucks), unitIds: waiting })
  if (d.truckIds.length > 0 && !d.isActive) out.push({ field: 'trucks', code: 'trucks_need_active' })
  return out
}
