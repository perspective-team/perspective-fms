import { useSyncExternalStore } from 'react'

const never = () => () => {}

/**
 * false di server dan saat hydration. Jam, tanggal, dan jadwal shift baru ditampilkan sesudah true: komponen klien di
 * server tidak tahu site-nya (satu proses merender banyak site bersamaan).
 */
export function useMounted(): boolean {
  return useSyncExternalStore(
    never,
    () => true,
    () => false,
  )
}
