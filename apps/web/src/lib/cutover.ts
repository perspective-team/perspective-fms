/** Hitungan dan teks halaman Cutover shift (murni, dites di cutover.test.ts). */
import { fmtNumber, fmtTime, siteMinuteOfDay, unitLabel } from '@fms/domain'
import type { MaterialUnit, UnitStatus } from '@fms/shared'
import type { overview, unitStates, unitTrips } from '@/server/modules/cutover/cutover.service'
import { localized, tr } from './i18n'
import { STATUS_LABEL } from './status'

type Json<T> = T extends Date
  ? string
  : T extends (infer U)[]
    ? Json<U>[]
    : T extends object
      ? { [K in keyof T]: Json<T[K]> }
      : T

export type CutoverData = Json<Awaited<ReturnType<typeof overview>>>
export type Trip = Json<Awaited<ReturnType<typeof unitTrips>>>[number]
export type StateInterval = Json<Awaited<ReturnType<typeof unitStates>>>[number]
export type CutoverSession = CutoverData['sessions'][number]
export type Correction = CutoverData['history'][number]
export type ShiftOption = {
  shiftDate: string
  shiftCode: 'DS' | 'NS'
  name: string
  start: string
  end: string
  ended: boolean
  closedAt: string | null
  closedBy: string | null
}
export type ShiftRange = Pick<ShiftOption, 'shiftDate' | 'shiftCode'> & { start: string; end: string }

const counted = (t: Pick<Trip, 'status'>) => t.status !== 'suspect'

/** Total muatan per satuan: material BCM dan ton tidak dijumlahkan jadi satu angka. */
export function volumeText(trips: readonly Pick<Trip, 'status' | 'payload' | 'materialUnit'>[]): string {
  const by = new Map<string, number>()
  for (const t of trips.filter(counted)) by.set(t.materialUnit, (by.get(t.materialUnit) ?? 0) + t.payload)
  return [...by].map(([u, v]) => `${fmtNumber(v, 1)} ${unitLabel(u as MaterialUnit)}`).join(' + ') || '-'
}

export function unitRows(d: Pick<CutoverData, 'units' | 'trips'>) {
  const by = new Map<string, Trip[]>(d.units.map((u) => [u.unitId, []]))
  for (const t of d.trips) by.get(t.unitId)?.push(t)
  return d.units.map((u) => {
    const trips = by.get(u.unitId) ?? []
    return {
      ...u,
      ritase: trips.filter(counted).length,
      suspect: trips.filter((t) => !counted(t)).length,
      volume: trips.filter(counted).reduce((a, t) => a + t.payload, 0),
      volumeText: volumeText(trips),
    }
  })
}
export type UnitRow = ReturnType<typeof unitRows>[number]

/**
 * Ritase per login: ritase masuk ke sesi operator dan unit yang sama, yang loginnya terakhir sebelum jam buang.
 * Ritase tanpa sesi login tetap tampil di baris sendiri, jadi jumlahnya selalu sama dengan ritase shift.
 */
export function loginRows(d: Pick<CutoverData, 'sessions' | 'trips'>) {
  const rows = d.sessions.map((s) => ({ key: String(s.id), session: s as CutoverSession | null, ...s }))
  const trips = new Map<string, Trip[]>(rows.map((r) => [r.key, []]))
  const orphans: typeof rows = []
  for (const t of d.trips.filter(counted)) {
    const mine = rows.filter((r) => r.unitId === t.unitId && r.operatorId === t.operatorId)
    const match = mine.findLast((r) => Date.parse(r.loginAt) <= Date.parse(t.dumpEndAt)) ?? mine[0]
    const key = match?.key ?? `x:${t.unitId}:${t.operatorId ?? ''}`
    if (!match && !trips.has(key)) {
      trips.set(key, [])
      orphans.push({
        key,
        session: null,
        id: 0,
        unitId: t.unitId,
        operatorId: t.operatorId ?? '',
        operatorName: t.operatorName ?? '',
        loginAt: '',
        logoutAt: null,
        hmLogin: null,
        hmLogout: null,
      })
    }
    trips.get(key)?.push(t)
  }
  return [...rows, ...orphans].map((r) => {
    const own = trips.get(r.key) ?? []
    return {
      ...r,
      ritase: own.length,
      volume: own.reduce((a, t) => a + t.payload, 0),
      volumeText: volumeText(own),
    }
  })
}
export type LoginRow = ReturnType<typeof loginRows>[number]

