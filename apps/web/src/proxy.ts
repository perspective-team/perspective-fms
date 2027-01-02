import { canAccess } from '@fms/domain'
import { getIronSession, nextProxyCookies } from 'iron-session'
import { type NextRequest, NextResponse } from 'next/server'
import { localeFromCookieHeader, translate } from '@/lib/i18n'
import { homeFor, menuForPath } from '@/lib/nav'
import { isGlobalPath, splitSite, withSite } from '@/lib/site-path'
import { getRoleAccess } from '@/server/auth/access'
import { controlSessionOptions, LAST_SITE_COOKIE } from '@/server/auth/session'
import { env } from '@/server/env'
import { runWithSite, SITE_HEADER } from '@/server/site-context'
import { accountSites, findSite, landingPath, landingSite, type SessionCookie } from '@/server/sites'

const MANIFEST = '/manifest.webmanifest'
const TABLET_PAGE = /^\/tablet(?:\/|$)/
/** Di dalam site, tanpa login control room: tablet punya sesi sendiri, file peta dicek controller (dua jenis cookie). */
const OWN_CHECK = /^\/api\/(?:tablet|map\/(?:tiles|site|layout))(?:\/|$)/

/** Softcopy P2H dari QR, sengaja tanpa login: yang membuka harus tahu token acaknya. */
const P2H_DOC = /^\/p2h-doc\/[A-Za-z0-9_-]{22}$/

/** Next mencocokkan route sesudah decode (`/%61ccess` = `/access`), jadi keputusan di sini juga. */
function decode(path: string): string {
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

/**
 * Alamat per site: `/mbma/live` diteruskan ke `/live` dengan header `x-fms-site`. Site yang tidak ada dan site tanpa
 * akses dijawab 404 yang sama. Controller mengecek akses sekali lagi (`requireUser`).
 */
export async function proxy(request: NextRequest): Promise<NextResponse> {
  const { pathname, search } = request.nextUrl
  const { site: id, path } = splitSite(pathname)
  const route = decode(path)
  const isApi = /^\/api(?:\/|$)/.test(route)

  // header kiriman klien selalu dibuang: server percaya x-fms-site
  const headers = new Headers(request.headers)
  headers.delete(SITE_HEADER)
  const next = () => NextResponse.next({ request: { headers } })
  const toSite = (site: string) => {
    headers.set(SITE_HEADER, site)
    const url = request.nextUrl.clone()
    url.pathname = path
    return NextResponse.rewrite(url, { request: { headers } })
  }
  const redirect = (to: string) => NextResponse.redirect(new URL(to, request.url))
  const say = (text: string, ...args: string[]) =>
    translate(localeFromCookieHeader(request.headers.get('cookie')), text, ...args)
  const json = (status: number, code: string, message: string) =>
    NextResponse.json({ error: { code, message } }, { status })
  const forbidden = (message: string) =>
    new NextResponse(message, { status: 403, headers: { 'content-type': 'text/plain; charset=utf-8' } })
  /** Halaman: tanpa rewrite tidak ada route yang cocok, jadi Next menampilkan halaman 404-nya. */
  const notFound = () =>
    isApi
      ? json(404, 'NOT_FOUND', say('{0} tidak ditemukan. Muat ulang halaman lalu coba lagi.', say('Site')))
      : next()

  if (id) {
    if (isGlobalPath(route)) return notFound()
    if (OWN_CHECK.test(route) || TABLET_PAGE.test(route) || P2H_DOC.test(route) || route === MANIFEST)
      return (await findSite(id)) ? toSite(id) : notFound()
  } else {
    if (isGlobalPath(route) || route === MANIFEST) return next()
    if (TABLET_PAGE.test(route) || OWN_CHECK.test(route)) {
      // aplikasi Android yang alamat servernya belum diberi nama site; file petanya ikut, supaya petanya tidak hilang
      const legacy = await findSite(env().LEGACY_TABLET_SITE)
      if (!legacy) return notFound()
      return isApi ? toSite(legacy.id) : redirect(withSite(legacy.id, path) + search)
    }
    if (isApi) return notFound()
  }

  const session = await getIronSession<Partial<SessionCookie>>(
    nextProxyCookies(request, next()),
    controlSessionOptions(),
  )
  const { account, sites } = session.userId ? await accountSites(session) : { account: null, sites: [] }
  if (!account) {
    if (isApi) return json(401, 'UNAUTHORIZED', say('Sesi berakhir. Silakan masuk lagi.'))
    return redirect(pathname === '/' ? '/login' : `/login?next=${encodeURIComponent(pathname + search)}`)
  }

  if (account.mustChangePassword) {
    return isApi
      ? json(403, 'PASSWORD_CHANGE_REQUIRED', say('Password harus diganti dulu. Buka halaman utama.'))
      : redirect('/password')
  }

  if (!id) {
    const last = landingSite(sites, request.cookies.get(LAST_SITE_COOKIE)?.value)
    return redirect(last && route !== '/' ? withSite(last, path) + search : landingPath(account, sites))
  }

  const site = sites.find((s) => s.id === id)
  if (!site) return notFound()
  if (isApi) return toSite(id)

  const role = site.roleId
  const access = await runWithSite(site, getRoleAccess)
  const home = homeFor(access, role)
  // role tanpa satu pun halaman: jangan redirect (cegah redirect berulang)
  if (!home) return forbidden(say('Akun ini belum punya menu. Hubungi developer untuk menambah akses.'))
  if (route === '/') return redirect(withSite(id, home))

  const item = menuForPath(route)
  if (item && !canAccess(access, role, item.key)) return redirect(withSite(id, `${home}?denied=${item.key}`))
  const response = toSite(id)
  if (item)
    response.cookies.set(LAST_SITE_COOKIE, id, {
      httpOnly: true,
      sameSite: 'lax',
      secure: env().COOKIE_SECURE,
      path: '/',
      maxAge: 365 * 24 * 60 * 60,
    })
  return response
}

/** Yang dikecualikan cuma file statis: tidak ada kode server yang bisa menerima `x-fms-site` palsu. */
export const config = {
  matcher: ['/((?!_next/static|_next/image|map/|brand/|media/|favicon.ico|icon.svg).*)'],
}
