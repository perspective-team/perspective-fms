import { beforeEach, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('../../auth/guard', () => ({ requireAccess: async () => ({ userId: 'dispatcher' }) }))
const messages = vi.fn(async (id: string) => [id])
const sendFromDispatcher = vi.fn()
const read = vi.fn()
vi.mock('./chat.service', () => ({ messages, sendFromDispatcher, read }))

const { messagesController, readController, sendController } = await import('./chat.controller')

beforeEach(() => messages.mockClear())

it('id percakapan dari Next sudah di-decode', async () => {
  expect(await (await messagesController('unit:DT-101')).json()).toEqual({ data: ['unit:DT-101'] })
})

it.each(['unit:DT-101%', 'unit%3ADT-101'])(
  'id %s: ditolak sebagai isian salah, bukan error server',
  async (id) => {
    const send = new Request('http://x', { method: 'POST', body: JSON.stringify({ body: 'halo' }) })
    for (const call of [messagesController(id), readController(id), sendController(send, id)])
      await expect(call).rejects.toMatchObject({ name: 'ZodError' })
    for (const fn of [messages, read, sendFromDispatcher]) expect(fn).not.toHaveBeenCalled()
  },
)
