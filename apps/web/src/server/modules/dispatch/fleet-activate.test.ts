// Aktivasi fleet: semua truk yang dicentang harus sampai ke service, isian salah ditolak (bukan jadi daftar kosong).
import { beforeEach, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const setFleet = vi.hoisted(() =>
  vi.fn(async (_id: string, _active: boolean, _actor: string, _unitIds: string[]) => ({})),
)
vi.mock('../../auth/guard', () => ({ requireAccess: async () => ({ userId: 'u' }) }))
vi.mock('./dispatch.service', () => ({ setFleet }))

const { fleetActiveController } = await import('./dispatch.controller')

const activate = (body?: string) =>
  fleetActiveController(new Request('http://x', { method: 'POST', body }), 'F1', 'activate')
const trucks = (n: number) => Array.from({ length: n }, (_, i) => `DT-${101 + i}`)

beforeEach(() => setFleet.mockClear())

it.each([12, 13, 60, 200])('%i truk sampai semua', async (n) => {
  await activate(JSON.stringify({ unitIds: trucks(n) }))
  expect(setFleet).toHaveBeenCalledWith('F1', true, 'u', trucks(n))
})

it('body kosong = aktif tanpa truk', async () => {
  await activate()
  expect(setFleet).toHaveBeenCalledWith('F1', true, 'u', [])
})

it.each([
  ['201 truk', JSON.stringify({ unitIds: trucks(201) })],
  ['id unit salah', JSON.stringify({ unitIds: ['???'] })],
  ['bukan JSON', '{'],
])('%s ditolak, fleet tidak jadi aktif', async (_name, body) => {
  await expect(activate(body)).rejects.toThrow()
  expect(setFleet).not.toHaveBeenCalled()
})
