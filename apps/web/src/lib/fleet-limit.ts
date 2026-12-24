/** Hauler terbanyak per fleet: Setting fleet, import, dan aktivasi. Ganti angka = ganti juga kuncinya di i18n/en.ts. */
export const MAX_FLEET_TRUCKS = 60
export const FLEET_LIMIT_MESSAGE = `Satu fleet maksimal ${MAX_FLEET_TRUCKS} hauler.`

/** Centang awal dialog Aktifkan fleet: truk semodel kalibrasi fleet, berhenti di batas. */
export function initialTrucks(trucks: { id: string; modelId: string }[], modelId: string): string[] {
  return trucks
    .filter((t) => t.modelId === modelId)
    .slice(0, MAX_FLEET_TRUCKS)
    .map((t) => t.id)
}
