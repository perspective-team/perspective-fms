import { setTimeout as sleep } from 'node:timers/promises'
import type { SiteRow } from '@fms/db'
import { fmtTime } from '@fms/domain'
import { activeSiteProfile } from '@fms/shared/config'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SiteCtx } from './site-context'
import { setTestSite, TEST_SITE } from './test-site'

vi.mock('server-only', () => ({}))
const headers = vi.fn(async () => new Headers())
vi.mock('next/headers', () => ({ headers, cookies: vi.fn() }))
const envMock: { FMS_SITE: string; FMS_REDIS_DB: string } = { FMS_SITE: 'mbma', FMS_REDIS_DB: '' }
vi.mock('./env', () => ({ env: () => envMock }))
vi.mock('./core-db', () => ({ core: () => ({}) }))
const warn = vi.fn()
vi.mock('./logger', () => ({ logger: { warn, info: vi.fn(), error: vi.fn() } }))
const listSites = vi.fn<() => Promise<SiteRow[]>>()
const siteDb = vi.fn((id: string) => ({ id }))
vi.mock('@fms/db', async (orig) => ({ ...(await orig<object>()), listSites, siteDb }))

const handlers = new Map<string, (...a: string[]) => void>()
vi.mock('@fms/shared/redis', () => ({
  createRedis: () => ({
    subscribe: async () => {},
    psubscribe: async () => {},
    on: (ev: string, fn: (...a: string[]) => void) => handlers.set(ev, fn),
  }),
}))

const { applyRequestSite, currentSite, perSite, requestSite, runWithSite } = await import('./site-context')
const { db } = await import('./db')
const { hubFor } = await import('./realtime/hub')

const WBN: SiteCtx = { id: 'wbn', name: 'WBN', redisDb: 1 }
const MBMA: SiteCtx = { id: 'mbma', name: 'MBMA', redisDb: 2 }
const row = (s: SiteCtx, isActive = true): SiteRow => ({ ...s, sort: 0, isActive })

let now = Date.now()
beforeEach(() => {
  // maju tiap tes: lewati simpanan 10 detik dari tes sebelumnya
  now += 60_000
  vi.useFakeTimers({ toFake: ['Date'], now })
  Object.assign(envMock, { FMS_SITE: 'mbma', FMS_REDIS_DB: '' })
  listSites.mockReset()
  listSites.mockResolvedValue([row(WBN), row(MBMA)])
})
afterEach(() => {
  vi.useRealTimers()
  setTestSite(TEST_SITE)
})

describe('konteks site', () => {
  it('tanpa konteks: currentSite() dan db() melempar', () => {
    setTestSite(null)
    expect(() => currentSite()).toThrow(/site/i)
    expect(() => db()).toThrow(/site/i)
    expect(() => fmtTime('2026-12-23T00:00:00Z')).toThrow(/site/i)
    expect(siteDb).not.toHaveBeenCalled()
  })

  it('db() memakai site konteks dengan setelan pool lama', () => {
    runWithSite(WBN, () => db())
    expect(siteDb).toHaveBeenCalledWith('wbn', { max: 10, applicationName: 'fms-web' })
  })

  it('dua konteks bersilang tidak tertukar', async () => {
    const run = (site: SiteCtx) =>
      runWithSite(site, async () => {
        const seen: string[] = []
        for (let i = 0; i < 5; i++) {
          await sleep(1)
          seen.push(currentSite().id)
        }
        return seen
      })
    const [a, b] = await Promise.all([run(WBN), run(MBMA)])
    expect(a).toEqual(Array(5).fill('wbn'))
    expect(b).toEqual(Array(5).fill('mbma'))
  })

  it('profil dan zona waktu ikut konteks', () => {
    const read = () => [activeSiteProfile(), fmtTime('2026-12-23T00:00:00Z')]
    expect(runWithSite(WBN, read)).toEqual(['wbn', '09.00'])
    expect(runWithSite(MBMA, read)).toEqual(['mbma', '08.00'])
  })

  it('perSite: init sekali per site, nilai terpisah', () => {
    const init = vi.fn(() => ({ id: currentSite().id }))
    const get = perSite('tes', init)
    const a = runWithSite(WBN, get)
    const b = runWithSite(MBMA, get)
    expect([a.id, b.id]).toEqual(['wbn', 'mbma'])
    expect(runWithSite(WBN, get)).toBe(a)
    expect(init).toHaveBeenCalledTimes(2)
  })
})

