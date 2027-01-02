/** Produksi per jam (periode pendek) atau per hari, dipakai grafik Performance/Ringkasan dan export Excel. */
import { fmtDateShort, fmtTime } from '@fms/domain'

/** Per jam kalau rentangnya paling lama satu hari produksi (bisa 25 jam di hari ganti jadwal), selain itu per hari. */
export const isShortPeriod = (p: { from: string; to: string }) =>
  Date.parse(p.to) - Date.parse(p.from) <= 26 * 3_600_000

export function productionSeries<M extends { materialCode: string }>(d: {
  period: { from: string; to: string }
  production: M[]
  hourly: readonly { hour: string; materialCode: string; volume: number }[]
}): { labels: string[]; values: number[][]; mats: M[]; daily: boolean } {
  const mats = d.production
  const daily = !isShortPeriod(d.period)
  const idx = new Map(mats.map((m, i) => [m.materialCode, i]))
  const map = new Map<string, { v: number[]; t: number }>()
  for (const h of d.hourly) {
    const i = idx.get(h.materialCode)
    if (i === undefined) continue
    const date = new Date(h.hour)
    const key = daily ? fmtDateShort(date) : fmtTime(date)
    const cur = map.get(key) ?? { v: mats.map(() => 0), t: date.getTime() }
    cur.v[i] = (cur.v[i] ?? 0) + h.volume
    map.set(key, cur)
  }
  const entries = [...map.entries()].sort((a, b) => a[1].t - b[1].t)
  return {
    labels: entries.map((e) => e[0]),
    // values[material][bucket]
    values: mats.map((_, i) => entries.map((e) => Math.round(e[1].v[i] ?? 0))),
    mats,
    daily,
  }
}
