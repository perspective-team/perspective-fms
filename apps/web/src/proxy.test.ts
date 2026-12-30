// Aturan alamat per site. Yang dites: keputusan proxy (rewrite, 307, 404) dan header `x-fms-site` yang diteruskan.
import { accessMapFromSeed } from '@fms/shared'
import { masterFiles } from '@fms/shared/master'
import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({ headers: vi.fn(), cookies: vi.fn() }))
const envMock = { SESSION_SECRET: 'x'.repeat(32), COOKIE_SECURE: false, LEGACY_TABLET_SITE: '' }
vi.mock('@/server/env', () => ({ env: () => envMock }))
let cookie: Record<string, unknown> = {}
vi.mock('iron-session', () => ({ getIronSession: async () => cookie, nextProxyCookies: () => ({}) }))
const SITES = ['mbma', 'wbn', 'bka'].map((id, i) => ({ id, name: id.toUpperCase(), redisDb: i + 1 }))
const accountSites = vi.fn()
vi.mock('@/server/core-db', () => ({ core: () => null }))
vi.mock('@fms/db', async (orig) => ({
  ...(await orig<object>()),
  listSites: async () => [
    ...SITES.map((s) => ({ ...s, isActive: true })),
    { id: 'tutup', name: 'TUTUP', redisDb: 9, isActive: false },
  ],
}))
const findSite = vi.fn()
vi.mock('@/server/sites', async (orig) => {
  const real = await orig<typeof import('@/server/sites')>()
  findSite.mockImplementation(real.findSite)
  return { ...real, accountSites, findSite }
})
const seenSite = vi.fn()
vi.mock('@/server/auth/access', async () => {
  const { currentSite } = await import('@/server/site-context')
  return {
    getRoleAccess: async () => {
      seenSite(currentSite().id)
      return accessMapFromSeed(masterFiles.users().role_access)
    },
  }
})
const { setTestSite } = await import('@/server/test-site')
const { config, proxy } = await import('./proxy')

type Init = ConstructorParameters<typeof NextRequest>[1]
const go = (path: string, init?: Init) => proxy(new NextRequest(`http://x${path}`, init))
const grant = (...ids: string[]) =>
  accountSites.mockResolvedValue({
    account: { id: 'u1', globalRole: null },
    sites: SITES.filter((s) => ids.includes(s.id)).map((s) => ({ ...s, roleId: 'dispatcher' })),
  })
/** Header `x-fms-site` yang sampai ke route (null = dibuang). */
const siteOf = (res: Response) => res.headers.get('x-middleware-request-x-fms-site')
const rewriteOf = (res: Response) => res.headers.get('x-middleware-rewrite')
const facts = async (res: Response) => ({
  status: res.status,
  body: await res.text(),
  headers: [...res.headers].sort(),
})

beforeEach(() => {
  setTestSite(null)
  cookie = { userId: 'u1' }
  envMock.LEGACY_TABLET_SITE = ''
  accountSites.mockClear()
  seenSite.mockClear()
  grant('mbma')
})

