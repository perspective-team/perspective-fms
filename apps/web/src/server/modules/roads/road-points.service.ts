import 'server-only'
import { chainOffsetAt, formatSta } from '@fms/domain'
import { tr } from '@/lib/i18n'
import { db } from '../../db'
import { AppError, Errors } from '../../http'
import type { CreateStaInput, UpdateStaInput } from './road-points.schema'
import * as repo from './roads.repository'
import { announce } from './roads.service'

/** Jarak tempel STA manual ke ruas aktif terdekat (m). */
const STA_SNAP_M = 30

export async function createSta(
  input: CreateStaInput,
  actor: string,
): Promise<{ id: string; segmentId: string; offsetM: number; label: string }> {
  const out = await db().begin(async (tx) => {
    await repo.lockIds(tx)
    const at = await repo.nearestSegment(tx, input.lon, input.lat, STA_SNAP_M)
    if (!at)
      throw new AppError(
        400,
        'STA_NO_ROAD',
        tr('Titik STA lebih dari 30 m dari jalan. Klik lebih dekat ke jalan.'),
      )
    // klik/retry dua kali di titik yang sama: STA yang sudah ada dipakai
    const same = await repo.samePointAt(tx, { ...at, kind: 'sta', signType: null })
    if (same)
      return {
        id: same.id,
        segmentId: at.segmentId,
        offsetM: at.offsetM,
        label: same.label ?? '',
        fresh: false,
      }
    const m = chainOffsetAt(await repo.roadChainSegments(tx, at.roadCode), at.segmentId, at.offsetM)
    const label = input.label ?? formatSta(m ?? at.offsetM)
    const id = await repo.nextStaId(tx)
    await repo.insertSta(tx, {
      id,
      segmentId: at.segmentId,
      offsetM: at.offsetM,
      label,
      lon: at.lon,
      lat: at.lat,
      actor,
    })
    await repo.audit(tx, actor, 'road_sta_create', at.segmentId, { id, label })
    return { id, segmentId: at.segmentId, offsetM: at.offsetM, label, fresh: true }
  })
  if (out.fresh) await announce([out.segmentId], actor)
  return { id: out.id, segmentId: out.segmentId, offsetM: out.offsetM, label: out.label }
}

export async function updateSta(id: string, patch: UpdateStaInput, actor: string): Promise<{ id: string }> {
  const segmentId = await db().begin(async (tx) => {
    const seg = await repo.staSegment(tx, id)
    if (!seg) throw Errors.notFound('STA')
    await repo.updateSta(tx, id, patch)
    await repo.audit(tx, actor, 'road_sta_update', seg, { id, fields: Object.keys(patch) })
    return seg
  })
  await announce([segmentId], actor)
  return { id }
}

/** STA tidak punya riwayat: dihapus permanen. */
export async function removeSta(id: string, actor: string): Promise<{ id: string }> {
  const segmentId = await db().begin(async (tx) => {
    const seg = await repo.staSegment(tx, id)
    if (!seg) throw Errors.notFound('STA')
    await repo.deleteSta(tx, id)
    await repo.audit(tx, actor, 'road_sta_delete', seg, { id })
    return seg
  })
  await announce([segmentId], actor)
  return { id }
}

export async function listSta() {
  return repo.listSta()
}
