import { setLocaleResolver } from '@fms/domain'
import { afterEach, describe, expect, it } from 'vitest'
import { describePlan, lengthLabel } from './describe'

const INPUT_A = { dsStart: '07:00', nsStart: '19:00', dsIshomaStart: '12:30', nsIshomaStart: '00:30' }
/** NS transisi Sab 18.00 sampai Min 07.00 */
const PLAN_A = {
  transition: { code: 'NS' as const, start: '2026-11-07T10:00:00.000Z', end: '2026-11-07T23:00:00.000Z' },
  version: INPUT_A,
}
/** DS transisi Min 06.00 sampai 19.00 */
const PLAN_C = {
  transition: { code: 'DS' as const, start: '2026-11-07T22:00:00.000Z', end: '2026-11-08T11:00:00.000Z' },
  version: INPUT_A,
}

afterEach(() => setLocaleResolver(() => 'id'))

describe('describePlan', () => {
  it('transisi Shift Malam', () => {
    expect(describePlan(PLAN_A)).toEqual({
      lead: 'Berlaku mulai Shift Malam Sabtu 7 Nov 18.00.',
      transition: 'Shift ini jadi 18.00 sampai Minggu 07.00 (13 jam).',
      after: 'Mulai Minggu 8 Nov 07.00: Shift Siang 07.00 sampai 19.00, Shift Malam 19.00 sampai 07.00.',
    })
  })

  it('transisi Shift Siang', () => {
    const d = describePlan(PLAN_C)
    expect(d.lead).toBe('Berlaku mulai Shift Siang Minggu 8 Nov 06.00.')
    expect(d.transition).toBe('Shift ini jadi 06.00 sampai Minggu 19.00 (13 jam).')
  })

  it('bahasa Inggris', () => {
    setLocaleResolver(() => 'en')
    const d = describePlan(PLAN_A)
    expect(d.lead).toBe('Takes effect from Night Shift on Saturday 7 Nov 18:00.')
    expect(d.transition).toBe('This shift runs 18:00 to Sunday 07:00 (13 h).')
    expect(d.after).toBe('From Sunday 8 Nov 07:00: Day Shift 07:00 to 19:00, Night Shift 19:00 to 07:00.')
  })
})

describe('lengthLabel', () => {
  it('jam bulat dan sisa menit', () => {
    expect(lengthLabel(13 * 3_600_000)).toBe('13 jam')
    expect(lengthLabel(12.25 * 3_600_000)).toBe('12 j 15 mnt')
  })
})
