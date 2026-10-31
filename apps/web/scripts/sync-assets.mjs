// Salin aset peta (data/site) & brand (assets/brand) ke public/ supaya disajikan statis.
// Dijalankan otomatis sebelum dev/build. Folder tujuan di-gitignore.
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs'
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
console.info('Aset peta & brand disalin ke public/')
