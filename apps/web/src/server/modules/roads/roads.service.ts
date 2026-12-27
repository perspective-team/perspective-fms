import 'server-only'
import { rebuildRouteGeom } from '@fms/db'
import {
  chainOffsetAt,
  cutOffBy,
  NODE_WARP_M,
  type Snap,
  signLimit,
  snapEndpoint,
  splitEdgeRefs,
  splitLineAt,
  staPoints,
  warpLineEnd,
} from '@fms/domain'
import type { SignType } from '@fms/shared'
import { tr } from '@/lib/i18n'
import { afterCommit } from '../../after-commit'
import { db, type Tx } from '../../db'
import { AppError, Errors } from '../../http'
import { publishOps, publishUi, sendSim } from '../../ops'
import { buildRoadGraph, resetRoadGraph } from '../routes/road-graph'
import { siteNow } from '../units/units.controller'
import * as repo from './roads.repository'
import type { CreateNodeInput, CreateRoadInput, MoveNodeInput, UpdateRoadInput } from './roads.schema'

/** Panjang minimal jalan baru (m). */
const MIN_LENGTH_M = 20

type Feature<G, P> = { type: 'Feature'; id?: string; geometry: G; properties: P }
type FC<G, P> = { type: 'FeatureCollection'; features: Feature<G, P>[] }
type Line = { type: 'LineString'; coordinates: [number, number][] }
type Pt = { type: 'Point'; coordinates: [number, number] }

export type StaProps = {
  label: string
  m: number
  m100: boolean
  road: string
  segment_id: string
  source: 'auto' | 'manual'
  /** sudut label searah jalan (STA otomatis) */
  rot?: number
  id?: string
}

/**
 * Jalan berubah: worker (ops `road_changed`), simulator (`roads_changed`), dan semua layar (`site_changed` road)
 * memuat ulang dari DB; graf web dibangun ulang saat dipakai berikutnya.
 */
export async function announce(segmentIds: string[], actor: string) {
  resetRoadGraph()
  await afterCommit('kabar jalan', async () => {
    await publishOps({ type: 'road_changed', ts: (await siteNow()).toISOString(), actor, segmentIds })
    await publishUi({ type: 'site_changed', data: { kind: 'road' } })
    await sendSim({ cmd: 'roads_changed' })
  })
}

/**
 * Pecah ruas di `atM` (m dari from_node): potongan awal tetap ID lama, potongan akhir ID baru dengan kode jalan
 * dan sumber yang sama. Rute yang lewat ruas ini ditulis ulang dan geometrinya dibangun ulang.
 */
export async function splitSegment(
  tx: Tx,
  edgeId: string,
  atM: number,
  name: string,
  actor: string,
  kind = 'junction',
): Promise<{ nodeId: string; newEdgeId: string }> {
  const seg = await repo.segmentForUpdate(tx, edgeId)
  if (!seg) throw Errors.notFound(tr('Ruas jalan'))
  const [a, b] = splitLineAt(seg.coordinates, atM)
  const nodeId = await repo.nextNodeId(tx)
  await repo.insertNode(tx, {
    id: nodeId,
    kind,
    name,
    lonlat: a[a.length - 1] as [number, number],
    actor,
  })
  const newEdgeId = await repo.nextSegmentId(tx)
  const cutM = await repo.shortenSegment(tx, edgeId, a, nodeId)
  await repo.insertSegment(tx, { ...seg, id: newEdgeId, fromNode: nodeId, coordinates: b, actor })
  await repo.movePoints(tx, edgeId, newEdgeId, cutM)
  await carrySpeedSigns(tx, edgeId, newEdgeId, cutM, a[a.length - 1] as [number, number], actor)
  const using = await repo.routesUsing(tx, edgeId)
  if (using.length > 0) {
    const g = await buildRoadGraph(tx)
    for (const r of using) {
      const edges = splitEdgeRefs(r.edges, edgeId, newEdgeId)
      const lengthM =
        Math.round(edges.reduce((s, e) => s + (g.edges.get(e.edge)?.length_m ?? 0), 0) * 10) / 10
      await repo.updateRouteEdges(tx, {
        id: r.id,
        edges,
        nodeIds: g.nodeSequence(edges, r.fromNode),
        lengthM,
      })
    }
    const broken = await rebuildRouteGeom(
      tx as never,
      using.map((r) => r.id),
    )
    if (broken > 0) throw new Error(`${broken} rute gagal dibangun ulang setelah ruas ${edgeId} dipecah`)
  }
  await repo.audit(tx, actor, 'road_split', edgeId, { newEdgeId, nodeId, atM: Math.round(atM * 10) / 10 })
  return { nodeId, newEdgeId }
}

