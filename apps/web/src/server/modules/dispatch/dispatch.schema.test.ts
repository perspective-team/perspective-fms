import { describe, expect, it } from 'vitest'
import { broadcastSchema, conversationIdSchema } from '../chat/chat.schema'
import { fleetIdSchema } from './dispatch.schema'

describe('kode fleet F{n}', () => {
  it('fleetIdSchema menerima 1 sampai 3 digit', () => {
    for (const ok of ['F6', 'F12', 'F123']) expect(fleetIdSchema.safeParse(ok).success).toBe(true)
    for (const bad of ['F', 'F1234', 'G1']) expect(fleetIdSchema.safeParse(bad).success).toBe(false)
  })

  it('percakapan dan broadcast fleet dua digit', () => {
    expect(conversationIdSchema.safeParse('broadcast:F12').success).toBe(true)
    expect(broadcastSchema.safeParse({ body: 'Halo', target: 'F12' }).success).toBe(true)
    expect(broadcastSchema.safeParse({ body: 'Halo', target: 'F1234' }).success).toBe(false)
  })
})