describe('site di alamat', () => {
  it('/mbma/live: rewrite ke /live, query ikut, header site mbma', async () => {
    const res = await go('/mbma/live?unit=DT-1')
    expect(rewriteOf(res)).toBe('http://x/live?unit=DT-1')
    expect(siteOf(res)).toBe('mbma')
    expect(seenSite).toHaveBeenCalledWith('mbma')
  })

  it('/mbma/api/units: rewrite, tanpa cek menu (dicek controller)', async () => {
    const res = await go('/mbma/api/units')
    expect([rewriteOf(res), siteOf(res)]).toEqual(['http://x/api/units', 'mbma'])
  })

  it.each([
    '/login',
    '/api/auth/me',
    '/api/health',
    '/live',
    '/',
    '/api/units',
    '/manifest.webmanifest',
    '/tablet',
    '/api/tablet/state',
    '/wbn/live',
    '/wbn/api/units',
    '/xyz/tablet',
    '/mbma/login',
    '/mbma/live',
    '/mbma/tablet',
    '/mbma/api/map/layout',
  ])('x-fms-site kiriman klien dibuang di %s', async (path) => {
    for (const c of [{ userId: 'u1' }, {}]) {
      cookie = c
      const res = await go(path, { headers: { 'X-Fms-Site': 'bka', 'x-lain': '1' } })
      expect(siteOf(res), path).not.toBe('bka')
      // diteruskan ke Next: daftar header pengganti harus ada, kalau tidak header asli klien tetap dipakai
      if (res.headers.has('x-middleware-next') || rewriteOf(res)) {
        const kept = res.headers.get('x-middleware-override-headers')?.split(',')
        expect(kept).toContain('x-lain')
        expect(kept?.includes('x-fms-site')).toBe(Boolean(rewriteOf(res)))
      }
    }
  })

  it('/wbn/live oleh user MBMA dan /xyz/live: status, body, dan header sama, tanpa rewrite', async () => {
    const denied = await facts(await go('/wbn/live'))
    expect(denied).toEqual(await facts(await go('/xyz/live')))
    expect(denied.headers.map(([k]) => k)).toContain('x-middleware-next')
    expect(denied.headers.map(([k]) => k)).not.toContain('x-middleware-rewrite')
    // pekerjaannya juga sama, supaya lama jawabannya tidak membocorkan site yang ada
    expect(accountSites).toHaveBeenCalledTimes(2)
    expect(findSite).not.toHaveBeenCalled()
  })

  it('/wbn/api/units oleh user MBMA dan /xyz/api/units: 404 JSON yang sama', async () => {
    const denied = await facts(await go('/wbn/api/units'))
    expect(denied).toEqual(await facts(await go('/xyz/api/units')))
    expect(denied.status).toBe(404)
    expect(JSON.parse(denied.body).error.code).toBe('NOT_FOUND')
  })

  it('belum login atau akun nonaktif: halaman 307 ke /login, API 401, site tidak dicek', async () => {
    const check = async () => {
      for (const s of ['wbn', 'xyz']) {
        const page = await go(`/${s}/live?a=1`)
        expect([page.status, page.headers.get('location')]).toEqual([
          307,
          `http://x/login?next=%2F${s}%2Flive%3Fa%3D1`,
        ])
        expect((await go(`/${s}/api/units`)).status).toBe(401)
      }
    }
    cookie = {}
    await check()
    expect(accountSites).not.toHaveBeenCalled()
    cookie = { userId: 'u1' }
    accountSites.mockResolvedValue({ account: null, sites: [] })
    await check()
  })

  it('wajib ganti password: /mbma/live, /live, dan / jadi 307 /password; /mbma/api/units 403 PASSWORD_CHANGE_REQUIRED', async () => {
    accountSites.mockResolvedValue({ account: { id: 'u1', mustChangePassword: true }, sites: [] })
    for (const p of ['/mbma/live', '/live', '/', '/xyz/live']) {
      const res = await go(p)
      expect([res.status, res.headers.get('location')], p).toEqual([307, 'http://x/password'])
    }
    const api = await go('/mbma/api/units')
    expect([api.status, (await api.json()).error.code]).toEqual([403, 'PASSWORD_CHANGE_REQUIRED'])
    // halaman dan API ganti password sendiri tidak ditahan
    for (const p of ['/password', '/api/auth/password'])
      expect((await go(p)).headers.get('x-middleware-next'), p).toBe('1')
  })

  it('isi cookie diteruskan utuh ke pintu akun', async () => {
    cookie = { userId: 'u1', pw: 'tanda' }
    await go('/mbma/live')
    expect(accountSites).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1', pw: 'tanda' }))
  })

  it('/mbma/login dan /mbma/api/auth/me: 404', async () => {
    const page = await go('/mbma/login')
    expect([rewriteOf(page), siteOf(page), page.headers.get('x-middleware-next')]).toEqual([null, null, '1'])
    expect((await go('/mbma/api/auth/me')).status).toBe(404)
    expect((await go('/mbma/api/%61uth/me')).status).toBe(404)
  })

  it('tablet dan peta: site aktif diteruskan tanpa login, selain itu 404', async () => {
    cookie = {}
    for (const p of [
      '/tablet',
      '/api/tablet/state',
      '/manifest.webmanifest',
      '/api/map/layout',
      '/api/map/tiles/BM-0001/1/0/0',
    ]) {
      const res = await go(`/wbn${p}`)
      expect([rewriteOf(res), siteOf(res)]).toEqual([`http://x${p}`, 'wbn'])
      const none = await go(`/xyz${p}`)
      expect([rewriteOf(none), siteOf(none)]).toEqual([null, null])
      if (p.startsWith('/api/')) expect(none.status).toBe(404)
    }
    // bukan bagian tablet: tetap wajib login
    expect((await go('/wbn/tabletx')).status).toBe(307)
    expect((await go('/wbn/api/map/lain')).status).toBe(401)
  })
})

