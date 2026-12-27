// Tiap site punya Redis tiruan sendiri. Yang dites: satu site yang bermasalah tidak menahan atau mengotori site lain.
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

type Fake = { xinfo: ReturnType<typeof vi.fn>; get: ReturnType<typeof vi.fn> }
const redisOf = new Map<string, Fake>()
vi.mock('../../redis', async () => {
  const { currentSite } = await import('../../site-context')
  return { redis: () => redisOf.get(currentSite().id) }
})
const { setTestSite } = await import('../../test-site')
const { overview } = await import('./sites.service')
const { SITE_TIMEOUT_MS } = await import('./bounded-read')

const NOW = Date.parse('2026-12-25T05:00:00Z')
const site = (id: string, roleId = 'dispatcher') => ({ id, name: id.toUpperCase(), redisDb: 1, roleId })
/** Balasan `XINFO GROUPS`: daftar pasangan nama dan nilai per grup. */
const groups = (lastId: string) => [
  ['name', 'lain', 'last-delivered-id', '0-0'],
  ['name', 'worker', 'consumers', 1, 'pending', 0, 'last-delivered-id', lastId, 'lag', 0],
]
const material = (label: string, sort: number, over = {}) => ({
  actual: 3120,
  target: 6000,
  unit: 'WMT',
  label,
  kind: 'product',
  sort,
  color: 'chart-1',
  active: true,
  ...over,
})
const kpi = (operating: number) =>
  JSON.stringify({
    production: {
      LIM: material('Limonit', 2),
      SAP: material('Saprolit', 1),
      OLD: material('Lama', 3, { active: false }),
      NIL: material('Kosong', 4, { actual: 0, target: 0 }),
    },
    units: { operating, delay: 1, standby: 20, breakdown: 5, maintenance: 1, offline: 0 },
    openAlerts: 3,
    updatedAt: new Date(NOW).toISOString(),
  })
const redis = (ageS: number, json: string | null = kpi(81)): Fake => ({
  xinfo: vi.fn(async () => groups(`${NOW - ageS * 1000}-3`)),
  get: vi.fn(async () => json),
})
const never = () => new Promise<never>(() => {})
const NOTHING = { ageS: null, units: null, production: [], openAlerts: null }

let n = 0
/** Id baru tiap tes: bacaan yang menggantung disimpan per site selama prosesnya hidup. */
const newId = (name: string) => `${name}${++n}`

beforeEach(() => {
  setTestSite(null)
  redisOf.clear()
  warn.mockClear()
})

it('Redis site A menggantung: selesai di bawah 2 detik, A unavailable, B live dengan angka', async () => {
  const [a, b] = [newId('a'), newId('b')]
  redisOf.set(a, { xinfo: vi.fn(never), get: vi.fn(never) })
  redisOf.set(b, redis(4))
  const start = Date.now()
  const [rowA, rowB] = await overview([site(a), site(b)], NOW)
  expect(Date.now() - start).toBeLessThan(2_000)
  expect(rowA).toEqual({ id: a, name: a.toUpperCase(), href: `/${a}/live`, state: 'unavailable', ...NOTHING })
  expect(rowB).toEqual({
    id: b,
    name: b.toUpperCase(),
    href: `/${b}/live`,
    state: 'live',
    ageS: 4,
    units: { operating: 81, delay: 1, standby: 20, breakdown: 5, maintenance: 1, offline: 0 },
    // urut material, tanpa yang nonaktif dan yang tidak punya target maupun produksi
    production: [
      { label: 'Saprolit', unit: 'WMT', actual: 3120, target: 6000 },
      { label: 'Limonit', unit: 'WMT', actual: 3120, target: 6000 },
    ],
    openAlerts: 3,
  })
})

it('Redis menggantung dibuka berkali-kali: perintah yang menunggu tidak bertambah, sesudah pulih dibaca lagi', async () => {
  vi.useFakeTimers()
  try {
    const id = newId('a')
    const answer: (() => void)[] = []
    const fake = redis(4)
    fake.xinfo.mockImplementationOnce(
      () => new Promise((resolve) => answer.push(() => resolve(groups(`${NOW - 900_000}-0`)))),
    )
    redisOf.set(id, fake)
    for (let i = 0; i < 5; i++) {
      const rows = overview([site(id)], NOW)
      await vi.advanceTimersByTimeAsync(SITE_TIMEOUT_MS)
      expect((await rows)[0]?.state).toBe('unavailable')
    }
    expect([fake.xinfo.mock.calls.length, fake.get.mock.calls.length]).toEqual([1, 1])
    answer[0]?.()
    await vi.advanceTimersByTimeAsync(0)
    expect((await overview([site(id)], NOW))[0]).toMatchObject({ state: 'live', ageS: 4 })
    expect(fake.xinfo).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    vi.useRealTimers()
  }
})

