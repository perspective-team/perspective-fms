// Tes Terima perintah di tablet (status saat ack), fleet diubah oleh siapa, dan data lencana papan Dispatch.
// Semua IO di-mock: yang diuji urutan keputusan di service.
import type { SimCommand } from '@fms/shared'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const SIM_TIME = '2026-11-07T02:00:00.000Z'
const redisMock = {
  get: vi.fn(async () => null),
  hget: vi.fn(async () => SIM_TIME),
}
vi.mock('@/server/redis', () => ({ redis: () => redisMock }))

const published: Record<string, unknown>[] = []
const simSent: SimCommand[] = []
const uiSent: { ev: unknown; unitId?: string }[] = []
vi.mock('@/server/ops', () => ({
  publishOps: vi.fn(async (ev: Record<string, unknown>) => {
    published.push(ev)
  }),
  sendSim: vi.fn(async (c: SimCommand) => {
    simSent.push(c)
  }),
  publishUi: vi.fn(async (ev: unknown, unitId?: string) => {
    uiSent.push({ ev, unitId })
  }),
}))

vi.mock('@/server/db', () => ({ db: () => ({ marker: 'db' }) }))

type Order = {
  id: number
  unitId: string
  kind: string
  fleetId: string | null
  status: string
  target: Record<string, unknown> | null
}
let order: Order | null = null
const setFleetActive = vi.fn(async (_id: string, _active: boolean, _p: unknown) => {})
const fleetsMock = vi.fn(async () => [
  { id: 'F5', name: 'Fleet EX-05', loaderUnitId: 'EX-05', isActive: false },
])
const trucksMock = vi.fn(async () => [
  { id: 'DT-101', modelId: 'HD465', fleetId: 'F1', crewAName: 'Roster A', crewBName: 'Roster B' },
  { id: 'DT-102', modelId: 'HD465', fleetId: 'F1', crewAName: 'Roster A', crewBName: 'Roster B' },
  { id: 'DT-103', modelId: 'HD465', fleetId: 'F1', crewAName: 'Roster A', crewBName: 'Roster B' },
])
vi.mock('./dispatch.repository', () => ({
  getOrder: async () => order,
  setFleetActive: (id: string, active: boolean, p: unknown) => setFleetActive(id, active, p),
  fleets: () => fleetsMock(),
  trucks: () => trucksMock(),
  fleetTruckCount: async () => 0,
  activeFleetConflict: async () => null,
  recentOrders: async () => [],
  suggestions: async () => [],
  openOrdersForUnit: async () => [],
  decideSuggestion: async () => null,
  insertOrder: async () => ({ order: {}, replaced: [] }),
}))
vi.mock('@/server/modules/routes/routes.repository', () => ({ findOne: async () => null }))

const openBreakdown = vi.fn<(unitId: string) => Promise<number | null>>(async () => null)
vi.mock('@/server/modules/breakdowns/breakdowns.repository', () => ({
  openBreakdownForUnit: (unitId: string) => openBreakdown(unitId),
}))

const recordAssignmentAck = vi.fn(async (_p: unknown) => null)
vi.mock('@/server/modules/tablet/tablet-assignment', () => ({
  recordAssignmentAck: (p: unknown) => recordAssignmentAck(p),
  notifyAssignmentChanged: async () => {},
}))

const LOGIN = new Date('2026-11-07T00:00:00.000Z')
const openTruckSessions = vi.fn(async (_sql: unknown) => [
  {
    unitId: 'DT-101',
    operatorName: 'Budi',
    loginAt: LOGIN,
    acknowledgedAt: new Date(LOGIN.getTime() + 60_000),
  },
  { unitId: 'DT-102', operatorName: 'Sari', loginAt: LOGIN, acknowledgedAt: null },
])
vi.mock('@fms/db', async (orig) => ({
  ...(await orig<object>()),
  openTruckSessions: (sql: unknown) => openTruckSessions(sql),
}))

const { ackFromTablet, setFleet, board, announceOrder } = await import('./dispatch.service')

const T = { unitId: 'DT-103', operatorId: 'OPR-1001', sessionId: 42 }

function give(kind: string, p: Partial<Order> = {}) {
  order = { id: 7, unitId: 'DT-103', kind, fleetId: null, status: 'sent', target: {}, ...p }
}
const statusSets = () => published.filter((e) => e.type === 'status_set')
const simKinds = () => simSent.map((c) => c.cmd)

beforeEach(() => {
  published.length = 0
  simSent.length = 0
  uiSent.length = 0
  order = null
  openBreakdown.mockReset()
  openBreakdown.mockResolvedValue(null)
  recordAssignmentAck.mockClear()
  setFleetActive.mockClear()
})

