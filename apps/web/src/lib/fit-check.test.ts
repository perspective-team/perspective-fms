import { describe, expect, it } from 'vitest'
import { fitAlertTitle, fitRisks } from './fit-check'

describe('fit check', () => {
  const fit = { slept6h: true, medication: false, problem: false, ready: true }

  it('jawaban aman: tidak ada risiko', () => {
    expect(fitRisks(fit)).toEqual([])
  })

  it('tiap pertanyaan punya arah berisiko sendiri', () => {
    expect(fitRisks({ ...fit, slept6h: false })).toEqual(['slept6h'])
    expect(fitRisks({ ...fit, medication: true })).toEqual(['medication'])
    expect(fitRisks({ ...fit, problem: true })).toEqual(['problem'])
    expect(fitRisks({ ...fit, ready: false })).toEqual(['ready'])
    expect(fitRisks({ slept6h: false, medication: true, problem: true, ready: false })).toEqual([
      'slept6h',
      'medication',
      'problem',
      'ready',
    ])
  })

  it('judul alert menyebut unit dan risikonya', () => {
    expect(fitAlertTitle('DT-103', ['slept6h'])).toBe('DT-103: operator belum fit (tidur kurang dari 6 jam)')
    expect(fitAlertTitle('DT-103', ['medication', 'ready'])).toBe(
      'DT-103: operator belum fit (sedang minum obat, belum siap bekerja)',
    )
  })
})
