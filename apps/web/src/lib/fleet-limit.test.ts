import { describe, expect, it, vi } from 'vitest'
import { activateFleetSchema } from '@/server/modules/dispatch/dispatch.schema'
import { FLEET_LIMIT_MESSAGE, initialTrucks, MAX_FLEET_TRUCKS } from './fleet-limit'
import { EN } from './i18n/en'

vi.mock('server-only', () => ({}))

const trucks = (n: number, modelId: string) =>
  Array.from({ length: n }, (_, i) => ({ id: `${modelId}-${101 + i}`, modelId }))

describe('initialTrucks', () => {
  it('68 truk semodel (seed MBMA): berhenti di batas dan diterima server', () => {
    const ids = initialTrucks(trucks(68, 'DT'), 'DT')
    expect(ids).toHaveLength(MAX_FLEET_TRUCKS)
    expect(activateFleetSchema.safeParse({ unitIds: ids }).success).toBe(true)
  })
  it('model lain tidak dicentang', () => {
    expect(initialTrucks([...trucks(2, 'DT'), ...trucks(3, 'AD')], 'AD')).toEqual([
      'AD-101',
      'AD-102',
      'AD-103',
    ])
  })
})

it('pesan batas punya terjemahan Inggris', () => {
  expect(EN[FLEET_LIMIT_MESSAGE]).toContain(String(MAX_FLEET_TRUCKS))
})
