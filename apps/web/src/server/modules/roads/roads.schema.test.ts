// Way point: geser (lon + lat), ganti warna, atau dua-duanya; way point baru wajib punya titik.
import { describe, expect, it } from 'vitest'
import { createNodeSchema, moveNodeSchema, updateRoadSchema } from './roads.schema'

const AT = { lon: 116.84, lat: -0.61 }

describe('moveNodeSchema', () => {
  it('geser, ganti warna, atau keduanya lolos', () => {
    expect(moveNodeSchema.safeParse(AT).success).toBe(true)
    expect(moveNodeSchema.safeParse({ color: 'chart-2' }).success).toBe(true)
    expect(moveNodeSchema.safeParse({ color: null }).success).toBe(true)
    expect(moveNodeSchema.safeParse({ ...AT, color: 'gf-waypoint' }).success).toBe(true)
  })

  it('kosong, lon tanpa lat, atau warna di luar palet ditolak', () => {
    expect(moveNodeSchema.safeParse({}).success).toBe(false)
    expect(moveNodeSchema.safeParse({ confirmRouteChange: true }).success).toBe(false)
    expect(moveNodeSchema.safeParse({ lon: AT.lon, color: 'chart-1' }).success).toBe(false)
    expect(moveNodeSchema.safeParse({ color: 'ok' }).success).toBe(false)
  })
})

describe('createNodeSchema', () => {
  it('titik wajib, warna opsional, di luar site ditolak', () => {
    expect(createNodeSchema.safeParse(AT).success).toBe(true)
    expect(createNodeSchema.safeParse({ ...AT, color: 'chart-4' }).success).toBe(true)
    expect(createNodeSchema.safeParse({ color: 'chart-4' }).success).toBe(false)
    expect(createNodeSchema.safeParse({ lon: 100, lat: -0.61 }).success).toBe(false)
  })
})

describe('updateRoadSchema: engsel', () => {
  it('garis baru boleh, konfirmasi saja tidak dihitung perubahan', () => {
    const line = [
      [116.84, -0.61],
      [116.841, -0.611],
      [116.842, -0.61],
    ]
    expect(updateRoadSchema.safeParse({ coordinates: line }).success).toBe(true)
    expect(updateRoadSchema.safeParse({ coordinates: line, confirmRouteChange: true }).success).toBe(true)
    expect(updateRoadSchema.safeParse({ confirmRouteChange: true }).success).toBe(false)
    expect(updateRoadSchema.safeParse({ coordinates: [[116.84, -0.61]] }).success).toBe(false)
  })
})
