import type { UnitLite } from '@fms/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { anyTrackMoving, tracks, useUnits } from './store'

const unit = (lon: number, lat: number): UnitLite =>
  ({ id: 'DT-101', lon, lat, spd: 30, hdg: 90, st: 'operating', act: null, ld: true, fl: null }) as UnitLite

describe('live unit tracks', () => {
  let now = 0
  beforeEach(() => {
    now = 10_000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    tracks.clear()
  })
  afterEach(() => vi.restoreAllMocks())

  it('stretches motion over the real gap between positions, so units do not stop and go', () => {
    useUnits.getState().applyLite([unit(117, -1)])
    now += 2000
    useUnits.getState().applyLite([unit(117.0001, -1)])
    expect(tracks.get('DT-101')?.dur).toBe(2000)
  })

  it('ignores a repeated position and keeps the running motion', () => {
    useUnits.getState().applyLite([unit(117, -1)])
    now += 2000
    useUnits.getState().applyLite([unit(117.0001, -1)])
    const t0 = tracks.get('DT-101')?.t0
    now += 1000
    useUnits.getState().applyLite([unit(117.0001, -1)])
    expect(tracks.get('DT-101')?.t0).toBe(t0)
    expect(anyTrackMoving(now)).toBe(true)
  })

  it('reports nothing moving once motion has finished', () => {
    useUnits.getState().applyLite([unit(117, -1)])
    now += 2000
    useUnits.getState().applyLite([unit(117.0001, -1)])
    now += 3000
    expect(anyTrackMoving(now)).toBe(false)
  })
})

describe('applyLite', () => {
  beforeEach(() => useUnits.setState({ units: {}, version: 0 }))

  it('keeps the same unit object and state when nothing changed', () => {
    useUnits.getState().applyLite([unit(117, -1), { ...unit(118, -1), id: 'DT-102' }])
    const before = useUnits.getState()
    useUnits.getState().applyLite([unit(117, -1), { ...unit(118, -1), id: 'DT-102' }])
    expect(useUnits.getState()).toBe(before)
  })

  it('replaces only the unit that changed', () => {
    useUnits.getState().applyLite([unit(117, -1), { ...unit(118, -1), id: 'DT-102' }])
    const { units: a, version } = useUnits.getState()
    useUnits.getState().applyLite([unit(117.0001, -1), { ...unit(118, -1), id: 'DT-102' }])
    const { units: b, version: v2 } = useUnits.getState()
    expect(b['DT-101']).not.toBe(a['DT-101'])
    expect(b['DT-102']).toBe(a['DT-102'])
    expect(v2).toBe(version + 1)
  })
})

describe('setOperator', () => {
  beforeEach(() => useUnits.setState({ units: {}, version: 0 }))
  const ev = (operatorId: string | null) => ({
    unitId: 'DT-101',
    operatorId,
    operatorName: operatorId ? 'Agus Setiawan' : null,
    sessionId: operatorId ? 7 : null,
    at: '2026-11-07T00:00:00.000Z',
  })

  it('setOperator login: operatorId dan loggedIn true', () => {
    useUnits.getState().applyLite([unit(117, -1)])
    const v = useUnits.getState().version
    useUnits.getState().setOperator(ev('OPR-1001'))
    const s = useUnits.getState()
    expect(s.units['DT-101']).toMatchObject({ operatorId: 'OPR-1001', loggedIn: true })
    expect(s.version).toBe(v + 1)
  })

  it('setOperator null: loggedIn false', () => {
    useUnits.getState().applyLite([unit(117, -1)])
    useUnits.getState().setOperator(ev('OPR-1001'))
    useUnits.getState().setOperator(ev(null))
    expect(useUnits.getState().units['DT-101']).toMatchObject({ operatorId: null, loggedIn: false })
  })

  it('unit belum ada: state sama persis', () => {
    const before = useUnits.getState()
    useUnits.getState().setOperator(ev('OPR-1001'))
    expect(useUnits.getState()).toBe(before)
  })

  it('applyLite sesudah setOperator tidak menghapus operatorId/loggedIn', () => {
    useUnits.getState().applyLite([unit(117, -1)])
    useUnits.getState().setOperator(ev('OPR-1001'))
    useUnits.getState().applyLite([unit(117.0001, -1)])
    expect(useUnits.getState().units['DT-101']).toMatchObject({ operatorId: 'OPR-1001', loggedIn: true })
  })
})
