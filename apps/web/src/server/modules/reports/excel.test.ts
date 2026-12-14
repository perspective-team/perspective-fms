import { DEFAULT_SITE_TZ as SITE_TZ, setSiteTimeZone } from '@fms/domain'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const { wallClock } = await import('./excel')

describe('wallClock', () => {
  afterEach(() => setSiteTimeZone(SITE_TZ))

  it('jam di sel Excel sama dengan jam dinding zona tampilan', () => {
    const at = new Date('2026-11-13T23:30:00Z')
    expect(wallClock(at).toISOString()).toBe('2026-11-14T07:30:00.000Z')
    setSiteTimeZone('Asia/Jakarta')
    expect(wallClock(at).toISOString()).toBe('2026-11-14T06:30:00.000Z')
  })
})
