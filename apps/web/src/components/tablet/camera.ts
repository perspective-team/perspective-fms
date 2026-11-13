/**
 * Putaran kamera peta tablet mode "Ikut arah": goyangan heading GPS kecil diabaikan, putaran dihaluskan per waktu
 * (sama halusnya di 20 fps maupun 60 fps).
 */

/** Selisih heading lebih kecil dari ini dianggap goyangan GPS, kamera tidak ikut. */
export const HEADING_DEADBAND_DEG = 8
/** Di bawah speed ini heading GPS tidak bisa dipercaya (unit diam/merayap): arah kamera ditahan. */
export const HEADING_MIN_KMH = 3
/** Konstanta waktu penghalusan: sekitar 63% sisa putaran tertutup tiap TAU_MS. */
const TAU_MS = 350

/** Selisih bertanda dari `from` ke `to` dalam (-180, 180]. */
export function angleDelta(from: number, to: number): number {
  return ((to - from + 540) % 360) - 180
}

/** Arah tujuan kamera berikutnya: ikut heading unit hanya kalau unit jalan dan selisihnya lewat deadband. */
export function followTarget(target: number, hdg: number, spdKmh: number): number {
  if (spdKmh < HEADING_MIN_KMH) return target
  return Math.abs(angleDelta(target, hdg)) > HEADING_DEADBAND_DEG ? hdg : target
}

/** Satu langkah putaran kamera menuju `target` setelah `dtMs` (penghalusan eksponensial, tidak bergantung fps). */
export function easeBearing(bearing: number, target: number, dtMs: number): number {
  const k = 1 - Math.exp(-Math.max(0, dtMs) / TAU_MS)
  return (bearing + angleDelta(bearing, target) * k + 360) % 360
}
