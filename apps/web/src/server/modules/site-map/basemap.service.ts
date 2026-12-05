import 'server-only'
import { sniffMapFile } from '@fms/domain'
import {
  type ActiveBasemap,
  type BasemapErrorCode,
  type BasemapStatus,
  type SiteMapData,
  STREAM_DATA_FIELD,
  STREAM_MAXLEN,
  STREAMS,
} from '@fms/shared'
import { siteFiles } from '@fms/shared/master'
import { tr } from '@/lib/i18n'
import { afterCommit } from '../../after-commit'
import { db } from '../../db'
import { AppError, Errors } from '../../http'
import { publishUi } from '../../ops'
import { redis } from '../../redis'
import * as repo from './basemap.repository'
import { type CreateBasemapInput, MAX_BASEMAP_BYTES, PART_SIZE } from './basemap.schema'
import * as overlayRepo from './overlay.repository'
import * as store from './site-map.storage'
import { closeTiles } from './tiles'

export type BasemapRow = Omit<repo.BasemapDbRow, 'sourceBytes' | 'partsTotal'> & {
  errorMessage: string | null
  outsideSite: boolean
}

/** Pesan + saran per kode gagal konversi. */
export function errorMessage(code: BasemapErrorCode | null): string | null {
  switch (code) {
    case null:
      return null
    case 'NO_GEOREF':
      return tr(
        'PDF/TIFF ini tidak punya koordinat. Export ulang dari software drone/GIS sebagai GeoPDF atau GeoTIFF.',
      )
    case 'AREA_TOO_LARGE':
      return tr('Area peta lebih dari 50 km persegi. Potong peta ke area site saja.')
    case 'OUT_OF_REGION':
      return tr('Koordinat peta di luar Indonesia. Cek sistem koordinat saat export.')
    case 'UNREADABLE':
      return tr('File tidak bisa dibaca. Simpan ulang lalu upload lagi.')
    case 'TIMEOUT':
      return tr('Proses terlalu lama (lebih dari 15 menit). Perkecil resolusi peta lalu upload lagi.')
    case 'INTERRUPTED':
      return tr('Proses terhenti karena server restart. Upload ulang file ini.')
    case 'MISSING_FILE':
      return tr('File peta hilang dari server. Upload ulang file ini.')
    case 'DISK_FULL':
      return tr('Ruang penyimpanan server tidak cukup. Hapus peta lama atau hubungi admin.')
    case 'UPLOAD_ABANDONED':
      return tr('Upload tidak selesai dalam 24 jam. Upload ulang file ini.')
  }
}

const diskFull = () => new AppError(507, 'DISK_FULL', errorMessage('DISK_FULL') as string)
const fileType = () =>
  new AppError(
    415,
    'FILE_TYPE',
    tr('File harus PDF atau GeoTIFF. Pilih file peta yang benar lalu upload lagi.'),
  )
const notFound = () => Errors.notFound(tr('Peta dasar'))

/** `basemap` = peta aktif bisa berubah (semua peta ambil ulang); `basemap_status` = cuma daftar versi di Site Editor. */
function announce(id: string, kind: 'basemap' | 'basemap_status' = 'basemap') {
  return afterCommit('kabar peta dasar', () => publishUi({ type: 'site_changed', data: { kind, id } }))
}

function kindFromName(fileName: string): 'pdf' | 'tiff' | null {
  if (/\.pdf$/i.test(fileName)) return 'pdf'
  if (/\.tiff?$/i.test(fileName)) return 'tiff'
  return null
}

