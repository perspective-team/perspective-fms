// Cookie tablet terikat ke satu site: nomor sesi dihitung per site, jadi sesi 12 MBMA bukan sesi 12 WBN.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setTestSite, TEST_SITE } from '@/server/test-site'

vi.mock('server-only', () => ({}))
const destroy = vi.fn()
const save = vi.fn(async () => {})
let cookie: Record<string, unknown> = {}
vi.mock('@/server/auth/session', () => ({ tabletSession: async () => cookie }))
vi.mock('@/server/redis', () => ({ redis: () => ({ status: 'end', set: async () => 'OK' }) }))
vi.mock('@/server/db', () => ({ db: () => null }))
const sessionActive = vi.fn(async (_id: number) => true)
vi.mock('./tablet.repository', async (orig) => ({ ...(await orig<object>()), sessionActive }))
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
})
afterEach(() => setTestSite(TEST_SITE))

it('cookie MBMA di WBN, atau cookie lama tanpa siteId: 401 tanpa membaca sesi', async () => {
  for (const siteId of ['mbma', undefined]) {
    cookie.siteId = siteId
    await expect(requireTablet()).rejects.toMatchObject({ status: 401, code: 'TABLET_LOGIN_REQUIRED' })
  }
  expect(sessionActive).not.toHaveBeenCalled()
})

it('cookie site ini diterima', async () => {
  cookie.siteId = 'wbn'
  expect(await requireTablet()).toEqual({ ...MBMA, siteId: 'wbn' })
})

it('cookie diperpanjang paling sering sekali per jam, dan cuma selama sesinya terbuka di DB', async () => {
  cookie.siteId = 'wbn'
  await requireTablet()
  expect(save).not.toHaveBeenCalled()
  // sesi sudah ditutup: cookie tua tidak dihidupkan lagi
  cookie.renewedAt = Date.now() - 2 * 3_600_000
  sessionActive.mockResolvedValueOnce(false)
  await expect(requireTablet()).rejects.toMatchObject({ status: 401 })
  expect(save).not.toHaveBeenCalled()
  await requireTablet()
  await requireTablet()
  expect(save).toHaveBeenCalledTimes(1)
})

it('logout di WBN dengan cookie MBMA atau tanpa siteId: sesi WBN tidak disentuh, cookie tidak dihapus', async () => {
  for (const siteId of ['mbma', undefined]) {
    cookie.siteId = siteId
    expect(await logout()).toEqual({ loggedOut: true })
  }
  expect(openSessions).not.toHaveBeenCalled()
  expect(destroy).not.toHaveBeenCalled()
})
