/**
 * Buat `e2e/fixtures/maps/design-sample.dxf`: desain pit sintetis (DXF ASCII R14, UTM 50S / EPSG:32750) di
 * sekitar titik tengah Site Bukit Arang. Isi: 3 POLYLINE 3D (bench, elevasi 300/290/280), 2 LWPOLYLINE
 * dengan elevation (270/260), 1 LINE, 5 POINT dengan z. Dipakai tes dan e2e overlay desain.
 * Titik pertama (vertex pertama bench 300) ada di x=20 m, y=0 m dari SITE_ORIGIN (dipakai
 * `overlay.service.test.ts`). WGS84 ke UTM lewat PostGIS (baca saja).
 * Jalankan: `pnpm exec tsx scripts/make-design-dxf.ts` (butuh site bka).
 */
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createDb } from '../packages/db/src/client'
import { siteDbUrl } from '../packages/db/src/site-db'
import { LocalProjection, SITE_ORIGIN } from '../packages/domain/src/geo'
import { loadRootEnv } from '../packages/shared/src/config'

loadRootEnv()
const root = resolve(import.meta.dirname, '..')
const proj = new LocalProjection(SITE_ORIGIN)

type XY = [number, number]
/** Cincin bench makin kecil ke bawah: tengah (100, 80), setengah lebar `r`. */
const ring = (r: number): XY[] => [
  [100 - r, 80 - r],
  [100 + r, 80 - r],
  [100 + r, 80 + r],
  [100 - r, 80 + r],
  [100 - r - 10, 80],
]
const benches: { layer: string; z: number; pts: XY[] }[] = [
  { layer: 'BENCH_300', z: 300, pts: ring(80) },
  { layer: 'BENCH_290', z: 290, pts: ring(60) },
  { layer: 'BENCH_280', z: 280, pts: ring(40) },
]
const lw: { layer: string; z: number; pts: XY[] }[] = [
  { layer: 'FLOOR_270', z: 270, pts: ring(25) },
  { layer: 'FLOOR_260', z: 260, pts: ring(10) },
]
const line: [XY, XY] = [
  [20, 80],
  [180, 80],
]
const points: { pt: XY; z: number }[] = [
  { pt: [100, 80], z: 305.2 },
  { pt: [120, 90], z: 301.5 },
  { pt: [80, 70], z: 295.75 },
  { pt: [60, 100], z: 288.4 },
  { pt: [140, 60], z: 275 },
]

const sql = createDb(siteDbUrl('bka'), { max: 1 })
try {
  const toUtm = async ([x, y]: XY): Promise<XY> => {
    const [lon, lat] = proj.toLonLat(x, y)
    const [r] = await sql<{ x: number; y: number }[]>`
      WITH p AS (SELECT ST_Transform(ST_SetSRID(ST_MakePoint(${lon}, ${lat}), 4326), 32750) AS g)
      SELECT ST_X(g) AS x, ST_Y(g) AS y FROM p`
    if (!r) throw new Error('PostGIS tidak menjawab')
    return [r.x, r.y]
  }
  const utm = async (pts: XY[]) => Promise.all(pts.map(toUtm))

  const out: string[] = []
  const g = (code: number, v: string | number) =>
    out.push(String(code), typeof v === 'number' ? v.toFixed(3) : v)
  g(999, 'Contoh desain pit Site Bukit Arang, UTM 50S (EPSG:32750), dibuat scripts/make-design-dxf.ts')
  g(0, 'SECTION')
  g(2, 'HEADER')
  g(9, '$ACADVER')
  g(1, 'AC1015')
  g(0, 'ENDSEC')
  g(0, 'SECTION')
  g(2, 'ENTITIES')
  for (const b of benches) {
    g(0, 'POLYLINE')
    g(8, b.layer)
    g(66, '1')
    g(10, 0)
    g(20, 0)
    g(30, 0)
    g(70, '9') // 1 = tertutup, 8 = polyline 3D
    for (const [x, y] of await utm(b.pts)) {
      g(0, 'VERTEX')
      g(8, b.layer)
      g(10, x)
      g(20, y)
      g(30, b.z)
      g(70, '32')
    }
    g(0, 'SEQEND')
    g(8, b.layer)
  }
  for (const l of lw) {
    g(0, 'LWPOLYLINE')
    g(8, l.layer)
    g(90, String(l.pts.length))
    g(70, '1')
    g(38, l.z)
    for (const [x, y] of await utm(l.pts)) {
      g(10, x)
      g(20, y)
    }
  }
  const [a, b] = await utm(line)
  g(0, 'LINE')
  g(8, 'ACCESS')
  g(10, (a as XY)[0])
  g(20, (a as XY)[1])
  g(30, 0)
  g(11, (b as XY)[0])
  g(21, (b as XY)[1])
  g(31, 0)
  for (const p of points) {
    const [x, y] = await toUtm(p.pt)
    g(0, 'POINT')
    g(8, 'SURVEY')
    g(10, x)
    g(20, y)
    g(30, p.z)
  }
  g(0, 'ENDSEC')
  g(0, 'EOF')
  writeFileSync(resolve(root, 'e2e/fixtures/maps/design-sample.dxf'), `${out.join('\n')}\n`)
  console.log('e2e/fixtures/maps/design-sample.dxf: 6 garis, 5 titik')
} finally {
  await sql.end()
}
