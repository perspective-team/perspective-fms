import { type AccessMap, KEYS, type RoleInfo } from '@fms/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setTestSite, TEST_SITE } from '@/server/test-site'

vi.mock('server-only', () => ({}))

const fakeRedis: { status: string; get: (key: string) => Promise<string | null> } = {
  status: 'ready',
  get: async () => '1',
}
// cuma coreRedis: versi hak akses satu untuk semua site
vi.mock('@/server/redis', () => ({ coreRedis: () => fakeRedis }))
const coreSql = {}
vi.mock('@/server/core-db', () => ({ core: () => coreSql }))
vi.mock('@/server/logger', () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }))

const loadAccessMap = vi.fn()
const loadRoles = vi.fn()
vi.mock('@fms/db', async (orig) => ({ ...(await orig<object>()), loadAccessMap, loadRoles }))

const { getRoleAccess, getRoles, invalidateRoleAccess } = await import('./access')
const { CACHE_FALLBACK_MS, VERSION_TIMEOUT_MS } = await import('@/server/cache-version')
const { runWithSite } = await import('@/server/site-context')

const MAP: AccessMap = { safety: { fullAccess: false, homeKey: 'live', keys: ['live'] } }
const LOADED: RoleInfo[] = [{ id: 'safety', name: 'Safety', baseRole: 'safety', isBuiltin: true, sort: 2 }]

let version: string | null
beforeEach(() => {
  vi.useFakeTimers()
  invalidateRoleAccess()
  loadAccessMap.mockReset()
  loadAccessMap.mockResolvedValue(MAP)
  loadRoles.mockReset()
  loadRoles.mockResolvedValue(LOADED)
  version = '1'
  fakeRedis.status = 'ready'
  fakeRedis.get = async () => version
})
afterEach(() => {
  vi.useRealTimers()
})

describe('getRoleAccess', () => {
  it('konstanta', () => {
    expect(CACHE_FALLBACK_MS).toBe(30_000)
    expect(VERSION_TIMEOUT_MS).toBe(300)
  })

  it('hak akses dimuat dari core() tanpa konteks site', async () => {
    setTestSite(null)
    try {
      expect(await getRoleAccess()).toBe(MAP)
      expect(loadAccessMap.mock.calls[0]?.[0]).toBe(coreSql)
    } finally {
      setTestSite(TEST_SITE)
    }
  })

  it('dua site memakai cache yang sama: loadAccessMap dipanggil sekali', async () => {
    const site = (id: string, redisDb: number) => ({ id, name: id, redisDb })
    expect(await runWithSite(site('mbma', 2), getRoleAccess)).toBe(MAP)
    expect(await runWithSite(site('wbn', 3), getRoleAccess)).toBe(MAP)
    expect(loadAccessMap).toHaveBeenCalledTimes(1)
  })

  it('versi dibaca dari coreRedis, bukan Redis site', async () => {
    const get = vi.fn(async () => '1')
    fakeRedis.get = get
    await getRoleAccess()
    expect(get).toHaveBeenCalledWith(KEYS.accessVersion)
  })

  it('getRoles memakai cache dan versi yang sama', async () => {
    await getRoleAccess()
    expect(await getRoles()).toBe(LOADED)
    expect(loadRoles).toHaveBeenCalledTimes(1)
    version = '2'
    await getRoles()
    expect(loadRoles).toHaveBeenCalledTimes(2)
    expect(loadAccessMap).toHaveBeenCalledTimes(2)
  })

  it('versi sama: DB dibaca sekali', async () => {
    expect(await getRoleAccess()).toBe(MAP)
    await getRoleAccess()
    await getRoleAccess()
    expect(loadAccessMap).toHaveBeenCalledTimes(1)
  })

  it('versi naik: dimuat ulang', async () => {
    await getRoleAccess()
    version = '2'
    await getRoleAccess()
    expect(loadAccessMap).toHaveBeenCalledTimes(2)
  })

  it('versi naik saat pemuatan versi lama masih jalan: dimuat sendiri, hasil lama tidak menimpa', async () => {
    let finishOld: (m: AccessMap) => void = () => {}
    loadAccessMap.mockReturnValueOnce(new Promise<AccessMap>((r) => (finishOld = r)))
    const old = getRoleAccess()
    await vi.waitFor(() => expect(loadAccessMap).toHaveBeenCalledTimes(1))
    version = '2'
    const NEW: AccessMap = {}
    loadAccessMap.mockResolvedValue(NEW)
    expect(await getRoleAccess()).toBe(NEW)
    finishOld(MAP)
    expect(await old).toBe(MAP)
    expect(await getRoleAccess()).toBe(NEW)
    expect(loadAccessMap).toHaveBeenCalledTimes(2)
  })

  it('versi sama: pemuatan yang sedang jalan dipakai bersama', async () => {
    await Promise.all([getRoleAccess(), getRoleAccess()])
    expect(loadAccessMap).toHaveBeenCalledTimes(1)
  })

  it('Redis tidak ready: cache dipakai, dimuat ulang setelah 30 detik', async () => {
    fakeRedis.status = 'reconnecting'
    await getRoleAccess()
    vi.advanceTimersByTime(29_000)
    await getRoleAccess()
    expect(loadAccessMap).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1_000)
    await getRoleAccess()
    expect(loadAccessMap).toHaveBeenCalledTimes(2)
  })

  it('GET menggantung: selesai dalam 300 ms memakai cache', async () => {
    await getRoleAccess()
    fakeRedis.get = () => new Promise<string | null>(() => {})
    const p = getRoleAccess()
    await vi.advanceTimersByTimeAsync(300)
    expect(await p).toBe(MAP)
    expect(loadAccessMap).toHaveBeenCalledTimes(1)
  })

  it('Redis hidup lagi: dimuat ulang sekali', async () => {
    fakeRedis.status = 'reconnecting'
    await getRoleAccess()
    fakeRedis.status = 'ready'
    version = null
    await getRoleAccess()
    expect(loadAccessMap).toHaveBeenCalledTimes(2)
    await getRoleAccess()
    expect(loadAccessMap).toHaveBeenCalledTimes(2)
  })

  it('invalidateRoleAccess memaksa muat ulang', async () => {
    await getRoleAccess()
    invalidateRoleAccess()
    await getRoleAccess()
    expect(loadAccessMap).toHaveBeenCalledTimes(2)
  })

  it('DB gagal dengan cache lama: cache lama dipakai', async () => {
    await getRoleAccess()
    version = '2'
    loadAccessMap.mockRejectedValueOnce(new Error('db mati'))
    expect(await getRoleAccess()).toBe(MAP)
  })

  it('DB gagal tanpa cache: lempar', async () => {
    loadAccessMap.mockRejectedValueOnce(new Error('db mati'))
    await expect(getRoleAccess()).rejects.toThrow('db mati')
  })
})