describe('requestSite', () => {
  it('memakai FMS_SITE, daftar site disimpan 10 detik', async () => {
    expect(await requestSite()).toEqual(MBMA)
    await requestSite()
    expect(listSites).toHaveBeenCalledTimes(1)
    vi.setSystemTime(Date.now() + 10_000)
    await requestSite()
    expect(listSites).toHaveBeenCalledTimes(2)
  })

  it('headers() dibaca sebelum database, jadi next build tidak menyentuhnya', async () => {
    headers.mockRejectedValueOnce(new Error('dinamis'))
    await expect(requestSite()).rejects.toThrow('dinamis')
    expect(listSites).not.toHaveBeenCalled()
  })

  it('menolak site yang tidak terdaftar atau nonaktif, dan nomor Redis yang beda', async () => {
    envMock.FMS_SITE = 'bka'
    await expect(requestSite()).rejects.toThrow(/bka/)
    Object.assign(envMock, { FMS_SITE: 'mbma', FMS_REDIS_DB: '3' })
    await expect(requestSite()).rejects.toThrow(/3.*2/)
    envMock.FMS_REDIS_DB = '2'
    expect(await requestSite()).toEqual(MBMA)
    vi.setSystemTime(Date.now() + 10_000)
    listSites.mockResolvedValue([row(MBMA, false)])
    await expect(requestSite()).rejects.toThrow(/mbma/)
  })

  it('menolak FMS_SITE kosong', async () => {
    const real = await vi.importActual<typeof import('./env')>('./env')
    vi.stubEnv('FMS_SITE', ' ')
    expect(() => real.env()).toThrow(/FMS_SITE/)
    vi.unstubAllEnvs()
  })

  it('kegagalan tidak disimpan', async () => {
    delete (globalThis as { __fmsLastSites?: unknown }).__fmsLastSites
    listSites.mockRejectedValueOnce(new Error('db mati'))
    await expect(requestSite()).rejects.toThrow('db mati')
    expect(await requestSite()).toEqual(MBMA)
  })

  it('gagal menyegarkan daftar: daftar terakhir dipakai semua request, dicatat, lalu dicoba lagi', async () => {
    await requestSite()
    vi.setSystemTime(Date.now() + 10_000)
    listSites.mockRejectedValueOnce(new Error('db mati'))
    expect(await Promise.all([requestSite(), requestSite()])).toEqual([MBMA, MBMA])
    expect(listSites).toHaveBeenCalledTimes(2)
    expect(warn).toHaveBeenCalledTimes(1)
    await requestSite()
    expect(listSites).toHaveBeenCalledTimes(3)
  })

  it('applyRequestSite mengisi slot halaman', async () => {
    setTestSite(null)
    await applyRequestSite()
    expect(currentSite()).toEqual(MBMA)
  })
})

describe('hub', () => {
  it('listener hub memakai site saat subscribe', async () => {
    await requestSite()
    const hub = hubFor('wbn')
    setTestSite(null)
    const seen: string[] = []
    const off = runWithSite(WBN, () => hub.subscribe(() => seen.push(currentSite().id)))
    expect(hub.size).toBe(1)
    const send = () => handlers.get('message')?.('wbn:ui:events', '{"type":"clock"}')
    runWithSite(MBMA, send)
    send()
    expect(seen).toEqual(['wbn', 'wbn'])
    off()
    expect(hub.size).toBe(0)
  })
})
