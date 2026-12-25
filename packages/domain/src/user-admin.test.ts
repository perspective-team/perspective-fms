import { describe, expect, it } from 'vitest'
import { type UserAction, type UserActor, type UserTarget, userDenial } from './user-admin'

const adminWbn: UserActor = { id: 'a', globalRole: null, isDemo: false, adminSites: ['wbn'] }
const pusat: UserActor = { id: 'p', globalRole: 'central_admin', isDemo: false, adminSites: [] }
const dev: UserActor = { id: 'v', globalRole: 'developer', isDemo: false, adminSites: [] }
const at = (...siteIds: string[]) => siteIds.map((siteId) => ({ siteId, isActive: true }))
const owner: UserTarget = {
  id: 'o',
  globalRole: null,
  isDemo: false,
  mustChangePassword: false,
  grants: at('wbn', 'mbma'),
}
const local: UserTarget = { ...owner, grants: at('wbn') }
const demo: UserTarget = { ...local, isDemo: true }

const create = (siteIds: string[], globalRole: 'developer' | 'central_admin' | null = null): UserAction => ({
  kind: 'create',
  siteIds,
  globalRole,
})
const EVERY: UserAction[] = [
  { kind: 'grant', siteId: 'wbn' },
  { kind: 'status' },
  { kind: 'reset' },
  { kind: 'global_role', value: 'central_admin' },
]

