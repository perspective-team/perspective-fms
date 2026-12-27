import 'server-only'
import { isShiftClosed, type NewAlert } from '@fms/db'
import { fmtDateTime, shiftAt } from '@fms/domain'
import { tr } from '@/lib/i18n'
import { type TabletSession, tabletSession } from '../../auth/session'
import { db } from '../../db'
import { AppError, Errors } from '../../http'
import { logger } from '../../logger'
import { publishUi } from '../../ops'
import { readyRedis } from '../../redis-ready'
import { currentSite } from '../../site-context'
import { getBreakdown, openBreakdownForUnit } from '../breakdowns/breakdowns.repository'
import { messageSent } from '../chat/chat.repository'
import { sendFromOperator } from '../chat/chat.service'
import { siteNow } from '../units/units.controller'
import { sessionInfo } from './tablet.repository'
import { type SyncItem, syncItemSchema } from './tablet.schema'
import { liveSession, loginRequired, reportBreakdown, setStatus, touchTablet } from './tablet.service'
import {
  breakdownCategory,
  breakdownKnown,
  newerOwnStatus,
  type SyncKind,
  type SyncOutcome,
  savedOutcome,
  saveOutcome,
  statusChangedAfter,
} from './tablet-sync.repository'

const APPLIED: SyncOutcome = { outcome: 'applied', code: null, message: null }
/** kiriman operator sendiri yang lebih baru sudah berlaku: cukup jadi catatan, tidak perlu ditampilkan */
const SUPERSEDED: SyncOutcome = { outcome: 'recorded', code: 'SUPERSEDED', message: null }

/**
 * Pemilik cookie tablet, sesinya boleh sudah ditutup atau lewat batas login: kiriman yang tertinggal tetap diterima
 * sebagai catatan atas nama operator aslinya.
 */
export async function cookieOwner(): Promise<TabletSession> {
  const s = await tabletSession()
  const siteId = currentSite().id
  if (s.siteId !== siteId || !s.unitId || !s.operatorId || !s.sessionId) throw loginRequired()
  return { siteId, unitId: s.unitId, operatorId: s.operatorId, sessionId: s.sessionId }
}

type Result = SyncOutcome & { clientId: string }

/**
 * Terima kiriman yang tertunda di tablet. Diproses dari yang terbaru: status terbaru yang sah yang berlaku, yang lebih
 * lama cuma catatan. Kiriman yang gagal karena gangguan server tidak ada di hasil, jadi tablet menyimpannya dan
 * mencoba lagi. Efek dijalankan dulu baru hasilnya disimpan: semuanya aman diulang kalau server mati di tengah.
 */
export async function sync(t: TabletSession, raw: { clientId: string }[]): Promise<{ results: Result[] }> {
  // tanpa Redis jam site jatuh ke jam server: sesi bisa salah dianggap berakhir dan hasilnya tersimpan. Tablet mencoba lagi
  if (!readyRedis())
    throw new AppError(503, 'UNAVAILABLE', tr('Server sedang terganggu. Coba lagi sebentar lagi.'))
  const info = await sessionInfo(t.sessionId)
  if (!info) throw loginRequired()
  const live = (await liveSession(t.sessionId)) !== null
  if (live) await touchTablet(t.sessionId)

  const results: Result[] = []
  const items: SyncItem[] = []
  for (const r of raw) {
    const p = syncItemSchema.safeParse(r)
    if (p.success) items.push(p.data)
    else
      results.push({
        clientId: r.clientId,
        ...rejected('INVALID', tr('Isi kiriman tidak dikenal. Kirim ulang dari layar utama.')),
      })
  }
  // jam sama: yang belakangan masuk antrean dianggap lebih baru (sort stabil sesudah dibalik)
  items.reverse().sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
  let ownApplied = false
  let held = false
  for (const item of items) {
    // yang lebih baru gagal diproses: status yang lebih lama menunggu, jangan sampai berlaku menggantikannya
    if (held && item.kind === 'status') continue
    try {
      const r = await receive(t, info, live, item, ownApplied)
      if (item.kind !== 'message' && r.outcome === 'applied') ownApplied = true
      results.push({ clientId: item.clientId, ...r })
    } catch (err) {
      logger.error({ err, kind: item.kind }, 'kiriman tertunda tablet gagal diproses, menunggu dikirim ulang')
      if (item.kind !== 'message') held = true
    }
  }
  return { results }
}

