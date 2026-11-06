import { describe, expect, it } from 'vitest'
import { KEYS } from './channels'
import { loadSiteConfig } from './config'
import { opsEventSchema, simCommandSchema } from './events'
import { ishomaWindowMinutes, shiftScheduleWireSchema } from './shift-schedule'

const V0 = {
  effectiveFrom: null,
  transitionStart: null,
  dsStart: '06:00',
  nsStart: '18:00',
  dsIshomaStart: '11:30',
  nsIshomaStart: '23:30',
}
const VA = {
  effectiveFrom: '2026-11-07T23:00:00.000Z',
  transitionStart: '2026-11-07T10:00:00.000Z',
  dsStart: '07:00',
  nsStart: '19:00',
  dsIshomaStart: '12:30',
  nsIshomaStart: '00:30',
}

describe('shiftScheduleWireSchema', () => {
  it('menerima jadwal dua versi', () => {
    expect(shiftScheduleWireSchema.safeParse([V0, VA]).success).toBe(true)
    expect(shiftScheduleWireSchema.safeParse([V0]).success).toBe(true)
  })

  it.each([
    ['array kosong', []],
    ['versi pertama punya effectiveFrom', [{ ...V0, effectiveFrom: VA.effectiveFrom }]],
    ['versi pertama punya transitionStart', [{ ...V0, transitionStart: VA.transitionStart }]],
    ['versi kedua tanpa transitionStart', [V0, { ...VA, transitionStart: null }]],
    ['versi kedua tanpa effectiveFrom', [V0, { ...VA, effectiveFrom: null }]],
    ['jam 7:00', [{ ...V0, dsStart: '7:00' }]],
    ['jam 24:00', [{ ...V0, nsStart: '24:00' }]],
    ['menit 60', [{ ...V0, dsIshomaStart: '11:60' }]],
  ])('menolak %s', (_label, value) => {
    expect(shiftScheduleWireSchema.safeParse(value).success).toBe(false)
  })
})

describe('kontrak redis & event jadwal shift', () => {
  it('nama key', () => {
    expect(KEYS.shiftSchedule).toBe('shift:schedule')
    expect(KEYS.shiftScheduleVersion).toBe('shift:schedule:version')
  })

  it('event ops dan perintah simulator', () => {
    expect(
      opsEventSchema.safeParse({ type: 'shift_schedule_changed', ts: '2026-11-07T02:00:00Z', actor: 'dev' })
        .success,
    ).toBe(true)
    expect(simCommandSchema.safeParse({ cmd: 'shift_schedule' }).success).toBe(true)
  })

  it('lebar jendela ISHOMA dari site.json', () => {
    expect(ishomaWindowMinutes(loadSiteConfig())).toBe(120)
  })
})
