'use client'

import { ACCESS_KEYS, type AccessKey } from '@fms/shared'
import type { Route } from 'next'
import { useSearchParams } from 'next/navigation'
import { useEffect } from 'react'
import { toast } from 'sonner'
import {
  ACCESS_REVOKED_KEY,
  ACCESS_SEEN_KEY,
  compareMenuKeys,
  deniedNotice,
  mergeRevoked,
} from '@/lib/access-notice'
import { keyLabel } from '@/lib/access-text'
import { tr } from '@/lib/i18n'
import { menuForPath } from '@/lib/nav'
import { useSitePathname, useSiteRouter } from '@/lib/site-router'

function readList(key: string): string[] | null {
  try {
    const raw = sessionStorage.getItem(key)
    const v: unknown = raw ? JSON.parse(raw) : null
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : null
  } catch {
    return null
  }
}

function writeList(key: string, list: readonly string[]): void {
  try {
    sessionStorage.setItem(key, JSON.stringify(list))
  } catch {}
}

function isAccessKey(k: string): k is AccessKey {
  return (ACCESS_KEYS as readonly string[]).includes(k)
}

/**
 * Hak akses berlaku langsung di tab yang terbuka. Layout mengirim menu terbaru tiap render (setelah
 * `router.refresh()` dari event `site_changed`): menu berubah -> toast; halaman sekarang dicabut -> pindah ke
 * halaman awal; `?denied=` dari proxy -> toast alasan lalu parameter dibuang.
 */
export function AccessWatcher({
  siteId,
  userId,
  menuKeys,
  homeHref,
}: {
  siteId: string
  userId: string
  menuKeys: AccessKey[]
  homeHref: string
}) {
  const router = useSiteRouter()
  const pathname = useSitePathname()
  const params = useSearchParams()
  const denied = params.get('denied')
  const keysSig = menuKeys.join(',')

  useEffect(() => {
    const keys = keysSig ? keysSig.split(',') : []
    // 1. menu berubah sejak terakhir dilihat
    const seenKey = ACCESS_SEEN_KEY(siteId, userId)
    const revokedKey = ACCESS_REVOKED_KEY(siteId, userId)
    const cmp = compareMenuKeys(readList(seenKey), keys)
    const revoked = mergeRevoked(readList(revokedKey) ?? [], cmp.removed, keys)
    if (cmp.changed) toast.info(tr('Hak akses kamu diperbarui'), { id: 'access-updated' })
    writeList(seenKey, keys)
    writeList(revokedKey, revoked)

    // 2. halaman yang sedang dibuka tidak boleh lagi
    const current = menuForPath(pathname)
    if (current && !keys.includes(current.key)) {
      router.replace(`${homeHref}?denied=${current.key}` as Route)
      return
    }

    // 3. pesan dari proxy (?denied=<kunci>)
    if (denied) {
      if (isAccessKey(denied)) {
        const label = keyLabel(denied)
        if (deniedNotice(denied, revoked) === 'revoked')
          toast.warning(tr('Akses ke {0} sudah dicabut', label), { id: `access-denied-${denied}` })
        else toast.warning(tr('Akun ini tidak punya akses ke {0}', label), { id: `access-denied-${denied}` })
      }
      const rest = new URLSearchParams(params.toString())
      rest.delete('denied')
      const qs = rest.toString()
      router.replace(`${pathname}${qs ? `?${qs}` : ''}` as Route)
    }
  }, [siteId, userId, keysSig, pathname, denied, homeHref, params, router])

  return null
}
