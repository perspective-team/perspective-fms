import type { AccessKey, AccessMap, AlertLite, BuiltinRole, UiEvent } from '@fms/shared'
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
  central_admin: { fullAccess: true, homeKey: 'live', keys: [] },
  developer: { fullAccess: true, homeKey: 'live', keys: [] },
  owner: role(['live', 'alerts']),
  c_1: role(['live']),
}
const who = (id: BuiltinRole) => ({ role: id, baseRole: id === 'central_admin' ? 'admin' : id }) as const

describe('filter SSE per role', () => {
  it('role custom berdasar safety menerima alert safety, tidak menerima alert maintenance', () => {
    const custom = { role: 'c_1', baseRole: 'safety' } as const
    expect(filterForRole(alert(['safety']), custom, map)).toBe(true)
    expect(filterForRole(alert(['maintenance']), custom, map)).toBe(false)
  })
  it('role yang tidak ada di hak akses cuma menerima kabar site_changed', () => {
    const gone = { role: 'c_x', baseRole: 'admin' } as const
    expect(filterForRole(alert(['safety']), gone, map)).toBe(false)
    expect(filterForRole({ type: 'units', data: [] }, gone, map)).toBe(false)
    expect(filterForRole({ type: 'message', data: { id: 1 } }, gone, map)).toBe(false)
    expect(filterForRole({ type: 'site_changed', data: { kind: 'access' } }, gone, map)).toBe(true)
  })
  it('overspeed sampai ke Safety dan Dispatcher, tidak ke Maintenance', () => {
    const ev = alert(['safety', 'dispatcher'])
    expect(filterForRole(ev, who('safety'), map)).toBe(true)
    expect(filterForRole(ev, who('dispatcher'), map)).toBe(true)
    expect(filterForRole(ev, who('maintenance'), map)).toBe(false)
    expect(filterForRole(ev, who('admin'), map)).toBe(true)
  })
  it('developer, admin pusat, dan owner melihat semua alert seperti admin', () => {
    expect(filterForRole(alert(['dispatcher']), who('developer'), map)).toBe(true)
    expect(filterForRole(alert(['dispatcher']), who('central_admin'), map)).toBe(true)
    expect(filterForRole(alert(['dispatcher']), who('owner'), map)).toBe(true)
  })
  it('posisi unit, jam, dan KPI diteruskan ke semua role', () => {
    const clock: UiEvent = { type: 'clock', data: { simTime: 'x', speed: 1, paused: false } }
    expect(filterForRole(clock, who('manager'), map)).toBe(true)
    expect(filterForRole({ type: 'units', data: [] }, who('maintenance'), map)).toBe(true)
  })
  it('pesan dan tanda baca cuma ke role yang punya Komunikasi', () => {
    const msg: UiEvent = { type: 'message', data: { id: 1, body: 'halo' } }
    const read: UiEvent = { type: 'message', data: { kind: 'read', ids: [1] } }
    expect(filterForRole(msg, who('dispatcher'), map)).toBe(true)
    expect(filterForRole(read, who('dispatcher'), map)).toBe(true)
    expect(filterForRole(msg, who('safety'), map)).toBe(false)
    expect(filterForRole(read, who('manager'), map)).toBe(false)
    expect(filterForRole(msg, who('admin'), map)).toBe(true)
  })
  it('perintah dan saran dispatch cuma ke role yang punya Dispatch', () => {
    for (const type of ['order', 'order_updated', 'suggestion'] as const) {
      const ev = { type, data: { id: 1 } } as UiEvent
      expect(filterForRole(ev, who('dispatcher'), map)).toBe(true)
      expect(filterForRole(ev, who('safety'), map)).toBe(false)
    }
  })
  it('ganti operator ke role yang punya Site Monitor, Kehadiran, atau Dispatch', () => {
    const ev: UiEvent = {
      type: 'operator_changed',
      data: { unitId: 'DT-101', operatorId: null, operatorName: null, sessionId: null, at: 'x' },
    }
    expect(filterForRole(ev, who('dispatcher'), map)).toBe(true)
    expect(filterForRole(ev, who('safety'), map)).toBe(true)
    expect(filterForRole(ev, who('manager'), map)).toBe(false)
    expect(filterForRole(ev, who('maintenance'), map)).toBe(false)
  })
})
