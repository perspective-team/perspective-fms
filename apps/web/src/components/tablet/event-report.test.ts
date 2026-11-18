import { describe, expect, it } from 'vitest'
import { idleLabel, rankReasons, searchReasons, selectableReasons } from './event-report'

const r = (code: string, category: string, name: string, uses = 0, pinned = false) => ({
  code,
  category,
  name,
  uses,
  pinned,
})

describe('lembar Laporan Event', () => {
  it('disematkan paling atas, lalu paling sering dipakai, lalu kode', () => {
    const list = [
      r('S13', 'standby', 'Sholat', 2),
      r('S01', 'standby', 'Hujan', 0, true),
      r('S12', 'standby', 'Istirahat', 5),
      r('S11', 'standby', 'Demo'),
    ]
    expect(rankReasons(list).map((c) => c.code)).toEqual(['S01', 'S12', 'S13', 'S11'])
  })

  it('cuma alasan yang boleh dipilih operator (tanpa S04/S06/D01)', () => {
    const list = [
      r('S04', 'standby', 'Ganti shift'),
      r('S14', 'standby', 'Standby due to Ready'),
      r('D01', 'delay', 'Antri muat'),
      r('F02', 'delay', 'Front licin'),
    ]
    expect(selectableReasons(list).map((c) => c.code)).toEqual(['F02', 'S14'])
  })

  it('cari pakai nama, label idle, dan nama grup; semua kata harus cocok', () => {
    const list = [
      r('F02', 'delay', 'Front licin'),
      r('R02', 'delay', 'Jalan licin'),
      r('S01', 'standby', 'Hujan'),
    ]
    expect(searchReasons(list, 'licin').map((c) => c.code)).toEqual(['F02', 'R02'])
    expect(searchReasons(list, 'road licin').map((c) => c.code)).toEqual(['R02'])
    expect(searchReasons(list, 'f2').map((c) => c.code)).toEqual(['F02'])
    expect(searchReasons(list, 'HUJAN').map((c) => c.code)).toEqual(['S01'])
    expect(idleLabel('P03')).toBe('D3')
  })
})
