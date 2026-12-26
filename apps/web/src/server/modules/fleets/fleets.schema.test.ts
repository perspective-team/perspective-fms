import { describe, expect, it } from 'vitest'
import { updateFleetSchema } from './fleets.schema'

describe('updateFleetSchema', () => {
  it('kolom yang tidak dikirim tetap kosong, bukan nilai bawaan (truk tidak boleh lepas saat cuma ganti nama)', () => {
    expect(updateFleetSchema.parse({ name: 'Fleet baru' })).toEqual({
      name: 'Fleet baru',
      confirmRouteChange: false,
    })
  })
})
