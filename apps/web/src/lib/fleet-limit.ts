import { tr } from './i18n'

export const fleetLimitMessage = (max: number | string) => tr('Satu fleet maksimal {0} hauler.', max)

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