/**
 * Rambu batas speed berlaku sampai ujung ruas. Setelah ruas dipecah, batas yang berlaku di titik potong diteruskan
 * dengan salinan rambu di simpul baru: searah ke potongan baru (offset 0), berlawanan ke potongan lama (offset potong).
 * Tanpa ini sebagian jalan diam-diam kembali ke batas ruas.
 */
async function carrySpeedSigns(
  tx: Tx,
  aId: string,
  bId: string,
  cutM: number,
  at: [number, number],
  actor: string,
) {
  const rows = await repo.speedSignsOn(tx, [aId, bId])
  const onA = rows.filter((s) => s.segmentId === aId)
  const onB = rows.filter((s) => s.segmentId === bId)
  const carry = [
    { from: signLimit(onA, aId, cutM, 'forward'), seg: bId, offsetM: 0, direction: 'forward' as const },
    { from: signLimit(onB, bId, 0, 'reverse'), seg: aId, offsetM: cutM, direction: 'reverse' as const },
  ]
  for (const c of carry) {
    const src = c.from && rows.find((r) => r.id === c.from?.id)
    if (!src) continue
    await repo.insertSign(tx, {
      id: await repo.nextSignId(tx),
      segmentId: c.seg,
      offsetM: c.offsetM,
      signType: 'speed_limit',
      speedLimitKmh: src.kmh,
      label: src.label,
      direction: c.direction,
      source: src.source,
      props: { carried_from: src.id },
      lon: at[0],
      lat: at[1],
      actor,
    })
  }
}

const sameAnchor = (a: Snap, b: Snap) =>
  (a.kind === 'node' && b.kind === 'node' && a.nodeId === b.nodeId) ||
  (a.kind === 'segment' && b.kind === 'segment' && a.edgeId === b.edgeId)

export async function createRoad(
  input: CreateRoadInput,
  actor: string,
): Promise<{ id: string; roadCode: string; fromNode: string; toNode: string; split: string[] }> {
  const out = await db().begin(async (tx) => {
    await repo.lockIds(tx)
    if (await repo.codeExists(tx, input.roadCode))
      throw new AppError(
        409,
        'ROAD_CODE_EXISTS',
        tr('Kode jalan {0} sudah dipakai. Pakai kode lain.', input.roadCode),
      )
    const g = await buildRoadGraph(tx)
    const coords = input.coordinates.map(([lon, lat]) => [lon, lat] as [number, number])
    const start = snapEndpoint(g, coords[0] as [number, number])
    const end = snapEndpoint(g, coords[coords.length - 1] as [number, number])
    if (sameAnchor(start, end))
      throw new AppError(
        400,
        'ROAD_SAME_ANCHOR',
        tr('Kedua ujung jalan menempel ke simpul atau ruas yang sama. Pindahkan salah satu ujung.'),
      )
    coords[0] = start.lonlat
    coords[coords.length - 1] = end.lonlat
    if ((await repo.lengthOf(tx, coords)) < MIN_LENGTH_M)
      throw new AppError(
        400,
        'ROAD_TOO_SHORT',
        tr('Jalan terlalu pendek (minimal 20 m). Tambah titik lebih jauh.'),
      )
    const split: string[] = []
    // ujung jalan jadi simpul: simpul yang ada, simpul baru di tengah ruas (ruas dipecah), atau simpul ujung baru
    const anchor = async (s: Snap): Promise<string> => {
      if (s.kind === 'node') return s.nodeId
      if (s.kind === 'segment') {
        const r = await splitSegment(tx, s.edgeId, s.atM, `Simpang ${input.roadCode}`, actor)
        split.push(s.edgeId, r.newEdgeId)
        return r.nodeId
      }
      const id = await repo.nextNodeId(tx)
      await repo.insertNode(tx, {
        id,
        kind: 'junction',
        name: `Ujung ${input.roadCode}`,
        lonlat: s.lonlat,
        actor,
      })
      return id
    }
    const fromNode = await anchor(start)
    const toNode = await anchor(end)
    const id = await repo.nextSegmentId(tx)
    await repo.insertSegment(tx, {
      id,
      roadCode: input.roadCode,
      roadName: input.roadName,
      fromNode,
      toNode,
      kind: input.kind,
      speedLimitKmh: input.speedLimitKmh,
      widthM: input.widthM,
      gradePct: null,
      twoWay: input.twoWay,
      source: 'editor',
      isActive: true,
      coordinates: coords,
      actor,
    })
    await repo.audit(tx, actor, 'road_create', id, { roadCode: input.roadCode, fromNode, toNode, split })
    return { id, roadCode: input.roadCode, fromNode, toNode, split }
  })
  await announce([out.id, ...out.split], actor)
  return out
}