function rejected(code: string, message: string): SyncOutcome {
  return { outcome: 'rejected', code, message }
}
function recorded(code: string, message: string): SyncOutcome {
  return { outcome: 'recorded', code, message }
}

async function receive(
  t: TabletSession,
  info: { loginAt: Date },
  live: boolean,
  item: SyncItem,
  ownApplied: boolean,
): Promise<SyncOutcome> {
  // satu cookie cuma boleh mengirim atas nama sesinya sendiri
  if (item.sessionId !== t.sessionId || item.unitId !== t.unitId)
    return rejected('SESSION_MISMATCH', tr('Kiriman ini milik sesi operator lain, jadi tidak dikirim.'))
  const saved = await savedOutcome(t.sessionId, item.clientId)
  if (saved) return saved
  const now = await siteNow()
  // jam tablet bisa meleset: tidak pernah sebelum login atau di masa depan
  const at = new Date(Math.max(info.loginAt.getTime(), Math.min(now.getTime(), Date.parse(item.at))))
  const result = await decide(t, live, item, at, now, ownApplied)
  const alert =
    item.kind === 'breakdown' && result.outcome === 'recorded'
      ? await missedBreakdown(t, item, at, now)
      : null
  if (alert)
    result.message = tr(
      'Laporan telat sampai, status unit tidak diubah jadi Breakdown. Control room dapat peringatan, kabari juga lewat radio.',
    )
  const raised = await saveOutcome(
    {
      sessionId: t.sessionId,
      clientId: item.clientId,
      kind: item.kind,
      payload: item.payload,
      at,
      receivedAt: now,
      ...result,
    },
    alert,
  )
  // alert sudah tersimpan: gagal disiarkan tidak boleh membuat kirimannya diulang
  if (raised)
    await publishUi({ type: 'alert', data: raised }).catch((err) =>
      logger.error({ err }, 'alert breakdown telat gagal disiarkan'),
    )
  // permintaan kembar yang selesai duluan yang menang: jawab hasil yang tersimpan
  return (await savedOutcome(t.sessionId, item.clientId)) ?? result
}

/**
 * Breakdown yang cuma jadi catatan (sesi atau shift sudah ditutup, status unit sudah diubah control room): control room
 * tetap wajib tahu. null = sudah tahu dari laporan breakdown lain.
 */
async function missedBreakdown(
  t: TabletSession,
  item: Extract<SyncItem, { kind: 'breakdown' }>,
  at: Date,
  now: Date,
): Promise<NewAlert | null> {
  if (await breakdownKnown(t.unitId, at)) return null
  const { categoryCode, note } = item.payload
  const cat = await breakdownCategory(categoryCode)
  // teks alert disimpan Indonesia (data), diterjemahkan saat tampil
  return {
    type: 'breakdown',
    severity: 'warning',
    unitId: t.unitId,
    title: `${t.unitId} laporan breakdown telat: ${cat?.name ?? categoryCode}`,
    message: `Ditekan operator ${fmtDateTime(at)} saat tablet putus. Status unit tidak diubah, cek unit lewat radio.${note ? ` Catatan: ${note}` : ''}`,
    targetRoles: ['dispatcher', 'maintenance', ...(cat?.safetyAlert ? ['safety'] : [])],
    createdAt: now,
    actor: t.operatorId,
    payload: { categoryCode, operatorId: t.operatorId, reportedAt: at.toISOString() },
  }
}

