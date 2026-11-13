import type { ManeuverCall, RouteStep } from '@fms/domain'
import { afterEach, describe, expect, it } from 'vitest'
import { setActiveLocale } from '@/lib/i18n'
import { callSpeech, nextStepOf, offRouteSpeech, stepAction } from './guidance'

const step = (kind: RouteStep['kind'], road = 'HR-02', atM = 400, from = 'HR-01'): RouteStep => ({
  atM,
  kind,
  road,
  from,
  lon: 0,
  lat: 0,
})
const DEST = 'Area Front EX-01'
const call = (stage: ManeuverCall['stage'], distM: number, chain: number | null = null): ManeuverCall => ({
  index: 0,
  stage,
  distM,
  chain,
})
const say = (s: RouteStep, stage: ManeuverCall['stage'], distM: number, dest: string | null = DEST) =>
  callSpeech([s], call(stage, distM), dest)

afterEach(() => setActiveLocale('id'))

describe('callSpeech', () => {
  it('dalam 300 m / 100 m, jarak dibulatkan 50 m', () => {
    expect(say(step('right'), 'far', 297)).toBe('Dalam 300 meter belok kanan ke HR-02')
    expect(say(step('right'), 'near', 96)).toBe('Dalam 100 meter belok kanan ke HR-02')
    expect(say(step('left'), 'far', 236)).toBe('Dalam 250 meter belok kiri ke HR-02')
  })
  it('sekarang dengan nama jalan', () => {
    expect(say(step('right'), 'now', 20)).toBe('Belok kanan sekarang ke HR-02')
    expect(say(step('left'), 'now', 20)).toBe('Belok kiri sekarang ke HR-02')
    expect(say(step('uturn'), 'now', 20)).toBe('Putar balik sekarang')
    expect(say(step('straight', 'HR-03'), 'now', 20)).toBe('Lurus terus ke HR-03')
  })
  it('tiba', () => {
    expect(say(step('arrive'), 'now', 10)).toBe('Tiba di Area Front EX-01')
    expect(say(step('arrive'), 'far', 300)).toBe('Dalam 300 meter tiba di Area Front EX-01')
  })
  it('tujuan tidak diketahui: pakai kode jalan', () => {
    expect(say(step('arrive', 'HR-05'), 'now', 10, null)).toBe('Tiba di HR-05')
  })
  it('lurus terus sesudah belok, dibulatkan 50 m', () => {
    expect(say(step('left'), 'straight', 212)).toBe('Lurus terus 200 meter')
  })
  it('manuver rapat digabung satu kalimat', () => {
    const steps = [step('right'), step('left', 'HR-04', 460)]
    expect(callSpeech(steps, call('now', 20, 1), DEST)).toBe('Belok kanan sekarang ke HR-02, lalu belok kiri')
    expect(callSpeech(steps, call('far', 300, 1), DEST)).toBe(
      'Dalam 300 meter belok kanan ke HR-02, lalu belok kiri',
    )
  })
  it('bahasa EN', () => {
    setActiveLocale('en')
    expect(say(step('right'), 'far', 300)).toBe('In 300 meters, turn right onto HR-02')
    expect(say(step('left'), 'now', 20)).toBe('Turn left now onto HR-02')
    expect(say(step('left'), 'straight', 200)).toBe('Continue straight for 200 meters')
    const steps = [step('right'), step('left', 'HR-04', 460)]
    expect(callSpeech(steps, call('now', 20, 1), DEST)).toBe('Turn right now onto HR-02, then turn left')
  })
})

describe('cabang: ambil kiri / kanan', () => {
  it('ke jalan lain atau tetap di jalan yang sama', () => {
    expect(stepAction(step('keep_left'), DEST)).toBe('Ambil kiri ke HR-02')
    expect(stepAction(step('keep_right', 'HR-01'), DEST)).toBe('Ambil kanan, tetap di HR-01')
    expect(say(step('keep_left'), 'far', 300)).toBe('Dalam 300 meter ambil kiri ke HR-02')
    expect(say(step('keep_left'), 'now', 20)).toBe('Ambil kiri sekarang ke HR-02')
    expect(say(step('keep_right', 'HR-01'), 'now', 20)).toBe('Ambil kanan sekarang, tetap di HR-01')
    const steps = [step('right'), step('keep_left', 'HR-04', 460)]
    expect(callSpeech(steps, call('now', 20, 1), DEST)).toBe('Belok kanan sekarang ke HR-02, lalu ambil kiri')
  })
  it('bahasa EN', () => {
    setActiveLocale('en')
    expect(stepAction(step('keep_right', 'HR-01'), DEST)).toBe('Keep right to stay on HR-01')
    expect(say(step('keep_left'), 'far', 300)).toBe('In 300 meters, keep left onto HR-02')
  })
})

describe('offRouteSpeech', () => {
  it('sebut jalan rute terdekat kalau diketahui', () => {
    expect(offRouteSpeech('HR-02')).toBe('Keluar dari rute. Kembali ke HR-02')
    expect(offRouteSpeech(null)).toBe('Keluar dari rute. Kembali ke rute')
    setActiveLocale('en')
    expect(offRouteSpeech('HR-02')).toBe('Off route. Return to HR-02')
  })
})

describe('nextStepOf', () => {
  it('jarak antar langkah + aksi dan arah langkah berikutnya', () => {
    const steps = [step('right'), step('keep_left', 'HR-04', 450), step('arrive', 'HR-04', 900)]
    expect(nextStepOf(steps, 0, DEST)).toEqual({ kind: 'keep_left', line: 'Lalu lurus 50 m, ambil kiri' })
    expect(nextStepOf(steps, 1, DEST)).toEqual({
      kind: 'arrive',
      line: 'Lalu lurus 450 m, tiba di Area Front EX-01',
    })
    expect(nextStepOf(steps, 2, DEST)).toBeNull()
    setActiveLocale('en')
    expect(nextStepOf(steps, 0, DEST)?.line).toBe('Then 50 m straight, keep left')
  })
})

describe('stepAction', () => {
  it('huruf pertama kapital', () => {
    expect(stepAction(step('left'), DEST)).toBe('Belok kiri ke HR-02')
    expect(stepAction(step('arrive'), DEST)).toBe('Tiba di Area Front EX-01')
  })
})
