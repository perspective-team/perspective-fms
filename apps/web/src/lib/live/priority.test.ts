import { describe, expect, it } from 'vitest'
import { feedPriority } from './priority'

const types: Record<string, string> = {
  'GF-LD-01': 'loading',
  'GF-DP-01': 'dumping',
  'GF-RX-01': 'restricted',
  'GF-SZ-01': 'speed_zone',
  'GF-WS-01': 'workshop',
}
const gf = (id: string) => types[id]

describe('prioritas feed kejadian', () => {
  it('alert ikut severity', () => {
    expect(feedPriority({ kind: 'alert', severity: 'critical' }, gf)).toBe('critical')
    expect(feedPriority({ kind: 'alert', severity: 'warning' }, gf)).toBe('important')
    expect(feedPriority({ kind: 'alert', severity: 'info' }, gf)).toBe('normal')
    expect(feedPriority({ kind: 'alert' }, gf)).toBe('normal')
  })
  it('pesan operator Penting, ritase Aman, status Normal', () => {
    expect(feedPriority({ kind: 'message' }, gf)).toBe('important')
    expect(feedPriority({ kind: 'cycle' }, gf)).toBe('safe')
    expect(feedPriority({ kind: 'status' }, gf)).toBe('normal')
  })
  it('zona: muat/buang Aman, masuk terlarang Penting, lainnya Normal', () => {
    expect(feedPriority({ kind: 'zone', geofenceId: 'GF-LD-01', dir: 'enter' }, gf)).toBe('safe')
    expect(feedPriority({ kind: 'zone', geofenceId: 'GF-DP-01', dir: 'exit' }, gf)).toBe('safe')
    expect(feedPriority({ kind: 'zone', geofenceId: 'GF-RX-01', dir: 'enter' }, gf)).toBe('important')
    expect(feedPriority({ kind: 'zone', geofenceId: 'GF-RX-01', dir: 'exit' }, gf)).toBe('normal')
    expect(feedPriority({ kind: 'zone', geofenceId: 'GF-SZ-01', dir: 'enter' }, gf)).toBe('normal')
    expect(feedPriority({ kind: 'zone', geofenceId: 'GF-WS-01', dir: 'enter' }, gf)).toBe('normal')
    expect(feedPriority({ kind: 'zone' }, gf)).toBe('normal')
  })
})
