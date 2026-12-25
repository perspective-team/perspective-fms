import { tr } from '@/lib/i18n'

/** Umur data dalam kata, tanpa jam: halaman lintas site tidak punya zona waktu. */
export function dataAge(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return tr('Data terakhir {0} menit lalu', minutes)
  const hours = Math.floor(minutes / 60)
  if (hours < 48) return tr('Data terakhir {0} jam lalu', hours)
  return tr('Data terakhir {0} hari lalu', Math.floor(hours / 24))
}