/** Jam `HH:MM` di dalam shift jadi waktu utuh (shift malam lewat tengah malam). Di luar shift: null. */
export function timeInShift(s: Pick<ShiftRange, 'start' | 'end'>, clock: string, end = false): Date | null {
  const m = /^(\d{2}):(\d{2})$/.exec(clock)
  if (!m) return null
  const start = new Date(s.start)
  const gap = (Number(m[1]) * 60 + Number(m[2]) - Math.floor(siteMinuteOfDay(start)) + 1440) % 1440
  // shift 12 jam mulai dan selesai di angka yang beda, tapi jam mulai yang diketik sebagai akhir = di luar shift
  const at = new Date(start.getTime() + gap * 60_000)
  if (end && gap === 0) return null
  return at.getTime() <= Date.parse(s.end) ? at : null
}

export const clockOf = (iso: string) => {
  const min = Math.floor(siteMinuteOfDay(new Date(iso)))
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
}

const FIELD: Record<string, string> = localized({
  operatorId: 'Operator',
  materialCode: 'Material',
  payload: 'Payload',
  loadGeofenceId: 'Front loading',
  dumpGeofenceId: 'Dumping',
  liters: 'Fuel',
  hmLogin: 'HM awal',
  hmLogout: 'HM akhir',
  dumpEndAt: 'Jam buang',
})

/** id -> nama untuk operator, geofence, dan kode alasan. */
export type Names = ReadonlyMap<string, string>
type Rec = Record<string, unknown>
const rec = (v: unknown): Rec => (v && typeof v === 'object' ? (v as Rec) : {})

function valueText(key: string, v: unknown, names: Names): string {
  if (v == null || v === '') return '-'
  if (key === 'dumpEndAt') return fmtTime(String(v))
  if (typeof v === 'number') return fmtNumber(v, 1)
  return names.get(String(v)) ?? String(v)
}

function statusText(v: Rec, names: Names): string {
  const reason = v.reasonCode ? ` ${names.get(String(v.reasonCode)) ?? v.reasonCode}` : ''
  const range = v.from && v.to ? `, ${fmtTime(String(v.from))} - ${fmtTime(String(v.to))}` : ''
  return `${STATUS_LABEL[v.status as UnitStatus] ?? v.status}${reason}${range}`
}

/** Satu koreksi di Riwayat: nilai sebelum dan sesudah, cuma yang berubah. */
export function changeText(
  c: Pick<Correction, 'action' | 'data'>,
  names: Names,
): { from: string; to: string } {
  const { from, to } = c.data
  if (c.action === 'cutover_status') {
    const list = (Array.isArray(from) ? from : []).map((x) => statusText(rec(x), names))
    return { from: list.join('; ') || '-', to: statusText(rec(to), names) }
  }
  if (c.action === 'cutover_cycle_void' || c.action === 'cutover_cycle_accept') {
    const at = valueText('dumpEndAt', rec(to).dumpEndAt, names)
    const [yes, no] = [tr('Ritase {0} dihitung', at), tr('Ritase {0} tidak dihitung', at)]
    return c.action === 'cutover_cycle_void' ? { from: yes, to: no } : { from: no, to: yes }
  }
  const a = rec(from)
  const b = rec(to)
  const keys = Object.keys(FIELD).filter((k) => k in b && a[k] !== b[k])
  const text = (r: Rec) => keys.map((k) => `${FIELD[k]} ${valueText(k, r[k], names)}`).join(', ') || '-'
  return { from: from ? text(a) : '-', to: text(b) }
}
