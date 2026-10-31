'use client'

import type { UnitLite } from '@fms/shared'
import { create } from 'zustand'
import type { OrderLite } from '@/lib/orders'
import type { TabletBreakdown, TabletMessage } from './types'

type TabletLive = {
  connected: boolean
  me: UnitLite | null
  rit: number | null
  messages: TabletMessage[]
  broadcasts: TabletMessage[]
  breakdown: TabletBreakdown | null
  /** banner zona terakhir */
  zone: { id: string; ts: number } | null
  /** nama & batas geofence (untuk banner zona) */
  zones: Record<string, { name: string; type: string; limit: number | null }>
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
  zone: null,
  zones: {},
  orders: [],
  overlay: null,
  setOverlay: (overlay) => set({ overlay }),
}))
