// Halaman dipanggil tanpa proxy dan tanpa layout: Next bisa melewati layout kalau klien mengaku sudah memilikinya.

import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { SiteRow } from '@fms/db'
import { sealData } from 'iron-session'
import { beforeEach, expect, it, vi } from 'vitest'
import { passwordStamp } from '@/server/sites'

vi.mock('server-only', () => ({}))
// kasus pertama memuat seluruh layout, di laptop yang sibuk bisa lewat 5 detik
vi.setConfig({ testTimeout: 30_000 })
const SECRET = 'x'.repeat(32)
let userId = ''
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-fms-site': 'wbn' }),
  cookies: async () => ({
    get: (name: string) => (name === 'fms_session' && userId ? { name, value: userId } : undefined),
    set: () => {},
  }),
}))
vi.mock('@/server/env', () => ({
  env: () => ({ SESSION_SECRET: SECRET, COOKIE_SECURE: false, DEMO_PANEL_ENABLED: true, LOG_LEVEL: 'fatal' }),
}))
const touched = vi.hoisted(() =>
  vi.fn((): never => {
    throw new Error('data site terbaca sebelum akses dicek')
  }),
)
vi.mock('@/server/db', () => ({ db: touched }))
vi.mock('@/server/redis', () => ({ redis: touched, coreRedis: () => ({ status: 'end' }) }))
vi.mock('@/server/core-db', () => ({ core: () => null }))
vi.mock('@fms/shared/config', async (orig) => ({ ...(await orig<object>()), loadSiteConfig: touched }))
vi.mock('@fms/shared/master', async (orig) => ({
  ...(await orig<object>()),
  siteFiles: new Proxy({}, { get: touched }),
}))
const site = (id: string, redisDb: number): SiteRow => ({
  id,
  name: id,
  redisDb,
  sort: redisDb,
  isActive: true,
})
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
  listGrants: async () => [{ siteId: 'mbma', roleId: 'dispatcher', baseRole: 'dispatcher', isActive: true }],
  loadAccessMap: async () => ({}),
}))

const DIR = fileURLToPath(new URL('.', import.meta.url))
const pages = readdirSync(DIR, { recursive: true, encoding: 'utf8' }).filter(
  (f) =>
    /(^|\/)(page|layout)\.tsx$/.test(f) && /(applyRequest|enter)Site\(/.test(readFileSync(DIR + f, 'utf8')),
)

async function open(file: string): Promise<unknown> {
  const { default: Page } = await import(/* @vite-ignore */ DIR + file)
  return Page({
    params: Promise.resolve({ id: 'DT-101' }),
    searchParams: Promise.resolve({}),
    children: null,
  })
}

beforeEach(() => {
  touched.mockClear()
})

it('daftar halaman terbaca', () => {
  expect(pages).toEqual(expect.arrayContaining(['layout.tsx', 'cameras/page.tsx', 'units/[id]/page.tsx']))
})

it.each(pages)('%s: akun MBMA di WBN dapat 404, data site tidak terbaca', async (file) => {
  userId = await sealData({ userId: 'dispatcher1', pw: passwordStamp('x') }, { password: SECRET })
  await expect(open(file)).rejects.toMatchObject({ digest: 'NEXT_HTTP_ERROR_FALLBACK;404' })
  expect(touched).not.toHaveBeenCalled()
})

it.each(pages)('%s: wajib ganti password ke /password', async (file) => {
  userId = await sealData({ userId: 'wajib', pw: passwordStamp('x') }, { password: SECRET })
  await expect(open(file)).rejects.toMatchObject({
    digest: expect.stringMatching(/^NEXT_REDIRECT;\w+;\/password;/),
  })
  expect(touched).not.toHaveBeenCalled()
})

it.each(pages)('%s: tanpa akun ke /login', async (file) => {
  userId = ''
  await expect(open(file)).rejects.toMatchObject({
    digest: expect.stringMatching(/^NEXT_REDIRECT;\w+;\/login;/),
  })
  expect(touched).not.toHaveBeenCalled()
})