describe('halaman di dalam site', () => {
  it('softcopy P2H: terbuka tanpa login di site aktif, token yang bentuknya salah tetap harus login', async () => {
    cookie = {}
    const doc = `/p2h-doc/${'A'.repeat(20)}_-`
    const open = await go(`/mbma${doc}`)
    expect([rewriteOf(open), siteOf(open)]).toEqual([`http://x${doc}`, 'mbma'])
    for (const bad of ['/p2h-doc/pendek', `${doc}x`, `${doc}/x`])
      expect((await go(`/mbma${bad}`)).status).toBe(307)
    expect(rewriteOf(await go(`/xyz${doc}`))).toBeNull()
  })

  it('/mbma: 307 ke halaman awal role', async () => {
    for (const p of ['/mbma', '/mbma/']) {
      const res = await go(p)
      expect([res.status, res.headers.get('location')]).toEqual([307, 'http://x/mbma/live'])
    }
  })

  it.each(['/mbma/access', '/mbma/%61ccess', '/mbma/access/x'])(
    '%s tanpa hak: 307 ke halaman awal dengan denied',
    async (p) => {
      expect((await go(p)).headers.get('location')).toBe('http://x/mbma/live?denied=access')
    },
  )

  it('role dari core, role di cookie lama diabaikan', async () => {
    cookie = { userId: 'u1', role: 'developer' }
    expect((await go('/mbma/activity')).headers.get('location')).toBe('http://x/mbma/live?denied=activity')
  })

  it('role tanpa menu: 403, tanpa redirect berulang', async () => {
    accountSites.mockResolvedValue({ account: { id: 'u1' }, sites: [{ ...SITES[0], roleId: 'hilang' }] })
    expect((await go('/mbma')).status).toBe(403)
    expect((await go('/mbma/live')).status).toBe(403)
  })

  it('fms_last_site cuma ditulis untuk halaman menu yang dibuka', async () => {
    const written = async (p: string) => (await go(p)).cookies.get('fms_last_site')
    expect(await written('/mbma/live')).toMatchObject({
      value: 'mbma',
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 365 * 24 * 3600,
      secure: false,
    })
    for (const p of ['/mbma/access', '/mbma/api/units', '/mbma/tablet', '/mbma/tidak-ada', '/wbn/live'])
      expect(await written(p), p).toBeUndefined()
  })
})

