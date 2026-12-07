import 'server-only'
import { type Db, destinationIdFor, fillGeofenceNode, upsertDestinationBox } from '@fms/db'
import { localized, tr } from '@/lib/i18n'
import { afterCommit } from '../../after-commit'
import { db, type Tx } from '../../db'
import { AppError, Errors } from '../../http'
import { publishOps, publishUi } from '../../ops'
import { activeFleetsAtArea, refreshFleetRoutes } from '../fleets/fleets.service'
import { roadGraph } from '../routes/road-graph'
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
  await afterCommit('kabar geofence', async () => {
    await publishOps({ type: 'geofence_changed', ts: (await siteNow()).toISOString(), actor, geofenceId: id })
    await publishUi({ type: 'site_changed', data: { kind: 'geofence', id } })
  })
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

/** Area kerja yang boleh punya kotak destination: front dan processor. */
const WORK = new Set(['loading', 'dumping'])
/** Jarak maksimal kotak destination dari area kerjanya (m). */
const DESTINATION_MAX_GAP_M = 30

const destinationParentError = () =>
  new AppError(
    400,
    'DESTINATION_PARENT',
    tr('Kotak destination cuma untuk area front atau processor. Pilih area kerja dulu.'),
  )

/** Potong bagian kotak destination yang menimpa area kerjanya, tolak kalau habis, jauh, atau menimpa area lain. */
async function fitDestination(tx: Tx, geometry: unknown, parentId: string) {
  const fit = await repo.fitDestination(tx, geometry, parentId)
  if (!fit.geometry)
    throw new AppError(
      400,
      'DESTINATION_EMPTY',
      tr('Kotak destination habis tertimpa area kerja. Gambar kotak di road masuk, di luar area.'),
    )
  if (fit.overlaps)
    throw new AppError(
      400,
      'DESTINATION_OVERLAP',
      tr('Kotak destination menimpa area kerja lain. Perkecil atau geser kotak.'),
    )
  if (fit.gapM > DESTINATION_MAX_GAP_M)
    throw new AppError(
      400,
      'DESTINATION_TOO_FAR',
      tr('Kotak destination lebih dari 30 m dari area kerjanya. Geser kotak sampai menempel area.'),
    )
  return fit.geometry
}

export async function create(
  input: CreateGeofenceInput,
  actor: string,
): Promise<{ id: string; destinationId?: string | null }> {
  checkFields(input)
  const out = await db().begin(async (tx) => {
    await checkMaterial(tx, input.materialCode)
    if (!(await repo.isValidPolygon(tx, input.geometry))) throw Errors.badRequest(INVALID)
    if (input.type === 'destination') {
      const parentId = input.parentId as string
      const parent = await repo.parentOf(tx, parentId)
      if (!parent || !WORK.has(parent.type)) throw destinationParentError()
      if (await repo.hasDestination(tx, parentId))
        throw new AppError(
          409,
          'DESTINATION_EXISTS',
          tr('Area ini sudah punya kotak destination. Ubah bentuknya atau buat ulang dari road masuk.'),
        )
      const geometry = await fitDestination(tx, input.geometry, parentId)
      const id = destinationIdFor(parentId)
      const fields = { speedLimitKmh: null, materialCode: null, loaderUnitId: null }
      await repo.insert(
        tx,
        id,
        { ...input, ...fields, geometry: geometry as never },
        { source: 'editor' },
        actor,
      )
      await repo.audit(tx, actor, 'geofence_create', id, { name: input.name, type: input.type, parentId })
      return { id }
    }
    const id = await repo.nextId(tx, ID_PREFIX[input.type])
    await repo.insert(
      tx,
      id,
      input,
      { source: 'editor', shape: input.shape, ...(input.urgent ? { urgent: true } : {}) },
      actor,
    )
    // area muat/buang: simpul jalan terdekat, supaya worker bisa mencatat muat/buang di area baru
    await fillGeofenceNode(tx as unknown as Db, id)
    await repo.audit(tx, actor, 'geofence_create', id, { name: input.name, type: input.type })
    // area kerja baru langsung dapat kotak destination dari jalan masuk (null = tidak ada jalan memotong)
    // request material tidak dapat kotak: tidak ada antrean, sampai tujuan dibaca dari lingkarannya
    if (!WORK.has(input.type) || input.urgent) return { id }
    return { id, destinationId: await upsertDestinationBox(tx as unknown as Db, id) }
  })
  await announce(out.id, actor)
  return out
}

