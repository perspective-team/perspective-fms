import 'server-only'
import { randomBytes } from 'node:crypto'
import { READY_REASON, SHIFT_CHANGE_REASON, shiftByDate } from '@fms/domain'
import QRCode from 'qrcode'
import { tr } from '@/lib/i18n'
import type { P2hDoc } from '@/lib/p2h-approval'
import { withSite } from '@/lib/site-path'
import { afterCommit } from '../../after-commit'
import type { ControlSession } from '../../auth/session'
import { Errors } from '../../http'
import { publishUi } from '../../ops'
import { currentSite } from '../../site-context'
import { openBreakdownForUnit } from '../breakdowns/breakdowns.repository'
import { publishTabletStatus } from '../tablet/tablet-hold'
import { liveUnit } from '../units/live.service'
import { siteNow } from '../units/units.controller'
import * as repo from './p2h.repository'

export const list = repo.list

export async function detail(id: number) {
  const d = await repo.find(id)
  if (!d) throw Errors.notFound('P2H')
  return d
}

const gone = () =>
  Errors.conflict(
    tr('P2H ini belum bisa atau sudah tidak bisa diputuskan. Muat ulang daftar untuk melihat statusnya.'),
  )

/** Lebih dari satu id = setujui sekaligus: cuma yang tanpa temuan dan bugarnya aman. */
export async function approve(ids: number[], user: ControlSession) {
  const at = await siteNow()
  const unique = [...new Set(ids)]
  const done = await repo.approve({
    ids: unique,
    tokens: unique.map(() => randomBytes(16).toString('base64url')),
    by: { id: user.userId, name: user.name },
    at,
    cleanOnly: unique.length > 1,
  })
  if (done.length === 0) throw gone()
  await afterCommit('kabar P2H disetujui', () =>
    Promise.all(
      done.map(async ({ unitId, loginAt }) => {
        await publishUi({ type: 'p2h_updated', data: { unitId } }, unitId)
        // status yang dipilih sambil menunggu (hujan, istirahat) dibiarkan. Yang lebih tua dari login = sisa operator
        // sebelumnya, worker belum memproses S04-nya
        const now = await liveUnit(unitId)
        const chosen =
          now?.since &&
          new Date(now.since) > loginAt &&
          !(now.st === 'standby' && now.rs === SHIFT_CHANGE_REASON)
        if (chosen || (await openBreakdownForUnit(unitId))) return
        await publishTabletStatus({
          unitId,
          actor: user.userId,
          at,
          status: 'standby',
          reasonCode: READY_REASON,
        })
      }),
    ),
  )
  return { approved: done.map((d) => d.id), skipped: unique.length - done.length }
}

export async function reject(id: number, reason: string, user: ControlSession) {
  const r = await repo.reject({ id, reason, by: { id: user.userId, name: user.name }, at: await siteNow() })
  if (!r) throw gone()
  await afterCommit('kabar P2H ditolak', () =>
    publishUi({ type: 'p2h_updated', data: { unitId: r.unitId } }, r.unitId),
  )
  return { id }
}

/** Alamat yang sama dengan yang dipakai membuka aplikasi: HP yang scan di lapangan menjangkau server lewat situ. */
function originOf(req: Request): string {
  const url = new URL(req.url)
  const proto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim()
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? url.host
  return `${proto === 'https' || proto === 'http' ? proto : url.protocol.slice(0, -1)}://${host}`
}

async function qrPng(req: Request, token: string | null): Promise<Response> {
  if (!token) throw Errors.notFound('QR P2H')
  const link = originOf(req) + withSite(currentSite().id, `/p2h-doc/${token}`)
  return new Response(new Uint8Array(await QRCode.toBuffer(link, { width: 640, margin: 4 })), {
    headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=86400' },
  })
}

export const qr = async (req: Request, id: number) => qrPng(req, await repo.tokenOf(id))
export const sessionQr = async (req: Request, sessionId: number) =>
  qrPng(req, await repo.sessionToken(sessionId))

/** `valid`: operatornya masih di unit itu dan shift-nya belum selesai. QR kemarin tetap terbuka, tapi tertulis tidak berlaku. */
export async function doc(token: string): Promise<(P2hDoc & { valid: boolean }) | null> {
  const d = await repo.findDoc(token)
  if (!d) return null
  return { ...d, valid: d.sessionOpen && (await siteNow()) < shiftByDate(d.shiftDate, d.shiftCode).end }
}
