/** Rumus BBM. Lihat docs/03-domain-mining.md bagian 6. */

/** Fuel ratio = liter / produksi (L/BCM atau L/ton). */
export function fuelRatio(liters: number, volume: number): number | null {
  return volume > 0 ? liters / volume : null
}

/** Fuel rate (L/jam) = BBM terbakar / jam mesin hidup. */
export function fuelRateLph(usedLiters: number, engineSeconds: number): number | null {
  return engineSeconds > 0 ? usedLiters / (engineSeconds / 3600) : null
}

/** Selisih rekonsiliasi isi ulang (%): (liter_isi - liter_terbakar) / liter_isi x 100. */
export function refuelDeviationPct(refuelLiters: number, consumedLiters: number): number | null {
  return refuelLiters > 0 ? ((refuelLiters - consumedLiters) / refuelLiters) * 100 : null
}

/** Deviasi fuel rate aktual terhadap standar model (%). */
export function standardDeviationPct(actualLph: number, standardLph: number): number | null {
  return standardLph > 0 ? ((actualLph - standardLph) / standardLph) * 100 : null
}

/** BBM terbakar dari flow meter diferensial (L/jam). */
export function burnedLph(fuelInLph: number, fuelOutLph: number): number {
  return Math.max(0, fuelInLph - fuelOutLph)
}

/** Level tangki di bawah ini (%) dianggap rendah: sama dengan pemicu isi ulang di simulator. */
export const FUEL_LOW_PCT = 25

/** Level tangki hasil penghalusan: liter + waktu sampel terakhir (epoch ms). */
export type FuelLevelState = { l: number; ts: number }

/**
 * Haluskan bacaan sensor level tangki (solar bergoyang saat unit jalan): EMA berbasis waktu, konstanta `tauS` detik.
 * Sampel telat/duplikat (ts <= sebelumnya) diabaikan. Lompatan > `jumpFrac` x tangki (isi ulang, atau data
 * kembali setelah lama putus) langsung dipakai supaya level tidak merayap naik beberapa menit.
 */
export function smoothFuelLevel(
  prev: FuelLevelState | null | undefined,
  rawL: number,
  ts: number,
  tankL: number,
  tauS = 60,
  jumpFrac = 0.1,
): FuelLevelState {
  if (!prev) return { l: rawL, ts }
  if (ts <= prev.ts) return prev
  if (Math.abs(rawL - prev.l) > tankL * jumpFrac) return { l: rawL, ts }
  const alpha = 1 - Math.exp(-(ts - prev.ts) / 1000 / tauS)
  return { l: prev.l + alpha * (rawL - prev.l), ts }
}

/**
 * Level tangki untuk tampilan live: persen bulat 0..100 dan liter yang ikut dibulatkan ke persen itu, supaya
 * angka hanya berubah per 1% (bukan tiap detik) dan delta live tidak terkirim terus. `null` kalau kapasitas tidak diketahui.
 */
export function fuelLevelView(
  l: number,
  tankL: number | null | undefined,
): { pct: number; liters: number } | null {
  if (!tankL || tankL <= 0) return null
  const pct = Math.round(Math.min(100, Math.max(0, (l / tankL) * 100)))
  return { pct, liters: Math.round((pct / 100) * tankL) }
}

/** Indikasi sensor dimanipulasi: aliran balik >= rasio x aliran masuk saat mesin jelas bekerja. */
export function isTamperSuspect(
  fuelInLph: number,
  fuelOutLph: number,
  working: boolean,
  tamperReturnRatio = 0.98,
): boolean {
  return working && fuelInLph > 1 && fuelOutLph >= fuelInLph * tamperReturnRatio
}
