'use client'

import { TOAST_MAX, TOAST_MS } from '@fms/domain'
import { create } from 'zustand'

export type TabletToastKind =
  | 'chat'
  | 'breakdown'
  | 'order_acked'
  | 'order_status'
  | 'cycle'
  | 'zone'
  | 'shift_reminder'
  | 'assignment'
  | 'sign'

export type TabletToast = {
  id: string
  kind: TabletToastKind
  title: string
  body?: string
  at: number
  /** isi modal detail per jenis (nilai siap tampil atau angka) */
  detail?: Record<string, string | number>
}

/** Tombol di modal detail. Layar utama yang membuka lembar yang sesuai. */
export type ToastAction = 'chat' | 'breakdown' | 'shift_end'

/** Yang baru di depan; id sama menggantikan yang lama; yang paling lama dibuang kalau lewat batas. */
export function pushToast(list: TabletToast[], t: TabletToast, max = TOAST_MAX): TabletToast[] {
  return [t, ...list.filter((x) => x.id !== t.id)].slice(0, max)
}

type ToastStore = {
  items: TabletToast[]
  /** toast yang sedang dibuka di modal; tidak ikut hilang bersama item-nya */
  open: TabletToast | null
  push: (t: TabletToast) => void
  dismiss: (id: string) => void
  openDetail: (id: string) => void
  closeDetail: () => void
  clear: () => void
}

const timers = new Map<string, ReturnType<typeof setTimeout>>()
function stopTimer(id: string) {
  const h = timers.get(id)
  if (h !== undefined) clearTimeout(h)
  timers.delete(id)
}

export const useTabletToasts = create<ToastStore>((set, get) => ({
  items: [],
  open: null,
  push: (t) => {
    const before = get().items
    const next = pushToast(before, t)
    for (const old of before) if (!next.some((x) => x.id === old.id)) stopTimer(old.id)
    stopTimer(t.id)
    timers.set(
      t.id,
      setTimeout(() => get().dismiss(t.id), TOAST_MS),
    )
    set({ items: next })
  },
  dismiss: (id) => {
    stopTimer(id)
    set((s) => ({ items: s.items.filter((x) => x.id !== id) }))
  },
  // toast yang ditekan pindah ke modal: barisnya hilang dari tumpukan
  openDetail: (id) => {
    const t = get().items.find((x) => x.id === id)
    if (!t) return
    get().dismiss(id)
    set({ open: t })
  },
  closeDetail: () => set({ open: null }),
  clear: () => {
    for (const id of [...timers.keys()]) stopTimer(id)
    set({ items: [], open: null })
  },
}))
