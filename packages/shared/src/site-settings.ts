/**
 * Pengaturan site yang bisa diubah dari halaman Pengaturan (A16), disimpan di tabel `site_setting`.
 * Nilai di sini menimpa sebagian `site.json`; yang tidak diisi tetap pakai default site.json.
 */
import { z } from 'zod'
import { MATERIAL_CODE_RE } from './material'
import type { SiteConfig, SiteRules } from './site-config'

export const ruleOverridesSchema = z.object({
  overspeed: z
    .object({
      tolerance_kmh: z.number().int().min(0).max(15),
      min_duration_s: z.number().int().min(1).max(60),
    })
    .partial()
    .optional(),
  idle: z
    .object({ min_minutes: z.number().int().min(1).max(60) })
    .partial()
    .optional(),
  fuel: z
    .object({
      standard_deviation_pct: z.number().min(1).max(50),
      refuel_reconciliation_pct: z.number().min(1).max(30),
    })
    .partial()
    .optional(),
  offline: z
    .object({ timeout_s: z.number().int().min(15).max(600) })
    .partial()
    .optional(),
})
export type RuleOverrides = z.infer<typeof ruleOverridesSchema>

/** Target produksi per shift per material (dalam satuan material). */
export const targetOverridesSchema = z.record(
  z.string().regex(MATERIAL_CODE_RE),
  z.number().min(0).max(1_000_000),
)
export type TargetOverrides = z.infer<typeof targetOverridesSchema>

/** Zona waktu tampilan yang boleh dipilih (WIB, WITA, WIT). Jam shift tetap waktu site. */
export const DISPLAY_TIME_ZONES = ['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura'] as const
export type DisplayTimeZone = (typeof DISPLAY_TIME_ZONES)[number]
export const displaySettingsSchema = z.object({ timezone: z.enum(DISPLAY_TIME_ZONES) }).partial()
export type DisplaySettings = z.infer<typeof displaySettingsSchema>

export type SiteSettings = { rules: RuleOverrides; targets: TargetOverrides; display: DisplaySettings }
export const EMPTY_SETTINGS: SiteSettings = { rules: {}, targets: {}, display: {} }

/** Aturan efektif = default site.json + override. Tidak mengubah `base`. */
export function mergeRules(base: SiteRules, o: RuleOverrides): SiteRules {
  return {
    ...base,
    overspeed: { ...base.overspeed, ...o.overspeed },
    idle: { ...base.idle, ...o.idle },
    fuel: { ...base.fuel, ...o.fuel },
    offline: { ...base.offline, ...o.offline },
  }
}

/** Config efektif (aturan + target per shift). Tidak mengubah `cfg`. */
export function applySettings(cfg: SiteConfig, s: SiteSettings): SiteConfig {
  return {
    ...cfg,
    rules: mergeRules(cfg.rules, s.rules),
    targets: { ...cfg.targets, per_shift: { ...cfg.targets.per_shift, ...s.targets } },
  }
}

/**
 * Salin nilai aturan ke objek yang sudah ada (bukan ganti objek), supaya detector yang memegang
 * referensi `rules.overspeed` / `rules.idle` langsung memakai angka baru tanpa kehilangan state.
 */
export function assignRulesInPlace(target: SiteRules, next: SiteRules): void {
  Object.assign(target.overspeed, next.overspeed)
  Object.assign(target.idle, next.idle)
  Object.assign(target.fuel, next.fuel)
  Object.assign(target.offline, next.offline)
}
