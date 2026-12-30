import {
  type AccessKey,
  isHauler,
  isLoader,
  type UnitActivity,
  type UnitLive,
  type UnitStatus,
} from '@fms/shared'
import { localized, tr } from '@/lib/i18n'
import { defaultShortcuts, type PeriodValue, rangeError } from '@/lib/period-range'
import { ACTIVITY_LABEL, STATUS_ORDER } from '@/lib/status'

/**
 * Periode detail unit dari URL (`period`, `fromAt`, `toAt`). Tanpa periode atau rusak = Shift ini.
 * Tautan lama (`yesterday`, `7d`, `30d`, `mtd`) jadi rentang custom lewat jalan pintas yang sama.
 * Hasilnya bergantung `now`: pemanggil menyimpannya per isi URL supaya queryKey tidak berubah tiap render.
 */
export function pickPeriod(sp: URLSearchParams, now: Date): PeriodValue {
  const p = sp.get('period')
  if (p === 'today') return { preset: 'today' }
  if (p === 'custom') {
    const from = new Date(sp.get('fromAt') ?? '')
    const to = new Date(sp.get('toAt') ?? '')
    return rangeError(from, to, now) ? { preset: 'shift' } : { preset: 'custom', from, to }
  }
  const s = defaultShortcuts(now).find((x) => x.key === p)
  return s ? { preset: 'custom', from: s.from, to: s.to } : { preset: 'shift' }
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
  kinerja: 'Performance',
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

export const STATUS_BOXES = ['operating', 'delay', 'standby', 'breakdown'] as const
export type StatusBox = (typeof STATUS_BOXES)[number]

/** Kotak hitungan di atas tabel: maintenance ikut Breakdown, offline tidak masuk kotak mana pun. */
export function statusBox(st: UnitStatus | null | undefined): StatusBox | null {
  if (!st || st === 'offline') return null
  return st === 'maintenance' ? 'breakdown' : st
}

/** Aktivitas yang memang berarti unit diam (alasan wajar speed 0 saat Operasi). */
const STATIONARY: readonly UnitActivity[] = [
  'loading',
  'queue_load',
  'dumping',
  'queue_dump',
  'spotting',
  'working',
  'parked',
]

/** Alasan unit diam: aktivitas diam, kode delay (status Delay), atau `unknown` (mis. sedang jalan tapi speed 0). */
export type StopReason = UnitActivity | 'delay' | 'unknown'

/**
 * Alasan unit diam saat seharusnya bekerja: speed 0 (worker membulatkan ke km/jam) dengan status Operasi atau
 * Delay. Null kalau unit bergerak, atau statusnya lain (Standby, Breakdown, Offline tidak dihitung).
 */
export function stopReason(u: {
  st?: UnitStatus | null
  spd?: number | null
  act?: UnitActivity | null
}): StopReason | null {
  if (u.spd == null || u.spd >= 1) return null
  if (u.st === 'delay') return 'delay'
  if (u.st !== 'operating') return null
  return u.act && STATIONARY.includes(u.act) ? u.act : 'unknown'
}

/** Teks alasan diam untuk tabel. Delay: null, karena lencana status sudah menampilkan kode dan nama delay. */
export function stopLabel(r: StopReason): string | null {
  if (r === 'delay') return null
  return r === 'unknown' ? tr('Berhenti tanpa alasan') : ACTIVITY_LABEL[r]
}

/**
 * Awal unit diam (ms jam site) setelah data baru masuk. Tetap selama unit masih diam walau alasannya berganti
 * (antri muat lalu muat = satu kali diam). Data pertama: pakai awal status/aktivitas (`since`) kalau alasannya
 * aktivitas diam atau delay, karena unit pasti diam sejak itu; selain itu mulai dihitung dari `now`.
 */
export function nextStopStart(
  prev: number | undefined,
  reason: StopReason | null,
  now: number,
  since?: string,
): number | undefined {
  if (reason === null) return undefined
  if (prev !== undefined) return prev
  const s = since && reason !== 'unknown' ? Date.parse(since) : Number.NaN
  return Number.isNaN(s) ? now : Math.min(s, now)
}

export const CLASS_CHIPS = ['all', 'hauler', 'excavator', 'support'] as const
export type ClassChip = (typeof CLASS_CHIPS)[number]

/** Chip `excavator` = semua alat muat (excavator + wheel loader). */
export function classChip(cls: string): Exclude<ClassChip, 'all'> {
  return isHauler(cls) ? 'hauler' : isLoader(cls) ? 'excavator' : 'support'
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
  /** diam saat Operasi/Delay (lihat `stopReason`) */
  stopped?: boolean
}

export type UnitFilters = {
  q: string
  cls: ClassChip
  fleet: string | null
  box: StatusBox | null
  /** cuma unit yang diam saat operasi */
  stopped?: boolean
}
export const SORT_KEYS = ['id', 'status', 'operator', 'fleet', 'rit', 'volume', 'hm', 'fuel'] as const
export type SortKey = (typeof SORT_KEYS)[number]
export type UnitSort = { key: SortKey; dir: 'asc' | 'desc' }

type Summary = { volume: number | null; hmLast: number | null; fuelUsedL: number | null }

/** Baris daftar unit untuk disaring dan diurutkan, dipakai layar dan export Excel. */
export const unitListRows = (
  master: readonly { id: string; cls: string; fleetId: string | null }[],
  live: (id: string) => Partial<UnitLive> | undefined,
  summary: ReadonlyMap<string, Summary>,
  names: ReadonlyMap<string, string>,
): UnitListRow[] =>
  master.map((u) => {
    const l = live(u.id)
    const s = summary.get(u.id)
    return {
      id: u.id,
      cls: u.cls,
      status: l?.st ?? null,
      operatorName: l?.loggedIn && l.operatorId ? (names.get(l.operatorId) ?? l.operatorId) : null,
      fleetId: l ? (l.fl ?? null) : u.fleetId,
      rit: isLoader(u.cls) ? null : (l?.rit ?? null),
      volume: s?.volume ?? null,
      hm: l?.hm ?? s?.hmLast ?? null,
      fuelUsedL: s?.fuelUsedL ?? null,
      stopped: l !== undefined && stopReason(l) !== null,
    }
  })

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
        (f.box === null || statusBox(r.status) === f.box) &&
        (!f.stopped || r.stopped === true),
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
