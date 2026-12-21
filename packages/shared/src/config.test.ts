import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadSiteConfig, resolveRepoPath, siteMapsDir } from './config'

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