export async function updateRoad(id: string, patch: UpdateRoadInput, actor: string): Promise<{ id: string }> {
  await db().begin(async (tx) => {
    // tutup/satu arah dicek terhadap seluruh graf: serialkan dengan perubahan jalan lain (#46),
    // urutan kunci sama dengan createRoad (lockIds dulu, baru baris ruas)
    if (patch.isActive === false || patch.twoWay === false) await repo.lockIds(tx)
    const cur = await repo.segmentForUpdate(tx, id)
    if (!cur) throw Errors.notFound(tr('Ruas jalan'))
    if (patch.isActive === false || patch.twoWay === false) {
      const fleet = await repo.activeFleetUsing(tx, id)
      if (fleet)
        throw new AppError(
          409,
          'ROAD_IN_FLEET',
          tr('Ruas {0} dipakai rute fleet aktif {1}. Ubah fleet di Setting fleet dulu.', id, fleet),
        )
      // jaringan site berbentuk pohon: ruas satu-satunya jalan ke simpul penting tidak boleh diputus
      // (simulator dan rute tidak bisa lagi mencapai simpul itu)
      const change = {
        ...(patch.isActive === false ? { active: false } : {}),
        ...(patch.twoWay === false ? { two_way: false } : {}),
      }
      const cut = cutOffBy(await buildRoadGraph(tx), id, change, await repo.keyNodeIds(tx))
      if (cut.length > 0)
        throw new AppError(
          409,
          'ROAD_CUTS_OFF',
          tr(
            'Ruas {0} satu-satunya jalan ke {1}. Buat jalan pengganti dulu.',
            id,
            cut.slice(0, 3).join(', '),
          ),
        )
    }
    const { coordinates, confirmRouteChange, ...fields } = patch
    if (coordinates) {
      // engsel digeser: rute fleet aktif lewat sini ikut berubah panjangnya, konfirmasi dulu
      if (!confirmRouteChange) {
        const fleet = await repo.activeFleetUsing(tx, id)
        if (fleet)
          throw new AppError(
            409,
            'ROAD_ROUTE_CONFIRM',
            tr(
              'Ruas {0} dipakai rute fleet aktif {1}. Rute ikut dihitung ulang. Konfirmasi dulu sebelum menyimpan.',
              id,
              fleet,
            ),
          )
      }
      // ujung garis selalu di simpulnya: engsel yang diubah cuma titik tengah
      const ends = await repo.segmentEnds(tx, id)
      const line = coordinates.map(([lon, lat]) => [lon, lat] as [number, number])
      if (ends) {
        line[0] = ends.from
        line[line.length - 1] = ends.to
      }
      await repo.setSegmentLine(tx, id, line)
      await repo.replacePointsOnSegment(tx, id)
      await rebuildRoutesThrough(tx, [id], `engsel ruas ${id} diubah`)
    }
    if (Object.keys(fields).length > 0) await repo.updateSegment(tx, id, fields)
    await repo.audit(tx, actor, 'road_update', id, {
      fields: Object.keys(patch).filter((k) => k !== 'confirmRouteChange'),
    })
  })
  await announce([id], actor)
  return { id }
}

