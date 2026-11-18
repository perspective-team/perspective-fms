import { describe, expect, it } from 'vitest'
import { loadSiteConfig } from './config'
import {
  applySettings,
  assignRulesInPlace,
  mergeRules,
  ruleOverridesSchema,
  targetOverridesSchema,
} from './site-settings'

const cfg = loadSiteConfig()

describe('site settings', () => {
  it('mergeRules menimpa hanya field yang diisi dan tidak mengubah base', () => {
    const before = cfg.rules.overspeed.tolerance_kmh
    const r = mergeRules(cfg.rules, { overspeed: { tolerance_kmh: 10 } })
    expect(r.overspeed.tolerance_kmh).toBe(10)
    expect(r.overspeed.min_duration_s).toBe(cfg.rules.overspeed.min_duration_s)
    expect(r.idle).toEqual(cfg.rules.idle)
    expect(cfg.rules.overspeed.tolerance_kmh).toBe(before)
  })

  it('applySettings menimpa target per shift', () => {
    const c = applySettings(cfg, { rules: {}, targets: { OB: 13000 }, display: {} })
    expect(c.targets.per_shift.OB).toBe(13000)
    expect(c.targets.per_shift.COAL).toBe(cfg.targets.per_shift.COAL)
  })

  it('assignRulesInPlace mempertahankan referensi objek', () => {
    const live = structuredClone(cfg.rules)
    const ref = live.overspeed
    assignRulesInPlace(live, mergeRules(live, { overspeed: { tolerance_kmh: 7 } }))
    expect(live.overspeed).toBe(ref)
    expect(ref.tolerance_kmh).toBe(7)
  })

  it('kunci target ikut regex kode material', () => {
    expect(targetOverridesSchema.safeParse({ LIM_2: 10 }).success).toBe(true)
    expect(targetOverridesSchema.safeParse({ '1AB': 10 }).success).toBe(false)
    expect(targetOverridesSchema.safeParse({ ob: 1 }).success).toBe(false)
  })

  it('validasi menolak nilai di luar batas', () => {
    expect(ruleOverridesSchema.safeParse({ idle: { min_minutes: 0 } }).success).toBe(false)
    expect(ruleOverridesSchema.safeParse({ overspeed: { tolerance_kmh: 5 } }).success).toBe(true)
  })
})
