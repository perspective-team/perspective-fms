/**
 * Sumber data fleet simulator: database (baca saja, koneksi read-only) atau file seed.
 * Simulator tidak pernah menulis database; tanpa `databaseUrl` atau DB mati saat start, jalan dari file.
 */
import { createDb, type Db, loadFleetWorld, loadSiteProfileId } from '@fms/db'
import type { FleetWorldData, SiteProfileId } from '@fms/shared'
import type { Logger } from 'pino'
import { fleetWorldFromFiles } from './fleet-files'

export type FleetSource = {
  kind: 'db' | 'files'
  load(): Promise<FleetWorldData | null>
  /** profil site di DB (null = tidak ada/DB gagal, pakai `fallbackSiteProfile`); mode file selalu null */
  siteProfile(): Promise<SiteProfileId | null>
  close(): Promise<void>
}

export function createFleetSource(p: { databaseUrl: string | undefined; log: Logger }): FleetSource {
  if (!p.databaseUrl) {
    return {
      kind: 'files',
      load: async () => fleetWorldFromFiles(),
      siteProfile: async () => null,
      close: async () => {},
    }
  }
  const sql: Db = createDb(p.databaseUrl, { max: 2, applicationName: 'fms-simulator', readOnly: true })
  return {
    kind: 'db',
    async load() {
      try {
        return await loadFleetWorld(sql)
      } catch (err) {
        p.log.error({ err }, 'fleet gagal dibaca dari database')
        return null
      }
    },
    async siteProfile() {
      try {
        return await loadSiteProfileId(sql)
      } catch (err) {
        p.log.error({ err }, 'profil site gagal dibaca dari database, pakai FMS_SITE')
        return null
      }
    },
    close: () => sql.end({ timeout: 5 }),
  }
}

/** Data fleet saat start: database (10 x 3 detik), lalu cadangan file seed. */
export async function loadInitialFleetData(
  src: FleetSource,
  log: Logger,
  opts: { tries?: number; delayMs?: number } = {},
): Promise<FleetWorldData> {
  const tries = src.kind === 'db' ? (opts.tries ?? 10) : 1
  for (let i = 0; i < tries; i++) {
    const d = await src.load()
    if (d) {
      log.info({ source: src.kind, fleets: d.fleets.length }, 'fleet dimuat')
      return d
    }
    if (i < tries - 1) await new Promise((r) => setTimeout(r, opts.delayMs ?? 3000))
  }
  log.warn({}, 'database tidak bisa dihubungi: fleet dari file seed')
  return fleetWorldFromFiles()
}
