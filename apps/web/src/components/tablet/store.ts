'use client'

import type { UnitLite } from '@fms/shared'
import { create } from 'zustand'
import type { OrderLite } from '@/lib/orders'
import type { Ritase } from './ritase'
import type { TabletBreakdown, TabletMessage } from './types'

type TabletLive = {
  connected: boolean
  me: UnitLite | null
  rit: Ritase | null
  messages: TabletMessage[]
  broadcasts: TabletMessage[]
  breakdown: TabletBreakdown | null
  /** nama, jenis & batas geofence (untuk toast zona) */
  zones: Record<string, { name: string; type: string; limit: number | null }>
  /** area terlarang yang sedang dimasuki unit ini (dari event zona masuk/keluar), untuk banner pelanggaran */
  restricted: { id: string; name: string } | null
  /** perintah dispatch yang belum diterima */
  orders: OrderLite[]
  /** overlay aktif */
  overlay: null | 'status' | 'breakdown' | 'chat' | 'menu'
  setOverlay: (o: TabletLive['overlay']) => void
}

export const useTablet = create<TabletLive>((set) => ({
  connected: false,
  me: null,
  rit: null,
  messages: [],
  broadcasts: [],
  breakdown: null,
  zones: {},
  restricted: null,
  orders: [],
  overlay: null,
  setOverlay: (overlay) => set({ overlay }),
}))
