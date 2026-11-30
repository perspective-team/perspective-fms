import { describe, expect, it } from 'vitest'
import { p2hAction, p2hAnswerGaps, p2hFindings } from './p2h'

const REV003 = {
  AA: { action: 'stop', label: 'Stop operasi' },
  A: { action: 'fix_24h', label: '1 x 24 jam' },
} as const
const FORM2017 = {
  A: { action: 'stop', label: 'Stop operasi' },
  B: { action: 'fix_shift', label: '1 shift' },
  C: { action: 'fix_weekly', label: 'Mingguan' },
} as const

const items = [
  { key: 'rem', dangerCode: 'AA' },
  { key: 'ac', dangerCode: 'A' },
  { key: 'lampu', dangerCode: 'B' },
]

describe('p2hFindings', () => {
  it('rev 003: AA rusak = stop, A rusak = peringatan', () => {
    expect(p2hFindings(items, { rem: false, ac: false, lampu: true }, REV003)).toEqual({
      stop: ['rem'],
      warn: ['ac'],
    })
  })

  it('form 2017: A berarti stop, B dan C peringatan', () => {
    expect(p2hFindings(items, { rem: true, ac: false, lampu: false }, FORM2017)).toEqual({
      stop: ['ac'],
      warn: ['lampu'],
    })
  })

  it('semua aman: kosong; kode tidak dikenal dianggap stop', () => {
    expect(p2hFindings(items, { rem: true, ac: true, lampu: true }, REV003)).toEqual({ stop: [], warn: [] })
    expect(p2hAction(REV003, 'B')).toBe('stop')
    expect(p2hFindings(items, { lampu: false }, REV003).stop).toEqual(['lampu'])
  })
})

describe('p2hAnswerGaps', () => {
  it('poin kurang dan kunci asing dilaporkan', () => {
    expect(p2hAnswerGaps(['rem', 'ac'], { rem: true, x: false })).toEqual({ missing: ['ac'], unknown: ['x'] })
    expect(p2hAnswerGaps(['rem'], { rem: false })).toEqual({ missing: [], unknown: [] })
    expect(p2hAnswerGaps([], {})).toEqual({ missing: [], unknown: [] })
  })
})
