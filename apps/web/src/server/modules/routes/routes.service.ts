import 'server-only'
import { type EdgeRef, type Path, RoadGraph } from '@fms/domain'
import { tr } from '@/lib/i18n'
import { db } from '../../db'
import { AppError, Errors } from '../../http'
import { publishUi } from '../../ops'
import { createOrder } from '../dispatch/dispatch.service'
import * as repo from './routes.repository'
import type { RouteStops } from './routes.schema'

// jaringan jalan tidak diubah saat app jalan, jadi graf cukup dibangun sekali per proses
let graphP: Promise<RoadGraph> | null = null
function graph(): Promise<RoadGraph> {
  graphP ??= repo.roadData().then(([segs, nodes]) => {
    const g = new RoadGraph(
      segs.map((s) => ({
        id: s.id,
        road: s.roadCode,
        road_name: s.roadName,
        from_node: s.fromNode,
        to_node: s.toNode,
        kind: s.kind,
        length_m: s.lengthM,
        speed_limit_kmh: s.speedLimitKmh,
        grade_pct: s.gradePct,
        two_way: s.twoWay,
        coordinates: s.geometry.coordinates as [number, number][],
      })),
      nodes.map((n) => ({ id: n.id, kind: n.kind, name: n.name, coordinates: n.geometry.coordinates })),
    )
    return g
  })
  graphP.catch(() => {
    graphP = null
  })
  return graphP
}

/** Perkiraan waktu tempuh: 70% batas speed tiap ruas (truk bermuatan jarang di batas). */
function etaMin(p: Path): number {
  let s = 0
  for (let i = 0; i < p.segs.length; i++) {
    const len = (p.cum[i + 1] ?? 0) - (p.cum[i] ?? 0)
    const kmh = Math.max(5, (p.segs[i]?.speedLimitKmh ?? 30) * 0.7)
    s += len / (kmh / 3.6)
  }
  return s / 60
}

async function compute(stops: RouteStops) {
  const g = await graph()
  const all = [stops.from, ...stops.via, stops.to]
  const unknown = all.find((id) => !g.nodes.has(id))
  if (unknown)
    throw Errors.badRequest(tr('Titik {0} tidak ada di jaringan jalan. Pilih titik di peta.', unknown))
  const p = g.routeVia(all)
  if (!p)
    throw new AppError(
      422,
      'NO_ROUTE',
      tr('Tidak ada jalan yang menghubungkan titik-titik ini. Ganti waypoint atau tujuan.'),
    )
  const coordinates = p.pts.map((xy) => {
    const [lon, lat] = g.proj.toLonLat(xy.x, xy.y)
    return [Math.round(lon * 1e7) / 1e7, Math.round(lat * 1e7) / 1e7] as [number, number]
  })
  return {
    edges: p.edges,
    nodeIds: g.nodeSequence(p.edges, stops.from),
    lengthM: Math.round(p.lengthM),
    etaMin: Math.round(etaMin(p) * 10) / 10,
    geometry: { type: 'LineString' as const, coordinates },
  }
}

export async function list() {
  const rows = await repo.list()
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }))
}

export async function preview(stops: RouteStops) {
  return compute(stops)
}

export async function create(name: string, stops: RouteStops, actor: string) {
  const r = await compute(stops)
  const id = await db().begin(async (tx) => {
    const id = await repo.nextId(tx)
    await repo.insert(tx, {
      id,
      name,
      fromNode: stops.from,
      toNode: stops.to,
      nodeIds: r.nodeIds,
      edges: r.edges,
      waypoints: stops.via.map((nodeId) => ({ nodeId })),
      lengthM: r.lengthM,
      coordinates: r.geometry.coordinates,
      actor,
    })
    await repo.audit(tx, actor, 'route_create', id, { name, ...stops })
    return id
  })
  await publishUi({ type: 'site_changed', data: { kind: 'route', id } })
  return { id, ...r }
}

export async function remove(id: string, actor: string) {
  await db().begin(async (tx) => {
    const cur = await repo.findOne(id)
    if (!cur) throw Errors.notFound(tr('Rute'))
    if (cur.kind !== 'custom') throw Errors.conflict(tr('Rute bawaan fleet tidak bisa dihapus.'))
    if (await repo.isUsed(tx, id))
      throw Errors.conflict(tr('Rute ini sudah pernah dikirim ke unit, jadi disimpan sebagai riwayat.'))
    await repo.remove(tx, id)
    await repo.audit(tx, actor, 'route_delete', id, {})
  })
  await publishUi({ type: 'site_changed', data: { kind: 'route', id } })
  return { id }
}

/** Data rute untuk perintah `follow_route` (dipakai dispatch). */
export async function routeForOrder(
  id: string,
): Promise<{ id: string; name: string; fromNode: string; toNode: string; edges: EdgeRef[] }> {
  const r = await repo.findOne(id)
  if (!r?.fromNode || !r.toNode || r.edges.length === 0) throw Errors.notFound(tr('Rute'))
  return { id: r.id, name: r.name, fromNode: r.fromNode, toNode: r.toNode, edges: r.edges }
}

/** Kirim rute ke unit terpilih atau semua truk di fleet. Unit yang tidak bisa (mis. breakdown) dilewati. */
export async function send(
  id: string,
  target: { unitIds: string[]; fleetId?: string; note?: string },
  actor: string,
) {
  await routeForOrder(id)
  const unitIds = [
    ...new Set([...target.unitIds, ...(target.fleetId ? await repo.fleetTrucks(target.fleetId) : [])]),
  ]
  if (unitIds.length === 0) throw Errors.badRequest(tr('Fleet ini belum punya truk. Pilih unit lain.'))
  const sent: string[] = []
  const skipped: { unitId: string; reason: string }[] = []
  for (const unitId of unitIds) {
    try {
      await createOrder({ unitId, kind: 'follow_route', routeId: id, note: target.note }, actor)
      sent.push(unitId)
    } catch (e) {
      if (!(e instanceof AppError)) throw e
      skipped.push({ unitId, reason: e.message })
    }
  }
  return { sent, skipped }
}
