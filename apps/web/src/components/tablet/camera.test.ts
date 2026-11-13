import { describe, expect, it } from 'vitest'
import { easeBearing, followTarget } from './camera'

describe('followTarget', () => {
  it('goyangan di bawah 8 derajat diabaikan', () => {
    expect(followTarget(90, 96, 30)).toBe(90)
    expect(followTarget(90, 84, 30)).toBe(90)
  })
  it('belok sungguhan diikuti, juga lewat utara', () => {
    expect(followTarget(90, 120, 30)).toBe(120)
    expect(followTarget(355, 10, 30)).toBe(10)
  })
  it('unit diam/merayap: arah ditahan', () => {
    expect(followTarget(90, 200, 2)).toBe(90)
  })
})

describe('easeBearing', () => {
  it('sama hasilnya di 20 fps dan 60 fps', () => {
    let a = 0
    let b = 0
    for (let i = 0; i < 20; i++) a = easeBearing(a, 90, 50)
    for (let i = 0; i < 60; i++) b = easeBearing(b, 90, 1000 / 60)
    expect(a).toBeCloseTo(b, 6)
    expect(a).toBeGreaterThan(80)
  })
  it('ambil jalan terpendek lewat utara', () => {
    const r = easeBearing(350, 10, 100)
    expect(r > 350 || r < 10).toBe(true)
  })
})
