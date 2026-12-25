import { describe, expect, it } from 'vitest'
import { fleetLimitMessage, initialTrucks } from './fleet-limit'
import { EN } from './i18n/en'

const trucks = (n: number, modelId: string) =>
  Array.from({ length: n }, (_, i) => ({ id: `${modelId}-${101 + i}`, modelId }))

describe('initialTrucks', () => {
  it.each([60, 25])('68 truk semodel (seed MBMA): berhenti di batas %i', (max) => {
    expect(initialTrucks(trucks(68, 'DT'), 'DT', max)).toHaveLength(max)
  })
  it('model lain tidak dicentang', () => {
    expect(initialTrucks([...trucks(2, 'DT'), ...trucks(3, 'AD')], 'AD', 60)).toEqual([
      'AD-101',
      'AD-102',
      'AD-103',
    ])
  })
})

it('pesan batas menyebut angkanya dan punya terjemahan Inggris', () => {
  expect(fleetLimitMessage(80)).toBe('Satu fleet maksimal 80 hauler.')
  expect(EN['Satu fleet maksimal {0} hauler.']).toContain('{0}')
})
