// Tes integrasi Dispatch (DB lokal yang sudah dimigrasi dan di-seed). Semua data uji di dalam withFleetRollback.
import type { Db } from '@fms/db'
import { asRootDb, dbReady, withFleetRollback } from '@fms/db/test-db'
import { LocalProjection, SITE_ORIGIN } from '@fms/domain'
import type { Logger } from 'pino'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Ctx } from './context'
import { Dispatch } from './dispatch'
import { DbWriter } from './writer'

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

// Jauh di masa depan supaya perintah uji selalu jadi yang terakhir diterima unit (lebih baru dari data demo).
const at = (hhmm: string) => new Date(`2030-03-02T${hhmm}:00.000Z`)
const DT = 'DT-305'
const OPR = 'OPR-1001'

function setup(txSql: Db) {
  // begin (Assign: terapkan bersyarat) jadi savepoint di dalam transaksi tes
  const sql = asRootDb(txSql)
  const log = { error: vi.fn() }
  const writer = new DbWriter(sql, log as unknown as Logger)
  const publish = vi.fn()
  const ctx = {
    units: new Map([[DT, { id: DT, cls: 'dump_truck', fleetId: null }]]),
    fleets: new Map(),
    proj: new LocalProjection(SITE_ORIGIN),
    nodes: new Map([['PARK', { x: 0, y: 0 }]]),
  } as unknown as Ctx
  const dispatch = new Dispatch(ctx, sql, writer, publish)
  const flush = async () => {
    await writer.flush()
    expect(log.error).not.toHaveBeenCalled()
  }
  return { dispatch, writer, publish, flush, ctx, log }
}

async function insertOrder(
  sql: Db,
  o: {
    kind: string
    fleetId?: string | null
    target?: Record<string, unknown>
    status?: string
    acknowledgedAt?: Date | null
  },
): Promise<number> {
  const [row] = await sql<{ id: number }[]>`
    INSERT INTO dispatch_order (unit_id, kind, fleet_id, target, status, created_at, acknowledged_at)
    VALUES (${DT}, ${o.kind}, ${o.fleetId ?? null}, ${sql.json((o.target ?? {}) as never)}, ${o.status ?? 'sent'},
            ${at('01:00')}, ${o.acknowledgedAt ?? null})
    RETURNING id`
  if (!row) throw new Error('insert order gagal')
  return row.id
}

async function order(sql: Db, id: number) {
  const [o] = await sql<{ status: string; completedAt: Date | null }[]>`
    SELECT status, completed_at FROM dispatch_order WHERE id = ${id}`
  return o
}