async function decide(
  t: TabletSession,
  live: boolean,
  item: SyncItem,
  at: Date,
  now: Date,
  ownApplied: boolean,
): Promise<SyncOutcome> {
  // pesan ini sudah sampai lewat jalur biasa, cuma balasannya yang hilang
  if (item.kind === 'message' && (await messageSent(`unit:${t.unitId}`, item.clientId))) return APPLIED
  if (!live)
    return recorded(
      'SESSION_CLOSED',
      tr('Sesi sudah ditutup sebelum ini terkirim. Hanya jadi catatan, control room tidak menerimanya.'),
    )
  if (item.kind !== 'message') {
    if ((await shiftClosed(at)) || (await shiftClosed(now)))
      return recorded('SHIFT_CLOSED', tr('Shift sudah ditutup control room. Hanya jadi catatan.'))
    // breakdown tidak pernah kalah oleh status operator sendiri: control room wajib tahu
    if (item.kind === 'status' && (ownApplied || (await newerOwnStatus(t.sessionId, at)))) return SUPERSEDED
    const own = item.kind === 'breakdown' ? { breakdownBy: t.operatorId } : item.payload
    if (await statusChangedAfter(t.unitId, at, own))
      return recorded(
        'NEWER_STATUS',
        tr('Status unit sudah diubah lagi setelah ini. Hanya jadi catatan, cek status sekarang.'),
      )
  }
  try {
    if (item.kind === 'message') {
      await sendFromOperator(t.unitId, t.operatorId, { ...item.payload, clientId: item.clientId }, at)
    } else if (item.kind === 'breakdown') {
      await reportBreakdown(t, item.payload.categoryCode, item.payload.note, at)
    } else {
      // mulai kerja pertama butuh P2H dan penugasan yang dilihat operator: cuma lewat layar yang tersambung
      if (item.payload.status === 'operating' && !(await sessionInfo(t.sessionId))?.workStarted)
        return rejected('WORK_NOT_STARTED', tr('Mulai kerja hanya bisa saat ada koneksi.'))
      await setStatus(t, item.payload.status, item.payload.reasonCode, at)
    }
  } catch (err) {
    if (err instanceof AppError && err.status < 500) return rejected(err.code, err.message)
    throw err
  }
  return APPLIED
}

function shiftClosed(at: Date): Promise<boolean> {
  const s = shiftAt(at)
  return isShiftClosed(db(), { shiftDate: s.shiftDate, shiftCode: s.code })
}

/**
 * Kiriman langsung (tablet tersambung) dengan client id: hasilnya disimpan supaya kirim ulang sesudah balasan hilang
 * tidak dijalankan dua kali. `replay` = jawaban untuk kiriman yang sudah berlaku.
 */
async function once<T>(
  t: TabletSession,
  p: { clientId?: string; kind: SyncKind; payload: unknown },
  run: () => Promise<T>,
  replay: () => Promise<T>,
): Promise<T> {
  const { clientId, kind, payload } = p
  if (!clientId) return run()
  const saved = await savedOutcome(t.sessionId, clientId)
  if (saved?.outcome === 'applied') return replay()
  if (saved) throw Errors.conflict(saved.message ?? tr('Status yang lebih baru sudah berlaku.'))
  const at = await siteNow()
  const r = await run()
  await saveOutcome({ sessionId: t.sessionId, clientId, kind, payload, at, receivedAt: at, ...APPLIED })
  return r
}

export function setStatusOnce(
  t: TabletSession,
  { clientId, ...payload }: Extract<SyncItem, { kind: 'status' }>['payload'] & { clientId?: string },
) {
  return once<{ status: string; reasonCode: string | null }>(
    t,
    { clientId, kind: 'status', payload },
    () => setStatus(t, payload.status, payload.reasonCode),
    async () => payload,
  )
}

export function reportBreakdownOnce(
  t: TabletSession,
  { clientId, ...payload }: Extract<SyncItem, { kind: 'breakdown' }>['payload'] & { clientId?: string },
) {
  return once(
    t,
    { clientId, kind: 'breakdown', payload },
    () => reportBreakdown(t, payload.categoryCode, payload.note),
    // breakdown-nya bisa sudah selesai: null, laporannya tetap pernah masuk
    async () => {
      const id = await openBreakdownForUnit(t.unitId)
      return id ? await getBreakdown(id) : null
    },
  )
}
