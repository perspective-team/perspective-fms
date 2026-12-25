import 'server-only'
import { pickKpiMaterials } from '@fms/domain'
import { CONSUMER_GROUPS, KEYS, type KpiShift, type RoleId, type SiteSummary, STREAMS } from '@fms/shared'
import { homeFor } from '@/lib/nav'
import { withSite } from '@/lib/site-path'
import { getRoleAccess } from '../../auth/access'
import { logger } from '../../logger'
import { redis } from '../../redis'
import { currentSite, perSite, runWithSite, type SiteCtx } from '../../site-context'

export type SiteCtxWithRole = SiteCtx & { roleId: RoleId }
type Figures = Omit<SiteSummary, 'id' | 'name' | 'href'>

/** Batas tunggu semua bacaan satu site: perintah ioredis mengantre selamanya selama Redis putus. */
export const SITE_TIMEOUT_MS = 1_500
/** Telemetri terakhir lebih tua dari ini = data terputus. */
export const SITE_STALE_S = 120

const NO_FIGURES = { ageS: null, units: null, production: [], openAlerts: null }

/**
 * Jam server (ms) saat telemetri terakhir yang sudah diambil worker, 0 = belum pernah. Bukan `KpiShift.updatedAt`:
 * itu jam simulasi, dan KPI tetap ditulis walau telemetri berhenti.
 */
async function lastTelemetryMs(): Promise<number> {
  const groups = (await redis()
    .xinfo('GROUPS', STREAMS.telemetryRaw)
    .catch((err: unknown) => {
      if (String(err).includes('no such key')) return []
      throw err
    })) as unknown[][]
  const worker = groups.find((g) => g[g.indexOf('name') + 1] === CONSUMER_GROUPS.worker)
  return worker ? Number.parseInt(String(worker[worker.indexOf('last-delivered-id') + 1]), 10) : 0
}

type Raw = [lastMs: number, kpi: string | null]
/** Bacaan yang belum dijawab dipakai bersama: selama Redis satu site menggantung, muat ulang tidak menambah antrean. */
const pending = perSite('site-overview', (): { read: Promise<Raw> | null; logged: boolean } => ({
  read: null,
  logged: false,
}))

function readSite(): Promise<Raw> {
  const slot = pending()
  if (!slot.read) {
    slot.logged = false
    slot.read = Promise.all([lastTelemetryMs(), redis().get(KEYS.liveKpiShift)]).finally(() => {
      slot.read = null
    })
  }
  return slot.read
}

/** Sekali per bacaan: tiap tab memuat ulang tiap 15 detik selama Redis satu site menggantung. */
function logFailure(err: unknown): void {
  const slot = pending()
  if (slot.logged) return
  slot.logged = true
  logger.warn({ err, site: currentSite().id }, 'ringkasan site gagal dibaca')
}

async function figures(now: number): Promise<Figures> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`lewat ${SITE_TIMEOUT_MS} ms`)), SITE_TIMEOUT_MS)
  })
  try {
    const [lastMs, json] = await Promise.race([readSite(), timeout])
    if (!lastMs) return { ...NO_FIGURES, state: 'empty' }
    const ageS = Math.max(0, Math.floor((now - lastMs) / 1000))
    if (ageS > SITE_STALE_S) return { ...NO_FIGURES, state: 'stale', ageS }
    if (!json) return { ...NO_FIGURES, state: 'empty', ageS }
    const kpi = JSON.parse(json) as KpiShift
    const materials = Object.entries(kpi.production).map(([code, p]) => ({ ...p, code }))
    return {
      state: 'live',
      ageS,
      units: kpi.units,
      production: pickKpiMaterials(materials).map(({ label, unit, actual, target }) => ({
        label,
        unit,
        actual,
        target,
      })),
      openAlerts: kpi.openAlerts,
    }
  } finally {
    clearTimeout(timer)
  }
}

/** Ringkasan tiap site, urutannya sama dengan `sites`. Site yang gagal dibaca jadi `unavailable`, yang lain tetap tampil. */
export async function overview(sites: SiteCtxWithRole[], now = Date.now()): Promise<SiteSummary[]> {
  const read = async (site: SiteCtxWithRole) => {
    const rest = await runWithSite(site, () =>
      figures(now).catch((err: unknown): Figures => {
        logFailure(err)
        return { ...NO_FIGURES, state: 'unavailable' }
      }),
    )
    return { site, rest }
  }
  const [access, rows] = await Promise.all([getRoleAccess(), Promise.all(sites.map(read))])
  return rows.map(({ site: { id, name, roleId }, rest }) => {
    const home = homeFor(access, roleId)
    return { id, name, href: home && withSite(id, home), ...rest }
  })
}
