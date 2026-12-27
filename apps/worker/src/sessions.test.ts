// Tes integrasi (DB lokal yang sudah dimigrasi dan di-seed, jalankan `make infra && make seed` dulu). Semua data
// uji masuk di dalam withRollback, jadi DB tidak berubah. Di CI tanpa skema, tes dilewati kalau `CI` di-set.
import { closeEndedSimSessions, type Db, insertAlert } from '@fms/db'
import { asRootDb, dbReady, withRollback } from '@fms/db/test-db'
import { channelsFor, KEYS, type OpsEvent } from '@fms/shared'
import type { Redis } from '@fms/shared/redis'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Ctx } from './context'
import { Processor, type ProcessorState } from './processor'

// demo_reset memuat ulang geofence dari DB lewat konteks penuh; tes ini cuma peduli tanda tanpa operator
vi.mock('./context', async (orig) => ({
  ...(await orig<typeof import('./context')>()),
  reloadGeofences: vi.fn(),
  reloadRoads: vi.fn(),
}))

import { applySessionEvent, closeTimedOutSessions, loggedInOperator, NO_OPERATOR_REASON } from './sessions'
import type { DbWriter } from './writer'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

// Tanggal jauh di masa lalu supaya tidak ketemu data seed. Shift siang selesai 18:00 WITA = 10:00Z.
const DAY = '2020-03-02'
const at = (hhmm: string) => new Date(`${DAY}T${hhmm}:00.000Z`)
const channels = channelsFor('bka')
const DT = 'DT-101'
const OPR = 'OPR-1001'
const MIN = 60_000

describe('applySessionEvent', () => {
  it('operatorId ada: dipakai, tanda tanpa operator bersih', () => {
    const u = { sessionOperatorId: null as string | null | undefined, noOperator: true }
    applySessionEvent(u, { operatorId: OPR })
    expect(u).toEqual({ sessionOperatorId: OPR, noOperator: false })
  })

  it('null + hold: tanpa operator sampai login baru', () => {
    const u = { sessionOperatorId: OPR as string | null | undefined, noOperator: false }
    applySessionEvent(u, { operatorId: null, hold: true })
    expect(u).toEqual({ sessionOperatorId: null, noOperator: true })
  })

  it('null tanpa hold: simulator ambil alih, keduanya bersih', () => {
    const u = { sessionOperatorId: OPR as string | null | undefined, noOperator: true }
    applySessionEvent(u, { operatorId: null })
    expect(u).toEqual({ sessionOperatorId: null, noOperator: false })
  })
})

type Jobs = Array<(sql: Db) => Promise<void>>

function makeProcessor(sql: Db) {
  const jobs: Jobs = []
  const published: Array<{ channel: string; msg: string }> = []
  const writer = {
    enqueue: (_n: string, run: Jobs[number]) => void jobs.push(run),
    flush: async () => {},
  } as unknown as DbWriter
  const redis = {
    publish: vi.fn(async (channel: string, msg: string) => {
      published.push({ channel, msg })
      return 1
    }),
  } as unknown as Redis
  const info = {
    id: DT,
    cls: 'dump_truck',
    modelId: 'x',
    specs: {},
    fleetId: null,
    roster: { A: 'OPR-1002', B: 'OPR-1003' },
    initialStatus: 'operating',
    initialReason: null,
  }
  const ctx = {
    units: new Map([[DT, info]]),
    interpreter: { restore: () => {}, snapshot: () => ({}) },
    locator: { describe: () => ({ label: 'HR-01 KM 1,0' }) },
  } as unknown as Ctx
  const proc = new Processor(ctx, sql, redis, writer, { channels, saveIntervalS: 5 })
  const runJobs = async () => {
    for (const j of jobs.splice(0)) await j(sql)
  }
  return { proc, jobs, published, runJobs, redis: redis as unknown as { publish: ReturnType<typeof vi.fn> } }
}

// biome-ignore lint/suspicious/noExplicitAny: akses method private untuk tes
const operatorFor = (p: Processor, id: string, ts: number) => (p as any).operatorFor(id, ts) as string | null

