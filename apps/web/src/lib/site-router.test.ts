import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { useSiteId, useSitePath, useSitePathname } from './site-router'

const nav = vi.hoisted(() => ({ pathname: '' }))
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname }))

beforeEach(() => {
  nav.pathname = '/mbma/live'
})

/** Dirender tanpa `window`, sama seperti SSR: awalan harus sudah ada di HTML pertama. */
function render(hook: () => string | null): string {
  return renderToStaticMarkup(createElement(() => hook()))
}

it('hook alamat memakai site dari usePathname', () => {
  expect(render(useSiteId)).toBe('mbma')
  expect(render(useSitePathname)).toBe('/live')
  expect(render(() => useSitePath()('/api/units'))).toBe('/mbma/api/units')
})

it('alamat tanpa awalan: apa adanya', () => {
  nav.pathname = '/live'
  expect(render(useSiteId)).toBe('')
  expect(render(useSitePathname)).toBe('/live')
  expect(render(() => useSitePath()('/api/units'))).toBe('/api/units')
})
