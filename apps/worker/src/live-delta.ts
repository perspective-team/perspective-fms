import type { UnitLite } from '@fms/shared'

/** Unit diam yang bergeser kurang dari ini (derajat, sekitar 3 m) dianggap tidak pindah: noise GPS tidak dikirim. */
export const STILL_DEG = 3e-5

/**
 * Unit yang perlu dikirim di event `units` detik ini: yang datanya berubah sejak terakhir dikirim (`sent`, diperbarui
 * di sini). Unit yang diam (speed 0 sebelum dan sesudah) dengan geser < `STILL_DEG` memakai posisi & heading lama,
 * jadi unit parkir, tower light, genset tidak mengirim apa pun. Klien sudah punya semua unit dari snapshot SSE.
 */
export function changedUnits(list: UnitLite[], sent: Map<string, UnitLite>): UnitLite[] {
  const out: UnitLite[] = []
  for (const cur of list) {
    const prev = sent.get(cur.id)
    let u = cur
    if (
      prev &&
      prev.spd === 0 &&
      cur.spd === 0 &&
      Math.abs(cur.lat - prev.lat) < STILL_DEG &&
      Math.abs(cur.lon - prev.lon) < STILL_DEG
    )
      u = { ...cur, lat: prev.lat, lon: prev.lon, hdg: prev.hdg }
    if (prev && same(prev, u)) continue
    sent.set(u.id, u)
    out.push(u)
  }
  return out
}

function same(a: UnitLite, b: UnitLite): boolean {
  for (const k in b) {
    const key = k as keyof UnitLite
    if (a[key] !== b[key]) return false
  }
  for (const k in a) if (!(k in b)) return false
  return true
}
