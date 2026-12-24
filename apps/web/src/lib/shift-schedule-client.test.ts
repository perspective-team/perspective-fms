import {
  currentShiftSchedule,
  INITIAL_SCHEDULE,
  planShiftChange,
  scheduleToWire,
  setShiftSchedule,
} from '@fms/domain'
import { afterEach, describe, expect, it } from 'vitest'
import { applyClientSchedule } from './shift-schedule-client'

const NOW_DS = new Date('2026-11-07T02:00:00.000Z')
const INPUT_A = { dsStart: '07:00', nsStart: '19:00', dsIshomaStart: '12:30', nsIshomaStart: '00:30' }
const plan = planShiftChange(INITIAL_SCHEDULE, NOW_DS, INPUT_A, { ishomaWindowMin: 120 })
if (!plan.ok) throw new Error('fixture SA tidak valid')
const SA = [...INITIAL_SCHEDULE, plan.version]

afterEach(() => setShiftSchedule(INITIAL_SCHEDULE))

describe('applyClientSchedule', () => {
  it('SSR memasang jadwal tiap render, juga kalau wire-nya sama', () => {
    const wire = scheduleToWire(SA)
    applyClientSchedule(wire, false)
    expect(currentShiftSchedule()).toHaveLength(2)
    // render lain (site lain) memasang jadwalnya sendiri di antaranya
    setShiftSchedule(INITIAL_SCHEDULE)
    applyClientSchedule(wire, false)
    expect(currentShiftSchedule()).toHaveLength(2)
  })

  it('di browser jadwal dipasang', () => {
    applyClientSchedule(scheduleToWire(SA), true)
    expect(currentShiftSchedule()).toHaveLength(2)
    expect(currentShiftSchedule()[1]?.effectiveFrom.toISOString()).toBe('2026-11-07T23:00:00.000Z')
  })
})
