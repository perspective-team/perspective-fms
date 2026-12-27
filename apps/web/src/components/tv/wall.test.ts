import type { TvAlert, TvSite } from '@fms/shared'
import { expect, it } from 'vitest'
import { sharedClock, topAlerts } from './wall'

const live = (over = {}) => ({
  now: '2026-12-27T05:00:00Z',
  clock: '13:00',
  tz: 'WITA',
  shiftName: 'Shift Siang',
  progress: 0.5,
  units: [],
  hourly: null,
  ...over,
})
const site = (id: string, over: Partial<TvSite> = {}): TvSite => ({
  id,
  name: id.toUpperCase(),
  href: null,
  state: 'live',
  ageS: 1,
  units: null,
  production: [],
  openAlerts: 0,
  live: live(),
  alerts: [],
  ...over,
})
const alert = (id: number, severity: TvAlert['severity'], ageS: number): TvAlert => ({
  id,
  severity,
  title: `alert ${id}`,
  location: null,
  ageS,
})

it('jam bersama cuma kalau zona waktu, shift, dan jam semua site online sama', () => {
  expect(sharedClock([site('a'), site('b', { live: live({ now: '2026-12-27T05:00:40Z' }) })])?.tz).toBe(
    'WITA',
  )
  expect(sharedClock([site('a'), site('b', { state: 'stale', live: null })])?.tz).toBe('WITA')
  for (const other of [{ tz: 'WIT' }, { shiftName: 'Shift Malam' }, { now: '2026-12-27T06:00:00Z' }])
    expect(sharedClock([site('a'), site('b', { live: live(other) })])).toBeNull()
  expect(sharedClock([site('a', { live: null })])).toBeNull()
})

it('alert: yang baru masuk dulu, lalu kritis, lalu terbaru; site terputus ikut, yang belum pernah ada data tidak', () => {
  const rows = topAlerts([
    site('a', { alerts: [alert(1, 'critical', 900), alert(2, 'warning', 60)] }),
    // id alert antar site boleh sama
    site('b', { alerts: [alert(1, 'warning', 5)] }),
    site('c', { state: 'stale', ageS: 240, live: null, alerts: null }),
    site('d', { state: 'empty', ageS: null, live: null }),
  ])
  expect(rows.map((r) => r.key)).toEqual(['b:1', 'c:offline', 'a:1'])
})
