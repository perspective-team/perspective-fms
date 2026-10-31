import 'server-only'
import { shiftAt } from '@fms/domain'
import { applySettings, type SiteConfig } from '@fms/shared'
import { loadSiteConfig } from '@fms/shared/config'
import { db } from '../../db'
import { publishOps, publishUi } from '../../ops'
import { siteNow } from '../units/units.controller'
import * as repo from './settings.repository'
import type { SaveSettingsInput } from './settings.schema'

let cache: { at: number; cfg: SiteConfig } | null = null

/** site.json + override Pengaturan. Di-cache 10 detik (dipakai laporan & API lain). */
export async function effectiveConfig(): Promise<SiteConfig> {
  if (cache && Date.now() - cache.at < 10_000) return cache.cfg
  const cfg = applySettings(loadSiteConfig(), await repo.load())
  cache = { at: Date.now(), cfg }
  return cfg
}

export async function get() {
  const base = loadSiteConfig()
  const [overrides, last] = await Promise.all([repo.load(), repo.lastUpdate()])
  const pick = (r: SiteConfig['rules']) => ({
    overspeed: { tolerance_kmh: r.overspeed.tolerance_kmh, min_duration_s: r.overspeed.min_duration_s },
    idle: { min_minutes: r.idle.min_minutes },
    fuel: {
      standard_deviation_pct: r.fuel.standard_deviation_pct,
      refuel_reconciliation_pct: r.fuel.refuel_reconciliation_pct,
    },
    offline: { timeout_s: r.offline.timeout_s },
  })
  const eff = applySettings(base, overrides)
  return {
    defaults: { rules: pick(base.rules), targets: base.targets.per_shift },
    effective: { rules: pick(eff.rules), targets: eff.targets.per_shift },
    overrides,
    updatedAt: last.updatedAt?.toISOString() ?? null,
    updatedBy: last.updatedBy,
  }
}

/** Simpan override (yang sama dengan default dibuang), lalu worker memuat ulang tanpa restart. */
export async function save(input: SaveSettingsInput, actor: string) {
  const base = loadSiteConfig()
  const strip = <T extends Record<string, unknown>>(o: T | undefined, d: Record<string, unknown>) => {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(o ?? {})) if (v !== undefined && v !== d[k]) out[k] = v
    return Object.keys(out).length ? out : undefined
  }
  const rules = Object.fromEntries(
    (['overspeed', 'idle', 'fuel', 'offline'] as const)
      .map((g) => [g, strip(input.rules[g], base.rules[g] as Record<string, unknown>)])
      .filter(([, v]) => v),
  )
  const targets = strip(input.targets, base.targets.per_shift) ?? {}
  const now = await siteNow()
  const shift = shiftAt(now)
  const perShift = { ...base.targets.per_shift, ...(targets as Record<string, number>) }
  await db().begin(async (tx) => {
    await repo.save(tx, 'rules', rules, actor)
    await repo.save(tx, 'targets', targets, actor)
    await repo.updateTargetsFrom(tx, shift.shiftDate, shift.code, perShift)
    await repo.audit(tx, actor, { rules, targets })
  })
  cache = null
  await publishOps({ type: 'rules_changed', ts: now.toISOString(), actor })
  await publishUi({ type: 'site_changed', data: { kind: 'rules' } })
  return get()
}
