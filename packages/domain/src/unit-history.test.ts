import { describe, expect, it } from 'vitest'
import { compactSpans, timelineByDay } from './unit-history'

const M = 60_000
const sp = (status: string, fromMin: number, toMin: number) => ({ status, from: fromMin * M, to: toMin * M })

describe('compactSpans', () => {
  it('menyerap delay antrean pendek ke operasi dan menggabung yang sama status', () => {
    const r = compactSpans([sp('operating', 0, 30), sp('delay', 30, 31), sp('operating', 31, 60)], 5 * M)
    expect(r).toEqual([sp('operating', 0, 60)])
  })

  it('rentang panjang tetap terpisah', () => {
    const r = compactSpans([sp('operating', 0, 30), sp('standby', 30, 90), sp('operating', 90, 120)], 5 * M)
    expect(r).toEqual([sp('operating', 0, 30), sp('standby', 30, 90), sp('operating', 90, 120)])
  })

  it('rentang pendek di awal ikut rentang panjang berikutnya', () => {
    expect(compactSpans([sp('delay', 0, 2), sp('operating', 2, 60)], 5 * M)).toEqual([sp('operating', 0, 60)])
  })

  it('celah tanpa data tidak ditutup', () => {
    const r = compactSpans([sp('operating', 0, 30), sp('operating', 40, 60)], 5 * M)
    expect(r).toEqual([sp('operating', 0, 30), sp('operating', 40, 60)])
  })

  it('rentang kosong dibuang', () => {
    expect(compactSpans([sp('operating', 5, 5)], M)).toEqual([])
  })
})

describe('timelineByDay', () => {
  it('memotong rentang yang melewati tengah malam ke dua hari', () => {
    const day = 24 * 60
    const r = timelineByDay([sp('standby', day - 60, day + 60)], [0, day * M], 5 * M)
    expect(r).toEqual([[sp('standby', day - 60, day)], [sp('standby', day, day + 60)]])
  })

  it('hari tanpa data jadi array kosong', () => {
    expect(timelineByDay([], [0], M)).toEqual([[]])
  })
})