/** Buat sesi upload. Baris DB dibuat sebelum file apa pun ditulis (mapconv menghapus file tanpa baris). */
export async function createUpload(
  input: CreateBasemapInput,
  actor: string,
): Promise<{ id: string; partSize: number; partsTotal: number }> {
  if (input.bytes > MAX_BASEMAP_BYTES)
    throw new AppError(
      413,
      'FILE_TOO_BIG',
      tr('File lebih dari 1 GB. Perkecil resolusi peta lalu upload lagi.'),
    )
  const kind = input.kind ?? kindFromName(input.fileName)
  if (!kind) throw fileType()
  // file sumber + tile + potongan sementara
  if ((await store.freeBytes()) < 3 * input.bytes) throw diskFull()
  const partsTotal = Math.ceil(input.bytes / PART_SIZE)
  const id = await db().begin((tx) =>
    repo.insertUpload(tx, {
      name: input.name,
      sourceName: input.fileName,
      sourceKind: kind,
      bytes: input.bytes,
      partsTotal,
      actor,
    }),
  )
  return { id, partSize: PART_SIZE, partsTotal }
}

/** Terima potongan ke-n (kirim ulang = timpa). Potongan 1 dicek magic bytes-nya. */
export async function putPart(id: string, n: number, body: Uint8Array): Promise<{ received: number[] }> {
  const row = await repo.find(id)
  if (!row) throw notFound()
  if (row.status !== 'uploading')
    throw new AppError(409, 'UPLOAD_CLOSED', tr('Upload peta ini sudah selesai. Muat ulang halaman.'))
  if (n < 1 || n > row.partsTotal) throw Errors.badRequest(tr('Nomor potongan file tidak valid.'))
  if (body.byteLength > PART_SIZE)
    throw new AppError(413, 'PART_TOO_BIG', tr('Potongan file lebih dari 8 MB.'))
  // sniffMapFile butuh beberapa byte awal; potongan 1 sependek ini pasti bukan peta
  if (n === 1 && (body.byteLength < 8 || sniffMapFile(body.subarray(0, 8)) !== row.sourceKind))
    throw fileType()
  await store.writePart(id, n, body)
  return { received: await store.receivedParts(id) }
}

/**
 * Gabung potongan, cek ukuran, antre konversi. XADD sesudah commit (sebelum commit mapconv bisa melihat baris masih
 * `uploading` lalu melewati job). XADD hilang (Redis mati) tidak apa: mapconv juga menyapu baris `queued` dari DB.
 */
export async function completeUpload(
  id: string,
  actor: string,
): Promise<{ id: string; status: BasemapStatus }> {
  await db().begin(async (tx) => {
    const row = await repo.findForUpdate(tx, id)
    if (!row) throw notFound()
    if (row.status !== 'uploading')
      throw new AppError(409, 'UPLOAD_CLOSED', tr('Upload peta ini sudah selesai. Muat ulang halaman.'))
    const got = new Set(await store.receivedParts(id))
    const missing = Array.from({ length: row.partsTotal }, (_, i) => i + 1).filter((n) => !got.has(n))
    if (missing.length > 0)
      throw new AppError(
        409,
        'PARTS_MISSING',
        tr('Potongan file belum lengkap: {0}. Kirim ulang potongan itu.', missing.join(', ')),
        { missing },
      )
    let size: number
    try {
      size = await store.mergeParts(id, row.partsTotal, row.sourceKind)
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOSPC') throw diskFull()
      throw err
    }
    if (size !== row.sourceBytes)
      throw new AppError(
        400,
        'SIZE_MISMATCH',
        tr('Ukuran file yang diterima tidak cocok. Upload ulang file ini.'),
      )
    await repo.markQueued(tx, id)
    await repo.audit(tx, actor, 'basemap.upload', id, {
      name: row.name,
      sourceName: row.sourceName,
      bytes: size,
    })
  })
  await afterCommit('antre konversi peta', () =>
    redis().xadd(
      STREAMS.mapconvJobs,
      'MAXLEN',
      '~',
      STREAM_MAXLEN.mapconvJobs,
      '*',
      STREAM_DATA_FIELD,
      JSON.stringify({ basemapId: id }),
    ),
  )
  await store.removeParts(id)
  await announce(id, 'basemap_status')
  return { id, status: 'queued' }
}

