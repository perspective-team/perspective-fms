// Salin aset peta (data/site) & brand (assets/brand) ke public/ supaya disajikan statis.
// Dijalankan otomatis sebelum dev/build. Folder tujuan di-gitignore.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const root = resolve(web, '../..')
const jobs = [
  { from: resolve(root, 'data/site'), to: resolve(web, 'public/map'), skip: ['preview.jpg'] },
  { from: resolve(root, 'assets/brand'), to: resolve(web, 'public/brand'), skip: [] },
]
for (const { from, to, skip } of jobs) {
  if (!existsSync(from)) throw new Error(`Folder aset tidak ada: ${from}`)
  rmSync(to, { recursive: true, force: true })
  mkdirSync(to, { recursive: true })
  cpSync(from, to, { recursive: true, filter: (src) => !skip.some((s) => src.endsWith(s)) })
}
// site-layout.geojson memakai tipe 'LinearRing' (bukan GeoJSON standar): ubah jadi LineString untuk MapLibre.
const layoutPath = resolve(web, 'public/map/site-layout.geojson')
const layout = JSON.parse(readFileSync(layoutPath, 'utf8'))
let fixed = 0
for (const f of layout.features) {
  if (f.geometry?.type === 'LinearRing') {
    f.geometry.type = 'LineString'
    fixed++
  }
}
writeFileSync(layoutPath, JSON.stringify(layout))
console.info(`Aset peta & brand disalin ke public/ (${fixed} LinearRing jadi LineString)`)
