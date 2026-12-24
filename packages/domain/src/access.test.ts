import {
  ACCESS_KEYS,
  type AccessKey,
  type AccessMap,
  type AccessRoleInput,
  accessMapFromSeed,
  BUILTIN_ROLES,
} from '@fms/shared'
import { describe, expect, it } from 'vitest'
import {
  accessKeysOf,
  canAccess,
  canManageRoles,
  isReadOnlyRole,
  nextHomeKey,
  seesAllAlerts,
  validateAccessSave,
} from './access'

const MAP = accessMapFromSeed({
  dispatcher: {
    home: 'live',
    keys: [
      'live',
      'overview',
      'alerts',
      'cameras',
      'dispatch',
      'chat',
      'geofences',
      'maintenance',
      'production',
      'fuel',
      'safety',
      'playback',
      'reports',
      'master',
    ],
  },
  safety: { home: 'live', keys: ['live', 'alerts', 'cameras', 'chat', 'safety', 'playback', 'reports'] },
  manager: {
    home: 'overview',
    keys: ['live', 'overview', 'maintenance', 'production', 'fuel', 'safety', 'reports', 'master'],
  },
  maintenance: { home: 'maintenance', keys: ['live', 'alerts', 'maintenance', 'fuel', 'reports', 'master'] },
  admin: { home: 'live', keys: ACCESS_KEYS.filter((k) => k !== 'activity') },
  central_admin: { home: 'live', keys: ACCESS_KEYS.filter((k) => k !== 'activity') },
  developer: { full_access: true, home: 'live' },
  owner: { home: 'overview', keys: ['live', 'overview', 'alerts'] },
})

const PAGE: AccessKey[] = ACCESS_KEYS.filter((k) => k !== 'shifts')

const SAFETY_KEYS: AccessKey[] = ['live', 'alerts', 'cameras', 'chat', 'safety', 'playback', 'reports']

function sameAsMap(): AccessRoleInput[] {
  return BUILTIN_ROLES.filter((r) => r !== 'developer').map((r) => ({
    id: r,
    keys: MAP[r].keys,
    homeKey: MAP[r].homeKey,
  }))
}

describe('canAccess', () => {
  it('developer boleh semua kunci', () => {
    for (const k of ACCESS_KEYS) expect(canAccess(MAP, 'developer', k)).toBe(true)
  })

  it('safety sesuai daftar', () => {
    expect(canAccess(MAP, 'safety', 'safety')).toBe(true)
    expect(canAccess(MAP, 'safety', 'fuel')).toBe(false)
  })

  it('admin boleh Hak akses dan Jam shift', () => {
    expect(canAccess(MAP, 'admin', 'access')).toBe(true)
    expect(canAccess(MAP, 'admin', 'shifts')).toBe(true)
  })

  it('kunci terkunci ke admin + developer tetap ditolak untuk role lain walau tercantum', () => {
    const fake: AccessMap = { ...MAP, safety: { ...MAP.safety, keys: [...MAP.safety.keys, 'access'] } }
    expect(canAccess(fake, 'safety', 'access')).toBe(false)
  })

  it('Log aktivitas cuma developer, admin ditolak walau kuncinya tercantum', () => {
    const fake: AccessMap = { ...MAP, admin: { ...MAP.admin, keys: [...MAP.admin.keys, 'activity'] } }
    expect(canAccess(fake, 'admin', 'activity')).toBe(false)
    expect(canAccess(MAP, 'developer', 'activity')).toBe(true)
  })
})

describe('role buatan sendiri', () => {
  const C = {
    ...MAP,
    c_1: { fullAccess: false, homeKey: 'live', keys: ['live', 'access', 'activity'] },
    c_2: { fullAccess: true, homeKey: 'live', keys: [] },
  } satisfies AccessMap

  it('menu terkunci tetap ditolak walau tertulis di database', () => {
    expect(canAccess(C, 'c_1', 'live')).toBe(true)
    expect(accessKeysOf(C, 'c_1')).toEqual(['live'])
    for (const role of ['c_1', 'c_2']) {
      expect(canAccess(C, role, 'access'), role).toBe(false)
      expect(canAccess(C, role, 'activity'), role).toBe(false)
    }
  })

  it('role yang tidak ada di map tidak punya akses', () => {
    expect(accessKeysOf(C, 'c_x')).toEqual([])
    expect(canAccess(C, 'c_x', 'live')).toBe(false)
  })

  it('simpan role yang tidak ada ditolak, juga nama bawaan objek', () => {
    for (const id of ['c_x', 'constructor'])
      expect(validateAccessSave(C, [{ id, keys: ['live'], homeKey: 'live' }], PAGE)).toEqual({
        ok: false,
        issues: [{ roleId: id, code: 'unknown_role' }],
      })
  })

  it('perubahan urut input', () => {
    const r = validateAccessSave(
      C,
      [
        { id: 'c_1', keys: ['live', 'fuel'], homeKey: 'live' },
        { id: 'safety', keys: ['live'], homeKey: 'live' },
      ],
      PAGE,
    )
    expect(r.ok && r.changes.map((c) => c.roleId)).toEqual(['c_1', 'safety'])
    expect(r.ok && r.changes[0]).toMatchObject({ added: ['fuel'], removed: ['access', 'activity'] })
  })
})

