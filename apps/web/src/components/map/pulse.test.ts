import { describe, expect, it } from 'vitest'
import { PULSE_PERIOD_MS, pulseLevel } from './pulse'

describe('pulseLevel', () => {
  it('redup di awal siklus, paling terang di tengah, berulang', () => {
    expect(pulseLevel(0)).toBeCloseTo(0)
    expect(pulseLevel(PULSE_PERIOD_MS / 2)).toBeCloseTo(1)
    expect(pulseLevel(PULSE_PERIOD_MS * 3 + 300)).toBeCloseTo(pulseLevel(300))
  })
})
