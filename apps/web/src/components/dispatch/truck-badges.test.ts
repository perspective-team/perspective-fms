import { describe, expect, it } from 'vitest'
import { truckBadges } from './truck-badges'

const open = { acknowledged: false }
const acked = { acknowledged: true }

describe('truckBadges', () => {
  it('sesi belum terima, fleet F1, Standby S06: Siap dan Belum diterima', () => {
    expect(truckBadges({ session: open, fleetId: 'F1', st: 'standby', rs: 'S06' })).toEqual([
      'ready',
      'unacknowledged',
    ])
  })
  it('sudah diterima: cuma Siap', () => {
    expect(truckBadges({ session: acked, fleetId: 'F1', st: 'standby', rs: 'S06' })).toEqual(['ready'])
  })
  it('belum diterima tapi sudah Operasi: cuma Belum diterima', () => {
    expect(truckBadges({ session: open, fleetId: 'F1', st: 'operating', rs: null })).toEqual([
      'unacknowledged',
    ])
  })
  it('tanpa sesi tablet: tanpa lencana', () => {
    expect(truckBadges({ session: null, fleetId: 'F1', st: 'standby', rs: 'S06' })).toEqual([])
  })
  it('tanpa fleet: tidak ada yang perlu diterima', () => {
    expect(truckBadges({ session: open, fleetId: null, st: 'standby', rs: 'S06' })).toEqual(['ready'])
  })
  it('Standby S04 (masih P2H): belum Siap', () => {
    expect(truckBadges({ session: acked, fleetId: 'F1', st: 'standby', rs: 'S04' })).toEqual([])
  })
})
