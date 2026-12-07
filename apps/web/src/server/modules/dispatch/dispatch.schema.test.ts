import { describe, expect, it } from 'vitest'
import { broadcastSchema, conversationIdSchema } from '../chat/chat.schema'
import { createOrderSchema, fleetIdSchema } from './dispatch.schema'

describe('Assign dari detail unit', () => {
  const ok = (o: object) => createOrderSchema.safeParse({ unitId: 'DT-101', ...o }).success
  it('load butuh fleet, dump butuh area dumping', () => {
    expect(ok({ kind: 'next_load', fleetId: 'F2' })).toBe(true)
    expect(ok({ kind: 'load_now', fleetId: 'F2', note: 'cepat' })).toBe(true)
    expect(ok({ kind: 'next_load' })).toBe(false)
    expect(ok({ kind: 'load_now', fleetId: null })).toBe(false)
    expect(ok({ kind: 'next_dump', dumpGeofenceId: 'GF-DZ-B1' })).toBe(true)
    expect(ok({ kind: 'dump_now', dumpGeofenceId: 'GF-DZ-T1' })).toBe(true)
    expect(ok({ kind: 'dump_now' })).toBe(false)
    expect(ok({ kind: 'next_dump', dumpGeofenceId: 'DZ-B1' })).toBe(false)
    expect(ok({ kind: 'next_dump', dumpGeofenceId: 'GF-DZ-B1', note: 'x'.repeat(301) })).toBe(false)
  })
})

describe('kode fleet F{n}', () => {
  it('fleetIdSchema menerima 1 sampai 3 digit', () => {
    for (const ok of ['F6', 'F12', 'F123']) expect(fleetIdSchema.safeParse(ok).success).toBe(true)
    for (const bad of ['F', 'F1234', 'G1']) expect(fleetIdSchema.safeParse(bad).success).toBe(false)
  })

  it('percakapan dan broadcast fleet dua digit', () => {
    expect(conversationIdSchema.safeParse('broadcast:F12').success).toBe(true)
    expect(broadcastSchema.safeParse({ body: 'Halo', target: 'F12' }).success).toBe(true)
    expect(broadcastSchema.safeParse({ body: 'Halo', target: 'F1234' }).success).toBe(false)
  })
})
