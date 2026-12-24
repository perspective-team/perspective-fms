import { expect, it, vi } from 'vitest'
import { z } from 'zod'

vi.mock('server-only', () => ({}))
const cookies = vi.fn(async () => ({ get: () => ({ value: 'en' }) }))
vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies }))
vi.mock('@/server/logger', () => ({ logger: { error: vi.fn() } }))
vi.mock('@/server/shift-schedule', () => ({ syncShiftSchedule: async () => {} }))
vi.mock('@/server/site-context', async (orig) => ({
  ...(await orig<object>()),
  requestSite: async () => ({ id: 'bka', name: 'BKA', redisDb: 15 }),
  runWithSite: <T>(_: unknown, fn: () => T) => fn(),
}))
const tileController = vi.fn<() => Promise<Response>>()
vi.mock('@/server/modules/site-map/basemap.controller', () => ({ tileController }))

const { GET } = await import('./route')
const call = () =>
  GET(new Request('http://x/'), { params: Promise.resolve({ id: 'BM-0001', z: '1', x: '0', y: '0' }) })

it('error ikut bahasa request, bahasa tidak dibaca di jalur sukses', async () => {
  tileController.mockResolvedValueOnce(new Response(null, { status: 204 }))
  expect((await call()).status).toBe(204)
  expect(cookies).not.toHaveBeenCalled()
  tileController.mockImplementationOnce(async () => {
    z.string().parse(1)
    return new Response()
  })
  const res = await call()
  expect(res.status).toBe(400)
  expect((await res.json()).error.message).toMatch(/^The submitted data is not valid/)
  tileController.mockRejectedValueOnce(new Error('tile rusak'))
  const crash = await call()
  expect(crash.status).toBe(500)
  expect((await crash.json()).error.message).toMatch(/^Something went wrong on the server/)
})
