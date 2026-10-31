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

/** Indikasi sensor dimanipulasi: aliran balik >= rasio x aliran masuk saat mesin jelas bekerja. */
export function isTamperSuspect(
  fuelInLph: number,
  fuelOutLph: number,
  working: boolean,
  tamperReturnRatio = 0.98,
): boolean {
  return working && fuelInLph > 1 && fuelOutLph >= fuelInLph * tamperReturnRatio
}
