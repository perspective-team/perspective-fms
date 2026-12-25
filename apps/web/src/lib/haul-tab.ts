import type { HaulType } from '@fms/shared'

export type HaulTab = HaulType | 'all'

/** Tab Ringkasan: jenis hauling yang dipakai site, lalu Semua. Kosong = site tanpa area dumping terklasifikasi. */
export const haulTabs = (types: readonly HaulType[]): HaulTab[] => (types.length > 0 ? [...types, 'all'] : [])

/** Tab dari `?tab=`; kosong atau tidak dipakai site ini = tab pertama. */
export function pickHaulTab(param: string | null, types: readonly HaulType[]): HaulTab {
  const tabs = haulTabs(types)
  return tabs.find((t) => t === param) ?? tabs[0] ?? 'all'
}
