// Tes alur login tablet: sesi lama ditutup 'replaced', unit lain ditahan, shift sesi mengikuti crew operator,
// roster membuka dua crew di jendela login lebih awal. DB, Redis, ops, dan cookie sesi di-mock; yang diuji
// adalah urutan keputusan di service.
import type { OpenSessionRow } from '@fms/db'
import type { SimCommand } from '@fms/shared'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

let simTime: string | null = null
const counters = new Map<string, number>()
const redisMock = {
  set: vi.fn(async () => 'OK'),
  get: vi.fn(async (key: string) => (counters.has(key) ? String(counters.get(key)) : null)),
  hget: vi.fn(async () => simTime),
  // MULTI INCR + EXPIRE NX (pin-lock.ts)
  multi: () => {
    let key = ''
    const chain = {
      incr: (k: string) => {
        key = k
        return chain
      },
      expire: () => chain,
      exec: async () => {
        counters.set(key, (counters.get(key) ?? 0) + 1)
        return [
          [null, counters.get(key)],
          [null, 1],
        ]
      },
    }
    return chain
  },
  expire: vi.fn(async () => 1),
  ttl: vi.fn(async () => 240),
  del: vi.fn(async (key: string) => Number(counters.delete(key))),
}
vi.mock('@/server/redis', () => ({ redis: () => redisMock }))

const published: Record<string, unknown>[] = []
const simSent: SimCommand[] = []
const uiEvents: { type: string; data: Record<string, unknown> }[] = []
vi.mock('@/server/ops', () => ({
  publishOps: vi.fn(async (ev: Record<string, unknown>) => {
    published.push(ev)
  }),
  sendSim: vi.fn(async (c: SimCommand) => {
    simSent.push(c)
  }),
  publishUi: vi.fn(async (ev: { type: string; data: Record<string, unknown> }) => {
    uiEvents.push(ev)
  }),
}))
const operatorChanged = () => uiEvents.filter((e) => e.type === 'operator_changed').map((e) => e.data)

const tx = { marker: 'tx' }
vi.mock('@/server/db', () => ({
  db: () => ({ begin: async (fn: (t: unknown) => unknown) => fn(tx) }),
}))

const cookie: { unitId?: string; operatorId?: string; sessionId?: number; save: () => Promise<void> } = {
  save: async () => {},
}
vi.mock('@/server/auth/session', () => ({ tabletSession: async () => cookie }))

let pinOk = true
vi.mock('bcryptjs', () => ({ default: { compare: async () => pinOk } }))

const openBreakdown = vi.fn<(unitId: string) => Promise<number | null>>(async () => null)
vi.mock('@/server/modules/breakdowns/breakdowns.repository', async (orig) => ({
  ...(await orig<object>()),
  openBreakdownForUnit: (unitId: string) => openBreakdown(unitId),
}))

const operator = { id: 'OPR-1', name: 'Budi', pinHash: 'x', crew: 'A' as 'A' | 'B', isActive: true }
const calls: string[] = []
const lockLogin = vi.fn(async (_sql: unknown, _unitId: string, _operatorId: string) => {
  calls.push('lock')
})
const openSession = vi.fn(async (_p: unknown, _sql?: unknown) => 77)
const roster = vi.fn(async (_unitId: string, _crews: readonly string[]) => [])
vi.mock('./tablet.repository', async (orig) => ({
  ...(await orig<object>()),
  unitHasTablet: async () => true,
  operatorForLogin: async () => operator,
  lockLogin: (sql: unknown, unitId: string, operatorId: string) => lockLogin(sql, unitId, operatorId),
  openSession: (p: unknown, sql?: unknown) => openSession(p, sql),
  roster: (unitId: string, crews: readonly string[]) => roster(unitId, crews),
  crewOperatorsElsewhere: (unitId: string, crews: readonly string[]) => elsewhere(unitId, crews),
}))
const others = [{ id: 'OPR-7', name: 'Cici', unitId: 'DT-105' }]
const elsewhere = vi.fn(async (_unitId: string, _crews: readonly string[]) => others)

