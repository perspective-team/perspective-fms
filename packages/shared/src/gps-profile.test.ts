import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadSiteConfig, profilePath } from './config'
import { masterFiles, siteFiles } from './master'

describe('site khusus GPS memakai peta Jabodetabek', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('cuma site yang disebut di GPS_ONLY_SITES', () => {
    vi.stubEnv('GPS_ONLY_SITES', 'bka')
    expect(profilePath('site', 'site-meta.json', 'bka')).toBe('data/profiles/gps/site/site-meta.json')
    expect(profilePath('site', 'site-meta.json', 'mbma')).toBe('data/profiles/mbma/site/site-meta.json')
    // file yang tidak ada di folder gps tetap dari site itu
    expect(profilePath('master', 'delay-codes.json', 'bka')).toBe('data/master/delay-codes.json')
    vi.stubEnv('GPS_ONLY_SITES', '')
    expect(profilePath('site', 'site-meta.json', 'bka')).toBe('data/site/site-meta.json')
    expect(siteFiles.meta().street).toBeUndefined()
  })

  it('isinya sah, WIB, dan tanpa data tambang', () => {
    vi.stubEnv('GPS_ONLY_SITES', 'bka')
    expect(loadSiteConfig('bka').site).toMatchObject({ timezone: 'Asia/Jakarta', tz_label: 'WIB' })
    const meta = siteFiles.meta()
    expect(meta.street?.url).toMatch(/^https:/)
    // Monas di dalam batas peta
    const [w, s, e, n] = meta.bounds
    expect(106.8272 > w && 106.8272 < e && -6.1754 > s && -6.1754 < n).toBe(true)
    expect([masterFiles.fleets(), siteFiles.routes(), siteFiles.geofences().features]).toEqual([[], [], []])
  })
})
