import 'server-only'
import { shiftAt, siteTimeZone } from '@fms/domain'
import { applySettings, type SiteConfig } from '@fms/shared'
import { loadSiteConfig } from '@fms/shared/config'
import { tr } from '@/lib/i18n'
import { afterCommit } from '../../after-commit'
import { db } from '../../db'
import { invalidateDisplayTimeZone } from '../../display-tz'
import { AppError } from '../../http'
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

/** Target default per shift untuk SEMUA material: site.json kalau ada, material baru 0. */
function defaultTargets(base: SiteConfig, codes: readonly string[]): Record<string, number> {
  return Object.fromEntries(codes.map((c) => [c, base.targets.per_shift[c] ?? 0]))
}

/** Override target cuma untuk kode material yang ada (kode material terhapus dibuang). */
function knownOnly(targets: Record<string, number>, codes: readonly string[]): Record<string, number> {
  return Object.fromEntries(Object.entries(targets).filter(([c]) => codes.includes(c)))
}

export async function get() {
  const base = loadSiteConfig()
  const [loaded, last, codes] = await Promise.all([repo.load(), repo.lastUpdate(), repo.materialCodes()])
  const overrides = { ...loaded, targets: knownOnly(loaded.targets, codes) }
  const defaults = defaultTargets(base, codes)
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
  // default zona tampilan = zona site profil aktif
  const siteTz = siteTimeZone()
  return {
    defaults: { rules: pick(base.rules), targets: defaults, timezone: siteTz },
    effective: {
      rules: pick(eff.rules),
      targets: { ...defaults, ...overrides.targets },
      timezone: overrides.display.timezone ?? siteTz,
    },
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
  const codes = await repo.materialCodes()
  const unknown = Object.keys(input.targets).find((c) => !codes.includes(c))
  if (unknown)
    throw new AppError(
      400,
      'MATERIAL_UNKNOWN',
      tr('Material {0} tidak ada. Muat ulang halaman Pengaturan lalu coba lagi.', unknown),
    )
  const defaults = defaultTargets(base, codes)
  // override cuma yang beda dari default (target 0 untuk material baru tidak disimpan)
  const targets = strip(input.targets, defaults) ?? {}
  const now = await siteNow()
  const shift = shiftAt(now)
  const perShift = { ...defaults, ...(targets as Record<string, number>) }
  // zona waktu tampilan: tidak dikirim = tidak diubah; default (zona site profil) disimpan kosong
  const siteTz = siteTimeZone()
  const prevTz = (await repo.load()).display.timezone ?? siteTz
  const timezone = input.display?.timezone ?? prevTz
  await db().begin(async (tx) => {
    await repo.save(tx, 'rules', rules, actor)
    await repo.save(tx, 'targets', targets, actor)
    if (input.display) await repo.save(tx, 'display', timezone === siteTz ? {} : { timezone }, actor)
    await repo.updateTargetsFrom(tx, shift.shiftDate, shift.code, perShift)
    await repo.audit(tx, actor, input.display ? { rules, targets, timezone } : { rules, targets })
  })
  cache = null
  invalidateDisplayTimeZone()
  await afterCommit('kabar pengaturan', async () => {
    await publishOps({ type: 'rules_changed', ts: now.toISOString(), actor })
    await publishUi({ type: 'site_changed', data: { kind: 'rules' } })
    // semua layar (control room + tablet) render ulang jam dengan zona baru
    if (timezone !== prevTz) await publishUi({ type: 'site_changed', data: { kind: 'timezone' } })
  })
  return get()
}
