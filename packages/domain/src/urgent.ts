/**
 * Request material (processor darurat): target opsional dalam ritase atau volume (satuan material, BCM atau ton,
 * sama dengan laporan produksi). Begitu target tercapai sejak request dinyalakan, worker menonaktifkannya.
 */
export const URGENT_TARGET_UNITS = ['rit', 'volume'] as const
export type UrgentTargetUnit = (typeof URGENT_TARGET_UNITS)[number]
export type UrgentTarget = { unit: UrgentTargetUnit; value: number }
export type UrgentProgress = { rit: number; volume: number }

/** Target dari `geofence.props.target` (jsonb, bisa rusak atau kosong): null kalau tidak valid. */
export function parseUrgentTarget(v: unknown): UrgentTarget | null {
  if (!v || typeof v !== 'object') return null
  const t = v as { unit?: unknown; value?: unknown }
  if (!URGENT_TARGET_UNITS.includes(t.unit as UrgentTargetUnit)) return null
  const value = Number(t.value)
  if (!Number.isFinite(value) || value <= 0) return null
  return { unit: t.unit as UrgentTargetUnit, value }
}

/** Sudah tercapai? Ritase dibandingkan bulat, volume dengan toleransi pembulatan payload (0,01). */
export function urgentTargetMet(t: UrgentTarget, done: UrgentProgress): boolean {
  return t.unit === 'rit' ? done.rit >= t.value : done.volume >= t.value - 0.005
}

/** Persen capaian 0..100 (dibulatkan ke bawah, 100 cuma kalau benar-benar tercapai). */
export function urgentProgressPct(t: UrgentTarget, done: UrgentProgress): number {
  if (urgentTargetMet(t, done)) return 100
  const got = t.unit === 'rit' ? done.rit : done.volume
  return Math.min(99, Math.max(0, Math.floor((got / t.value) * 100)))
}
