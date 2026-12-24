// Role berlaku di semua site: admin site boleh melihat Hak akses, tapi cuma admin pusat dan developer yang menyimpan.
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
let role = 'admin'
const requireAccess = vi.fn(async (..._keys: string[]) => ({ userId: 'u1', role, name: 'Tes' }))
vi.mock('../../auth/guard', () => ({ requireAccess: (...k: string[]) => requireAccess(...k) }))
const save = vi.fn(async (..._args: unknown[]) => ({ version: 2 }))
vi.mock('./access.service', () => ({
  get: async () => ({ version: 1 }),
  save: (...a: unknown[]) => save(...a),
  history: async () => [],
}))

const c = await import('./access.controller')

const put = () =>
  c.saveController(
    new Request('http://x/api/access', {
      method: 'PUT',
      body: JSON.stringify({ version: 1, roles: [{ id: 'safety', keys: ['live'], homeKey: 'live' }] }),
    }),
  )

beforeEach(() => {
  save.mockClear()
  requireAccess.mockClear()
})

describe('access controller', () => {
  it('PUT oleh admin 403 dan service.save tidak dipanggil, GET tetap 200', async () => {
    role = 'admin'
    await expect(put()).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
      message:
        'Cuma Admin pusat dan Developer yang bisa mengubah menu per role, karena berlaku di semua site.',
    })
    expect(save).not.toHaveBeenCalled()
    expect((await c.getController()).status).toBe(200)
    expect((await c.historyController()).status).toBe(200)
  })

  it.each(['admin_pusat', 'developer'])('PUT oleh %s lolos', async (r) => {
    role = r
    expect((await put()).status).toBe(200)
    expect(requireAccess).toHaveBeenLastCalledWith('access')
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ version: 1 }), 'u1')
  })
})
