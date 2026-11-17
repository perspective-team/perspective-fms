import 'server-only'
import { type Db, loadShiftSchedule } from '@fms/db'
import {
  planShiftChange,
  type ShiftChangeInput,
  type ShiftSchedule,
  type ShiftScheduleVersion,
  scheduleStatus,
  scheduleToWire,
  setShiftSchedule,
  shiftAtIn,
  trimSchedule,
  versionToWire,
} from '@fms/domain'
import { ishomaWindowMinutes, KEYS } from '@fms/shared'
import { loadSiteConfig } from '@fms/shared/config'
import { tr } from '@/lib/i18n'
import type {
  ClientSchedule,
  PreviewResult,
  ShiftsOverview,
  ShiftVersionRow,
  ShiftVersionStatus,
} from '@/lib/shifts'
import { db } from '../../db'
import { AppError } from '../../http'
import { logger } from '../../logger'
import { publishOps, publishUi, sendSim } from '../../ops'
import { redis } from '../../redis'
import { invalidateShiftSchedule, syncShiftSchedule } from '../../shift-schedule'
import { siteNow } from '../units/units.controller'
import * as repo from './shifts.repository'
import type { SaveShiftChangeInput } from './shifts.schema'

/** Batas tunggu tiap pemberitahuan setelah simpan; DB sudah tersimpan, proses lain menyusul lewat versi. */
const NOTIFY_TIMEOUT_MS = 1_000

function ishomaWindow(): number {
  return ishomaWindowMinutes(loadSiteConfig())
}

function versionStatus(
  row: repo.VersionDbRow,
  status: ReturnType<typeof scheduleStatus>,
): ShiftVersionStatus {
  if (row.cancelledAt) return 'cancelled'
  const at = row.effectiveFrom?.getTime() ?? null
  const same = (v: ShiftScheduleVersion | null) =>
    v !== null && (v.transitionStart ? v.effectiveFrom.getTime() : null) === at
  if (same(status.inTransition)) return 'transition'
  if (same(status.scheduled)) return 'scheduled'
  if (same(status.active)) return 'active'
  return 'past'
}

export async function overview(sql: Db = db()): Promise<ShiftsOverview> {
  const [rows, schedule, now] = await Promise.all([repo.listVersions(sql), loadShiftSchedule(sql), siteNow()])
  const status = scheduleStatus(schedule, now)
  const ds = loadSiteConfig().schedule.ishoma.find((i) => i.shift === 'DS')
  const versions: ShiftVersionRow[] = rows.map((r) => ({
    id: r.id,
    effectiveFrom: r.effectiveFrom?.toISOString() ?? null,
    transitionStart: r.transitionStart?.toISOString() ?? null,
    dsStart: r.dsStart,
    nsStart: r.nsStart,
    dsIshomaStart: r.dsIshomaStart,
    nsIshomaStart: r.nsIshomaStart,
    status: versionStatus(r, status),
    createdByName: r.createdByName,
    createdAt: r.createdAt.toISOString(),
    cancelledAt: r.cancelledAt?.toISOString() ?? null,
    cancelledByName: r.cancelledByName,
  }))
  return {
    now: now.toISOString(),
    ishomaWindowMin: ishomaWindow(),
    ishoma: { durationMin: ds?.duration_min ?? 60, groups: ds?.staggered_groups ?? 1 },
    versions,
  }
}

/** Hitung rencana tanpa menyimpan (dihitung server supaya sama persis dengan yang disimpan). */
export async function preview(input: ShiftChangeInput, sql: Db = db()): Promise<PreviewResult> {
  const [schedule, now] = await Promise.all([loadShiftSchedule(sql), siteNow()])
  const plan = planShiftChange(schedule, now, input, { ishomaWindowMin: ishomaWindow() })
  if (!plan.ok) {
    return {
      ok: false,
      now: now.toISOString(),
      code: plan.code,
      field: plan.field,
      message: tr(plan.message),
    }
  }
  return {
    ok: true,
    now: now.toISOString(),
    version: versionToWire(plan.version),
    transition: {
      code: plan.transition.code,
      shiftDate: plan.transition.shiftDate,
      start: plan.transition.start.toISOString(),
      end: plan.transition.end.toISOString(),
    },
    replacesScheduled: plan.replacesScheduled,
  }
}

