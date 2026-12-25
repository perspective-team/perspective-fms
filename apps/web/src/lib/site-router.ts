'use client'

import type { Route } from 'next'
import { usePathname, useRouter } from 'next/navigation'
import { useCallback, useMemo } from 'react'
import { leavePage } from './leave-guard'
import { splitSite, stripSite, withSite } from './site-path'

/** Site di alamat, sama di server dan browser. null = alamat tanpa awalan. */
export function useSiteId(): string | null {
  return splitSite(usePathname()).site
}

/** `usePathname()` tanpa awalan site. */
export function useSitePathname(): string {
  return stripSite(usePathname())
}

/** Untuk `href` dan `src` yang ikut dirender di server, supaya HTML server sama dengan browser. */
export function useSitePath(): (path: string) => string {
  const site = useSiteId()
  return useCallback((path: string) => withSite(site, path), [site])
}

/**
 * `useRouter()` dengan awalan site: `push('/live')` ke `/mbma/live`. Stabil, dipakai di dependensi effect.
 * `push` bertanya dulu kalau ada perubahan belum disimpan; `replace` tidak (filter di URL, akses dicabut).
 */
export function useSiteRouter(): Pick<ReturnType<typeof useRouter>, 'push' | 'replace' | 'refresh'> {
  const router = useRouter()
  const site = useSiteId()
  return useMemo(
    () => ({
      push: (href, options) => leavePage(() => router.push(withSite(site, href as string) as Route, options)),
      replace: (href, options) => router.replace(withSite(site, href as string) as Route, options),
      refresh: () => router.refresh(),
    }),
    [router, site],
  )
}
