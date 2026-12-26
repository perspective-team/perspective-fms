import { tr } from './i18n'

/** `waiting` = truk yang sedang menuju fleet itu: ikut dihitung padahal tidak terlihat di isiannya. */
export const fleetLimitMessage = (max: number | string, waiting = 0) =>
  waiting > 0
    ? tr('Satu fleet maksimal {0} hauler, termasuk {1} truk yang sedang menuju fleet ini.', max, waiting)
    : tr('Satu fleet maksimal {0} hauler.', max)

/** Isian Batas hauler belum disimpan? null = belum disentuh, "060" sama dengan 60, kosong tetap dihitung. */
export const limitUnsaved = (text: string | null, stored: number | undefined) =>
  text !== null && (text === '' || Number(text) !== stored)

/** Centang awal dialog Aktifkan fleet: truk semodel kalibrasi fleet, berhenti di sisa tempat (`room`). */
export function initialTrucks(
  trucks: { id: string; modelId: string }[],
  modelId: string,
  room: number,
): string[] {
  return trucks
    .filter((t) => t.modelId === modelId)
    .slice(0, Math.max(0, room))
    .map((t) => t.id)
}
