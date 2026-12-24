// Tes API Jam shift: pratinjau, simpan, ganti terjadwal, batal, konflik pratinjau basi. Redis, publish,
// dan perintah sim di-mock; DB lokal lewat withRollback (butuh `make migrate && pnpm seed`).
import type { Db, DbTx } from '@fms/db'
import { dbReady, withRollback } from '@fms/db/test-db'
import { currentShiftSchedule, INITIAL_SCHEDULE } from '@fms/domain'
import { KEYS, type SimCommand, shiftScheduleWireSchema } from '@fms/shared'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

let current: Db | null = null
vi.mock('@/server/db', () => ({
  db: () => {
    if (!current) throw new Error('transaksi tes belum dibuka')
    return new Proxy(current, {
      get: (t, k, r) =>
        k === 'begin'
          ? (fn: (tx: Db) => Promise<unknown>) => (t as unknown as DbTx).savepoint(fn as never)
          : Reflect.get(t, k, r),
    })
  },
}))

let simTime: string | null = null
const redisMock = {
  status: 'ready',
  hget: vi.fn(async () => simTime),
  get: vi.fn(async () => null),
  set: vi.fn(async () => 'OK'),
  incr: vi.fn(async () => 1),
}
vi.mock('@/server/redis', () => ({ redis: () => redisMock }))

const ops: Record<string, unknown>[] = []
const sim: SimCommand[] = []
const ui: Record<string, unknown>[] = []
vi.mock('@/server/ops', () => ({
  publishOps: vi.fn(async (ev: Record<string, unknown>) => {
    ops.push(ev)
  }),
  sendSim: vi.fn(async (c: SimCommand) => {
    sim.push(c)
  }),
  publishUi: vi.fn(async (ev: Record<string, unknown>) => {
    ui.push(ev)
  }),
}))

const service = await import('./shifts.service')
const { setSiteSchedule } = await import('@/server/shift-schedule')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

/** Sabtu 7 Nov 2026 10.00 WITA (Shift Siang berjalan) */
const NOW_DS = '2026-11-07T02:00:00.000Z'
const INPUT_A = { dsStart: '07:00', nsStart: '19:00', dsIshomaStart: '12:30', nsIshomaStart: '00:30' }
const INPUT_B = { dsStart: '05:00', nsStart: '17:00', dsIshomaStart: '10:30', nsIshomaStart: '22:30' }
const SAVE_A = { ...INPUT_A, expectTransitionStart: '2026-11-07T10:00:00.000Z', expectScheduledId: null }
const SAVE_B = { ...INPUT_B, expectTransitionStart: '2026-11-07T10:00:00.000Z', expectScheduledId: null }

async function open<T>(fn: (sql: Db) => Promise<T>): Promise<T> {
  return withRollback(async (sql) => {
    current = sql
    try {
      await sql`DELETE FROM shift_schedule WHERE effective_from <> '-infinity'`
      return await fn(sql)
    } finally {
      current = null
    }
  })
}

async function pendingCount(sql: Db): Promise<number> {
  const [r] = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM shift_schedule
    WHERE cancelled_at IS NULL AND transition_start > ${new Date(simTime ?? NOW_DS)}`
  return r?.n ?? 0
}

async function rowCount(sql: Db): Promise<number> {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM shift_schedule`
  return r?.n ?? 0
}

const fail = (p: Promise<unknown>) => p.catch((e: unknown) => e)

beforeEach(() => {
  simTime = NOW_DS
  ops.length = 0
  sim.length = 0
  ui.length = 0
  redisMock.set.mockClear()
  redisMock.incr.mockClear()
})

afterEach(() => setSiteSchedule(INITIAL_SCHEDULE))

