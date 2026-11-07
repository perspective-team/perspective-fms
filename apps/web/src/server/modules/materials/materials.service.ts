import 'server-only'
import { materialLocks } from '@fms/domain'
import {
  MATERIAL_MSG,
  type MaterialCreateInput,
  type MaterialDto,
  type MaterialPatchInput,
  type MaterialsResponse,
  unitAllowed,
} from '@fms/shared'
import { tr } from '@/lib/i18n'
import { usageText } from '@/lib/material-text'
import { db, type Tx } from '../../db'
import { AppError, Errors } from '../../http'
import { logger } from '../../logger'
import { publishOps, publishUi } from '../../ops'
import { siteNow } from '../units/units.controller'
import * as repo from './materials.repository'

const DAY_MS = 86_400_000
const EMPTY_USAGE = { fleets: 0, activeFleetIds: [], geofences: 0, cycles: 0, cycles30d: 0, targets: 0 }

export async function list(): Promise<MaterialsResponse> {
  const now = await siteNow()
  const sql = db()
  const [rows, payloads, usage, truckModels] = await Promise.all([
    repo.list(sql),
    repo.payloads(sql),
    repo.usage(new Date(now.getTime() - 30 * DAY_MS), sql),
    repo.truckModels(sql),
  ])
  const materials: MaterialDto[] = rows.map((m) => ({
    code: m.code,
    name: m.name,
    kind: m.kind,
    unit: m.unit,
    densityTPerBcm: m.densityTPerBcm,
    color: m.color,
    sort: m.sort,
    isActive: m.isActive,
    updatedAt: m.updatedAt?.toISOString() ?? null,
    updatedBy: m.updatedBy,
    payloads: payloads
      .filter((p) => p.materialCode === m.code)
      .map((p) => ({ modelId: p.modelId, payload: p.payload }))
      .sort((a, b) => a.modelId.localeCompare(b.modelId)),
    usage: usage.get(m.code) ?? EMPTY_USAGE,
  }))
  return { materials, truckModels }
}

const notFound = (code: string) => Errors.notFound(tr('Material {0}', code))

async function checkModels(tx: Tx, list: { modelId: string }[]): Promise<void> {
  if (list.length === 0) return
  const known = new Set(await repo.dumpTruckModelIds(tx))
  const bad = list.find((p) => !known.has(p.modelId))
  if (bad)
    throw new AppError(
      400,
      'MATERIAL_MODEL_UNKNOWN',
      tr('Model truk {0} tidak dikenal. Muat ulang halaman lalu pilih model dari daftar.', bad.modelId),
    )
}

/** Setiap model yang tadinya punya payload harus tetap punya minimal satu (fallback payload tidak pernah 0). */
async function checkPayloadLast(tx: Tx, before: string[]): Promise<void> {
  const after = new Set(await repo.modelsWithPayload(tx))
  const lost = before.find((m) => !after.has(m))
  if (lost)
    throw new AppError(
      409,
      'PAYLOAD_LAST',
      tr(
        'Model {0} harus punya payload minimal untuk satu material. Isi payload material lain dulu sebelum mengosongkan yang ini.',
        lost,
      ),
    )
}

/** Sesudah commit: worker memuat ulang material + payload, browser mengambil ulang daftar. */
async function announce(code: string, actor: string): Promise<void> {
  try {
    const ts = (await siteNow()).toISOString()
    await publishOps({ type: 'materials_changed', ts, actor, code })
    await publishUi({ type: 'site_changed', data: { kind: 'materials', id: code } })
  } catch (err) {
    logger.warn({ err, code }, 'material tersimpan, pemberitahuan gagal')
  }
}

export async function create(input: MaterialCreateInput, actor: string): Promise<{ code: string }> {
  const at = await siteNow()
  await db().begin(async (tx) => {
    if (await repo.exists(tx, input.code))
      throw new AppError(
        409,
        'MATERIAL_EXISTS',
        tr('Kode {0} sudah dipakai material lain. Pakai kode lain.', input.code),
      )
    await checkModels(tx, input.payloads)
    await repo.insert(tx, input, actor, at)
    await repo.replacePayloads(tx, input.code, input.payloads)
    await repo.audit(tx, actor, 'material_create', input.code, { ...input })
  })
  await announce(input.code, actor)
  return { code: input.code }
}

export async function update(
  code: string,
  patch: MaterialPatchInput,
  actor: string,
): Promise<{ code: string }> {
  const at = await siteNow()
  await db().begin(async (tx) => {
    const row = await repo.findForUpdate(tx, code)
    if (!row) throw notFound(code)
    const kind = patch.kind ?? row.kind
    const unit = patch.unit ?? row.unit
    if (!unitAllowed(kind, unit)) throw new AppError(400, 'MATERIAL_UNIT_KIND', tr(MATERIAL_MSG.unitKind))
    const usage = await repo.usageOf(tx, code)
    if ((kind !== row.kind || unit !== row.unit) && materialLocks(usage).unitKindLocked)
      throw new AppError(
        409,
        'MATERIAL_LOCKED',
        tr(
          'Satuan dan jenis {0} tidak bisa diubah karena sudah dipakai ({1}). Buat material baru kalau satuannya beda.',
          code,
          usageText(usage),
        ),
      )
    if (patch.isActive === false && usage.activeFleetIds.length > 0)
      throw new AppError(
        409,
        'MATERIAL_IN_ACTIVE_FLEET',
        tr(
          '{0} masih dipakai fleet aktif {1}. Ganti material fleet itu atau nonaktifkan fleetnya dulu.',
          code,
          usage.activeFleetIds.join(', '),
        ),
      )
    const before = await repo.modelsWithPayload(tx)
    await repo.update(tx, code, row, patch, actor, at)
    if (patch.payloads) {
      await checkModels(tx, patch.payloads)
      await repo.replacePayloads(tx, code, patch.payloads)
    }
    await checkPayloadLast(tx, before)
    await repo.audit(tx, actor, 'material_update', code, { ...patch })
  })
  await announce(code, actor)
  return { code }
}

const isFkViolation = (e: unknown) => (e as { code?: string } | null)?.code === '23503'

export async function remove(code: string, actor: string): Promise<{ code: string }> {
  const inUse = (detail: string) =>
    new AppError(
      409,
      'MATERIAL_IN_USE',
      tr('{0} tidak bisa dihapus. Dipakai di {1}. Nonaktifkan saja.', code, detail),
    )
  try {
    await db().begin(async (tx) => {
      const row = await repo.findForUpdate(tx, code)
      if (!row) throw notFound(code)
      const usage = await repo.usageOf(tx, code)
      if (!materialLocks(usage).deletable) throw inUse(usageText(usage))
      const before = await repo.modelsWithPayload(tx)
      await repo.removeMaterial(tx, code)
      await checkPayloadLast(tx, before)
      await repo.audit(tx, actor, 'material_delete', code, { name: row.name })
    })
  } catch (e) {
    // ritase/fleet/geofence yang masuk di sela cek dan DELETE: tetap 409 yang jelas, bukan 500
    if (isFkViolation(e)) throw inUse(usageText(await repo.usageOf(db(), code)) || tr('data lain'))
    throw e
  }
  await announce(code, actor)
  return { code }
}
