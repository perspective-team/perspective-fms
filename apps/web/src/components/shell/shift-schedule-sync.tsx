'use client'

import type { ShiftScheduleWire } from '@fms/shared'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { applyClientSchedule } from '@/lib/shift-schedule-client'
import type { ClientSchedule } from '@/lib/shifts'

/**
 * Jadwal shift aktif di browser. Data awal dari layout (server), diperbarui lewat `site_changed shifts`
 * (connector membatalkan query `['shift-schedule']`). Dipasang saat render, sebelum TopBar dirender,
 * supaya jam shift di bar atas langsung memakai jadwal terbaru (pola `setActiveLocale` di Providers).
 */
export function ShiftScheduleSync({ initial }: { initial: ShiftScheduleWire }) {
  const { data } = useQuery({
    queryKey: ['shift-schedule'],
    queryFn: () => api<ClientSchedule>('/api/site/shift-schedule'),
    initialData: { versions: initial },
    staleTime: 300_000,
  })
  applyClientSchedule(data.versions)
  return null
}
