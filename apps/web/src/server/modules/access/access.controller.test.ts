// Role berlaku di semua site: admin site boleh melihat Hak akses, tapi cuma admin pusat dan developer yang menyimpan.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toErrorResponse } from '@/server/http'

vi.mock('server-only', () => ({}))
let role = 'admin'
const requireAccess = vi.fn(async (..._keys: string[]) => ({ userId: 'u1', role, name: 'Tes' }))
vi.mock('../../auth/guard', () => ({ requireAccess: (...k: string[]) => requireAccess(...k) }))
const service = {
  get: vi.fn(async (canEdit: boolean) => ({ version: 1, canEdit })),
  save: vi.fn(async (..._args: unknown[]) => ({ version: 2 })),
  createRole: vi.fn(async (..._args: unknown[]) => ({ version: 2 })),
  updateRole: vi.fn(async (..._args: unknown[]) => ({ version: 2 })),
  deleteRole: vi.fn(async (..._args: unknown[]) => ({ version: 2 })),
  history: async () => [],
}
vi.mock('./access.service', () => service)

const c = await import('./access.controller')

const req = (body: unknown) =>
  new Request('http://x/api/access', { method: 'POST', body: JSON.stringify(body) })
const NEW_ROLE = { name: '  Pengawas   lapangan ', baseRole: 'safety', keys: ['live'], homeKey: 'live' }
const put = () =>
  c.saveController(req({ version: 1, roles: [{ id: 'safety', keys: ['live'], homeKey: 'live' }] }))
const create = (over: object = {}) => c.createRoleController(req({ ...NEW_ROLE, ...over }))
const update = (over: object = {}) =>
  c.updateRoleController(req({ version: 3, name: 'Baru', baseRole: 'manager', ...over }), 'c_1')
const remove = () => c.deleteRoleController('c_1')

beforeEach(() => {
  vi.clearAllMocks()
})

describe('access controller', () => {
  it.each(['admin', 'dispatcher'])('%s: PUT, POST, PATCH, DELETE 403, service tidak dipanggil', async (r) => {
    role = r
    for (const call of [put, create, update, remove]) {
      await expect(call()).rejects.toMatchObject({
        status: 403,
        code: 'FORBIDDEN',
        message:
          'Hanya Admin pusat dan Developer yang bisa mengubah menu per role, karena berlaku di semua site.',
      })
    }
    for (const fn of [service.save, service.createRole, service.updateRole, service.deleteRole]) {
      expect(fn).not.toHaveBeenCalled()
    }
  })

  it.each([
    ['admin', false],
    ['central_admin', true],
    ['developer', true],
  ])('%s: GET 200 dengan canEdit %s, riwayat 200', async (r, canEdit) => {
    role = r
    const res = await c.getController()
    expect(res.status).toBe(200)
    expect((await res.json()).data.canEdit).toBe(canEdit)
    expect((await c.historyController()).status).toBe(200)
  })

  it.each(['central_admin', 'developer'])('%s: simpan, buat (201), ubah, hapus role', async (r) => {
    role = r
    expect((await put()).status).toBe(200)
    expect(requireAccess).toHaveBeenLastCalledWith('access')
    expect(service.save).toHaveBeenCalledWith(expect.objectContaining({ version: 1 }), 'u1')
    expect((await create()).status).toBe(201)
    expect(service.createRole).toHaveBeenCalledWith({ ...NEW_ROLE, name: 'Pengawas lapangan' }, 'u1')
    expect((await update()).status).toBe(200)
    expect(service.updateRole).toHaveBeenCalledWith(
      'c_1',
      { version: 3, name: 'Baru', baseRole: 'manager' },
      'u1',
    )
    expect((await remove()).status).toBe(200)
    expect(service.deleteRole).toHaveBeenCalledWith('c_1', 'u1')
  })

  it.each([
    { baseRole: 'admin' },
    { baseRole: 'central_admin' },
    { baseRole: 'developer' },
    { baseRole: 'owner' },
    { baseRole: 'c_1' },
    { name: '   ' },
    { name: 'x'.repeat(41) },
  ])('isian %j ditolak 400 saat membuat dan mengubah', async (over) => {
    role = 'developer'
    for (const call of [create, update]) {
      const err = await call(over).catch((e: unknown) => e)
      expect(toErrorResponse(err).status).toBe(400)
    }
    expect(service.createRole).not.toHaveBeenCalled()
    expect(service.updateRole).not.toHaveBeenCalled()
  })

  it('ubah role tanpa versi ditolak 400', async () => {
    role = 'developer'
    const err = await update({ version: undefined }).catch((e: unknown) => e)
    expect(toErrorResponse(err).status).toBe(400)
    expect(service.updateRole).not.toHaveBeenCalled()
  })
})
