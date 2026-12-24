import type { AccountRow, SiteGrant, SiteRow } from '@fms/db'
import { beforeEach, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({ headers: vi.fn() }))
vi.mock('./core-db', () => ({ core: () => null }))
const listSites = vi.fn<() => Promise<SiteRow[]>>()
const listGrants = vi.fn<() => Promise<SiteGrant[]>>()
const findAccount = vi.fn<() => Promise<(AccountRow & { passwordHash: string }) | null>>()
vi.mock('@fms/db', async (orig) => ({ ...(await orig<object>()), listSites, listGrants, findAccount }))

const { accountSites, findSite, landingSite } = await import('./sites')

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
  expect(await accountSites('u1')).toEqual({
    account: ACCOUNT,
    sites: [{ ...row('mbma', 1), roleId: 'central_admin', baseRole: 'admin' }],
  })
  listGrants.mockResolvedValue([])
  expect((await accountSites('u1')).sites).toEqual([])
})

it('accountSites: akun nonaktif atau tidak ada = tanpa akun dan tanpa site', async () => {
  findAccount.mockResolvedValue({ ...ACCOUNT, isActive: false, passwordHash: 'rahasia' })
  expect(await accountSites('u1')).toEqual({ account: null, sites: [] })
  findAccount.mockResolvedValue(null)
  expect(await accountSites('u1')).toEqual({ account: null, sites: [] })
})

it('accountSites: core gagal = error, bukan akses dari cache', async () => {
  await accountSites('u1')
  listGrants.mockRejectedValue(new Error('db mati'))
  await expect(accountSites('u1')).rejects.toThrow('db mati')
})

it('landingSite: site terakhir kalau masih boleh, selain itu yang pertama', () => {
  const two = [{ id: 'mbma' }, { id: 'wbn' }]
  expect(landingSite(two, 'wbn')).toBe('wbn')
  expect(landingSite(two, 'bka')).toBe('mbma')
  expect(landingSite(two, undefined)).toBe('mbma')
  expect(landingSite([], 'mbma')).toBeNull()
})
