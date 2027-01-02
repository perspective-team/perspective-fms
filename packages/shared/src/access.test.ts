import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  ACCESS_CATALOG,
  ACCESS_KEYS,
  accessLockedFor,
  accessLockedTo,
  accessMapFromSeed,
  CUSTOM_BASE_ROLES,
  ROLE_NAMES,
  type RoleAccessSeedEntry,
  roleAccessSeedEntrySchema,
} from './access'
import { KEYS } from './channels'
import { BUILTIN_ROLES, type BuiltinRole } from './domain-enums'
import { usersFileSchema } from './master'

const SEED: Record<BuiltinRole, RoleAccessSeedEntry> = {
  dispatcher: { home: 'live', keys: ['live', 'overview'] },
  safety: { home: 'live', keys: ['live', 'alerts'] },
  manager: { home: 'overview', keys: ['live', 'overview'] },
  maintenance: { home: 'maintenance', keys: ['maintenance'] },
  admin: { home: 'live', keys: ['live'] },
  central_admin: { home: 'live', keys: ['live'] },
  developer: { full_access: true, home: 'live' },
  owner: { home: 'overview', keys: ['overview'] },
}

describe('katalog hak akses', () => {
  it('urutan katalog sama dengan ACCESS_KEYS, tanpa duplikat', () => {
    const keys = ACCESS_CATALOG.map((c) => c.key)
    expect(keys).toEqual([...ACCESS_KEYS])
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('access terkunci ke admin, central_admin, developer; kunci lain bebas', () => {
    expect(accessLockedTo('access')).toEqual(['admin', 'central_admin', 'developer'])
    expect(accessLockedFor('access', 'admin')).toBe(false)
    expect(accessLockedFor('access', 'dispatcher')).toBe(true)
    expect(accessLockedTo('activity')).toEqual(['developer'])
    expect(accessLockedFor('activity', 'admin')).toBe(true)
    expect(accessLockedFor('activity', 'central_admin')).toBe(true)
    for (const k of ACCESS_KEYS) if (k !== 'access' && k !== 'activity') expect(accessLockedTo(k)).toBeNull()
    expect(ACCESS_CATALOG.find((c) => c.key === 'shifts')?.group).toBe('system')
  })

  it('nama role lengkap untuk semua role, termasuk developer', () => {
    expect(Object.keys(ROLE_NAMES)).toEqual([...BUILTIN_ROLES])
    expect(BUILTIN_ROLES).toContain('developer')
    expect(CUSTOM_BASE_ROLES).not.toContain('owner')
  })

  it('skema entri seed', () => {
    expect(roleAccessSeedEntrySchema.safeParse({ full_access: true, home: 'live' }).success).toBe(true)
    expect(roleAccessSeedEntrySchema.safeParse({ home: 'live', keys: ['live'] }).success).toBe(true)
    expect(roleAccessSeedEntrySchema.safeParse({ home: 'live', keys: [] }).success).toBe(false)
    expect(roleAccessSeedEntrySchema.safeParse({ home: 'live', keys: ['xyz'] }).success).toBe(false)
  })

  it('accessMapFromSeed: developer full access tanpa kunci', () => {
    const map = accessMapFromSeed(SEED)
    expect(map.developer).toEqual({ fullAccess: true, homeKey: 'live', keys: [] })
    expect(map.safety).toEqual({ fullAccess: false, homeKey: 'live', keys: ['live', 'alerts'] })
  })

  it('users.json asli lolos skema dan sama dengan default', () => {
    const raw = JSON.parse(readFileSync(join(import.meta.dirname, '../../../data/master/users.json'), 'utf8'))
    const parsed = usersFileSchema.safeParse(raw)
    expect(parsed.success).toBe(true)
    if (!parsed.success) return
    const map = accessMapFromSeed(parsed.data.role_access)
    expect(map).toEqual({
      dispatcher: {
        fullAccess: false,
        homeKey: 'live',
        keys: [
          'live',
          'units',
          'overview',
          'alerts',
          'attendance',
          'operators',
          'cameras',
          'dispatch',
          'chat',
          'geofences',
          'site_editor',
          'maintenance',
          'cutover',
          'performance',
          'production',
          'fuel',
          'safety',
          'playback',
          'reports',
          'master',
        ],
      },
      safety: {
        fullAccess: false,
        homeKey: 'live',
        keys: [
          'live',
          'units',
          'alerts',
          'attendance',
          'operators',
          'cameras',
          'chat',
          'safety',
          'playback',
          'reports',
        ],
      },
      manager: {
        fullAccess: false,
        homeKey: 'overview',
        keys: [
          'live',
          'units',
          'overview',
          'attendance',
          'operators',
          'maintenance',
          'performance',
          'production',
          'fuel',
          'safety',
          'reports',
          'master',
        ],
      },
      maintenance: {
        fullAccess: false,
        homeKey: 'maintenance',
        keys: ['live', 'units', 'alerts', 'maintenance', 'fuel', 'reports', 'master'],
      },
      admin: {
        fullAccess: false,
        homeKey: 'live',
        keys: ACCESS_KEYS.filter((k) => k !== 'activity'),
      },
      central_admin: {
        fullAccess: false,
        homeKey: 'live',
        keys: ACCESS_KEYS.filter((k) => k !== 'activity'),
      },
      developer: { fullAccess: true, homeKey: 'live', keys: [] },
      owner: {
        fullAccess: false,
        homeKey: 'overview',
        keys: [
          'live',
          'units',
          'overview',
          'alerts',
          'attendance',
          'operators',
          'cameras',
          'geofences',
          'maintenance',
          'performance',
          'production',
          'fuel',
          'safety',
          'playback',
          'reports',
        ],
      },
    })
    expect(map.admin.keys).toHaveLength(24)
    expect(ACCESS_CATALOG.find((c) => c.key === 'geofences')?.label).toBe('Site Editor')
    expect(ACCESS_CATALOG.find((c) => c.key === 'site_editor')).toMatchObject({
      group: 'controlling',
      label: 'Site Editor (Editor view)',
    })
  })

  it('key versi hak akses', () => {
    expect(KEYS.accessVersion).toBe('access:version')
  })
})
