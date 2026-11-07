import { describe, expect, it } from 'vitest'
import { CLOCK_OPTIONS, normalizeClock } from './time'

describe('normalizeClock', () => {
  it.each([
    ['7', '07:00'],
    ['07', '07:00'],
    ['730', '07:30'],
    ['0730', '07:30'],
    ['7:30', '07:30'],
    ['7.30', '07:30'],
    ['07:30', '07:30'],
    [' 18:00 ', '18:00'],
    ['23:45', '23:45'],
    ['0', '00:00'],
  ])('%j jadi %j', (raw, out) => {
    expect(normalizeClock(raw)).toBe(out)
  })

  it.each(['24:00', '7:60', 'abc', '', '12345', '7:3', '-1'])('%j ditolak', (raw) => {
    expect(normalizeClock(raw)).toBeNull()
  })
})

describe('CLOCK_OPTIONS', () => {
  it('96 pilihan tiap 15 menit', () => {
    expect(CLOCK_OPTIONS).toHaveLength(96)
    expect(CLOCK_OPTIONS[0]).toBe('00:00')
    expect(CLOCK_OPTIONS[1]).toBe('00:15')
    expect(CLOCK_OPTIONS.at(-1)).toBe('23:45')
  })
})
