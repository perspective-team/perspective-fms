import type { UnitLite } from '@fms/shared'

/** Unit sekitar sejauh ini tetap dikirim tiap detik (bisa berpapasan); sisanya cuma titik abu-abu di peta. */
export const NEAR_M = 500
/** Unit jauh dikirim tiap N event `units` (worker kirim tiap detik = tiap 5 detik). */
export const FAR_EVERY = 5

const M_PER_DEG = 111_320

/**
 * Posisi unit untuk tablet `ownId` pada event `units` ke-`tick`: unit sendiri dan unit dalam 500 m tiap detik,
 * semua unit tiap 5 detik. Klien menggabung per id (applyLite), jadi subset aman. `null` = tidak ada yang dikirim.
 */
export function tabletUnits(units: UnitLite[], ownId: string, tick: number): UnitLite[] | null {
  if (tick % FAR_EVERY === 0) return units
  const own = units.find((u) => u.id === ownId)
  if (!own) return null
  const kx = M_PER_DEG * Math.cos((own.lat * Math.PI) / 180)
  const near = units.filter(
    (u) => Math.hypot((u.lon - own.lon) * kx, (u.lat - own.lat) * M_PER_DEG) <= NEAR_M,
  )
  return near
}
