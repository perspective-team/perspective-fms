import 'server-only'
import { type Db, isShiftClosed, lockShift, rebuildStateDay, sessionSummary, tripNear } from '@fms/db'
import { currentShiftSchedule, type ShiftInfo, shiftByDate, shiftsBetween } from '@fms/domain'
import { isHauler, type RoleId } from '@fms/shared'
import { tr } from '@/lib/i18n'
import { db, type Tx } from '../../db'
import { Errors } from '../../http'
import { publishOps, publishUi } from '../../ops'
import { audit } from '../master/master.repository'
import { delayCode } from '../tablet/tablet.repository'
import { siteNow } from '../units/units.controller'
import { unitClass } from '../units/units.repository'
import * as repo from './cutover.repository'
import type { Correction, CorrectionOf, ShiftKey } from './cutover.schema'

/** Berapa hari ke belakang yang bisa dipilih. */
const DAYS_BACK = 31

/** Membuka shift yang sudah ditutup: cuma role admin (bukan hak akses menu yang bisa diberikan ke role lain). */
const REOPEN_ROLES: readonly RoleId[] = ['admin', 'central_admin', 'developer']
export const canReopen = (role: RoleId) => REOPEN_ROLES.includes(role)

const entityId = (s: ShiftKey) => `${s.shiftDate}:${s.shiftCode}`

/** Shift yang sudah mulai. Tanggal di luar jadwal atau di masa depan ditolak. */
function shiftOf(s: ShiftKey, now: Date): ShiftInfo {
  let info: ShiftInfo
  try {
    info = shiftByDate(s.shiftDate, s.shiftCode)
  } catch {
    throw Errors.notFound(tr('Shift'))
  }
  if (info.start > now) throw Errors.badRequest(tr('Shift ini belum mulai.'))
  return info
}

export async function listShifts() {
  const now = await siteNow()
  const from = new Date(now.getTime() - DAYS_BACK * 86_400_000)
  const shifts = shiftsBetween(currentShiftSchedule(), from, now).reverse()
  const closes = await repo.closesSince(shifts.at(-1)?.shiftDate ?? '')
  const closed = new Map(closes.map((c) => [entityId(c), c]))
  return shifts.map((s) => {
    const c = closed.get(`${s.shiftDate}:${s.code}`)
    return {
      shiftDate: s.shiftDate,
      shiftCode: s.code,
      name: s.name,
      start: s.start.toISOString(),
      end: s.end.toISOString(),
      ended: s.end <= now,
      closedAt: c?.closedAt.toISOString() ?? null,
      closedBy: c?.closedBy ?? null,
    }
  })
}

export async function overview(key: ShiftKey) {
  const now = await siteNow()
  const s = shiftOf(key, now)
  const [units, trips, sessions, history] = await Promise.all([
    repo.units(s, new Date(Math.min(s.end.getTime(), now.getTime()))),
    repo.trips(key),
    repo.sessions(key),
    repo.history(key),
  ])
  return { units, trips, sessions, history }
}

/** Ritase satu unit (dialog di Site Monitor). */
export async function unitTrips(key: ShiftKey, unitId: string) {
  shiftOf(key, await siteNow())
  return repo.trips(key, unitId)
}

export async function unitStates(key: ShiftKey, unitId: string) {
  shiftOf(key, await siteNow())
  return repo.states(key, unitId)
}

type Applied = {
  action: string
  unitId: string
  from: unknown
  to: unknown
  trips?: true
  states?: true
  /** alat muat sebelum dan sesudah koreksi ritase */
  loaders?: (string | null)[]
}

const asDb = (tx: Tx) => tx as unknown as Db

const tripGone = () => Errors.notFound(tr('Ritase'))

async function cycleEdit(tx: Tx, c: CorrectionOf<'cycle_edit'>): Promise<Applied> {
  const t = await repo.tripForUpdate(tx, c, c.id)
  if (!t) throw tripGone()
  if (t.status === 'suspect') {
    throw Errors.conflict(tr('Ritase ini belum dihitung. Tekan Hitung dulu, baru datanya diubah.'))
  }
  const to = {
    operatorId: c.operatorId,
    materialCode: c.materialCode,
    payload: c.payload,
    loadGeofenceId: c.loadGeofenceId,
    dumpGeofenceId: c.dumpGeofenceId,
  }
  const from = {
    operatorId: t.operatorId,
    materialCode: t.materialCode,
    payload: Number(t.payload),
    loadGeofenceId: t.loadGeofenceId,
    dumpGeofenceId: t.dumpGeofenceId,
  }
  if (JSON.stringify(from) === JSON.stringify(to)) throw Errors.badRequest(tr('Tidak ada yang diubah.'))
  const before = await repo.tripLoader(tx, c.id)
  await repo.updateTrip(tx, c)
  const loaders = [before, await repo.tripLoader(tx, c.id)]
  return { action: 'cutover_cycle_edit', unitId: t.unitId, from, to, trips: true, loaders }
}

