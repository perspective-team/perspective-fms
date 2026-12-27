'use client'

import type { Route } from 'next'
import { useCallback, useEffect, useState } from 'react'
import { setLeaveGuard } from '@/lib/leave-guard'
import { isGlobalPath } from '@/lib/site-path'
import { useSiteRouter } from '@/lib/site-router'

/**
 * Jaga perubahan yang belum disimpan. Saat `active`: tutup tab/muat ulang memunculkan konfirmasi browser,
 * dan klik link internal, `useSiteRouter().push`, atau `leavePage()` ditahan (`pendingHref`, '' untuk aksi tanpa
 * alamat) sampai pengguna memilih tetap atau pergi.
 * Tombol Back browser tidak dicegat.
 */
export function useUnsavedGuard(
  active: boolean,
  onLeave: () => void,
): { pendingHref: string | null; stay(): void; leave(): void } {
  const router = useSiteRouter()
  const [pending, setPending] = useState<{ href: string; go: () => void } | null>(null)

  useEffect(() => {
    if (!active) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = (e.target as Element | null)?.closest?.('a')
      if (!a?.href || a.hasAttribute('download')) return
      const target = a.getAttribute('target')
      if (target && target !== '_self') return
      const url = new URL(a.href, window.location.href)
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return
      e.preventDefault()
      e.stopPropagation()
      const href = `${url.pathname}${url.search}${url.hash}`
      // alamat di luar site dimuat ulang penuh, sama seperti tautannya tanpa penjaga: data site tidak ikut terbawa
      const go = isGlobalPath(href) ? () => window.location.assign(href) : () => router.push(href as Route)
      // klik yang ditahan tidak sampai ke menu Radix, jadi menunya ditutup di sini supaya tidak tertinggal di balik dialog
      if (a.closest('[role="menu"]')) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      setPending({ href, go })
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    document.addEventListener('click', onClick, true)
    const release = setLeaveGuard((go) => setPending({ href: '', go }))
    return () => {
      release()
      window.removeEventListener('beforeunload', onBeforeUnload)
      document.removeEventListener('click', onClick, true)
    }
  }, [active, router])

  const stay = useCallback(() => setPending(null), [])
  const leave = useCallback(() => {
    setPending(null)
    onLeave()
    // sesudah render tanpa perubahan: kalau tidak, penjaga ini dan browser bertanya sekali lagi
    if (pending) setTimeout(pending.go)
  }, [pending, onLeave])

  return { pendingHref: pending?.href ?? null, stay, leave }
}
