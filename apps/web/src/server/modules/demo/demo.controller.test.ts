// Endpoint demo yang mengubah keadaan (skenario, kecepatan, cuaca, reset) butuh hak akses Dispatch.
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('../../env', () => ({ env: () => ({ DEMO_PANEL_ENABLED: true }) }))
const requireAccess = vi.fn(async (..._keys: string[]) => ({ userId: 'u1', role: 'dispatcher' }))
vi.mock('../../auth/guard', () => ({ requireAccess: (...k: string[]) => requireAccess(...k) }))
vi.mock('../../auth/session', () => ({ requireUser: async () => ({ userId: 'u1', role: 'safety' }) }))
const reset = vi.fn(async () => ({ breakdowns: 0 }))
vi.mock('./demo.service', () => ({
  scenarios: () => [],
  reset: () => reset(),
  speed: async () => ({}),
  weather: async () => ({}),
  run: async () => ({}),
}))

const c = await import('./demo.controller')

describe('demo controller', () => {
  it('reset dan speed memeriksa hak akses Dispatch', async () => {
    await c.resetController()
    expect(requireAccess).toHaveBeenLastCalledWith('dispatch')
    await c.speedController(new Request('http://x', { method: 'POST', body: '{"speed":1}' }))
    expect(requireAccess).toHaveBeenLastCalledWith('dispatch')
  })

  it('tanpa hak akses: ditolak sebelum reset jalan', async () => {
    reset.mockClear()
    requireAccess.mockRejectedValueOnce(Object.assign(new Error('forbidden'), { status: 403 }))
    await expect(c.resetController()).rejects.toMatchObject({ status: 403 })
    expect(reset).not.toHaveBeenCalled()
  })
})
