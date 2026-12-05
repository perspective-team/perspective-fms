import 'server-only'
import { unsealData } from 'iron-session'
import { NextResponse } from 'next/server'
import { tr } from '@/lib/i18n'
import { requireAccess } from '../../auth/guard'
import { CONTROL_COOKIE, TABLET_COOKIE } from '../../auth/session'
import { env } from '../../env'
import { AppError, ok, parseJson } from '../../http'
import { requireTablet } from '../tablet/tablet.service'
import { basemapIdSchema, createBasemapSchema, PART_SIZE, partNoSchema } from './basemap.schema'
import * as service from './basemap.service'
import { readTile, tilesExist } from './tiles'

const noStore = { headers: { 'Cache-Control': 'no-store' } }

export async function listController() {
  await requireAccess('site_editor')
  return NextResponse.json({ data: await service.list() }, noStore)
}

export async function createController(req: Request) {
  const user = await requireAccess('site_editor')
  return ok(await service.createUpload(await parseJson(req, createBasemapSchema), user.userId), 201)
}

export async function partController(req: Request, rawId: string, rawN: string) {
  await requireAccess('site_editor')
  const id = basemapIdSchema.parse(rawId)
  const n = partNoSchema.parse(rawN)
  // tolak sebelum membaca body kalau header sudah menyebut lebih dari 8 MB
  if (Number(req.headers.get('content-length') ?? 0) > PART_SIZE)
    throw new AppError(413, 'PART_TOO_BIG', tr('Potongan file lebih dari 8 MB.'))
  return ok(await service.putPart(id, n, new Uint8Array(await req.arrayBuffer())))
}

export async function completeController(rawId: string) {
  const user = await requireAccess('site_editor')
  return ok(await service.completeUpload(basemapIdSchema.parse(rawId), user.userId))
}

export async function activateController(rawId: string) {
  const user = await requireAccess('site_editor')
  return ok(await service.activate(basemapIdSchema.parse(rawId), user.userId))
}

export async function deactivateController(rawId: string) {
  const user = await requireAccess('site_editor')
  return ok(await service.deactivate(basemapIdSchema.parse(rawId), user.userId))
}

export async function removeController(rawId: string) {
  const user = await requireAccess('site_editor')
  return ok(await service.remove(basemapIdSchema.parse(rawId), user.userId))
}

/** Peta dasar aktif + overlay (semua role yang login). */
export async function siteMapController() {
  await requireAccess()
  return NextResponse.json({ data: await service.siteMap() }, noStore)
}

export async function tabletSiteMapController() {
  await requireTablet()
  return NextResponse.json({ data: await service.siteMap() }, noStore)
}

function cookieValue(header: string | null, name: string): string | null {
  for (const part of header?.split(';') ?? []) {
    const i = part.indexOf('=')
    if (i <= 0 || part.slice(0, i).trim() !== name) continue
    try {
      return decodeURIComponent(part.slice(i + 1).trim())
    } catch {
      return null // encoding rusak (mis. `%E0`) = tidak ada cookie valid, bukan 500
    }
  }
  return null
}

/**
 * Cookie control room atau tablet yang segel-nya valid. Sengaja tanpa query DB (tile diminta ratusan kali per
 * layar): akun yang dinonaktifkan masih bisa memuat gambar peta sampai cookie-nya kedaluwarsa (13 jam).
 */
async function hasSession(header: string | null): Promise<boolean> {
  const password = env().SESSION_SECRET
  const ttl = 13 * 60 * 60
  const control = cookieValue(header, CONTROL_COOKIE)
  if (control) {
    const s = await unsealData<{ userId?: string }>(control, { password, ttl }).catch(
      () => ({}) as { userId?: string },
    )
    if (s.userId) return true
  }
  const tablet = cookieValue(header, TABLET_COOKIE)
  if (tablet) {
    const s = await unsealData<{ sessionId?: number }>(tablet, { password, ttl }).catch(
      () => ({}) as { sessionId?: number },
    )
    if (s.sessionId) return true
  }
  return false
}

const TILE_PARAMS = /^\d{1,7}$/

/** Tile WebP peta dasar. Di luar `proxy.ts` (dicek di sini), supaya tablet juga bisa memuat. */
export async function tileController(
  req: Request,
  p: { id: string; z: string; x: string; y: string },
): Promise<Response> {
  if (!(await hasSession(req.headers.get('cookie')))) return new Response(null, { status: 401 })
  const id = basemapIdSchema.safeParse(p.id)
  const [z, x, y] = [p.z, p.x, p.y].map((v) => (TILE_PARAMS.test(v) ? Number(v) : Number.NaN)) as [
    number,
    number,
    number,
  ]
  // NaN gagal semua perbandingan, jadi parameter bukan angka ikut 404
  if (!id.success || !(z <= 20 && x < 2 ** z && y < 2 ** z)) return new Response(null, { status: 404 })
  if (!tilesExist(id.data)) return new Response(null, { status: 404 })
  const tile = readTile(id.data, z, x, y)
  if (!tile) return new Response(null, { status: 204 })
  return new Response(tile as Uint8Array<ArrayBuffer>, {
    headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'private, max-age=31536000, immutable' },
  })
}