describe('userDenial', () => {
  it('demo_actor: akun demo ditolak untuk semua aksi, apa pun aksesnya', () => {
    const actor = { ...adminWbn, isDemo: true }
    for (const a of EVERY) expect(userDenial(actor, owner, a)).toBe('demo_actor')
    expect(userDenial(actor, null, create(['wbn']))).toBe('demo_actor')
  })

  it('not_admin: tanpa role global dan tidak admin di site mana pun', () => {
    const actor = { ...adminWbn, adminSites: [] }
    for (const a of EVERY) expect(userDenial(actor, owner, a)).toBe('not_admin')
    expect(userDenial(actor, null, create(['wbn']))).toBe('not_admin')
  })

  it('not_visible: admin site, target atau site tujuan di luar site-nya', () => {
    const other = { ...owner, grants: at('mbma') }
    for (const a of EVERY) expect(userDenial(adminWbn, other, a)).toBe('not_visible')
    expect(userDenial(adminWbn, owner, { kind: 'grant', siteId: 'mbma' })).toBe('not_visible')
    expect(userDenial(adminWbn, null, create(['wbn', 'mbma']))).toBe('not_visible')
    // developer tanpa baris di site itu tidak ketahuan ada
    expect(userDenial(adminWbn, { ...other, globalRole: 'developer' }, { kind: 'reset' })).toBe('not_visible')
  })

  it('not_visible: akun yang tidak ada, sama untuk semua pelaku', () => {
    for (const actor of [adminWbn, pusat, dev])
      for (const a of EVERY) expect(userDenial(actor, null, a)).toBe('not_visible')
  })

  it('developer_only: role global oleh bukan developer', () => {
    expect(userDenial(pusat, owner, { kind: 'global_role', value: 'central_admin' })).toBe('developer_only')
    expect(userDenial(pusat, owner, { kind: 'global_role', value: null })).toBe('developer_only')
    expect(userDenial(adminWbn, owner, { kind: 'global_role', value: 'developer' })).toBe('developer_only')
    expect(userDenial(pusat, null, create([], 'central_admin'))).toBe('developer_only')
    expect(userDenial(adminWbn, null, create([], 'central_admin'))).toBe('developer_only')
    expect(userDenial(dev, null, create([], 'central_admin'))).toBeNull()
    expect(userDenial(dev, owner, { kind: 'global_role', value: 'central_admin' })).toBeNull()
  })

  it('self: tidak ada yang bisa mengubah akun sendiri', () => {
    const me = { ...owner, id: dev.id, globalRole: 'developer' } as const
    for (const a of EVERY) expect(userDenial(dev, me, a)).toBe('self')
    expect(userDenial(adminWbn, { ...local, id: 'a' }, { kind: 'grant', siteId: 'wbn' })).toBe('self')
  })

  it('target_global: akses site oleh siapa pun, aksi lain oleh bukan developer', () => {
    const target = { ...owner, id: 'd', globalRole: 'developer' } as const
    const central = { ...owner, id: 'q', globalRole: 'central_admin' } as const
    expect(userDenial(pusat, target, { kind: 'reset' })).toBe('target_global')
    expect(userDenial(pusat, central, { kind: 'status' })).toBe('target_global')
    for (const actor of [pusat, dev])
      expect(userDenial(actor, central, { kind: 'grant', siteId: 'wbn' })).toBe('target_global')
    // admin site: daftarnya menyembunyikan akun ini, jadi panggilan langsung pun tidak membocorkannya
    for (const a of EVERY) expect(userDenial(adminWbn, central, a)).toBe('not_visible')
    expect(userDenial(dev, target, { kind: 'status' })).toBeNull()
    expect(userDenial(dev, central, { kind: 'reset' })).toBeNull()
  })

  it('other_site: admin site, status atau reset akun yang juga punya baris di site lain', () => {
    expect(userDenial(adminWbn, owner, { kind: 'reset' })).toBe('other_site')
    expect(userDenial(adminWbn, owner, { kind: 'status' })).toBe('other_site')
    expect(userDenial(adminWbn, owner, { kind: 'grant', siteId: 'wbn' })).toBeNull()
    expect(userDenial(adminWbn, local, { kind: 'reset' })).toBeNull()
    expect(userDenial({ ...adminWbn, adminSites: ['wbn', 'mbma'] }, owner, { kind: 'reset' })).toBeNull()
  })

  it('target_demo: reset dan role global untuk akun demo', () => {
    expect(userDenial(pusat, demo, { kind: 'reset' })).toBe('target_demo')
    expect(userDenial(dev, demo, { kind: 'global_role', value: 'developer' })).toBe('target_demo')
    expect(userDenial(pusat, demo, { kind: 'status' })).toBeNull()
    expect(userDenial(adminWbn, demo, { kind: 'grant', siteId: 'wbn' })).toBeNull()
  })

  it('password_pending: password sementara belum diganti, akses yang bertambah ditolak untuk semua pelaku', () => {
    const fresh = { ...local, mustChangePassword: true }
    const off = { ...fresh, grants: [...at('wbn'), { siteId: 'mbma', isActive: false }] }
    const grant = (siteId: string, isActive?: boolean): UserAction => ({ kind: 'grant', siteId, isActive })
    for (const actor of [pusat, dev, { ...adminWbn, adminSites: ['wbn', 'mbma'] }]) {
      // site baru: juga kalau isActive tidak dikirim, karena akses baru langsung aktif
      expect(userDenial(actor, fresh, grant('mbma', true))).toBe('password_pending')
      expect(userDenial(actor, fresh, grant('mbma'))).toBe('password_pending')
      expect(userDenial(actor, off, grant('mbma', true))).toBe('password_pending')
      // ganti role dan mencabut akses tetap boleh
      expect(userDenial(actor, off, grant('mbma'))).toBeNull()
      expect(userDenial(actor, off, grant('wbn', true))).toBeNull()
      expect(userDenial(actor, off, grant('wbn', false))).toBeNull()
      // satu-satunya site-nya sendiri: tidak ada site lain yang adminnya tahu password-nya
      const alone = { ...fresh, grants: [{ siteId: 'wbn', isActive: false }] }
      expect(userDenial(actor, alone, grant('wbn', true))).toBeNull()
      expect(userDenial(actor, local, grant('mbma', true))).toBeNull()
    }
    expect(userDenial(dev, fresh, { kind: 'global_role', value: 'central_admin' })).toBe('password_pending')
    expect(userDenial(dev, fresh, { kind: 'global_role', value: null })).toBeNull()
    // turun dari developer mengurangi akses, naik ke developer menambah
    const global = (globalRole: 'developer' | 'central_admin') => ({ ...fresh, globalRole })
    expect(userDenial(dev, global('developer'), { kind: 'global_role', value: 'central_admin' })).toBeNull()
    expect(userDenial(dev, global('central_admin'), { kind: 'global_role', value: 'developer' })).toBe(
      'password_pending',
    )
    for (const kind of ['status', 'reset'] as const) expect(userDenial(pusat, fresh, { kind })).toBeNull()
  })

  it('admin pusat mengatur akun biasa di semua site tanpa developer', () => {
    expect(userDenial(pusat, owner, { kind: 'reset' })).toBeNull()
    expect(userDenial(pusat, owner, { kind: 'status' })).toBeNull()
    expect(userDenial(pusat, owner, { kind: 'grant', siteId: 'mbma' })).toBeNull()
    expect(userDenial(pusat, null, create(['wbn', 'mbma']))).toBeNull()
  })
})