/** Tombol "Buat ulang dari jalan masuk": kotak destination area kerja dihitung ulang dari jalan. */
export async function rebuildDestination(parentId: string, actor: string) {
  const id = await db().begin(async (tx) => {
    const parent = await repo.parentOf(tx, parentId)
    if (!parent) throw Errors.notFound('Geofence')
    if (!WORK.has(parent.type)) throw destinationParentError()
    const id = await upsertDestinationBox(tx as unknown as Db, parentId)
    if (!id)
      throw new AppError(
        422,
        'DESTINATION_NO_ROAD',
        tr('Belum ada road yang memotong batas area ini. Gambar kotak destination manual.'),
      )
    await repo.audit(tx, actor, 'geofence_destination_rebuild', id, { parentId })
    return id
  })
  await announce(id, actor)
  return { id }
}

export async function update(id: string, input: UpdateGeofenceInput, actor: string) {
  const { expectUpdatedAt, nodeId, confirmRouteChange, ...rest } = input
  let patch: Omit<UpdateGeofenceInput, 'expectUpdatedAt' | 'nodeId' | 'confirmRouteChange'> = rest
  // fleet aktif yang rutenya dihitung ulang sesudah commit (titik henti area pindah)
  let refresh: string[] = []
  // graf jalan sebelum transaksi (cek sambungan titik henti baru di dalamnya)
  const graph = nodeId !== undefined || patch.geometry || patch.type ? await roadGraph() : null
  const updatedAt = await db().begin(async (tx) => {
    const cur = await repo.findForUpdate(tx, id)
    if (!cur) throw Errors.notFound('Geofence')
    // form dibuka sebelum admin lain menyimpan: tolak, jangan timpa (mis. zona blasting jadi nonaktif lagi)
    if (expectUpdatedAt && cur.updatedAt.getTime() !== new Date(expectUpdatedAt).getTime())
      throw new AppError(
        409,
        'GEOFENCE_STALE',
        tr('Geofence ini baru diubah pengguna lain. Muat ulang lalu ulangi perubahan.'),
      )
    if (patch.geometry && !(await repo.isValidPolygon(tx, patch.geometry))) throw Errors.badRequest(INVALID)
    if (cur.type === 'destination') {
      if (patch.type !== undefined || patch.materialCode !== undefined || patch.loaderUnitId !== undefined)
        throw new AppError(
          400,
          'DESTINATION_LOCKED',
          tr('Tipe, area kerja, material, dan excavator kotak destination tidak bisa diubah.'),
        )
      if (patch.geometry)
        patch = {
          ...patch,
          geometry: (await fitDestination(tx, patch.geometry, cur.parentId as string)) as never,
        }
    }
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
    const work = WORK.has(type)
    if (nodeId !== undefined && !work)
      throw new AppError(
        400,
        'GEOFENCE_NODE_TYPE',
        tr('Titik henti cuma untuk area front atau processor. Ganti tipe area dulu.'),
      )
    // request material: cuma processor, dan materialnya wajib (ritasenya masuk produksi normal)
    const urgent = patch.urgent ?? cur.props.urgent === true
    if (urgent && type !== 'dumping')
      throw new AppError(
        400,
        'URGENT_TYPE',
        tr('Request material cuma untuk processor. Ganti tipe area dulu.'),
      )
    if (urgent && (patch.materialCode ?? cur.materialCode) === null)
      throw new AppError(
        400,
        'URGENT_MATERIAL',
        tr('Request material wajib punya material. Pilih material dulu.'),
      )
    const shapeChanged = !!patch.geometry || !!patch.shape
    const urgentChanged = patch.urgent !== undefined && patch.urgent !== (cur.props.urgent === true)
    const props =
      shapeChanged || urgentChanged
        ? {
            ...cur.props,
            ...(shapeChanged ? { shape: patch.shape ?? { kind: 'polygon' } } : {}),
            ...(patch.urgent !== undefined ? { urgent: patch.urgent } : {}),
          }
        : null
    const { shape: _s, urgent: _u, ...fields } = patch
    const row = await repo.update(tx, id, fields, props)
    let node = cur.nodeId
    if (nodeId) {
      if (!(await repo.pinNode(tx, id, nodeId)))
        throw new AppError(
          400,
          'GEOFENCE_NODE_FAR',
          tr(
            'Titik {0} tidak ada atau lebih dari 20 m dari area. Pilih titik road di dalam atau dekat area.',
            nodeId,
          ),
        )
      node = nodeId
    } else if (nodeId === null || patch.geometry || (patch.type && patch.type !== cur.type)) {
      // titik pilihan admin tetap dipakai selama masih di dalam atau dekat bentuk baru
      const keep =
        nodeId === undefined &&
        work &&
        cur.props.nodeManual === true &&
        !!cur.nodeId &&
        (await repo.pinNode(tx, id, cur.nodeId))
      if (!keep) {
        await repo.unpinNode(tx, id)
        const auto = await fillGeofenceNode(tx as unknown as Db, id)
        if (work) node = auto
      }
    }
    if (work && node !== cur.nodeId && graph) {
      const fleets = await activeFleetsAtArea(tx, graph, id, node)
      const cut = fleets.find((f) => !f.connected)
      if (cut)
        throw new AppError(
          422,
          'GEOFENCE_NODE_NO_ROUTE',
          node
            ? tr(
                'Titik {0} tidak tersambung lewat road ke pasangan fleet aktif {1}. Pilih titik lain.',
                node,
                cut.name,
              )
            : tr(
                'Area ini dipakai fleet aktif {0} dan harus punya titik henti di road. Perluas area sampai mencakup simpul road.',
                cut.name,
              ),
        )
      const busy = fleets.filter((f) => f.trucks > 0)
      if (busy.length > 0 && !confirmRouteChange)
        throw new AppError(
          409,
          'GEOFENCE_ROUTE_CONFIRM',
          tr(
            'Rute {0} ikut dihitung ulang dan {1} truk menerima perintah baru. Konfirmasi dulu sebelum menyimpan.',
            busy.map((f) => f.name).join(', '),
            busy.reduce((s, f) => s + f.trucks, 0),
          ),
        )
      refresh = fleets.map((f) => f.id)
    }
    // area kerja jadi tipe lain atau jadi request material: kotak destination-nya nonaktif;
    // bentuk berubah: kotak dipotong ulang
    if (WORK.has(cur.type) && (!WORK.has(type) || urgent)) await repo.deactivateDestination(tx, id)
    else if (WORK.has(cur.type) && patch.geometry)
      await repo.moveDestination(tx, id, cur.centroidLon, cur.centroidLat)
    await repo.audit(tx, actor, 'geofence_update', id, {
      fields: Object.keys(patch),
      ...(node !== cur.nodeId ? { node: { from: cur.nodeId, to: node } } : {}),
    })
    return row?.updatedAt ?? cur.updatedAt
  })
  await announce(id, actor)
  // rute fleet lewat jalur Setting fleet: worker (evt:ops fleet_changed), simulator (fleets_changed), perintah truk
  const fleets = refresh.length > 0 ? await refreshFleetRoutes(refresh, actor) : undefined
  // versi baru: form yang tetap terbuka mengirimnya di simpan berikutnya
  return { id, updatedAt: updatedAt.toISOString(), ...(fleets ? { fleets } : {}) }
}

export async function remove(id: string, actor: string) {
  await db().begin(async (tx) => {
    const cur = await repo.findForUpdate(tx, id)
    if (!cur) throw Errors.notFound('Geofence')
    if (cur.type === 'destination')
      throw new AppError(
        409,
        'DESTINATION_DELETE',
        tr(
          'Kotak destination ikut area kerjanya, tidak bisa dihapus sendiri. Buat ulang dari road masuk atau ubah bentuknya.',
        ),
      )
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
