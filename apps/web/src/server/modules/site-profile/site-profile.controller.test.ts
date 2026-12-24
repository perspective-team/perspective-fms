// Profil site cuma untuk role developer: admin (akses menu penuh) pun ditolak sebelum service jalan.
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../site-map/basemap.controller', () => ({ hasSession: async () => true }))
vi.mock('server-only', () => ({}))
const user = { userId: 'u1', role: 'admin', name: 'U' }
vi.mock('../../auth/session', () => ({ requireUser: async () => user }))
const status = vi.fn(async () => ({ active: 'bka', profiles: [], job: null }))
const requestSwitch = vi.fn(async (..._a: unknown[]) => ({ active: 'bka', profiles: [], job: null }))
vi.mock('./site-profile.service', () => ({
  status: () => status(),
  requestSwitch: (...a: unknown[]) => requestSwitch(...a),
}))

const c = await import('./site-profile.controller')
const post = (body: unknown) =>
  new Request('http://x/api/settings/site-profile', { method: 'POST', body: JSON.stringify(body) })

describe('site profile controller', () => {
  beforeEach(() => {
    status.mockClear()
    requestSwitch.mockClear()
  })

  it.each(['admin', 'dispatcher', 'manager'])('role %s ditolak 403 (GET dan POST)', async (role) => {
    user.role = role
    await expect(c.getController()).rejects.toMatchObject({ status: 403 })
    await expect(c.switchController(post({ profile: 'wbn' }))).rejects.toMatchObject({ status: 403 })
    expect(status).not.toHaveBeenCalled()
    expect(requestSwitch).not.toHaveBeenCalled()
  })

  it('developer: status dan minta ganti profil (202), profil tidak dikenal ditolak', async () => {
    user.role = 'developer'
    expect((await c.getController()).status).toBe(200)
    const res = await c.switchController(post({ profile: 'wbn' }))
    expect(res.status).toBe(202)
    expect(requestSwitch).toHaveBeenCalledWith('wbn', 'u1')
    await expect(c.switchController(post({ profile: 'xyz' }))).rejects.toThrow()
  })
})
