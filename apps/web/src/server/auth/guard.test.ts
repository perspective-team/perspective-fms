import { expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
let role = 'developer'
vi.mock('./session', () => ({ requireUser: async () => ({ userId: 'u1', role, name: 'Tes' }) }))
vi.mock('./access', () => ({ getRoleAccess: async () => ({}) }))

const { requireDeveloper } = await import('./guard')

it('requireDeveloper: cuma developer, admin pusat pun 403', async () => {
  expect((await requireDeveloper()).userId).toBe('u1')
  for (role of ['central_admin', 'admin', 'c_1']) {
    await expect(requireDeveloper()).rejects.toMatchObject({ status: 403 })
  }
})
