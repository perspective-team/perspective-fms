import 'server-only'
import { NextResponse } from 'next/server'
import { tr } from '@/lib/i18n'
import { requireUser } from '../../auth/session'
import { Errors, ok, parseJson } from '../../http'
import { currentSite } from '../../site-context'
import { hasSession } from '../site-map/basemap.controller'
import { switchSiteProfileSchema } from './site-profile.schema'
import * as service from './site-profile.service'

/**
 * Profil site cuma untuk role developer (bukan hak akses menu: admin pun tidak boleh), karena ganti profil
 * mengganti seluruh isi database.
 */
async function requireDeveloper() {
  const user = await requireUser()
  if (user.role !== 'developer') throw Errors.forbidden()
  return user
}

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

/** `GET /api/settings/site-profile` */
export async function getController() {
  await requireDeveloper()
  return ok(await service.status())
}

/** `POST /api/settings/site-profile` `{ profile }`: worker seed ulang dengan profil itu (data diganti). */
export async function switchController(req: Request) {
  const user = await requireDeveloper()
  const input = await parseJson(req, switchSiteProfileSchema)
  return ok(await service.requestSwitch(input.profile, user.userId), 202)
}