const stale: OpenSessionRow[] = []
const closeSessionWithSummary = vi.fn(async (_sql: unknown, _p: unknown) => ({
  closed: true,
  summary: {} as never,
}))
vi.mock('@fms/db', async (orig) => ({
  ...(await orig<object>()),
  openSessions: async () => {
    calls.push('openSessions')
    return stale
  },
  closeSessionWithSummary: (sql: unknown, p: unknown) => closeSessionWithSummary(sql, p),
}))

const { login, rosterFor } = await import('./tablet.service')

const NOON = '2026-11-07T04:00:00.000Z' // 12.00 WITA, shift siang
const EARLY = '2026-11-07T09:50:00.000Z' // 17.50 WITA, 10 menit sebelum shift malam

const session = (over: Partial<OpenSessionRow>): OpenSessionRow => ({
  id: 1,
  unitId: 'DT-101',
  operatorId: 'OPR-1',
  shiftDate: '2026-11-07',
  shiftCode: 'DS',
  loginAt: new Date('2026-11-07T00:00:00.000Z'),
  hmLogin: 100,
  source: 'tablet',
  ...over,
})

const statusSets = () => published.filter((e) => e.type === 'status_set')
const holds = () => published.filter((e) => e.type === 'operator_session' && e.hold === true)

beforeEach(() => {
  simTime = NOON
  pinOk = true
  counters.clear()
  published.length = 0
  simSent.length = 0
  uiEvents.length = 0
  stale.length = 0
  calls.length = 0
  lockLogin.mockClear()
  operator.crew = 'A'
  openSession.mockClear()
  roster.mockClear()
  elsewhere.mockClear()
  closeSessionWithSummary.mockClear()
  closeSessionWithSummary.mockResolvedValue({ closed: true, summary: {} as never })
  openBreakdown.mockReset()
  openBreakdown.mockResolvedValue(null)
})

