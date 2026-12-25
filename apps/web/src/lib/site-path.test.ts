import { afterEach, describe, expect, it, vi } from 'vitest'
import { isGlobalPath, siteKey, sitePath, splitSite, stripSite, withSite } from './site-path'

afterEach(() => vi.unstubAllGlobals())
const at = (pathname: string) => vi.stubGlobal('window', { location: { pathname } })

describe('alamat per site', () => {
  it('splitSite', () => {
    expect(splitSite('/mbma/live')).toEqual({ site: 'mbma', path: '/live' })
    expect(splitSite('/mbma')).toEqual({ site: 'mbma', path: '/' })
    expect(splitSite('/mbma/')).toEqual({ site: 'mbma', path: '/' })
    expect(splitSite('/mbma?denied=access')).toEqual({ site: 'mbma', path: '/?denied=access' })
    expect(splitSite('/site/editor')).toEqual({ site: null, path: '/site/editor' })
    expect(splitSite('/')).toEqual({ site: null, path: '/' })
    expect(splitSite('/MBMA/live').site).toBeNull()
    // `//evil.com` dan `/\\evil.com` dibaca browser sebagai alamat host lain
    for (const p of ['/mbma//evil.com', '/mbma/\\evil.com', '/mbma/\\/evil.com'])
      expect(splitSite(p), p).toEqual({ site: 'mbma', path: '/evil.com' })
    for (const p of ['//evil.com', '/\\evil.com', '\\\\evil.com'])
      expect(splitSite(p), p).toEqual({ site: null, path: '/evil.com' })
    for (const p of ['', '?tab=x', 'https://a.b//c']) expect(splitSite(p).path).toBe(p)
  })

  it('withSite', () => {
    expect(withSite('mbma', '/live?unit=DT-1')).toBe('/mbma/live?unit=DT-1')
    expect(withSite('mbma', '/')).toBe('/mbma')
    expect(withSite('mbma', '/?denied=access')).toBe('/mbma?denied=access')
    expect(withSite('mbma', '/mbma/live')).toBe('/mbma/live')
    for (const p of [
      '/login',
      '/login?next=/live',
      '/api/auth/me',
      '/api/brand/logo.svg',
      '/map/glyphs/x.pbf',
      'https://a.b/c',
      'blob:http://a.b/c',
      '?tab=setting',
    ])
      expect(withSite('mbma', p)).toBe(p)
    expect(withSite('mbma', '/api/map/layout')).toBe('/mbma/api/map/layout')
    expect(withSite(null, '/live')).toBe('/live')
  })

  it('isGlobalPath: cuma segmen utuh', () => {
    expect(isGlobalPath('/users/3')).toBe(true)
    expect(isGlobalPath('/api/users/budi.s/status')).toBe(true)
    expect(isGlobalPath('/api/sites')).toBe(true)
    expect(isGlobalPath('/api/site/map')).toBe(false)
    expect(isGlobalPath('/api/map/layout')).toBe(false)
    expect(isGlobalPath('/api/brands')).toBe(false)
    expect(isGlobalPath('/mbma/login')).toBe(false)
  })

  it('stripSite', () => {
    expect(stripSite('/mbma/live')).toBe('/live')
    expect(stripSite('/live')).toBe('/live')
    for (const p of ['/mbma//evil.com', '//evil.com', '/\\evil.com'])
      expect(stripSite(p), p).toBe('/evil.com')
  })

  it('sitePath dan siteKey: site dari alamat tab, tanpa window apa adanya', () => {
    expect(sitePath('/live')).toBe('/live')
    expect(siteKey('fms.tour')).toBe('fms.tour')
    at('/mbma/alerts')
    expect(sitePath('/live')).toBe('/mbma/live')
    expect(siteKey('fms.tour')).toBe('fms.tour:mbma')
    at('/alerts')
    expect(sitePath('/live')).toBe('/live')
    expect(siteKey('fms.tour')).toBe('fms.tour')
  })
})
