import type { AlertLite, UiEvent } from '@fms/shared'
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

describe('filter SSE per role', () => {
  it('overspeed sampai ke Safety dan Dispatcher, tidak ke Maintenance', () => {
    const ev = alert(['safety', 'dispatcher'])
    expect(filterForRole(ev, 'safety')).toBe(true)
    expect(filterForRole(ev, 'dispatcher')).toBe(true)
    expect(filterForRole(ev, 'maintenance')).toBe(false)
    expect(filterForRole(ev, 'admin')).toBe(true)
  })
  it('developer melihat semua alert seperti admin', () => {
    expect(filterForRole(alert(['dispatcher']), 'developer')).toBe(true)
  })
  it('event non-alert diteruskan ke semua role', () => {
    expect(filterForRole({ type: 'clock', data: { simTime: 'x', speed: 1, paused: false } }, 'manager')).toBe(
      true,
    )
  })
})
