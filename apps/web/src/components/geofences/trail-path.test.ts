import type { FeatureCollection } from 'geojson'
import { describe, expect, it } from 'vitest'
import { indexTrail, pathLengthM, trafficLevel, trailPath } from './trail-path'

const seg = (a: [number, number], b: [number, number], n: number) => ({
  type: 'Feature' as const,
  geometry: { type: 'LineString' as const, coordinates: [a, b] },
  properties: { n },
})

// 0-1-2 ramai (10, 12, 8), 2-3 sepi (1), 1-4 cabang ramai (9)
const fc: FeatureCollection = {
  type: 'FeatureCollection',
  features: [
    seg([0, 0], [0.0001, 0], 10),
    seg([0.0001, 0], [0.0002, 0], 12),
    seg([0.0002, 0], [0.0003, 0], 8),
    seg([0.0003, 0], [0.0004, 0], 1),
    seg([0.0001, 0], [0.0001, 0.0001], 9),
  ],
}

describe('trailPath', () => {
  const ix = indexTrail(fc)

  it('menelusuri ruas tersambung yang ramainya mirip, berhenti di ruas sepi', () => {
    expect(trailPath(ix, 0).sort()).toEqual([0, 1, 2, 4])
  })

  it('patuh batas jumlah ruas', () => {
    expect(trailPath(ix, 0, 2)).toHaveLength(2)
  })

  it('ruas tidak ada: kosong', () => {
    expect(trailPath(ix, 99)).toEqual([])
  })

  it('panjang jalur dalam meter dan tingkat keramaian', () => {
    expect(Math.round(pathLengthM(ix, [0, 1]))).toBe(22)
    expect(ix.maxN).toBe(12)
    expect(trafficLevel(12, 12)).toBe('busy')
    expect(trafficLevel(1, 12)).toBe('quiet')
    expect(trafficLevel(3, 1)).toBe('quiet')
  })
})
