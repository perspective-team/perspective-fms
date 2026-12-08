/** Sorotan berdenyut untuk fitur terpilih di peta: terang-redup ~1,2 s per siklus, lewat paint property. */
import type { Map as MlMap } from 'maplibre-gl'

export const PULSE_PERIOD_MS = 1200
const PULSE_FRAME_MS = 1000 / 20

/** Tingkat denyut 0..1 (mulus, kosinus) pada waktu `now` ms. */
export function pulseLevel(now: number, periodMs = PULSE_PERIOD_MS): number {
  return 0.5 - 0.5 * Math.cos(((now % periodMs) / periodMs) * 2 * Math.PI)
}

export type PulseProp = { layer: string; prop: string; lo: number; hi: number }

/**
 * Animasikan paint property di antara `lo` dan `hi`, maksimal 20 fps. Kembalikan fungsi berhenti.
 * prefers-reduced-motion: langsung statis di `hi`.
 */
export function startPulse(m: MlMap, props: PulseProp[]): () => void {
  const set = (t: number) => {
    for (const p of props) m.setPaintProperty(p.layer, p.prop, p.lo + (p.hi - p.lo) * t)
  }
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    set(1)
    return () => {}
  }
  let raf = 0
  let last = 0
  const tick = (now: number) => {
    raf = requestAnimationFrame(tick)
    if (now - last < PULSE_FRAME_MS) return
    last = now
    set(pulseLevel(now))
  }
  raf = requestAnimationFrame(tick)
  return () => cancelAnimationFrame(raf)
}

/** Ada request material aktif di koleksi geofence ini? (dipakai untuk menyalakan denyut garisnya) */
export function hasActiveUrgent(
  fc: { features: { properties: Record<string, unknown> | null }[] } | null,
): boolean {
  return !!fc?.features.some((f) => f.properties?.urgent === true && f.properties?.isActive === true)
}

/** Denyut garis request material di `layer`, cuma kalau ada yang aktif. Kembalikan fungsi berhenti. */
export function startUrgentPulse(
  m: MlMap,
  layer: string,
  fc: Parameters<typeof hasActiveUrgent>[0],
): () => void {
  if (!m.getLayer(layer) || !hasActiveUrgent(fc)) return () => {}
  return startPulse(m, [{ layer, prop: 'line-opacity', lo: 0.35, hi: 1 }])
}
