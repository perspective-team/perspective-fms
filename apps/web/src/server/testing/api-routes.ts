import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const API_DIR = fileURLToPath(new URL('../../app/api', import.meta.url))

/** Semua route API dari folder `app/api`, supaya route baru ikut dites tanpa didaftarkan. `path` memuat `[param]`. */
export function listApiRoutes(): { file: string; path: string; methods: string[] }[] {
  return readdirSync(API_DIR, { recursive: true, encoding: 'utf8' })
    .filter((f) => /(^|\/)route\.ts$/.test(f))
    .sort()
    .map((f) => ({
      file: `${API_DIR}/${f}`,
      path: `/api/${f.replace(/\/route\.ts$/, '')}`,
      methods: [
        ...readFileSync(`${API_DIR}/${f}`, 'utf8').matchAll(
          /^export (?:const|async function) (GET|POST|PUT|PATCH|DELETE)\b/gm,
        ),
      ].map((m) => m[1] ?? ''),
    }))
}
