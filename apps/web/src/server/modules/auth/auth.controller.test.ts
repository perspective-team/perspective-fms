// Tujuan sesudah login diputuskan server dari akses di core, dan isi cookie cuma userId dan tanda password.
import { sealData, unsealData } from 'iron-session'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
/** Cookie browser, dibaca dan ditulis iron-session yang asli. */
const jar = new Map<string, string>()
vi.mock('next/headers', () => ({
  headers: vi.fn(),
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    set: (name: string, value: string) => jar.set(name, value),
  }),
}))
const SECRET = 'x'.repeat(32)
vi.mock('../../env', () => ({
  env: () => ({ TRUST_PROXY: false, SESSION_SECRET: SECRET, COOKIE_SECURE: false }),
}))
const login = vi.fn(async (_input: unknown) => ({ id: 'u1', fullName: 'Uji', pw: 'tanda' }))
vi.mock('./auth.service', () => ({ login, recordLogout: vi.fn() }))
const accountSites = vi.fn()
vi.mock('../../sites', async (orig) => ({ ...(await orig<object>()), accountSites }))

const { loginController, meController } = await import('./auth.controller')

const SITES = [
  { id: 'mbma', name: 'MBMA', redisDb: 1, sort: 1, isActive: true, roleId: 'safety', baseRole: 'safety' },
  { id: 'wbn', name: 'WBN', redisDb: 2, sort: 2, isActive: true, roleId: 'admin', baseRole: 'admin' },
]
const access = (ids: string[]) =>
  accountSites.mockResolvedValue({
    account: { id: 'u1', fullName: 'Uji', globalRole: null, mustChangePassword: false },
    sites: SITES.filter((s) => ids.includes(s.id)),
  })

async function redirectAfterLogin(next?: string): Promise<string> {
  const body = JSON.stringify({ username: 'u1', password: 'p', next })
  const res = await loginController(new Request('http://x/api/auth/login', { method: 'POST', body }))
  return (await res.json()).data.redirectTo
}

beforeEach(() => {
  accountSites.mockClear()
  jar.clear()
  access(['mbma'])
})

describe('redirectTo sesudah login', () => {
  it('next di site milik user: redirectTo /mbma/alerts?id=3', async () => {
    expect(await redirectAfterLogin('/mbma/alerts?id=3')).toBe('/mbma/alerts?id=3')
    expect(await redirectAfterLogin('/mbma')).toBe('/mbma')
  })

  it('next di site lain: redirectTo /mbma, bukan /wbn/...', async () => {
    expect(await redirectAfterLogin('/wbn/alerts?id=3')).toBe('/mbma')
  })

  it('next tanpa site: halaman itu di site awal', async () => {
    access(['mbma', 'wbn'])
    jar.set('fms_last_site', 'wbn')
    expect(await redirectAfterLogin('/alerts')).toBe('/wbn/alerts')
    expect(await redirectAfterLogin('/mbma/alerts')).toBe('/mbma/alerts')
  })

  it('tanpa next yang sah: dua site ke /sites walau ada site terakhir, satu site ke site itu', async () => {
    access(['mbma', 'wbn'])
    jar.set('fms_last_site', 'wbn')
    for (const next of [undefined, '//evil.com', '/bka/live'])
      expect(await redirectAfterLogin(next)).toBe('/sites')
    access(['mbma'])
    expect(await redirectAfterLogin()).toBe('/mbma')
  })

  it('wajib ganti password: redirectTo /password, next diabaikan', async () => {
    accountSites.mockResolvedValue({ account: { id: 'u1', mustChangePassword: true }, sites: [] })
    expect(await redirectAfterLogin('/mbma/alerts')).toBe('/password')
  })

  it('akun tanpa site: redirectTo /sites', async () => {
    access([])
    for (const next of [undefined, '/mbma/alerts', '/alerts'])
      expect(await redirectAfterLogin(next)).toBe('/sites')
  })

  it.each([
    '//evil.com',
    '/\\evil.com',
    '/mbma//evil.com',
    'https://evil.com',
    '/\t/evil.com',
    '/%2F%2Fevil.com',
  ])('next %j tidak pernah dipakai', async (next) => {
    expect(await redirectAfterLogin(next)).toBe('/mbma')
  })
})

const seal = async (data: object) => jar.set('fms_session', await sealData(data, { password: SECRET }))

it('cookie cuma berisi userId, tanda password, dan waktu login, sisa cookie lama dibuang', async () => {
  await seal({ userId: 'lama', role: 'developer', name: 'Lama' })
  await redirectAfterLogin()
  expect(await unsealData(jar.get('fms_session') ?? '', { password: SECRET })).toEqual({
    userId: 'u1',
    pw: 'tanda',
    loginAt: expect.any(Number),
  })
  expect(accountSites).toHaveBeenCalledWith({ userId: 'u1', pw: 'tanda' })
})

it('login gagal: sesi tidak disimpan', async () => {
  login.mockRejectedValueOnce(new Error('ditolak'))
  await expect(redirectAfterLogin()).rejects.toThrow('ditolak')
  expect(jar.has('fms_session')).toBe(false)
})

it('me: akun dan daftar site, tanpa cookie 401', async () => {
  await expect(meController()).rejects.toMatchObject({ status: 401 })
  await seal({ userId: 'u1' })
  expect((await (await meController()).json()).data).toEqual({
    user: { id: 'u1', name: 'Uji' },
    mustChangePassword: false,
    sites: [{ id: 'mbma', name: 'MBMA', roleId: 'safety' }],
  })
  expect(accountSites).toHaveBeenCalledTimes(1)
})
