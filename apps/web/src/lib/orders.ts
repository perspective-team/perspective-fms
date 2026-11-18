import { localized, tr } from '@/lib/i18n'
import type { Tone } from '@/lib/status'
/** Teks perintah dispatch untuk kartu di tablet & papan dispatch. */
export type OrderLite = {
  id: number
  unitId: string
  kind: string
  fleetId: string | null
  status: string
  createdAt: string
  acknowledgedAt: string | null
  completedAt: string | null
  note?: string | null
  target?: {
    nodeId?: string
    label?: string
    reasonCode?: string
    /** penugasan diperbarui (rute fleet berubah, fleet sama) */
    refresh?: boolean
    /** truk breakdown yang digantikan (Cari pengganti) */
    replaces?: string
    breakdownId?: number
  } | null
}

export const ORDER_STATUS_LABEL: Record<string, string> = localized(
  localized(
    localized({
      sent: 'Terkirim',
      acknowledged: 'Diterima',
      in_progress: 'Dijalankan',
      completed: 'Selesai',
      cancelled: 'Dibatalkan',
      expired: 'Kedaluwarsa',
    }),
  ),
)

export const ORDER_TONE: Record<string, Tone> = {
  sent: 'info',
  acknowledged: 'operating',
  in_progress: 'operating',
  completed: 'neutral',
  cancelled: 'neutral',
  expired: 'serious',
}

export function orderText(
  o: Pick<OrderLite, 'kind' | 'fleetId' | 'note' | 'target'>,
  loaderOf: (fleetId: string) => string,
): string {
  switch (o.kind) {
    case 'assign_fleet':
      if (o.fleetId && o.target?.replaces)
        return tr(
          'Gantikan {0}: setelah dumping, pindah ke {1}. Rute baru sudah di peta.',
          o.target.replaces,
          loaderOf(o.fleetId),
        )
      if (o.fleetId && o.target?.refresh)
        return tr('Penugasan diperbarui: setelah dumping, ikuti rute baru {0}.', loaderOf(o.fleetId))
      return o.fleetId
        ? tr('Setelah dumping, pindah ke {0}. Rute baru sudah di peta.', loaderOf(o.fleetId))
        : tr('Selesai buang, merapat ke parkir dan standby.')
    case 'standby':
      return tr('Standby di tempat aman{0}.', o.target?.label ? ` (${o.target.label})` : '')
    case 'resume':
      return tr('Lanjut kerja, kondisi aman.')
    case 'go_to_workshop':
      return tr('Merapat ke Workshop.')
    case 'refuel':
      return tr('Isi BBM sekarang di Fuel Station.')
    case 'follow_route':
      return tr('Ikuti rute {0}. Garis rute sudah di peta.', o.target?.label ?? tr('dari control room'))
    case 'go_to':
      return tr('Menuju {0}.', o.target?.label ?? tr('titik yang ditandai di peta'))
    default:
      return o.note ?? tr('Perintah baru dari control room.')
  }
}
