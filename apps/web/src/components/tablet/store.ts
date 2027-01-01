'use client'

import type { UnitLite } from '@fms/shared'
import { create } from 'zustand'
import type { OrderLite } from '@/lib/orders'
import type { Ritase } from './ritase'
import type { TabletBreakdown, TabletMessage } from './types'

type TabletLive = {
  connected: boolean
  /** jam site saat mulai putus (ISO), null = tersambung atau belum pernah gagal */
  downSince: string | null
  me: UnitLite | null
  /** sesi yang sedang login: pemilik kiriman yang dibuat di layar ini */
  session: { sessionId: number; unitId: string } | null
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
  overlay: null | 'status' | 'breakdown' | 'chat' | 'menu' | 'queue' | 'p2h_qr'
  setOverlay: (o: TabletLive['overlay']) => void
}

/** Posisi dan speed unit sendiri yang benar-benar live: null selama putus, angka terakhir tidak ditampilkan. */
export const liveMe = (s: Pick<TabletLive, 'connected' | 'me'>): UnitLite | null =>
  s.connected ? s.me : null

export const isOverspeed = (me: UnitLite | null): boolean => me?.lim != null && me.spd > me.lim

export const useTablet = create<TabletLive>((set) => ({
  connected: false,
  downSince: null,
  me: null,
  session: null,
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