/** Simpan perubahan (menggantikan yang terjadwal). Shift berganti sejak pratinjau = 409. */
export async function save(
  input: SaveShiftChangeInput,
  actor: string,
  sql: Db = db(),
): Promise<ShiftsOverview> {
  const now = await siteNow()
  await sql.begin(async (tx) => {
    await repo.lockSchedule(tx)
    const schedule = await loadShiftSchedule(tx)
    const { expectTransitionStart, expectScheduledId, ...change } = input
    // cek basi dulu: validitas rencana bisa bergantung pada shift yang sedang berjalan
    const { scheduled } = scheduleStatus(schedule, now)
    const base = scheduled ? schedule.filter((v) => v !== scheduled) : schedule
    if (shiftAtIn(base, now).end.getTime() !== new Date(expectTransitionStart).getTime()) {
      throw new AppError(
        409,
        'SHIFT_PLAN_STALE',
        tr('Shift sudah berganti sejak pratinjau dibuat. Cek pratinjau baru, lalu simpan lagi.'),
      )
    }
    const plan = planShiftChange(schedule, now, change, { ishomaWindowMin: ishomaWindow() })
    if (!plan.ok) throw new AppError(400, 'SHIFT_INVALID', tr(plan.message))
    // batalkan yang terjadwal dulu: unique index parsial cuma untuk baris yang belum dibatalkan
    const replacedId = await repo.cancelPending(tx, now, actor)
    // jadwal terjadwal admin lain yang belum dilihat jangan ikut terbuang diam-diam (throw = rollback)
    if (replacedId !== expectScheduledId) {
      throw new AppError(
        409,
        'SHIFT_PLAN_STALE',
        tr('Ada perubahan jadwal baru dari pengguna lain. Muat ulang lalu cek pratinjau lagi.'),
      )
    }
    const id = await repo.insertVersion(tx, plan.version, actor, now)
    await repo.audit(tx, actor, 'shift_schedule_update', id, {
      version: versionToWire(plan.version),
      replacedId,
      transition: {
        code: plan.transition.code,
        start: plan.transition.start.toISOString(),
        end: plan.transition.end.toISOString(),
      },
    })
  })
  await afterChange(sql, now, actor)
  return overview(sql)
}

/** Batalkan perubahan terjadwal selama shift transisinya belum mulai. */
export async function cancelScheduled(actor: string, sql: Db = db()): Promise<ShiftsOverview> {
  const now = await siteNow()
  await sql.begin(async (tx) => {
    await repo.lockSchedule(tx)
    const id = await repo.cancelPending(tx, now, actor)
    if (id === null) {
      const { inTransition } = scheduleStatus(await loadShiftSchedule(tx), now)
      if (inTransition) {
        throw new AppError(
          409,
          'SHIFT_TRANSITION_STARTED',
          tr(
            'Shift transisi sudah mulai, perubahan tidak bisa dibatalkan lagi. Simpan jadwal baru kalau perlu.',
          ),
        )
      }
      throw new AppError(
        409,
        'SHIFT_NOTHING_SCHEDULED',
        tr('Tidak ada perubahan jadwal yang terjadwal. Muat ulang halaman untuk melihat jadwal terbaru.'),
      )
    }
    await repo.audit(tx, actor, 'shift_schedule_cancel', id, {})
  })
  await afterChange(sql, now, actor)
  return overview(sql)
}

function notify(p: () => Promise<unknown>, what: string): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what}: lewat ${NOTIFY_TIMEOUT_MS} ms`)), NOTIFY_TIMEOUT_MS)
  })
  return Promise.race([Promise.resolve().then(p), timeout])
    .then(() => undefined)
    .catch((err) => logger.warn({ err }, `jadwal shift tersimpan, ${what} gagal`))
    .finally(() => clearTimeout(timer))
}

/**
 * Sebarkan jadwal baru (urutan tetap): versi Redis naik, salinan JSON untuk simulator, worker lewat
 * `evt:ops`, simulator lewat `cmd:sim`, browser lewat `site_changed`, lalu proses web ini.
 */
async function afterChange(sql: Db, now: Date, actor: string): Promise<void> {
  const s: ShiftSchedule = await loadShiftSchedule(sql)
  invalidateShiftSchedule()
  await notify(() => redis().incr(KEYS.shiftScheduleVersion), 'naikkan versi')
  await notify(() => redis().set(KEYS.shiftSchedule, JSON.stringify(scheduleToWire(s))), 'tulis salinan')
  await notify(
    () => publishOps({ type: 'shift_schedule_changed', ts: now.toISOString(), actor }),
    'kirim ke worker',
  )
  await notify(() => sendSim({ cmd: 'shift_schedule' }), 'kirim ke simulator')
  await notify(() => publishUi({ type: 'site_changed', data: { kind: 'shifts' } }), 'kirim event')
  setShiftSchedule(s)
}

/** Jadwal untuk browser: versi yang berlaku sekarang + sesudahnya. */
export async function clientSchedule(): Promise<ClientSchedule> {
  const schedule = await syncShiftSchedule()
  return { versions: scheduleToWire(trimSchedule(schedule, await siteNow())) }
}
