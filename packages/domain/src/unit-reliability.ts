// MTBF/MTTR per unit. `workS` = detik kerja (operating + delay), dihitung pemanggil; di sini cuma dibagi.
export type RepairSpan = { reportedAt: number; resolvedAt: number | null }
export type UnitReliability = { count: number; mtbfH: number | null; mttrH: number | null }

const H = 3_600_000

export function unitReliability(workS: number, repairs: readonly RepairSpan[]): UnitReliability {
  const count = repairs.length
  const done = repairs.filter((r) => r.resolvedAt != null)
  const mttrH = done.length
    ? done.reduce((s, r) => s + Math.max(0, (r.resolvedAt as number) - r.reportedAt), 0) / done.length / H
    : null
  return { count, mtbfH: count > 0 ? workS / 3600 / count : null, mttrH }
}
