// Input cuaca dispatcher: POST /api/weather butuh hak akses Dispatch, kondisi divalidasi, lalu jalur
// evt:ops + cmd:sim yang sama dengan Demo Panel.
import { describe, expect, it, vi } from 'vitest'
import { ZodError } from 'zod'

vi.mock('server-only', () => ({}))
const requireAccess = vi.fn(async (..._keys: string[]) => ({ userId: 'u1', role: 'dispatcher' }))
vi.mock('../../auth/guard', () => ({ requireAccess: (...k: string[]) => requireAccess(...k) }))
const sendSim = vi.fn(async (_c: unknown) => {})
const publishOps = vi.fn(async (_e: unknown) => {})
vi.mock('../../ops', () => ({
  sendSim: (c: unknown) => sendSim(c),
  publishOps: (e: unknown) => publishOps(e),
}))
const AT = new Date('2026-11-20T06:00:00Z')
vi.mock('../units/units.controller', () => ({ siteNow: async () => AT }))
vi.mock('./weather.repository', () => ({ spans: async () => [] }))

const c = await import('./weather.controller')

const post = (body: unknown) =>
  new Request('http://x/api/weather', { method: 'POST', body: JSON.stringify(body) })

describe('weather controller', () => {
  it('hujan: cek hak akses Dispatch, kirim cmd:sim dan weather_changed', async () => {
    const res = await c.setController(post({ condition: 'hujan_lebat' }))
    expect(requireAccess).toHaveBeenLastCalledWith('dispatch')
    expect(sendSim).toHaveBeenLastCalledWith({ cmd: 'weather', condition: 'hujan_lebat' })
    expect(publishOps).toHaveBeenLastCalledWith({
      type: 'weather_changed',
      ts: AT.toISOString(),
      actor: 'u1',
      condition: 'hujan_lebat',
    })
    expect(await res.json()).toEqual({ data: { condition: 'hujan_lebat', since: AT.toISOString() } })
  })

  it('kondisi tidak dikenal ditolak sebelum dikirim', async () => {
    publishOps.mockClear()
    await expect(c.setController(post({ condition: 'badai' }))).rejects.toBeInstanceOf(ZodError)
    expect(publishOps).not.toHaveBeenCalled()
  })

  it('tanpa hak akses Dispatch: 403, tidak ada yang dikirim', async () => {
    publishOps.mockClear()
    requireAccess.mockRejectedValueOnce(Object.assign(new Error('forbidden'), { status: 403 }))
    await expect(c.setController(post({ condition: 'cerah' }))).rejects.toMatchObject({ status: 403 })
    expect(publishOps).not.toHaveBeenCalled()
  })

  it('GET: semua pengguna control room, tanpa catatan = cerah', async () => {
    const res = await c.stateController()
    expect(requireAccess).toHaveBeenLastCalledWith()
    const { data } = await res.json()
    expect(data).toMatchObject({ condition: 'cerah', since: null, rainS: 0, rains: [] })
  })
})
