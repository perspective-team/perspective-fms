'use client'

import type { AlertLite, UiEvent } from '@fms/shared'
import { useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { tr } from '@/lib/i18n'
import { siteNow, useLive } from '@/lib/live/store'
import { useSitePathname, useSiteRouter } from '@/lib/site-router'
import { play } from '@/lib/sound'

/** Umur maksimal alert yang masih ditampilkan sebagai toast (alert lama dari warm-up tidak muncul). */
const FRESH_MS = 3 * 60_000

function isFresh(createdAt: string) {
  return Math.abs(siteNow().getTime() - new Date(createdAt).getTime()) < FRESH_MS
}

/**
 * Toast + suara untuk alert baru sesuai role (server sudah menyaring per role) dan pesan operator.
 * Breakdown & overspeed berat: toast tidak hilang sendiri + bunyi.
 */
export function AlertToaster() {
  const router = useSiteRouter()
  const pathname = useSitePathname()
  const seen = useRef(new Set<number>())
  /** toast alert yang masih tampil, supaya bisa ditutup saat alertnya sudah ditangani */
  const shown = useRef(new Map<number, AlertLite['type']>())

  // buka menu Breakdown atau detail alertnya = sudah dilihat: tutup toast terkait
  useEffect(() => {
    const id = Number(new URLSearchParams(window.location.search).get('id'))
    for (const [aid, type] of shown.current) {
      if (
        (pathname.startsWith('/maintenance') && type === 'breakdown') ||
        (pathname === '/alerts' && aid === id)
      )
        dismiss(shown.current, aid)
    }
  }, [pathname])

  useEffect(() => {
    const unsub = useLive.subscribe((s, prev) => {
      if (s.alerts === prev.alerts) return
      const muted = s.muted
      // alert sudah tidak open (diterima, selesai, breakdown beres) atau hilang dari daftar: tutup toastnya
      const open = new Set(s.alerts.filter((a) => a.status === 'open').map((a) => a.id))
      for (const id of shown.current.keys()) if (!open.has(id)) dismiss(shown.current, id)
      for (const a of s.alerts) {
        if (seen.current.has(a.id)) continue
        seen.current.add(a.id)
        if (a.status !== 'open' || !isFresh(a.createdAt)) continue
        shown.current.set(a.id, a.type)
        showAlert(a, muted, (id) => {
          dismiss(shown.current, id)
          router.push(`/alerts?id=${id}`)
        })
      }
    })
    const onMessage = (e: Event) => {
      const m = (e as CustomEvent<Record<string, unknown>>).detail
      if (m.senderKind !== 'operator' || !isFresh(String(m.createdAt))) return
      if (!useLive.getState().muted) play('message')
      toast.info(tr('Pesan dari {0}', m.senderUnitId), {
        description: String(m.body),
        action: { label: tr('Balas'), onClick: () => router.push(`/chat?c=unit:${m.senderUnitId}`) },
      })
    }
    window.addEventListener('fms:message', onMessage)
    return () => {
      unsub()
      window.removeEventListener('fms:message', onMessage)
    }
  }, [router])
  return null
}

function dismiss(shown: Map<number, unknown>, id: number) {
  shown.delete(id)
  toast.dismiss(`alert-${id}`)
}

function showAlert(a: AlertLite, muted: boolean, open: (id: number) => void) {
  const sticky =
    a.type === 'breakdown' ||
    (a.type === 'overspeed' && a.severity === 'critical') ||
    (a.type === 'fatigue' && a.severity === 'critical') ||
    a.type === 'geofence_violation'
  if (!muted) {
    if (a.type === 'breakdown') play('breakdown')
    else if (
      a.type === 'overspeed' ||
      a.type === 'geofence_violation' ||
      (a.type === 'fatigue' && a.severity === 'critical')
    )
      play('warning')
    else if (a.severity !== 'info') play('message')
  }
  const opts = {
    id: `alert-${a.id}`,
    description: a.locationLabel ?? a.message ?? undefined,
    duration: sticky ? Number.POSITIVE_INFINITY : 8000,
    action: { label: tr('Lihat'), onClick: () => open(a.id) },
  }
  if (a.severity === 'critical') toast.error(a.title, opts)
  else if (a.severity === 'warning') toast.warning(a.title, opts)
  else toast.info(a.title, opts)
}

export type { UiEvent }
