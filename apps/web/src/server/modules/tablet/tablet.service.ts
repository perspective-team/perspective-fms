import 'server-only'
import { shiftAt } from '@fms/domain'
import { KEYS, type UnitLive, type UnitStatus } from '@fms/shared'
import { masterFiles } from '@fms/shared/master'
import bcrypt from 'bcryptjs'
import { tr } from '@/lib/i18n'
import { type TabletSession, tabletSession } from '../../auth/session'
import { AppError, Errors } from '../../http'
import { publishOps, sendSim } from '../../ops'
import { redis } from '../../redis'
import { getBreakdown, openBreakdownForUnit } from '../breakdowns/breakdowns.repository'
import * as breakdowns from '../breakdowns/breakdowns.service'
import { listMessages } from '../chat/chat.repository'
import * as chat from '../chat/chat.service'
import { siteNow } from '../units/units.controller'
import {
  activeOrderRoute,
  closeSession,
  delayCodesForTablet,
  openSession,
  operatorForLogin,
  reasonCategory,
  roster,
  saveP2h,
  sessionActive,
  tabletContext,
  tabletUnits,
  unitHasTablet,
} from './tablet.repository'

async function live(unitId: string): Promise<UnitLive | null> {
  const raw = await redis().get(KEYS.liveUnit(unitId))
  return raw ? (JSON.parse(raw) as UnitLive) : null
}

/** Sesi tablet yang valid (cookie + baris operator_session masih terbuka). */
export async function requireTablet(): Promise<TabletSession> {
  const s = await tabletSession()
  if (!s.unitId || !s.operatorId || !s.sessionId || !(await sessionActive(s.sessionId))) {
    throw new AppError(
      401,
      'TABLET_LOGIN_REQUIRED',
      tr('Operator belum masuk di tablet ini. Pilih nama dan masukkan PIN.'),
    )
  }
  return { unitId: s.unitId, operatorId: s.operatorId, sessionId: s.sessionId }
}

export async function units() {
  return tabletUnits()
}

export async function rosterFor(unitId: string) {
  if (!(await unitHasTablet(unitId))) throw Errors.notFound(tr('Tablet unit {0}', unitId))
  const now = await siteNow()
  const shift = shiftAt(now)
  const crew = shift.code === 'DS' ? 'A' : 'B'
  return { shiftName: shift.name, crew, operators: await roster(unitId, crew) }
}

export async function login(unitId: string, operatorId: string, pin: string) {
  if (!(await unitHasTablet(unitId))) throw Errors.notFound(tr('Tablet unit {0}', unitId))
  const op = await operatorForLogin(operatorId)
  const valid = op?.pinHash ? await bcrypt.compare(pin, op.pinHash) : false
  if (!op?.isActive || !valid) {
    throw new AppError(401, 'INVALID_PIN', tr('PIN salah. Coba lagi, atau hubungi pengawas kalau lupa PIN.'))
  }
  const at = await siteNow()
  const shift = shiftAt(at)
  const u = await live(unitId)
  const sessionId = await openSession({
    unitId,
    operatorId,
    shiftDate: shift.shiftDate,
    shiftCode: shift.code,
    at,
    hm: u?.hm ?? null,
  })
  const s = await tabletSession()
  s.unitId = unitId
  s.operatorId = operatorId
  s.sessionId = sessionId
  await s.save()
  await publishOps({
    type: 'operator_session',
    ts: at.toISOString(),
    actor: operatorId,
    unitId,
    operatorId,
    sessionId,
  })
  // operator asli memegang unit: operator tiruan simulator berhenti mengambil aksi
  await sendSim({ cmd: 'tablet', unitId, attached: true })
  return { unitId, operator: { id: op.id, name: op.name }, sessionId }
}

export async function logout() {
  const s = await tabletSession()
  if (s.sessionId && s.unitId) {
    const at = await siteNow()
    const u = await live(s.unitId)
    await closeSession(s.sessionId, at, u?.hm ?? null)
    await publishOps({
      type: 'operator_session',
      ts: at.toISOString(),
      actor: s.operatorId ?? 'tablet',
      unitId: s.unitId,
      operatorId: null,
      sessionId: null,
    })
    await sendSim({ cmd: 'tablet', unitId: s.unitId, attached: false })
  }
  s.destroy()
  return { loggedOut: true }
}

