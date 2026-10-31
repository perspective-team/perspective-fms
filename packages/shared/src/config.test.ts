import { describe, expect, it } from 'vitest'
import { loadSiteConfig, resolveRepoPath } from './config'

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
