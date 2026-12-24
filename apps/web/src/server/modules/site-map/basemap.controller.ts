import 'server-only'
import { unsealData } from 'iron-session'
import { NextResponse } from 'next/server'
import { tr } from '@/lib/i18n'
import { requireAccess } from '../../auth/guard'
import { CONTROL_COOKIE, type ControlCookie, TABLET_COOKIE, type TabletSession } from '../../auth/session'
import { env } from '../../env'
import { AppError, ok, parseJson } from '../../http'
import { currentSite } from '../../site-context'
import { accountSites } from '../../sites'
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

const MAP_ACCESS_MS = 30_000
// shortcut: akses yang dicabut masih bisa memuat gambar peta paling lama 30 detik, buang cache ini kalau itu tidak boleh
const mapAccess = new Map<string, { at: number; allowed: Promise<boolean> }>()

/** Tile diminta ratusan kali per layar, jadi akses akun ke site ini tidak dibaca dari core tiap kali. */
function mayOpenMap(userId: string, siteId: string): Promise<boolean> {
  const key = `${siteId}:${userId}`
  const hit = mapAccess.get(key)
  if (hit && Date.now() - hit.at < MAP_ACCESS_MS) return hit.allowed
  const allowed = accountSites(userId).then(({ sites }) => sites.some((s) => s.id === siteId))
  mapAccess.set(key, { at: Date.now(), allowed })
  allowed.catch(() => mapAccess.delete(key))
  return allowed
}

/** Cookie control room yang akunnya boleh membuka site ini, atau cookie tablet milik site ini. */
export async function hasSession(header: string | null, siteId: string): Promise<boolean> {
  const password = env().SESSION_SECRET
  const ttl = 13 * 60 * 60
  const control = cookieValue(header, CONTROL_COOKIE)
  if (control) {
    const s: ControlCookie = await unsealData<ControlCookie>(control, { password, ttl }).catch(() => ({}))
    if (s.userId && (await mayOpenMap(s.userId, siteId))) return true
  }
  const tablet = cookieValue(header, TABLET_COOKIE)
  if (tablet) {
    const s = await unsealData<Partial<TabletSession>>(tablet, { password, ttl }).catch(
      (): Partial<TabletSession> => ({}),
    )
    if (s.sessionId && s.siteId === siteId) return true
  }
  return false
}

const TILE_PARAMS = /^\d{1,7}$/

/** Tile WebP peta dasar. Sesinya dicek di sini, bukan di `proxy.ts`, supaya tablet juga bisa memuat. */
export async function tileController(
  req: Request,
  p: { id: string; z: string; x: string; y: string },
): Promise<Response> {
  if (!(await hasSession(req.headers.get('cookie'), currentSite().id)))
    return new Response(null, { status: 401 })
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