describe.skipIf(skip)('Dispatch (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
  })

  it('assign_fleet diterima: penugasan baru dengan jam dan operator yang menerima', async () => {
    await withFleetRollback(async (sql) => {
      const s = setup(sql)
      const id = await insertOrder(sql, { kind: 'assign_fleet', fleetId: 'F2' })
      const ts = at('02:00')
      s.dispatch.onOrderAcked(id, DT, ts.getTime(), OPR)
      await s.flush()
      const rows = await sql<
        {
          fleetId: string | null
          endedAt: Date | null
          acknowledgedAt: Date | null
          acknowledgedBy: string | null
        }[]
      >`SELECT fleet_id, ended_at, acknowledged_at, acknowledged_by FROM fleet_assignment
        WHERE unit_id = ${DT} AND (ended_at IS NULL OR ended_at = ${ts})`
      const open = rows.find((r) => r.endedAt === null)
      expect(open).toMatchObject({ fleetId: 'F2', acknowledgedAt: ts, acknowledgedBy: OPR })
      expect(rows.some((r) => r.endedAt?.getTime() === ts.getTime())).toBe(true)
      expect((await order(sql, id))?.status).toBe('in_progress')
    })
  })

  it('penugasan gagal disimpan: perintah tetap terkirim, tidak setengah diterima', async () => {
    await withFleetRollback(async (sql) => {
      const s = setup(sql)
      const id = await insertOrder(sql, { kind: 'assign_fleet', fleetId: 'F2' })
      s.dispatch.onOrderAcked(id, DT, at('02:00').getTime(), 'OPR-TIDAK-ADA')
      await s.writer.flush()
      expect(s.log.error).toHaveBeenCalledOnce()
      expect((await order(sql, id))?.status).toBe('sent')
      expect(s.ctx.units.get(DT)?.fleetId).toBeNull()
      expect(s.publish).not.toHaveBeenCalled()
    })
  })

  it('follow_route diterima tetap berjalan sampai tiba; standby langsung selesai', async () => {
    await withFleetRollback(async (sql) => {
      const s = setup(sql)
      const fr = await insertOrder(sql, { kind: 'follow_route', target: { nodeId: 'PARK' } })
      s.dispatch.onOrderAcked(fr, DT, at('02:00').getTime(), OPR)
      await s.flush()
      expect(await order(sql, fr)).toEqual({ status: 'in_progress', completedAt: null })
      const sb = await insertOrder(sql, { kind: 'standby' })
      s.dispatch.onOrderAcked(sb, DT, at('02:05').getTime(), OPR)
      await s.flush()
      expect((await order(sql, sb))?.status).toBe('completed')
    })
  })

  it('go_to selesai saat unit tiba (dekat dan pelan)', async () => {
    await withFleetRollback(async (sql) => {
      const s = setup(sql)
      const id = await insertOrder(sql, { kind: 'go_to', target: { nodeId: 'PARK' } })
      s.dispatch.onOrderAcked(id, DT, at('02:00').getTime(), OPR)
      await s.flush()
      expect(s.dispatch.onPosition(DT, { x: 25, y: 0 }, 10, at('02:10').getTime())).toBe(false)
      const t2 = at('02:11')
      expect(s.dispatch.onPosition(DT, { x: 25, y: 0 }, 2, t2.getTime())).toBe(true)
      await s.flush()
      expect(await order(sql, id)).toEqual({ status: 'completed', completedAt: t2 })
      expect(s.publish).toHaveBeenCalledWith(
        { type: 'order_updated', data: expect.objectContaining({ id, status: 'completed' }) },
        DT,
      )
      expect(s.dispatch.onPosition(DT, { x: 0, y: 0 }, 0, at('02:12').getTime())).toBe(false)
    })
  })

  it('go_to yang tergantikan resume tidak dipantau lagi', async () => {
    await withFleetRollback(async (sql) => {
      const s = setup(sql)
      const go = await insertOrder(sql, { kind: 'go_to', target: { nodeId: 'PARK' } })
      const rs = await insertOrder(sql, { kind: 'resume' })
      s.dispatch.onOrderAcked(go, DT, at('02:00').getTime(), OPR)
      s.dispatch.onOrderAcked(rs, DT, at('02:01').getTime(), OPR)
      await s.flush()
      expect(s.dispatch.onPosition(DT, { x: 0, y: 0 }, 0, at('02:10').getTime())).toBe(false)
      await s.flush()
      expect(await order(sql, go)).toEqual({ status: 'cancelled', completedAt: null })
      // tablet cuma dikabari perintah baru, tanpa popup soal perintah lama
      expect(s.publish.mock.calls.map(([ev]) => [ev.data.id, ev.data.status])).toEqual([
        [go, 'in_progress'],
        [rs, 'completed'],
      ])
    })
  })

  it('keluar dari fleet: selesai begitu diterima, tidak menunggu ritase', async () => {
    await withFleetRollback(async (sql) => {
      const s = setup(sql)
      const id = await insertOrder(sql, { kind: 'assign_fleet', fleetId: null })
      s.dispatch.onOrderAcked(id, DT, at('02:00').getTime(), OPR)
      await s.flush()
      expect(await order(sql, id)).toEqual({ status: 'completed', completedAt: at('02:00') })
      expect((await openAssignment(sql))?.fleetId).toBeNull()
    })
  })

  it('perintah yang digantikan ditutup saat penggantinya diterima', async () => {
    await withFleetRollback(async (sql) => {
      const s = setup(sql)
      const ack = async (kind: string, hhmm: string, fleetId: string | null = null) => {
        const id = await insertOrder(sql, { kind, fleetId, target: { nodeId: 'PARK' } })
        s.dispatch.onOrderAcked(id, DT, at(hhmm).getTime(), OPR)
        await s.flush()
        return id
      }
      const status = async (id: number) => (await order(sql, id))?.status
      const route = await ack('follow_route', '02:00')
      const f2 = await ack('assign_fleet', '02:01', 'F2')
      expect(await status(route)).toBe('cancelled')
      // standby tidak memindahkan truk: pindah ke F2 tetap menunggu ritase pertamanya
      await ack('standby', '02:02')
      expect(await status(f2)).toBe('in_progress')
      // pindahnya sudah terjadi, jadi selesai: truk pengganti tetap tercatat di kartu breakdown
      const f1 = await ack('load_now', '02:03', 'F1')
      expect(await order(sql, f2)).toEqual({ status: 'completed', completedAt: at('02:03') })
      const again = await ack('assign_fleet', '02:04', 'F1')
      expect(await order(sql, f1)).toEqual({ status: 'completed', completedAt: at('02:04') })
      s.dispatch.onCycle(DT, 'F1', at('02:30').getTime())
      await s.flush()
      expect(await status(again)).toBe('completed')
    })
  })

  it('dump_now, Isi BBM, dan Ke Workshop: cuma ditutup kalau benar digantikan', async () => {
    await withFleetRollback(async (sql) => {
      await openF2(sql)
      const s = setup(sql)
      const ack = async (kind: string, hhmm: string, o: { fleetId?: string; dump?: string } = {}) => {
        const id = await insertOrder(sql, {
          kind,
          fleetId: o.fleetId,
          target: o.dump ? { dumpGeofenceId: o.dump } : {},
        })
        s.dispatch.onOrderAcked(id, DT, at(hhmm).getTime(), OPR)
        await s.flush()
        return id
      }
      const status = async (...ids: number[]) =>
        Promise.all(ids.map(async (id) => (await order(sql, id))?.status))
      const dump1 = await ack('dump_now', '02:00', { dump: 'GF-DZ-T1' })
      const fuel1 = await ack('refuel', '02:01')
      const shop1 = await ack('go_to_workshop', '02:02')
      await ack('standby', '02:03')
      expect(await status(dump1, fuel1, shop1)).toEqual(['in_progress', 'in_progress', 'in_progress'])
      const dump2 = await ack('dump_now', '02:04', { dump: 'GF-DZ-B1' })
      expect(await status(dump1, dump2)).toEqual(['cancelled', 'in_progress'])
      expect(s.dispatch.pendingFor(DT)).toEqual({ orderId: dump2, kind: 'dump_now' })
      // pindah fleet melepas titik buang khusus, tapi truk tetap harus ke workshop dan isi BBM
      await ack('assign_fleet', '02:05', { fleetId: 'F1' })
      expect(await status(dump2, fuel1, shop1)).toEqual(['cancelled', 'in_progress', 'in_progress'])
      const fuel2 = await ack('refuel', '02:06')
      const shop2 = await ack('go_to_workshop', '02:07')
      expect(await status(fuel1, fuel2, shop1, shop2)).toEqual([
        'cancelled',
        'in_progress',
        'cancelled',
        'in_progress',
      ])
      // tablet tidak dikabari soal perintah lama
      expect(s.publish.mock.calls.some(([ev]) => ev.data.status === 'cancelled')).toBe(false)
    })
  })

  /** Ritase yang tercatat: area buang, tiba, keluar. */
  const dumpAt = (dumpGeofenceId: string, arrive: string, end: string) => ({
    dumpGeofenceId,
    dumpArriveAt: at(arrive).getTime(),
    dumpEndAt: at(end).getTime(),
  })

  // buang di tujuan = selesai; buang di tempat lain = dump_now sudah tidak berlaku. Juga sesudah worker restart.
  it.each([
    ['next_load', false, 'GF-DZ-B1', 'completed'],
    ['next_load', false, 'GF-DZ-T1', 'cancelled'],
    ['next_load', true, 'GF-DZ-B1', 'completed'],
    ['next_dump', false, 'GF-DZ-T1', 'cancelled'],
    ['next_dump', true, 'GF-DZ-B1', 'completed'],
  ])('dump_now lalu %s berlaku (restart %s), buang di %s: %s', async (kind, restart, dumpedAt, want) => {
    await withFleetRollback(async (sql) => {
      await openF2(sql)
      let s = setup(sql)
      const dump = await insertOrder(sql, { kind: 'dump_now', target: { dumpGeofenceId: 'GF-DZ-B1' } })
      s.dispatch.onOrderAcked(dump, DT, at('02:00').getTime(), OPR)
      const next = await insertOrder(sql, {
        kind,
        fleetId: 'F1',
        target: kind === 'next_dump' ? { dumpGeofenceId: 'GF-DZ-T1' } : {},
      })
      s.dispatch.onOrderAcked(next, DT, at('02:01').getTime(), OPR)
      await s.flush()
      if (restart) {
        s = setup(sql)
        await s.dispatch.init()
        const info = s.ctx.units.get(DT)
        if (info) info.dumpGeofenceId = 'GF-DZ-B1' // dibaca loadContext
      }
      s.dispatch.onLoadState(DT, true, at('02:02').getTime())
      s.dispatch.onDumped(DT, dumpAt(dumpedAt, '02:08', '02:10'), null)
      s.dispatch.onCycle(DT, 'F2', at('02:10').getTime())
      s.dispatch.onLoadState(DT, false, at('02:11').getTime())
      s.dispatch.onLoadState(DT, true, at('02:30').getTime())
      await s.flush()
      expect((await order(sql, next))?.status).toBe('completed')
      expect((await order(sql, dump))?.status).toBe(want)
      expect(s.dispatch.pendingFor(DT)).toBeNull()
    })
  })

  it('next_load berlaku: pindah fleet lama yang belum sempat ritase ikut ditutup', async () => {
    await withFleetRollback(async (sql) => {
      const s = setup(sql)
      const f2 = await insertOrder(sql, { kind: 'assign_fleet', fleetId: 'F2' })
      s.dispatch.onOrderAcked(f2, DT, at('02:00').getTime(), OPR)
      const next = await insertOrder(sql, { kind: 'next_load', fleetId: 'F1' })
      s.dispatch.onOrderAcked(next, DT, at('02:01').getTime(), OPR)
      await s.flush()
      expect((await order(sql, f2))?.status).toBe('in_progress')
      s.dispatch.onCycle(DT, 'F3', at('02:20').getTime()) // muatan dari fleet sebelum F2
      await s.flush()
      expect((await order(sql, next))?.status).toBe('completed')
      expect(await order(sql, f2)).toEqual({ status: 'completed', completedAt: at('02:20') })
      expect(s.publish.mock.calls.filter(([ev]) => ev.data.id === f2)).toHaveLength(1)
      expect(await openAssignment(sql)).toEqual({ fleetId: 'F1', dumpGeofenceId: null })
    })
  })

  it('init memuat pantauan follow_route yang masih berjalan, kecuali sudah tergantikan', async () => {
    await withFleetRollback(async (sql) => {
      await insertOrder(sql, {
        kind: 'follow_route',
        target: { nodeId: 'PARK' },
        status: 'in_progress',
        acknowledgedAt: at('02:00'),
      })
      const a = setup(sql)
      await a.dispatch.init()
      expect(a.dispatch.onPosition(DT, { x: 0, y: 0 }, 0, at('02:30').getTime())).toBe(true)

      await insertOrder(sql, { kind: 'resume', status: 'completed', acknowledgedAt: at('02:05') })
      const b = setup(sql)
      await b.dispatch.init()
      expect(b.dispatch.onPosition(DT, { x: 0, y: 0 }, 0, at('02:30').getTime())).toBe(false)
    })
  })

  /** Assignment terbuka DT di F2 tanpa titik buang khusus. */
  async function openF2(sql: Db) {
    await sql`UPDATE fleet_assignment SET ended_at = ${at('00:30')} WHERE unit_id = ${DT} AND ended_at IS NULL`
    await sql`INSERT INTO fleet_assignment (unit_id, fleet_id, started_at) VALUES (${DT}, 'F2', ${at('00:30')})`
  }

  async function openAssignment(sql: Db) {
    const [r] = await sql<{ fleetId: string | null; dumpGeofenceId: string | null }[]>`
      SELECT fleet_id, dump_geofence_id FROM fleet_assignment WHERE unit_id = ${DT} AND ended_at IS NULL`
    return r
  }

  it('next_dump: titik buang khusus tersimpan di muat selesai berikutnya, perintah selesai', async () => {
    await withFleetRollback(async (sql) => {
      await openF2(sql)
      const s = setup(sql)
      const id = await insertOrder(sql, {
        kind: 'next_dump',
        fleetId: 'F2',
        target: { dumpGeofenceId: 'GF-DZ-T1' },
      })
      s.dispatch.onLoadState(DT, false, at('01:59').getTime())
      s.dispatch.onOrderAcked(id, DT, at('02:00').getTime(), OPR)
      await s.flush()
      expect((await order(sql, id))?.status).toBe('in_progress')
      expect((await openAssignment(sql))?.dumpGeofenceId).toBeNull()
      const t = at('02:10')
      s.dispatch.onLoadState(DT, true, t.getTime())
      await s.flush()
      expect(await order(sql, id)).toEqual({ status: 'completed', completedAt: t })
      expect(await openAssignment(sql)).toEqual({ fleetId: 'F2', dumpGeofenceId: 'GF-DZ-T1' })
      expect(s.ctx.units.get(DT)?.dumpGeofenceId).toBe('GF-DZ-T1')
      // satu muatan saja: selesai buang, kembali ke titik buang fleet
      s.dispatch.onDumped(DT, dumpAt('GF-DZ-T1', '02:15', '02:20'), null)
      await s.flush()
      expect(await openAssignment(sql)).toEqual({ fleetId: 'F2', dumpGeofenceId: null })
      expect(s.ctx.units.get(DT)?.dumpGeofenceId).toBeNull()
    })
  })

  // tanpa onCycle: buang di tempat lain, atau di tujuan tapi ritasenya tidak valid
  it.each([
    ['GF-DZ-B1', { status: 'completed', completedAt: at('02:20') }],
    ['GF-DZ-T1', { status: 'cancelled', completedAt: null }],
  ])('dump_now selesai menunggu begitu truk buang di %s, juga sesudah restart', async (dumpedAt, want) => {
    await withFleetRollback(async (sql) => {
      await openF2(sql)
      let s = setup(sql)
      const id = await insertOrder(sql, { kind: 'dump_now', target: { dumpGeofenceId: 'GF-DZ-B1' } })
      const other = await insertOrder(sql, {
        kind: 'dump_now',
        target: { dumpGeofenceId: 'GF-DZ-T2' },
        status: 'in_progress',
      })
      s.dispatch.onOrderAcked(id, DT, at('02:00').getTime(), OPR)
      await s.flush()
      s = setup(sql)
      await s.dispatch.init()
      const info = s.ctx.units.get(DT)
      if (info) info.dumpGeofenceId = 'GF-DZ-B1' // dibaca loadContext
      s.dispatch.onDumped(DT, dumpAt(dumpedAt, '02:15', '02:20'), null)
      await s.flush()
      expect(await order(sql, id)).toEqual(want)
      expect(await openAssignment(sql)).toEqual({ fleetId: 'F2', dumpGeofenceId: null })
      // dump_now ke titik lain bukan muatan ini
      expect((await order(sql, other))?.status).toBe('in_progress')
    })
  })

  // diterima 02:00 dengan muatan; B1 = tujuan, T1 = area lain
  it.each([
    [
      'menunggu di T1 lalu keluar masih bermuatan, tanpa sensor',
      'GF-DZ-T1',
      '01:50',
      '02:05',
      null,
      'in_progress',
    ],
    [
      'tiba di T1 sesudah diterima, sensor masih bermuatan',
      'GF-DZ-T1',
      '02:03',
      '02:05',
      true,
      'in_progress',
    ],
    ['tiba di B1, sensor masih bermuatan', 'GF-DZ-B1', '02:03', '02:05', true, 'in_progress'],
    ['telemetri telat buang sebelumnya di B1', 'GF-DZ-B1', '01:50', '01:55', null, 'in_progress'],
    [
      'telemetri telat buang sebelumnya di T1, sensor kosong',
      'GF-DZ-T1',
      '01:50',
      '01:55',
      false,
      'in_progress',
    ],
    ['sudah menunggu di B1 saat diterima', 'GF-DZ-B1', '01:50', '02:05', null, 'completed'],
    ['menunggu di T1, sensor kosong: tetap buang di sana', 'GF-DZ-T1', '01:50', '02:05', false, 'cancelled'],
    ['buang di T1 sesudah diterima', 'GF-DZ-T1', '02:03', '02:05', null, 'cancelled'],
  ] as const)('dump_now ke B1, %s', async (_name, dumpedAt, arrive, end, sensor, want) => {
    await withFleetRollback(async (sql) => {
      await openF2(sql)
      const s = setup(sql)
      const id = await insertOrder(sql, { kind: 'dump_now', target: { dumpGeofenceId: 'GF-DZ-B1' } })
      s.dispatch.onOrderAcked(id, DT, at('02:00').getTime(), OPR)
      const next = await insertOrder(sql, { kind: 'next_load', fleetId: 'F1' })
      s.dispatch.onOrderAcked(next, DT, at('02:01').getTime(), OPR)
      await s.flush()
      s.dispatch.onDumped(DT, dumpAt(dumpedAt, arrive, end), sensor)
      s.dispatch.onCycle(DT, 'F2', at(end).getTime())
      await s.flush()
      const open = want === 'in_progress'
      expect((await order(sql, id))?.status).toBe(want)
      expect(s.ctx.units.get(DT)?.dumpGeofenceId).toBe(open ? 'GF-DZ-B1' : null)
      // Next to load menunggu muatan yang sama dibuang
      expect((await order(sql, next))?.status).toBe(open ? 'in_progress' : 'completed')
      expect(await openAssignment(sql)).toEqual(
        open ? { fleetId: 'F2', dumpGeofenceId: 'GF-DZ-B1' } : { fleetId: 'F1', dumpGeofenceId: null },
      )
      if (!open) return
      // sesudah itu benar buang di tujuan
      s.dispatch.onDumped(DT, dumpAt('GF-DZ-B1', '02:20', '02:25'), null)
      await s.flush()
      expect(await order(sql, id)).toEqual({ status: 'completed', completedAt: at('02:25') })
      expect((await openAssignment(sql))?.dumpGeofenceId).toBeNull()
    })
  })

  // buang di T1 yang sudah ditempati saat diterima tidak dihitung (tanpa sensor), jadi muat berikutnya yang menutupnya
  it('dump_now: muat lagi sesudah buang yang tidak terbaca membatalkannya', async () => {
    await withFleetRollback(async (sql) => {
      await openF2(sql)
      const s = setup(sql)
      const id = await insertOrder(sql, { kind: 'dump_now', target: { dumpGeofenceId: 'GF-DZ-B1' } })
      s.dispatch.onLoadState(DT, true, at('01:50').getTime())
      s.dispatch.onOrderAcked(id, DT, at('02:00').getTime(), OPR)
      await s.flush()
      s.dispatch.onLoadState(DT, false, at('02:05').getTime())
      s.dispatch.onDumped(DT, dumpAt('GF-DZ-T1', '01:50', '02:05'), null)
      await s.flush()
      expect((await order(sql, id))?.status).toBe('in_progress')
      s.dispatch.onLoadState(DT, true, at('02:20').getTime())
      await s.flush()
      expect(await order(sql, id)).toEqual({ status: 'cancelled', completedAt: null })
      expect(await openAssignment(sql)).toEqual({ fleetId: 'F2', dumpGeofenceId: null })
      expect(s.ctx.units.get(DT)?.dumpGeofenceId).toBeNull()
      expect(s.dispatch.pendingFor(DT)).toBeNull()
    })
  })

  // [bermuatan, jam, bermuatan menurut front]; semuanya muatan yang disuruh dibuang, bukan muatan baru
  it.each([
    [
      'tanpa muat lagi',
      [
        [true, '01:50', true],
        [false, '02:05', false],
      ],
    ],
    [
      'muat sebelum diterima datang telat',
      [
        [false, '01:40', false],
        [true, '01:50', true],
      ],
    ],
    [
      'sensor cuma terbaca saat buang di B1',
      [
        [true, '01:50', true],
        [false, '02:05', false],
        [true, '02:20', false],
      ],
    ],
    [
      'diterima di front, sensor sudah terisi',
      [
        [false, '01:50', false],
        [true, '01:55', false],
        [true, '02:05', true],
      ],
    ],
  ] as const)('dump_now tetap menunggu buang di B1: %s', async (_name, samples) => {
    await withFleetRollback(async (sql) => {
      await openF2(sql)
      const s = setup(sql)
      const id = await insertOrder(sql, { kind: 'dump_now', target: { dumpGeofenceId: 'GF-DZ-B1' } })
      s.dispatch.onOrderAcked(id, DT, at('02:00').getTime(), OPR)
      await s.flush()
      for (const [loaded, hhmm, front] of samples)
        s.dispatch.onLoadState(DT, loaded, at(hhmm).getTime(), front)
      await s.flush()
      expect((await order(sql, id))?.status).toBe('in_progress')
      expect(s.ctx.units.get(DT)?.dumpGeofenceId).toBe('GF-DZ-B1')
      s.dispatch.onDumped(DT, dumpAt('GF-DZ-B1', '02:20', '02:25'), null)
      await s.flush()
      expect(await order(sql, id)).toEqual({ status: 'completed', completedAt: at('02:25') })
      expect(s.publish).toHaveBeenCalledWith(
        { type: 'order_updated', data: expect.objectContaining({ id, status: 'completed' }) },
        DT,
      )
    })
  })

  it('onDumped tidak menghapus titik buang khusus yang lain di DB', async () => {
    await withFleetRollback(async (sql) => {
      await openF2(sql)
      const s = setup(sql)
      const info = s.ctx.units.get(DT)
      if (info) info.dumpGeofenceId = 'GF-DZ-T1'
      await sql`UPDATE fleet_assignment SET dump_geofence_id = 'GF-DZ-B1' WHERE unit_id = ${DT} AND ended_at IS NULL`
      s.dispatch.onDumped(DT, dumpAt('GF-DZ-T1', '02:15', '02:20'), null)
      await s.flush()
      expect((await openAssignment(sql))?.dumpGeofenceId).toBe('GF-DZ-B1')
    })
  })

  it('next_dump yang dibatalkan di DB sebelum muat selesai tidak mengubah assignment', async () => {
    await withFleetRollback(async (sql) => {
      await openF2(sql)
      const s = setup(sql)
      const id = await insertOrder(sql, {
        kind: 'next_dump',
        fleetId: 'F2',
        target: { dumpGeofenceId: 'GF-DZ-T1' },
      })
      s.dispatch.onLoadState(DT, false, at('01:59').getTime())
      s.dispatch.onOrderAcked(id, DT, at('02:00').getTime(), OPR)
      await s.flush()
      await sql`UPDATE dispatch_order SET status = 'cancelled' WHERE id = ${id}`
      s.dispatch.onLoadState(DT, true, at('02:10').getTime())
      await s.flush()
      expect((await order(sql, id))?.status).toBe('cancelled')
      expect((await openAssignment(sql))?.dumpGeofenceId).toBeNull()
    })
  })

  it('next_load: ritase berikutnya menutup assignment lama dan membuka fleet baru', async () => {
    await withFleetRollback(async (sql) => {
      await openF2(sql)
      await sql`UPDATE fleet_assignment SET dump_geofence_id = 'GF-DZ-T1' WHERE unit_id = ${DT} AND ended_at IS NULL`
      const s = setup(sql)
      const id = await insertOrder(sql, { kind: 'next_load', fleetId: 'F1' })
      s.dispatch.onOrderAcked(id, DT, at('02:00').getTime(), OPR)
      await s.flush()
      expect((await openAssignment(sql))?.fleetId).toBe('F2')
      s.dispatch.onCycle(DT, 'F2', at('02:20').getTime())
      await s.flush()
      expect((await order(sql, id))?.status).toBe('completed')
      expect(await openAssignment(sql)).toEqual({ fleetId: 'F1', dumpGeofenceId: null })
      expect(s.ctx.units.get(DT)?.fleetId).toBe('F1')
    })
  })

  it('restart: init memuat next_dump yang sudah diterima dan belum berlaku', async () => {
    await withFleetRollback(async (sql) => {
      await openF2(sql)
      const id = await insertOrder(sql, {
        kind: 'next_dump',
        fleetId: 'F2',
        target: { dumpGeofenceId: 'GF-DZ-T1' },
        status: 'in_progress',
        acknowledgedAt: at('02:00'),
      })
      const s = setup(sql)
      await s.dispatch.init()
      expect(s.dispatch.pendingFor(DT)).toEqual({ orderId: id, kind: 'next_dump' })
      s.dispatch.onLoadState(DT, true, at('02:05').getTime()) // muatan pertama sesudah restart: cuma dicatat
      s.dispatch.onLoadState(DT, false, at('02:15').getTime())
      s.dispatch.onLoadState(DT, true, at('02:25').getTime())
      await s.flush()
      expect((await order(sql, id))?.status).toBe('completed')
      expect((await openAssignment(sql))?.dumpGeofenceId).toBe('GF-DZ-T1')
    })
  })
})