it('bacaan yang menggantung akhirnya gagal: permintaan berikutnya membaca lagi, dan dicatat sekali saja', async () => {
  vi.useFakeTimers()
  try {
    const id = newId('a')
    let fail = () => {}
    const fake = redis(4)
    fake.xinfo.mockImplementationOnce(
      () => new Promise((_, reject) => (fail = () => reject(new Error('putus')))),
    )
    redisOf.set(id, fake)
    // dua tab, masing-masing memuat ulang dua kali selama Redis menggantung
    for (let i = 0; i < 2; i++) {
      const rows = Promise.all([overview([site(id)], NOW), overview([site(id)], NOW)])
      await vi.advanceTimersByTimeAsync(SITE_TIMEOUT_MS)
      expect((await rows).map(([r]) => r?.state)).toEqual(['unavailable', 'unavailable'])
    }
    fail()
    await vi.advanceTimersByTimeAsync(0)
    expect(warn).toHaveBeenCalledTimes(1)
    expect((await overview([site(id)], NOW))[0]).toMatchObject({ state: 'live', ageS: 4 })
    expect(fake.xinfo).toHaveBeenCalledTimes(2)

    // gangguan berikutnya dicatat lagi
    fake.xinfo.mockRejectedValueOnce(new Error('putus lagi'))
    expect((await overview([site(id)], NOW))[0]?.state).toBe('unavailable')
    expect(warn).toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
  }
})

it('KPI bukan JSON: unavailable. Stream belum ada: empty. Dua-duanya tidak melempar error', async () => {
  const ids = ['rusak', 'putus', 'baru', 'kosong', 'tanpa'].map(newId)
  const [broken = '', down = '', fresh = '', idle = '', noKpi = ''] = ids
  redisOf.set(broken, redis(4, '<html>'))
  redisOf.set(down, { ...redis(4), get: vi.fn(async () => Promise.reject(new Error('putus'))) })
  redisOf.set(fresh, {
    xinfo: vi.fn(async () => Promise.reject(new Error('ERR no such key'))),
    get: vi.fn(async () => null),
  })
  redisOf.set(idle, { ...redis(4, null), xinfo: vi.fn(async () => groups('0-0')) })
  redisOf.set(noKpi, redis(4, null))
  const rows = await overview(
    ids.map((id) => site(id)),
    NOW,
  )
  expect(rows.map((r) => r.state)).toEqual(['unavailable', 'unavailable', 'empty', 'empty', 'empty'])
  // telemetri baru tapi angka shift belum ditulis: umurnya ikut dikirim, supaya layar tidak menyalahkan alat
  expect(rows.map((r) => r.ageS)).toEqual([null, null, null, null, 4])
  for (const r of rows) expect(r).toMatchObject({ units: null, production: [], openAlerts: null })
  expect(warn).toHaveBeenCalledTimes(2)
})

it('last-delivered-id 14 menit lalu: stale, ageS 840, units null, walau KPI.updatedAt baru', async () => {
  const [old, edge, ahead] = [newId('a'), newId('b'), newId('c')]
  redisOf.set(old, redis(840))
  redisOf.set(edge, redis(120))
  // jam server Redis sedikit di depan jam server web
  redisOf.set(ahead, redis(-2))
  const rows = await overview([site(old), site(edge), site(ahead)], NOW)
  expect(rows[0]).toMatchObject({ ...NOTHING, state: 'stale', ageS: 840 })
  expect(rows.slice(1)).toMatchObject([
    { state: 'live', ageS: 120 },
    { state: 'live', ageS: 0 },
  ])
})

it('tiap baca memakai konteks site-nya sendiri', async () => {
  const [a, b] = [newId('a'), newId('b')]
  redisOf.set(a, redis(1, kpi(11)))
  redisOf.set(b, redis(2, kpi(22)))
  const rows = await overview([site(a), site(b)], NOW)
  expect(rows.map((r) => [r.id, r.ageS, r.units?.operating])).toEqual([
    [a, 1, 11],
    [b, 2, 22],
  ])
})

it('href: halaman awal role di site itu, null kalau role tanpa menu', async () => {
  const [a, b] = [newId('a'), newId('b')]
  redisOf.set(a, redis(1))
  redisOf.set(b, redis(1))
  const rows = await overview([site(a, 'owner'), site(b, 'hilang')], NOW)
  expect(rows.map((r) => r.href)).toEqual([`/${a}/overview`, null])
})
