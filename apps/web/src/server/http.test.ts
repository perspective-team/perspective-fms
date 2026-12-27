import { currentLocale } from '@fms/domain'
import { beforeEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type { SiteCtx } from './site-context'
import { setTestSite } from './test-site'

vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => ({ value: 'en' }) }),
}))
const error = vi.fn()
vi.mock('./logger', () => ({ logger: { warn: vi.fn(), info: vi.fn(), error } }))
const syncShiftSchedule = vi.fn(async () => {})
vi.mock('./shift-schedule', () => ({ syncShiftSchedule }))
const WBN: SiteCtx = { id: 'wbn', name: 'WBN', redisDb: 1 }
const requestSite = vi.fn(async () => WBN)
vi.mock('./site-context', async (orig) => ({ ...(await orig<object>()), requestSite }))

const { AppError, handle, handleGlobal } = await import('./http')
const { currentSite, SiteNotFoundError } = await import('./site-context')

beforeEach(() => {
  setTestSite(null)
  vi.clearAllMocks()
})

it('handle: site gagal dimuat jadi respon JSON 500, bukan crash', async () => {
  requestSite.mockRejectedValueOnce(new Error('site tidak ada'))
  const fn = vi.fn()
  const res = await handle(fn)()
  expect(res.status).toBe(500)
  expect(await res.json()).toMatchObject({ error: { code: 'INTERNAL' } })
  expect(fn).not.toHaveBeenCalled()
  expect(syncShiftSchedule).not.toHaveBeenCalled()
  expect(error).toHaveBeenCalled()
})

it('handle: handler dan sinkron jadwal berjalan di dalam konteks site', async () => {
  let synced = ''
  syncShiftSchedule.mockImplementationOnce(async () => {
    synced = currentSite().id
  })
  const res = await handle(async () => new Response(currentSite().id))()
  expect(await res.text()).toBe('wbn')
  expect(synced).toBe('wbn')
})

it('handle: error handler tetap dibuat dalam bahasa request', async () => {
  let locale = ''
  const res = await handle(async () => {
    locale = currentLocale()
    throw new AppError(409, 'X', 'x')
  })()
  expect(res.status).toBe(409)
  expect(locale).toBe('en')
})

it('handle: site tidak dikenal jadi 404 JSON, bukan 500', async () => {
  requestSite.mockRejectedValueOnce(new SiteNotFoundError('xyz'))
  const res = await handle(vi.fn())()
  expect(res.status).toBe(404)
  expect(await res.json()).toMatchObject({ error: { code: 'NOT_FOUND' } })
  expect(error).not.toHaveBeenCalled()
})

it('handleGlobal: tanpa site dan tanpa jadwal shift, error tetap JSON', async () => {
  const res = await handleGlobal(async () => {
    throw new AppError(409, 'X', 'x')
  })()
  expect(res.status).toBe(409)
  expect(requestSite).not.toHaveBeenCalled()
  expect(syncShiftSchedule).not.toHaveBeenCalled()
})

it('pesan validasi yang sudah bertitik tidak jadi bertitik dua', async () => {
  const res = await handleGlobal(async () => {
    z.object({ n: z.array(z.string()).max(0, 'Satu fleet maksimal 60 hauler.') }).parse({ n: ['a'] })
    return new Response()
  })()
  const { error: e } = (await res.json()) as { error: { message: string } }
  expect(e.message).toMatch(/[^.]\.$/)
})
