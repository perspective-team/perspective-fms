import { describe, expect, it } from 'vitest'
import { type PitArea, pitAt } from './pit'

const square = (x: number, y: number): PitArea['geometry'] => ({
  type: 'Polygon',
  coordinates: [
    [
      [x, y],
      [x + 1, y],
      [x + 1, y + 1],
      [x, y + 1],
      [x, y],
    ],
  ],
})

describe('pitAt', () => {
  const pits: PitArea[] = [
    { name: 'Pit Utara', geometry: square(0, 0) },
    { name: 'Pit Selatan', geometry: square(5, 5) },
  ]

  it('nama pit yang memuat titik', () => {
    expect(pitAt(0.5, 0.5, pits)).toBe('Pit Utara')
    expect(pitAt(5.2, 5.9, pits)).toBe('Pit Selatan')
  })

  it('di luar pit: null', () => {
    expect(pitAt(3, 3, pits)).toBeNull()
  })
})
