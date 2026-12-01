import type { UnitLite } from '@fms/shared'

/** Unit sekitar sejauh ini tetap dikirim tiap detik (bisa berpapasan); sisanya cuma titik abu-abu di peta. */
export const NEAR_M = 500
/** Unit jauh dikirim tiap N event `units` (worker kirim tiap detik = tiap 5 detik). */
export const FAR_EVERY = 5

const M_PER_DEG = 111_320

/**
 * Pemilih posisi untuk satu koneksi tablet `ownId`. Event `units` dari worker cuma berisi unit yang berubah, jadi
 * perubahan unit jauh ditampung dulu (yang terbaru per unit) dan dikirim tiap `FAR_EVERY` event; unit sendiri dan
 * unit dalam 500 m dikirim tiap event. Klien menggabung per id (applyLite). `null` = tidak ada yang dikirim.
 */
export function createTabletUnits(ownId: string, initialOwn?: UnitLite) {
  const pending = new Map<string, UnitLite>()
  let own: UnitLite | null = initialOwn ?? null
  let tick = 0
  return (units: UnitLite[]): UnitLite[] | null => {
    for (const u of units) {
      pending.set(u.id, u)
      if (u.id === ownId) own = u
    }
    let out: UnitLite[]
    if (tick++ % FAR_EVERY === 0) out = [...pending.values()]
    else {
      if (!own) return null
      const o = own
      const kx = M_PER_DEG * Math.cos((o.lat * Math.PI) / 180)
      out = [...pending.values()].filter(
        (u) => Math.hypot((u.lon - o.lon) * kx, (u.lat - o.lat) * M_PER_DEG) <= NEAR_M,
      )
    }
    for (const u of out) pending.delete(u.id)
    return out.length > 0 ? out : null
  }
}
