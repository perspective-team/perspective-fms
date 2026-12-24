'use client'

import type { Route } from 'next'
import { useCallback, useEffect, useState } from 'react'
import { useSiteRouter } from '@/lib/site-router'

/**
 * Jaga perubahan yang belum disimpan. Saat `active`: tutup tab/muat ulang memunculkan konfirmasi browser,
 * dan klik link internal ke path lain ditahan (`pendingHref`) sampai pengguna memilih tetap atau pergi.
 * Tombol Back browser tidak dicegat.
 */
export function useUnsavedGuard(
  active: boolean,
  onLeave: () => void,
): { pendingHref: string | null; stay(): void; leave(): void } {
  const router = useSiteRouter()
  const [pendingHref, setPendingHref] = useState<string | null>(null)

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
      setPendingHref(`${url.pathname}${url.search}${url.hash}`)
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    document.addEventListener('click', onClick, true)
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload)
      document.removeEventListener('click', onClick, true)
    }
  }, [active])

  const stay = useCallback(() => setPendingHref(null), [])
  const leave = useCallback(() => {
    const href = pendingHref
    setPendingHref(null)
    onLeave()
    if (href) router.push(href as Route)
  }, [pendingHref, onLeave, router])

  return { pendingHref, stay, leave }
}
