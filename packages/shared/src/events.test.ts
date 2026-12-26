import { describe, expect, it } from 'vitest'
import { opsEventSchema, simCommandSchema } from './events'
import type { UiEvent } from './ui-events'

describe('kontrak Setting fleet', () => {
  it('cmd:sim fleets_changed', () => {
    expect(simCommandSchema.parse({ cmd: 'fleets_changed' })).toEqual({ cmd: 'fleets_changed' })
  })

  it('site_changed kind fleets (cek tipe)', () => {
    const ev: UiEvent = { type: 'site_changed', data: { kind: 'fleets', id: 'F6' } }
    expect(ev.type).toBe('site_changed')
  })
})

describe('kontrak jalan custom', () => {
  it('cmd:sim roads_changed', () => {
    expect(simCommandSchema.parse({ cmd: 'roads_changed' })).toEqual({ cmd: 'roads_changed' })
  })

  it('ops road_changed', () => {
    const ev = { type: 'road_changed', ts: '2026-11-12T00:00:00Z', actor: 'u', segmentIds: ['E-001'] }
    expect(opsEventSchema.parse(ev)).toMatchObject({ type: 'road_changed', segmentIds: ['E-001'] })
  })

  it('site_changed kind road (cek tipe)', () => {
    const ev: UiEvent = { type: 'site_changed', data: { kind: 'road' } }
    expect(ev.data.kind).toBe('road')
  })
})

describe('ganti profil site dihapus', () => {
  it('perintah ganti profil site tidak dikenal lagi', () => {
    expect(simCommandSchema.safeParse({ cmd: 'site_profile_reload' }).success).toBe(false)
  })
})
