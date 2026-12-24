import type { AccessKey, AccessMap, AlertLite, UiEvent } from '@fms/shared'
import { describe, expect, it } from 'vitest'
import { filterForRole } from './filter'

const alert = (roles: string[]): UiEvent => ({
  type: 'alert',
  data: {
    id: 1,
    type: 'overspeed',
    severity: 'warning',
    unitId: 'DT-103',
    title: 'Overspeed DT-103',
    message: null,
    locationLabel: 'HR-02',
    status: 'open',
    createdAt: '2026-11-05T02:00:00Z',
    targetRoles: roles,
    lat: null,
    lon: null,
  } satisfies AlertLite,
})

const role = (keys: AccessKey[]) => ({ fullAccess: false, homeKey: keys[0] ?? 'live', keys })
const map: AccessMap = {
  dispatcher: role(['live', 'dispatch', 'chat', 'attendance']),
  safety: role(['live', 'alerts', 'safety']),
  manager: role(['overview', 'reports']),
  maintenance: role(['maintenance']),
  admin: { fullAccess: true, homeKey: 'live', keys: [] },
  admin_pusat: { fullAccess: true, homeKey: 'live', keys: [] },
  developer: { fullAccess: true, homeKey: 'live', keys: [] },
}

describe('filter SSE per role', () => {
  it('overspeed sampai ke Safety dan Dispatcher, tidak ke Maintenance', () => {
    const ev = alert(['safety', 'dispatcher'])
    expect(filterForRole(ev, 'safety', map)).toBe(true)
    expect(filterForRole(ev, 'dispatcher', map)).toBe(true)
    expect(filterForRole(ev, 'maintenance', map)).toBe(false)
    expect(filterForRole(ev, 'admin', map)).toBe(true)
  })
  it('developer melihat semua alert seperti admin', () => {
    expect(filterForRole(alert(['dispatcher']), 'developer', map)).toBe(true)
  })
  it('posisi unit, jam, dan KPI diteruskan ke semua role', () => {
    const clock: UiEvent = { type: 'clock', data: { simTime: 'x', speed: 1, paused: false } }
    expect(filterForRole(clock, 'manager', map)).toBe(true)
    expect(filterForRole({ type: 'units', data: [] }, 'maintenance', map)).toBe(true)
  })
  it('pesan dan tanda baca cuma ke role yang punya Komunikasi', () => {
    const msg: UiEvent = { type: 'message', data: { id: 1, body: 'halo' } }
    const read: UiEvent = { type: 'message', data: { kind: 'read', ids: [1] } }
    expect(filterForRole(msg, 'dispatcher', map)).toBe(true)
    expect(filterForRole(read, 'dispatcher', map)).toBe(true)
    expect(filterForRole(msg, 'safety', map)).toBe(false)
    expect(filterForRole(read, 'manager', map)).toBe(false)
    expect(filterForRole(msg, 'admin', map)).toBe(true)
  })
  it('perintah dan saran dispatch cuma ke role yang punya Dispatch', () => {
    for (const type of ['order', 'order_updated', 'suggestion'] as const) {
      const ev = { type, data: { id: 1 } } as UiEvent
      expect(filterForRole(ev, 'dispatcher', map)).toBe(true)
      expect(filterForRole(ev, 'safety', map)).toBe(false)
    }
  })
  it('ganti operator ke role yang punya Peta Live, Kehadiran, atau Dispatch', () => {
    const ev: UiEvent = {
      type: 'operator_changed',
      data: { unitId: 'DT-101', operatorId: null, operatorName: null, sessionId: null, at: 'x' },
    }
    expect(filterForRole(ev, 'dispatcher', map)).toBe(true)
    expect(filterForRole(ev, 'safety', map)).toBe(true)
    expect(filterForRole(ev, 'manager', map)).toBe(false)
    expect(filterForRole(ev, 'maintenance', map)).toBe(false)
  })
})
