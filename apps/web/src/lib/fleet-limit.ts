import { tr } from './i18n'

/** `waiting` = truk yang sedang menuju fleet itu: ikut dihitung padahal tidak terlihat di isiannya. */
export const fleetLimitMessage = (max: number | string, waiting = 0) =>
  waiting > 0
    ? tr('Satu fleet maksimal {0} hauler, termasuk {1} truk yang sedang menuju fleet ini.', max, waiting)
    : tr('Satu fleet maksimal {0} hauler.', max)

/** Centang awal dialog Aktifkan fleet: truk semodel kalibrasi fleet, berhenti di batas. */
export function initialTrucks(
  trucks: { id: string; modelId: string }[],
  modelId: string,
  max: number,
): string[] {
  return trucks
    .filter((t) => t.modelId === modelId)
    .slice(0, max)
    .map((t) => t.id)
}
