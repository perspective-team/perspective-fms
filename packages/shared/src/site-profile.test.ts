import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  activeSiteProfile,
  fallbackSiteProfile,
  loadSiteConfig,
  profilePath,
  setActiveSiteProfile,
} from './config'
import { demoPassword, masterFiles, siteFiles } from './master'
import { resolveSiteProfileId, siteProfileSettingSchema } from './site-profile'

afterEach(() => {
  setActiveSiteProfile('bka')
  vi.unstubAllEnvs()
})

describe('resolveSiteProfileId', () => {
  it('env menang, lalu DB, lalu bka', () => {
    expect(resolveSiteProfileId('wbn', 'bka')).toBe('wbn')
    expect(resolveSiteProfileId(undefined, 'wbn')).toBe('wbn')
    expect(resolveSiteProfileId('  ', 'wbn')).toBe('wbn')
    expect(resolveSiteProfileId(undefined, null)).toBe('bka')
  })

  it('env salah ditolak, bukan diam-diam seed profil lain', () => {
    expect(() => resolveSiteProfileId('nikel', 'bka')).toThrow(/SITE_PROFILE "nikel" tidak dikenal/)
  })

  it('isi site_setting divalidasi', () => {
    expect(siteProfileSettingSchema.safeParse({ id: 'wbn' }).success).toBe(true)
    expect(siteProfileSettingSchema.safeParse({ id: 'xyz' }).success).toBe(false)
  })
})

describe('fallbackSiteProfile', () => {
  it.each([
    ['mbma', 'mbma'],
    ['', 'bka'],
    ['xyz', 'bka'],
  ])('FMS_SITE "%s" = %s', (site, want) => {
    vi.stubEnv('FMS_SITE', site)
    expect(fallbackSiteProfile()).toBe(want)
  })
})

describe('profilePath dan loader profil', () => {
  it('bka (default) memakai data/master dan data/site', () => {
    expect(activeSiteProfile()).toBe('bka')
    expect(profilePath('master', 'units.json')).toBe('data/master/units.json')
    expect(profilePath('site', 'routes.json')).toBe('data/site/routes.json')
    expect(loadSiteConfig().site.timezone).toBe('Asia/Makassar')
  })

  it('wbn: file sendiri kalau ada, file bka kalau tidak ada', () => {
    expect(profilePath('master', 'units.json', 'wbn')).toBe('data/profiles/wbn/units.json')
    expect(profilePath('master', 'users.json', 'wbn')).toBe('data/master/users.json')
    // peta wbn punya routes sendiri; km-markers tidak dibuat ulang, jadi ikut bka
    expect(profilePath('site', 'routes.json', 'wbn')).toBe('data/profiles/wbn/site/routes.json')
    expect(profilePath('site', 'km-markers.geojson', 'wbn')).toBe('data/site/km-markers.geojson')
  })

  it('profil aktif wbn: site.json WIT, komoditas nikel, akun dari file bka', () => {
    setActiveSiteProfile('wbn')
    const cfg = loadSiteConfig()
    expect(cfg.site.timezone).toBe('Asia/Jayapura')
    expect(cfg.commodity_profile).toBe('nickel_wbn')
    expect(masterFiles.commodityProfiles()[cfg.commodity_profile]?.waste_material).toBe('WASTE')
    expect(masterFiles.users().users.length).toBeGreaterThan(0)
    expect(demoPassword()).toBe(masterFiles.users().password_demo)
    expect(siteFiles.routes().length).toBeGreaterThan(0)
  })
})
