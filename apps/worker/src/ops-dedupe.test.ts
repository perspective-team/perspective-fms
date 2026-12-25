import type { OpsEvent } from '@fms/shared'
import { describe, expect, it } from 'vitest'
import { opsDedupeExtra } from './processor'

const base = { ts: '2026-11-07T02:00:00.000Z', actor: 'admin' }
const key = (e: Record<string, unknown>) => opsDedupeExtra({ ...base, ...e } as OpsEvent)

describe('kunci dedupe event ops (#49)', () => {
  it('cuaca beda di detik yang sama tidak dianggap kembar', () => {
    expect(key({ type: 'weather_changed', condition: 'hujan_lebat' })).not.toBe(
      key({ type: 'weather_changed', condition: 'cerah' }),
    )
  })
  it('status sama diset dua kali dari control room di jam yang dijeda tidak dianggap kembar, kiriman ulang iya', () => {
    const set = (eventId: string) =>
      key({ type: 'status_set', unitId: 'DT-101', status: 'standby', reasonCode: 'S01', eventId })
    expect(set('a')).not.toBe(set('b'))
    expect(set('a')).toBe(set('a'))
  })
  it('fleet dan sesi HM beda tidak dianggap kembar', () => {
    expect(key({ type: 'fleet_assigned', unitId: 'DT-101', fleetId: 'F1' })).not.toBe(
      key({ type: 'fleet_assigned', unitId: 'DT-101', fleetId: null }),
    )
    expect(key({ type: 'session_hm_filled', unitId: 'DT-101', sessionId: 1 })).not.toBe(
      key({ type: 'session_hm_filled', unitId: 'DT-101', sessionId: 2 }),
    )
  })
})
