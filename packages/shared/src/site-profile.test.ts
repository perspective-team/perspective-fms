import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  activeSiteProfile,
  fallbackSiteProfile,
  loadSiteConfig,
  profilePath,
  setActiveSiteProfile,
} from './config'
import { demoPassword, masterFiles, siteFiles } from './master'
import {
  resolveSiteProfileId,
  type SiteProfileJob,
  siteProfileJobBusy,
  siteProfileSettingSchema,
  workerCommandSchema,
} from './site-profile'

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

  it('isi site_setting dan perintah worker divalidasi', () => {
    expect(siteProfileSettingSchema.safeParse({ id: 'wbn' }).success).toBe(true)
    expect(siteProfileSettingSchema.safeParse({ id: 'xyz' }).success).toBe(false)
    expect(
      workerCommandSchema.safeParse({ cmd: 'site_profile_switch', profile: 'wbn', actor: 'dev' }).success,
    ).toBe(true)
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

describe('siteProfileJobBusy', () => {
  const job = (state: SiteProfileJob['state'], requestedAt: string): SiteProfileJob => ({
    state,
    profile: 'wbn',
    from: 'bka',
    actor: 'dev',
    step: 'master',
    message: null,
    requestedAt,
    finishedAt: null,
  })
  const now = Date.parse('2026-12-01T10:00:00Z')

  it('antri/proses = sibuk, selesai/gagal/tidak ada = tidak', () => {
    expect(siteProfileJobBusy(job('running', '2026-12-01T09:55:00Z'), now)).toBe(true)
    expect(siteProfileJobBusy(job('queued', '2026-12-01T09:59:00Z'), now)).toBe(true)
    expect(siteProfileJobBusy(job('done', '2026-12-01T09:59:00Z'), now)).toBe(false)
    expect(siteProfileJobBusy(job('error', '2026-12-01T09:59:00Z'), now)).toBe(false)
    expect(siteProfileJobBusy(null, now)).toBe(false)
  })

  it('macet lebih dari 30 menit (worker mati di tengah seed) boleh diminta lagi', () => {
    expect(siteProfileJobBusy(job('running', '2026-12-01T09:00:00Z'), now)).toBe(false)
  })
})
