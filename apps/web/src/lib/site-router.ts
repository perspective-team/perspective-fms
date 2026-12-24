'use client'

import { usePathname } from 'next/navigation'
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
  return (path) => withSite(site, path)
}
