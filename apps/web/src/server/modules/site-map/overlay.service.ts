import 'server-only'
import type { OverlayFeatureCollection } from '@fms/shared'
import { tr } from '@/lib/i18n'
import { afterCommit } from '../../after-commit'
import { db } from '../../db'
import { AppError, Errors } from '../../http'
import { publishUi } from '../../ops'
import { MAX_DESIGN_VERTICES, parseDxfDesign } from '../roads/dxf-import'
import { outside } from './basemap.service'
import * as repo from './overlay.repository'
import type { CreateOverlayInput } from './overlay.schema'

export type { OverlayRow } from './overlay.repository'

type Data = OverlayFeatureCollection['data']
type Bounds = [number, number, number, number]

export type OverlayPreview = {
  name: string
  epsg: number
  lineCount: number
  pointCount: number
  elevMin: number | null
  elevMax: number | null
  layers: string[]
  bounds: Bounds
  outsideSite: boolean
  data: Data
}

// wilayah Indonesia (sama dengan peta dasar)
const LON: [number, number] = [94, 142]
const LAT: [number, number] = [-11, 6]

const outOfRegion = () =>
  new AppError(
    400,
    'OUT_OF_REGION',
    tr('Koordinat di luar Indonesia. Cek zona UTM (mis. 52S) lalu pratinjau lagi.'),
  )

/** Cek jumlah vertex dan rentang koordinat, lalu hitung ringkasan. Dipakai pratinjau dan simpan (data dari klien). */
function summarize(data: Data) {
  if (data.features.length === 0)
    throw new AppError(400, 'DXF_EMPTY', tr('Tidak ada garis atau titik di file ini.'))
  const coords = (g: Data['features'][number]['geometry']) =>
    g.type === 'Point' ? [g.coordinates] : g.coordinates
  let vertices = 0
  for (const f of data.features) vertices += coords(f.geometry).length
  if (vertices > MAX_DESIGN_VERTICES)
    throw new AppError(
      400,
      'DXF_TOO_MANY',
      tr('File berisi lebih dari 100.000 titik. Sederhanakan atau pecah filenya dulu.'),
    )
  const bounds: Bounds = [Infinity, Infinity, -Infinity, -Infinity]
  let lineCount = 0
  let pointCount = 0
  let elevMin: number | null = null
  let elevMax: number | null = null
  for (const f of data.features) {
    if (f.geometry.type === 'Point') pointCount++
    else lineCount++
    const z = f.properties.elev
    if (z !== null) {
      elevMin = elevMin === null ? z : Math.min(elevMin, z)
      elevMax = elevMax === null ? z : Math.max(elevMax, z)
    }
    for (const [lon, lat] of coords(f.geometry) as [number, number][]) {
      // ditulis `!(dalam)` supaya NaN juga ditolak
      if (!(lon >= LON[0] && lon <= LON[1] && lat >= LAT[0] && lat <= LAT[1])) throw outOfRegion()
      bounds[0] = Math.min(bounds[0], lon)
      bounds[1] = Math.min(bounds[1], lat)
      bounds[2] = Math.max(bounds[2], lon)
      bounds[3] = Math.max(bounds[3], lat)
    }
  }
  return { lineCount, pointCount, elevMin, elevMax, bounds }
}

/** Pratinjau: baca DXF, ubah koordinat ke WGS84 lewat PostGIS. Tidak menulis apa pun. */
export async function preview(text: string, fileName: string, epsg: number): Promise<OverlayPreview> {
  const { lines, points } = parseDxfDesign(text)
  const ll = await repo
    .toWgs84Many(
      [...lines.flatMap((l) => l.coords), ...points.map((p): [number, number] => [p.x, p.y])],
      epsg,
    )
    .catch((err) => {
      // PROJ melempar "transform: Point outside of projection domain" untuk angka yang sangat ngawur
      if (err instanceof Error && /^transform:/.test(err.message)) throw outOfRegion()
      throw err
    })
  let at = 0
  const features: Data['features'] = []
  for (const l of lines) {
    const coordinates = ll.slice(at, at + l.coords.length)
    at += l.coords.length
    // cincin tertutup: titik pertama diulang supaya garis menutup di peta
    if (l.closed && coordinates[0]) coordinates.push(coordinates[0])
    features.push({
      type: 'Feature',
      properties: { elev: l.elev },
      geometry: { type: 'LineString', coordinates },
    })
  }
  for (const p of points)
    features.push({
      type: 'Feature',
      properties: { elev: p.elev },
      geometry: { type: 'Point', coordinates: ll[at++] as [number, number] },
    })
  const data: Data = { type: 'FeatureCollection', features }
  const sum = summarize(data)
  return {
    name:
      fileName
        .replace(/\.dxf$/i, '')
        .trim()
        .slice(0, 80) || 'Desain',
    epsg,
    ...sum,
    layers: [...new Set([...lines, ...points].map((x) => x.layer))].sort(),
    outsideSite: outside(sum.bounds),
    data,
  }
}

/** Simpan hasil pratinjau; data dari klien divalidasi ulang. */
export async function create(input: CreateOverlayInput, actor: string): Promise<repo.OverlayRow> {
  const sum = summarize(input.data)
  const row = await db().begin(async (tx) => {
    const r = await repo.insert(tx, {
      name: input.name,
      sourceName: input.fileName,
      epsg: input.epsg,
      data: input.data,
      ...sum,
      actor,
    })
    await repo.audit(tx, actor, 'overlay.create', r.id, {
      name: r.name,
      sourceName: r.sourceName,
      lineCount: r.lineCount,
      pointCount: r.pointCount,
    })
    return r
  })
  await announce(row.id)
  return row
}

export async function setVisible(id: string, isVisible: boolean, actor: string): Promise<{ id: string }> {
  await db().begin(async (tx) => {
    const row = await repo.findForUpdate(tx, id)
    if (!row) throw Errors.notFound(tr('Overlay desain'))
    await repo.setVisible(tx, id, isVisible)
    await repo.audit(tx, actor, isVisible ? 'overlay.show' : 'overlay.hide', id, { name: row.name })
  })
  await announce(id)
  return { id }
}

export async function remove(id: string, actor: string): Promise<{ id: string }> {
  await db().begin(async (tx) => {
    const row = await repo.findForUpdate(tx, id)
    if (!row) throw Errors.notFound(tr('Overlay desain'))
    await repo.remove(tx, id)
    await repo.audit(tx, actor, 'overlay.delete', id, { name: row.name })
  })
  await announce(id)
  return { id }
}

export const list = repo.list

function announce(id: string) {
  return afterCommit('kabar overlay desain', () =>
    publishUi({ type: 'site_changed', data: { kind: 'overlay', id } }),
  )
}
