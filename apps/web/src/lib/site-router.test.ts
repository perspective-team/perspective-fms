import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { OperatorAvatar } from '@/components/operators/operator-avatar'
import { SiteLink } from '@/components/site-link'
import { useSiteId, useSitePath, useSitePathname, useSiteRouter } from './site-router'

const nav = vi.hoisted(() => ({
  pathname: '',
  router: { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() },
}))
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname, useRouter: () => nav.router }))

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

it('SiteLink dan foto operator sudah berawalan di HTML server', () => {
  const link = renderToStaticMarkup(createElement(SiteLink<'/live'>, { href: '/live' }, 'x'))
  expect(link).toContain('href="/mbma/live"')
  const photo = (src: string) => renderToStaticMarkup(createElement(OperatorAvatar, { name: 'Budi', src }))
  expect(photo('/api/tablet/photo?v=1')).toContain('src="/mbma/api/tablet/photo?v=1"')
  expect(photo('blob:http://x/1')).toContain('src="blob:http://x/1"')
})

it('useSiteRouter menambah awalan, /login tetap', () => {
  render(() => {
    const router = useSiteRouter()
    router.push('/alerts?id=3')
    router.replace('/login')
    router.replace('/live', { scroll: false })
    return null
  })
  expect(nav.router.push).toHaveBeenCalledWith('/mbma/alerts?id=3', undefined)
  expect(nav.router.replace.mock.calls).toEqual([
    ['/login', undefined],
    ['/mbma/live', { scroll: false }],
  ])
})
