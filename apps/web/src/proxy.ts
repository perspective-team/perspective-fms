import type { Role } from '@fms/shared'
import { getIronSession, nextProxyCookies } from 'iron-session'
import { type NextRequest, NextResponse } from 'next/server'
import { localeFromCookieHeader, translate } from '@/lib/i18n'
import { canAccess, homeFor, menuForPath } from '@/lib/nav'
import { roleAccess } from '@/server/auth/access'
import { type ControlSession, controlSessionOptions } from '@/server/auth/session'

/** Path tanpa login control room. Tablet punya sesi sendiri (fms_tablet). */
const PUBLIC_PREFIXES = ['/login', '/tablet', '/api/auth/login', '/api/health', '/api/tablet']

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

  const access = roleAccess()
  if (pathname === '/') return NextResponse.redirect(new URL(homeFor(access, role), request.url))

  const item = menuForPath(pathname)
  if (item && !canAccess(access, role, item.access)) {
    const url = new URL(homeFor(access, role), request.url)
    url.searchParams.set('denied', item.key)
    return NextResponse.redirect(url)
  }
  return response
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|map/|brand/|media/|favicon.ico|icon.svg|manifest.webmanifest).*)'],
}
