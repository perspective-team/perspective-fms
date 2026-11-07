import { describe, expect, it } from 'vitest'
import { simCommandSchema } from './events'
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
