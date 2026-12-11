// Request material: cuma processor, dan materialnya wajib (ritasenya masuk produksi normal).
import { describe, expect, it } from 'vitest'
import { createGeofenceSchema } from './geofences.schema'

const GEOMETRY = {
  type: 'Polygon' as const,
  coordinates: [
    [
      [116.84, -0.61],
      [116.841, -0.61],
      [116.841, -0.611],
      [116.84, -0.611],
      [116.84, -0.61],
    ],
  ],
}

const body = (over: Record<string, unknown>) => ({
  name: 'Area darurat KM 3',
  geometry: GEOMETRY,
  ...over,
})

describe('createGeofenceSchema: request material', () => {
  it('processor urgent dengan material: lolos', () => {
    const r = createGeofenceSchema.safeParse(body({ type: 'dumping', urgent: true, materialCode: 'OB' }))
    expect(r.success).toBe(true)
  })

  it('processor urgent tanpa material: ditolak di materialCode', () => {
    const r = createGeofenceSchema.safeParse(body({ type: 'dumping', urgent: true }))
    expect(r.success).toBe(false)
    expect(r.error?.issues.some((i) => i.path[0] === 'materialCode')).toBe(true)
  })

  it('area front tidak boleh urgent', () => {
    const r = createGeofenceSchema.safeParse(body({ type: 'loading', urgent: true, materialCode: 'OB' }))
    expect(r.success).toBe(false)
    expect(r.error?.issues.some((i) => i.path[0] === 'urgent')).toBe(true)
  })

  it('processor biasa tanpa material tetap lolos, dan urgent bawaannya false', () => {
    const r = createGeofenceSchema.safeParse(body({ type: 'dumping' }))
    expect(r.success).toBe(true)
    expect(r.data?.urgent).toBe(false)
  })

  it('target cuma untuk request material, satuan rit atau volume, nilai positif', () => {
    const urgent = { type: 'dumping', urgent: true, materialCode: 'OB' }
    expect(
      createGeofenceSchema.safeParse(body({ ...urgent, urgentTarget: { unit: 'rit', value: 40 } })).success,
    ).toBe(true)
    expect(
      createGeofenceSchema.safeParse(body({ ...urgent, urgentTarget: { unit: 'volume', value: 1200 } }))
        .success,
    ).toBe(true)
    expect(
      createGeofenceSchema.safeParse(body({ ...urgent, urgentTarget: { unit: 'ton', value: 10 } })).success,
    ).toBe(false)
    expect(
      createGeofenceSchema.safeParse(body({ ...urgent, urgentTarget: { unit: 'rit', value: 0 } })).success,
    ).toBe(false)
    const r = createGeofenceSchema.safeParse(
      body({ type: 'dumping', urgentTarget: { unit: 'rit', value: 5 } }),
    )
    expect(r.success).toBe(false)
    expect(r.error?.issues.some((i) => i.path[0] === 'urgentTarget')).toBe(true)
  })
})
