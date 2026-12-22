import { z } from 'zod'
import { SHIFT_CODES } from './domain-enums'

const hhmm = z.string().regex(/^\d{2}:\d{2}$/)

/** Skema `data/master/site.json`. Isomorfik (tanpa IO), dipakai loader di server. */
export const siteConfigSchema = z.object({
  brand: z.object({
    name: z.string(),
    product: z.string(),
    short: z.string(),
    logo_mark: z.string(),
    /** folder merek di `data/brands` untuk site ini (nama + logo); env `FMS_BRAND` menang. Kosong = `btp` */
    profile: z.string().optional(),
  }),
  site: z.object({
    code: z.string(),
    name: z.string(),
    is_fictional: z.boolean(),
    region: z.string(),
    timezone: z.string(),
    tz_label: z.string(),
    locale: z.string(),
    map_meta: z.string(),
  }),
  commodity_profile: z.string(),
  shifts: z
    .array(
      z.object({
        code: z.enum(SHIFT_CODES),
        name: z.string(),
        start: hhmm,
        end: hhmm,
        crew: z.enum(['A', 'B']),
        tablet_theme: z.enum(['light', 'dark']),
      }),
    )
    .length(2),
  schedule: z.object({
    shift_handover_min: z.number(),
    p2h_min: z.number(),
    safety_talk_min: z.number(),
    ishoma: z.array(
      z.object({
        shift: z.enum(SHIFT_CODES),
        window: z.tuple([hhmm, hhmm]),
        duration_min: z.number(),
        staggered_groups: z.number().int(),
      }),
    ),
    effective_hours_plan: z.number(),
    /**
     * Simulator: truk kosong yang ISHOMA atau serah terima shift jalan dulu ke Parkir Unit (node PARK), bukan berhenti
     * di bahu jalan. Untuk site jalan hauling panjang (MBMA). Kosong = berhenti di tempat seperti bka/wbn.
     */
    standby_at_park: z.boolean().optional(),
  }),
  targets: z.object({
    per_shift: z.record(z.string(), z.number()),
    per_day: z.record(z.string(), z.number()),
    per_month: z.record(z.string(), z.number()),
    strip_ratio_plan: z.number(),
    availability_pct: z.object({ PA: z.number(), MA: z.number(), UA: z.number(), EU: z.number() }),
    fuel_ratio: z.record(z.string(), z.number()),
    max_queue_min_per_cycle: z.number(),
    match_factor_band: z.tuple([z.number(), z.number()]),
  }),
  rules: z.object({
    traffic: z.object({ keep: z.enum(['left', 'right']), lane_offset_m: z.number() }),
    overspeed: z.object({
      tolerance_kmh: z.number(),
      min_duration_s: z.number(),
      severity: z.object({ minor_max_over_kmh: z.number(), major_max_over_kmh: z.number() }),
      notify_roles: z.array(z.string()),
      tablet_warning_at_kmh_over: z.number(),
    }),
    idle: z.object({
      min_minutes: z.number(),
      max_speed_kmh: z.number(),
      excluded_geofence_types: z.array(z.string()),
    }),
    queue: z.object({ radius_m: z.number(), max_speed_kmh: z.number() }),
    ritase: z.object({
      min_load_dwell_s: z.number(),
      min_dump_dwell_s: z.number(),
      max_cycle_min: z.number(),
      suspect_if: z.array(z.string()),
    }),
    fuel: z.object({
      standard_deviation_pct: z.number(),
      refuel_reconciliation_pct: z.number(),
      tamper_return_ratio: z.number(),
      flow_sample_s: z.number(),
    }),
    offline: z.object({ timeout_s: z.number() }),
    chat: z.object({ block_free_text_over_kmh: z.number() }),
    geofence_restricted_alert_roles: z.array(z.string()),
  }),
  weather_default: z.string(),
})

export type SiteConfig = z.infer<typeof siteConfigSchema>
export type SiteRules = SiteConfig['rules']
export type ShiftDef = SiteConfig['shifts'][number]
