/** Job konversi peta dasar: status di DB, file di volume peta, kabar ke UI. */
import { existsSync } from 'node:fs'
import { mkdir, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import {
  basemapFileStates,
  claimBasemap,
  type Db,
  failInterruptedBasemaps,
  markBasemapFailed,
  markBasemapReady,
} from '@fms/db'
import { type BasemapErrorCode, CHANNELS, type UiEvent } from '@fms/shared'
import type { Redis } from '@fms/shared/redis'
import { convert } from './convert'
import { MapconvError } from './gdal'

type Log = { info: (obj: object, msg: string) => void; warn: (obj: object, msg: string) => void }
export type JobCtx = { dir: string; redis: Redis; log: Log }

/** File sumber yang gagal disimpan sekian lama untuk diagnosa. */
const FAILED_SOURCE_KEEP_MS = 7 * 24 * 3600_000
/** Nama file/folder buatan server di `uploads/` dan `tiles/`: `BM-0001.pdf`, `BM-0001.mbtiles`, `BM-0001/`. */
const FILE_ID = /^(BM-\d{4,})(\.[a-z]+)?$/

/** Path file asli upload; web menulisnya dengan nama yang sama. */
export function sourcePath(dir: string, id: string, kind: 'pdf' | 'tiff'): string {
  return join(dir, 'uploads', `${id}.${kind === 'pdf' ? 'pdf' : 'tif'}`)
}

function errorCode(err: unknown): BasemapErrorCode {
  if (err instanceof MapconvError) return err.code
  const e = err as NodeJS.ErrnoException
  if (e?.code === 'ENOSPC' || /no space left/i.test(String(e?.message))) return 'DISK_FULL'
  return 'UNREADABLE'
}

async function publishChanged(ctx: JobCtx, id: string): Promise<void> {
  const ev: UiEvent = { type: 'site_changed', data: { kind: 'basemap', id } }
  await ctx.redis.publish(CHANNELS.uiEvents, JSON.stringify(ev)).catch((err: unknown) => {
    ctx.log.warn({ err, id }, 'gagal kabari UI')
  })
}

/**
 * Proses satu job: `queued` -> `processing` -> `ready`/`failed`. false = baris tidak ada atau bukan `queued`
 * (job lama/duplikat), dilewati. Sukses: file asli dihapus; gagal: file asli disimpan (dibersihkan setelah 7 hari).
 */
export async function processJob(sql: Db, id: string, ctx: JobCtx): Promise<boolean> {
  const row = await claimBasemap(sql, id)
  if (!row) return false
  await publishChanged(ctx, id)
  const src = sourcePath(ctx.dir, id, row.sourceKind)
  const tmp = join(ctx.dir, 'tmp', id)
  const t0 = Date.now()
  try {
    if (!existsSync(src)) throw new MapconvError('MISSING_FILE')
    await mkdir(tmp, { recursive: true })
    const res = await convert(src, join(ctx.dir, 'tiles', `${id}.mbtiles`), tmp, row.sourceKind)
    await markBasemapReady(sql, id, res)
    await rm(src, { force: true })
    ctx.log.info({ id, ms: Date.now() - t0, ...res }, 'peta dasar siap')
  } catch (err) {
    const code = errorCode(err)
    ctx.log.warn({ err, id, code, ms: Date.now() - t0 }, 'konversi peta dasar gagal')
    await markBasemapFailed(sql, id, code)
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
  await publishChanged(ctx, id)
  return true
}

/** Saat start: job `processing` yatim (container mati di tengah) jadi `failed` + `INTERRUPTED`. */
export function recoverInterrupted(sql: Db): Promise<number> {
  return failInterruptedBasemaps(sql)
}

/**
 * Hapus file di `uploads/` dan `tiles/` yang tidak dipakai lagi: tanpa baris DB (mis. setelah `make reset`), tile
 * baris `failed`, file asli baris `ready`, dan file asli baris `failed` lebih dari 7 hari. Kembalikan jumlah yang
 * dihapus. Baris yang masih upload/antre/diproses tidak disentuh, jadi web harus membuat baris sebelum menulis file.
 */
export async function cleanOrphans(sql: Db, dir: string): Promise<number> {
  const found: { sub: string; name: string; id: string }[] = []
  for (const sub of ['uploads', 'tiles']) {
    const names = await readdir(join(dir, sub)).catch(() => [] as string[])
    for (const name of names) {
      const id = FILE_ID.exec(name)?.[1]
      if (id) found.push({ sub, name, id })
    }
  }
  if (found.length === 0) return 0
  const states = await basemapFileStates(sql, [...new Set(found.map((f) => f.id))])
  let removed = 0
  for (const f of found) {
    const s = states.get(f.id)
    const drop =
      !s ||
      (f.sub === 'tiles'
        ? s.status === 'failed'
        : s.status === 'ready' ||
          (s.status === 'failed' && Date.now() - s.updatedAt.getTime() > FAILED_SOURCE_KEEP_MS))
    if (!drop) continue
    await rm(join(dir, f.sub, f.name), { recursive: true, force: true })
    removed++
  }
  return removed
}