export async function removeRoad(id: string, actor: string): Promise<{ id: string }> {
  await db().begin(async (tx) => {
    const cur = await repo.segmentForUpdate(tx, id)
    if (!cur) throw Errors.notFound(tr('Ruas jalan'))
    if (cur.source !== 'editor')
      throw new AppError(
        409,
        'ROAD_SITE',
        tr('Jalan bawaan site tidak bisa dihapus. Nonaktifkan saja kalau tidak dipakai.'),
      )
    if (await repo.usedByRoute(tx, id))
      throw new AppError(
        409,
        'ROAD_USED',
        tr('Ruas ini sudah pernah dipakai rute, jadi disimpan sebagai riwayat. Nonaktifkan saja.'),
      )
    await repo.deleteSegment(tx, id)
    await repo.audit(tx, actor, 'road_delete', id, { roadCode: cur.roadCode })
  })
  await announce([id], actor)
  return { id }
}

export type SignProps = {
  id: string
  sign_type: SignType
  speed_limit_kmh: number | null
  label: string | null
  direction: 'forward' | 'reverse' | 'both'
  /** arah lintasan di rambu (derajat kompas), null untuk dua arah */
  bearing: number | null
  segment_id: string
  road: string
  from_node: string
  to_node: string
  source: 'editor' | 'dxf'
  is_active: boolean
}

/**
 * Pindah simpul di dalam transaksi yang sudah terbuka (dan sudah `lockIds`): simpul, ujung ruas yang menempel,
 * titik di ruas, lalu rute yang lewat ruas itu ditulis ulang. Konfirmasi rute fleet urusan pemanggil.
 * Dipakai way point yang diseret dan titik henti area kerja yang ikut area-nya digeser.
 */
export async function moveNodeTx(
  tx: Tx,
  id: string,
  lon: number,
  lat: number,
  props: Record<string, unknown>,
  segmentIds: string[],
): Promise<void> {
  await repo.moveNodeGeom(tx, id, lon, lat, props)
  // ruas yang menempel ditekuk ikut simpul (penuh di ujungnya, memudar sepanjang garis), bukan cuma titik
  // ujungnya yang dipindah: itu membuat potongan lurus panjang yang kelihatan seperti road baru
  for (const sg of await repo.segmentLinesAtNode(tx, id)) {
    const end = sg.fromNode === id && sg.toNode === id ? 'both' : sg.fromNode === id ? 'start' : 'end'
    await repo.setSegmentLine(tx, sg.id, warpLineEnd(sg.coordinates, [lon, lat], end, undefined, NODE_WARP_M))
  }
  await repo.replacePointsAtNode(tx, id)
  await rebuildRoutesThrough(tx, segmentIds, `simpul ${id} digeser`)
}

/**
 * Garis ruas berubah (simpul digeser, engsel digeser): rute yang lewat ruas itu dapat panjang dan garis baru.
 * Daftar edge rute tetap karena ID ruasnya tetap.
 */
async function rebuildRoutesThrough(tx: Tx, segmentIds: string[], why: string) {
  const routes = new Map<string, repo.RouteEdgesRow>()
  for (const edgeId of segmentIds) {
    for (const r of await repo.routesUsing(tx, edgeId)) routes.set(r.id, r)
  }
  if (routes.size === 0) return
  const g = await buildRoadGraph(tx)
  for (const r of routes.values()) {
    const lengthM =
      Math.round(r.edges.reduce((s, e) => s + (g.edges.get(e.edge)?.length_m ?? 0), 0) * 10) / 10
    await repo.updateRouteEdges(tx, {
      id: r.id,
      edges: r.edges,
      nodeIds: g.nodeSequence(r.edges, r.fromNode),
      lengthM,
    })
  }
  const broken = await rebuildRouteGeom(tx as never, [...routes.keys()])
  if (broken > 0) throw new Error(`${broken} rute gagal dibangun ulang setelah ${why}`)
}

/** Ruas yang menempel di simpul + nama fleet aktif pertama yang rutenya lewat salah satunya (null = tidak ada). */
export async function nodeRouteUse(
  tx: Tx,
  id: string,
): Promise<{ segmentIds: string[]; fleet: string | null }> {
  const segmentIds = await repo.segmentIdsAtNode(tx, id)
  for (const edgeId of segmentIds) {
    const fleet = await repo.activeFleetUsing(tx, edgeId)
    if (fleet) return { segmentIds, fleet }
  }
  return { segmentIds, fleet: null }
}

/**
 * Way point digeser di Site Editor: simpulnya pindah, ujung tiap ruas yang menempel ikut, panjang ruas
 * dan titik di ruas (STA manual, rambu) dihitung ulang, lalu rute yang lewat ruas itu dibangun ulang.
 * Daftar edge rute tidak berubah karena ID ruasnya tetap, yang berubah panjang dan garisnya.
 */
