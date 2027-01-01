// Tes Mulai kerja: syarat (P2H, breakdown, status, penugasan), jam terima penugasan per sesi, status Operasi,
// P2H lolos = menunggu approval (S06 dari control room, tes di p2h.service.test.ts), dan rute perintah yang masih berlaku. Redis, ops/sim, dan cookie di-mock; sesi dan
// penugasan ke DB lokal lewat withFleetRollback (butuh `make infra && make seed`).
import { type Db, unitMaxHm } from '@fms/db'
import { dbReady, withFleetRollback } from '@fms/db/test-db'
import { KEYS, type SimCommand } from '@fms/shared'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

let simTime: string | null = null
const liveByKey = new Map<string, string>()
const redisMock = {
  set: vi.fn(async () => 'OK'),
  get: vi.fn(async (key: string) => liveByKey.get(key) ?? null),
  hget: vi.fn(async () => simTime),
}
vi.mock('@/server/redis', () => ({ redis: () => redisMock }))

const published: Record<string, unknown>[] = []
const simSent: SimCommand[] = []
const publishUi = vi.fn(async (_ev: unknown, _unitId?: string) => {})
vi.mock('@/server/ops', () => ({
  publishOps: vi.fn(async (ev: Record<string, unknown>) => {
    published.push(ev)
  }),
  sendSim: vi.fn(async (c: SimCommand) => {
    simSent.push(c)
  }),
  publishUi: (ev: unknown, unitId?: string) => publishUi(ev, unitId),
}))

let current: Db | null = null
vi.mock('@/server/db', () => ({
  db: () => {
    if (!current) throw new Error('transaksi tes belum dibuka')
    return current
  },
}))

const cookie = {
  destroy: vi.fn(),
  save: async () => {},
  siteId: 'bka',
  unitId: 'DT-103',
  operatorId: 'OPR-1001',
  sessionId: 0,
}
vi.mock('@/server/auth/session', () => ({ tabletSession: async () => cookie }))

const openBreakdown = vi.fn<(unitId: string) => Promise<number | null>>(async () => null)
vi.mock('@/server/modules/breakdowns/breakdowns.repository', async (orig) => ({
  ...(await orig<object>()),
  openBreakdownForUnit: (unitId: string) => openBreakdown(unitId),
}))

const { startWork, setStatus, p2h } = await import('./tablet.service')
const { activeOrderRoute } = await import('./tablet.repository')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const DAY = '2020-03-02'
const at = (hhmm: string) => new Date(`${DAY}T${hhmm}:00.000Z`)
const OPR = 'OPR-1001'

const statusSets = () => published.filter((e) => e.type === 'status_set')

function setLive(unitId: string, st: string, rs: string | null) {
  liveByKey.set(KEYS.liveUnit(unitId), JSON.stringify({ id: unitId, st, rs, spd: 0, hm: 100 }))
}

beforeEach(() => {
  simTime = at('10:00').toISOString()
  published.length = 0
  simSent.length = 0
  liveByKey.clear()
  publishUi.mockClear()
  openBreakdown.mockReset()
  openBreakdown.mockResolvedValue(null)
})

