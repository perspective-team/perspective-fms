import type { UnitLite } from '@fms/shared'
import { describe, expect, it } from 'vitest'
import { createTabletUnits } from './tablet-units'

const u = (id: string, lon: number, lat: number) => ({ id, lon, lat }) as UnitLite
// 0,001 derajat lintang sekitar 111 m
const list = [u('DT-101', 116.85, -0.62), u('DT-102', 116.85, -0.623), u('DT-103', 116.85, -0.63)]
const ids = (x: UnitLite[] | null) => x?.map((v) => v.id) ?? null

describe('createTabletUnits (#26)', () => {
  it('event pertama dan tiap 5 event: semua perubahan yang tertampung', () => {
    const pick = createTabletUnits('DT-101')
    expect(ids(pick(list))).toEqual(['DT-101', 'DT-102', 'DT-103'])
  })

  it('di antaranya: unit sendiri + unit dalam 500 m saja, unit jauh ditahan lalu ikut di event ke-5', () => {
    const pick = createTabletUnits('DT-101')
    pick(list)
    expect(ids(pick(list))).toEqual(['DT-101', 'DT-102'])
    // event berikutnya cuma berisi perubahan unit dekat; DT-103 (jauh) masih tertahan dari event sebelumnya
    expect(ids(pick([list[1] as UnitLite]))).toEqual(['DT-102'])
    pick([])
    pick([])
    expect(ids(pick([]))).toEqual(['DT-103'])
  })

  it('perubahan unit jauh tidak hilang walau tidak ada di event ke-5', () => {
    const pick = createTabletUnits('DT-101')
    pick([list[0] as UnitLite])
    pick([u('DT-103', 116.85, -0.631)])
    for (let i = 0; i < 3; i++) pick([])
    expect(pick([])?.[0]?.lat).toBe(-0.631)
  })

  it('unit sendiri belum punya posisi: unit lain cuma dikirim di event ke-5', () => {
    const pick = createTabletUnits('DT-999')
    pick([])
    expect(pick(list)).toBeNull()
  })

  it('unit sendiri diam (tidak ada di event): posisi dari snapshot, unit dekat tetap tiap detik', () => {
    const pick = createTabletUnits('DT-101', list[0])
    pick([])
    expect(ids(pick([list[1] as UnitLite, list[2] as UnitLite]))).toEqual(['DT-102'])
  })
})
