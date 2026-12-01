import { describe, expect, it } from 'vitest'
import {
  classifyBreakdown,
  cyclePhases,
  H,
  layoutShift,
  MIN,
  refuelSource,
  SHIFT_MS,
  splitPayload,
  spreadTrips,
  standbyCode,
} from './import-map'

describe('standbyCode', () => {
  it('memetakan alasan HM ke delay_code, kosong = null', () => {
    expect(standbyCode('TIDAK ADA PEKERJAAN')).toBe('S06')
    expect(standbyCode('workshop')).toBe('S14')
    expect(standbyCode('COMPLETED COMPONENT')).toBe('S14')
    expect(standbyCode('UNIT SPARE')).toBe('S06')
    expect(standbyCode('LAIN')).toBe('S06')
    expect(standbyCode(null)).toBeNull()
    expect(standbyCode('  ')).toBeNull()
  })
})

describe('classifyBreakdown', () => {
  it('kata kunci paling awal menang', () => {
    expect(classifyBreakdown('TYRE POS 6 LOW PRESURE')).toEqual({ kind: 'breakdown', category: 'B01' })
    expect(classifyBreakdown('LOW POWER ENGINE, DROP BOX NOISE')).toEqual({
      kind: 'breakdown',
      category: 'B02',
    })
    expect(classifyBreakdown('PUMP EMERGENCY STEERING CRACK\nPROPELLER DAMAGE')).toEqual({
      kind: 'breakdown',
      category: 'B03',
    })
    expect(classifyBreakdown('PARKING BREAK LOSS')).toEqual({ kind: 'breakdown', category: 'B06' })
    expect(classifyBreakdown('WORKLAMP RH OFF')).toEqual({ kind: 'breakdown', category: 'B04' })
  })
  it('servis terjadwal = maintenance, baris DONE diabaikan kalau ada baris terbuka', () => {
    expect(classifyBreakdown('SCHEDULE PS 250 H')).toEqual({ kind: 'maintenance' })
    expect(classifyBreakdown('SCHEDULE PS 250 H (DONE)\nREMOVE TYRE POS 4 & 6')).toEqual({
      kind: 'breakdown',
      category: 'B01',
    })
    expect(classifyBreakdown('SCHEDULE PS 250 H (DONE)')).toEqual({ kind: 'maintenance' })
  })
  it('kecelakaan selalu menang, tanpa teks = lainnya', () => {
    expect(classifyBreakdown('TYRE DAMAGE KARENA TABRAKAN')).toEqual({ kind: 'breakdown', category: 'B08' })
    expect(classifyBreakdown(null)).toEqual({ kind: 'breakdown', category: 'B09' })
    expect(classifyBreakdown('AC NOT COLD')).toEqual({ kind: 'breakdown', category: 'B09' })
  })
})

const total = (segs: { start: number; end: number }[]) => segs.reduce((a, s) => a + s.end - s.start, 0)
const sum = (segs: { status: string; start: number; end: number }[], st: string) =>
  total(segs.filter((s) => s.status === st))

