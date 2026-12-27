import { ACCESS_CATALOG, ACCESS_KEYS, type AccessMap, accessMapFromSeed } from '@fms/shared'
import { masterFiles } from '@fms/shared/master'
import { describe, expect, it } from 'vitest'
import { homeFor, MENU, menuFor, menuForPath, menuKeyOf, PAGE_KEYS, safeNextPath } from './nav'

const MAP = accessMapFromSeed(masterFiles.users().role_access)

function withSafety(entry: AccessMap['safety']): AccessMap {
  return { ...MAP, safety: entry }
}

describe('admin pusat bawaan users.json', () => {
  it('semua menu kecuali Log aktivitas, tanpa akun bawaan', () => {
    const users = masterFiles.users()
    expect(users.role_access.central_admin).toEqual({
      home: 'live',
      keys: ACCESS_KEYS.filter((k) => k !== 'activity'),
    })
    expect(users.users.some((u) => u.role === 'central_admin')).toBe(false)
  })
})

describe('safeNextPath', () => {
  it('terima path menu, dengan atau tanpa awalan site', () => {
    expect(safeNextPath('/mbma/alerts?id=3')).toEqual({ site: 'mbma', path: '/alerts?id=3' })
    expect(safeNextPath('/live')).toEqual({ site: null, path: '/live' })
    expect(safeNextPath('/mbma/units/ADT%20108')).toEqual({ site: 'mbma', path: '/units/ADT%20108' })
    expect(safeNextPath('/reports?from=a%2Fb')).toEqual({ site: null, path: '/reports?from=a%2Fb' })
    expect(safeNextPath('/dispatch?tab=setting&q=FLEET+01')).toEqual({
      site: null,
      path: '/dispatch?tab=setting&q=FLEET+01',
    })
    expect(safeNextPath('/mbma/reports?at=10:30,(a)?b')?.path).toBe('/reports?at=10:30,(a)?b')
    expect(safeNextPath('/mbma')).toEqual({ site: 'mbma', path: '/' })
  })
  it('tolak alamat keluar origin, keluar dari site, dan halaman tidak dikenal', () => {
    for (const bad of [
      '//evil.com',
      '/\\evil.com',
      '/mbma//evil.com',
      '/mbma/\\evil.com',
      '/mbma//live',
      'https://evil.com',
      'javascript:alert(1)',
      '/mbma/unknown',
      '/sitex/y',
      '/%2F%2Fevil',
      '/live/%2F%2Fevil.com',
      '/live/%5Cevil.com',
      '/live/../..//evil.com',
      '/mbma/live/../../wbn/live',
      '/mbma/live/%2e%2E/x',
      '/\t/evil.com',
      '/live\n',
      '/live/%0d%0aSet-Cookie',
      '/live+x',
      '/live?a=\\evil.com',
      '/live?a=\tb',
      '/live?a=b\n',
      '/live?a=é',
      ' /live',
      '/',
      '',
      `/live?${'a'.repeat(300)}`,
      5,
      undefined,
    ])
      expect(safeNextPath(bad), String(bad)).toBeNull()
  })
})

describe('menuForPath', () => {
  it('path site memakai menu paling spesifik', () => {
    expect(menuForPath('/site')?.key).toBe('geofences')
    expect(menuForPath('/site/editor')?.key).toBe('site_editor')
    expect(menuForPath('/site/editor/x')?.key).toBe('site_editor')
    expect(menuForPath('/sitex')).toBeUndefined()
    expect(menuForPath('/geofences')).toBeUndefined()
  })
  it('dispatcher punya Site Editor, safety tidak', () => {
    expect(menuFor(MAP, 'dispatcher').map((m) => m.key)).toContain('site_editor')
    expect(menuFor(MAP, 'safety').map((m) => m.key)).not.toContain('site_editor')
  })
})

describe('menuKeyOf', () => {
  it('Editor view ikut menu Site Editor kalau role boleh View', () => {
    expect(menuKeyOf('site_editor', ['geofences', 'site_editor'])).toBe('geofences')
    expect(menuKeyOf('site_editor', ['site_editor'])).toBe('site_editor')
    expect(menuKeyOf('live', ['geofences', 'live'])).toBe('live')
  })
})

describe('homeFor', () => {
  it('halaman awal sesuai role', () => {
    expect(homeFor(MAP, 'manager')).toBe('/overview')
    expect(homeFor(MAP, 'maintenance')).toBe('/maintenance')
    expect(homeFor(MAP, 'developer')).toBe('/live')
  })

  it('halaman awal tidak dicentang: menu pertama yang boleh', () => {
    const map = withSafety({ fullAccess: false, homeKey: 'cameras', keys: ['live', 'alerts'] })
    expect(homeFor(map, 'safety')).toBe('/live')
  })

  it('halaman awal Jam shift', () => {
    const map = withSafety({ fullAccess: false, homeKey: 'shifts', keys: ['shifts', 'alerts'] })
    expect(homeFor(map, 'safety')).toBe('/shifts')
  })

  it('tanpa menu sama sekali: null', () => {
    const map = withSafety({ fullAccess: false, homeKey: 'live', keys: [] })
    expect(homeFor(map, 'safety')).toBeNull()
  })
})

describe('menuFor', () => {
  it('urut katalog per role', () => {
    expect(menuFor(MAP, 'safety').map((m) => m.key)).toEqual([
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
    ])
    const admin = menuFor(MAP, 'admin').map((m) => m.key)
    expect(admin).toContain('access')
    expect(admin).toContain('settings')
    expect(menuFor(MAP, 'dispatcher').map((m) => m.key)).toContain('geofences')
  })
})

describe('menuForPath', () => {
  it('halaman detail unit ikut menu Unit', () => {
    expect(menuForPath('/units/DT-103')?.key).toBe('units')
  })
})

describe('MENU', () => {
  it('label dan grup sama dengan katalog', () => {
    for (const m of MENU) {
      const c = ACCESS_CATALOG.find((x) => x.key === m.key)
      expect(c?.label, m.key).toBe(m.label)
      expect(c?.group, m.key).toBe(m.group)
    }
  })

  it('semua kunci katalog punya halaman, termasuk Jam shift', () => {
    expect([...PAGE_KEYS].sort()).toEqual(ACCESS_CATALOG.map((c) => c.key).sort())
    expect(MENU.find((m) => m.key === 'shifts')?.href).toBe('/shifts')
  })

  it('menu Jam shift default cuma developer', () => {
    expect(menuFor(MAP, 'developer').map((m) => m.key)).toContain('shifts')
    expect(menuFor(MAP, 'admin').map((m) => m.key)).toContain('shifts')
  })

  it('menu Hak akses cuma untuk developer', () => {
    expect(menuFor(MAP, 'developer').map((m) => m.key)).toContain('access')
    expect(menuFor(MAP, 'admin').map((m) => m.key)).toContain('access')
  })
})
