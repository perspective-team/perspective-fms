import 'server-only'
import type { SignType } from '@fms/shared'
import { tr } from '@/lib/i18n'
import { db } from '../../db'
import { AppError, Errors } from '../../http'
import type { CreateSignInput, UpdateSignInput } from './road-signs.schema'
import * as repo from './roads.repository'
import { announce } from './roads.service'

/** Jarak tempel rambu ke ruas aktif terdekat (m), sama dengan STA. */
export const SIGN_SNAP_M = 30

/** Aturan per jenis: batas speed butuh angka, teks bebas butuh isi, jenis lain tanpa angka batas. */
export function checkSign(s: { signType: SignType; speedLimitKmh?: number | null; label?: string | null }) {
  if (
    s.signType === 'speed_limit' &&
    (s.speedLimitKmh == null || s.speedLimitKmh < 5 || s.speedLimitKmh > 80)
  )
    throw new AppError(
      400,
      'SIGN_LIMIT_REQUIRED',
      tr('Rambu batas kecepatan butuh angka batas (5 sampai 80 km/jam).'),
    )
  if (s.signType === 'text' && !s.label?.trim())
    throw new AppError(400, 'SIGN_TEXT_REQUIRED', tr('Rambu teks bebas butuh isi teks.'))
  return {
    signType: s.signType,
    speedLimitKmh: s.signType === 'speed_limit' ? (s.speedLimitKmh ?? null) : null,
    label: s.label?.trim() || null,
  }
}

export const signNoRoad = () =>
  new AppError(400, 'SIGN_NO_ROAD', tr('Rambu lebih dari 30 m dari jalan. Klik lebih dekat ke jalan.'))

export async function createSign(
  input: CreateSignInput,
  actor: string,
): Promise<{ id: string; segmentId: string; offsetM: number }> {
  const rule = checkSign(input)
  const out = await db().begin(async (tx) => {
    await repo.lockIds(tx)
    const at = await repo.nearestSegment(tx, input.lon, input.lat, SIGN_SNAP_M)
    if (!at) throw signNoRoad()
    // klik/retry dua kali di titik yang sama: rambu yang sudah ada dipakai
    const same = await repo.samePointAt(tx, { ...at, kind: 'sign', signType: rule.signType })
    if (same) return { id: same.id, segmentId: at.segmentId, offsetM: at.offsetM, fresh: false }
    const id = await repo.nextSignId(tx)
    await repo.insertSign(tx, {
      id,
      segmentId: at.segmentId,
      offsetM: at.offsetM,
      ...rule,
      direction: input.direction ?? 'both',
      source: 'editor',
      props: {},
      lon: at.lon,
      lat: at.lat,
      actor,
    })
    await repo.audit(tx, actor, 'road_sign_create', at.segmentId, { id, signType: rule.signType })
    return { id, segmentId: at.segmentId, offsetM: at.offsetM, fresh: true }
  })
  if (out.fresh) await announce([out.segmentId], actor)
  return { id: out.id, segmentId: out.segmentId, offsetM: out.offsetM }
}

export async function updateSign(id: string, patch: UpdateSignInput, actor: string): Promise<{ id: string }> {
  const segmentId = await db().begin(async (tx) => {
    const cur = await repo.signForUpdate(tx, id)
    if (!cur) throw Errors.notFound(tr('Rambu'))
    const rule = checkSign({
      signType: patch.signType ?? (cur.signType as SignType),
      speedLimitKmh: patch.speedLimitKmh !== undefined ? patch.speedLimitKmh : cur.speedLimitKmh,
      label: patch.label !== undefined ? patch.label : cur.label,
    })
    await repo.updateSign(tx, id, { ...rule, direction: patch.direction, isActive: patch.isActive })
    await repo.audit(tx, actor, 'road_sign_update', cur.segmentId, { id, fields: Object.keys(patch) })
    return cur.segmentId
  })
  await announce([segmentId], actor)
  return { id }
}

/** Rambu tidak punya riwayat: dihapus permanen (overspeed lama tetap menyimpan `zone_ref` sebagai teks). */
export async function removeSign(id: string, actor: string): Promise<{ id: string }> {
  const segmentId = await db().begin(async (tx) => {
    const cur = await repo.signForUpdate(tx, id)
    if (!cur) throw Errors.notFound(tr('Rambu'))
    await repo.deleteSign(tx, id)
    await repo.audit(tx, actor, 'road_sign_delete', cur.segmentId, { id })
    return cur.segmentId
  })
  await announce([segmentId], actor)
  return { id }
}
