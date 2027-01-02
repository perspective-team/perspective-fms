/** Filter halaman Safety, dipakai layar dan export Excel. Murni supaya bisa dites tanpa React. */
import { tr } from '@/lib/i18n'
import { matchesQuery } from '@/lib/matches-query'

export const SEVERITIES = ['minor', 'major', 'critical'] as const
export type Severity = (typeof SEVERITIES)[number]

// tindak lanjut: new & acknowledged sama-sama belum ditindak (tombol bina/tutup masih tampil)
export const FOLLOW_UP = [
  { key: 'open', label: () => tr('Belum ditindak'), statuses: ['new', 'acknowledged'] },
  { key: 'coached', label: () => tr('Sudah dibina'), statuses: ['coached'] },
  { key: 'closed', label: () => tr('Ditutup'), statuses: ['closed'] },
] as const
export type FollowUp = (typeof FOLLOW_UP)[number]['key']

export type SafetyFilter = { sev: Severity | 'all'; follow: FollowUp | 'all'; unit: string; q: string }

type Event = {
  unitId: string
  operatorName: string | null
  locationLabel: string | null
  severity: Severity
  status: string
}

export function filterEvents<T extends Event>(events: readonly T[], f: SafetyFilter): T[] {
  const statuses: readonly string[] | undefined = FOLLOW_UP.find((x) => x.key === f.follow)?.statuses
  return events.filter(
    (e) =>
      (f.sev === 'all' || e.severity === f.sev) &&
      (!statuses || statuses.includes(e.status)) &&
      (f.unit === 'all' || e.unitId === f.unit) &&
      matchesQuery(f.q, e.operatorName, e.unitId, e.locationLabel),
  )
}

/** Skor operator cuma ikut kotak cari: cocok lewat nama/crew, atau lewat unit/lokasi kejadian miliknya. */
export function filterOperators<T extends { name: string; crew: string }>(
  operators: readonly T[],
  events: readonly Event[],
  q: string,
): T[] {
  const hay = new Map<string, string>()
  for (const e of events)
    if (e.operatorName)
      hay.set(e.operatorName, `${hay.get(e.operatorName) ?? ''} ${e.unitId} ${e.locationLabel ?? ''}`)
  return operators.filter((o) => matchesQuery(q, o.name, `Crew ${o.crew}`, hay.get(o.name)))
}