async function cycleAdd(tx: Tx, c: CorrectionOf<'cycle_add'>, s: ShiftInfo, now: Date): Promise<Applied> {
  if (!isHauler(await unitClass(c.unitId))) throw Errors.badRequest(tr('Ritase hanya untuk unit pengangkut.'))
  const at = new Date(c.dumpEndAt)
  if (at < s.start || at >= s.end || at > now) {
    throw Errors.badRequest(tr('Jam buang harus di dalam shift ini dan sudah lewat.'))
  }
  if (await tripNear(asDb(tx), { unitId: c.unitId, at })) {
    throw Errors.conflict(tr('Unit ini sudah punya ritase di sekitar jam itu. Periksa daftarnya dulu.'))
  }
  const id = await repo.insertTrip(tx, c)
  const { operatorId, materialCode, payload, loadGeofenceId, dumpGeofenceId, dumpEndAt } = c
  return {
    action: 'cutover_cycle_add',
    unitId: c.unitId,
    from: null,
    to: { id, dumpEndAt, operatorId, materialCode, payload, loadGeofenceId, dumpGeofenceId },
    trips: true,
    loaders: [await repo.tripLoader(tx, id)],
  }
}

async function cycleStatus(tx: Tx, c: CorrectionOf<'cycle_void' | 'cycle_accept'>): Promise<Applied> {
  const t = await repo.tripForUpdate(tx, c, c.id)
  if (!t) throw tripGone()
  const accept = c.type === 'cycle_accept'
  if ((t.status === 'suspect') !== accept) {
    throw Errors.conflict(tr('Ritase ini baru saja diubah orang lain. Muat ulang daftarnya.'))
  }
  await repo.setTripStatus(tx, c.id, accept ? 'manual' : 'suspect', accept ? null : 'voided')
  const row = { id: c.id, dumpEndAt: t.dumpEndAt.toISOString() }
  return {
    action: `cutover_${c.type}`,
    unitId: t.unitId,
    from: { ...row, status: t.status, suspectReason: t.suspectReason },
    to: { ...row, status: accept ? 'manual' : 'suspect' },
    trips: true,
    loaders: [await repo.tripLoader(tx, c.id)],
  }
}

async function fuel(tx: Tx, c: CorrectionOf<'fuel'>, s: ShiftInfo): Promise<Applied> {
  if (!(await unitClass(c.unitId))) throw Errors.notFound(tr('Unit {0}', c.unitId))
  const from = await repo.fuelTotal(tx, c.unitId, s)
  if (Math.abs(from - c.liters) < 0.05) throw Errors.badRequest(tr('Tidak ada yang diubah.'))
  await repo.scaleFuel(tx, c.unitId, s, from, c.liters)
  return { action: 'cutover_fuel', unitId: c.unitId, from: { liters: from }, to: { liters: c.liters } }
}

async function sessionHm(tx: Tx, c: CorrectionOf<'session_hm'>): Promise<Applied> {
  const s = await repo.sessionForUpdate(tx, c, c.id)
  if (!s) throw Errors.notFound(tr('Sesi operator'))
  if (c.hmLogout != null && !s.logoutAt) {
    throw Errors.conflict(tr('Sesi ini masih berjalan. HM akhir diisi setelah operator selesai shift.'))
  }
  if (c.hmLogin != null && c.hmLogout != null && c.hmLogout < c.hmLogin) {
    throw Errors.badRequest(tr('HM akhir tidak boleh lebih kecil dari HM awal.'))
  }
  if (s.hmLogin === c.hmLogin && s.hmLogout === c.hmLogout) {
    throw Errors.badRequest(tr('Tidak ada yang diubah.'))
  }
  await repo.updateSessionHm(tx, c)
  return {
    action: 'cutover_session_hm',
    unitId: s.unitId,
    from: { hmLogin: s.hmLogin, hmLogout: s.hmLogout },
    to: { hmLogin: c.hmLogin, hmLogout: c.hmLogout },
  }
}

async function status(tx: Tx, c: CorrectionOf<'status'>, s: ShiftInfo): Promise<Applied> {
  const from = new Date(c.from)
  const to = new Date(c.to)
  if (from >= to || from < s.start || to > s.end) {
    throw Errors.badRequest(tr('Jam mulai harus sebelum jam selesai, dan keduanya di dalam shift ini.'))
  }
  const needsCode = c.status === 'standby' || c.status === 'delay'
  if (needsCode !== (c.reasonCode != null))
    throw Errors.badRequest(tr('Pilih alasan standby atau delay dulu.'))
  if (c.reasonCode && (await delayCode(c.reasonCode))?.category !== c.status) {
    throw Errors.badRequest(tr('Alasan tidak cocok dengan status yang dipilih.'))
  }
  const rows = await repo.statesInRange(tx, c.unitId, from, to)
  if (rows.length === 0) throw Errors.conflict(tr('Unit ini tidak punya catatan status di jam itu.'))
  if (rows.some((r) => r.endedAt == null)) {
    throw Errors.conflict(
      tr('Rentang ini menyentuh status yang sedang berjalan. Ubah status sekarang dari Site Monitor.'),
    )
  }
  await repo.replaceStates(tx, c, rows)
  await rebuildStateDay(tx, { unitId: c.unitId, date: c.shiftDate })
  return {
    action: 'cutover_status',
    unitId: c.unitId,
    from: rows.map((r) => ({
      status: r.status,
      reasonCode: r.reasonCode,
      from: r.startedAt.toISOString(),
      to: r.endedAt?.toISOString() ?? null,
    })),
    to: { status: c.status, reasonCode: c.reasonCode, from: c.from, to: c.to },
    states: true,
  }
}

