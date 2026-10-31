import type { AlertSeverity, AlertType, UnitActivity, UnitStatus } from './domain-enums'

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
  act: UnitActivity | null
  /** bermuatan */
  ld: boolean
  /** fleet id atau null */
  fl: string | null
}

export type ClockEvent = { simTime: string; speed: number; paused: boolean }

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

/** Event yang dikirim ke klien lewat Redis pub/sub `ui:events` lalu SSE. */
export type UiEvent =
  | { type: 'units'; data: UnitLite[] }
  | { type: 'clock'; data: ClockEvent }
  | { type: 'kpi'; data: Record<string, unknown> }
  | { type: 'cycle'; data: Record<string, unknown> }
  | { type: 'zone'; data: { unitId: string; geofenceId: string; kind: 'enter' | 'exit'; ts: string } }
  | { type: 'alert'; data: AlertLite }
  | { type: 'alert_updated'; data: AlertLite }
  | { type: 'message'; data: Record<string, unknown> }
  | { type: 'order'; data: Record<string, unknown> }
  | { type: 'order_updated'; data: Record<string, unknown> }
  | { type: 'suggestion'; data: Record<string, unknown> }
  | { type: 'breakdown_updated'; data: Record<string, unknown> }

export type UiEventType = UiEvent['type']