describe('login: sesi lama', () => {
  it('unit dan operator dikunci di transaksi sebelum sesi terbuka dibaca (login bersamaan antre)', async () => {
    await login('DT-101', 'OPR-1', '1234')
    expect(lockLogin).toHaveBeenCalledWith(tx, 'DT-101', 'OPR-1')
    expect(calls).toEqual(['lock', 'openSessions'])
  })

  it('di unit yang sama: ditutup replaced, unit tidak ditahan', async () => {
    stale.push(session({ id: 5, unitId: 'DT-101', operatorId: 'OPR-9' }))
    await login('DT-101', 'OPR-1', '1234')
    expect(closeSessionWithSummary).toHaveBeenCalledTimes(1)
    expect(closeSessionWithSummary.mock.calls[0]?.[0]).toBe(tx)
    expect(closeSessionWithSummary.mock.calls[0]?.[1]).toMatchObject({
      reason: 'replaced',
      hm: null,
      hmSource: null,
      session: { id: 5 },
      at: new Date(NOON),
    })
    expect(holds()).toEqual([])
    // login = Standby S04 "Ganti shift & P2H", truk ditahan selama operator mengisi P2H
    expect(statusSets()).toMatchObject([
      { unitId: 'DT-101', status: 'standby', reasonCode: 'S04', source: 'tablet' },
    ])
    // sesi baru dibuka di transaksi yang sama, lalu unit dipegang tablet
    expect(openSession).toHaveBeenCalledTimes(1)
    expect(openSession.mock.calls[0]?.[1]).toBe(tx)
    expect(published).toMatchObject([
      { type: 'operator_session', unitId: 'DT-101', operatorId: 'OPR-1' },
      { type: 'status_set', unitId: 'DT-101', status: 'standby', reasonCode: 'S04' },
    ])
    expect(simSent).toEqual([
      { cmd: 'tablet', unitId: 'DT-101', attached: true },
      { cmd: 'set_status', unitId: 'DT-101', status: 'standby', reasonCode: 'S04' },
    ])
  })

  it('unit yang dipegang sedang breakdown: status tidak diubah', async () => {
    openBreakdown.mockImplementation(async (unitId) => (unitId === 'DT-101' ? 5 : null))
    await login('DT-101', 'OPR-1', '1234')
    expect(statusSets()).toEqual([])
    expect(simSent).toEqual([{ cmd: 'tablet', unitId: 'DT-101', attached: true }])
  })

  it('di unit lain: ditutup replaced, unit lama Standby S07 dan ditahan', async () => {
    stale.push(session({ id: 6, unitId: 'DT-102' }))
    await login('DT-101', 'OPR-1', '1234')
    expect(closeSessionWithSummary).toHaveBeenCalledTimes(1)
    expect(statusSets()).toMatchObject([
      { unitId: 'DT-102', status: 'standby', reasonCode: 'S07', source: 'tablet' },
      { unitId: 'DT-101', status: 'standby', reasonCode: 'S04', source: 'tablet' },
    ])
    expect(holds()).toMatchObject([{ unitId: 'DT-102', operatorId: null, sessionId: null }])
    expect(simSent).toContainEqual({ cmd: 'tablet', unitId: 'DT-102', attached: false, hold: true })
    expect(simSent).toContainEqual({ cmd: 'tablet', unitId: 'DT-101', attached: true })
  })

  it('sesi lain di unit ini dan sesi operator di unit lain: hanya unit lain yang ditahan', async () => {
    stale.push(
      session({ id: 5, unitId: 'DT-101', operatorId: 'OPR-9' }),
      session({ id: 6, unitId: 'DT-102' }),
    )
    await login('DT-101', 'OPR-1', '1234')
    expect(closeSessionWithSummary).toHaveBeenCalledTimes(2)
    expect(holds().map((e) => e.unitId)).toEqual(['DT-102'])
  })

  it('closed false (sudah ditutup pihak lain): tidak ada hold', async () => {
    stale.push(session({ id: 6, unitId: 'DT-102' }))
    closeSessionWithSummary.mockResolvedValue({ closed: false, summary: {} as never })
    await login('DT-101', 'OPR-1', '1234')
    expect(closeSessionWithSummary).toHaveBeenCalledTimes(1)
    expect(holds()).toEqual([])
    expect(statusSets()).toMatchObject([{ unitId: 'DT-101', status: 'standby', reasonCode: 'S04' }])
  })

  it('sesi sim di unit lain: ditutup replaced, unit tidak ditahan, worker diberi tahu tanpa hold', async () => {
    stale.push(session({ id: 8, unitId: 'DT-102', source: 'sim' }))
    await login('DT-101', 'OPR-1', '1234')
    expect(closeSessionWithSummary).toHaveBeenCalledTimes(1)
    expect(closeSessionWithSummary.mock.calls[0]?.[1]).toMatchObject({
      reason: 'replaced',
      session: { id: 8 },
    })
    expect(holds()).toEqual([])
    expect(statusSets().map((e) => e.unitId)).toEqual(['DT-101'])
    expect(simSent).not.toContainEqual(expect.objectContaining({ cmd: 'tablet', unitId: 'DT-102' }))
    const release = published.find((e) => e.type === 'operator_session' && e.unitId === 'DT-102')
    expect(release).toMatchObject({ operatorId: null, sessionId: null })
    expect(release).not.toHaveProperty('hold')
    expect(operatorChanged()).toMatchObject([
      { unitId: 'DT-102', operatorId: null, operatorName: null, sessionId: null },
      { unitId: 'DT-101', operatorId: 'OPR-1', operatorName: 'Budi', sessionId: 77 },
    ])
  })

  it('sesi sim di unit ini: ditutup replaced, operator_changed unit ini berisi operator baru', async () => {
    stale.push(session({ id: 9, unitId: 'DT-101', operatorId: 'OPR-9', source: 'sim' }))
    await login('DT-101', 'OPR-1', '1234')
    expect(closeSessionWithSummary).toHaveBeenCalledTimes(1)
    expect(holds()).toEqual([])
    expect(operatorChanged()).toMatchObject([{ unitId: 'DT-101', operatorId: 'OPR-1', sessionId: 77 }])
  })

  it('tablet di unit lain: operator_changed null untuk unit yang ditahan', async () => {
    stale.push(session({ id: 6, unitId: 'DT-102' }))
    await login('DT-101', 'OPR-1', '1234')
    expect(operatorChanged()).toMatchObject([
      { unitId: 'DT-102', operatorId: null },
      { unitId: 'DT-101', operatorId: 'OPR-1' },
    ])
  })

  it('unit lama sedang breakdown: status tidak diubah, tetap ditahan', async () => {
    stale.push(session({ id: 6, unitId: 'DT-102' }))
    openBreakdown.mockImplementation(async (unitId) => (unitId === 'DT-102' ? 3 : null))
    await login('DT-101', 'OPR-1', '1234')
    expect(statusSets()).toMatchObject([{ unitId: 'DT-101', reasonCode: 'S04' }])
    expect(holds().map((e) => e.unitId)).toEqual(['DT-102'])
  })
})

