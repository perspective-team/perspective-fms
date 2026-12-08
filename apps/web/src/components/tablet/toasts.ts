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
  /** isi modal per jenis (nilai siap tampil atau angka) */
  detail?: Record<string, string | number>
}

/** Tombol di modal. Layar utama yang membuka lembar yang sesuai. */
export type ToastAction = 'chat' | 'breakdown' | 'shift_end'

/**
 * Lama modal tampil sebelum tertutup sendiri, null = menunggu operator. Pesan dispatcher tidak pernah
 * tertutup sendiri (MoM 5 Des poin 12), notifikasi lain 5 detik (permintaan 8 Des).
 */
export function autoCloseMs(kind: TabletToastKind): number | null {
  return kind === 'chat' ? null : TOAST_MS
}

/**
 * Antrean modal: yang baru di depan (langsung tampil); id sama menggantikan yang lama. Lewat batas: notifikasi
 * paling lama selain pesan dispatcher yang dibuang, pesan dispatcher tidak pernah dibuang.
 */
export function pushToast(list: TabletToast[], t: TabletToast, max = TOAST_MAX): TabletToast[] {
  const next = [t, ...list.filter((x) => x.id !== t.id)]
  while (next.length > max) {
    let i = next.length - 1
    while (i > 0 && next[i]?.kind === 'chat') i--
    if (i === 0) break
    next.splice(i, 1)
  }
  return next
}

type ToastStore = {
  /** antrean; `items[0]` yang tampil di modal */
  items: TabletToast[]
  push: (t: TabletToast) => void
  dismiss: (id: string) => void
  clear: () => void
}

/** Timer cuma untuk modal yang sedang tampil: yang menunggu di antrean belum mulai hitung mundur. */
let timer: { id: string; at: number; h: ReturnType<typeof setTimeout> } | null = null
function stopTimer() {
  if (timer) clearTimeout(timer.h)
  timer = null
}

export const useTabletToasts = create<ToastStore>((set, get) => {
  /** Pasang hitung mundur untuk modal terdepan (kalau jenisnya punya), sekali per isi. */
  const sync = () => {
    const head = get().items[0]
    if (timer && head && timer.id === head.id && timer.at === head.at) return
    stopTimer()
    const ms = head ? autoCloseMs(head.kind) : null
    if (!head || ms === null) return
    timer = { id: head.id, at: head.at, h: setTimeout(() => get().dismiss(head.id), ms) }
  }
  return {
    items: [],
    push: (t) => {
      set({ items: pushToast(get().items, t) })
      sync()
    },
    dismiss: (id) => {
      set((s) => ({ items: s.items.filter((x) => x.id !== id) }))
      sync()
    },
    clear: () => {
      stopTimer()
      set({ items: [] })
    },
  }
})
