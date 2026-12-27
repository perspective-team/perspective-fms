import 'server-only'
import { canAccess, fmtTime, hourSlotLabels, perHourSlots, pickKpiMaterials, tzLabel } from '@fms/domain'
import {
  type AccessKey,
  type BuiltinRole,
  KEYS,
  type KpiShift,
  TV_FRESH_S,
  type TvSite,
  type UnitLite,
} from '@fms/shared'
import { getRoleAccess } from '../../auth/access'
import { redis } from '../../redis'
import { perSite, runWithSite } from '../../site-context'
import { topOpen } from '../alerts/alerts.repository'
import { productionHourly } from '../reports/reports.repository'
import { boundedRead, logOnce } from './bounded-read'
import { overview, type SiteCtxWithRole } from './sites.service'

const HOUR_MS = 3_600_000
/** Grafik cuma menampilkan jam yang sudah selesai, jadi tidak perlu dihitung ulang tiap layar memuat. */
const HOURLY_TTL_MS = 60_000
const TV_ALERTS = 3
/** Hak menu yang sama dengan `GET /api/alerts` dan halaman yang menampilkan produksi per jam. */
const ALERT_KEYS: AccessKey[] = ['alerts', 'live', 'safety', 'maintenance']
const HOURLY_KEYS: AccessKey[] = ['overview', 'performance', 'production', 'reports']

type Live = NonNullable<TvSite['live']>
const hourlyCache = perSite('tv-hourly', (): { at: number; shift: string; value: Live['hourly'] } => ({
  at: 0,
  shift: '',
  value: null,
}))

async function siteClock(): Promise<Date> {
  const d = new Date((await redis().hget(KEYS.simClock, 'simTime')) ?? Number.NaN)
  return Number.isNaN(d.getTime()) ? new Date() : d
}

async function hourly(kpi: KpiShift, now: Date): Promise<Live['hourly']> {
  const hit = hourlyCache()
  if (hit.shift === kpi.start && Date.now() - hit.at < HOURLY_TTL_MS) return hit.value
  const [main] = pickKpiMaterials(Object.entries(kpi.production).map(([code, p]) => ({ ...p, code })))
  const [start, end] = [new Date(kpi.start), new Date(kpi.end)]
  const slots = Math.round((end.getTime() - start.getTime()) / HOUR_MS)
  let value: Live['hourly'] = null
  if (main && slots > 0) {
    const rows = (await productionHourly(start, end))
      .filter((r) => r.materialCode === main.code)
      .map((r) => ({
        shiftStart: start,
        slot: Math.floor((r.hour.getTime() - start.getTime()) / HOUR_MS),
        volume: r.volume,
      }))
    const labels = hourSlotLabels(start, slots)
    value = {
      label: main.label,
      unit: main.unit,
      plan: main.target / slots,
      hours: perHourSlots(rows, [start], slots, now).map((volume, i) => ({
        hour: labels[i]?.slice(0, 2) ?? '',
        volume,
      })),
    }
  }
  Object.assign(hit, { at: Date.now(), shift: kpi.start, value })
  return value
}

async function readLive(): Promise<{ kpi: KpiShift; now: Date; live: Omit<Live, 'hourly'> } | null> {
  const [now, json, snapshot] = await Promise.all([
    siteClock(),
    redis().get(KEYS.liveKpiShift),
    redis().get(KEYS.liveSnapshot),
  ])
  if (!json) return null
  const kpi = JSON.parse(json) as KpiShift
  const [start, end] = [Date.parse(kpi.start), Date.parse(kpi.end)]
  return {
    kpi,
    now,
    live: {
      now: now.toISOString(),
      clock: fmtTime(now),
      tz: tzLabel(),
      shiftName: kpi.shiftName,
      progress: Math.min(1, Math.max(0, (now.getTime() - start) / (end - start || 1))),
      units: snapshot ? (JSON.parse(snapshot) as UnitLite[]).map((u) => [u.id, u.lon, u.lat, u.st]) : [],
    },
  }
}

const failed = (name: string) => (err: unknown) => {
  logOnce(name, err)
  return null
}

async function readCard(withHourly: boolean): Promise<Live | null> {
  const read = await boundedRead('tv-live', readLive).catch(failed('tv-live'))
  if (!read) return null
  if (!withHourly) return { ...read.live, hourly: null }
  // batas waktunya sendiri: database lambat cuma menghilangkan grafik per jam, bukan kartunya
  const chart = await boundedRead('tv-hourly', () => hourly(read.kpi, read.now)).catch(failed('tv-hourly'))
  return { ...read.live, hourly: chart }
}

async function readAlerts(baseRole: BuiltinRole): Promise<TvSite['alerts']> {
  // Redis putus: umur alert dihitung dari jam server
  const now = ((await boundedRead('tv-clock', siteClock).catch(failed('tv-clock'))) ?? new Date()).getTime()
  const rows = await boundedRead(`tv-alerts:${baseRole}`, () =>
    topOpen(baseRole, new Date(now - TV_FRESH_S * 1000), TV_ALERTS),
  )
  return rows.map((a) => ({
    id: a.id,
    severity: a.severity === 'critical' ? 'critical' : 'warning',
    title: a.title,
    location: a.locationLabel,
    ageS: Math.max(0, Math.floor((now - Date.parse(a.createdAt)) / 1000)),
  }))
}

/** Isi Sites overview, urutannya sama dengan `sites`. Bagian yang gagal dibaca jadi null, site dan bagian lain tetap tampil. */
export async function wall(sites: (SiteCtxWithRole & { baseRole: string })[]): Promise<TvSite[]> {
  const access = await getRoleAccess()
  const [rows, parts] = await Promise.all([
    overview(sites),
    Promise.all(
      sites.map((site) => {
        const may = (keys: AccessKey[]) => keys.some((k) => canAccess(access, site.roleId, k))
        return runWithSite(site, () =>
          Promise.all([
            // role yang sudah dihapus tidak menerima posisi, sama dengan stream control room
            access[site.roleId] ? readCard(may(HOURLY_KEYS)) : null,
            may(ALERT_KEYS)
              ? readAlerts(site.baseRole as BuiltinRole).catch(failed(`tv-alerts:${site.baseRole}`))
              : [],
          ]),
        )
      }),
    ),
  ])
  return rows.map((row, i) => {
    const [live, alerts] = parts[i] ?? [null, null]
    return { ...row, live: row.state === 'live' ? live : null, alerts }
  })
}
