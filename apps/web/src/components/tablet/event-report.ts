import { matchesQuery } from '@/components/shell/search-input'
import { tr } from '@/lib/i18n'

/** Alasan Standby dan Delay yang dipilih operator sendiri di tablet (sisanya diisi sistem, mis. S04, S06, D01). */
export const STANDBY_CODES = ['S01', 'S11', 'S12', 'S13', 'S14']
export const DELAY_CODES = ['D03', 'D04', 'D05', 'D06']

/** Idle = problem produktivitas (lembar remarks site). Disimpan sebagai status delay dengan kode F/R/P. */
export const IDLE_GROUPS = [
  { prefix: 'F', label: 'Front', short: 'F' },
  { prefix: 'R', label: 'Jalan|road', short: 'R' },
  { prefix: 'P', label: 'Disposal', short: 'D' },
] as const
export type IdleGroup = (typeof IDLE_GROUPS)[number]

/** Kode tampil seperti lembar site: F01 jadi F1, P03 jadi D3. */
export function idleLabel(code: string) {
  const g = IDLE_GROUPS.find((x) => x.prefix === code[0])
  return g ? `${g.short}${Number(code.slice(1))}` : code
}

export type ReasonOption = { code: string; category: string; name: string; pinned: boolean; uses: number }

/** Urutan lembar Laporan Event: disematkan dulu, lalu paling sering dipakai unit ini, lalu kode. */
export function rankReasons<T extends Pick<ReasonOption, 'code' | 'pinned' | 'uses'>>(list: T[]): T[] {
  return [...list].sort(
    (a, b) => Number(b.pinned) - Number(a.pinned) || b.uses - a.uses || a.code.localeCompare(b.code),
  )
}

/** Semua alasan yang bisa dipilih operator (Standby, Delay, Idle F/R/P), sudah diurutkan. */
export function selectableReasons<T extends ReasonOption>(list: T[]): T[] {
  return rankReasons(
    list.filter(
      (c) =>
        STANDBY_CODES.includes(c.code) ||
        DELAY_CODES.includes(c.code) ||
        IDLE_GROUPS.some((g) => c.code.startsWith(g.prefix)),
    ),
  )
}

/** Status yang disimpan untuk alasan itu: kode S = standby, sisanya (D, F, R, P) = delay. */
export function reasonStatus(c: Pick<ReasonOption, 'category'>): 'standby' | 'delay' {
  return c.category === 'standby' ? 'standby' : 'delay'
}

/** Cari alasan: semua kata harus cocok dengan kode, nama, label idle (F1, D3), atau nama grup. */
export function searchReasons<T extends ReasonOption>(list: T[], q: string): T[] {
  return list.filter((c) => {
    const g = IDLE_GROUPS.find((x) => x.prefix === c.code[0])
    return matchesQuery(q, c.code, c.name, g ? `${idleLabel(c.code)} idle ${tr(g.label)}` : c.category)
  })
}
