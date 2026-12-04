/** GeoPDF/GeoTIFF jadi MBTiles (tile WebP EPSG:3857) lewat CLI GDAL. */
import { rename, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { type Bounds, checkExtent, maxZoomFor } from '@fms/domain'
import { MapconvError, runGdal } from './gdal'

export type ConvertResult = { bounds: Bounds; minZoom: number; maxZoom: number; bytes: number }

type GdalInfo = {
  driverShortName?: string
  size?: [number, number]
  coordinateSystem?: { wkt?: string }
  geoTransform?: number[]
  wgs84Extent?: { coordinates: number[][][] }
  metadata?: { ''?: { DPI?: string }; SUBDATASETS?: Record<string, string> }
}

const M_PER_DEG = 111_320
/** Resolusi EPSG:3857 (meter/px) di zoom 20, batas tile terdalam. */
const Z20_RES = 0.14929107086948487
/** Detail PDF dirender sampai sekitar 25 cm/px. */
const PDF_TARGET_MPP = 0.25
/**
 * Sisi terpanjang halaman PDF yang dirender. Render PDF (poppler) lambat dan cuma satu core: 20000 px sekitar 3,5
 * menit (raster JPEG) sampai 7 menit (raster DEFLATE) dengan memori sekitar 1 GB (benchmark scripts/bench-mapconv.sh).
 * Peta drone resolusi tinggi sebaiknya diupload sebagai GeoTIFF (format yang juga disarankan Avenza); UI
 * menyarankan itu saat PDF gagal TIMEOUT.
 */
const PDF_MAX_PX = 20_000
/** DPI bawaan GDAL kalau resolusi asli gambar di PDF tidak terdeteksi. */
const GDAL_DEFAULT_DPI = 150

/**
 * DPI render PDF: target 25 cm/px, tidak melebihi resolusi asli gambar (GDAL mendeteksinya untuk PDF satu gambar),
 * dibatasi 72..600 dan sisi terpanjang <= 20000 px.
 */
export function pdfRenderDpi(widthM: number, info: { size: [number, number]; detectedDpi: number }): number {
  const pagePts = info.size.map((px) => (px * 72) / info.detectedDpi) as [number, number]
  // shortcut: DPI 150 dianggap "tidak terdeteksi" (nilai bawaan GDAL), gambar asli 150 DPI jadi tidak dibatasi
  const native = info.detectedDpi === GDAL_DEFAULT_DPI ? Number.POSITIVE_INFINITY : info.detectedDpi
  const target = Math.round((72 * (widthM / PDF_TARGET_MPP)) / pagePts[0])
  const dpi = Math.min(600, Math.max(72, Math.min(target, native)))
  return Math.min(dpi, Math.floor((PDF_MAX_PX * 72) / Math.max(...pagePts)))
}

/** File upload dibuka cuma dengan driver ini (bukan tebakan GDAL dari isi file, mis. XML VRT yang menunjuk file lain). */
const SOURCE_DRIVERS = ['-if', 'PDF', '-if', 'GTiff']
const DRIVER_OF = { pdf: 'PDF', tiff: 'GTiff' } as const

async function gdalInfo(file: string, drivers: string[]): Promise<GdalInfo> {
  try {
    // tanpa GDAL_PDF_DPI: GDAL memakai resolusi asli gambar PDF (metadata DPI), dipakai pdfRenderDpi
    return JSON.parse(await runGdal('gdalinfo', [...drivers, '-json', file])) as GdalInfo
  } catch (err) {
    if (err instanceof MapconvError) throw err
    throw new MapconvError('UNREADABLE', (err as Error).message)
  }
}

const hasGeoref = (i: GdalInfo) => Boolean(i.coordinateSystem?.wkt && i.geoTransform)

/**
 * Konversi `input` (jenis `kind` dari baris DB) ke `outMbtiles`. File antara di `tmpDir` (satu filesystem dengan
 * `outMbtiles`), hasil dipindah atomik (`rename`) di akhir. Gagal = `MapconvError` (kode untuk user) atau Error
 * biasa dari GDAL. `onStep` menerima lama tiap langkah GDAL besar (log dan benchmark).
 */
export async function convert(
  input: string,
  outMbtiles: string,
  tmpDir: string,
  kind: 'pdf' | 'tiff',
  onStep?: (step: string, ms: number) => void,
): Promise<ConvertResult> {
  // 1. driver harus cocok dengan jenis upload; koordinat wajib ada; PDF multi-halaman: halaman pertama yang
  // bergeoreferensi (nama subdataset cuma `PDF:<n>:<file ini>`)
  let src = input
  let info = await gdalInfo(src, SOURCE_DRIVERS)
  if (info.driverShortName !== DRIVER_OF[kind]) throw new MapconvError('UNREADABLE', 'jenis file tidak cocok')
  if (!hasGeoref(info)) {
    for (const [key, name] of Object.entries(info.metadata?.SUBDATASETS ?? {})) {
      if (!key.endsWith('_NAME') || /^PDF:\d+:(.*)$/s.exec(name)?.[1] !== input) continue
      const sub = await gdalInfo(name, ['-if', 'PDF'])
      if (hasGeoref(sub)) {
        src = name
        info = sub
        break
      }
    }
  }
  const ring = info.wgs84Extent?.coordinates[0]
  if (!hasGeoref(info) || !ring || !info.size) throw new MapconvError('NO_GEOREF')

  // 2. wilayah dan luas
  const lons = ring.map((p) => p[0] as number)
  const lats = ring.map((p) => p[1] as number)
  const srcBounds: Bounds = [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)]
  const extent = checkExtent(srcBounds)
  if (extent !== 'ok') throw new MapconvError(extent)

  // 3. resolusi; PDF dirender pada DPI yang cocok dengan luas area
  const lat = (srcBounds[1] + srcBounds[3]) / 2
  const widthM = (srcBounds[2] - srcBounds[0]) * M_PER_DEG * Math.cos((lat * Math.PI) / 180)
  const isPdf = info.driverShortName === 'PDF'
  const detectedDpi = Number(info.metadata?.['']?.DPI ?? GDAL_DEFAULT_DPI)
  const dpi = isPdf ? pdfRenderDpi(widthM, { size: info.size, detectedDpi }) : detectedDpi
  const cfg = isPdf ? ['--config', 'GDAL_PDF_DPI', String(dpi)] : []
  const mpp = widthM / ((info.size[0] * dpi) / detectedDpi)
  if (!Number.isFinite(mpp) || mpp <= 0) throw new MapconvError('UNREADABLE', 'resolusi raster tidak valid')

  const step = async (name: string, run: () => Promise<unknown>) => {
    const t0 = Date.now()
    await run()
    onStep?.(name, Date.now() - t0)
  }

  // 3b. PDF dirender sekali ke GeoTIFF di tmp: dibaca lewat VRT warp, poppler merender ulang halaman per blok
  // (dulu: 8000 px pun lewat 15 menit). Swath besar = sedikit panggilan render; cache dinaikkan untuk langkah ini saja.
  let warpSrc = src
  let warpDrivers = SOURCE_DRIVERS
  if (isPdf) {
    warpSrc = join(tmpDir, 'render.tif')
    warpDrivers = ['-if', 'GTiff']
    const big = ['--config', 'GDAL_CACHEMAX', '512', '--config', 'GDAL_SWATH_SIZE', String(512 * 1024 * 1024)]
    const gtiff = '-q -co TILED=YES -co COMPRESS=DEFLATE -co BIGTIFF=IF_SAFER'.split(' ')
    await step('render', () =>
      runGdal('gdal_translate', [...cfg, ...big, '-if', 'PDF', ...gtiff, src, warpSrc]),
    )
  }

  // 4. proyeksi ke Web Mercator sebagai VRT (tanpa file antara raksasa)
  const vrt = join(tmpDir, 'warp.vrt')
  const warp = '-q -of VRT -t_srs EPSG:3857 -r bilinear -dstalpha -wo NUM_THREADS=ALL_CPUS'.split(' ')
  await step('warp', () => runGdal('gdalwarp', [...warpDrivers, ...warp, warpSrc, vrt]))

  // 5. tile WebP; lebih halus dari zoom 20 di-downsample ke zoom 20
  const tmpOut = join(tmpDir, 'tiles.mbtiles')
  const tr = maxZoomFor(mpp, lat) === 20 ? ['-tr', String(Z20_RES), String(Z20_RES), '-r', 'average'] : []
  const tiles = '-q -of MBTILES -co TILE_FORMAT=WEBP -co QUALITY=80 -co ZOOM_LEVEL_STRATEGY=UPPER'.split(' ')
  // VRT di sini selalu buatan kita sendiri (langkah 4), bukan file upload
  await step('tiles', () => runGdal('gdal_translate', ['-if', 'VRT', ...tiles, ...tr, vrt, tmpOut]))

  // 6. overview sampai seluruh site muat dalam satu sampai dua tile (lebar < 512 px)
  const width = (await gdalInfo(tmpOut, ['-if', 'MBTiles'])).size?.[0] ?? 0
  const levels: string[] = []
  for (let f = 2; width / (f / 2) >= 512; f *= 2) levels.push(String(f))
  if (levels.length > 0)
    await step('overviews', () => runGdal('gdaladdo', ['-q', '-r', 'average', tmpOut, ...levels]))

  // 7. metadata hasil
  const db = new DatabaseSync(tmpOut, { readOnly: true })
  let meta: Record<string, string>
  try {
    const rows = db.prepare('SELECT name, value FROM metadata').all() as { name: string; value: string }[]
    meta = Object.fromEntries(rows.map((r) => [r.name, r.value]))
  } finally {
    db.close()
  }
  const bounds = (meta.bounds ?? '').split(',').map(Number) as Bounds
  const minZoom = Number(meta.minzoom)
  const maxZoom = Number(meta.maxzoom)
  if (bounds.length !== 4 || ![...bounds, minZoom, maxZoom].every(Number.isFinite))
    throw new MapconvError('UNREADABLE', 'metadata MBTiles tidak lengkap')

  await rename(tmpOut, outMbtiles)
  const { size: bytes } = await stat(outMbtiles)
  return { bounds, minZoom, maxZoom, bytes }
}
