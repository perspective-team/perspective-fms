import type { UnitLite } from '@fms/shared'
import { describe, expect, it } from 'vitest'
import { tabletUnits } from './tablet-units'

const u = (id: string, lon: number, lat: number) => ({ id, lon, lat }) as UnitLite
// 0,001 derajat lintang sekitar 111 m
const list = [u('DT-101', 116.85, -0.62), u('DT-102', 116.85, -0.623), u('DT-103', 116.85, -0.63)]

describe('tabletUnits (#26)', () => {
  it('tiap 5 event: semua unit (objek sama, dikirim apa adanya)', () => {
    expect(tabletUnits(list, 'DT-101', 0)).toBe(list)
    expect(tabletUnits(list, 'DT-101', 5)).toBe(list)
  })

  it('di antaranya: unit sendiri + unit dalam 500 m saja', () => {
    expect(tabletUnits(list, 'DT-101', 1)?.map((x) => x.id)).toEqual(['DT-101', 'DT-102'])
  })

  it('unit sendiri belum punya posisi: tidak ada yang dikirim', () => {
    expect(tabletUnits(list, 'DT-999', 3)).toBeNull()
  })
})
