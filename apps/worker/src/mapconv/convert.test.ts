// Tes konverter peta dasar. Butuh GDAL (tidak ada di Mac): jalan lewat `make mapconv-test` di container,
// di Mac dilewati. Fixture dibuat `scripts/make-map-fixtures.sh`.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { resolveRepoPath } from '@fms/shared/config'
import { describe, expect, it } from 'vitest'
import { convert, pdfRenderDpi } from './convert'
import { MapconvError, runGdal } from './gdal'

const hasGdal = (() => {
  try {
    execFileSync('gdalinfo', ['--version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
})()

const fixture = (name: string) => resolveRepoPath(`e2e/fixtures/maps/${name}`)
const EXPECTED = [116.82, -0.64, 116.8775, -0.5973]

async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p
    return 'ok'
  } catch (err) {
    if (err instanceof MapconvError) return err.code
    throw err
  }
}

describe('pdfRenderDpi', () => {
  it('never renders above the native image resolution', () => {
    // fixture: gambar 1024 px di halaman 512 pt (144 DPI), target 25 cm/px minta ~3600 DPI
    expect(pdfRenderDpi(6400, { size: [1024, 756], detectedDpi: 144 })).toBe(144)
  })
  it('uses the 25 cm/px target when GDAL did not detect a native DPI', () => {
    // halaman A0 landscape (3370 x 2384 pt) untuk 7 km: target 72 * 28000 / 3370 = 598 DPI, dipotong batas 20000 px
    const dpi = pdfRenderDpi(7000, { size: [7021, 4967], detectedDpi: 150 })
    expect((3370 * dpi) / 72).toBeLessThanOrEqual(20_000)
    expect(dpi).toBe(427)
  })
  it('clamps to 72 DPI at the low end', () => {
    expect(pdfRenderDpi(100, { size: [1000, 1000], detectedDpi: 150 })).toBe(72)
  })
})

describe.skipIf(!hasGdal)('convert', () => {
  const run = async (input: string) => {
    const dir = await mkdtemp(join(tmpdir(), 'mapconv-'))
    const out = join(dir, 'out.mbtiles')
    return { out, res: await convert(input, out, dir, input.endsWith('.pdf') ? 'pdf' : 'tiff') }
  }

  // GeoPDF fixture diperkecil 25% (1024 px untuk 6,4 km, ~6,25 m/px): render tidak melebihi resolusi asli,
  // jadi zoom maks 15; GeoTIFF 4096 px (~1,56 m/px) zoom maks 17
  for (const [name, file, maxZoom] of [
    ['geopdf', 'test-bka.pdf', 15],
    ['geotiff', 'test-bka.tif', 17],
  ] as const) {
    it(`convert accepts ${name}`, { timeout: 300_000 }, async () => {
      const { out, res } = await run(fixture(file))
      res.bounds.forEach((v, i) => {
        expect(Math.abs(v - (EXPECTED[i] as number))).toBeLessThan(0.001)
      })
      expect(res.maxZoom).toBe(maxZoom)
      expect(existsSync(out)).toBe(true)
      const db = new DatabaseSync(out, { readOnly: true })
      const row = db.prepare('SELECT count(*) AS n FROM tiles').get() as { n: number }
      db.close()
      expect(row.n).toBeGreaterThan(0)
    })
  }

  it('convert rejects pdf without georef', async () => {
    expect(await codeOf(run(fixture('no-georef.pdf')))).toBe('NO_GEOREF')
  })

  it('convert rejects corrupt file', async () => {
    expect(await codeOf(run(fixture('corrupt.pdf')))).toBe('UNREADABLE')
  })

  it('convert rejects far-away raster', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mapconv-far-'))
    const far = join(dir, 'far.tif')
    const args = '-q -a_srs EPSG:4326 -a_ullr 0 1 0.01 0.99 -outsize 64 64'.split(' ')
    await runGdal('gdal_translate', [...args, fixture('test-bka.tif'), far])
    expect(await codeOf(run(far))).toBe('OUT_OF_REGION')
  })

  it('convert rejects vrt disguised as tif', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mapconv-vrt-'))
    const fake = join(dir, 'fake.tif')
    // XML VRT yang menunjuk file lain di server: GDAL tidak boleh membukanya walau isinya valid
    await writeFile(
      fake,
      `<VRTDataset rasterXSize="1" rasterYSize="1"><VRTRasterBand dataType="Byte" band="1"><SimpleSource>` +
        `<SourceFilename>${fixture('test-bka.tif')}</SourceFilename><SourceBand>1</SourceBand></SimpleSource>` +
        `</VRTRasterBand></VRTDataset>`,
    )
    expect(await codeOf(run(fake))).toBe('UNREADABLE')
  })
})