export async function moveNode(id: string, input: MoveNodeInput, actor: string): Promise<{ id: string }> {
  const affected = await db().begin(async (tx) => {
    // urutan kunci sama dengan createRoad: lockIds dulu, baru baris simpul
    await repo.lockIds(tx)
    const cur = await repo.nodeForUpdate(tx, id)
    if (!cur) throw Errors.notFound(tr('Simpul jalan'))
    const props = { ...cur.props }
    if (input.color !== undefined) {
      if (input.color === null) delete props.color
      else props.color = input.color
    }
    // cuma ganti warna: posisi, ruas, dan rute tidak tersentuh
    if (input.lon === undefined || input.lat === undefined) {
      await repo.setNodeProps(tx, id, props)
      await repo.audit(tx, actor, 'road_node_color', id, { color: input.color ?? null }, 'road_node')
      return []
    }
    const { lon, lat } = input
    const segmentIds = await repo.segmentIdsAtNode(tx, id)
    // rute fleet aktif lewat sini: panjang rute dan perintah truk ikut berubah, konfirmasi dulu
    if (!input.confirmRouteChange) {
      for (const edgeId of segmentIds) {
        const fleet = await repo.activeFleetUsing(tx, edgeId)
        if (fleet)
          throw new AppError(
            409,
            'NODE_ROUTE_CONFIRM',
            tr(
              'Simpul {0} dipakai rute fleet aktif {1}. Rute ikut dihitung ulang. Konfirmasi dulu sebelum menggeser.',
              id,
              fleet,
            ),
          )
      }
    }
    await moveNodeTx(tx, id, lon, lat, props, segmentIds)
    await repo.audit(
      tx,
      actor,
      'road_node_move',
      id,
      {
        lon,
        lat,
        segments: segmentIds,
        ...(input.color !== undefined ? { color: input.color } : {}),
      },
      'road_node',
    )
    return segmentIds
  })
  await announce(affected, actor)
  return { id }
}

/** Jarak minimal way point baru dari ujung ruas (m): lebih dekat dari ini, pakai simpul yang sudah ada. */
const NODE_MIN_GAP_M = 5

/**
 * Way point baru dari Site Editor: titik yang diklik ditempel ke ruas aktif terdekat (maks 25 m), ruas dipecah di
 * situ. Simpulnya `kind: waypoint`, jadi tidak ikut digambar sebagai persimpangan. Rute yang lewat ruas itu ditulis
 * ulang dengan dua potongan (panjang dan garis tetap), jadi tanpa konfirmasi rute.
 */
export async function createNode(input: CreateNodeInput, actor: string): Promise<{ id: string }> {
  const out = await db().begin(async (tx) => {
    await repo.lockIds(tx)
    const g = await buildRoadGraph(tx)
    const snap = snapEndpoint(g, [input.lon, input.lat])
    if (snap.kind === 'node')
      throw new AppError(
        409,
        'NODE_EXISTS',
        tr('Sudah ada simpul {0} di dekat titik ini. Klik lebih jauh dari simpul itu.', snap.nodeId),
      )
    if (snap.kind === 'free')
      throw new AppError(
        400,
        'NODE_OFF_ROAD',
        tr('Way point harus di atas jalan. Klik di garis jalan, maksimal 25 m darinya.'),
      )
    const len = g.edges.get(snap.edgeId)?.length_m ?? 0
    if (snap.atM < NODE_MIN_GAP_M || snap.atM > len - NODE_MIN_GAP_M)
      throw new AppError(
        409,
        'NODE_EXISTS',
        tr('Titik ini terlalu dekat ujung ruas {0}. Klik lebih ke tengah ruas.', snap.edgeId),
      )
    const r = await splitSegment(tx, snap.edgeId, snap.atM, tr('Way point'), actor, 'waypoint')
    if (input.color) await repo.setNodeProps(tx, r.nodeId, { color: input.color })
    await repo.audit(
      tx,
      actor,
      'road_node_create',
      r.nodeId,
      { segment: snap.edgeId, newSegment: r.newEdgeId, color: input.color ?? null },
      'road_node',
    )
    return { id: r.nodeId, segments: [snap.edgeId, r.newEdgeId] }
  })
  await announce(out.segments, actor)
  return { id: out.id }
}

