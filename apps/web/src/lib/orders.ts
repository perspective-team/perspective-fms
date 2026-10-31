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
  target?: { nodeId?: string; label?: string; reasonCode?: string } | null
}

export const ORDER_STATUS_LABEL: Record<string, string> = {
  sent: 'Terkirim',
  acknowledged: 'Diterima',
  in_progress: 'Dijalankan',
  completed: 'Selesai',
  cancelled: 'Dibatalkan',
  expired: 'Kedaluwarsa',
}

export function orderText(
  o: Pick<OrderLite, 'kind' | 'fleetId' | 'note' | 'target'>,
  loaderOf: (fleetId: string) => string,
): string {
  switch (o.kind) {
    case 'assign_fleet':
      return o.fleetId
        ? `Setelah dumping, pindah ke ${loaderOf(o.fleetId)}. Rute baru sudah di peta.`
        : 'Selesai buang, merapat ke parkir dan standby.'
    case 'standby':
      return `Standby di tempat aman${o.target?.label ? ` (${o.target.label})` : ''}.`
    case 'resume':
      return 'Lanjut kerja, kondisi aman.'
    case 'go_to_workshop':
      return 'Merapat ke Workshop.'
    case 'refuel':
      return 'Isi BBM sekarang di Fuel Station.'
    case 'follow_route':
      return `Ikuti rute ${o.target?.label ?? 'dari control room'}. Garis rute sudah di peta.`
    case 'go_to':
      return `Menuju ${o.target?.label ?? 'titik yang ditandai di peta'}.`
    default:
      return o.note ?? 'Perintah baru dari control room.'
  }
}
