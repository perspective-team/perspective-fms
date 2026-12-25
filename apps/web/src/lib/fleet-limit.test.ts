import { DEFAULT_FLEET_TRUCKS, FLEET_TRUCKS_CEILING, fleetLimitSchema } from '@fms/shared'
import { describe, expect, it, vi } from 'vitest'
import { truckIdsSchema } from '@/server/modules/dispatch/dispatch.schema'
import { fleetLimitMessage, initialTrucks, limitUnsaved } from './fleet-limit'
import { EN } from './i18n/en'

vi.mock('server-only', () => ({}))

const trucks = (n: number, modelId: string) =>
  Array.from({ length: n }, (_, i) => ({ id: `${modelId}-${101 + i}`, modelId }))

describe('initialTrucks', () => {
  it.each([60, 25])('68 truk semodel (seed MBMA): berhenti di batas %i', (max) => {
    expect(initialTrucks(trucks(68, 'DT'), 'DT', max)).toHaveLength(max)
  })
  it.each([0, -2])('fleet sudah penuh (sisa %i): tidak ada yang dicentang', (room) => {
    expect(initialTrucks(trucks(3, 'DT'), 'DT', room)).toEqual([])
  })
  it('model lain tidak dicentang', () => {
    expect(initialTrucks([...trucks(2, 'DT'), ...trucks(3, 'AD')], 'AD', 60)).toEqual([
      'AD-101',
      'AD-102',
      'AD-103',
    ])
  })
})

it.each([
  [null, 60, false],
  ['60', 60, false],
  ['060', 60, false],
  ['70', 60, true],
  ['', 60, true],
])('batas hauler diketik %j, tersimpan %i: belum disimpan = %s', (text, stored, want) => {
  expect(limitUnsaved(text, stored)).toBe(want)
})

it('pesan batas menyebut angkanya dan punya terjemahan Inggris', () => {
  expect(fleetLimitMessage(80)).toBe('Satu fleet maksimal 80 hauler.')
  expect(EN['Satu fleet maksimal {0} hauler.']).toContain('{0}')
  expect(fleetLimitMessage(80, 3)).toBe(
    'Satu fleet maksimal 80 hauler, termasuk 3 truk yang sedang menuju fleet ini.',
  )
  expect(EN['Satu fleet maksimal {0} hauler, termasuk {1} truk yang sedang menuju fleet ini.']).toContain(
    '{1}',
  )
})

it('angka di pesan pagar isian sama dengan FLEET_TRUCKS_CEILING, dan ada di kamus', () => {
  const ids = Array.from({ length: FLEET_TRUCKS_CEILING + 1 }, (_, i) => `DT-${101 + i}`)
  for (const r of [
    truckIdsSchema.safeParse(ids),
    fleetLimitSchema.safeParse({ maxTrucks: FLEET_TRUCKS_CEILING + 1 }),
  ]) {
    const message = r.error?.issues[0]?.message ?? ''
    expect(message).toMatch(new RegExp(`maksimal ${FLEET_TRUCKS_CEILING}\\b`))
    expect(EN[message]).toContain(String(FLEET_TRUCKS_CEILING))
  }
  expect(DEFAULT_FLEET_TRUCKS).toBeLessThanOrEqual(FLEET_TRUCKS_CEILING)
})
