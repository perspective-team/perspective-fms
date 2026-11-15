// currentUser: cookie cuma dipercaya untuk userId, role dan status aktif selalu dari DB (audit #2).
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({ cookies: async () => ({}) }))
let cookie: Record<string, unknown> = {}
vi.mock('iron-session', () => ({ getIronSession: async () => cookie }))
vi.mock('../env', () => ({ env: () => ({ SESSION_SECRET: 'x'.repeat(32), COOKIE_SECURE: false }) }))
const row = vi.fn()
vi.mock('../modules/auth/auth.repository', () => ({ findUserById: (id: string) => row(id) }))

const { currentUser } = await import('./session')

beforeEach(() => {
  row.mockReset()
})

describe('currentUser', () => {
  it('role dari DB, bukan dari cookie', async () => {
    cookie = { userId: 'dispatcher', role: 'developer', name: 'Palsu' }
    row.mockResolvedValue({ id: 'dispatcher', role: 'dispatcher', fullName: 'Rizky', isActive: true })
    expect(await currentUser()).toEqual({ userId: 'dispatcher', role: 'dispatcher', name: 'Rizky' })
  })

  it('user nonaktif atau tidak ada: null', async () => {
    cookie = { userId: 'safety', role: 'safety', name: 'Dewi' }
    row.mockResolvedValue({ id: 'safety', role: 'safety', fullName: 'Dewi', isActive: false })
    expect(await currentUser()).toBeNull()
    row.mockResolvedValue(null)
    expect(await currentUser()).toBeNull()
  })

  it('tanpa userId: tidak query DB', async () => {
    cookie = {}
    expect(await currentUser()).toBeNull()
    expect(row).not.toHaveBeenCalled()
  })
})
