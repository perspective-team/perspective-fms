'use client'

import type { SignType, SiteMapData } from '@fms/shared'
import { useQuery } from '@tanstack/react-query'
import type { FeatureCollection, Point } from 'geojson'
import { useMemo } from 'react'
import type { SiteMetaLite } from '@/components/map/style'
import type { unitAssign } from '@/server/modules/dispatch/dispatch.service'
import type { BasemapRow } from '@/server/modules/site-map/basemap.service'
import type { OverlayRow } from '@/server/modules/site-map/overlay.service'
import type { UnitHistory } from '@/server/modules/units/history.service'
import { api } from './api'
import { useEventRefetch } from './live/event-refetch'
import { type PeriodValue, periodKey } from './period-range'
import { sitePath } from './site-path'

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
  materialCode: string
  materialName: string
  materialUnit: string
  isActive: boolean
  loadGeofenceId: string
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
  /** HMBD: HM saat breakdown terakhir dilaporkan (snapshot, bukan jam perbaikan) */
  hmBreakdown: number | null
  /** jam laporan breakdown terakhir itu */
  hmBreakdownAt: string | null
  /** detik mesin hidup selama breakdown itu (null kalau belum tercatat / masih terbuka) */
  hmBreakdownEngineSeconds: number | null
  loginAt: string | null
  /** operator yang dipilih control room, belum login di tablet */
  expectedOperatorId: string | null
  /** fuel rate dan waktu data terakhir, segar tiap panel mengambil ulang */
  live: { fuelLph: number | null; ts: string } | null
}

const STATIC = { staleTime: Number.POSITIVE_INFINITY, gcTime: Number.POSITIVE_INFINITY }

export function useUnitsMaster(enabled = true) {
  return useQuery({
    queryKey: ['units'],
    queryFn: () => api<UnitMaster[]>('/api/units'),
    staleTime: 60_000,
    enabled,
  })
}

export function useFleets(enabled = true) {
  return useQuery({
    queryKey: ['fleets'],
    queryFn: () => api<FleetMaster[]>('/api/fleets'),
    staleTime: 30_000,
    enabled,
  })
}

export function useGeofences(enabled = true) {
  return useQuery({
    queryKey: ['geofences'],
    queryFn: () => api<FeatureCollection>('/api/site/geofences'),
    staleTime: 60_000,
    enabled,
  })
}

/** Properti fitur rambu (`signs` di `/api/site/roads` dan `/api/tablet/roads`). */
export type SignProps = {
  id: string
  sign_type: SignType
  speed_limit_kmh: number | null
  label: string | null
  direction: 'forward' | 'reverse' | 'both'
  /** arah lintasan di rambu (derajat kompas), null untuk dua arah */
  bearing: number | null
  segment_id: string
  road: string
  from_node: string
  to_node: string
  source: 'editor' | 'dxf'
  is_active: boolean
}
export type SignCollection = FeatureCollection<Point, SignProps>

export type RoadsGeo = {
  segments: FeatureCollection
  nodes: FeatureCollection
  sta: FeatureCollection
  signs: SignCollection
}

/** Jaringan jalan dari DB (ruas aktif dan nonaktif, simpul, STA). Diambil ulang saat `site_changed` road. */
export function useRoads() {
  return useQuery({
    queryKey: ['roads'],
    queryFn: () => api<RoadsGeo>('/api/site/roads'),
    staleTime: 60_000,
  })
}

/** Peta dasar upload aktif + overlay desain pit. Diambil ulang saat `site_changed` basemap/overlay. */
export function useSiteMap() {
  return useQuery({
    queryKey: ['site-map'],
    queryFn: () => api<SiteMapData>('/api/site/map'),
    staleTime: 60_000,
  })
}

