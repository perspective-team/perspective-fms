// Cookie tablet terikat ke satu site: nomor sesi dihitung per site, jadi sesi 12 MBMA bukan sesi 12 WBN.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setTestSite, TEST_SITE } from '@/server/test-site'

vi.mock('server-only', () => ({}))
const destroy = vi.fn()
const save = vi.fn(async () => {})
let cookie: Record<string, unknown> = {}
vi.mock('@/server/auth/session', () => ({ tabletSession: async () => cookie }))
vi.mock('@/server/redis', () => ({ redis: () => ({ status: 'end', set: async () => 'OK' }) }))
vi.mock('@/server/db', () => ({ db: () => null }))
const NS = { shiftDate: '2026-11-06', shiftCode: 'NS', operatorActive: true }
const DS = { shiftDate: '2026-11-07', shiftCode: 'DS', operatorActive: true }
const openSessionInfo = vi.fn<(id: number) => Promise<typeof DS | null>>(async () => DS)
let now = new Date()
vi.mock('../units/units.controller', () => ({ siteNow: async () => now }))
vi.mock('./tablet.repository', async (orig) => ({ ...(await orig<object>()), openSessionInfo }))
const openSessions = vi.fn(async () => [])
vi.mock('@fms/db', async (orig) => ({ ...(await orig<object>()), openSessions }))

// akun control room dan saklar Masuk cepat bukan urusan tablet: core tidak boleh terbaca
vi.mock('../../core-db', () => ({
  core: () => {
    throw new Error('tablet membaca core')
  },
}))
const { logout, requireTablet } = await import('./tablet.service')

const MBMA = { siteId: 'mbma', unitId: 'DT-101', operatorId: 'OPR-1', sessionId: 12 }
beforeEach(() => {
  setTestSite({ id: 'wbn', name: 'WBN', redisDb: 3 })
  cookie = { ...MBMA, renewedAt: Date.now(), destroy, save }
  vi.clearAllMocks()
  now = new Date('2026-11-07T03:00:00Z')
})
afterEach(() => setTestSite(TEST_SITE))

it('cookie MBMA di WBN, atau cookie lama tanpa siteId: 401 tanpa membaca sesi', async () => {
  for (const siteId of ['mbma', undefined]) {
    cookie.siteId = siteId
    await expect(requireTablet()).rejects.toMatchObject({ status: 401, code: 'TABLET_LOGIN_REQUIRED' })
  }
  expect(openSessionInfo).not.toHaveBeenCalled()
})

it('cookie site ini diterima', async () => {
  cookie.siteId = 'wbn'
  expect(await requireTablet()).toEqual({ ...MBMA, siteId: 'wbn' })
})

describe('perpanjangan cookie', () => {
  beforeEach(() => {
    cookie.siteId = 'wbn'
    cookie.renewedAt = Date.now() - 2 * 3_600_000
  })

  it('di dalam dua shift: diperpanjang, paling sering sekali per jam', async () => {
    // shift malam sesudah shift siang sesinya
    now = new Date('2026-11-07T21:00:00Z')
    await requireTablet()
    await requireTablet()
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('lewat shift berikutnya + 2 jam: login lagi, tidak diperpanjang', async () => {
    now = new Date('2026-11-08T00:00:01Z')
    await expect(requireTablet()).rejects.toMatchObject({ status: 401, code: 'TABLET_LOGIN_REQUIRED' })
    now = new Date('2026-11-07T12:00:01Z')
    openSessionInfo.mockResolvedValueOnce(NS)
    await expect(requireTablet()).rejects.toMatchObject({ status: 401 })
    expect(save).not.toHaveBeenCalled()
  })

  it('operator nonaktif: sesi yang ada tetap jalan tapi tidak diperpanjang', async () => {
    openSessionInfo.mockResolvedValueOnce({ ...DS, operatorActive: false })
    expect(await requireTablet()).toMatchObject({ sessionId: 12 })
    expect(save).not.toHaveBeenCalled()
  })

  it('sesi sudah ditutup di DB: login lagi, cookie tua tidak dihidupkan', async () => {
    openSessionInfo.mockResolvedValueOnce(null)
    await expect(requireTablet()).rejects.toMatchObject({ status: 401 })
    expect(save).not.toHaveBeenCalled()
  })
})

it('logout di WBN dengan cookie MBMA atau tanpa siteId: sesi WBN tidak disentuh, cookie tidak dihapus', async () => {
  for (const siteId of ['mbma', undefined]) {
    cookie.siteId = siteId
    expect(await logout()).toEqual({ loggedOut: true })
  }
  expect(openSessions).not.toHaveBeenCalled()
  expect(destroy).not.toHaveBeenCalled()
})
