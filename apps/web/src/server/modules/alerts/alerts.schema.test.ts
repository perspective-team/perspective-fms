import { describe, expect, it } from 'vitest'
import { alertWindow, listAlertsQuery } from './alerts.schema'

const now = new Date('2026-11-09T04:00:00Z')

describe('listAlertsQuery + alertWindow', () => {
  it('hours lama (lonceng topbar) tetap jalan', () => {
    const w = alertWindow(listAlertsQuery.parse({ status: 'open', hours: '24' }), now)
    expect(w.from.toISOString()).toBe('2026-11-08T04:00:00.000Z')
    expect(w.to).toEqual(now)
  })

  it('period shift/today dan rentang custom', () => {
    expect(alertWindow(listAlertsQuery.parse({ period: 'today' }), now).to).toEqual(now)
    const w = alertWindow(
      listAlertsQuery.parse({
        period: 'custom',
        fromAt: '2026-11-01T00:00:00Z',
        toAt: '2026-11-02T00:00:00Z',
      }),
      now,
    )
    expect(w.from.toISOString()).toBe('2026-11-01T00:00:00.000Z')
    expect(w.to.toISOString()).toBe('2026-11-02T00:00:00.000Z')
  })

  it('rentang custom ditolak: terbalik, sendirian, lebih dari 92 hari', () => {
    const ok = (fromAt?: string, toAt?: string) =>
      listAlertsQuery.safeParse({ period: 'custom', fromAt, toAt }).success
    expect(ok('2026-11-02T00:00:00Z', '2026-11-01T00:00:00Z')).toBe(false)
    expect(ok('2026-11-02T00:00:00Z')).toBe(false)
    expect(ok('2026-07-01T00:00:00Z', '2026-11-02T00:00:00Z')).toBe(false)
  })
})
