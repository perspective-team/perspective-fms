import type { AccountRow, SiteGrant, SiteRow } from '@fms/db'
import { beforeEach, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({ headers: vi.fn() }))
vi.mock('./core-db', () => ({ core: () => null }))
const listSites = vi.fn<() => Promise<SiteRow[]>>()
const listGrants = vi.fn<() => Promise<SiteGrant[]>>()
const findAccount = vi.fn<() => Promise<(AccountRow & { passwordHash: string }) | null>>()
vi.mock('@fms/db', async (orig) => ({ ...(await orig<object>()), listSites, listGrants, findAccount }))

const { accountSites, findSite, landingPath, landingSite, passwordStamp } = await import('./sites')
const COOKIE = { userId: 'u1', pw: passwordStamp('rahasia') }

const row = (id: string, sort: number, isActive = true): SiteRow => ({
  id,
  name: id.toUpperCase(),
  redisDb: sort,
  sort,
  isActive,
})
const grant = (siteId: string, isActive = true): SiteGrant => ({
  siteId,
  roleId: 'central_admin',
  baseRole: 'admin',
  isActive,
})
const ACCOUNT: AccountRow = {
  id: 'u1',
  fullName: 'Uji',
  title: null,
  isActive: true,
  globalRole: null,
  isDemo: false,
  mustChangePassword: false,
}

beforeEach(() => {
  ;(globalThis as { __fmsSites?: unknown }).__fmsSites = null
  listSites.mockReset().mockResolvedValue([row('mbma', 1), row('wbn', 2), row('mati', 3, false)])
  listGrants.mockReset().mockResolvedValue([grant('mbma'), grant('wbn', false)])
  findAccount.mockReset().mockResolvedValue({ ...ACCOUNT, passwordHash: 'rahasia' })
})

it('findSite: cuma site aktif, daftar site dari cache', async () => {
  expect(await findSite('mbma')).toEqual({ id: 'mbma', name: 'MBMA', redisDb: 1 })
  expect(await findSite('mati')).toBeNull()
  expect(await findSite('xyz')).toBeNull()
  expect(listSites).toHaveBeenCalledTimes(1)
})

it('accountSites: cuma akses aktif, tanpa hash password, akses dibaca ulang tiap kali', async () => {
  expect(await accountSites(COOKIE)).toEqual({
    account: ACCOUNT,
    sites: [{ ...row('mbma', 1), roleId: 'central_admin', baseRole: 'admin' }],
  })
  listGrants.mockResolvedValue([])
  expect((await accountSites(COOKIE)).sites).toEqual([])
})

it('accountSites: akun nonaktif atau tidak ada = tanpa akun dan tanpa site', async () => {
  findAccount.mockResolvedValue({ ...ACCOUNT, isActive: false, passwordHash: 'rahasia' })
  expect(await accountSites(COOKIE)).toEqual({ account: null, sites: [] })
  findAccount.mockResolvedValue(null)
  expect(await accountSites(COOKIE)).toEqual({ account: null, sites: [] })
})

it('accountSites: core gagal = error, bukan akses dari cache', async () => {
  await accountSites(COOKIE)
  listGrants.mockRejectedValue(new Error('db mati'))
  await expect(accountSites(COOKIE)).rejects.toThrow('db mati')
})

it('passwordStamp: 16 hex, beda hash beda tanda, hash tidak ikut', () => {
  expect(COOKIE.pw).toMatch(/^[0-9a-f]{16}$/)
  expect(passwordStamp('lain')).not.toBe(COOKIE.pw)
})

it('landingSite: site terakhir kalau masih boleh, selain itu yang pertama', () => {
  const two = [{ id: 'mbma' }, { id: 'wbn' }]
  expect(landingSite(two, 'wbn')).toBe('wbn')
  expect(landingSite(two, 'bka')).toBe('mbma')
  expect(landingSite(two, undefined)).toBe('mbma')
  expect(landingSite([], 'mbma')).toBeNull()
})

it('landingPath: satu site langsung ke site-nya, lebih dari satu, role global, dan tanpa site ke /sites', () => {
  const one = [{ id: 'mbma' }]
  const two = [...one, { id: 'wbn' }]
  expect(landingPath({ ...ACCOUNT, mustChangePassword: true }, one)).toBe('/password')
  expect(landingPath({ ...ACCOUNT, globalRole: 'central_admin' }, one)).toBe('/sites')
  expect(landingPath(ACCOUNT, two)).toBe('/sites')
  expect(landingPath(ACCOUNT, one)).toBe('/mbma')
  expect(landingPath(ACCOUNT, [])).toBe('/sites')
})
