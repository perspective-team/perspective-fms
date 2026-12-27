/**
 * Buat `data/site/sample-import.dxf`: contoh file CAD (DXF ASCII R12, UTM 50S / EPSG:32750) berisi rambu dan
 * patok STA di Site Bukit Arang, untuk dicoba di Site Editor > Rambu & STA > Import DXF.
 * Posisi dari `data/site/road-network.geojson` (ruas, fraksi panjang, geser ke kiri arah ruas dalam meter);
 * WGS84 ke UTM lewat PostGIS (baca saja). Jalankan: `pnpm exec tsx scripts/make-sample-dxf.ts` (butuh site bka).
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createDb } from '../packages/db/src/client'
import { siteDbUrl } from '../packages/db/src/site-db'
import { LocalProjection, SITE_ORIGIN } from '../packages/domain/src/geo'
import { loadRootEnv } from '../packages/shared/src/config'

loadRootEnv()
const root = resolve(import.meta.dirname, '..')
const proj = new LocalProjection(SITE_ORIGIN)

type Seg = { properties: { id: string }; geometry: { coordinates: [number, number][] } }
const segs = new Map(
  (JSON.parse(readFileSync(resolve(root, 'data/site/road-network.geojson'), 'utf8')).features as Seg[]).map(
    (f) => [f.properties.id, f.geometry.coordinates],
  ),
)

/** Titik di ruas pada fraksi panjang `f`, digeser `side` m ke kiri arah ruas. */
function at(seg: string, f: number, side: number): [number, number] {
  const pts = (segs.get(seg) ?? []).map(([lon, lat]) => proj.toXY(lon, lat))
  const pieces = pts.slice(1).map((b, i) => ({ a: pts[i] ?? b, b }))
  const len = pieces.reduce((s, { a, b }) => s + Math.hypot(b.x - a.x, b.y - a.y), 0)
  let acc = 0
  for (const { a, b } of pieces) {
    const l = Math.hypot(b.x - a.x, b.y - a.y)
    if (acc + l >= len * f) {
      const t = (len * f - acc) / l
      return proj.toLonLat(
        a.x + (b.x - a.x) * t - ((b.y - a.y) / l) * side,
        a.y + (b.y - a.y) * t + ((b.x - a.x) / l) * side,
      )
    }
    acc += l
  }
  throw new Error(`ruas ${seg} tidak ada`)
}

type Item = { kind: 'sign' | 'sta'; block?: string; seg: string; f: number; side: number; text?: string }
const items: Item[] = [
  { kind: 'sign', block: 'RAMBU_BATAS_KECEPATAN', seg: 'E02', f: 0.4, side: 4, text: '30' },
  { kind: 'sign', block: 'RAMBU_BATAS_KECEPATAN', seg: 'E05', f: 0.5, side: 4, text: '20' },
  { kind: 'sign', block: 'RAMBU_TIKUNGAN', seg: 'E03', f: 0.6, side: 4 },
  { kind: 'sign', block: 'RAMBU_TANJAKAN', seg: 'E08', f: 0.3, side: 4 },
  { kind: 'sign', block: 'RAMBU_TURUNAN', seg: 'E09', f: 0.5, side: 4 },
  { kind: 'sign', block: 'RAMBU_SIMPANG', seg: 'E04', f: 0.95, side: 5 },
  { kind: 'sign', block: 'RAMBU_STOP', seg: 'E10', f: 0.9, side: 4 },
  { kind: 'sign', block: 'RAMBU_DEBU', seg: 'E18', f: 0.5, side: 4 },
  { kind: 'sign', block: 'RAMBU_ALAT_BERAT', seg: 'E12', f: 0.7, side: 4 },
  { kind: 'sign', block: 'RAMBU_DILARANG_MENYALIP', seg: 'E06', f: 0.3, side: 4 },
  // sengaja: blok tanpa jenis rambu, dan rambu lebih dari 30 m dari jalan
  { kind: 'sign', block: 'LOGO_KONTRAKTOR', seg: 'E07', f: 0.5, side: 4 },
  { kind: 'sign', block: 'RAMBU_STOP', seg: 'E18', f: 0.2, side: 120 },
  { kind: 'sta', seg: 'E01', f: 0.5, side: 3, text: 'STA PATOK A' },
  { kind: 'sta', seg: 'E19', f: 0.5, side: 3, text: 'STA PATOK B' },
]

