// Semua route API dipanggil dengan sesi yang cuma berlaku di MBMA. Route baru ikut dites sendiri.
import { readFileSync } from 'node:fs'
import type { SiteRow } from '@fms/db'
import { accessMapFromSeed } from '@fms/shared'
import { masterFiles } from '@fms/shared/master'
import { sealData } from 'iron-session'
import { NextRequest } from 'next/server'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { passwordStamp } from '@/server/sites'
import { listApiRoutes } from '@/server/testing/api-routes'

vi.mock('server-only', () => ({}))
const SECRET = 'x'.repeat(32)
let sent = new Headers()
vi.mock('next/headers', () => ({
  headers: async () => sent,
  cookies: async () => ({
    get: (name: string) => {
      const value = new RegExp(`(?:^|; )${name}=([^;]*)`).exec(sent.get('cookie') ?? '')?.[1]
      return value === undefined ? undefined : { name, value }
    },
    set: () => {},
  }),
}))
vi.mock('@/server/env', () => ({
  env: () => ({
    SESSION_SECRET: SECRET,
    COOKIE_SECURE: false,
    LEGACY_TABLET_SITE: '',
    DEMO_PANEL_ENABLED: true,
    LOG_LEVEL: 'fatal',
  }),
}))
vi.mock('@/server/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))
vi.mock('@/server/shift-schedule', async (orig) => ({
  ...(await orig<object>()),
  syncShiftSchedule: async () => {},
}))
// data site tidak boleh tersentuh: handler yang lolos sampai ke sini menjawab 500, jadi tesnya gagal
const touched = vi.fn((): never => {
  throw new Error('data site terbaca sebelum akses dicek')
})
vi.mock('@/server/db', () => ({ db: touched }))
vi.mock('@/server/redis', () => ({ redis: touched, coreRedis: () => ({ status: 'end' }) }))
vi.mock('@/server/core-db', () => ({ core: () => null }))
const site = (id: string, redisDb: number): SiteRow => ({
  id,
  name: id.toUpperCase(),
  redisDb,
  sort: redisDb,
  isActive: true,
})
let role = 'dispatcher'
const seed = accessMapFromSeed(masterFiles.users().role_access)
vi.mock('@fms/db', async (orig) => ({
  ...(await orig<object>()),
  listSites: async () => [site('mbma', 2), site('wbn', 3)],
  findAccount: async (_: unknown, id: string) => ({
    id,
    fullName: 'Uji',
    isActive: true,
    mustChangePassword: id === 'wajib',
    passwordHash: 'x',
  }),
  listGrants: async () => [{ siteId: 'mbma', roleId: role, baseRole: role, isActive: true }],
  // owner dengan menu bawaan + Pengaturan yang diberikan lewat Hak akses
  loadAccessMap: async () => ({ owner: { ...seed.owner, keys: [...seed.owner.keys, 'settings'] } }),
  loadRoles: async () => [],
}))
// dua GET yang boleh sampai ke service: menu bawaan owner, dan menu yang diberikan
vi.mock('@/server/modules/operators/operators.service', () => ({ list: async () => [] }))
vi.mock('@/server/modules/settings/settings.service', () => ({ get: async () => ({}) }))

const { proxy } = await import('@/proxy')

/** Global dan boleh dibuka tanpa akun yang siap pakai: sisanya masuk GLOBAL_PRIVATE. */
const GLOBAL_OPEN = [
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/me',
  '/api/auth/password',
  '/api/brand/[file]',
  '/api/health',
]
/** Layar masuk tablet belum punya identitas: isinya bisa dibaca siapa pun yang tahu alamat site-nya. */
const TABLET_BEFORE_LOGIN = [
  '/api/tablet/login',
  '/api/tablet/logout',
  '/api/tablet/operators/[id]/photo',
  '/api/tablet/roster',
  '/api/tablet/units',
]
const SAMPLE: Record<string, string> = {
  id: '1',
  action: 'ack',
  code: 'D01',
  decision: 'approve',
  file: 'site-meta.json',
  n: '1',
  siteId: 'mbma',
  type: 'p2h',
  unitId: 'DT-101',
  x: '0',
  y: '0',
  z: '1',
}

const routes = listApiRoutes()
const cases = (skip: string[]) =>
  routes.filter((r) => !skip.includes(r.path)).flatMap((r) => r.methods.map((m) => [m, r.path] as const))
/** Route global lain, dari isi filenya: route baru ikut dites sendiri. */
const globalPrivate = routes
  .filter((r) => !GLOBAL_OPEN.includes(r.path) && readFileSync(r.file, 'utf8').includes('handleGlobal('))
  .map((r) => r.path)
const GLOBAL_PRIVATE = cases(routes.map((r) => r.path).filter((p) => !globalPrivate.includes(p)))
const GLOBAL = [...GLOBAL_OPEN, ...globalPrivate]
const guarded = cases([...GLOBAL, ...TABLET_BEFORE_LOGIN])

// aksi yang tidak dikenal dijawab 404 sebelum akses dicek, jadi contohnya harus aksi yang benar-benar ada
const sampleOf = (path: string, k: string) =>
  k === 'action' && path.startsWith('/api/fleets/') ? 'activate' : SAMPLE[k]
const paramsOf = (path: string) =>
  Object.fromEntries(
    [...path.matchAll(/\[(\w+)\]/g)].map(([, k = '']) => {
      const value = sampleOf(path, k)
      if (!value) throw new Error(`Tambahkan contoh [${k}] di SAMPLE`)
      return [k, value]
    }),
  )
const fill = (path: string) => path.replace(/\[(\w+)\]/g, (_, k: string) => sampleOf(path, k) ?? '')

let cookie = ''
let mustChange = ''
beforeAll(async () => {
  const seal = (data: object) => sealData(data, { password: SECRET })
  const pw = passwordStamp('x')
  const tablet = { siteId: 'mbma', unitId: 'DT-101', operatorId: 'OPR-1001', sessionId: 12 }
  cookie = `fms_session=${await seal({ userId: 'dispatcher1', pw })}; fms_tablet=${await seal(tablet)}`
  mustChange = `fms_session=${await seal({ userId: 'wajib', pw })}`
})

async function direct(method: string, path: string, siteId: string | null, as = cookie): Promise<Response> {
  sent = new Headers({ cookie: as })
  if (siteId !== null) sent.set('x-fms-site', siteId)
  const file = routes.find((r) => r.path === path)?.file ?? ''
  const handler = (await import(/* @vite-ignore */ file))[method]
  const req = new NextRequest(`http://x${fill(path)}`, { method, headers: sent })
  return handler(req, { params: Promise.resolve(paramsOf(path)) })
}

async function viaProxy(method: string, path: string, siteId: string, as = cookie): Promise<Response> {
  const res = await proxy(
    new NextRequest(`http://x/${siteId}${fill(path)}`, { method, headers: { cookie: as } }),
  )
  if (!res.headers.has('x-middleware-rewrite')) return res
  return direct(method, path, res.headers.get('x-middleware-request-x-fms-site'), as)
}

it('daftar route terbaca', () => {
  expect(routes.length).toBeGreaterThan(130)
  expect(routes.filter((r) => r.methods.length === 0)).toEqual([])
})

it('daftar pengecualian tidak memuat route yang sudah hilang', () => {
  const paths = routes.map((r) => r.path)
  expect([...GLOBAL, ...TABLET_BEFORE_LOGIN].filter((p) => !paths.includes(p))).toEqual([])
})

it('sesi tesnya sah: di MBMA file peta terbuka', async () => {
  expect((await viaProxy('GET', '/api/map/site/[file]', 'mbma')).status).toBe(200)
})

describe('sesi MBMA di site WBN', () => {
  // persis: sesi control room yang rusak menjawab 401, jadi tidak boleh ikut dianggap lulus
  const expected = (path: string) => (path.startsWith('/api/tablet/') ? 401 : 404)
  it.each(guarded)('%s %s lewat proxy', async (method, path) => {
    const res = await viaProxy(method, path, 'wbn')
    expect(res.status).toBe(expected(path))
    // isinya juga sama dengan site yang tidak ada, supaya nama site lain tidak bisa ditebak
    if (res.status === 404) expect(await res.text()).toBe(await (await viaProxy(method, path, 'xyz')).text())
  })
  it.each(guarded)('%s %s langsung ke handler', async (method, path) => {
    expect((await direct(method, path, 'wbn')).status).toBe(expected(path))
    expect(touched).not.toHaveBeenCalled()
  })
})

it('peta tanpa akses menjawab persis seperti site yang tidak ada, juga dalam Bahasa Inggris', async () => {
  for (const as of [`${cookie}; fms_lang=en`, 'fms_lang=en', `${mustChange}; fms_lang=en`]) {
    const res = await viaProxy('GET', '/api/map/tiles/[id]/[z]/[x]/[y]', 'wbn', as)
    const none = await viaProxy('GET', '/api/map/tiles/[id]/[z]/[x]/[y]', 'xyz', as)
    expect([res.status, await res.json()]).toEqual([none.status, await none.json()])
  }
})

describe('route global selain yang terbuka', () => {
  it('daftarnya tidak kosong', () => expect(GLOBAL_PRIVATE.length).toBeGreaterThan(0))

  it.each(GLOBAL_PRIVATE)('%s %s: tanpa sesi 401, wajib ganti password 403', async (method, path) => {
    expect((await direct(method, path, null, '')).status).toBe(401)
    const res = await direct(method, path, null, mustChange)
    expect([res.status, (await res.json()).error.code]).toEqual([403, 'PASSWORD_CHANGE_REQUIRED'])
  })

  it('me: wajib ganti password tetap 200 dan menyebutkannya', async () => {
    const res = await direct('GET', '/api/auth/me', null, mustChange)
    expect((await res.json()).data).toMatchObject({ mustChangePassword: true, sites: [] })
  })
})

describe('wajib ganti password: tidak ada data site yang terbuka', () => {
  const site = guarded.filter(([, p]) => !p.startsWith('/api/tablet/'))
  it.each(site)('%s %s', async (method, path) => {
    // file peta punya cek sendiri (dua jenis cookie): tanpa akses = site yang tidak ada
    const expected = path.startsWith('/api/map/') ? 404 : 403
    expect((await viaProxy(method, path, 'mbma', mustChange)).status).toBe(expected)
    expect((await direct(method, path, 'mbma', mustChange)).status).toBe(expected)
    expect(touched).not.toHaveBeenCalled()
  })
})

describe('owner cuma melihat', () => {
  beforeAll(() => {
    role = 'owner'
    return () => {
      role = 'dispatcher'
    }
  })
  // tablet punya sesi sendiri, dan logout harus tetap bisa. Route global tidak ada di alamat site (404), owner
  // ditolak di sana oleh aturannya sendiri (users.service.test.ts)
  const writes = cases(globalPrivate).filter(([m, p]) => m !== 'GET' && !/^\/api\/(?:tablet|auth)\//.test(p))

  it.each(writes)('%s %s ditolak 403', async (method, path) => {
    const res = await viaProxy(method, path, 'mbma')
    expect(res.status).toBe(403)
    expect((await res.json()).error.message).toMatch(/^Role Owner hanya bisa melihat/)
    expect(touched).not.toHaveBeenCalled()
  })

  it('GET untuk menu yang dicentang tetap 200, menu lain 403', async () => {
    expect((await viaProxy('GET', '/api/operators', 'mbma')).status).toBe(200)
    expect((await viaProxy('GET', '/api/conversations', 'mbma')).status).toBe(403)
  })

  it('diberi menu Pengaturan lewat Hak akses: GET 200, PUT 403', async () => {
    expect((await viaProxy('GET', '/api/settings', 'mbma')).status).toBe(200)
    expect((await viaProxy('PUT', '/api/settings', 'mbma')).status).toBe(403)
  })
})

it('route tanpa handle() atau handleGlobal() cuma GET', () => {
  // method request dicatat di sana: di luar itu penjaga owner tidak tahu request-nya menulis
  const bare = routes.flatMap((r) => {
    const code = readFileSync(r.file, 'utf8')
    return r.methods
      .filter((m) => !new RegExp(`^export const ${m} = handle(?:Global)?\\(`, 'm').test(code))
      .map((m) => `${m} ${r.path}`)
  })
  expect(bare).toEqual(['GET /api/health', 'GET /api/map/tiles/[id]/[z]/[x]/[y]'])
})

describe('tanpa site yang sah langsung ke handler: 404 yang sama', () => {
  it.each(cases(GLOBAL))('%s %s', async (method, path) => {
    for (const id of [null, '', 'xyz']) {
      const res = await direct(method, path, id)
      expect([res.status, (await res.json()).error.code]).toEqual([404, 'NOT_FOUND'])
    }
  })
})
