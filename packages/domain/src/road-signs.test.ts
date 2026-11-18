import { describe, expect, it } from 'vitest'
import { type SpeedSign, signLimit, signsBySegment } from './road-signs'

const s = (id: string, offsetM: number, direction: SpeedSign['direction'], kmh: number): SpeedSign => ({
  id,
  segmentId: 'E05',
  offsetM,
  direction,
  kmh,
})
const all = [
  s('A', 100, 'forward', 20),
  s('B', 300, 'forward', 40),
  s('C', 200, 'reverse', 15),
  s('D', 50, 'both', 25),
]

describe('signLimit', () => {
  it('arah maju: rambu terakhir yang sudah dilewati', () => {
    expect(signLimit(all, 'E05', 99, 'forward')?.id).toBe('D')
    expect(signLimit(all, 'E05', 150, 'forward')?.id).toBe('A')
    expect(signLimit(all, 'E05', 350, 'forward')?.id).toBe('B')
    expect(signLimit(all, 'E05', 40, 'forward')).toBeNull()
  })

  it('arah balik: rambu terdekat di belakang (offset lebih besar)', () => {
    expect(signLimit(all, 'E05', 250, 'reverse')).toBeNull()
    expect(signLimit(all, 'E05', 180, 'reverse')?.id).toBe('C')
    expect(signLimit(all, 'E05', 10, 'reverse')?.id).toBe('D')
  })

  it('rambu searah tidak berlaku untuk arah balik', () => {
    expect(signLimit([s('A', 100, 'forward', 20)], 'E05', 150, 'reverse')).toBeNull()
  })

  it('ruas lain tidak kena', () => {
    expect(signLimit(all, 'E06', 150, 'forward')).toBeNull()
  })

  it('signsBySegment mengelompokkan per ruas', () => {
    const m = signsBySegment([...all, { ...s('X', 1, 'both', 30), segmentId: 'E01' }])
    expect(m.get('E05')?.length).toBe(4)
    expect(m.get('E01')?.length).toBe(1)
  })
})
