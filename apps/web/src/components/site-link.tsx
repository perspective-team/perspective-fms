'use client'

import type { Route } from 'next'
import Link from 'next/link'
import type { ComponentProps } from 'react'
import { useSitePath } from '@/lib/site-router'

/** `next/link` dengan awalan site aktif. `href` ditulis tanpa awalan (`/live`), jadi tetap dicek typedRoutes. */
export function SiteLink<T extends string>({
  href,
  ...props
}: Omit<ComponentProps<typeof Link>, 'href'> & { href: Route<T> }) {
  const path = useSitePath()
  return <Link {...props} href={path(href) as Route} />
}
