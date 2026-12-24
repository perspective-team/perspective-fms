import 'server-only'
import { NextResponse } from 'next/server'
import { tr } from '@/lib/i18n'
import { Errors } from '../../http'
import { currentSite } from '../../site-context'
import { hasSession } from '../site-map/basemap.controller'
import * as service from './site-profile.service'

/** File peta dibuka control room dan tablet, jadi cukup salah satu sesinya untuk site ini. */
async function requireMapSession(req: Request) {
  if (!(await hasSession(req.headers.get('cookie'), currentSite().id))) throw Errors.unauthorized()
}

/**
 * `GET /api/map/layout`: GeoJSON mentah (bukan `{ data }`) karena dipakai langsung sebagai URL source MapLibre.
 * Cache 5 menit.
 */
export async function layoutController(req: Request) {
  await requireMapSession(req)
  return NextResponse.json(service.layout(), { headers: { 'cache-control': 'private, max-age=300' } })
}

/**
 * `GET /api/map/site/<file>`: file peta profil site aktif (basemap, jalan, KM, kontur, meta). Dulu statis di
 * `/map/*` (selalu bka); sekarang ikut profil, jadi site MBMA tampil dengan petanya sendiri. Nama file
 * dibatasi daftar tetap.
 */
export async function siteFileController(req: Request, file: string) {
  await requireMapSession(req)
  const found = service.siteFile(file)
  if (!found) throw Errors.notFound(tr('File peta'))
  return new NextResponse(new Uint8Array(found.body), {
    headers: { 'content-type': found.type, 'cache-control': 'private, max-age=300' },
  })
}