/** Semua versi peta dasar upload (Site Editor > Peta). Status antre/proses diambil ulang lewat `site_changed` basemap_status. */
export function useBasemaps() {
  return useQuery({
    queryKey: ['site-basemaps'],
    queryFn: () => api<BasemapRow[]>('/api/site/basemaps'),
    staleTime: 60_000,
  })
}

/** Overlay desain pit tersimpan (Site Editor > Peta). Diambil ulang lewat `site_changed` overlay. */
export function useOverlays() {
  return useQuery({
    queryKey: ['site-overlays'],
    queryFn: () => api<OverlayRow[]>('/api/site/overlays'),
    staleTime: 60_000,
  })
}

/** Sama dengan `useSiteMap` untuk tablet (sesi tablet); diambil ulang lewat SSE tablet. */
export function useTabletSiteMap() {
  return useQuery({
    queryKey: ['tablet-site-map'],
    queryFn: () => api<SiteMapData>('/api/tablet/map'),
    staleTime: 60_000,
    // sinyal putus saat layar utama dibuka: coba lagi tiap 30 detik
    refetchInterval: (q) => (q.state.status === 'error' ? 30_000 : false),
  })
}

export type TrailHours = 0 | 1 | 8 | 24 | 72 | 168
export type Trail = { from: string; to: string; maxN: number; geojson: FeatureCollection }

/** Jejak hauler untuk Site Editor. Tidak live: segar 5 menit, tombol Muat ulang memanggil `refetch`. */
export function useTrail(hours: TrailHours, fleetId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['site-trail', hours, fleetId],
    queryFn: () =>
      api<Trail>(`/api/site/trail?hours=${hours}${fleetId ? `&fleetId=${encodeURIComponent(fleetId)}` : ''}`),
    staleTime: 300_000,
    enabled: enabled && hours > 0,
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

/** Kode delay ke nama, sekali per daftar (bukan `useReasonName` per baris di daftar ratusan unit). */
export function useReasonNames(): Map<string, string> {
  const { data } = useDelayCodes()
  return useMemo(() => new Map((data ?? []).map((d) => [d.code, d.name])), [data])
}

export { reasonText } from './status'

export function useSiteMeta(enabled = true) {
  return useQuery({
    queryKey: ['site-meta'],
    queryFn: async () => {
      const res = await fetch(sitePath('/api/map/site/site-meta.json'))
      if (!res.ok) throw new Error('Data peta tidak bisa dimuat')
      return (await res.json()) as SiteMetaLite
    },
    enabled,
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

export type UnitAssign = Awaited<ReturnType<typeof unitAssign>>

/**
 * Penugasan dump truck (front loading, titik buang yang berlaku, Assign yang menunggu) + pilihan dialog Assign.
 * Diambil ulang saat event perintah datang (SSE `order`/`order_updated`), bukan polling.
 */
export function useUnitAssign(id: string | null) {
  const q = useQuery({
    queryKey: ['unit-assign', id],
    queryFn: () => api<UnitAssign>(`/api/dispatch/assign/${id}`),
    enabled: !!id,
    staleTime: 30_000,
  })
  useEventRefetch('fms:dispatch', () => {
    if (id) void q.refetch()
  })
  return q
}

export type { UnitHistory }

/** Riwayat unit untuk periode halaman detail unit (bar per hari kalender site). */
export function useUnitHistory(id: string, period: PeriodValue) {
  const key = periodKey(period)
  return useQuery({
    queryKey: ['unit-history', id, key],
    queryFn: () => api<UnitHistory>(`/api/units/${id}/history?${key}`),
    staleTime: 60_000,
  })
}

export type OperatorLite = {
  id: string
  name: string
  crew: string
  role: string
  title: string | null
  /** ISO, null = belum ada foto (tampil inisial) */
  photoUpdatedAt: string | null
}

export function useOperators() {
  return useQuery({
    queryKey: ['operators'],
    queryFn: () => api<OperatorLite[]>('/api/master/operators'),
    staleTime: 300_000,
  })
}