describe.skipIf(skip)('jam shift (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make migrate && pnpm seed`, lalu ulangi tes ini.')
  })

  it('pratinjau: transisi NS Sabtu, error kelipatan 15 menit', async () => {
    await open(async () => {
      const p = await service.preview(INPUT_A)
      expect(p).toMatchObject({
        ok: true,
        now: NOW_DS,
        version: { effectiveFrom: '2026-11-07T23:00:00.000Z', transitionStart: '2026-11-07T10:00:00.000Z' },
        transition: {
          code: 'NS',
          shiftDate: '2026-11-07',
          start: '2026-11-07T10:00:00.000Z',
          end: '2026-11-07T23:00:00.000Z',
        },
        replacesScheduled: false,
      })
      expect(await service.preview({ ...INPUT_A, dsStart: '07:10' })).toEqual({
        ok: false,
        now: NOW_DS,
        code: 'step',
        field: 'dsStart',
        message: 'Jam harus kelipatan 15 menit.',
      })
    })
  })

  it('simpan: baris baru, audit, versi Redis, salinan JSON, event', async () => {
    await open(async (sql) => {
      const before = await rowCount(sql)
      const o = await service.save(SAVE_A, 'admin')
      expect(await rowCount(sql)).toBe(before + 1)
      const [audit] = await sql<{ action: string; entity: string }[]>`
        SELECT action, entity FROM audit_log ORDER BY id DESC LIMIT 1`
      expect(audit).toEqual({ action: 'shift_schedule_update', entity: 'shift_schedule' })
      expect(redisMock.incr).toHaveBeenCalledWith(KEYS.shiftScheduleVersion)
      const setCall = redisMock.set.mock.calls.find((c) => (c as unknown[])[0] === KEYS.shiftSchedule) as
        | unknown[]
        | undefined
      const wire = shiftScheduleWireSchema.parse(JSON.parse(String(setCall?.[1])))
      expect(wire).toHaveLength(2)
      expect(ops).toMatchObject([{ type: 'shift_schedule_changed', ts: NOW_DS, actor: 'admin' }])
      expect(sim).toEqual([{ cmd: 'shift_schedule' }])
      expect(ui).toEqual([{ type: 'site_changed', data: { kind: 'shifts' } }])
      const live = o.versions.filter((v) => v.status !== 'cancelled')
      expect(live.map((v) => v.status)).toEqual(['scheduled', 'active'])
      expect(live[0]).toMatchObject({ dsStart: '07:00', createdAt: NOW_DS })
      expect(live[1]?.effectiveFrom).toBeNull()
      expect(o.ishomaWindowMin).toBe(120)
      expect(o.ishoma).toEqual({ durationMin: 60, groups: 2 })
      expect(currentShiftSchedule()).toHaveLength(2)
    })
  })

  it('simpan lagi menggantikan yang terjadwal', async () => {
    await open(async (sql) => {
      const a = await service.save(SAVE_A, 'admin')
      const scheduledId = a.versions.find((v) => v.status === 'scheduled')?.id ?? null
      await service.save({ ...SAVE_B, expectScheduledId: scheduledId }, 'admin')
      const rows = await sql<{ dsStart: string; cancelledAt: Date | null; cancelledBy: string | null }[]>`
        SELECT to_char(ds_start, 'HH24:MI') AS ds_start, cancelled_at, cancelled_by
        FROM shift_schedule WHERE effective_from <> '-infinity' ORDER BY id`
      expect(rows[0]).toMatchObject({ dsStart: '07:00', cancelledBy: 'admin' })
      expect(rows[0]?.cancelledAt?.toISOString()).toBe(NOW_DS)
      expect(rows[1]).toMatchObject({ dsStart: '05:00', cancelledAt: null })
      expect(await pendingCount(sql)).toBe(1)
    })
  })

  it('jadwal terjadwal admin lain yang belum dilihat: 409, jadwal itu tetap (#45)', async () => {
    await open(async (sql) => {
      await service.save(SAVE_A, 'admin')
      const before = await rowCount(sql)
      // B membuka pratinjau sebelum A simpan, jadi B tidak melihat jadwal terjadwal
      expect(await fail(service.save(SAVE_B, 'admin'))).toMatchObject({
        status: 409,
        code: 'SHIFT_PLAN_STALE',
      })
      expect(await rowCount(sql)).toBe(before)
      expect(await pendingCount(sql)).toBe(1)
    })
  })

  it('batal lalu simpan jam yang sama lagi', async () => {
    await open(async (sql) => {
      await service.save(SAVE_A, 'admin')
      const o = await service.cancelScheduled('admin')
      expect(o.versions[0]?.status).toBe('cancelled')
      const [audit] = await sql<{ action: string }[]>`SELECT action FROM audit_log ORDER BY id DESC LIMIT 1`
      expect(audit?.action).toBe('shift_schedule_cancel')
      expect(await pendingCount(sql)).toBe(0)
      await service.save(SAVE_A, 'admin')
      expect(await pendingCount(sql)).toBe(1)
    })
  })

  it('pratinjau basi ditolak 409 tanpa menyimpan', async () => {
    await open(async (sql) => {
      const before = await rowCount(sql)
      const err = await fail(
        service.save({ ...SAVE_A, expectTransitionStart: '2026-11-07T22:00:00.000Z' }, 'admin'),
      )
      expect(err).toMatchObject({ status: 409, code: 'SHIFT_PLAN_STALE' })
      expect(await rowCount(sql)).toBe(before)
      expect(ops).toEqual([])
    })
  })

  it('shift berganti sejak pratinjau dan rencana jadi tidak valid: tetap 409, bukan 400', async () => {
    await open(async (sql) => {
      simTime = '2026-11-07T12:00:00.000Z' // Sab 20.00, NS berjalan
      const input = { dsStart: '13:00', nsStart: '23:00', dsIshomaStart: '13:00', nsIshomaStart: '23:00' }
      const p = await service.preview(input)
      expect(p.ok).toBe(true)
      const expectTransitionStart = p.ok ? p.transition.start : ''
      expect(expectTransitionStart).toBe('2026-11-07T22:00:00.000Z')
      simTime = '2026-11-07T22:30:00.000Z' // Min 06.30, DS berjalan: transisi baru 19 jam
      const before = await rowCount(sql)
      expect(
        await fail(service.save({ ...input, expectTransitionStart, expectScheduledId: null }, 'admin')),
      ).toMatchObject({
        status: 409,
        code: 'SHIFT_PLAN_STALE',
      })
      expect(await rowCount(sql)).toBe(before)
    })
  })

  it('jam tidak valid ditolak 400', async () => {
    await open(async () => {
      expect(await fail(service.save({ ...SAVE_A, dsStart: '07:10' }, 'admin'))).toMatchObject({
        status: 400,
        code: 'SHIFT_INVALID',
        message: 'Jam harus kelipatan 15 menit.',
      })
    })
  })

  it('batal tanpa terjadwal dan setelah transisi mulai', async () => {
    await open(async () => {
      expect(await fail(service.cancelScheduled('admin'))).toMatchObject({
        status: 409,
        code: 'SHIFT_NOTHING_SCHEDULED',
      })
      await service.save(SAVE_A, 'admin')
      simTime = '2026-11-07T12:00:00.000Z'
      expect(await fail(service.cancelScheduled('admin'))).toMatchObject({
        status: 409,
        code: 'SHIFT_TRANSITION_STARTED',
      })
      const o = await service.overview()
      expect(o.versions.filter((v) => v.status !== 'cancelled').map((v) => v.status)).toEqual([
        'transition',
        'active',
      ])
    })
  })
})