describe('accessKeysOf', () => {
  it('urut katalog', () => {
    expect(accessKeysOf(MAP, 'safety')).toEqual(SAFETY_KEYS)
    expect(accessKeysOf(MAP, 'developer')).toEqual([...ACCESS_KEYS])
  })
})

describe('nextHomeKey', () => {
  it('pertahankan halaman awal yang masih dicentang', () => {
    expect(nextHomeKey(['alerts', 'live'], 'live', PAGE)).toBe('live')
  })
  it('pindah ke kunci pertama urut katalog', () => {
    expect(nextHomeKey(['safety', 'alerts'], 'live', PAGE)).toBe('alerts')
  })
  it('tanpa halaman: null', () => {
    expect(nextHomeKey(['shifts'], 'live', PAGE)).toBeNull()
  })
})

describe('validateAccessSave', () => {
  it('safety tambah BBM: ok dengan perubahan', () => {
    const r = validateAccessSave(
      MAP,
      [{ id: 'safety', keys: [...SAFETY_KEYS, 'fuel'], homeKey: 'live' }],
      PAGE,
    )
    expect(r).toEqual({
      ok: true,
      changes: [{ roleId: 'safety', added: ['fuel'], removed: [], homeFrom: 'live', homeTo: 'live' }],
    })
  })

  it('tanpa menu: satu issue no_menu', () => {
    const r = validateAccessSave(MAP, [{ id: 'safety', keys: [], homeKey: 'live' }], PAGE)
    expect(r).toEqual({ ok: false, issues: [{ roleId: 'safety', code: 'no_menu' }] })
  })

  it('cuma kunci tanpa halaman: no_menu', () => {
    const r = validateAccessSave(MAP, [{ id: 'safety', keys: ['shifts'], homeKey: 'shifts' }], PAGE)
    expect(r).toEqual({ ok: false, issues: [{ roleId: 'safety', code: 'no_menu' }] })
  })

  it('halaman awal tidak dicentang', () => {
    const r = validateAccessSave(MAP, [{ id: 'safety', keys: ['live', 'fuel'], homeKey: 'cameras' }], PAGE)
    expect(r).toEqual({ ok: false, issues: [{ roleId: 'safety', code: 'home_not_checked' }] })
  })

  it('kunci terkunci', () => {
    const r = validateAccessSave(
      MAP,
      [{ id: 'safety', keys: [...SAFETY_KEYS, 'access'], homeKey: 'live' }],
      PAGE,
    )
    expect(r).toEqual({ ok: false, issues: [{ roleId: 'safety', code: 'locked_key', key: 'access' }] })
  })

  it('role full access tidak bisa diubah', () => {
    const r = validateAccessSave(MAP, [{ id: 'developer', keys: ['live'], homeKey: 'live' }], PAGE)
    expect(r).toEqual({ ok: false, issues: [{ roleId: 'developer', code: 'full_access_role' }] })
  })

  it('role dikirim dua kali', () => {
    const r = validateAccessSave(
      MAP,
      [
        { id: 'safety', keys: SAFETY_KEYS, homeKey: 'live' },
        { id: 'safety', keys: SAFETY_KEYS, homeKey: 'live' },
      ],
      PAGE,
    )
    expect(r).toEqual({ ok: false, issues: [{ roleId: 'safety', code: 'duplicate_role' }] })
  })

  it('input sama dengan map: ok tanpa perubahan', () => {
    expect(validateAccessSave(MAP, sameAsMap(), PAGE)).toEqual({ ok: true, changes: [] })
  })
})

describe('seesAllAlerts', () => {
  it('admin, admin pusat, developer, dan owner', () => {
    expect(seesAllAlerts('admin')).toBe(true)
    expect(seesAllAlerts('central_admin')).toBe(true)
    expect(seesAllAlerts('developer')).toBe(true)
    expect(seesAllAlerts('owner')).toBe(true)
    expect(seesAllAlerts('dispatcher')).toBe(false)
  })
})

describe('isReadOnlyRole', () => {
  it('cuma owner', () => {
    expect(BUILTIN_ROLES.filter(isReadOnlyRole)).toEqual(['owner'])
    expect(isReadOnlyRole('c_1')).toBe(false)
  })
})

describe('canManageRoles', () => {
  it('cuma admin pusat dan developer', () => {
    expect(BUILTIN_ROLES.filter(canManageRoles)).toEqual(['central_admin', 'developer'])
  })
})
