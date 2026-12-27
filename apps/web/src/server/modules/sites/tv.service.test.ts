// Yang dites: satu bagian atau satu site yang rusak tidak menghilangkan yang lain, dan alert disaring per role.
import { accessMapFromSeed } from '@fms/shared'
import { masterFiles } from '@fms/shared/master'
import { beforeEach, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({ headers: vi.fn(), cookies: vi.fn() }))
vi.mock('../../core-db', () => ({ core: () => null }))
const warn = vi.fn()
vi.mock('../../logger', () => ({ logger: { warn } }))
const seed = accessMapFromSeed(masterFiles.users().role_access)
vi.mock('../../auth/access', () => ({ getRoleAccess: async () => seed }))
const overview = vi.fn()
vi.mock('./sites.service', () => ({ overview }))
const topOpen = vi.fn()
vi.mock('../alerts/alerts.repository', () => ({ topOpen }))
const productionHourly = vi.fn()
vi.mock('../reports/reports.repository', () => ({ productionHourly }))
const keys = new Map<string, Record<string, string>>()
vi.mock('../../redis', async () => {
  const { currentSite } = await import('../../site-context')
  const read = async (k: string) => {
    const v = keys.get(currentSite().id)
    if (!v) throw new Error('putus')
    return v[k] ?? null
  }
  return { redis: () => ({ get: read, hget: read }) }
})
const { setTestSite } = await import('../../test-site')
const { wall } = await import('./tv.service')

const NOW = '2026-12-27T03:30:00.000Z'
const site = (id: string, roleId = 'owner') => ({ id, name: id, redisDb: 1, roleId, baseRole: roleId })
const data = () => ({
  'sim:clock': NOW,
  'live:kpi:shift': JSON.stringify({
    start: '2026-12-26T22:00:00.000Z',
    end: '2026-12-27T10:00:00.000Z',
    shiftName: 'Shift Siang',
    production: { SAP: { actual: 5, target: 1200, unit: 'WMT', label: 'Saprolit', active: true, sort: 1 } },
  }),
  'live:snapshot': JSON.stringify([{ id: 'DT-1', lon: 121, lat: -3, st: 'delay', operatorId: 'rahasia' }]),
})
const row = (createdAt: string) => ({
  id: 7,
  severity: 'critical',
  title: 'DT-1 breakdown',
  locationLabel: 'KM 1',
  createdAt,
  targetRoles: ['safety'],
})

beforeEach(() => {
  setTestSite(null)
  keys.clear()
  for (const f of [warn, overview, topOpen, productionHourly]) f.mockReset()
  overview.mockImplementation(async (s: { id: string }[]) => s.map(({ id }) => ({ id, state: 'live' })))
  topOpen.mockResolvedValue([row('2026-12-27T03:29:00.000Z')])
  productionHourly.mockResolvedValue([
    { hour: new Date('2026-12-26T22:00:00Z'), materialCode: 'SAP', volume: 90 },
    { hour: new Date('2026-12-26T22:00:00Z'), materialCode: 'LIM', volume: 900 },
    { hour: new Date('2026-12-27T03:00:00Z'), materialCode: 'SAP', volume: 40 },
  ])
})

it('isi satu site: jam, porsi shift, posisi tanpa data lain, produksi per jam yang sudah selesai', async () => {
  keys.set('bka', data())
  const [r] = await wall([site('bka')])
  expect(r?.live).toMatchObject({
    tz: 'WITA',
    shiftName: 'Shift Siang',
    units: [['DT-1', 121, -3, 'delay']],
    hourly: { label: 'Saprolit', plan: 100 },
  })
  expect(r?.live?.progress).toBeCloseTo(5.5 / 12)
  expect(r?.live?.hourly?.hours.map((h) => h.volume)).toEqual([90, 0, 0, 0, 0, ...Array(7).fill(null)])
  expect(r?.live?.hourly?.hours[0]?.hour).toBe('06')
  expect(r?.alerts).toEqual([
    { id: 7, severity: 'critical', title: 'DT-1 breakdown', location: 'KM 1', ageS: 60 },
  ])
  expect(topOpen).toHaveBeenCalledWith('owner', new Date('2026-12-27T03:29:40.000Z'), 3)
})

it('Redis satu site putus: site lain utuh. Database putus: kartu tetap ada tanpa grafik dan alert', async () => {
  keys.set('wbn', data())
  productionHourly.mockRejectedValue(new Error('db'))
  topOpen.mockRejectedValueOnce(new Error('db')).mockResolvedValueOnce([])
  const [down, up] = await wall([site('mbma'), site('wbn')])
  expect(down?.live).toBeNull()
  expect(up?.live).toMatchObject({ tz: 'WIT', hourly: null, units: [['DT-1', 121, -3, 'delay']] })
  expect([down?.alerts, up?.alerts].filter((a) => a === null)).toHaveLength(1)
})

it('site offline tanpa isi live; role yang sudah dihapus tidak menerima posisi dan alert', async () => {
  keys.set('bka', data())
  keys.set('wbn', data())
  overview.mockResolvedValue([
    { id: 'bka', state: 'stale' },
    { id: 'wbn', state: 'live' },
  ])
  const [stale, gone] = await wall([site('bka'), site('wbn', 'hilang')])
  expect(stale).toMatchObject({ live: null, alerts: [{ id: 7 }] })
  expect(gone).toMatchObject({ live: null, alerts: [] })
})

it('role tanpa menu alert dan produksi: posisi tetap ada, alert dan grafik per jam tidak dibaca', async () => {
  keys.set('bka', data())
  const before = seed.owner
  seed.owner = { ...(before as object), fullAccess: false, keys: ['chat'] } as never
  try {
    const [r] = await wall([site('bka')])
    expect(r).toMatchObject({ live: { units: [['DT-1', 121, -3, 'delay']], hourly: null }, alerts: [] })
    expect([topOpen, productionHourly].map((f) => f.mock.calls.length)).toEqual([0, 0])
  } finally {
    seed.owner = before
  }
})