describe.skipIf(skip)('start-work (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
  })

  /** Sesi terbuka login 06.00 dengan P2H (`null` = belum P2H), penugasan terbuka unit disiapkan sendiri. */
  async function seed(
    sql: Db,
    p: { unitId?: string; fleetId?: string | null; p2h?: Record<string, unknown> | null } = {},
  ) {
    current = sql
    const unitId = p.unitId ?? 'DT-103'
    const fleetId = p.fleetId === undefined ? 'F1' : p.fleetId
    const p2hValue = p.p2h === undefined ? {} : p.p2h
    await sql`UPDATE operator_session SET logout_at = ${at('05:00')} WHERE logout_at IS NULL AND (unit_id = ${unitId} OR operator_id = ${OPR})`
    await sql`UPDATE fleet_assignment SET ended_at = ${at('05:00')} WHERE unit_id = ${unitId} AND ended_at IS NULL`
    await sql`INSERT INTO fleet_assignment (unit_id, fleet_id, started_at) VALUES (${unitId}, ${fleetId}, ${at('05:00')})`
    const [row] = await sql<{ id: number }[]>`
      INSERT INTO operator_session (unit_id, operator_id, shift_date, shift_code, login_at, hm_login, p2h)
      VALUES (${unitId}, ${OPR}, ${DAY}, 'DS', ${at('06:00')}, 100,
              ${p2hValue === null ? null : sql.json(p2hValue as never)})
      RETURNING id`
    const sessionId = row?.id ?? 0
    cookie.unitId = unitId
    cookie.sessionId = sessionId
    return { siteId: 'bka', unitId, operatorId: OPR, sessionId }
  }

  /** Template P2H uji untuk dump truck: `a` kode AA (stop), `b` kode A (boleh jalan, 1 x 24 jam). */
  async function withTemplate(sql: Db) {
    await sql`DELETE FROM p2h_template`
    await sql`
      INSERT INTO p2h_template (id, doc_no, revision, title, unit_classes, danger_codes) VALUES
        ('T-DT', 'FR-X', '003', 'P2H uji', '{dump_truck}',
         ${sql.json({
           AA: { action: 'stop', label: 'Stop operasi' },
           A: { action: 'fix_24h', label: '1 x 24 jam' },
         })})`
    await sql`
      INSERT INTO p2h_item (template_id, item_key, section_code, section_title, sort, label, danger_code) VALUES
        ('T-DT', 'a', 'A', 'Luar', 1, 'Rem', 'AA'),
        ('T-DT', 'b', 'A', 'Luar', 2, 'Lampu kabin', 'A')`
  }

  const ackOf = async (sql: Db, unitId: string) => {
    const [r] = await sql<{ acknowledgedAt: Date | null; acknowledgedBy: string | null }[]>`
      SELECT acknowledged_at, acknowledged_by FROM fleet_assignment WHERE unit_id = ${unitId} AND ended_at IS NULL`
    return r
  }

  it('sukses dari Standby S06: jam terima tercatat, status Operasi, papan diberi tahu', async () => {
    await withFleetRollback(async (sql) => {
      const t = await seed(sql)
      setLive('DT-103', 'standby', 'S06')
      const r = await startWork(t)
      expect(r).toEqual({ status: 'operating', reasonCode: null, acknowledgedAt: at('10:00').toISOString() })
      expect(await ackOf(sql, 'DT-103')).toEqual({ acknowledgedAt: at('10:00'), acknowledgedBy: OPR })
      expect(statusSets()).toMatchObject([{ status: 'operating', reasonCode: null, source: 'tablet' }])
      expect(simSent).toContainEqual({
        cmd: 'set_status',
        unitId: 'DT-103',
        status: 'operating',
        reasonCode: null,
      })
      expect(publishUi).toHaveBeenCalledWith(
        { type: 'order_updated', data: { kind: 'assignment', unitId: 'DT-103' } },
        'DT-103',
      )
    })
  })

  it('diketuk dua kali: jam terima tetap yang pertama', async () => {
    await withFleetRollback(async (sql) => {
      const t = await seed(sql)
      setLive('DT-103', 'standby', 'S06')
      await startWork(t)
      simTime = at('10:01').toISOString()
      const r = await startWork(t)
      expect(r.acknowledgedAt).toBe(at('10:00').toISOString())
    })
  })

  it('P2H belum dikirim: 409 P2H_REQUIRED tanpa publish', async () => {
    await withFleetRollback(async (sql) => {
      const t = await seed(sql, { p2h: null })
      setLive('DT-103', 'standby', 'S04')
      await expect(startWork(t)).rejects.toMatchObject({
        status: 409,
        code: 'P2H_REQUIRED',
        message: 'Kirim P2H dulu sebelum mulai kerja.',
      })
      expect(published).toEqual([])
      expect(simSent).toEqual([])
    })
  })

  it('breakdown terbuka: 409 UNIT_BREAKDOWN', async () => {
    await withFleetRollback(async (sql) => {
      const t = await seed(sql)
      setLive('DT-103', 'breakdown', 'B01')
      openBreakdown.mockResolvedValue(4)
      await expect(startWork(t)).rejects.toMatchObject({ status: 409, code: 'UNIT_BREAKDOWN' })
      expect(published).toEqual([])
    })
  })

  it('sudah Operasi: 409 ALREADY_OPERATING', async () => {
    await withFleetRollback(async (sql) => {
      const t = await seed(sql)
      setLive('DT-103', 'operating', null)
      await expect(startWork(t)).rejects.toMatchObject({ status: 409, code: 'ALREADY_OPERATING' })
    })
  })

  it('tanpa penugasan (DT-305): 409 NO_ASSIGNMENT', async () => {
    await withFleetRollback(async (sql) => {
      const t = await seed(sql, { unitId: 'DT-305', fleetId: null })
      setLive('DT-305', 'standby', 'S06')
      await expect(startWork(t)).rejects.toMatchObject({
        status: 409,
        code: 'NO_ASSIGNMENT',
        message: 'Belum ada penugasan. Tunggu dispatcher.',
      })
      expect(published).toEqual([])
    })
  })

  it('P2H pernah ada X lalu breakdown selesai: boleh mulai tanpa P2H ulang', async () => {
    await withFleetRollback(async (sql) => {
      const t = await seed(sql, { p2h: { failed: ['oil'] } })
      setLive('DT-103', 'standby', 'S06')
      const r = await startWork(t)
      expect(r.status).toBe('operating')
    })
  })

  it('setStatus Operasi dari S06 = Mulai kerja (jam terima tercatat)', async () => {
    await withFleetRollback(async (sql) => {
      const t = await seed(sql)
      setLive('DT-103', 'standby', 'S06')
      await setStatus(t, 'operating', null)
      expect((await ackOf(sql, 'DT-103'))?.acknowledgedAt).toEqual(at('10:00'))
      expect(statusSets()).toMatchObject([{ status: 'operating' }])
    })
  })

  it('setStatus Operasi dari Standby S12: status Operasi dan penugasan juga diterima', async () => {
    await withFleetRollback(async (sql) => {
      const t = await seed(sql)
      setLive('DT-103', 'standby', 'S12')
      await setStatus(t, 'operating', null)
      expect(statusSets()).toMatchObject([{ status: 'operating', reasonCode: null }])
      expect((await ackOf(sql, 'DT-103'))?.acknowledgedAt).toEqual(at('10:00'))
    })
  })

  it('setStatus Operasi dari Delay tanpa P2H: 409 P2H_REQUIRED tanpa publish', async () => {
    await withFleetRollback(async (sql) => {
      const t = await seed(sql, { p2h: null })
      setLive('DT-103', 'delay', 'D01')
      await expect(setStatus(t, 'operating', null)).rejects.toMatchObject({
        status: 409,
        code: 'P2H_REQUIRED',
      })
      expect(published).toEqual([])
    })
  })

  it('setStatus Operasi dari Delay tanpa penugasan: 409 NO_ASSIGNMENT', async () => {
    await withFleetRollback(async (sql) => {
      const t = await seed(sql, { unitId: 'DT-305', fleetId: null })
      setLive('DT-305', 'delay', 'D01')
      await expect(setStatus(t, 'operating', null)).rejects.toMatchObject({ code: 'NO_ASSIGNMENT' })
    })
  })

  it('setStatus Operasi dari Delay setelah P2H: Operasi', async () => {
    await withFleetRollback(async (sql) => {
      const t = await seed(sql)
      setLive('DT-103', 'delay', 'D01')
      await setStatus(t, 'operating', null)
      expect(statusSets()).toMatchObject([{ status: 'operating', reasonCode: null }])
    })
  })

  it('setStatus Operasi saat sudah Operasi: tidak ada yang berubah', async () => {
    await withFleetRollback(async (sql) => {
      const t = await seed(sql)
      setLive('DT-103', 'operating', null)
      expect(await setStatus(t, 'operating', null)).toMatchObject({ status: 'operating', reasonCode: null })
      expect(published).toEqual([])
    })
  })

  it('P2H dikirim ulang setelah sudah ada: jawaban sama, HM dan status tidak berubah', async () => {
    await withFleetRollback(async (sql) => {
      const t = await seed(sql)
      // telemetri sudah naik: kirim ulang tetap tidak menimpa HM awal yang tersimpan
      liveByKey.set(
        KEYS.liveUnit('DT-103'),
        JSON.stringify({ id: 'DT-103', st: 'operating', rs: null, hm: 999 }),
      )
      expect(await p2h(t, { a: true }, {})).toEqual({
        ok: true,
        failed: [],
        warnings: [],
        breakdownId: null,
      })
      expect(statusSets()).toEqual([])
      const [row] = await sql<
        { hm: number | null }[]
      >`SELECT hm_login AS hm FROM operator_session WHERE id = ${t.sessionId}`
      expect(row?.hm).toBe(100)
    })
  })

  it('P2H tidak lolos dikirim ulang: breakdown yang sama, tidak dibuat lagi', async () => {
    await withFleetRollback(async (sql) => {
      const t = await seed(sql, { p2h: { failed: ['oil'] } })
      openBreakdown.mockResolvedValue(4)
      expect(await p2h(t, { oil: false }, { oil: 'bocor' })).toEqual({
        ok: false,
        failed: ['oil'],
        warnings: [],
        breakdownId: 4,
      })
      expect(statusSets()).toEqual([])
    })
  })

  it('P2H dua kali bersamaan: cuma satu yang masuk antrean approval', async () => {
    await withFleetRollback(async (sql) => {
      const t = await seed(sql, { p2h: null })
      await withTemplate(sql)
      const ans = { a: true, b: true }
      const [a, b] = await Promise.all([p2h(t, ans, {}), p2h(t, ans, {})])
      expect(a).toEqual({ ok: true, failed: [], warnings: [], breakdownId: null })
      expect(b).toEqual(a)
      expect(await sql`SELECT 1 FROM p2h_submission WHERE session_id = ${t.sessionId}`).toHaveLength(1)
    })
  })

  it('P2H: jawaban harus pas dengan template kelas unit (kurang atau kunci asing ditolak)', async () => {
    await withFleetRollback(async (sql) => {
      const t = await seed(sql, { p2h: null })
      await withTemplate(sql)
      await expect(p2h(t, { a: true }, {})).rejects.toMatchObject({ status: 400 })
      await expect(p2h(t, { a: true, b: true, a01: true }, {})).rejects.toMatchObject({ status: 400 })
      expect(statusSets()).toEqual([])
    })
  })

  it('P2H poin X kode A (non-stop): lolos dengan peringatan, snapshot label dan kode tersimpan', async () => {
    await withFleetRollback(async (sql) => {
      const t = await seed(sql, { p2h: null })
      await withTemplate(sql)
      const r = await p2h(t, { a: true, b: false }, { b: 'lampu mati' })
      expect(r).toEqual({ ok: true, failed: [], warnings: ['b'], breakdownId: null })
      expect(statusSets()).toEqual([])
      const [row] = await sql<{ p2h: Record<string, unknown> }[]>`
        SELECT p2h FROM operator_session WHERE id = ${t.sessionId}`
      expect(row?.p2h).toMatchObject({
        templateId: 'T-DT',
        revision: '003',
        failed: [],
        warnings: ['b'],
        reasons: { b: 'lampu mati' },
        findings: { b: { label: 'Lampu kabin', code: 'A', action: 'fix_24h' } },
      })
    })
  })

  it('P2H poin X kode AA (stop): tidak lolos, unit breakdown', async () => {
    await withFleetRollback(async (sql) => {
      const t = await seed(sql, { p2h: null })
      await withTemplate(sql)
      openBreakdown.mockResolvedValue(4)
      const r = await p2h(t, { a: false, b: false }, { a: 'blong', b: 'mati' })
      expect(r).toEqual({ ok: false, failed: ['a'], warnings: ['b'], breakdownId: 4 })
      expect(statusSets()).toMatchObject([{ status: 'breakdown' }])
    })
  })

  it('P2H: HM awal diambil sistem (telemetri vs HM terakhir, yang lebih besar), bukan ketikan', async () => {
    await withFleetRollback(async (sql) => {
      const t = await seed(sql, { p2h: null })
      await withTemplate(sql)
      // HM terakhir unit dari sesi lain (data seed) ikut dibandingkan: HM tidak pernah mundur
      const prev = (await unitMaxHm(sql, { unitId: 'DT-103', excludeSessionId: t.sessionId })) ?? 0
      const live = prev + 12.34
      liveByKey.set(
        KEYS.liveUnit('DT-103'),
        JSON.stringify({ id: 'DT-103', st: 'standby', rs: null, hm: live }),
      )
      await p2h(t, { a: true, b: true }, {})
      const want = Math.round(live * 10) / 10
      const [row] = await sql<{ hm: number | null; p2h: { hm: number; hmSource: string } }[]>`
        SELECT hm_login AS hm, p2h FROM operator_session WHERE id = ${t.sessionId}`
      expect(row?.hm).toBe(want)
      expect(row?.p2h).toMatchObject({ hm: want, hmSource: 'system' })
    })
  })

  it('P2H: HM awal ketikan operator menggantikan HM sistem, sumber operator (Abel 16 Des)', async () => {
    await withFleetRollback(async (sql) => {
      const t = await seed(sql, { p2h: null })
      await withTemplate(sql)
      const prev = (await unitMaxHm(sql, { unitId: 'DT-103', excludeSessionId: t.sessionId })) ?? 0
      const typed = Math.round((prev + 3) * 10) / 10
      await p2h(t, { a: true, b: true }, {}, undefined, typed)
      const [row] = await sql<{ hm: number | null; p2h: { hm: number; hmSource: string } }[]>`
        SELECT hm_login AS hm, p2h FROM operator_session WHERE id = ${t.sessionId}`
      expect(row?.hm).toBe(typed)
      expect(row?.p2h).toMatchObject({ hm: typed, hmSource: 'operator' })
    })
  })

  it('P2H: HM awal ketikan di bawah HM terakhir unit ditolak 400, P2H tidak tersimpan', async () => {
    await withFleetRollback(async (sql) => {
      const t = await seed(sql, { p2h: null })
      await withTemplate(sql)
      const prev = await unitMaxHm(sql, { unitId: 'DT-103', excludeSessionId: t.sessionId })
      if (prev == null || prev < 1) return // seed tanpa HM unit ini: tidak ada batas bawah untuk dites
      await expect(p2h(t, { a: true, b: true }, {}, undefined, prev - 1)).rejects.toMatchObject({
        status: 400,
      })
      const [row] = await sql<{ p2h: unknown }[]>`SELECT p2h FROM operator_session WHERE id = ${t.sessionId}`
      expect(row?.p2h).toBeNull()
      expect(statusSets()).toEqual([])
    })
  })

  it('P2H lolos di unit tanpa formulir: langsung Standby S06, tanpa approval', async () => {
    await withFleetRollback(async (sql) => {
      const t = await seed(sql, { p2h: null })
      await sql`DELETE FROM p2h_template`
      const r = await p2h(t, {}, {})
      expect(r).toEqual({ ok: true, failed: [], warnings: [], breakdownId: null })
      expect(statusSets()).toMatchObject([{ status: 'standby', reasonCode: 'S06', source: 'tablet' }])
      expect(simSent).toContainEqual({
        cmd: 'set_status',
        unitId: 'DT-103',
        status: 'standby',
        reasonCode: 'S06',
      })
    })
  })

  it('P2H lolos saat breakdown terbuka: status tidak diubah', async () => {
    await withFleetRollback(async (sql) => {
      const t = await seed(sql, { p2h: null })
      await withTemplate(sql)
      openBreakdown.mockResolvedValue(4)
      await p2h(t, { a: true, b: true }, {})
      expect(statusSets()).toEqual([])
    })
  })

  it('activeOrderRoute: follow_route in_progress berlaku, completed tidak', async () => {
    await withFleetRollback(async (sql) => {
      current = sql
      const [o] = await sql<{ id: number }[]>`
        INSERT INTO dispatch_order (unit_id, kind, route_id, status, acknowledged_at)
        VALUES ('DT-103', 'follow_route', 'R-F1-HAUL', 'in_progress', now() + interval '1 minute') RETURNING id`
      const now = new Date(Date.now() + 120_000)
      expect((await activeOrderRoute('DT-103', now))?.routeId).toBe('R-F1-HAUL')
      // jam site 28 jam di depan jam DB: perintah itu sudah lewat 12 jam
      expect(await activeOrderRoute('DT-103', new Date(now.getTime() + 28 * 3_600_000))).toBeNull()
      await sql`UPDATE dispatch_order SET status = 'completed' WHERE id = ${o?.id ?? 0}`
      expect(await activeOrderRoute('DT-103', now)).toBeNull()
    })
  })
})
