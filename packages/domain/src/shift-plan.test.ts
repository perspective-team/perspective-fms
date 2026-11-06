import { describe, expect, it } from 'vitest'
import {
  INITIAL_SCHEDULE,
  plusDays,
  SCHEDULE_ORIGIN,
  type ShiftSchedule,
  shiftAtIn,
  shiftByDateIn,
  siteDate,
} from './shift'
import { INPUT_A, INPUT_B, NOW_DS, NOW_NS, SA, vA, vB, vC, vD } from './shift-fixtures'
import {
  planShiftChange,
  SHIFT_MAX_H,
  SHIFT_MIN_H,
  SHIFT_PLAN_MESSAGES,
  SHIFT_STEP_MIN,
  type ShiftChangeInput,
  type ShiftPlan,
  TRANSITION_MAX_H,
  TRANSITION_MIN_H,
} from './shift-plan'

const OPTS = { ishomaWindowMin: 120 }
const d = (iso: string) => new Date(iso)

/** `ds/ns/dsIshoma/nsIshoma`; ISHOMA yang tidak disebut = 11:30 / 23:30 */
function inp(s: string): ShiftChangeInput {
  const [dsStart, nsStart, dsIshomaStart = '11:30', nsIshomaStart = '23:30'] = s.split('/')
  return { dsStart: dsStart as string, nsStart: nsStart as string, dsIshomaStart, nsIshomaStart }
}

function single(s: string): ShiftSchedule {
  return [{ effectiveFrom: SCHEDULE_ORIGIN, transitionStart: null, ...inp(s) }]
}

function ok(p: ShiftPlan) {
  if (!p.ok) throw new Error(`diharapkan ok, dapat ${p.code} (${p.field})`)
  return p
}

describe('konstanta', () => {
  it('nilai batasan', () => {
    expect([SHIFT_STEP_MIN, SHIFT_MIN_H, SHIFT_MAX_H, TRANSITION_MIN_H, TRANSITION_MAX_H]).toEqual([
      15, 8, 16, 6, 18,
    ])
  })
})

describe('planShiftChange: berhasil', () => {
  it('NS maju', () => {
    const p = ok(planShiftChange(INITIAL_SCHEDULE, NOW_DS, INPUT_A, OPTS))
    expect(p.version).toEqual(vA)
    expect(p.transition).toMatchObject({ code: 'NS', name: 'Shift Malam', shiftDate: '2026-11-07' })
    expect(p.transition.start.toISOString()).toBe('2026-11-07T10:00:00.000Z')
    expect(p.transition.end.toISOString()).toBe('2026-11-07T23:00:00.000Z')
    expect(p.replacesScheduled).toBe(false)
  })

  it.each([
    ['NS mundur', NOW_DS, INPUT_B, vB],
    ['DS maju', NOW_NS, INPUT_A, vC],
    ['DS mundur', NOW_NS, INPUT_B, vD],
    ['tepat di batas (NS berjalan, transisi DS)', d('2026-11-07T10:00:00.000Z'), INPUT_A, vC],
    ['1 ms sebelum batas', d('2026-11-07T09:59:59.999Z'), INPUT_A, vA],
  ] as const)('%s', (_label, now, input, version) => {
    const p = ok(planShiftChange(INITIAL_SCHEDULE, now, input, OPTS))
    expect(p.version).toEqual(version)
    expect(p.transition.start.toISOString()).toBe((version.transitionStart as Date).toISOString())
    expect(p.transition.end.toISOString()).toBe(version.effectiveFrom.toISOString())
  })

  it.each([
    ['transisi NS 6 j', NOW_DS, '00:00/12:00/04:00/18:00', '2026-11-07T16:00:00.000Z'],
    ['transisi NS 18 j', NOW_DS, '12:00/20:00/14:00/22:00', '2026-11-08T04:00:00.000Z'],
    ['transisi DS 6 j', NOW_NS, '03:00/12:00/06:00/18:00', '2026-11-08T04:00:00.000Z'],
    ['panjang tepat 8 j', NOW_DS, '06:00/14:00/09:00/20:00', '2026-11-07T22:00:00.000Z'],
    ['ISHOMA DS selesai tepat akhir shift', NOW_DS, '06:00/18:00/16:00', '2026-11-07T22:00:00.000Z'],
    ['ISHOMA NS selesai tepat akhir shift', NOW_DS, '06:00/18:00/11:30/04:00', '2026-11-07T22:00:00.000Z'],
    ['ISHOMA NS lewat tengah malam', NOW_DS, '06:00/18:00/11:30/00:30', '2026-11-07T22:00:00.000Z'],
  ] as const)('%s', (_label, now, input, end) => {
    const p = ok(planShiftChange(INITIAL_SCHEDULE, now, inp(input), OPTS))
    expect(p.transition.end.toISOString()).toBe(end)
    expect(p.version.effectiveFrom.toISOString()).toBe(end)
  })

  it('mengganti perubahan terjadwal', () => {
    const p = ok(planShiftChange(SA, NOW_DS, INPUT_B, OPTS))
    expect(p.version).toEqual(vB)
    expect(p.replacesScheduled).toBe(true)
  })

  it('saat shift transisi berjalan: transisi berikutnya dari jadwal yang sedang masuk', () => {
    const p = ok(planShiftChange(SA, d('2026-11-07T12:00:00Z'), inp('08:00/20:00/12:00/23:00'), OPTS))
    expect(p.transition).toMatchObject({ code: 'DS', shiftDate: '2026-11-08' })
    expect(p.transition.start.toISOString()).toBe('2026-11-07T23:00:00.000Z')
    expect(p.transition.end.toISOString()).toBe('2026-11-08T12:00:00.000Z')
    expect(p.replacesScheduled).toBe(false)
  })

  it('jam yang sama dengan terjadwal (setelah dibuang dari dasar) tetap boleh', () => {
    const p = ok(planShiftChange(SA, NOW_DS, INPUT_A, OPTS))
    expect(p.version).toEqual(vA)
    expect(p.replacesScheduled).toBe(true)
  })
})

