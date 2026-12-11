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

/** Rute fleet (haul/return) seperti tersimpan di tabel `route`. */
export type FleetRouteDef = {
  id: string
  fromNode: string
  toNode: string
  edges: { edge: string; dir: 'forward' | 'reverse' }[]
  lengthM: number
}

/** Definisi fleet untuk simulator. */
export type SimFleetDef = {
  id: string
  name: string
  /** excavator lama (riwayat). Fleet dikunci front: null, waktu muat dari `calibration.load_min`. */
  loaderId: string | null
  material: string
  active: boolean
  loadGeofenceId: string | null
  dumpGeofenceId: string | null
  loadNode: string
  dumpNode: string
  haul: FleetRouteDef
  ret: FleetRouteDef
  calibration: FleetCalibration
}

/**
 * Data fleet yang dibaca simulator (database di produksi, file di tes dan `sim-check`).
 * `assignments`: dump truck -> fleet assignment terbuka. `payloads`: model -> material -> payload.
 */
export type FleetWorldData = {
  fleets: SimFleetDef[]
  assignments: Record<string, string | null>
  payloads: Record<string, Record<string, number>>
  /** dump truck -> simpul titik buang khusus (`fleet_assignment.dump_geofence_id`); tidak ada = titik buang fleet */
  dumpOverrides?: Record<string, string>
  /** Jaringan jalan dari DB (termasuk jalan editor). Tidak ada = simulator pakai graf file. */
  roads?: SimRoadData
}

/** Ruas + simpul jalan untuk graf simulator (bentuknya = `EdgeInput[]` / `NodeInput[]` di domain). */
export type SimRoadData = {
  edges: {
    id: string
    road: string
    road_name: string
    from_node: string
    to_node: string
    kind: string
    length_m: number
    speed_limit_kmh: number
    grade_pct: number | null
    two_way: boolean
    active: boolean
    coordinates: [number, number][]
  }[]
  nodes: { id: string; kind: string; name: string; coordinates: [number, number] }[]
  /** rambu batas speed aktif (bentuknya = `SpeedSign[]` di domain) */
  signs?: {
    id: string
    segmentId: string
    offsetM: number
    direction: 'forward' | 'reverse' | 'both'
    kmh: number
  }[]
}