/** Ruas, simpul, STA (otomatis tiap 50 m per kode jalan), dan rambu sebagai GeoJSON untuk peta dan editor. */
export async function roadsGeo(): Promise<{
  segments: FC<Line, Record<string, unknown>>
  nodes: FC<Pt, Record<string, unknown>>
  sta: FC<Pt, StaProps>
  signs: FC<Pt, SignProps>
}> {
  const [segs, nodes, manual, signRows] = await Promise.all([
    repo.segmentsGeo(),
    repo.nodes(),
    repo.listSta(),
    repo.listSigns(),
  ])
  const speedSigned = new Set(signRows.filter((s) => s.signType === 'speed_limit').map((s) => s.segmentId))
  const degree = new Map<string, number>()
  for (const sg of segs)
    for (const n of sg.fromNode === sg.toNode ? [sg.fromNode] : [sg.fromNode, sg.toNode])
      degree.set(n, (degree.get(n) ?? 0) + 1)
  const chain = segs.map((s) => ({
    id: s.id,
    road: s.roadCode,
    from_node: s.fromNode,
    to_node: s.toNode,
    coordinates: s.geometry.coordinates,
    active: s.isActive,
  }))
  const auto = staPoints(chain)
  const segActive = new Map(segs.map((s) => [s.id, s.isActive]))
  const manualFeatures: Feature<Pt, StaProps>[] = manual
    .filter((p) => p.isActive && segActive.get(p.segmentId) !== false)
    .map((p) => ({
      type: 'Feature',
      id: p.id,
      geometry: { type: 'Point', coordinates: [round7(p.lon), round7(p.lat)] },
      properties: {
        id: p.id,
        label: p.label,
        m: Math.round(chainOffsetAt(chain, p.segmentId, p.offsetM) ?? p.offsetM),
        m100: false,
        road: p.road,
        segment_id: p.segmentId,
        source: 'manual',
      },
    }))
  return {
    segments: {
      type: 'FeatureCollection',
      features: segs.map((s) => ({
        type: 'Feature',
        id: s.id,
        geometry: s.geometry,
        properties: {
          id: s.id,
          road: s.roadCode,
          road_name: s.roadName,
          kind: s.kind,
          from_node: s.fromNode,
          to_node: s.toNode,
          length_m: s.lengthM,
          speed_limit_kmh: s.speedLimitKmh,
          width_m: s.widthM,
          grade_pct: s.gradePct,
          two_way: s.twoWay,
          source: s.source,
          is_active: s.isActive,
          used: s.used,
          has_speed_sign: speedSigned.has(s.id),
        },
      })),
    },
    nodes: {
      type: 'FeatureCollection',
      features: nodes.map((n) => ({
        type: 'Feature',
        id: n.id,
        geometry: n.geometry,
        properties: {
          id: n.id,
          kind: n.kind,
          name: n.name,
          source: n.source,
          color: typeof n.props.color === 'string' ? n.props.color : null,
          // jumlah ruas yang menempel: >= 3 = persimpangan, 1 = ujung road (editor membedakan gambarnya)
          degree: degree.get(n.id) ?? 0,
        },
      })),
    },
    sta: {
      type: 'FeatureCollection',
      features: [
        ...auto.map(
          (p): Feature<Pt, StaProps> => ({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [round7(p.lon), round7(p.lat)] },
            properties: {
              label: p.label,
              m: p.m,
              m100: p.m100,
              road: p.road,
              segment_id: p.segmentId,
              rot: p.rot,
              source: 'auto',
            },
          }),
        ),
        ...manualFeatures,
      ],
    },
    signs: {
      type: 'FeatureCollection',
      features: signRows.map((s) => ({
        type: 'Feature',
        id: s.id,
        geometry: { type: 'Point', coordinates: [round7(s.lon), round7(s.lat)] },
        properties: {
          id: s.id,
          sign_type: s.signType as SignType,
          speed_limit_kmh: s.speedLimitKmh,
          label: s.label,
          direction: s.direction,
          bearing: s.bearing === null ? null : Math.round(s.bearing * 10) / 10,
          segment_id: s.segmentId,
          road: s.road,
          from_node: s.fromNode,
          to_node: s.toNode,
          source: s.source,
          is_active: true,
        },
      })),
    },
  }
}

const round7 = (v: number) => Math.round(v * 1e7) / 1e7
