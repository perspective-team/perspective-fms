import type { TabletState } from './types'

export type Ritase = TabletState['ritaseToday']

/** Bagian event `cycle` yang dipakai tablet. Angkanya hitungan DB, jadi mengganti, bukan menambah. */
export type TripEvent = {
  unitId: string
  status: string
  operatorId?: string | null
  shiftDate?: string
  shiftCode?: 'DS' | 'NS'
  operatorRit?: number | null
  operatorDayRit?: number | null
  unitDayRit?: number | null
}

/**
 * Hitungan sesudah satu ritase unit ini. null = bukan urusan layar ini: ritase tidak valid, telat dari hari produksi
 * lain, atau ritase orang lain di hari yang belum tampil (state diambil ulang di `resetAt`).
 * `mine` = ritase operator yang login, boleh diumumkan.
 */
export function afterTrip(
  cur: Ritase | null,
  ev: TripEvent,
  me: { unitId: string; operatorId: string | undefined },
): { rit: Ritase; mine: boolean } | null {
  if (!cur || ev.unitId !== me.unitId || ev.status !== 'valid' || !ev.shiftDate || !ev.shiftCode) return null
  if (ev.shiftDate < cur.shiftDate) return null
  const unitDay = ev.unitDayRit ?? cur.unitDay
  const mine = ev.operatorId != null && ev.operatorId === me.operatorId
  if (!mine) return ev.shiftDate === cur.shiftDate ? { rit: { ...cur, unitDay }, mine } : null
  const next = {
    ...cur,
    shiftDate: ev.shiftDate,
    operatorDay: ev.operatorDayRit ?? cur.operatorDay,
    unitDay,
  }
  // "DS" < "NS", jadi tanggal + kode urut waktu. Ritase telat dari shift 1 cuma menaikkan total sehari.
  const older = `${ev.shiftDate}|${ev.shiftCode}` < `${cur.shiftDate}|${cur.shiftCode}`
  if (older) return { rit: next, mine }
  return {
    rit: { ...next, shiftCode: ev.shiftCode, operatorShift: ev.operatorRit ?? cur.operatorShift },
    mine,
  }
}
