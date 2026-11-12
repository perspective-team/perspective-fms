import type { RouteStep } from '@fms/domain'
import { afterEach, describe, expect, it } from 'vitest'
import { setActiveLocale } from '@/lib/i18n'
import { stepAction, stepSpeech } from './guidance'

const step = (kind: RouteStep['kind'], road = 'HR-02'): RouteStep => ({
  atM: 400,
  kind,
  road,
  lon: 0,
  lat: 0,
})
const DEST = 'Area Front EX-01'

afterEach(() => setActiveLocale('id'))

describe('stepSpeech', () => {
  it('300 m lagi belok kiri', () => {
    expect(stepSpeech(step('left'), 'far', 297, DEST)).toBe('300 meter lagi belok kiri ke HR-02')
  })
  it('100 m lagi belok kanan', () => {
    expect(stepSpeech(step('right'), 'near', 96, DEST)).toBe('100 meter lagi belok kanan ke HR-02')
  })
  it('sekarang', () => {
    expect(stepSpeech(step('left'), 'now', 20, DEST)).toBe('Belok kiri sekarang')
    expect(stepSpeech(step('uturn'), 'now', 20, DEST)).toBe('Putar balik sekarang')
    expect(stepSpeech(step('straight'), 'now', 20, DEST)).toBe('Lurus terus')
  })
  it('tiba', () => {
    expect(stepSpeech(step('arrive'), 'now', 10, DEST)).toBe('Tiba di Area Front EX-01')
    expect(stepSpeech(step('arrive'), 'far', 300, DEST)).toBe('300 meter lagi tiba di Area Front EX-01')
  })
  it('tujuan tidak diketahui: pakai kode jalan', () => {
    expect(stepSpeech(step('arrive', 'HR-05'), 'now', 10, null)).toBe('Tiba di HR-05')
  })
  it('bahasa EN', () => {
    setActiveLocale('en')
    expect(stepSpeech(step('left'), 'far', 300, DEST)).toBe('In 300 meters, turn left onto HR-02')
    expect(stepSpeech(step('left'), 'now', 20, DEST)).toBe('Turn left now')
  })
})

describe('stepAction', () => {
  it('huruf pertama kapital', () => {
    expect(stepAction(step('left'), DEST)).toBe('Belok kiri ke HR-02')
    expect(stepAction(step('arrive'), DEST)).toBe('Tiba di Area Front EX-01')
  })
})