describe('ackFromTablet: status saat Terima', () => {
  it('assign_fleet ke fleet: Operasi, perintah ke simulator dulu', async () => {
    give('assign_fleet', { fleetId: 'F2' })
    await ackFromTablet(7, T)
    expect(published.map((e) => e.type)).toEqual(['order_acked', 'status_set'])
    expect(statusSets()).toMatchObject([{ status: 'operating', reasonCode: null, source: 'tablet' }])
    expect(simKinds()).toEqual(['order', 'set_status'])
    expect(simSent[1]).toEqual({ cmd: 'set_status', unitId: 'DT-103', status: 'operating', reasonCode: null })
  })

  it.each([
    ['assign_fleet', null],
    ['go_to_workshop', null],
    ['refuel', null],
  ])('%s: status tidak diubah', async (kind, fleetId) => {
    give(kind, { fleetId })
    await ackFromTablet(7, T)
    expect(statusSets()).toEqual([])
    expect(simKinds()).toEqual(['order'])
  })

  it('standby dengan alasan: Standby alasan itu; tanpa alasan: S06', async () => {
    give('standby', { target: { reasonCode: 'S12' } })
    await ackFromTablet(7, T)
    expect(statusSets()).toMatchObject([{ status: 'standby', reasonCode: 'S12' }])
    published.length = 0
    give('standby')
    await ackFromTablet(7, T)
    expect(statusSets()).toMatchObject([{ status: 'standby', reasonCode: 'S06' }])
  })

  it('resume: Operasi dan penugasan diterima', async () => {
    give('resume')
    await ackFromTablet(7, T)
    expect(statusSets()).toMatchObject([{ status: 'operating' }])
    expect(recordAssignmentAck).toHaveBeenCalledWith({
      unitId: 'DT-103',
      operatorId: 'OPR-1001',
      sessionId: 42,
      at: new Date(SIM_TIME),
    })
  })

  it.each(['go_to', 'follow_route'])('%s: Operasi tanpa mencatat penugasan diterima', async (kind) => {
    give(kind, { target: { nodeId: 'PARK' } })
    await ackFromTablet(7, T)
    expect(statusSets()).toMatchObject([{ status: 'operating' }])
    expect(recordAssignmentAck).not.toHaveBeenCalled()
  })

  it('breakdown terbuka: perintah tetap terkirim, status tidak diubah', async () => {
    give('assign_fleet', { fleetId: 'F2' })
    openBreakdown.mockResolvedValue(3)
    await ackFromTablet(7, T)
    expect(simKinds()).toEqual(['order'])
    expect(statusSets()).toEqual([])
  })
})

describe('setFleet', () => {
  it('mencatat siapa dan kapan, papan dan tablet alat muat diberi tahu', async () => {
    await setFleet('F5', true, 'dispatcher')
    expect(setFleetActive).toHaveBeenCalledWith('F5', true, { by: 'dispatcher', at: new Date(SIM_TIME) })
    expect(uiSent).toContainEqual({
      ev: { type: 'order_updated', data: { kind: 'fleet', fleetId: 'F5', active: true } },
      unitId: 'EX-05',
    })
  })
})

describe('announceOrder', () => {
  it('perintah lama yang diganti diumumkan batal ke tablet sebelum perintah baru', async () => {
    const order = { id: 9, unitId: 'DT-103', kind: 'go_to_workshop', status: 'sent' }
    const at = new Date(SIM_TIME)
    await announceOrder(
      { order, replaced: [5] } as never,
      {
        input: { unitId: 'DT-103', kind: 'go_to_workshop' },
        at,
        route: null,
        row: { createdBy: 'dispatcher' },
      } as never,
    )
    expect(uiSent.map((u) => u.ev)).toEqual([
      { type: 'order_updated', data: { id: 5, unitId: 'DT-103', status: 'cancelled' } },
      { type: 'order', data: order },
    ])
    expect(uiSent.every((u) => u.unitId === 'DT-103')).toBe(true)
  })
})

describe('board: sesi truk', () => {
  it('sudah diterima, belum diterima, tanpa sesi', async () => {
    const b = await board()
    const byId = Object.fromEntries(b.trucks.map((t) => [t.id, t.session]))
    expect(byId['DT-101']).toEqual({ operatorName: 'Budi', loginAt: LOGIN.toISOString(), acknowledged: true })
    expect(byId['DT-102']).toEqual({
      operatorName: 'Sari',
      loginAt: LOGIN.toISOString(),
      acknowledged: false,
    })
    expect(byId['DT-103']).toBeNull()
  })
})