const sql = createDb(siteDbUrl('bka'), { max: 1 })
try {
  const toUtm = async (lonlat: [number, number]) => {
    const [r] = await sql<{ x: number; y: number; seg: string | null; d: number | null }[]>`
      WITH p AS (SELECT ST_SetSRID(ST_MakePoint(${lonlat[0]}, ${lonlat[1]}), 4326) AS g)
      SELECT ST_X(ST_Transform(p.g, 32750)) AS x, ST_Y(ST_Transform(p.g, 32750)) AS y,
             (SELECT s.id FROM road_segment s WHERE s.is_active ORDER BY s.geom::geography <-> p.g::geography LIMIT 1) AS seg,
             (SELECT min(ST_Distance(s.geom::geography, p.g::geography)) FROM road_segment s WHERE s.is_active) AS d
      FROM p`
    if (!r) throw new Error('PostGIS tidak menjawab')
    return r
  }
  const rows = []
  for (const it of items) {
    const u = await toUtm(at(it.seg, it.f, it.side))
    rows.push({ ...it, x: u.x, y: u.y })
    console.log(`${it.block ?? 'POINT'} ${it.seg} -> terdekat ${u.seg} ${u.d?.toFixed(1)} m`)
  }
  const polyline = []
  for (const [lon, lat] of segs.get('E20') ?? []) polyline.push(await toUtm([lon, lat]))

  const out: string[] = []
  const g = (code: number, v: string | number) =>
    out.push(String(code), typeof v === 'number' ? v.toFixed(3) : v)
  g(999, 'Contoh import rambu Site Bukit Arang, UTM 50S (EPSG:32750), dibuat scripts/make-sample-dxf.ts')
  g(0, 'SECTION')
  g(2, 'HEADER')
  g(9, '$ACADVER')
  g(1, 'AC1009')
  g(9, '$INSUNITS')
  g(70, '6')
  g(0, 'ENDSEC')
  g(0, 'SECTION')
  g(2, 'BLOCKS')
  for (const name of new Set(rows.flatMap((r) => (r.block ? [r.block] : [])))) {
    g(0, 'BLOCK')
    g(8, '0')
    g(2, name)
    g(70, '0')
    g(10, 0)
    g(20, 0)
    g(30, 0)
    g(3, name)
    g(0, 'CIRCLE')
    g(8, '0')
    g(10, 0)
    g(20, 0)
    g(30, 0)
    g(40, 1.5)
    g(0, 'TEXT')
    g(8, '0')
    g(10, -1.2)
    g(20, -0.4)
    g(30, 0)
    g(40, 0.8)
    g(1, name.replace(/^RAMBU_/, '').slice(0, 3))
    g(0, 'ENDBLK')
    g(8, '0')
  }
  g(0, 'ENDSEC')
  g(0, 'SECTION')
  g(2, 'ENTITIES')
  for (const r of rows) {
    if (r.kind === 'sign') {
      g(0, 'INSERT')
      g(8, 'RAMBU')
      g(2, r.block ?? '')
    } else {
      g(0, 'POINT')
      g(8, 'STA')
    }
    g(10, r.x)
    g(20, r.y)
    g(30, 0)
    if (r.text) {
      // teks 2 m di sebelah blok/titik (dibaca importer sebagai label, <= 10 m)
      g(0, 'TEXT')
      g(8, r.kind === 'sign' ? 'RAMBU_TEKS' : 'STA')
      g(10, r.x + 2)
      g(20, r.y)
      g(30, 0)
      g(40, 2)
      g(1, r.text)
    }
  }
  g(0, 'LWPOLYLINE')
  g(8, 'JALAN')
  g(90, String(polyline.length))
  g(70, '0')
  for (const p of polyline) {
    g(10, p.x)
    g(20, p.y)
  }
  g(0, 'ENDSEC')
  g(0, 'EOF')
  writeFileSync(resolve(root, 'data/site/sample-import.dxf'), `${out.join('\n')}\n`)
  console.log(`data/site/sample-import.dxf: ${rows.length} rambu/titik`)
} finally {
  await sql.end()
}
