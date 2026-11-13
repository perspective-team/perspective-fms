import { describe, expect, it } from 'vitest'
import {
  arrivedAt,
  assignmentAcknowledged,
  assignmentKind,
  isReadyState,
  statusAfterRepair,
  statusOnAck,
  supportTaskLabel,
} from './assignment'

describe('supportTaskLabel', () => {
  it('memberi label tugas support', () => {
    expect(supportTaskLabel('support:road_maintenance')).toBe('Perawatan jalan')
    expect(supportTaskLabel('support:disposal_barat')).toBe('Dozing disposal barat')
    expect(supportTaskLabel('support:haul_road_watering')).toBe('Haul road watering')
    expect(supportTaskLabel('loader')).toBeNull()
    expect(supportTaskLabel(null)).toBeNull()
  })
})

describe('assignmentKind', () => {
  it('membedakan fleet, loader, support, none', () => {
    const truck = { cls: 'dump_truck', role: null, loaderFleetActive: null }
    expect(assignmentKind({ ...truck, truckFleetId: 'F1' })).toBe('fleet')
    expect(assignmentKind({ ...truck, truckFleetId: null })).toBe('none')
    const ex = { cls: 'excavator', role: 'loader', truckFleetId: null }
    expect(assignmentKind({ ...ex, loaderFleetActive: true })).toBe('loader')
    expect(assignmentKind({ ...ex, loaderFleetActive: false })).toBe('none')
    expect(assignmentKind({ ...ex, loaderFleetActive: null })).toBe('none')
    expect(
      assignmentKind({
        cls: 'grader',
        role: 'support:road_maintenance',
        truckFleetId: null,
        loaderFleetActive: null,
      }),
    ).toBe('support')
    expect(
      assignmentKind({
        cls: 'light_vehicle',
        role: 'supervisor',
        truckFleetId: null,
        loaderFleetActive: null,
      }),
    ).toBe('none')
  })
})

describe('statusOnAck', () => {
  it('memberi status saat perintah diterima', () => {
    const op = { status: 'operating', reasonCode: null }
    expect(statusOnAck('assign_fleet', { fleetId: 'F2' })).toEqual(op)
    expect(statusOnAck('assign_fleet', { fleetId: null })).toBeNull()
    for (const k of ['follow_route', 'go_to', 'resume'] as const)
      expect(statusOnAck(k, { fleetId: null })).toEqual(op)
    expect(statusOnAck('standby', { fleetId: null, reasonCode: 'S12' })).toEqual({
      status: 'standby',
      reasonCode: 'S12',
    })
    expect(statusOnAck('standby', { fleetId: null })).toEqual({ status: 'standby', reasonCode: 'S06' })
    expect(statusOnAck('go_to_workshop', { fleetId: null })).toBeNull()
    expect(statusOnAck('refuel', { fleetId: null })).toBeNull()
  })
})

describe('statusAfterRepair', () => {
  it('unit bertablet jadi siap, unit ditahan jadi Standby due to Ready', () => {
    expect(statusAfterRepair({ tabletSession: true, noOperator: false })).toEqual({
      status: 'standby',
      reasonCode: 'S06',
    })
    expect(statusAfterRepair({ tabletSession: false, noOperator: true })).toEqual({
      status: 'standby',
      reasonCode: 'S14',
    })
    expect(statusAfterRepair({ tabletSession: false, noOperator: false })).toEqual({
      status: 'operating',
      reasonCode: null,
    })
  })
})

describe('arrivedAt', () => {
  it('tiba kalau dekat dan pelan', () => {
    const o = { x: 0, y: 0 }
    expect(arrivedAt({ pos: { x: 30, y: 0 }, target: o, spdKmh: 5 })).toBe(true)
    expect(arrivedAt({ pos: { x: 31, y: 0 }, target: o, spdKmh: 0 })).toBe(false)
    expect(arrivedAt({ pos: { x: 10, y: 0 }, target: o, spdKmh: 6 })).toBe(false)
  })
})

describe('assignmentAcknowledged', () => {
  it('dihitung per sesi', () => {
    const login = new Date('2026-11-07T00:00:00Z')
    expect(assignmentAcknowledged({ acknowledgedAt: null, loginAt: login })).toBe(false)
    expect(assignmentAcknowledged({ acknowledgedAt: new Date(login.getTime() - 1), loginAt: login })).toBe(
      false,
    )
    expect(assignmentAcknowledged({ acknowledgedAt: login, loginAt: login })).toBe(true)
  })
})

describe('isReadyState', () => {
  it('standby S04 atau S06', () => {
    expect(isReadyState({ st: 'standby', rs: 'S06' })).toBe(true)
    expect(isReadyState({ st: 'standby', rs: 'S04' })).toBe(true)
    expect(isReadyState({ st: 'standby', rs: 'S12' })).toBe(false)
    expect(isReadyState({ st: 'operating', rs: null })).toBe(false)
    expect(isReadyState({ st: undefined, rs: undefined })).toBe(false)
  })
})
