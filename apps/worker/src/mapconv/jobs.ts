/** Job konversi peta dasar: status di DB, file di volume peta, kabar ke UI. */
import { existsSync } from 'node:fs'
import { mkdir, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import {
  basemapFileStates,
  claimBasemap,
  type Db,
  failAbandonedUploads,
  failInterruptedBasemaps,
  markBasemapFailed,
  markBasemapReady,
  oldestQueuedBasemap,
} from '@fms/db'
import {
  type BasemapErrorCode,
  CONSUMER_GROUPS,
  type MapconvJob,
  mapconvJobSchema,
  type SiteChannels,
  STREAM_DATA_FIELD,
  STREAMS,
  type UiEvent,
} from '@fms/shared'
import type { Redis } from '@fms/shared/redis'
import type { StreamReply } from '../entries'
import { convert } from './convert'
import { MapconvError } from './gdal'

type Log = { info: (obj: object, msg: string) => void; warn: (obj: object, msg: string) => void }
export type JobCtx = { dir: string; redis: Redis; channels: SiteChannels; log: Log }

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

/** Status konversi berubah; peta aktif tidak (cuma baris `ready` yang bisa aktif), jadi `basemap_status`. */
async function publishChanged(ctx: JobCtx, id: string): Promise<void> {
  const ev: UiEvent = { type: 'site_changed', data: { kind: 'basemap_status', id } }
  await ctx.redis.publish(ctx.channels.uiEvents, JSON.stringify(ev)).catch((err: unknown) => {
    ctx.log.warn({ err, id }, 'gagal kabari UI')
  })
}

/**
 * Proses satu job: `queued` -> `processing` -> `ready`/`failed`. false = baris tidak ada atau sudah selesai
 * (job lama/duplikat), dilewati. Kalau melempar (mis. DB putus), entri diulang dan baris `processing` diambil lagi. Sukses: file asli dihapus; gagal: file asli disimpan (dibersihkan setelah 7 hari).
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
    const out = join(ctx.dir, 'tiles', `${id}.mbtiles`)
    const res = await convert(src, out, tmp, row.sourceKind, (step, ms) =>
      ctx.log.info({ id, step, ms }, 'langkah konversi selesai'),
    )
    if (await markBasemapReady(sql, id, res))
      ctx.log.info({ id, ms: Date.now() - t0, ...res }, 'peta dasar siap')
    else {
      // baris hilang di tengah konversi: tile-nya yatim
      await rm(out, { force: true })
      ctx.log.warn({ id }, 'peta dasar dihapus saat konversi, tile dibuang')
    }
    await rm(src, { force: true })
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

type StreamNames = { stream: string; group: string; consumer: string }
const MAPCONV_STREAM: StreamNames = {
  stream: STREAMS.mapconvJobs,
  group: CONSUMER_GROUPS.mapconv,
  // satu container: nama tetap, jadi entri tertunda milik proses lama terbaca lagi saat start
  consumer: 'mapconv',
}

/** Buat consumer group dari awal stream ('0'): job yang diantre sebelum mapconv pernah jalan tetap terbaca. */
export async function ensureGroup(redis: Redis, names: StreamNames = MAPCONV_STREAM): Promise<void> {
  try {
    await redis.xgroup('CREATE', names.stream, names.group, '0', 'MKSTREAM')
  } catch (err) {
    if (!String(err).includes('BUSYGROUP')) throw err
  }
}

/**
 * Baca maksimal satu entri dari `cursor` ('0' = entri tertunda milik consumer ini, '>' = baru), jalankan `handle`,
 * lalu XACK. Kembalikan cursor berikutnya: '>' setelah antrean tertunda habis. `handle` melempar = entri tidak
 * di-ACK (tetap tertunda); pemanggil kembali ke cursor '0' supaya entri itu dicoba lagi.
 */
export async function consumeStep(
  redis: Redis,
  cursor: string,
  handle: (job: MapconvJob | null, entryId: string) => Promise<void>,
  names: StreamNames = MAPCONV_STREAM,
  blockMs = 5000,
): Promise<string> {
  // BLOCK tidak berlaku untuk cursor '0' (entri tertunda langsung dibalas, boleh kosong)
  const res = (await redis.xreadgroup(
    'GROUP',
    names.group,
    names.consumer,
    'COUNT',
    1,
    'BLOCK',
    blockMs,
    'STREAMS',
    names.stream,
    cursor,
  )) as StreamReply
  const msgs = res?.[0]?.[1] ?? []
  for (const [entryId, fields] of msgs) {
    let raw: unknown = null
    try {
      raw = JSON.parse(fields ? (fields[fields.indexOf(STREAM_DATA_FIELD) + 1] ?? 'null') : 'null')
    } catch {}
    const job = mapconvJobSchema.safeParse(raw)
    await handle(job.success ? job.data : null, entryId)
    await redis.xack(names.stream, names.group, entryId)
  }
  return cursor === '0' && msgs.length === 0 ? '>' : cursor
}

/**
 * Sapu antrean dari DB (dipanggil saat start dan tiap stream kosong): upload lebih dari 24 jam jadi `failed` +
 * potongannya dihapus, lalu satu job `queued` paling lama diproses (entri stream-nya bisa hilang, mis. Redis mati
 * sesudah commit). true = ada job yang diproses, pemanggil boleh menyapu lagi.
 */
export async function sweepQueue(sql: Db, ctx: JobCtx): Promise<boolean> {
  for (const id of await failAbandonedUploads(sql)) {
    await rm(join(ctx.dir, 'uploads', id), { recursive: true, force: true })
    ctx.log.info({ id }, 'upload peta tidak selesai 24 jam, ditandai gagal')
    await publishChanged(ctx, id)
  }
  const id = await oldestQueuedBasemap(sql)
  return id ? processJob(sql, id, ctx) : false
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
