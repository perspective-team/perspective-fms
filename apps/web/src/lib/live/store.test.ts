import type { UnitLite, UnitLive } from '@fms/shared'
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

  it('stretches motion to 1.5x the gap between positions, so a late position does not stop the unit', () => {
    useUnits.getState().applyLite([unit(117, -1)])
    now += 2000
    useUnits.getState().applyLite([unit(117.0001, -1)])
    expect(tracks.get('DT-101')?.dur).toBe(3000)
    // posisi berikut telat (3 dtk, bukan 2): unit masih bergerak
    now += 2900
    expect(anyTrackMoving(now)).toBe(true)
  })

  it('keeps far tablet units (sent every 5 s) moving instead of stop and go', () => {
    useUnits.getState().applyLite([unit(117, -1)])
    now += 5000
    useUnits.getState().applyLite([unit(117.0001, -1)])
    now += 4900
    expect(anyTrackMoving(now)).toBe(true)
  })

  it('uses a short default after a long pause, so a unit that starts again does not crawl', () => {
    useUnits.getState().applyLite([unit(117, -1)])
    now += 60_000
    useUnits.getState().applyLite([unit(117.0001, -1)])
    expect(tracks.get('DT-101')?.dur).toBe(2500)
  })

  it('keeps the icon heading when a slow unit reverses (heading flips about 180)', () => {
    useUnits.getState().applyLite([unit(117, -1)])
    now += 2000
    useUnits.getState().applyLite([{ ...unit(117.00001, -1), spd: 4, hdg: 270 }])
    expect(tracks.get('DT-101')?.toHdg).toBe(90)
  })

  it('follows a real turn at speed', () => {
    useUnits.getState().applyLite([unit(117, -1)])
    now += 2000
    useUnits.getState().applyLite([{ ...unit(117.0001, -1), spd: 30, hdg: 270 }])
    expect(tracks.get('DT-101')?.toHdg).toBe(270)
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

  it('ignores GPS drift of a unit standing still, but follows a real move', () => {
    useUnits.getState().applyLite([{ ...unit(117, -1), spd: 0 }])
    const t0 = tracks.get('DT-101')?.t0
    now += 1000
    // ~1 m geser saat diam: kamera dan ikon tidak ikut
    useUnits.getState().applyLite([{ ...unit(117.00001, -1), spd: 0 }])
    expect(tracks.get('DT-101')?.t0).toBe(t0)
    expect(anyTrackMoving(now)).toBe(false)
    now += 1000
    // ~11 m: pindah beneran
    useUnits.getState().applyLite([{ ...unit(117.0001, -1), spd: 1 }])
    expect(tracks.get('DT-101')?.toLon).toBe(117.0001)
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

  it('keeps values that only the snapshot has in step with later messages', () => {
    const since = '2026-11-07T00:00:00.000Z'
    const snap = { ...unit(117, -1), rs: null, lim: 40, limit: 40, hm: 100, payload: null, since }
    useUnits.getState().applySnapshot([snap as unknown as UnitLive])
    useUnits.getState().applyLite([{ ...unit(117.0001, -1), rs: null, lim: 20, hm: 200, payload: 41 }])
    expect(useUnits.getState().units['DT-101']).toMatchObject({ limit: 20, hm: 200, payload: 41, since })
    useUnits.getState().applyLite([{ ...unit(117.0001, -1), st: 'standby', rs: 'S06', lim: 20, hm: 200 }])
    expect(useUnits.getState().units['DT-101']?.since).not.toBe(since)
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
