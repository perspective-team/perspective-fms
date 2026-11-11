import 'server-only'
import { type Db, fillGeofenceNode } from '@fms/db'
import { localized, tr } from '@/lib/i18n'
import { db, type Tx } from '../../db'
import { AppError, Errors } from '../../http'
import { publishOps, publishUi } from '../../ops'
import { siteNow } from '../units/units.controller'
import * as repo from './geofences.repository'
import { type CreateGeofenceInput, ID_PREFIX, type UpdateGeofenceInput } from './geofences.schema'

const INVALID = localized(
  localized(
    localized(
      'Bentuk geofence tidak valid (garisnya saling silang). Geser titik sampai tidak ada yang menyilang.',
    ),
  ),
)

/** Beri tahu worker (muat ulang tanpa restart) dan semua layar (ambil ulang geofence). */
async function announce(id: string, actor: string) {
  await publishOps({ type: 'geofence_changed', ts: (await siteNow()).toISOString(), actor, geofenceId: id })
  await publishUi({ type: 'site_changed', data: { kind: 'geofence', id } })
}

function checkFields(g: { type?: string; loaderUnitId?: string | null }) {
  if (g.type && g.type !== 'loading' && g.loaderUnitId)
    throw Errors.badRequest(
      tr('Excavator terkait hanya untuk area front. Kosongkan excavator atau ganti tipe.'),
    )
}

/** Kode material harus ada di master material (kalau tidak, FK jadi error 500). */
async function checkMaterial(tx: Tx, code: string | null | undefined) {
  if (code && !(await repo.materialExists(tx, code)))
    throw new AppError(
      400,
      'MATERIAL_UNKNOWN',
      tr('Material {0} tidak ada. Muat ulang halaman lalu pilih material dari daftar.', code),
    )
}

export async function create(input: CreateGeofenceInput, actor: string) {
  checkFields(input)
  const id = await db().begin(async (tx) => {
    await checkMaterial(tx, input.materialCode)
    if (!(await repo.isValidPolygon(tx, input.geometry))) throw Errors.badRequest(INVALID)
    const id = await repo.nextId(tx, ID_PREFIX[input.type])
    await repo.insert(tx, id, input, { source: 'editor', shape: input.shape }, actor)
    // area muat/buang: simpul jalan terdekat, supaya worker bisa mencatat muat/buang di area baru
    await fillGeofenceNode(tx as unknown as Db, id)
    await repo.audit(tx, actor, 'geofence_create', id, { name: input.name, type: input.type })
    return id
  })
  await announce(id, actor)
  return { id }
}

export async function update(id: string, patch: UpdateGeofenceInput, actor: string) {
  await db().begin(async (tx) => {
    const cur = await repo.findOne(id)
    if (!cur) throw Errors.notFound('Geofence')
    // area fleet aktif: tipe, excavator, dan status aktif diatur dari Setting fleet (geometri boleh, simpul ikut digeser)
    const changesFleetFields =
      (patch.type !== undefined && patch.type !== cur.type) ||
      (patch.loaderUnitId !== undefined && patch.loaderUnitId !== cur.loaderUnitId) ||
      patch.isActive === false
    const fleet = changesFleetFields ? await repo.activeFleetUsing(tx, id) : null
    if (fleet)
      throw new AppError(
        409,
        'GEOFENCE_IN_FLEET',
        tr(
          'Area ini dipakai fleet aktif {0}. Ubah tipe, excavator, atau status aktifnya lewat Setting fleet.',
          fleet,
        ),
      )
    const type = patch.type ?? cur.type
    checkFields({ type, loaderUnitId: patch.loaderUnitId })
    // ganti tipe dari area muat: excavator terkait ikut dilepas
    if (type !== 'loading' && patch.loaderUnitId === undefined) patch = { ...patch, loaderUnitId: null }
    await checkMaterial(tx, patch.materialCode)
    if (patch.geometry && !(await repo.isValidPolygon(tx, patch.geometry))) throw Errors.badRequest(INVALID)
    const props =
      patch.geometry || patch.shape ? { ...cur.props, shape: patch.shape ?? { kind: 'polygon' } } : null
    const { shape: _s, ...fields } = patch
    await repo.update(tx, id, fields, props)
    if (patch.geometry || (patch.type && patch.type !== cur.type))
      await fillGeofenceNode(tx as unknown as Db, id)
    await repo.audit(tx, actor, 'geofence_update', id, { fields: Object.keys(patch) })
  })
  await announce(id, actor)
  return { id }
}

export async function remove(id: string, actor: string) {
  await db().begin(async (tx) => {
    const cur = await repo.findOne(id)
    if (!cur) throw Errors.notFound('Geofence')
    if (cur.props.source !== 'editor')
      throw Errors.conflict(
        tr('Geofence bawaan peta site tidak bisa dihapus. Nonaktifkan saja kalau tidak dipakai.'),
      )
    if (await repo.isReferenced(tx, id))
      throw Errors.conflict(
        tr('Geofence ini sudah punya riwayat ritase atau keluar-masuk unit. Nonaktifkan saja.'),
      )
    await repo.remove(tx, id)
    await repo.audit(tx, actor, 'geofence_delete', id, {})
  })
  await announce(id, actor)
  return { id }
}
