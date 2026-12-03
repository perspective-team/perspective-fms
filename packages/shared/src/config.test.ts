import { afterEach, describe, expect, it } from 'vitest'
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
  afterEach(() => {
    if (asli === undefined) delete process.env.SITE_MAPS_DIR
    else process.env.SITE_MAPS_DIR = asli
  })

  it('default ke data/local/site-maps di root repo', () => {
    delete process.env.SITE_MAPS_DIR
    expect(siteMapsDir()).toMatch(/data\/local\/site-maps$/)
  })

  it('env SITE_MAPS_DIR menang', () => {
    process.env.SITE_MAPS_DIR = '/data/site-maps'
    expect(siteMapsDir()).toBe('/data/site-maps')
  })
})
