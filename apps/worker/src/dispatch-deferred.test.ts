// Tes Assign di worker tanpa DB: kapan next_dump/next_load berlaku. SQL di-stub (tagged template palsu),
// writer menjalankan job langsung. Perilaku transaksi di DB sungguhan: dispatch.test.ts.
import type { Db } from '@fms/db'
import { describe, expect, it, vi } from 'vitest'
import type { Ctx } from './context'
import { Dispatch, type OrderRow } from './dispatch'
import type { DbWriter } from './writer'

const T0 = Date.parse('2030-03-02T02:00:00.000Z')
const DT = 'DT-103'

function row(o: Partial<OrderRow> & Pick<OrderRow, 'id' | 'kind'>): OrderRow {
  return {
    unitId: DT,
    fleetId: 'F1',
    status: 'in_progress',
    target: null,
    createdBy: 'dispatcher',
    createdAt: new Date(T0 - 60_000),
    acknowledgedAt: new Date(T0),
    completedAt: null,
    suggestionId: null,
    ...o,
  }
}

/** DB palsu: satu perintah, status berubah seperti UPDATE bersyarat sungguhan. */
function setup(order: OrderRow) {
  const statements: string[] = []
  const state = { status: 'sent' }
  const sql = ((first: unknown, ..._vals: unknown[]) => {
    if (!Array.isArray(first) || !('raw' in first)) return first
    const text = (first as string[]).join('?')
    statements.push(text)
    if (text.includes('UPDATE dispatch_order') && text.includes("status = 'sent'")) {
      if (state.status !== 'sent') return Promise.resolve([])
      state.status = 'in_progress'
      return Promise.resolve([{ ...order, status: 'in_progress' }])
    }
    if (text.includes('UPDATE dispatch_order') && text.includes("status = 'in_progress'")) {
      if (state.status !== 'in_progress') return Promise.resolve([])
      state.status = 'completed'
      return Promise.resolve([{ ...order, status: 'completed' }])
    }
    return Promise.resolve([])
  }) as unknown as Db & { unsafe: (s: string) => string; begin: (fn: (s: Db) => unknown) => unknown }
  Object.assign(sql, { unsafe: (s: string) => s, begin: (fn: (s: Db) => unknown) => fn(sql) })
  const jobs: Promise<void>[] = []
  const names: string[] = []
  const writer = {
    enqueue: (name: string, run: (s: Db) => Promise<void>) => {
      names.push(name)
      jobs.push(run(sql))
    },
  } as unknown as DbWriter
  const ctx = {
    units: new Map([[DT, { id: DT, cls: 'dump_truck', fleetId: 'F1', dumpGeofenceId: null }]]),
    fleets: new Map(),
  } as unknown as Ctx
  const publish = vi.fn()
  const dispatch = new Dispatch(ctx, sql, writer, publish)
  const flush = () => Promise.all(jobs)
  const applied = () => names.filter((n) => n === 'order-next-dump' || n === 'order-next-load')
  const info = () => ctx.units.get(DT)
  return { dispatch, flush, applied, info, state, statements, publish }
}

const nextDump = row({ id: 11, kind: 'next_dump', target: { dumpGeofenceId: 'GF-DZ-B1' } })
const nextLoad = row({ id: 12, kind: 'next_load', fleetId: 'F2' })