describe('alamat tanpa site', () => {
  const landing = async (path: string, last?: string) => {
    const res = await go(path, last ? { headers: { cookie: `fms_last_site=${last}` } } : undefined)
    return [res.status, res.headers.get('location')]
  }

  it('/live: 307 ke site terakhir kalau masih boleh, selain itu site pertama. Query ikut', async () => {
    grant('mbma', 'wbn')
    expect(await landing('/live?unit=DT-1', 'wbn')).toEqual([307, 'http://x/wbn/live?unit=DT-1'])
    grant('mbma')
    expect(await landing('/live', 'wbn')).toEqual([307, 'http://x/mbma/live'])
    expect(await landing('/live', '//evil.com')).toEqual([307, 'http://x/mbma/live'])
  })

  it('segmen pertama yang bukan id site tidak pernah dibaca sebagai site', async () => {
    expect(await landing('/WBN/live')).toEqual([307, 'http://x/mbma/WBN/live'])
    expect(await landing('/%77bn/live')).toEqual([307, 'http://x/mbma/%77bn/live'])
    for (const p of ['//evil.com', '//evil.com/live', '/%5Cevil.com', '/..//evil.com']) {
      const [, to] = await landing(p)
      expect(new URL(to as string).origin, p).toBe('http://x')
    }
  })

  it('/: dua site atau role global ke /sites walau ada site terakhir, satu site ke site itu', async () => {
    expect(await landing('/', 'wbn')).toEqual([307, 'http://x/mbma'])
    grant('mbma', 'wbn')
    expect(await landing('/', 'wbn')).toEqual([307, 'http://x/sites'])
    accountSites.mockResolvedValue({
      account: { id: 'u1', globalRole: 'central_admin' },
      sites: [{ ...SITES[0], roleId: 'central_admin' }],
    })
    expect(await landing('/')).toEqual([307, 'http://x/sites'])
  })

  it('akun tanpa site: ke /sites, dan /sites tidak dialihkan lagi', async () => {
    grant()
    for (const p of ['/', '/live']) expect(await landing(p), p).toEqual([307, 'http://x/sites'])
    for (const p of ['/sites', '/api/sites'])
      expect((await go(p)).headers.get('x-middleware-next'), p).toBe('1')
  })

  it('belum login: ke /login, next cuma kalau ada halamannya', async () => {
    cookie = {}
    expect(await landing('/')).toEqual([307, 'http://x/login'])
    expect(await landing('/alerts?id=3')).toEqual([307, 'http://x/login?next=%2Falerts%3Fid%3D3'])
  })

  it('API tanpa site: 404 JSON', async () => {
    const res = await go('/api/units')
    expect([res.status, (await res.json()).error.code]).toEqual([404, 'NOT_FOUND'])
  })

  it('LEGACY_TABLET_SITE kosong, tidak dikenal, atau nonaktif: 404; terisi mbma: site mbma', async () => {
    cookie = {}
    for (const legacy of ['', 'xyz', 'tablet', 'tutup']) {
      envMock.LEGACY_TABLET_SITE = legacy
      for (const p of ['/api/tablet/state', '/api/map/layout']) expect((await go(p)).status, p).toBe(404)
      const page = await go('/tablet')
      expect([page.headers.get('x-middleware-next'), siteOf(page)]).toEqual(['1', null])
    }
    envMock.LEGACY_TABLET_SITE = 'mbma'
    const api = await go('/api/tablet/state')
    expect([rewriteOf(api), siteOf(api)]).toEqual(['http://x/api/tablet/state', 'mbma'])
    const map = await go('/api/map/site/site-meta.json')
    expect([rewriteOf(map), siteOf(map)]).toEqual(['http://x/api/map/site/site-meta.json', 'mbma'])
    expect((await go('/api/units')).status).toBe(404)
    expect(await landing('/tablet?a=1')).toEqual([307, 'http://x/mbma/tablet?a=1'])
  })
})

it('matcher: cuma file statis yang tidak lewat proxy', () => {
  const re = new RegExp(`^${config.matcher[0]}$`)
  for (const p of [
    '/_next/static/a.js',
    '/_next/image',
    '/map/site-meta.json',
    '/brand/a.svg',
    '/media/a.mp4',
  ])
    expect(re.test(p), p).toBe(false)
  for (const p of [
    '/',
    '/manifest.webmanifest',
    '/mbma/map/x',
    '/mbma/favicon.ico',
    '/api/map/layout',
    '/mapx',
  ])
    expect(re.test(p), p).toBe(true)
})
