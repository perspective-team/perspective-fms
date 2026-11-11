'use client'

import { useQuery } from '@tanstack/react-query'
import type { FeatureCollection } from 'geojson'
import type { SiteMetaLite } from '@/components/map/style'
import type { UnitHistory } from '@/server/modules/units/history.service'
import { api } from './api'

export type UnitMaster = {
  id: string
  cls: string
  modelId: string
  brand: string
  model: string
  icon: string
  year: number | null
  role: string | null
  fleetId: string | null
  hasTablet: boolean
  hasDashcam: boolean
  payloadSource: string | null
  ratedPayloadT: number | null
  crewAId: string | null
  crewAName: string | null
  crewBId: string | null
  crewBName: string | null
}

export type FleetMaster = {
  id: string
  name: string
  loaderUnitId: string
  materialCode: string
  materialName: string
  materialUnit: string
  isActive: boolean
  dumpName: string | null
}

export type DelayCode = { code: string; category: string; name: string }

export type UnitStats = {
  shiftDate: string
  shiftCode: string
  ritase: number
  volume: number
  avgCycleS: number | null
  avgQueueS: number | null
  fuelUsedL: number
  overspeed: number
  hmLast: number | null
  loginAt: string | null
}

const STATIC = { staleTime: Number.POSITIVE_INFINITY, gcTime: Number.POSITIVE_INFINITY }

export function useUnitsMaster() {
  return useQuery({ queryKey: ['units'], queryFn: () => api<UnitMaster[]>('/api/units'), staleTime: 60_000 })
}

export function useFleets() {
  return useQuery({
    queryKey: ['fleets'],
    queryFn: () => api<FleetMaster[]>('/api/fleets'),
    staleTime: 30_000,
  })
}

export function useGeofences() {
  return useQuery({
    queryKey: ['geofences'],
    queryFn: () => api<FeatureCollection>('/api/site/geofences'),
    staleTime: 60_000,
  })
}

export function useDelayCodes() {
  return useQuery({
    queryKey: ['delay-codes'],
    queryFn: () => api<DelayCode[]>('/api/master/delay-codes'),
    ...STATIC,
  })
}

/** Nama alasan status dari kode delay (`UnitLite.rs`), null kalau kode kosong atau belum dimuat. */
export function useReasonName(code: string | null | undefined): string | null {
  const { data } = useDelayCodes()
  if (!code) return null
  return data?.find((d) => d.code === code)?.name ?? null
}

/** Teks alasan untuk lencana status: "S06 Menunggu perintah", cuma kode kalau namanya belum ada. */
export function reasonText(code: string | null | undefined, name: string | null): string | null {
  if (!code) return null
  return name ? `${code} ${name}` : code
}

export function useSiteMeta() {
  return useQuery({
    queryKey: ['site-meta'],
    queryFn: async () => {
      const res = await fetch('/map/site-meta.json')
      if (!res.ok) throw new Error('Data peta tidak bisa dimuat')
      return (await res.json()) as SiteMetaLite
    },
    ...STATIC,
  })
}

export function useUnitStats(id: string | null) {
  return useQuery({
    queryKey: ['unit-stats', id],
    queryFn: () => api<UnitStats>(`/api/units/${id}`),
    enabled: !!id,
    refetchInterval: 15_000,
  })
}

export type { UnitHistory }

/** Riwayat unit `days` hari kalender site terakhir (dialog Riwayat di panel detail unit). */
export function useUnitHistory(id: string, days: number, enabled: boolean, offset = 0) {
  return useQuery({
    queryKey: ['unit-history', id, days, offset],
    queryFn: () => api<UnitHistory>(`/api/units/${id}/history?days=${days}&offset=${offset}`),
    enabled,
    staleTime: 60_000,
  })
}

export type OperatorLite = { id: string; name: string; crew: string; role: string; title: string | null }

export function useOperators() {
  return useQuery({
    queryKey: ['operators'],
    queryFn: () => api<OperatorLite[]>('/api/master/operators'),
    staleTime: 300_000,
  })
}
