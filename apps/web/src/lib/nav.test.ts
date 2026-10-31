import { describe, expect, it } from 'vitest'
import { homeFor, type RoleAccess, safeNextPath } from './nav'

describe('safeNextPath', () => {
  it('terima path menu internal', () => {
    expect(safeNextPath('/live')).toBe('/live')
    expect(safeNextPath('/alerts?id=3')).toBe('/alerts?id=3')
  })
  it('tolak open redirect', () => {
    for (const bad of [
      '//evil.com',
      '/\\evil.com',
      'https://evil.com',
      '/%2F%2Fevil',
      '/unknown',
      ' /live',
      5,
    ]) {
      expect(safeNextPath(bad)).toBeNull()
    }
  })
})

describe('homeFor', () => {
  it('menu pertama sesuai role', () => {
    const access = { manager: ['overview', 'live'], admin: ['*'] } as unknown as RoleAccess
    expect(homeFor(access, 'manager')).toBe('/overview')
    expect(homeFor(access, 'admin')).toBe('/live')
  })
})
