import { accessMapFromSeed } from '@fms/shared'
import { masterFiles } from '@fms/shared/master'
import { NextRequest } from 'next/server'
import { beforeEach, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({ headers: vi.fn(), cookies: vi.fn() }))
vi.mock('@/server/env', () => ({
  env: () => ({ FMS_SITE: 'mbma', SESSION_SECRET: 'x'.repeat(32), COOKIE_SECURE: false }),
}))
let cookie: Record<string, unknown> = {}
vi.mock('iron-session', () => ({ getIronSession: async () => cookie, nextProxyCookies: () => ({}) }))
const accountSites = vi.fn()
vi.mock('@/server/sites', () => ({ accountSites, landingSite: vi.fn() }))
vi.mock('@/server/auth/access', () => ({
  getRoleAccess: async () => accessMapFromSeed(masterFiles.users().role_access),
}))
const { proxy } = await import('./proxy')

const go = (path: string) => proxy(new NextRequest(`http://x${path}`))
const location = async (path: string) => (await go(path)).headers.get('location')

beforeEach(() => {
  cookie = { userId: 'u1' }
  accountSites.mockResolvedValue({ account: { id: 'u1' }, sites: [{ id: 'mbma', roleId: 'dispatcher' }] })
})

it('halaman: role dari core, role di cookie lama diabaikan', async () => {
  cookie = { userId: 'u1', role: 'developer' }
  expect(await location('/live')).toBeNull()
  expect(await location('/activity')).toBe('http://x/live?denied=activity')
})

it('tanpa akses ke site ini: 403, tanpa redirect berulang', async () => {
  accountSites.mockResolvedValue({ account: { id: 'u1' }, sites: [{ id: 'wbn', roleId: 'admin' }] })
  expect((await go('/')).status).toBe(403)
  expect((await go('/live')).status).toBe(403)
})

it('belum login atau akun nonaktif: halaman ke /login, API tanpa cookie 401', async () => {
  accountSites.mockResolvedValue({ account: null, sites: [] })
  expect(await location('/alerts?id=3')).toBe('http://x/login?next=%2Falerts%3Fid%3D3')
  cookie = {}
  expect(await location('/live')).toBe('http://x/login?next=%2Flive')
  expect((await go('/api/units')).status).toBe(401)
})
