'use client'

/** Daftar material dari `/api/materials` (React Query) + helper warna dan satuan untuk layar. */
import { type PayloadRow, primaryWaste, unitLabel } from '@fms/domain'
import type { MaterialColor, MaterialDto, MaterialsResponse } from '@fms/shared'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { localized } from '@/lib/i18n'
import { useFleets } from '@/lib/queries'
import type { ThemeColors } from '@/lib/theme-colors'

/** `fresh`: tab Material selalu ambil ulang saat dibuka (angka pemakaian berubah terus). */
export function useMaterials(opts?: { fresh?: boolean }) {
  return useQuery({
    queryKey: ['materials'],
    queryFn: () => api<MaterialsResponse>('/api/materials'),
    staleTime: opts?.fresh ? 0 : 300_000,
  })
}

/** Kelas Tailwind statis (supaya ikut ter-generate) untuk swatch/progress warna material. */
export const MATERIAL_BG: Record<MaterialColor, string> = {
  'chart-1': 'bg-chart-1',
  'chart-2': 'bg-chart-2',
  'chart-3': 'bg-chart-3',
  'chart-4': 'bg-chart-4',
  'chart-5': 'bg-chart-5',
  'chart-6': 'bg-chart-6',
}

export const MATERIAL_COLOR_NAME: Record<MaterialColor, string> = localized({
  'chart-1': 'Biru',
  'chart-2': 'Oranye',
  'chart-3': 'Hijau tosca',
  'chart-4': 'Kuning',
  'chart-5': 'Merah muda',
  'chart-6': 'Ungu',
})

export function chartColor(c: ThemeColors, color: MaterialColor): string {
  return c[color] ?? c['chart-1']
}

export function materialOf(list: readonly MaterialDto[], code: string): MaterialDto | undefined {
  return list.find((m) => m.code === code)
}

/** Baris payload untuk `nominalPayload`, urut sort material (fallback "payload pertama model"). */
export function payloadRowsFrom(list: readonly MaterialDto[]): PayloadRow[] {
  return [...list]
    .sort((a, b) => a.sort - b.sort || a.code.localeCompare(b.code))
    .flatMap((m) => m.payloads.map((p) => ({ modelId: p.modelId, materialCode: m.code, payload: p.payload })))
}

/** Satuan muatan per fleet: material fleet, lalu satuan waste utama, lalu kosong. */
export function usePayloadUnit(): (fleetId: string | null) => string {
  const fleets = useFleets().data
  const materials = useMaterials().data?.materials
  return (fleetId) => {
    const code = fleetId ? fleets?.find((f) => f.id === fleetId)?.materialCode : undefined
    const m = code && materials ? materialOf(materials, code) : undefined
    if (m) return unitLabel(m.unit)
    const w = materials ? primaryWaste(materials) : null
    return w ? unitLabel(w.unit) : ''
  }
}
