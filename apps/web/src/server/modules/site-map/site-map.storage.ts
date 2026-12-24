import 'server-only'
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { mkdir, readdir, rm, stat, statfs, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { siteMapsDir } from '@fms/shared/config'
import { currentSite } from '../../site-context'

const mapsDir = () => siteMapsDir(currentSite().id)

/** Path selalu buatan server dari id (`BM-0001`), tidak pernah dari nama file user. Sama dengan `sourcePath` mapconv. */
export const sourceFile = (id: string, kind: 'pdf' | 'tiff') =>
  join(mapsDir(), 'uploads', `${id}.${kind === 'pdf' ? 'pdf' : 'tif'}`)
export const partsDir = (id: string) => join(mapsDir(), 'uploads', id)
export const tilesFile = (id: string) => join(mapsDir(), 'tiles', `${id}.mbtiles`)

export const hasTiles = (id: string) => existsSync(tilesFile(id))

/** Sisa ruang volume peta (byte). */
export async function freeBytes(): Promise<number> {
  const dir = mapsDir()
  await mkdir(dir, { recursive: true })
  const s = await statfs(dir)
  return s.bavail * s.bsize
}

/** Tulis (atau timpa) potongan ke-n. */
export async function writePart(id: string, n: number, body: Uint8Array): Promise<void> {
  await mkdir(partsDir(id), { recursive: true })
  await writeFile(join(partsDir(id), `part-${n}`), body)
}

/** Nomor potongan yang sudah diterima, urut naik. */
export async function receivedParts(id: string): Promise<number[]> {
  const names = await readdir(partsDir(id)).catch(() => [] as string[])
  return names
    .map((n) => /^part-(\d+)$/.exec(n)?.[1])
    .filter((v): v is string => v !== undefined)
    .map(Number)
    .sort((a, b) => a - b)
}

/** Gabung potongan 1..total berurutan ke file sumber lewat stream (tidak memuat file utuh ke memori). Kembalikan ukurannya. */
export async function mergeParts(id: string, total: number, kind: 'pdf' | 'tiff'): Promise<number> {
  const out = sourceFile(id, kind)
  const ws = createWriteStream(out)
  try {
    for (let n = 1; n <= total; n++) {
      await pipeline(createReadStream(join(partsDir(id), `part-${n}`)), ws, { end: false })
    }
  } finally {
    await new Promise<void>((resolve, reject) =>
      ws.end((err?: Error | null) => (err ? reject(err) : resolve())),
    )
  }
  return (await stat(out)).size
}

export async function removeParts(id: string): Promise<void> {
  await rm(partsDir(id), { recursive: true, force: true })
}

/** Hapus semua file milik id: potongan, file sumber, tile. */
export async function removeAll(id: string): Promise<void> {
  await Promise.all([
    removeParts(id),
    rm(sourceFile(id, 'pdf'), { force: true }),
    rm(sourceFile(id, 'tiff'), { force: true }),
    rm(tilesFile(id), { force: true }),
  ])
}
