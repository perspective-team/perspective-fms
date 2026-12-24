import {
  currentShiftSchedule,
  INITIAL_SCHEDULE,
  SCHEDULE_ORIGIN,
  type ShiftSchedule,
  setShiftSchedule,
  siteTimeZone,
} from '@fms/domain'
import { activeSiteProfile } from '@fms/shared/config'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const fakeRedis: { status: string; get: (key: string) => Promise<string | null> } = {
  status: 'ready',
  get: async () => '1',
}
vi.mock('@/server/redis', () => ({ redis: () => fakeRedis }))
vi.mock('@/server/db', () => ({ db: () => ({}) }))
const warn = vi.fn()
vi.mock('@/server/logger', () => ({ logger: { warn, info: vi.fn(), error: vi.fn() } }))

const loadShiftSchedule = vi.fn()
vi.mock('@fms/db', async (orig) => ({
  ...(await orig<object>()),
  loadShiftSchedule,
  loadSiteProfileId: async () => null,
}))

const { syncShiftSchedule, invalidateShiftSchedule, SHIFT_FALLBACK_MS } = await import('./shift-schedule')

const S1: ShiftSchedule = [
  {
    effectiveFrom: SCHEDULE_ORIGIN,
    transitionStart: null,
    dsStart: '07:00',
    nsStart: '19:00',
    dsIshomaStart: '12:30',
    nsIshomaStart: '00:30',
  },
]
const S2: ShiftSchedule = [
  {
    effectiveFrom: SCHEDULE_ORIGIN,
    transitionStart: null,
    dsStart: '05:00',
    nsStart: '17:00',
    dsIshomaStart: '10:30',
    nsIshomaStart: '22:30',
  },
]

let version: string | null
beforeEach(() => {
  vi.stubEnv('FMS_SITE', 'bka')
  vi.useFakeTimers()
  invalidateShiftSchedule()
  setShiftSchedule(INITIAL_SCHEDULE)
  loadShiftSchedule.mockReset()
  loadShiftSchedule.mockResolvedValue(S1)
  warn.mockReset()
  version = '1'
  fakeRedis.status = 'ready'
  fakeRedis.get = async () => version
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  setShiftSchedule(INITIAL_SCHEDULE)
})

describe('syncShiftSchedule', () => {
  it('site belum di-seed: profil dari FMS_SITE, bukan bka', async () => {
    vi.stubEnv('FMS_SITE', 'wbn')
    await syncShiftSchedule()
    expect(activeSiteProfile()).toBe('wbn')
    expect(siteTimeZone()).toBe('Asia/Jayapura')
  })

  it('panggilan pertama memuat dan memasang jadwal proses', async () => {
    expect(SHIFT_FALLBACK_MS).toBe(30_000)
    expect(await syncShiftSchedule()).toBe(S1)
    expect(currentShiftSchedule()).toBe(S1)
    expect(loadShiftSchedule).toHaveBeenCalledTimes(1)
  })

  it('versi sama: tidak memuat lagi, jadwal tetap dipasang', async () => {
    await syncShiftSchedule()
    setShiftSchedule(INITIAL_SCHEDULE)
    await syncShiftSchedule()
    expect(loadShiftSchedule).toHaveBeenCalledTimes(1)
    expect(currentShiftSchedule()).toBe(S1)
  })

  it('versi berubah: memuat ulang', async () => {
    await syncShiftSchedule()
    version = '2'
    loadShiftSchedule.mockResolvedValue(S2)
    expect(await syncShiftSchedule()).toBe(S2)
    expect(currentShiftSchedule()).toBe(S2)
    expect(loadShiftSchedule).toHaveBeenCalledTimes(2)
  })

  it('Redis error: tidak memuat sebelum 30 detik, memuat sesudahnya', async () => {
    await syncShiftSchedule()
    fakeRedis.get = async () => {
      throw new Error('redis mati')
    }
    vi.advanceTimersByTime(29_000)
    await syncShiftSchedule()
    expect(loadShiftSchedule).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1_000)
    await syncShiftSchedule()
    expect(loadShiftSchedule).toHaveBeenCalledTimes(2)
  })

  it('Redis tidak ready dan GET menggantung: tetap selesai pakai cache', async () => {
    await syncShiftSchedule()
    fakeRedis.get = () => new Promise<string | null>(() => {})
    const p = syncShiftSchedule()
    await vi.advanceTimersByTimeAsync(300)
    expect(await p).toBe(S1)
    fakeRedis.status = 'reconnecting'
    expect(await syncShiftSchedule()).toBe(S1)
    expect(loadShiftSchedule).toHaveBeenCalledTimes(1)
  })

  it('DB gagal dengan cache: pakai cache lama, tidak throw', async () => {
    await syncShiftSchedule()
    version = '2'
    loadShiftSchedule.mockRejectedValueOnce(new Error('db mati'))
    expect(await syncShiftSchedule()).toBe(S1)
    expect(currentShiftSchedule()).toBe(S1)
    expect(warn).toHaveBeenCalled()
  })

  it('DB gagal tanpa cache: pakai jadwal proses yang ada, tidak throw', async () => {
    loadShiftSchedule.mockRejectedValueOnce(new Error('db mati'))
    expect(await syncShiftSchedule()).toBe(INITIAL_SCHEDULE)
    expect(warn).toHaveBeenCalled()
  })

  it('panggilan bersamaan berbagi satu pemuatan', async () => {
    await Promise.all([syncShiftSchedule(), syncShiftSchedule(), syncShiftSchedule()])
    expect(loadShiftSchedule).toHaveBeenCalledTimes(1)
  })
})
