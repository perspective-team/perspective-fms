/**
 * Kontrak data fleet bersama: kalibrasi (`fleets.json > calibration`, kolom `fleet.calibration`)
 * dan data fleet yang dibaca simulator dari database atau file.
 */

/** Angka perencanaan fleet. Key snake_case persis `fleets.json > calibration`. */
export type FleetCalibration = {
  truck_model: string
  trucks: number
  passes_per_truck: number
  haul_km: number
  load_min: number
  haul_loaded_min: number
  dump_min: number
  return_empty_min: number
  cycle_time_min_no_queue: number
  match_factor: number
  queue_min_per_cycle_est: number
  loader_hang_min_per_truck_cycle_est: number
  productivity_per_hour: number
  unit: string
  per_shift_est: number
  ritase_per_truck_per_shift: number
  fuel_ratio_est: number | null
  note: string
}
