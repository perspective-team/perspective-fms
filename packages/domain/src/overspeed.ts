/** Overspeed & skor safety. Lihat docs/03-domain-mining.md bagian 7. */

export type OverspeedSeverity = 'minor' | 'major' | 'critical'

export const OVERSPEED_LABEL: Record<OverspeedSeverity, string> = {
  minor: 'Ringan',
  major: 'Sedang',
  critical: 'Berat',
}

export type OverspeedRules = {
  tolerance_kmh: number
  min_duration_s: number
  severity: { minor_max_over_kmh: number; major_max_over_kmh: number }
}

export const DEFAULT_OVERSPEED_RULES: OverspeedRules = {
  tolerance_kmh: 3,
  min_duration_s: 5,
  severity: { minor_max_over_kmh: 10, major_max_over_kmh: 20 },
}

/** Tingkat dari selisih speed puncak terhadap batas: ringan <= 10, sedang 10 sampai 20, berat > 20. */
export function overspeedSeverity(
  peakKmh: number,
  limitKmh: number,
  rules: OverspeedRules = DEFAULT_OVERSPEED_RULES,
): OverspeedSeverity {
  const over = peakKmh - limitKmh
  if (over <= rules.severity.minor_max_over_kmh) return 'minor'
  if (over <= rules.severity.major_max_over_kmh) return 'major'
  return 'critical'
}

/** Skor safety 0..100 = 100 - (3 ringan + 8 sedang + 20 berat) per 100 jam kerja. */
export function safetyScore(counts: Record<OverspeedSeverity, number>, workHours: number): number | null {
  if (workHours <= 0) return null
  const penalty = 3 * counts.minor + 8 * counts.major + 20 * counts.critical
  return Math.max(0, Math.min(100, 100 - (penalty * 100) / workHours))
}
