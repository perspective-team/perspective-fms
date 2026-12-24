import { existsSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  activeBrandId,
  activeSiteProfile,
  brandFilePath,
  loadBrand,
  loadSiteConfig,
  processSite,
  resolveRepoPath,
  setActiveSiteProfile,
  setSiteProfileResolver,
  siteMapsDir,
} from './config'

describe('loadSiteConfig', () => {
  it('membaca dan memvalidasi site.json', () => {
    const cfg = loadSiteConfig()
    expect(cfg.site.timezone).toBe('Asia/Makassar')
    expect(cfg.shifts.map((s) => s.code)).toEqual(['DS', 'NS'])
    expect(cfg.rules.overspeed.tolerance_kmh).toBe(3)
  })

  it('resolve path relatif ke root repo', () => {
    expect(resolveRepoPath('data/master/units.json')).toMatch(/data\/master\/units\.json$/)
  })
})

describe('siteMapsDir', () => {
  const asli = process.env.SITE_MAPS_DIR
  const asliSite = process.env.FMS_SITE
  // .env laptop bisa berisi FMS_SITE (make site): tes default tanpa site aktif
  beforeEach(() => {
    process.env.FMS_SITE = ''
  })
  afterEach(() => {
    if (asli === undefined) delete process.env.SITE_MAPS_DIR
    else process.env.SITE_MAPS_DIR = asli
    if (asliSite === undefined) delete process.env.FMS_SITE
    else process.env.FMS_SITE = asliSite
  })

  it('default ke data/local/site-maps di root repo', () => {
    delete process.env.SITE_MAPS_DIR
    expect(siteMapsDir()).toMatch(/data\/local\/site-maps$/)
  })

  it('env SITE_MAPS_DIR menang', () => {
    process.env.SITE_MAPS_DIR = '/data/site-maps'
    expect(siteMapsDir()).toBe('/data/site-maps')
  })

  it('FMS_SITE (make site) menambah subfolder site', () => {
    process.env.SITE_MAPS_DIR = '/data/site-maps'
    process.env.FMS_SITE = 'mbma'
    expect(siteMapsDir()).toBe('/data/site-maps/mbma')
  })
})

describe('merek (data/brands)', () => {
  const asli = process.env.FMS_BRAND
  afterEach(() => {
    if (asli === undefined) delete process.env.FMS_BRAND
    else process.env.FMS_BRAND = asli
  })

  it('bawaan btp, FMS_BRAND memilih folder lain', () => {
    process.env.FMS_BRAND = ''
    expect(activeBrandId()).toBe('btp')
    expect(loadBrand().name).toBe('Beyond The Pit')
    process.env.FMS_BRAND = 'enigma'
    expect(activeBrandId()).toBe('enigma')
    expect(loadBrand().name).toBe('Enigma')
  })

  it('nama tidak sah atau folder tidak ada jatuh ke btp', () => {
    for (const v of ['../master', 'tidak-ada', 'ENIGMA']) {
      process.env.FMS_BRAND = v
      expect(activeBrandId()).toBe('btp')
    }
  })

  it('file merek cuma yang disebut brand.json, semua file itu ada', () => {
    for (const id of ['btp', 'enigma']) {
      const b = loadBrand(id)
      const files = [b.mark, b.logo, b.full]
        .flatMap((l) => [l.on_dark, l.on_light])
        .concat(b.favicon, b.app_icon)
      for (const f of files) {
        const p = brandFilePath(f, b)
        expect(p).toBe(`data/brands/${id}/${f}`)
        expect(existsSync(resolveRepoPath(p as string))).toBe(true)
      }
      expect(brandFilePath('brand.json', b)).toBeNull()
      expect(brandFilePath('../../.env', b)).toBeNull()
    }
  })
})

describe('site per proses dan per request', () => {
  const asli = process.env.FMS_BRAND
  afterEach(() => {
    setSiteProfileResolver(null)
    setActiveSiteProfile('bka')
    if (asli === undefined) delete process.env.FMS_BRAND
    else process.env.FMS_BRAND = asli
  })

  it('resolver profil menang atas setActiveSiteProfile', () => {
    setActiveSiteProfile('wbn')
    setSiteProfileResolver(() => 'mbma')
    expect(activeSiteProfile()).toBe('mbma')
    setSiteProfileResolver(null)
    expect(activeSiteProfile()).toBe('wbn')
  })

  it('processSite', () => {
    expect(processSite({ FMS_SITE: 'mbma', FMS_REDIS_DB: '2' })).toEqual({ id: 'mbma', redisDb: 2 })
    expect(processSite({ FMS_SITE: 'bka', FMS_REDIS_DB: '15' })).toEqual({ id: 'bka', redisDb: 15 })
    for (const env of [
      { FMS_REDIS_DB: '2' },
      { FMS_SITE: '', FMS_REDIS_DB: '2' },
      { FMS_SITE: 'xyz', FMS_REDIS_DB: '2' },
      { FMS_SITE: 'mbma' },
      ...['', '0', '16', '1.5'].map((v) => ({ FMS_SITE: 'mbma', FMS_REDIS_DB: v })),
    ]) {
      expect(() => processSite(env)).toThrow(/make site SITE=/)
    }
  })

  it('activeBrandId tidak membaca profil site', () => {
    process.env.FMS_BRAND = ''
    setSiteProfileResolver(() => {
      throw new Error('profil site tidak boleh dibaca')
    })
    expect(activeBrandId()).toBe('btp')
  })
})
