'use client'

import type { ClockEvent, WeatherCondition } from '@fms/shared'
import { create } from 'zustand'

export type ConnectionState = 'connecting' | 'live' | 'reconnecting' | 'offline'

type LiveState = {
  connection: ConnectionState
  clock: ClockEvent | null
  /** jam browser (ms) saat event clock terakhir diterima */
  clockReceivedAt: number
  weather: WeatherCondition
  openAlerts: number
  muted: boolean
  setConnection: (c: ConnectionState) => void
  setClock: (c: ClockEvent) => void
  setWeather: (w: WeatherCondition) => void
  setOpenAlerts: (n: number) => void
  setMuted: (m: boolean) => void
}

export const useLive = create<LiveState>((set) => ({
  connection: 'connecting',
  clock: null,
  clockReceivedAt: 0,
  weather: 'cerah',
  openAlerts: 0,
  muted: false,
  setConnection: (connection) => set({ connection }),
  setClock: (clock) => set({ clock, clockReceivedAt: Date.now() }),
  setWeather: (weather) => set({ weather }),
  setOpenAlerts: (openAlerts) => set({ openAlerts }),
  setMuted: (muted) => set({ muted }),
}))

/** Waktu site sekarang: jam simulasi (diekstrapolasi sesuai kecepatan sim) atau jam browser. */
export function siteNow(): Date {
  const { clock, clockReceivedAt } = useLive.getState()
  if (!clock) return new Date()
  const base = new Date(clock.simTime).getTime()
  if (clock.paused) return new Date(base)
  return new Date(base + (Date.now() - clockReceivedAt) * clock.speed)
}