/** Pakai peta ini (yang aktif sebelumnya otomatis nonaktif). */
export async function activate(id: string, actor: string): Promise<{ id: string }> {
  await db().begin(async (tx) => {
    const row = await repo.findForUpdate(tx, id)
    if (!row) throw notFound()
    if (row.status !== 'ready')
      throw new AppError(
        409,
        'BASEMAP_NOT_READY',
        tr('Peta belum siap dipakai. Tunggu sampai statusnya Siap.'),
      )
    await repo.setActive(tx, id)
    await repo.audit(tx, actor, 'basemap.activate', id, { name: row.name })
  })
  await announce(id)
  return { id }
}

/** Kembali ke peta bawaan. */
export async function deactivate(id: string, actor: string): Promise<{ id: string }> {
  await db().begin(async (tx) => {
    const row = await repo.findForUpdate(tx, id)
    if (!row) throw notFound()
    await repo.clearActive(tx, id)
    await repo.audit(tx, actor, 'basemap.deactivate', id, { name: row.name })
  })
  await announce(id)
  return { id }
}

export async function remove(id: string, actor: string): Promise<{ id: string }> {
  await db().begin(async (tx) => {
    const row = await repo.findForUpdate(tx, id)
    if (!row) throw notFound()
    if (row.isActive)
      throw new AppError(
        409,
        'BASEMAP_ACTIVE',
        tr('Peta yang sedang dipakai tidak bisa dihapus. Kembali ke peta bawaan dulu.'),
      )
    // mapconv sedang menulis tile-nya: hapus sekarang = file tile yatim muncul lagi sesudah konversi
    if (row.status === 'processing')
      throw new AppError(
        409,
        'BASEMAP_PROCESSING',
        tr('Peta sedang diproses. Tunggu sampai selesai lalu hapus.'),
      )
    await repo.remove(tx, id)
    await repo.audit(tx, actor, 'basemap.delete', id, { name: row.name })
  })
  closeTiles(id)
  await store.removeAll(id)
  await announce(id)
  return { id }
}

/** Kotak tidak beririsan dengan batas site sekarang (UI menampilkan peringatan "di luar area site"). */
export function outside(b: [number, number, number, number] | null): boolean {
  if (!b) return false
  const [w, s, e, n] = siteFiles.meta().bounds
  return b[2] < w || b[0] > e || b[3] < s || b[1] > n
}

/** Daftar semua versi. Baris `ready` yang file tile-nya hilang jadi `failed` + `MISSING_FILE` (dan nonaktif). */
export async function list(): Promise<BasemapRow[]> {
  const rows = await repo.list()
  const gone = rows.filter((r) => r.status === 'ready' && !store.hasTiles(r.id))
  if (gone.length > 0) {
    await repo.markMissing(gone.map((r) => r.id))
    for (const r of gone) Object.assign(r, { status: 'failed', errorCode: 'MISSING_FILE', isActive: false })
    await afterCommit('kabar peta dasar', () =>
      publishUi({ type: 'site_changed', data: { kind: 'basemap' } }),
    )
  }
  return rows.map(({ sourceBytes: _b, partsTotal: _p, ...r }) => ({
    ...r,
    errorMessage: errorMessage(r.errorCode),
    outsideSite: outside(r.bounds),
  }))
}

/** Peta dasar aktif + overlay untuk semua layar peta. File tile hilang = peta bawaan. */
export async function siteMap(): Promise<SiteMapData> {
  const row = await repo.active()
  const basemap: ActiveBasemap | null =
    row?.bounds && row.minZoom != null && row.maxZoom != null && store.hasTiles(row.id)
      ? {
          id: row.id,
          version: row.processedAt?.getTime() ?? 0,
          bounds: row.bounds,
          minZoom: row.minZoom,
          maxZoom: row.maxZoom,
        }
      : null
  return { basemap, overlays: await overlayRepo.visible() }
}
