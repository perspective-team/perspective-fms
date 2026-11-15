// Tes integrasi: kirim ulang pesan dengan client id yang sama tidak menggandakan pesan (DB lokal, withRollback).
import { dbReady, withRollback } from '@fms/db/test-db'
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const { insertMessage } = await import('./chat.repository')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

const msg = (clientId: string | null) => ({
  conversationId: 'broadcast:all',
  senderKind: 'dispatcher' as const,
  senderUserId: null,
  senderUnitId: null,
  operatorId: null,
  body: 'Hujan, kurangi kecepatan',
  quickCode: null,
  at: new Date('2026-11-08T01:00:00Z'),
  clientId,
})

describe.skipIf(skip)('insertMessage', () => {
  it('client id sama = pesan yang sama, created false; tanpa client id selalu baru', async () => {
    await withRollback(async (sql) => {
      const a = await insertMessage(sql, msg('abcdef0123456789'))
      const b = await insertMessage(sql, msg('abcdef0123456789'))
      expect(a.created).toBe(true)
      expect(b).toEqual({ message: a.message, created: false })
      const c = await insertMessage(sql, msg(null))
      const d = await insertMessage(sql, msg(null))
      expect(c.created && d.created).toBe(true)
      expect(c.message.id).not.toBe(d.message.id)
    })
  })
})
