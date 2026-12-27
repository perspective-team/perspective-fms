import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'

export type BreakdownStatus = 'reported' | 'acknowledged' | 'mechanic_dispatched' | 'in_repair' | 'resolved'

export type Breakdown = {
  id: number
  unitId: string
  unitModel: string
  operatorName: string | null
  categoryCode: string
  categoryName: string
  mttrMin: [number, number] | null
  description: string | null
  source: string
  status: BreakdownStatus
  locationLabel: string | null
  lon: number | null
  lat: number | null
  reportedAt: string
  acknowledgedAt: string | null
  mechanicDispatchedAt: string | null
  mechanicArrivedAt: string | null
  resolvedAt: string | null
  assignedTo: string | null
  unitClass: string
  replacementUnitId: string | null
  returnFleetId: string | null
  readyEtaAt: string | null
  readyEtaByName: string | null
  hmAtReport: number | null
  hmAtResolve: number | null
  hmSource: 'auto' | 'manual'
  engineSeconds: number | null
}
export type BreakdownCategory = { code: string; name: string }

/** Papan Breakdown: laporan yang masih terbuka, yang baru selesai, dan daftar kategorinya. */
export function useBreakdownBoard(enabled = true) {
  return useQuery({
    queryKey: ['breakdowns'],
    queryFn: () =>
      api<{ items: Breakdown[]; categories: BreakdownCategory[]; now: string }>('/api/breakdowns'),
    refetchInterval: 30_000,
    enabled,
  })
}
