'use client'

import { useQuery } from '@tanstack/react-query'
import type { UnitSummaryRow } from '@/server/modules/units/units.service'
import { api } from './api'
import { type PeriodValue, periodKey } from './period-range'

export type UnitsSummary = { period: { label: string; from: string; to: string }; rows: UnitSummaryRow[] }

/** Produksi, fuel, dan HM terakhir shift berjalan per unit (dimuat ulang tiap menit, bukan tiap detik). */
export function useUnitsSummary() {
  return useQuery({
    queryKey: ['units-summary'],
    queryFn: () => api<UnitsSummary>('/api/units/summary'),
    refetchInterval: 60_000,
  })
}

/** Isi satu tab detail unit untuk satu periode. */
export function useUnitTab<T>(
  id: string,
  endpoint: 'performance' | 'fuel' | 'safety' | 'maintenance',
  period: PeriodValue,
) {
  return useQuery({
    queryKey: ['unit-tab', id, endpoint, periodKey(period)],
    queryFn: () => api<T>(`/api/units/${id}/${endpoint}?${periodKey(period)}`),
    staleTime: 30_000,
  })
}