describe('Assign: Next to dump', () => {
  it('truk kosong saat diterima: berlaku di muat selesai berikutnya', async () => {
    const s = setup(nextDump)
    s.dispatch.onLoadState(DT, false, T0 - 5_000)
    s.dispatch.onOrderAcked(11, DT, T0)
    await s.flush()
    s.dispatch.onLoadState(DT, false, T0 + 60_000)
    expect(s.applied()).toEqual([])
    s.dispatch.onLoadState(DT, true, T0 + 300_000)
    await s.flush()
    expect(s.applied()).toEqual(['order-next-dump'])
    expect(s.info()?.dumpGeofenceId).toBe('GF-DZ-B1')
    expect(s.state.status).toBe('completed')
    expect(s.publish).toHaveBeenCalledWith(
      { type: 'order_updated', data: expect.objectContaining({ id: 11, status: 'completed' }) },
      DT,
    )
  })

  it('truk bermuatan saat diterima: buang dulu di titik lama, berlaku di muat sesudahnya', async () => {
    const s = setup(nextDump)
    s.dispatch.onLoadState(DT, false, T0 - 600_000)
    s.dispatch.onLoadState(DT, true, T0 - 300_000) // muat selesai sebelum diterima
    s.dispatch.onOrderAcked(11, DT, T0)
    await s.flush()
    s.dispatch.onLoadState(DT, true, T0 + 60_000)
    expect(s.applied()).toEqual([])
    s.dispatch.onLoadState(DT, false, T0 + 600_000) // buang di titik lama
    expect(s.applied()).toEqual([])
    s.dispatch.onLoadState(DT, true, T0 + 1_200_000) // muat berikutnya
    await s.flush()
    expect(s.applied()).toEqual(['order-next-dump'])
    expect(s.info()?.dumpGeofenceId).toBe('GF-DZ-B1')
  })

  it('telemetri telat (sebelum diterima) dan duplikat tidak memicu dua kali', async () => {
    const s = setup(nextDump)
    s.dispatch.onOrderAcked(11, DT, T0)
    await s.flush()
    s.dispatch.onLoadState(DT, false, T0 - 120_000)
    s.dispatch.onLoadState(DT, true, T0 - 60_000) // muat sebelum terima, datang telat
    expect(s.applied()).toEqual([])
    s.dispatch.onLoadState(DT, false, T0 + 60_000)
    s.dispatch.onLoadState(DT, true, T0 + 120_000)
    s.dispatch.onLoadState(DT, false, T0 + 130_000)
    s.dispatch.onLoadState(DT, true, T0 + 140_000)
    await s.flush()
    expect(s.applied()).toEqual(['order-next-dump'])
  })

  it('muatan pertama sesudah restart cuma dicatat, bukan dianggap muat selesai', async () => {
    const s = setup(nextDump)
    s.dispatch.onOrderAcked(11, DT, T0)
    await s.flush()
    s.dispatch.onLoadState(DT, true, T0 + 60_000)
    expect(s.applied()).toEqual([])
  })

  it('dibatalkan sebelum muat selesai: tidak pernah berlaku', async () => {
    const s = setup(nextDump)
    s.dispatch.onLoadState(DT, false, T0 - 5_000)
    s.dispatch.onOrderAcked(11, DT, T0)
    await s.flush()
    s.dispatch.onOrderGone(DT, 11)
    s.dispatch.onLoadState(DT, true, T0 + 300_000)
    await s.flush()
    expect(s.applied()).toEqual([])
    expect(s.info()?.dumpGeofenceId).toBeNull()
  })

  it('Batalkan menang di DB walau pemicu sudah jalan: memori tidak berubah', async () => {
    const s = setup(nextDump)
    s.dispatch.onLoadState(DT, false, T0 - 5_000)
    s.dispatch.onOrderAcked(11, DT, T0)
    await s.flush()
    s.state.status = 'cancelled' // web membatalkan, event order_cancelled belum sampai
    s.dispatch.onLoadState(DT, true, T0 + 300_000)
    await s.flush()
    expect(s.applied()).toEqual(['order-next-dump'])
    expect(s.info()?.dumpGeofenceId).toBeNull()
    expect(s.statements.some((t) => t.includes('UPDATE fleet_assignment'))).toBe(false)
  })

  it('perintah baru untuk unit membuang pantauan yang lama', async () => {
    const s = setup(nextDump)
    s.dispatch.onOrderAcked(11, DT, T0)
    await s.flush()
    expect(s.dispatch.pendingFor(DT)).toEqual({ orderId: 11, kind: 'next_dump' })
    s.dispatch.onOrderGone(DT, null, 99)
    expect(s.dispatch.pendingFor(DT)).toBeNull()
  })
})

describe('Assign: Next to load', () => {
  it('berlaku di ritase (buang selesai) berikutnya sesudah diterima, titik buang khusus ikut kembali', async () => {
    const s = setup(nextLoad)
    const info = s.info()
    if (info) info.dumpGeofenceId = 'GF-DZ-B1'
    s.dispatch.onOrderAcked(12, DT, T0)
    await s.flush()
    s.dispatch.onCycle(DT, 'F1', T0 - 30_000) // ritase sebelum diterima (telat)
    expect(s.applied()).toEqual([])
    s.dispatch.onLoadState(DT, false, T0 + 10_000)
    s.dispatch.onLoadState(DT, true, T0 + 300_000) // muat di excavator lama tidak memicu
    expect(s.applied()).toEqual([])
    s.dispatch.onCycle(DT, 'F1', T0 + 900_000)
    await s.flush()
    expect(s.applied()).toEqual(['order-next-load'])
    expect(s.info()).toMatchObject({ fleetId: 'F2', dumpGeofenceId: null })
    expect(s.statements.some((t) => t.includes('INSERT INTO fleet_assignment'))).toBe(true)
    expect(s.publish).toHaveBeenCalledWith(
      { type: 'order_updated', data: { kind: 'assignment', unitId: DT } },
      DT,
    )
  })
})

describe('Assign: Dumping langsung', () => {
  it('titik buang berlaku saat diterima, selesai saat buang di area tujuan', async () => {
    const s = setup(row({ id: 13, kind: 'dump_now', target: { dumpGeofenceId: 'GF-DZ-B1' } }))
    s.dispatch.onOrderAcked(13, DT, T0)
    await s.flush()
    expect(s.info()?.dumpGeofenceId).toBe('GF-DZ-B1')
    const dump = (dumpGeofenceId: string, end: number) => ({
      dumpGeofenceId,
      dumpArriveAt: end - 120_000,
      dumpEndAt: end,
    })
    s.dispatch.onDumped(DT, dump('GF-DZ-T1', T0 + 60_000), null)
    expect(s.dispatch.pendingFor(DT)).toEqual({ orderId: 13, kind: 'dump_now' })
    s.dispatch.onDumped(DT, dump('GF-DZ-B1', T0 + 600_000), null)
    expect(s.dispatch.pendingFor(DT)).toBeNull()
  })
})