function apply(tx: Tx, c: Correction, s: ShiftInfo, now: Date): Promise<Applied> {
  switch (c.type) {
    case 'cycle_edit':
      return cycleEdit(tx, c)
    case 'cycle_add':
      return cycleAdd(tx, c, s, now)
    case 'cycle_void':
    case 'cycle_accept':
      return cycleStatus(tx, c)
    case 'fuel':
      return fuel(tx, c, s)
    case 'session_hm':
      return sessionHm(tx, c)
    case 'status':
      return status(tx, c, s)
  }
}

/** Ringkasan Shift selesai menyimpan ritase dan detik status, jadi ikut dihitung ulang. */
async function refreshSummaries(tx: Tx, key: ShiftKey, unitId: string) {
  for (const s of await repo.summarizedSessions(tx, key, unitId)) {
    const summary = await sessionSummary(asDb(tx), {
      unitId,
      from: s.loginAt,
      to: new Date(s.loginAt.getTime() + s.workSeconds * 1000),
      hmStart: s.hmLogin,
      hmEnd: s.hmLogout,
    })
    await repo.saveSummary(tx, s.id, summary)
  }
}

/** Satu koreksi: dikunci per shift, ditolak kalau shift ditutup, nilai lama dan baru masuk audit_log. */
export async function correct(c: Correction, actor: string) {
  const now = await siteNow()
  const s = shiftOf(c, now)
  const done = await db()
    .begin(async (tx) => {
      await lockShift(asDb(tx), c)
      if (await isShiftClosed(asDb(tx), c)) {
        throw Errors.conflict(tr('Shift ini sudah ditutup. Minta admin membukanya lagi.'))
      }
      const r = await apply(tx, c, s, now)
      if (r.trips || r.states) {
        for (const id of new Set([r.unitId, ...(r.loaders ?? [])])) if (id) await refreshSummaries(tx, c, id)
      }
      await audit(tx, actor, r.action, 'shift', entityId(c), {
        unitId: r.unitId,
        from: r.from,
        to: r.to,
        reason: c.reason || null,
      })
      return r
    })
    .catch((e) => {
      const code = (e as { code?: string } | null)?.code
      if (code === '23503')
        throw Errors.badRequest(tr('Pilihan sudah tidak ada. Muat ulang lalu pilih lagi.'))
      throw e
    })
  if (done.trips) await publishOps({ type: 'cycles_corrected', ts: now.toISOString(), actor })
  if (c.type === 'session_hm' && c.hmLogout != null) {
    await publishOps({
      type: 'session_hm_filled',
      ts: now.toISOString(),
      actor,
      unitId: done.unitId,
      sessionId: c.id,
    })
  }
  await publishUi({ type: 'site_changed', data: { kind: 'cutover' } })
  return { unitId: done.unitId }
}

export async function close(key: ShiftKey, actor: string) {
  const now = await siteNow()
  if (shiftOf(key, now).end > now) {
    throw Errors.conflict(tr('Shift ini masih berjalan. Tutup setelah jam shift selesai.'))
  }
  await db().begin(async (tx) => {
    await lockShift(asDb(tx), key)
    if (await isShiftClosed(asDb(tx), key)) throw Errors.conflict(tr('Shift ini sudah ditutup.'))
    const units = await repo.openTabletUnits(tx, key)
    if (units.length > 0) {
      throw Errors.conflict(
        tr(
          'Masih ada operator yang login dari shift ini: {0}. Minta Shift selesai di tabletnya, atau ganti operatornya di Site Monitor, lalu tutup lagi.',
          units.join(', '),
        ),
      )
    }
    await repo.insertClose(tx, key, actor, now)
    await audit(tx, actor, 'cutover_close', 'shift', entityId(key), {})
  })
  await publishUi({ type: 'site_changed', data: { kind: 'cutover' } })
  return { closed: true }
}

export async function reopen(key: ShiftKey & { reason?: string }, user: { userId: string; role: RoleId }) {
  if (!canReopen(user.role)) throw Errors.forbidden()
  await db().begin(async (tx) => {
    await lockShift(asDb(tx), key)
    if (!(await repo.deleteClose(tx, key))) throw Errors.conflict(tr('Shift ini belum ditutup.'))
    await audit(tx, user.userId, 'cutover_reopen', 'shift', entityId(key), { reason: key.reason || null })
  })
  await publishUi({ type: 'site_changed', data: { kind: 'cutover' } })
  return { closed: false }
}