describe.skipIf(skip)('worker: sesi (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
  })

  async function insertSession(sql: Db, loginAt: Date): Promise<number> {
    const [row] = await sql<{ id: number }[]>`
      INSERT INTO operator_session (unit_id, operator_id, shift_date, shift_code, login_at, hm_login)
      VALUES (${DT}, ${OPR}, ${DAY}, 'DS', ${loginAt}, 100.0)
      RETURNING id`
    if (!row) throw new Error('insert sesi gagal')
    return row.id
  }

  function fakeRedis(store: Map<string, string>) {
    return { get: vi.fn(async (k: string) => store.get(k) ?? null) } as unknown as Redis
  }

  describe('snapshot dan restore', () => {
    it('noOperator: true bertahan setelah init(saved) dan operatorFor tetap null', async () => {
      await withRollback(async (sql) => {
        const a = makeProcessor(sql)
        await a.proc.init(null)
        const u = a.proc.units.get(DT)
        if (!u) throw new Error('unit tidak ada')
        // operator roster dipakai selama belum ditandai
        expect(operatorFor(a.proc, DT, at('03:00').getTime())).toBe('OPR-1002')
        applySessionEvent(u, { operatorId: null, hold: true })

        const saved = JSON.parse(JSON.stringify(a.proc.snapshot())) as ProcessorState
        const b = makeProcessor(sql)
        await b.proc.init(saved)
        expect(b.proc.units.get(DT)?.noOperator).toBe(true)
        expect(operatorFor(b.proc, DT, at('03:00').getTime())).toBeNull()
      })
    })
  })

  describe('closeTimedOutSessions', () => {
    // shift selesai 10:00Z, batas 12:00Z, sekarang 13:00Z (sim)
    const simNow = at('13:00')
    const wallNowMs = 1_800_000_000_000

    it('tablet sepi 40 menit: sesi ditutup timeout, HM kosong', async () => {
      await withRollback(async (sql) => {
        const id = await insertSession(sql, at('00:00'))
        const store = new Map([
          [KEYS.tabletSeen(id), JSON.stringify({ wall: wallNowMs - 40 * MIN, sim: at('10:30').getTime() })],
        ])
        const res = await closeTimedOutSessions({ sql, redis: fakeRedis(store), simNow, wallNowMs })
        const mine = res.find((r) => r.session.id === id)
        expect(mine?.session.unitId).toBe(DT)
        expect(mine?.summary.hmEnd).toBeNull()
        const [row] = await sql<
          { endReason: string; hmLogout: number | null; hmLogoutSource: string | null; logoutAt: Date }[]
        >`SELECT end_reason, hm_logout, hm_logout_source, logout_at FROM operator_session WHERE id = ${id}`
        expect(row?.endReason).toBe('timeout')
        expect(row?.hmLogout).toBeNull()
        expect(row?.hmLogoutSource).toBeNull()
        expect(row?.logoutAt.toISOString()).toBe(simNow.toISOString())
        // jendela kerja dipotong di terakhir aktif (sim 10:30): 10,5 jam sejak login 00:00
        expect(mine?.summary.workSeconds).toBe(10.5 * 3600)
      })
    })

    it('tablet baru terlihat 5 menit lalu: tidak ditutup', async () => {
      await withRollback(async (sql) => {
        const id = await insertSession(sql, at('00:00'))
        const store = new Map([
          [KEYS.tabletSeen(id), JSON.stringify({ wall: wallNowMs - 5 * MIN, sim: at('12:55').getTime() })],
        ])
        const res = await closeTimedOutSessions({ sql, redis: fakeRedis(store), simNow, wallNowMs })
        expect(res.some((r) => r.session.id === id)).toBe(false)
        const [row] = await sql<{ logoutAt: Date | null }[]>`
          SELECT logout_at FROM operator_session WHERE id = ${id}`
        expect(row?.logoutAt).toBeNull()
      })
    })

    it('tidak pernah terlihat (kunci kosong): ditutup', async () => {
      await withRollback(async (sql) => {
        const id = await insertSession(sql, at('00:00'))
        const res = await closeTimedOutSessions({
          sql,
          redis: fakeRedis(new Map()),
          simNow,
          wallNowMs,
        })
        expect(res.some((r) => r.session.id === id)).toBe(true)
      })
    })

    it('sesi sim yang shift-nya lewat 2 jam dan tidak pernah terlihat: tidak ditutup timeout', async () => {
      await withRollback(async (sql) => {
        const id = await insertSession(sql, at('00:00'))
        await sql`UPDATE operator_session SET source = 'sim', hm_login = NULL WHERE id = ${id}`
        const res = await closeTimedOutSessions({ sql, redis: fakeRedis(new Map()), simNow, wallNowMs })
        expect(res.some((r) => r.session.id === id)).toBe(false)
        const [row] = await sql<{ logoutAt: Date | null }[]>`
          SELECT logout_at FROM operator_session WHERE id = ${id}`
        expect(row?.logoutAt).toBeNull()
      })
    })

    it('belum lewat 2 jam sesudah shift selesai: tidak ditutup walau tablet sepi', async () => {
      await withRollback(async (sql) => {
        const id = await insertSession(sql, at('00:00'))
        const res = await closeTimedOutSessions({
          sql,
          redis: fakeRedis(new Map()),
          simNow: at('11:30'),
          wallNowMs,
        })
        expect(res.some((r) => r.session.id === id)).toBe(false)
      })
    })
  })

  describe('Processor.onSessionsTimedOut dan session_hm_filled', () => {
    async function closedSession(sql: Db) {
      const id = await insertSession(sql, at('00:00'))
      const session = {
        id,
        unitId: DT,
        operatorId: OPR,
        shiftDate: DAY,
        shiftCode: 'DS' as const,
        loginAt: at('00:00'),
        hmLogin: 100,
        source: 'tablet' as const,
      }
      return session
    }

    it('unit ditandai tanpa operator, Standby S07, cmd:sim hold, alert hm_missing', async () => {
      await withRollback(async (sql) => {
        const { proc, published, runJobs } = makeProcessor(sql)
        await proc.init(null)
        proc.live = true
        const unit = proc.units.get(DT)
        if (!unit) throw new Error('unit tidak ada')
        unit.opStatus = 'operating' // status awal unit mengikuti data seed, bisa saja breakdown
        const session = await closedSession(sql)
        const [op] = await sql<{ fullName: string }[]>`SELECT full_name FROM operator WHERE id = ${OPR}`
        const summary = { workSeconds: 0, statusSeconds: {}, cycles: null, production: null } as never

        await proc.onSessionsTimedOut([{ session, summary }], at('13:00'))
        await runJobs()

        const u = proc.units.get(DT)
        expect(u?.noOperator).toBe(true)
        expect(u?.sessionOperatorId).toBeNull()
        expect(u?.opStatus).toBe('standby')
        expect(u?.opReason).toBe(NO_OPERATOR_REASON)
        // interval Standby S07 tidak dicatat atas nama operator lama maupun roster
        const logs = await sql<{ operatorId: string | null }[]>`
          SELECT operator_id FROM unit_state_log
          WHERE unit_id = ${DT} AND status = 'standby' AND reason_code = ${NO_OPERATOR_REASON} AND ended_at IS NULL`
        expect(logs).toEqual([{ operatorId: null }])
        const sim = published.filter((p) => p.channel === channels.simCommand).map((p) => JSON.parse(p.msg))
        expect(sim).toEqual([{ cmd: 'tablet', unitId: DT, attached: false, hold: true }])

        const [alert] = await sql<
          {
            type: string
            severity: string
            title: string
            message: string
            targetRoles: string[]
            unitId: string
          }[]
        >`SELECT type, severity, title, message, target_roles, unit_id FROM alert
          WHERE ref_table = 'operator_session' AND ref_id = ${session.id}`
        expect(alert).toMatchObject({
          type: 'hm_missing',
          severity: 'info',
          title: `HM akhir ${DT} belum diisi`,
          message: `${op?.fullName}, Shift Siang ${DAY}`,
          targetRoles: ['dispatcher'],
          unitId: DT,
        })
        expect(
          published.some((p) => p.channel === channels.uiEvents && p.msg.includes('"type":"alert"')),
        ).toBe(true)
      })
    })

    it('jalur tablet Shift selesai: operator_session hold dulu, baru status_set S07, baris S07 tanpa operator', async () => {
      await withRollback(async (sql) => {
        const { proc, runJobs } = makeProcessor(sql)
        await proc.init(null)
        const unit = proc.units.get(DT)
        if (!unit) throw new Error('unit tidak ada')
        unit.opStatus = 'operating'
        unit.sessionOperatorId = OPR // operator yang menekan Shift selesai
        await sql`DELETE FROM unit_state_log WHERE unit_id = ${DT}`
        unit.hasOpenLog = false
        const base = { actor: OPR, unitId: DT }
        await proc.handleOps({
          ...base,
          type: 'operator_session',
          ts: at('10:00').toISOString(),
          operatorId: null,
          sessionId: null,
          hold: true,
        })
        await proc.handleOps({
          ...base,
          type: 'status_set',
          ts: at('10:00').toISOString(),
          status: 'standby',
          reasonCode: NO_OPERATOR_REASON,
          source: 'tablet',
        })
        await runJobs()
        const logs = await sql<{ operatorId: string | null }[]>`
          SELECT operator_id FROM unit_state_log
          WHERE unit_id = ${DT} AND status = 'standby' AND reason_code = ${NO_OPERATOR_REASON} AND ended_at IS NULL`
        expect(logs).toEqual([{ operatorId: null }])
      })
    })

    it('unit sedang breakdown: status tidak diubah, tetap tanpa operator dan ditahan', async () => {
      await withRollback(async (sql) => {
        const { proc, published, runJobs } = makeProcessor(sql)
        await proc.init(null)
        const u = proc.units.get(DT)
        if (!u) throw new Error('unit tidak ada')
        u.opStatus = 'breakdown'
        const session = await closedSession(sql)
        const summary = { workSeconds: 0, statusSeconds: {}, cycles: null, production: null } as never

        await proc.onSessionsTimedOut([{ session, summary }], at('13:00'))
        await runJobs()

        expect(u.opStatus).toBe('breakdown')
        expect(u.noOperator).toBe(true)
        expect(published.filter((p) => p.channel === channels.simCommand)).toHaveLength(1)
      })
    })

    it('satu sesi gagal diproses: sesi berikutnya tetap ditahan dan diberi alert', async () => {
      await withRollback(async (sql) => {
        const { proc, redis, runJobs } = makeProcessor(sql)
        await proc.init(null)
        const unit = proc.units.get(DT)
        if (!unit) throw new Error('unit tidak ada')
        unit.opStatus = 'operating'
        const first = await closedSession(sql)
        const second = { ...first, id: first.id + 1, unitId: DT }
        const summary = { workSeconds: 0, statusSeconds: {}, cycles: null, production: null } as never
        // publikasi cmd:sim pertama gagal (Redis putus sebentar)
        redis.publish.mockRejectedValueOnce(new Error('redis putus'))

        await proc.onSessionsTimedOut(
          [
            { session: first, summary },
            { session: second, summary },
          ],
          at('13:00'),
        )
        await runJobs()

        const alerts = await sql<{ refId: number }[]>`
          SELECT ref_id FROM alert WHERE ref_table = 'operator_session' AND ref_id IN ${sql([first.id, second.id])}`
        // sesi pertama gagal sebelum alert dibuat, sesi kedua tetap diproses sampai alert
        expect(alerts.map((a) => Number(a.refId))).toEqual([second.id])
        expect(redis.publish).toHaveBeenCalledTimes(2)
      })
    })

    it('session_hm_filled menutup alert hm_missing sesi itu dan mempublikasikan pembaruan', async () => {
      await withRollback(async (sql) => {
        const { proc, published, runJobs } = makeProcessor(sql)
        await proc.init(null)
        proc.live = true
        const session = await closedSession(sql)
        await insertAlert(sql, {
          type: 'hm_missing',
          severity: 'info',
          unitId: DT,
          refTable: 'operator_session',
          refId: session.id,
          title: `HM akhir ${DT} belum diisi`,
          targetRoles: ['dispatcher'],
          createdAt: at('13:00'),
        })
        const e: OpsEvent = {
          type: 'session_hm_filled',
          ts: at('14:00').toISOString(),
          actor: OPR,
          unitId: DT,
          sessionId: session.id,
        }
        await proc.handleOps(e)
        await runJobs()

        const [alert] = await sql<{ status: string }[]>`
          SELECT status FROM alert WHERE ref_table = 'operator_session' AND ref_id = ${session.id}`
        expect(alert?.status).toBe('resolved')
        expect(
          published.some((p) => p.channel === channels.uiEvents && p.msg.includes('alert_updated')),
        ).toBe(true)
      })
    })

    it('operator_session: hold dan login baru, demo_reset membersihkan tanda', async () => {
      await withRollback(async (sql) => {
        const { proc, runJobs } = makeProcessor(sql)
        await proc.init(null)
        const base = { type: 'operator_session' as const, actor: 'system', unitId: DT, sessionId: null }
        await proc.handleOps({ ...base, ts: at('13:00').toISOString(), operatorId: null, hold: true })
        expect(proc.units.get(DT)?.noOperator).toBe(true)
        await proc.handleOps({ ...base, ts: at('13:01').toISOString(), operatorId: OPR, sessionId: 5 })
        expect(proc.units.get(DT)).toMatchObject({ noOperator: false, sessionOperatorId: OPR })
        await proc.handleOps({ ...base, ts: at('13:02').toISOString(), operatorId: null, hold: true })
        expect(proc.units.get(DT)?.noOperator).toBe(true)
        await proc.handleOps({ type: 'demo_reset', ts: at('13:03').toISOString(), actor: 'admin' })
        await runJobs()
        expect(proc.units.get(DT)?.noOperator).toBe(false)
      })
    })
  })

  it('ritase alat yang datang telat: kembar dengan yang ditambah control room atau shift tertutup tidak dihitung', async () => {
    await withRollback(async (tx) => {
      const sql = asRootDb(tx)
      const { proc, runJobs } = makeProcessor(sql)
      await proc.init(null)
      // biome-ignore lint/suspicious/noExplicitAny: stub konteks fleet untuk tes
      Object.assign((proc as any).ctx, { payloads: [], fleets: new Map(), geofenceRows: [] })
      const [m] = await sql<{ code: string }[]>`SELECT code FROM material ORDER BY code LIMIT 1`
      const add = async (dumpEnd: Date, source: string) => sql`
        INSERT INTO cycle (unit_id, material_code, shift_date, shift_code, load_end_at, dump_end_at, payload, status, source)
        VALUES (${DT}, ${m?.code ?? ''}, ${DAY}, 'DS', ${dumpEnd}, ${dumpEnd}, 40, 'manual', ${source})`
      const arrive = async (hhmm: string) => {
        const end = at(hhmm).getTime() + 23_000
        // biome-ignore lint/suspicious/noExplicitAny: akses method private untuk tes
        ;(proc as any).handleCycle(
          proc.units.get(DT),
          {
            status: 'valid',
            suspectReason: null,
            loaderUnitId: null,
            loadGeofenceId: null,
            dumpGeofenceId: null,
            materialCode: m?.code,
            measuredPayload: 40,
            queueLoadAt: null,
            loadStartAt: null,
            loadEndAt: end - 600_000,
            dumpArriveAt: null,
            dumpStartAt: null,
            dumpEndAt: end,
            queueLoadS: null,
            loadS: null,
            haulS: null,
            queueDumpS: null,
            dumpS: null,
            distanceLoadedM: null,
          },
          end,
          null,
        )
        await runJobs()
        const [r] = await sql`
          SELECT status, suspect_reason AS why FROM cycle WHERE unit_id = ${DT} AND dump_end_at = ${new Date(end)}`
        return { ...r, rit: proc.units.get(DT)?.rit }
      }
      await add(at('02:15'), 'manual')
      expect(await arrive('02:15')).toEqual({ status: 'suspect', why: 'duplicate', rit: 0 })
      // ritase alat yang cuma dikoreksi bukan ritase tambahan
      await add(at('03:00'), 'geofence')
      expect(await arrive('03:00')).toEqual({ status: 'valid', why: null, rit: 1 })
      await sql`
        INSERT INTO shift_close (shift_date, shift_code, closed_by, closed_at)
        VALUES (${DAY}, 'DS', 'dispatcher', ${at('10:30')})`
      expect(await arrive('04:00')).toEqual({ status: 'suspect', why: 'shift_closed', rit: 1 })
    })
  })

  it('event cycle membawa ritase operator dan unit sehari produksi, reset jam 06.00 WITA', async () => {
    await withRollback(async (tx) => {
      const sql = asRootDb(tx)
      const { proc, published, runJobs } = makeProcessor(sql)
      await proc.init(null)
      proc.live = true
      // biome-ignore lint/suspicious/noExplicitAny: stub konteks fleet untuk tes
      Object.assign((proc as any).ctx, { payloads: [], fleets: new Map(), geofenceRows: [] })
      const [m] = await sql<{ code: string }[]>`SELECT code FROM material ORDER BY code LIMIT 1`
      const trip = async (iso: string, operatorId: string | null) => {
        const end = new Date(iso).getTime()
        // biome-ignore lint/suspicious/noExplicitAny: akses method private untuk tes
        ;(proc as any).operatorFor = () => operatorId
        // biome-ignore lint/suspicious/noExplicitAny: akses method private untuk tes
        ;(proc as any).handleCycle(
          proc.units.get(DT),
          {
            status: 'valid',
            suspectReason: null,
            loaderUnitId: null,
            loadGeofenceId: null,
            dumpGeofenceId: null,
            materialCode: m?.code,
            measuredPayload: 40,
            queueLoadAt: null,
            loadStartAt: null,
            loadEndAt: end - 1_200_000,
            dumpArriveAt: null,
            dumpStartAt: null,
            dumpEndAt: end,
            queueLoadS: null,
            loadS: null,
            haulS: null,
            queueDumpS: null,
            dumpS: null,
            distanceLoadedM: null,
          },
          end,
          null,
        )
        await runJobs()
        const d = JSON.parse(
          published.filter((p) => p.msg.includes('"type":"cycle"')).at(-1)?.msg ?? '{}',
        ).data
        return [d.shiftDate, d.shiftCode, d.operatorDayRit, d.operatorRit, d.unitDayRit]
      }
      expect(await trip('2020-03-02T09:30:00Z', OPR)).toEqual(['2020-03-02', 'DS', 1, 1, 1])
      // lewat 18.00 WITA tanpa login ulang: shift mulai dari 1, sehari lanjut
      expect(await trip('2020-03-02T10:30:00Z', OPR)).toEqual(['2020-03-02', 'NS', 2, 1, 2])
      // tanpa operator: cuma total unit yang naik
      expect(await trip('2020-03-02T21:30:00Z', null)).toEqual(['2020-03-02', 'NS', null, null, 3])
      // dimuat 05.50, selesai buang 06.10 WITA: hari produksi baru
      expect(await trip('2020-03-02T22:10:00Z', OPR)).toEqual(['2020-03-03', 'DS', 1, 1, 1])
    })
  })

  it('koreksi HM: HM unit yang diam langsung bergeser saat unit dimuat ulang', async () => {
    await withRollback(async (sql) => {
      const { proc } = makeProcessor(sql)
      await proc.init(null)
      const u = proc.units.get(DT)
      if (!u) throw new Error('unit tidak ada')
      u.hm = 100
      await sql`UPDATE unit SET hm_offset = 20 WHERE id = ${DT}`
      const reload = {
        type: 'units_changed',
        ts: at('03:00').toISOString(),
        actor: 'dispatcher',
        unitId: DT,
      } as const
      await proc.handleOps(reload)
      expect(u.hm).toBe(120)
      await proc.handleOps(reload)
      expect(u.hm).toBe(120)
    })
  })

  it('status operator simulasi yang telat tidak menimpa status dari tablet', async () => {
    await withRollback(async (sql) => {
      const { proc } = makeProcessor(sql)
      await proc.init(null)
      const ts = at('13:01').toISOString()
      const set = (actor: string, status: 'operating' | 'standby', reasonCode: string | null): OpsEvent => ({
        type: 'status_set',
        ts,
        actor,
        unitId: DT,
        status,
        reasonCode,
        source: 'tablet',
      })
      await proc.handleOps({
        type: 'operator_session',
        ts,
        actor: OPR,
        unitId: DT,
        operatorId: OPR,
        sessionId: 5,
      })
      await proc.handleOps(set(OPR, 'standby', 'S06'))
      await proc.handleOps(set('sim_operator', 'operating', null))
      expect(proc.units.get(DT)).toMatchObject({ opStatus: 'standby', opReason: 'S06' })
      await proc.handleOps({ ...set(OPR, 'operating', null), ts: at('13:02').toISOString() })
      expect(proc.units.get(DT)?.opStatus).toBe('operating')
    })
  })

  it('status operator simulasi yang ditolak tidak memakan ketukan tablet yang sama di detik itu', async () => {
    await withRollback(async (sql) => {
      const { proc } = makeProcessor(sql)
      await proc.init(null)
      const ts = at('13:01').toISOString()
      const operating = (actor: string): Extract<OpsEvent, { type: 'status_set' }> => ({
        type: 'status_set',
        ts,
        actor,
        unitId: DT,
        status: 'operating',
        reasonCode: null,
        source: 'tablet',
      })
      await proc.handleOps({
        type: 'operator_session',
        ts,
        actor: OPR,
        unitId: DT,
        operatorId: OPR,
        sessionId: 5,
      })
      await proc.handleOps({ ...operating(OPR), status: 'standby', reasonCode: 'S06' })
      await proc.handleOps(operating('sim_operator'))
      expect(proc.units.get(DT)?.opStatus).toBe('standby')
      await proc.handleOps(operating(OPR))
      expect(proc.units.get(DT)?.opStatus).toBe('operating')
    })
  })

  describe('sesi operator simulasi', () => {
    // DS 2020-03-02: login sim 06:10 WITA = 22:10Z hari sebelumnya, logout 18:00 WITA = 10:00Z
    const LOGIN_TS = '2020-03-01T22:10:00.000Z'
    const sim = (action: 'login' | 'logout', ts: string, operatorId = OPR): OpsEvent => ({
      type: 'sim_operator_session',
      ts,
      actor: 'sim_operator',
      unitId: DT,
      operatorId,
      action,
    })
    const changed = (published: Array<{ channel: string; msg: string }>) =>
      published
        .filter((p) => p.channel === channels.uiEvents)
        .map((p) => JSON.parse(p.msg))
        .filter((e) => e.type === 'operator_changed')
        .map((e) => e.data)
    const liveOf = (proc: Processor) => {
      const u = proc.units.get(DT)
      if (u) u.lastTs = Date.parse(LOGIN_TS)
      return proc.liveUnits('x').find((x) => x.id === DT)
    }
    async function clean(sql: Db) {
      await sql`DELETE FROM operator_session WHERE unit_id = ${DT} OR operator_id = ${OPR}`
    }
    const rows = (sql: Db) =>
      sql<
        {
          id: number
          source: string
          logoutAt: Date | null
          endReason: string | null
          hmLogout: number | null
        }[]
      >`
        SELECT id, source, logout_at, end_reason, hm_logout FROM operator_session WHERE unit_id = ${DT} ORDER BY id`

    it('control room mengganti operator di tengah shift: atribusi pindah, shift berikutnya kembali ke roster', async () => {
      await withRollback(async (sql) => {
        await clean(sql)
        const { proc } = makeProcessor(sql)
        await proc.init(null)
        await proc.handleOps(sim('login', LOGIN_TS, 'OPR-1002'))
        await proc.handleOps(sim('login', at('02:00').toISOString()))
        expect(operatorFor(proc, DT, at('02:01').getTime())).toBe(OPR)
        expect(operatorFor(proc, DT, at('11:00').getTime())).toBe('OPR-1003')
      })
    })

    it('loggedInOperator: tablet didahulukan', () => {
      expect(loggedInOperator({ sessionOperatorId: 'A' })).toBe('A')
      expect(loggedInOperator({ simOperatorId: 'B' })).toBe('B')
      expect(loggedInOperator({ sessionOperatorId: 'A', simOperatorId: 'B' })).toBe('A')
      expect(loggedInOperator({})).toBeNull()
    })

    it('login sim: baris sim terbuka, operator_changed terbit, liveUnits loggedIn true', async () => {
      await withRollback(async (sql) => {
        await clean(sql)
        const { proc, published, runJobs } = makeProcessor(sql)
        await proc.init(null)
        proc.live = true
        await proc.handleOps(sim('login', LOGIN_TS))
        await runJobs()
        const r = await rows(sql)
        expect(r).toHaveLength(1)
        expect(r[0]).toMatchObject({ source: 'sim', logoutAt: null })
        expect(changed(published)).toMatchObject([
          { unitId: DT, operatorId: OPR, operatorName: 'Agus Setiawan', sessionId: r[0]?.id, at: LOGIN_TS },
        ])
        expect(liveOf(proc)).toMatchObject({ loggedIn: true })
      })
    })

    it('login sim saat unit dipegang tablet: diabaikan, tanpa baris baru', async () => {
      await withRollback(async (sql) => {
        await clean(sql)
        const { proc, published, runJobs } = makeProcessor(sql)
        await proc.init(null)
        proc.live = true
        const u = proc.units.get(DT)
        if (u) u.sessionOperatorId = 'OPR-1002'
        await proc.handleOps(sim('login', LOGIN_TS))
        await runJobs()
        expect(await rows(sql)).toHaveLength(0)
        expect(changed(published)).toEqual([])
        expect(proc.units.get(DT)?.simOperatorId ?? null).toBeNull()
      })
    })

    it('logout sim: tertutup shift_end tanpa HM, operator_changed null, loggedIn false', async () => {
      await withRollback(async (sql) => {
        await clean(sql)
        const { proc, published, runJobs } = makeProcessor(sql)
        await proc.init(null)
        proc.live = true
        await proc.handleOps(sim('login', LOGIN_TS))
        await runJobs()
        await proc.handleOps(sim('logout', at('10:00').toISOString()))
        await runJobs()
        const [row] = await rows(sql)
        expect(row).toMatchObject({ endReason: 'shift_end', hmLogout: null, logoutAt: at('10:00') })
        expect(changed(published).at(-1)).toMatchObject({ unitId: DT, operatorId: null })
        expect(liveOf(proc)).toMatchObject({ loggedIn: false })
      })
    })

    it('logout sim untuk sesi yang sudah ditutup login tablet: tanpa error, tanpa publish', async () => {
      await withRollback(async (sql) => {
        await clean(sql)
        const { proc, published, runJobs } = makeProcessor(sql)
        await proc.init(null)
        proc.live = true
        await proc.handleOps(sim('login', LOGIN_TS))
        await runJobs()
        await sql`UPDATE operator_session SET logout_at = ${at('01:00')}, end_reason = 'replaced' WHERE unit_id = ${DT}`
        const before = changed(published).length
        await proc.handleOps(sim('logout', at('10:00').toISOString()))
        await expect(runJobs()).resolves.toBeUndefined()
        expect(changed(published)).toHaveLength(before)
      })
    })

    it('login yang sama diproses ulang dengan seenOps kosong: tetap satu baris', async () => {
      await withRollback(async (sql) => {
        await clean(sql)
        const a = makeProcessor(sql)
        await a.proc.init(null)
        await a.proc.handleOps(sim('login', LOGIN_TS))
        await a.runJobs()
        const b = makeProcessor(sql)
        await b.proc.init(null)
        b.proc.live = true
        await b.proc.handleOps(sim('login', LOGIN_TS))
        await b.runJobs()
        expect(await rows(sql)).toHaveLength(1)
        expect(changed(b.published)).toEqual([])
      })
    })

    it('unit ditahan: login sim membersihkan noOperator', async () => {
      await withRollback(async (sql) => {
        await clean(sql)
        const { proc, runJobs } = makeProcessor(sql)
        await proc.init(null)
        const u = proc.units.get(DT)
        if (u) u.noOperator = true
        await proc.handleOps(sim('login', LOGIN_TS))
        await runJobs()
        expect(proc.units.get(DT)).toMatchObject({ noOperator: false, simOperatorId: OPR })
        expect(operatorFor(proc, DT, Date.parse(LOGIN_TS))).toBe(OPR)
      })
    })

    it('closeEndedSimSessions + onSimSessionsClosed: loggedIn false, publish null', async () => {
      await withRollback(async (sql) => {
        await clean(sql)
        const { proc, published, runJobs } = makeProcessor(sql)
        await proc.init(null)
        proc.live = true
        await proc.handleOps(sim('login', LOGIN_TS))
        await runJobs()
        const list = await closeEndedSimSessions(sql, { now: at('12:00') })
        expect(list.map((s) => s.unitId)).toContain(DT)
        proc.onSimSessionsClosed(list)
        expect(proc.units.get(DT)?.simOperatorId ?? null).toBeNull()
        expect(changed(published).at(-1)).toMatchObject({ unitId: DT, operatorId: null })
        expect(liveOf(proc)).toMatchObject({ loggedIn: false })
      })
    })

    it('breakdown selesai untuk unit yang cuma punya sesi sim: kembali Operasi, bukan S06', async () => {
      await withRollback(async (sql) => {
        await clean(sql)
        const { proc, runJobs } = makeProcessor(sql)
        await proc.init(null)
        await proc.handleOps(sim('login', LOGIN_TS))
        await runJobs()
        const u = proc.units.get(DT)
        if (!u) throw new Error('unit tidak ada')
        u.opStatus = 'breakdown'
        await proc.handleOps({
          type: 'breakdown_updated',
          ts: '2020-03-01T23:00:00.000Z',
          actor: 'dispatcher',
          unitId: DT,
          breakdownId: null,
          status: 'resolved',
        })
        expect(u.opStatus).toBe('operating')
        expect(u.opReason).toBeNull()
      })
    })

    it('timeout sesi tablet: operator_changed null terbit untuk unit itu', async () => {
      await withRollback(async (sql) => {
        await clean(sql)
        const { proc, published, runJobs } = makeProcessor(sql)
        await proc.init(null)
        proc.live = true
        const id = await insertSession(sql, at('00:00'))
        const session = {
          id,
          unitId: DT,
          operatorId: OPR,
          shiftDate: DAY,
          shiftCode: 'DS' as const,
          loginAt: at('00:00'),
          hmLogin: 100,
          source: 'tablet' as const,
        }
        await proc.onSessionsTimedOut([{ session, summary: {} as never }], at('13:00'))
        await runJobs()
        expect(changed(published)).toMatchObject([{ unitId: DT, operatorId: null, sessionId: null }])
      })
    })
  })
})
