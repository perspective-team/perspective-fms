import type { AccessKey, UnitStatus } from '@fms/shared'
import { localized } from '@/lib/i18n'
import { STATUS_ORDER } from '@/lib/status'

export const UNIT_PERIODS = ['shift', 'today', 'yesterday', '7d', '30d'] as const
export type UnitPeriod = (typeof UNIT_PERIODS)[number]

export const PERIOD_LABEL: Record<UnitPeriod, string> = localized({
  shift: 'Shift ini',
  today: 'Hari ini',
  yesterday: 'Kemarin',
  '7d': '7 hari',
  '30d': '30 hari',
})

export function pickPeriod(raw: string | null): UnitPeriod {
  return UNIT_PERIODS.find((p) => p === raw) ?? 'shift'
}

/** Parameter endpoint riwayat lama (hari kalender) untuk tiap periode. */
export const HISTORY_RANGE: Record<UnitPeriod, { days: number; offset: number }> = {
  shift: { days: 1, offset: 0 },
  today: { days: 1, offset: 0 },
  yesterday: { days: 1, offset: 1 },
  '7d': { days: 7, offset: 0 },
  '30d': { days: 30, offset: 0 },
}

export const UNIT_TABS = ['kinerja', 'fuel', 'keselamatan', 'perawatan', 'riwayat'] as const
export type UnitTab = (typeof UNIT_TABS)[number]

export const TAB_ACCESS: Record<UnitTab, AccessKey> = {
  kinerja: 'production',
  fuel: 'fuel',
  keselamatan: 'safety',
  perawatan: 'maintenance',
  riwayat: 'live',
}

export const TAB_LABEL: Record<UnitTab, string> = localized({
  kinerja: 'Kinerja',
  fuel: 'Fuel',
  keselamatan: 'Keselamatan',
  perawatan: 'Perawatan',
  riwayat: 'Riwayat',
})

export function allowedTabs(keys: readonly AccessKey[]): UnitTab[] {
  return UNIT_TABS.filter((t) => keys.includes(TAB_ACCESS[t]))
}

export function pickTab(raw: string | null, allowed: readonly UnitTab[]): UnitTab | null {
  return allowed.find((t) => t === raw) ?? allowed[0] ?? null
}

export type StatusBox = 'operating' | 'delay' | 'standby' | 'breakdown'

/** Kotak hitungan di atas tabel: maintenance ikut Breakdown, offline tidak masuk kotak mana pun. */
export function statusBox(st: UnitStatus | null | undefined): StatusBox | null {
  if (!st || st === 'offline') return null
  return st === 'maintenance' ? 'breakdown' : st
}

export type ClassChip = 'all' | 'hauler' | 'excavator' | 'support'

export function classChip(cls: string): Exclude<ClassChip, 'all'> {
  return cls === 'dump_truck' ? 'hauler' : cls === 'excavator' ? 'excavator' : 'support'
}

export type UnitListRow = {
  id: string
  cls: string
  status: UnitStatus | null
  operatorName: string | null
  fleetId: string | null
  rit: number | null
  volume: number | null
  hm: number | null
  fuelUsedL: number | null
}

export type UnitFilters = { q: string; cls: ClassChip; fleet: string | null; box: StatusBox | null }
export type SortKey = 'id' | 'status' | 'operator' | 'fleet' | 'rit' | 'volume' | 'hm' | 'fuel'
export type UnitSort = { key: SortKey; dir: 'asc' | 'desc' }

function sortValue(r: UnitListRow, key: SortKey): string | number | null {
  switch (key) {
    case 'id':
      return r.id
    case 'status':
      return r.status === null ? null : STATUS_ORDER.indexOf(r.status)
    case 'operator':
      return r.operatorName
    case 'fleet':
      return r.fleetId
    case 'rit':
      return r.rit
    case 'volume':
      return r.volume
    case 'hm':
      return r.hm
    case 'fuel':
      return r.fuelUsedL
  }
}

const cmp = (a: string | number, b: string | number) =>
  typeof a === 'string' && typeof b === 'string' ? a.localeCompare(b) : Number(a) - Number(b)

/** Urutan id unit setelah disaring. Nilai kosong selalu di akhir, seri diurutkan id naik. */
export function orderUnits(rows: readonly UnitListRow[], f: UnitFilters, s: UnitSort): string[] {
  const q = f.q.trim().toLowerCase()
  const sign = s.dir === 'asc' ? 1 : -1
  return rows
    .filter(
      (r) =>
        (!q || r.id.toLowerCase().includes(q) || (r.operatorName ?? '').toLowerCase().includes(q)) &&
        (f.cls === 'all' || classChip(r.cls) === f.cls) &&
        (f.fleet === null || r.fleetId === f.fleet) &&
        (f.box === null || statusBox(r.status) === f.box),
    )
    .sort((a, b) => {
      const va = sortValue(a, s.key)
      const vb = sortValue(b, s.key)
      if (va === null || vb === null) {
        if (va !== vb) return va === null ? 1 : -1
      } else {
        const c = cmp(va, vb)
        if (c !== 0) return c * sign
      }
      return a.id.localeCompare(b.id)
    })
    .map((r) => r.id)
}