export async function p2h(t: TabletSession, items: Record<string, boolean>, note?: string) {
  const failed = Object.entries(items)
    .filter(([, ok]) => !ok)
    .map(([k]) => k)
  await saveP2h(t.sessionId, { items, note: note ?? null, at: (await siteNow()).toISOString(), failed })
  if (failed.length === 0) await setStatus(t, 'operating', null)
  return { ok: failed.length === 0, failed }
}

export async function setStatus(t: TabletSession, status: UnitStatus, reasonCode: string | null) {
  if (reasonCode) {
    const cat = await reasonCategory(reasonCode)
    if (!cat) throw Errors.badRequest(tr('Alasan tidak dikenal.'))
    if (cat !== status && !(status === 'maintenance' && cat === 'maintenance')) {
      throw Errors.badRequest(tr('Alasan tidak cocok dengan status yang dipilih.'))
    }
  } else if (status === 'standby' || status === 'delay') {
    throw Errors.badRequest(tr('Pilih alasan standby atau delay dulu.'))
  }
  if (await openBreakdownForUnit(t.unitId)) {
    throw Errors.conflict(
      tr('Unit masih breakdown. Status kembali ke Operasi setelah control room menyelesaikan perbaikan.'),
    )
  }
  const at = await siteNow()
  await publishOps({
    type: 'status_set',
    ts: at.toISOString(),
    actor: t.operatorId,
    unitId: t.unitId,
    status,
    reasonCode,
    source: 'tablet',
  })
  await sendSim({ cmd: 'set_status', unitId: t.unitId, status, reasonCode })
  return { status, reasonCode }
}

export async function reportBreakdown(t: TabletSession, categoryCode: string, note?: string) {
  return breakdowns.create({ unitId: t.unitId, categoryCode, note }, t.operatorId, 'tablet', t.operatorId)
}

export async function sendMessage(t: TabletSession, body: string, quickCode: string | null) {
  const u = await live(t.unitId)
  const site = (await import('@fms/shared/config')).loadSiteConfig()
  if (!quickCode && u && u.spd > site.rules.chat.block_free_text_over_kmh) {
    throw Errors.conflict(tr('Ketik pesan saat unit berhenti. Saat jalan pakai tombol pesan cepat.'))
  }
  return chat.sendFromOperator(t.unitId, t.operatorId, { body, quickCode })
}

export async function readMessages(t: TabletSession) {
  return chat.read(`unit:${t.unitId}`, 'operator')
}

/** Semua yang dibutuhkan layar tablet dalam satu panggilan. */
export async function state(t: TabletSession) {
  const now = await siteNow()
  const shift = shiftAt(now)
  const { openOrdersForUnit } = await import('../dispatch/dispatch.repository')
  const [ctx, u, codes, messages, broadcastAll, openBd, orders, orderRoute] = await Promise.all([
    tabletContext(t.unitId, t.operatorId),
    live(t.unitId),
    delayCodesForTablet(),
    listMessages(`unit:${t.unitId}`, 50),
    listMessages('broadcast:all', 5),
    openBreakdownForUnit(t.unitId),
    openOrdersForUnit(t.unitId),
    activeOrderRoute(t.unitId),
  ])
  const fleetBroadcast = ctx.fleet ? await listMessages(`broadcast:${ctx.fleet.id}`, 5) : []
  const quick = masterFiles.quickMessages()
  const cats = masterFiles.breakdownCategories().map((c) => ({ code: c.code, name: c.name, icon: c.icon }))
  const site = (await import('@fms/shared/config')).loadSiteConfig()
  return {
    now: now.toISOString(),
    shift: {
      code: shift.code,
      name: shift.name,
      date: shift.shiftDate,
      theme: site.shifts.find((s) => s.code === shift.code)?.tablet_theme ?? 'dark',
    },
    unit: ctx.unit,
    operator: ctx.operator,
    fleet: ctx.fleet,
    live: u,
    delayCodes: codes,
    quickMessages: quick.operator_to_dispatcher ?? [],
    breakdownCategories: cats,
    messages,
    broadcasts: [...broadcastAll, ...fleetBroadcast]
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .slice(-5),
    breakdown: openBd ? await getBreakdown(openBd) : null,
    rules: { chatBlockOverKmh: site.rules.chat.block_free_text_over_kmh },
    orders,
    orderRoute,
    loaders: Object.fromEntries(
      (await import('../dispatch/dispatch.repository').then((m) => m.fleets())).map((f) => [
        f.id,
        f.loaderUnitId,
      ]),
    ),
  }
}
