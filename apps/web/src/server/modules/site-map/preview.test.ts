import { expect, it } from 'vitest'
import { buildPreview } from './preview'

const square = (w: number, s: number, size: number) => [
  [
    [
      [w, s],
      [w + size, s],
      [w + size, s + size],
      [w, s + size],
      [w, s],
    ],
  ],
]

it('utara di atas, isi pas 1000 satuan, gambar peta menempel di koordinat yang sama', () => {
  const r = buildPreview({
    image: [-1, -1, 3, 2],
    roads: [
      {
        geometry: {
          coordinates: [
            [0, 0],
            [0.0001, 0],
            [2, 1],
          ],
        },
      },
    ],
    areas: [
      { type: 'loading', geometry: { coordinates: square(0, 0, 0.1) } },
      { type: 'restricted', geometry: { coordinates: square(50, 50, 1) } },
    ],
  })
  expect(r.viewBox).toEqual([-80, -80, 1160, 660])
  expect(r.roads).toBe('M0 500L1000 0')
  expect(r.image).toEqual([-500, -500, 2000, 1500])
  // titik unit memakai rumus yang sama dengan jalan
  const [west, north, kx, ky] = r.project
  expect([(2 - west) * kx, (north - 0) * ky].map(Math.round)).toEqual([1000, 500])
  expect(r.areas).toEqual([
    { kind: 'loading', shape: 'M0 500L50 500L50 450L0 450L0 500Z', dots: 'M25 475h0' },
  ])
})

it('site tanpa jalan dan area: tidak ada peta', () => {
  expect(buildPreview({ image: [0, 0, 1, 1], roads: [], areas: [] }).viewBox).toBeNull()
})
