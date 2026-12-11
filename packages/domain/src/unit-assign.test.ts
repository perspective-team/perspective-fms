import { describe, expect, it } from 'vitest'
import { statusOnAck } from './assignment'
import { assignBlocked, deferredTrigger, isDeferredOrder, isDumpAssign } from './unit-assign'

describe('Assign di detail unit', () => {
  it('Loading langsung ditolak saat bermuatan, Dumping langsung ditolak saat kosong', () => {
    expect(assignBlocked('load_now', true)).toBe('loaded')
    expect(assignBlocked('load_now', false)).toBeNull()
    expect(assignBlocked('dump_now', false)).toBe('empty')
    expect(assignBlocked('dump_now', true)).toBeNull()
    for (const loaded of [true, false]) {
      expect(assignBlocked('next_dump', loaded)).toBeNull()
      expect(assignBlocked('next_load', loaded)).toBeNull()
    }
  })

  it('cuma next_dump/next_load yang ditunda, pemicunya muat selesai / buang selesai', () => {
    expect(isDeferredOrder('next_dump')).toBe(true)
    expect(isDeferredOrder('next_load')).toBe(true)
    expect(isDeferredOrder('load_now')).toBe(false)
    expect(isDeferredOrder('assign_fleet')).toBe(false)
    expect(deferredTrigger('next_dump')).toBe('load_complete')
    expect(deferredTrigger('next_load')).toBe('dump_complete')
    expect(deferredTrigger('dump_now')).toBeNull()
  })

  it('pilihan area buang vs excavator', () => {
    expect(isDumpAssign('next_dump')).toBe(true)
    expect(isDumpAssign('dump_now')).toBe(true)
    expect(isDumpAssign('next_load')).toBe(false)
    expect(isDumpAssign('load_now')).toBe(false)
  })

  it('status saat diterima: Loading langsung = Operasi seperti pindah fleet, sisanya tidak berubah', () => {
    expect(statusOnAck('load_now', { fleetId: 'F2' })).toEqual({ status: 'operating', reasonCode: null })
    expect(statusOnAck('next_load', { fleetId: 'F2' })).toBeNull()
    expect(statusOnAck('next_dump', { fleetId: 'F1' })).toBeNull()
    expect(statusOnAck('dump_now', { fleetId: 'F1' })).toBeNull()
  })
})
