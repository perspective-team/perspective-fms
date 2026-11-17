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
  it('fleet dan sesi HM beda tidak dianggap kembar', () => {
    expect(key({ type: 'fleet_assigned', unitId: 'DT-101', fleetId: 'F1' })).not.toBe(
      key({ type: 'fleet_assigned', unitId: 'DT-101', fleetId: null }),
    )
    expect(key({ type: 'session_hm_filled', unitId: 'DT-101', sessionId: 1 })).not.toBe(
      key({ type: 'session_hm_filled', unitId: 'DT-101', sessionId: 2 }),
    )
  })
})
