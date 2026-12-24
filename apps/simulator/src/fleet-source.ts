/**
 * Sumber data fleet simulator: database (baca saja, koneksi read-only), atau file seed kalau DB mati saat start.
 * Simulator tidak pernah menulis database.
 */
import { checkSiteRedis, createDb, type Db, loadFleetWorld, SiteRedisError } from '@fms/db'
import type { FleetWorldData } from '@fms/shared'
import type { Logger } from 'pino'
import { fleetWorldFromFiles } from './fleet-files'

type Retry = { tries?: number; delayMs?: number }

export type FleetSource = {
  /** nomor Redis sudah pernah cocok, lewat `verify` atau `load` */
  readonly verified: boolean
  /** Cek nomor Redis site, 10 x 3 detik. false = database tidak bisa dihubungi. Terbukti salah = `SiteRedisError`. */
  verify(opts?: Retry): Promise<boolean>
  /** null = gagal dibaca. Ikut mengecek nomor Redis: DB bisa baru nyala sesudah `verify` menyerah. */
  load(): Promise<FleetWorldData | null>
  close(): Promise<void>
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

export function createFleetSource(p: {
  databaseUrl: string
  site: { id: string; redisDb: number }
  log: Logger
}): FleetSource {
  const sql: Db = createDb(p.databaseUrl, { max: 2, applicationName: 'fms-simulator', readOnly: true })
  let verified = false
  const check = async () => {
    await checkSiteRedis(sql, p.site)
    verified = true
  }
  return {
    get verified() {
      return verified
    },
    async verify({ tries = 10, delayMs = 3000 } = {}) {
      for (let i = 1; ; i++) {
        try {
          await check()
          return true
        } catch (err) {
          if (err instanceof SiteRedisError) throw err
          if (i >= tries) {
            p.log.warn(
              { err, site: p.site.id, redisDb: p.site.redisDb },
              'PERHATIAN: database tidak bisa dihubungi, nomor Redis site TIDAK dicek. Kalau salah, data site lain ikut rusak',
            )
            return false
          }
        }
        await wait(delayMs)
      }
    },
    async load() {
      try {
        await check()
        return await loadFleetWorld(sql)
      } catch (err) {
        if (err instanceof SiteRedisError) throw err
        p.log.error({ err }, 'fleet gagal dibaca dari database')
        return null
      }
    },
    close: () => sql.end({ timeout: 5 }),
  }
}

/**
 * Start tanpa database: cek ulang di belakang layar sampai nomor Redis terbukti cocok (berhenti sendiri) atau salah
 * (`onMismatch`). Tidak menunggu perintah yang memuat ulang fleet, karena itu bisa tidak pernah datang.
 */
export function watchSite(
  src: Pick<FleetSource, 'verified' | 'verify'>,
  onMismatch: (err: unknown) => void,
  everyMs = 30_000,
): () => void {
  let stopped = false
  let timer: NodeJS.Timeout
  // setTimeout berantai, bukan setInterval: percobaan yang lama tidak bertumpuk
  const next = () => {
    timer = setTimeout(async () => {
      if (src.verified) return
      try {
        if (await src.verify({ tries: 1 })) return
      } catch (err) {
        onMismatch(err)
        return
      }
      if (!stopped) next()
    }, everyMs)
  }
  next()
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}

/** Data fleet saat start: database (10 x 3 detik), lalu cadangan file seed. */
export async function loadInitialFleetData(
  src: Pick<FleetSource, 'load'>,
  log: Logger,
  { tries = 10, delayMs = 3000 }: Retry = {},
): Promise<FleetWorldData> {
  for (let i = 0; i < tries; i++) {
    const d = await src.load()
    if (d) {
      log.info({ source: 'db', fleets: d.fleets.length }, 'fleet dimuat')
      return d
    }
    if (i < tries - 1) await wait(delayMs)
  }
  log.warn({}, 'database tidak bisa dihubungi: fleet dari file seed')
  return fleetWorldFromFiles()
}
