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
import { convert } from './convert'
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

describe.skipIf(!hasGdal)('convert', () => {
  const run = async (input: string) => {
    const dir = await mkdtemp(join(tmpdir(), 'mapconv-'))
    const out = join(dir, 'out.mbtiles')
    return { out, res: await convert(input, out, dir, input.endsWith('.pdf') ? 'pdf' : 'tiff') }
  }

  for (const [name, file] of [
    ['geopdf', 'test-bka.pdf'],
    ['geotiff', 'test-bka.tif'],
  ] as const) {
    it(`convert accepts ${name}`, { timeout: 300_000 }, async () => {
      const { out, res } = await run(fixture(file))
      res.bounds.forEach((v, i) => {
        expect(Math.abs(v - (EXPECTED[i] as number))).toBeLessThan(0.001)
      })
      expect(res.maxZoom).toBe(17)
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
