import { localized } from '@/lib/i18n'
import type { Tone } from '@/lib/status'
import type { FeedItem } from './store'

/** Tingkat prioritas kejadian feed, urut dari paling mendesak. */
export const PRIORITIES = ['critical', 'important', 'normal', 'safe'] as const
export type Priority = (typeof PRIORITIES)[number]

export const PRIORITY_LABEL: Record<Priority, string> = localized({
  critical: 'Sangat penting',
  important: 'Penting',
  normal: 'Normal',
  safe: 'Aman',
})

/** Nada lencana: merah, oranye, biru, hijau (token yang sudah ada). */
export const PRIORITY_TONE: Record<Priority, Tone> = {
  critical: 'breakdown',
  important: 'serious',
  normal: 'info',
  safe: 'operating',
}

/** Titik warna chip filter, nada sama dengan lencana. */
export const PRIORITY_DOT: Record<Priority, string> = {
  critical: 'bg-st-breakdown',
  important: 'bg-sev-serious',
  normal: 'bg-info',
  safe: 'bg-st-operating',
}

/**
 * Prioritas dari jenis + tingkat kejadian. Alert ikut severity, pesan operator butuh dibalas (Penting),
 * ritase dan keluar masuk area muat/buang itu rutin (Aman). Masuk zona terlarang Penting saja karena
 * alert-nya sendiri datang terpisah dengan tingkatnya.
 */
export function feedPriority(
  f: Pick<FeedItem, 'kind' | 'severity' | 'geofenceId' | 'dir'>,
  geofenceType: (id: string) => string | undefined,
): Priority {
  switch (f.kind) {
    case 'alert':
      return f.severity === 'critical' ? 'critical' : f.severity === 'warning' ? 'important' : 'normal'
    case 'message':
      return 'important'
    case 'cycle':
      return 'safe'
    case 'zone': {
      const type = f.geofenceId ? geofenceType(f.geofenceId) : undefined
      if (type === 'restricted') return f.dir === 'enter' ? 'important' : 'normal'
      return type === 'loading' || type === 'dumping' ? 'safe' : 'normal'
    }
    default:
      return 'normal'
  }
}
