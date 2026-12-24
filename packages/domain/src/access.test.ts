import {
  ACCESS_KEYS,
  type AccessKey,
  type AccessMap,
  type AccessRoleInput,
  accessMapFromSeed,
  ROLES,
} from '@fms/shared'
import { describe, expect, it } from 'vitest'
import {
  accessKeysOf,
  canAccess,
  canManageRoles,
  nextHomeKey,
  seesAllAlerts,
  validateAccessSave,
} from './access'

const MAP: AccessMap = accessMapFromSeed({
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
  admin_pusat: { home: 'live', keys: ACCESS_KEYS.filter((k) => k !== 'activity') },
  developer: { full_access: true, home: 'live' },
})

const PAGE: AccessKey[] = ACCESS_KEYS.filter((k) => k !== 'shifts')

const SAFETY_KEYS: AccessKey[] = ['live', 'alerts', 'cameras', 'chat', 'safety', 'playback', 'reports']

function sameAsMap(): AccessRoleInput[] {
  return ROLES.filter((r) => r !== 'developer').map((r) => ({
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
  it('admin, admin pusat, dan developer', () => {
    expect(seesAllAlerts('admin')).toBe(true)
    expect(seesAllAlerts('admin_pusat')).toBe(true)
    expect(seesAllAlerts('developer')).toBe(true)
    expect(seesAllAlerts('dispatcher')).toBe(false)
  })
})

describe('canManageRoles', () => {
  it('cuma admin pusat dan developer', () => {
    expect(ROLES.filter(canManageRoles)).toEqual(['admin_pusat', 'developer'])
  })
})