describe('planShiftChange: setiap rencana ok menghasilkan jadwal yang sah', () => {
  const hh = (m: number) =>
    `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
  const nows = [NOW_DS, NOW_NS, d('2026-11-07T09:45:00Z'), d('2026-11-07T21:45:00Z')]

  it('tanpa celah/tumpang tindih, DS dan NS satu shift_date, transisi 6 sampai 18 j', () => {
    let okCount = 0
    for (const now of nows) {
      for (let ds = 0; ds < 24 * 60; ds += 45) {
        for (let len = 8 * 60; len <= 16 * 60; len += 90) {
          const ns = ds + len
          if (ns >= 24 * 60) continue
          const input = { dsStart: hh(ds), nsStart: hh(ns), dsIshomaStart: hh(ds), nsIshomaStart: hh(ns) }
          const p = planShiftChange(INITIAL_SCHEDULE, now, input, OPTS)
          if (!p.ok) {
            expect(['transition', 'date', 'unchanged']).toContain(p.code)
            continue
          }
          okCount++
          const s: ShiftSchedule = [...INITIAL_SCHEDULE, p.version]
          const tLen = p.transition.end.getTime() - p.transition.start.getTime()
          expect(tLen).toBeGreaterThanOrEqual(6 * 3_600_000)
          expect(tLen).toBeLessThanOrEqual(18 * 3_600_000)
          expect(p.transition.start.getTime()).toBeGreaterThan(now.getTime())
          for (let i = 0; i < 4; i++) {
            const date = plusDays('2026-11-06', i)
            const a = shiftByDateIn(s, date, 'DS')
            const b = shiftByDateIn(s, date, 'NS')
            const c = shiftByDateIn(s, plusDays(date, 1), 'DS')
            expect(a.end.getTime()).toBe(b.start.getTime())
            expect(b.end.getTime()).toBe(c.start.getTime())
            expect(siteDate(new Date(a.end.getTime() - 1))).toBe(date)
            expect(siteDate(b.end)).toBe(plusDays(date, 1))
            expect(shiftAtIn(s, b.start)).toEqual(b)
          }
        }
      }
    }
    expect(okCount).toBeGreaterThan(20)
  })
})

describe('planShiftChange: ditolak', () => {
  it.each([
    ['transisi 18,25 j', INITIAL_SCHEDULE, NOW_DS, inp('12:15/20:15/14:00/22:00'), 'transition', 'dsStart'],
    ['transisi DS 5,75 j', INITIAL_SCHEDULE, NOW_NS, inp('03:00/11:45/06:00/18:00'), 'transition', 'nsStart'],
    [
      'menit bukan kelipatan 15',
      INITIAL_SCHEDULE,
      NOW_DS,
      { ...INPUT_A, dsStart: '07:10' },
      'step',
      'dsStart',
    ],
    [
      'ISHOMA bukan kelipatan 15',
      INITIAL_SCHEDULE,
      NOW_DS,
      { ...INPUT_A, nsIshomaStart: '00:40' },
      'step',
      'nsIshomaStart',
    ],
    ['format 7:00', INITIAL_SCHEDULE, NOW_DS, { ...INPUT_A, dsStart: '7:00' }, 'format', 'dsStart'],
    ['format 24:00', INITIAL_SCHEDULE, NOW_DS, { ...INPUT_A, nsStart: '24:00' }, 'format', 'nsStart'],
    [
      'DS sesudah NS',
      INITIAL_SCHEDULE,
      NOW_DS,
      { ...INPUT_A, dsStart: '19:00', nsStart: '07:00' },
      'order',
      'nsStart',
    ],
    ['DS 7,75 j', INITIAL_SCHEDULE, NOW_DS, inp('06:00/13:45'), 'length', 'nsStart'],
    ['DS 16,25 j', INITIAL_SCHEDULE, NOW_DS, inp('06:00/22:15'), 'length', 'nsStart'],
    [
      'ISHOMA DS lewat akhir shift',
      INITIAL_SCHEDULE,
      NOW_DS,
      inp('06:00/18:00/16:15'),
      'ishoma_ds',
      'dsIshomaStart',
    ],
    [
      'ISHOMA DS sebelum mulai shift',
      INITIAL_SCHEDULE,
      NOW_DS,
      inp('06:00/18:00/05:45'),
      'ishoma_ds',
      'dsIshomaStart',
    ],
    [
      'ISHOMA NS lewat akhir shift',
      INITIAL_SCHEDULE,
      NOW_DS,
      inp('06:00/18:00/11:30/04:15'),
      'ishoma_ns',
      'nsIshomaStart',
    ],
    [
      'ISHOMA NS sebelum mulai shift',
      INITIAL_SCHEDULE,
      NOW_DS,
      inp('06:00/18:00/11:30/17:45'),
      'ishoma_ns',
      'nsIshomaStart',
    ],
    [
      'sama dengan jadwal berlaku',
      INITIAL_SCHEDULE,
      NOW_DS,
      inp('06:00/18:00/11:30/23:30'),
      'unchanged',
      null,
    ],
    [
      'NS transisi pindah tanggal',
      single('01:00/09:00/04:00/20:00'),
      d('2026-11-07T00:00:00Z'),
      inp('15:00/23:00/18:00/02:00'),
      'date',
      'dsStart',
    ],
    [
      'DS transisi pindah tanggal',
      single('15:00/23:00/18:00/02:00'),
      d('2026-11-06T18:00:00Z'),
      inp('01:00/09:00/04:00/20:00'),
      'date',
      'nsStart',
    ],
  ] as const)('%s', (_label, schedule, now, input, code, field) => {
    const p = planShiftChange(schedule, now, input, OPTS)
    expect(p).toEqual({ ok: false, code, field, message: SHIFT_PLAN_MESSAGES[code] })
  })

  it('pesan tanpa em dash atau en dash', () => {
    for (const m of Object.values(SHIFT_PLAN_MESSAGES)) expect(m).not.toMatch(/[–—]/)
    expect(SHIFT_PLAN_MESSAGES.transition).toBe('Geser jam shift maksimal 6 jam sekali ubah.')
  })
})