describe('login: batas PIN salah', () => {
  const tryLogin = (unitId: string, operatorId: string) =>
    login(unitId, operatorId, '0000').then(
      () => 'ok',
      (e: { code: string; status: number }) => `${e.status} ${e.code}`,
    )

  it('5 PIN salah untuk operator di unit ini: percobaan berikutnya 429 PIN_LOCKED, PIN benar pun ditolak', async () => {
    pinOk = false
    for (let i = 0; i < 5; i++) expect(await tryLogin('DT-101', 'OPR-1')).toBe('401 INVALID_PIN')
    pinOk = true
    expect(await tryLogin('DT-101', 'OPR-1')).toBe('429 PIN_LOCKED')
    expect(openSession).not.toHaveBeenCalled()
    // operator lain di unit yang sama dan operator yang sama di unit lain tidak ikut terkunci
    expect(await tryLogin('DT-101', 'OPR-2')).toBe('ok')
    expect(await tryLogin('DT-102', 'OPR-1')).toBe('ok')
  })

  it('PIN benar mengosongkan counter operator', async () => {
    pinOk = false
    for (let i = 0; i < 4; i++) await tryLogin('DT-101', 'OPR-1')
    pinOk = true
    expect(await tryLogin('DT-101', 'OPR-1')).toBe('ok')
    pinOk = false
    for (let i = 0; i < 4; i++) expect(await tryLogin('DT-101', 'OPR-1')).toBe('401 INVALID_PIN')
  })

  it('20 PIN salah di satu unit (ganti-ganti operator): unit terkunci', async () => {
    pinOk = false
    for (let i = 0; i < 20; i++) expect(await tryLogin('DT-101', `OPR-${i}`)).toBe('401 INVALID_PIN')
    pinOk = true
    expect(await tryLogin('DT-101', 'OPR-99')).toBe('429 PIN_LOCKED')
  })
})

describe('login: shift sesi mengikuti crew operator', () => {
  it('17.50 operator crew malam (B): sesi shift malam', async () => {
    simTime = EARLY
    operator.crew = 'B'
    await login('DT-101', 'OPR-1', '1234')
    expect(openSession.mock.calls[0]?.[0]).toMatchObject({ shiftCode: 'NS', shiftDate: '2026-11-07' })
  })

  it('17.50 operator crew siang (A): tetap sesi shift siang', async () => {
    simTime = EARLY
    operator.crew = 'A'
    await login('DT-101', 'OPR-1', '1234')
    expect(openSession.mock.calls[0]?.[0]).toMatchObject({ shiftCode: 'DS', shiftDate: '2026-11-07' })
  })

  it('12.00 crew mana pun: shift sekarang', async () => {
    operator.crew = 'B'
    await login('DT-101', 'OPR-1', '1234')
    expect(openSession.mock.calls[0]?.[0]).toMatchObject({ shiftCode: 'DS' })
  })
})

describe('rosterFor', () => {
  it('di luar jendela login lebih awal: hanya crew shift sekarang', async () => {
    const r = await rosterFor('DT-101')
    expect(roster).toHaveBeenCalledWith('DT-101', ['A'])
    expect(elsewhere).toHaveBeenCalledWith('DT-101', ['A'])
    expect(r.others).toBe(others)
  })

  it('17.50: dua crew bisa memilih nama', async () => {
    simTime = EARLY
    const r = await rosterFor('DT-101')
    expect(roster).toHaveBeenCalledWith('DT-101', ['A', 'B'])
    expect(elsewhere).toHaveBeenCalledWith('DT-101', ['A', 'B'])
    expect(r.crew).toBe('A')
  })
})
