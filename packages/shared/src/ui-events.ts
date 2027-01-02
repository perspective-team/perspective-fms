import type { AlertSeverity, AlertType, UnitActivity, UnitStatus } from './domain-enums'
import type { MaterialColor, MaterialKind } from './material'

/** Posisi ringkas satu unit, kunci dipendekkan supaya payload SSE kecil (target < 8 KB/detik). */
export type UnitLite = {
  id: string
  lat: number
  lon: number
  /** speed km/jam */
  spd: number
  /** heading derajat */
  hdg: number
  st: UnitStatus
  /** kode alasan status (delay_code, mis. "S06"), null kalau tidak ada; selalu dikirim */
  rs: string | null
  act: UnitActivity | null
  /** bermuatan */
  ld: boolean
  /** fleet id atau null */
  fl: string | null
  /** label lokasi manusiawi, contoh "HR-01 KM 3,2" */
  loc?: string
  /** batas speed di posisi sekarang (km/jam) */
  lim?: number | null
  /** sedang overspeed (event) */
  ovs?: boolean
  /** ritase valid shift berjalan (ikut tiap detik supaya kartu Dispatch naik live) */
  rit: number
  /** level tangki (% bulat dari kapasitas model), dari sensor level yang sudah dihaluskan; tidak ada = belum ada bacaan */
  fuel?: number
  /** level tangki (L), dibulatkan ikut `fuel` supaya hanya berubah per 1% */
  fuelL?: number
  /** HM sesudah koreksi control room, dibulatkan 0,1 supaya cuma berubah tiap 6 menit; null = alat belum mengirim HM */
  hm?: number | null
  /** muatan sekarang, null = kosong */
  payload?: number | null
}

export type ClockEvent = {
  simTime: string
  speed: number
  paused: boolean
  weather?: import('./domain-enums').WeatherCondition
}

/** Detail live satu unit (snapshot awal & panel detail). Tidak pernah memuat sim_profile. */
export type UnitLive = UnitLite & {
  cls: string
  modelId: string
  reason: string | null
  operatorId: string | null
  /** true: `operatorId` sedang login (sesi tablet atau simulasi); false: operator roster terjadwal atau null */
  loggedIn: boolean
  /** batas speed di posisi sekarang (km/jam) */
  limit: number | null
  /** sedang overspeed (tingkat event) */
  ovs: boolean
  payload: number | null
  /** fuel rate sekarang (L/jam) */
  fuelLph: number | null
  hm: number | null
  ign: boolean
  zones: string[]
  /** awal status sekarang (ISO) */
  since: string
  /** waktu sampel terakhir (ISO) */
  ts: string
}

export type FleetLive = {
  id: string
  name: string
  /** excavator lama; fleet dikunci front = null */
  loaderId: string | null
  material: string
  active: boolean
  trucks: string[]
  /** truk fleet ini yang sedang breakdown/maintenance: tetap di `trucks`, tidak dihitung di MF/antri */
  outTrucks: string[]
  /** waktu muat & CT tanpa antri yang dipakai (menit), dari ritase shift ini atau kalibrasi */
  loadMin: number
  cycleMinNoQueue: number
  mf: number
  /** antri rata-rata per rit shift ini (menit) */
  queueMin: number
  /** excavator nunggu per siklus (menit, perkiraan) */
  hangMin: number
  ritase: number
  volume: number
  prodPerHour: number
}

export type KpiShift = {
  shiftDate: string
  shiftCode: 'DS' | 'NS'
  shiftName: string
  start: string
  end: string
  /** per material: `label` = nama material, `unit` = label satuan (BCM, ton, WMT) */
  production: Record<
    string,
    {
      actual: number
      target: number
      unit: string
      label: string
      kind: MaterialKind
      sort: number
      color: MaterialColor
      active: boolean
    }
  >
  ritase: number
  units: Record<'operating' | 'delay' | 'standby' | 'breakdown' | 'maintenance' | 'offline', number>
  pa: number | null
  ua: number | null
  eu: number | null
  fuelRatio: Record<string, number | null>
  fuelUsedL: number
  overspeedToday: number
  openAlerts: number
  fleets: FleetLive[]
  updatedAt: string
}

export type AlertLite = {
  id: number
  type: AlertType
  severity: AlertSeverity
  unitId: string | null
  title: string
  message: string | null
  locationLabel: string | null
  status: 'open' | 'acknowledged' | 'in_progress' | 'resolved' | 'dismissed'
  createdAt: string
  targetRoles: string[]
  lat: number | null
  lon: number | null
}

/** Operator yang login di unit berubah (operatorId null = tidak ada operator login). */
export type OperatorChanged = {
  unitId: string
  operatorId: string | null
  operatorName: string | null
  sessionId: number | null
  at: string
}

/** Event yang dikirim ke klien lewat Redis pub/sub `ui:events` lalu SSE. */
export type UiEvent =
  | { type: 'units'; data: UnitLite[] }
  | { type: 'clock'; data: ClockEvent }
  | { type: 'kpi'; data: KpiShift }
  | { type: 'cycle'; data: Record<string, unknown> }
  | { type: 'zone'; data: { unitId: string; geofenceId: string; kind: 'enter' | 'exit'; ts: string } }
  | { type: 'alert'; data: AlertLite }
  | { type: 'alert_updated'; data: AlertLite }
  | { type: 'message'; data: Record<string, unknown> }
  | { type: 'order'; data: Record<string, unknown> }
  | { type: 'order_updated'; data: Record<string, unknown> }
  | { type: 'suggestion'; data: Record<string, unknown> }
  | { type: 'breakdown_updated'; data: Record<string, unknown> }
  | { type: 'operator_changed'; data: OperatorChanged }
  /** P2H dikirim, form bugarnya terisi, disetujui, atau ditolak: antrean Approval P2H dan tablet unit itu ambil ulang. */
  | { type: 'p2h_updated'; data: { unitId: string } }
  /** Operator menekan Shift selesai di tablet (toast control room). */
  | { type: 'shift_ended'; data: { unitId: string; operatorName: string; at: string } }
  /** Data site diubah dari editor/pengaturan: klien ambil ulang data terkait. */
  | {
      type: 'site_changed'
      data: {
        kind:
          | 'geofence'
          | 'route'
          | 'rules'
          | 'access'
          | 'shifts'
          | 'materials'
          | 'fleets'
          | 'road'
          | 'basemap'
          /** status konversi/upload berubah, peta aktif tetap: cuma daftar versi (Site Editor) yang diambil ulang */
          | 'basemap_status'
          | 'overlay'
          /** data shift dikoreksi, ditutup, atau dibuka lagi */
          | 'cutover'
        id?: string
      }
    }

export type UiEventType = UiEvent['type']
