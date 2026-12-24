// Koneksi Redis per site, dan channel yang dipakai web saat mengirim.
import type { SiteRow } from '@fms/db'
import type { UiEvent } from '@fms/shared'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setTestSite, TEST_SITE } from './test-site'

vi.mock('server-only', () => ({}))
vi.mock('./logger', () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }))
vi.mock('./core-db', () => ({ core: () => ({}) }))
const listSites = vi.fn<() => Promise<SiteRow[]>>()
vi.mock('@fms/db', async (orig) => ({ ...(await orig<object>()), listSites }))

/** [nomor Redis, channel] tiap publish */
const sent: [number, string][] = []
const createRedis = vi.fn((_name: string, { db }: { db: number }) => {
  const publish = (ch: string) => {
    sent.push([db, ch])
    return client
  }
  const client = { status: 'connecting', publish, pipeline: () => client, exec: async () => [] }
  setTimeout(() => {
    client.status = 'ready'
  }, 0)
  return client
})
vi.mock('@fms/shared/redis', () => ({ createRedis }))

const { coreRedis, redis } = await import('./redis')
const { readyRedis } = await import('./redis-ready')
const { publishUi, publishUiAll, sendSim } = await import('./ops')
const { runWithSite } = await import('./site-context')

const WBN = { id: 'wbn', name: 'WBN', redisDb: 1 }
const MBMA = { id: 'mbma', name: 'MBMA', redisDb: 2 }
const row = (s: typeof WBN, isActive = true): SiteRow => ({ ...s, sort: 0, isActive })
const EV: UiEvent = { type: 'site_changed', data: { kind: 'access' } }

let now = Date.now()
beforeEach(() => {
  // maju tiap tes: lewati simpanan daftar site 10 detik
  now += 60_000
  vi.useFakeTimers({ toFake: ['Date'], now })
  setTestSite(null)
  sent.length = 0
  listSites
    .mockReset()
    .mockResolvedValue([row(MBMA), row(WBN), row({ id: 'lama', name: 'Lama', redisDb: 3 }, false)])
})
afterEach(() => {
  vi.useRealTimers()
  setTestSite(TEST_SITE)
})

it('redis(): site beda dapat koneksi beda, nomor sesuai redisDb, dan nomor 0 ikut dibuka', () => {
  const a = runWithSite(WBN, redis)
  const b = runWithSite(MBMA, redis)
  expect(a).not.toBe(b)
  expect(runWithSite(WBN, redis)).toBe(a)
  expect(createRedis.mock.calls.map((c) => c[1])).toEqual([{ db: 0 }, { db: 1 }, { db: 2 }])
  expect(() => redis()).toThrow(/site/i)
})

it('login pertama di proses baru: pembatas login tidak bertemu koneksi yang baru dibuka', async () => {
  const g = globalThis as { __fmsCoreRedis?: unknown; __fmsPerSite?: Map<string, unknown> }
  g.__fmsCoreRedis = undefined
  g.__fmsPerSite?.clear()
  runWithSite(WBN, redis) // handle() membaca versi jadwal shift lebih dulu
  await new Promise((r) => setTimeout(r, 5))
  expect(readyRedis(coreRedis())).not.toBeNull()
})

it('coreRedis(): satu koneksi nomor 0, tanpa konteks site', () => {
  ;(globalThis as { __fmsCoreRedis?: unknown }).__fmsCoreRedis = undefined
  createRedis.mockClear()
  expect(coreRedis()).toBe(coreRedis())
  expect(createRedis.mock.calls.map((c) => c[1])).toEqual([{ db: 0 }])
})

it('publishUi dan sendSim memakai channel site ini', async () => {
  await runWithSite(WBN, async () => {
    await publishUi(EV, 'DT-01')
    await sendSim({ cmd: 'pause' })
  })
  expect(sent).toEqual([
    [1, 'wbn:ui:events'],
    [1, 'wbn:ui:unit:DT-01'],
    [1, 'wbn:cmd:sim'],
  ])
})

it('publishUiAll mengirim ke setiap site aktif', async () => {
  await publishUiAll(EV)
  expect(sent).toEqual([
    [0, 'mbma:ui:events'],
    [0, 'wbn:ui:events'],
  ])
})

it('publishUiAll: daftar site gagal dimuat, daftar terakhir dipakai', async () => {
  await publishUiAll(EV)
  sent.length = 0
  vi.setSystemTime(now + 10_000)
  listSites.mockRejectedValueOnce(new Error('db mati'))
  await publishUiAll(EV)
  expect(sent.map(([, ch]) => ch)).toEqual(['mbma:ui:events', 'wbn:ui:events'])
})