describe('layoutShift', () => {
  const base = { start: 0, standbyCode: null, ishomaOffsetMs: 5.5 * H, midFrac: 0.5 }
  it('WH 11 + standby 1: ganti shift 30 menit, ISHOMA di jamnya, tanpa celah', () => {
    const s = layoutShift({ ...base, whH: 11, bdH: 0, sbH: 1, bdAt: 'mid' })
    expect(s.map((x) => [x.status, x.reason])).toEqual([
      ['standby', 'S04'],
      ['operating', null],
      ['standby', 'S03'],
      ['operating', null],
    ])
    expect(s[0]?.end).toBe(30 * MIN)
    expect(s[2]?.start).toBe(5.5 * H)
    expect(total(s)).toBe(SHIFT_MS)
    for (let i = 1; i < s.length; i++) expect(s[i]?.start).toBe(s[i - 1]?.end)
  })
  it('breakdown satu blok di awal/akhir sesuai shift tetangga', () => {
    const start = layoutShift({ ...base, whH: 4, bdH: 8, sbH: 0, bdAt: 'start' })
    expect(start[0]).toMatchObject({ status: 'breakdown', start: 0, end: 8 * H })
    const end = layoutShift({ ...base, whH: 4, bdH: 7, sbH: 1, bdAt: 'end' })
    expect(end.at(-1)).toMatchObject({ status: 'breakdown', end: SHIFT_MS })
    expect(end.filter((x) => x.status === 'breakdown')).toHaveLength(1)
    const mid = layoutShift({ ...base, whH: 10, bdH: 1, sbH: 1, bdAt: 'mid' })
    expect(mid.filter((x) => x.status === 'breakdown')).toHaveLength(1)
    expect(sum(mid, 'breakdown')).toBe(H)
    expect(sum(mid, 'operating')).toBe(10 * H)
  })
  it('alasan standby dipakai untuk sisa standby, tanpa ISHOMA; total > 12 jam diskalakan', () => {
    const s = layoutShift({ ...base, standbyCode: 'S06', whH: 1, bdH: 0, sbH: 11, bdAt: 'mid' })
    expect(s.some((x) => x.reason === 'S03')).toBe(false)
    expect(sum(s, 'standby')).toBe(11 * H)
    const over = layoutShift({ ...base, whH: 12, bdH: 0, sbH: 1, bdAt: 'mid' })
    expect(total(over)).toBe(SHIFT_MS)
    const short = layoutShift({ ...base, whH: 10, bdH: 0, sbH: 1, bdAt: 'mid' })
    expect(total(short)).toBe(11 * H)
  })
})

describe('spreadTrips', () => {
  it('slot sebanding panjang blok, tidak melewati jeda, jumlah tepat', () => {
    const slots = spreadTrips(
      [
        [0, 5 * H],
        [6 * H, 11 * H],
      ],
      9,
    )
    expect(slots).toHaveLength(9)
    expect(slots.filter(([s]) => s < 5 * H)).toHaveLength(5)
    for (const [s, e] of slots) expect(e <= 5 * H || s >= 6 * H).toBe(true)
    expect(spreadTrips([[0, H]], 0)).toEqual([])
    expect(spreadTrips([], 3)).toEqual([])
  })
})

describe('cyclePhases', () => {
  const nominal = { load: 3 * MIN, haul: 15 * MIN, dump: MIN, ret: 12 * MIN }
  const one = () => 1
  const tot = (p: ReturnType<typeof cyclePhases>) =>
    p.queueLoad + p.load + p.haul + p.queueDump + p.dump + p.ret
  it('slot panjang: sisa jadi antri dan perjalanan lebih lambat, total = slot', () => {
    const p = cyclePhases(50 * MIN, nominal, 120 * MIN, one)
    expect(tot(p)).toBeCloseTo(50 * MIN)
    expect(p.queueLoad).toBeCloseTo(19 * MIN * 0.4)
  })
  it('slot pendek: semua fase diskalakan, tanpa antri; dibatasi maks', () => {
    const p = cyclePhases(20 * MIN, nominal, 120 * MIN, one)
    expect(tot(p)).toBeCloseTo(20 * MIN)
    expect(p.queueLoad).toBe(0)
    expect(tot(cyclePhases(300 * MIN, nominal, 120 * MIN, one))).toBeCloseTo(120 * MIN)
  })
})

describe('splitPayload & refuelSource', () => {
  it('jumlah bagian tepat sama dengan total 2 desimal', () => {
    const p = splitPayload(77.014, 5)
    expect(p).toHaveLength(5)
    expect(Math.round(p.reduce((a, b) => a + b, 0) * 100)).toBe(7701)
    expect(splitPayload(162.5, 5)).toEqual([32.5, 32.5, 32.5, 32.5, 32.5])
  })
  it('lokasi tetap = FS, lapangan = FT', () => {
    expect(refuelSource('FUEL STATION')).toBe('FS')
    expect(refuelSource('WS TOFU')).toBe('FS')
    expect(refuelSource('JL 21')).toBe('FT')
    expect(refuelSource(null)).toBe('FT')
  })
})
