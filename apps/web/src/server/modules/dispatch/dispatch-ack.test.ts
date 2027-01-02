// Tes Terima perintah di tablet (status saat ack), fleet diubah oleh siapa, dan data lencana papan Dispatch.
// Semua IO di-mock: yang diuji urutan keputusan di service.
import type { SimCommand } from '@fms/shared'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const SIM_TIME = '2026-11-07T02:00:00.000Z'
const redisMock = {
  get: vi.fn<() => Promise<string | null>>(async () => null),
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

const tx = { marker: 'tx' }
vi.mock('@/server/db', () => ({
  db: () => ({ marker: 'db', begin: async (fn: (t: unknown) => unknown) => fn(tx) }),
}))

type Order = {
  id: number
  unitId: string
  kind: string
  fleetId: string | null
  status: string
  target: Record<string, unknown> | null
}
let order: Order | null = null
let suggestion: { id: number; unitIds: string[]; toFleetId: string } | null = null
const decideSuggestion = vi.fn(async (..._a: unknown[]): Promise<unknown> => suggestion)
const insertOrderMock = vi.fn(async (..._a: unknown[]) => ({ order: { id: 1 }, replaced: [] as number[] }))
const setFleetActive = vi.fn(async (_id: string, _active: boolean, _p: unknown) => {})
const fleetsMock = vi.fn(async () => [
  { id: 'F5', name: 'Fleet EX-05', loadName: 'Area Front EX-05', isActive: false },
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
  fleetTruckIds: async () => [],
  activeFleetConflict: async () => null,
  recentOrders: async () => [],
  openMoves: async () => [{ unitId: 'DT-102', fleetId: 'F5' }],
  suggestions: async () => [],
  openOrdersForUnit: async () => [],
  openSuggestion: async () => suggestion,
  decideSuggestion: (...a: unknown[]) => decideSuggestion(...a),
  insertOrder: (...a: unknown[]) => insertOrderMock(...a),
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

const p2hState = vi.fn(async (): Promise<object> => ({ done: true, blocked: null }))
vi.mock('@/server/modules/tablet/tablet.repository', async (orig) => ({
  ...(await orig<object>()),
  p2hInfo: () => p2hState(),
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
  loadFleetLimit: async () => 60,
}))

const { ackFromTablet, setFleet, board, announceOrder, approveSuggestion } = await import(
  './dispatch.service'
)

const T = { siteId: 'bka', unitId: 'DT-103', operatorId: 'OPR-1001', sessionId: 42 }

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
  p2hState.mockResolvedValue({ done: true, blocked: null })
  setFleetActive.mockClear()
  decideSuggestion.mockClear()
  insertOrderMock.mockClear()
  redisMock.get.mockResolvedValue(null)
  suggestion = null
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

  it('P2H belum dikirim atau belum disetujui: perintah jalan ditolak dan tetap terbuka', async () => {
    give('assign_fleet', { fleetId: 'F2' })
    p2hState.mockResolvedValue({ done: true, blocked: 'waiting' })
    await expect(ackFromTablet(7, T)).rejects.toMatchObject({ status: 409, code: 'P2H_WAITING' })
    p2hState.mockResolvedValue({ done: false, blocked: null })
    await expect(ackFromTablet(7, T)).rejects.toMatchObject({ status: 409, code: 'P2H_REQUIRED' })
    expect(published).toEqual([])
    expect(simSent).toEqual([])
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
      siteId: 'bka',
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
  it('mencatat siapa dan kapan, papan diberi tahu', async () => {
    await setFleet('F5', true, 'dispatcher')
    expect(setFleetActive).toHaveBeenCalledWith('F5', true, { by: 'dispatcher', at: new Date(SIM_TIME) })
    expect(uiSent.map((u) => u.ev)).toContainEqual({
      type: 'order_updated',
      data: { kind: 'fleet', fleetId: 'F5', active: true },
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

describe('approveSuggestion: semua atau tidak sama sekali', () => {
  const live = (st103: string) =>
    redisMock.get.mockResolvedValue(
      JSON.stringify([
        { id: 'DT-102', st: 'operating' },
        { id: 'DT-103', st: st103 },
      ]),
    )
  const fleetF2 = [{ id: 'F2', name: 'Fleet F2', loadName: 'Area Front EX-02', isActive: true }]

  it('satu truk ditolak (breakdown): saran tidak diputuskan, tidak ada perintah', async () => {
    suggestion = { id: 3, unitIds: ['DT-102', 'DT-103'], toFleetId: 'F2' }
    live('breakdown')
    fleetsMock.mockResolvedValue(fleetF2 as never)
    await expect(approveSuggestion(3, 'dispatcher')).rejects.toMatchObject({ status: 409 })
    expect(decideSuggestion).not.toHaveBeenCalled()
    expect(insertOrderMock).not.toHaveBeenCalled()
    expect(uiSent).toEqual([])
  })

  it('semua lolos: keputusan + perintah di transaksi yang sama, diumumkan sesudahnya', async () => {
    suggestion = { id: 3, unitIds: ['DT-102', 'DT-103'], toFleetId: 'F2' }
    live('operating')
    fleetsMock.mockResolvedValue(fleetF2 as never)
    const r = await approveSuggestion(3, 'dispatcher')
    expect(r.orders).toHaveLength(2)
    expect(decideSuggestion.mock.calls[0]?.[4]).toBe(tx)
    expect(insertOrderMock.mock.calls.map((c) => c[1])).toEqual([tx, tx])
    expect(uiSent.map((u) => (u.ev as { type: string }).type)).toEqual(['order', 'order', 'suggestion'])
  })

  it('diputuskan orang lain di antara cek dan transaksi: 409, tidak ada perintah', async () => {
    suggestion = { id: 3, unitIds: ['DT-102'], toFleetId: 'F2' }
    live('operating')
    fleetsMock.mockResolvedValue(fleetF2 as never)
    decideSuggestion.mockResolvedValueOnce(null)
    await expect(approveSuggestion(3, 'dispatcher')).rejects.toMatchObject({ status: 409 })
    expect(insertOrderMock).not.toHaveBeenCalled()
  })
})

it('board: truk yang sedang menuju fleet ikut dikirim untuk hitungan batas di dialog Aktifkan fleet', async () => {
  expect((await board()).moves).toEqual([{ unitId: 'DT-102', fleetId: 'F5' }])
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
