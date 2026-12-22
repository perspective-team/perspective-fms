import { canAccess } from '@fms/domain'
import type { Role } from '@fms/shared'
import { getIronSession, nextProxyCookies } from 'iron-session'
import { type NextRequest, NextResponse } from 'next/server'
import { localeFromCookieHeader, translate } from '@/lib/i18n'
import { homeFor, menuForPath } from '@/lib/nav'
import { getRoleAccess } from '@/server/auth/access'
import { type ControlSession, controlSessionOptions } from '@/server/auth/session'

/** Path tanpa login control room. Tablet punya sesi sendiri (fms_tablet). */
const PUBLIC_PREFIXES = [
  '/login',
  '/tablet',
  '/api/auth/login',
  '/api/health',
  '/api/tablet',
  '/api/map/layout',
  // file peta profil aktif (dulu statis /map/*)
  '/api/map/site',
  // logo dan ikon merek aktif (login dan tablet sebelum masuk juga menampilkannya)
  '/api/brand',
  // tile peta dasar: dicek sendiri (cookie control room atau tablet)
  '/api/map/tiles',
]

function isPublic(pathname: string): boolean {
  return PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl
  if (isPublic(pathname)) return NextResponse.next()

  const response = NextResponse.next()
  const session = await getIronSession<Partial<ControlSession>>(
    nextProxyCookies(request, response),
    controlSessionOptions(),
  )
  const role = session.role as Role | undefined

  if (!session.userId || !role) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        {
          error: {
            code: 'UNAUTHORIZED',
            message: translate(
              localeFromCookieHeader(request.headers.get('cookie')),
              'Sesi berakhir. Silakan masuk lagi.',
            ),
          },
        },
        { status: 401 },
      )
    }
    const url = new URL('/login', request.url)
    if (pathname !== '/') url.searchParams.set('next', pathname + search)
    return NextResponse.redirect(url)
  }

  if (pathname.startsWith('/api/')) return response

  const access = await getRoleAccess()
  const home = homeFor(access, role)
  if (!home) {
    // role tanpa satu pun halaman: jangan redirect (cegah redirect berulang)
    return new NextResponse(
      translate(
        localeFromCookieHeader(request.headers.get('cookie')),
        'Akun ini belum punya menu. Hubungi developer untuk menambah akses.',
      ),
      { status: 403, headers: { 'content-type': 'text/plain; charset=utf-8' } },
    )
  }
  if (pathname === '/') return NextResponse.redirect(new URL(home, request.url))

  const item = menuForPath(pathname)
  if (item && !canAccess(access, role, item.key)) {
    const url = new URL(home, request.url)
    url.searchParams.set('denied', item.key)
    return NextResponse.redirect(url)
  }
  return response
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|map/|brand/|media/|favicon.ico|icon.svg|manifest.webmanifest).*)'],
}
