// Stream yang sudah terbuka ikut putus saat aksesnya dicabut. Pintu akunnya yang asli, isi core dan hub di-mock.
import type { SiteRow } from '@fms/db'
import { accessMapFromSeed, type UiEvent } from '@fms/shared'
import { masterFiles } from '@fms/shared/master'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { SSE_RECHECK_MS } from '@/server/auth/session'
import { passwordStamp } from '@/server/sites'

vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-fms-site': 'mbma' }),
  cookies: async () => ({ get: () => ({ value: 'segel' }) }),
}))
const cookie = { userId: 'u1', pw: '' }
let expiresAt = Number.POSITIVE_INFINITY
vi.mock('iron-session', () => ({
  getIronSession: async () => cookie,
  // sama dengan yang asli: segel kedaluwarsa dibuka jadi objek kosong (dites dengan segel asli di tiles.test.ts)
  unsealData: async () => (Date.now() < expiresAt ? cookie : {}),
}))
vi.mock('@/server/env', () => ({ env: () => ({ SESSION_SECRET: 'x'.repeat(32), COOKIE_SECURE: false }) }))
const warn = vi.hoisted(() => vi.fn())
vi.mock('@/server/logger', () => ({ logger: { warn, error: vi.fn(), info: vi.fn() } }))
vi.mock('@/server/core-db', () => ({ core: () => null }))
vi.mock('@/server/shift-schedule', () => ({ syncShiftSchedule: async () => {} }))
vi.mock('@/server/auth/access', () => ({
  getRoleAccess: async () => accessMapFromSeed(masterFiles.users().role_access),
}))
vi.mock('@/server/modules/units/live.service', async () => ({
  filterForRole: (await import('@/lib/live/filter')).filterForRole,
  initialSnapshot: async () => ({ units: [], kpi: null, clock: null }),
}))
const listeners = new Set<(ev: UiEvent, raw: string, unitId: string | null) => void>()
vi.mock('@/server/realtime/hub', () => ({
  hubFor: () => ({
    subscribe: (l: never) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
  }),
}))

const site = (id: string, sort: number): SiteRow => ({ id, name: id, redisDb: sort, sort, isActive: true })
const account = { id: 'u1', fullName: 'Uji', isActive: true, mustChangePassword: false, passwordHash: 'hash' }
const grant = (siteId: string, baseRole = 'dispatcher') => ({
  siteId,
  roleId: 'dispatcher',
  baseRole,
  isActive: true,
})
const findAccount = vi.fn()
const listGrants = vi.fn()
vi.mock('@fms/db', async (orig) => ({
  ...(await orig<object>()),
  listSites: async () => [site('mbma', 1), site('wbn', 2)],
  findAccount: () => findAccount(),
  listGrants: () => listGrants(),
}))

const { GET } = await import('./route')

/** Buka stream dan kumpulkan isinya. `closed` = server menutupnya. */
async function open() {
  const abort = new AbortController()
  const res = await GET(new Request('http://x/api/stream', { signal: abort.signal }))
  expect(res.status).toBe(200)
  const out = { text: '', closed: false, abort }
  const reader = (res.body as ReadableStream<Uint8Array>).getReader()
  void (async () => {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      out.text += new TextDecoder().decode(value)
    }
    out.closed = true
  })()
  await vi.advanceTimersByTimeAsync(0)
  expect(listeners.size).toBe(1)
  return out
}

const alert = (id: number, role: string) => {
  const ev = { type: 'alert', data: { id, targetRoles: [role] } } as unknown as UiEvent
  for (const l of listeners) l(ev, `alert-${id}`, null)
}

beforeEach(() => {
  vi.useFakeTimers()
  listeners.clear()
  warn.mockClear()
  expiresAt = Number.POSITIVE_INFINITY
  cookie.pw = passwordStamp('hash')
  findAccount.mockReset().mockResolvedValue(account)
  listGrants.mockReset().mockResolvedValue([grant('mbma'), grant('wbn')])
})
afterEach(() => {
  vi.useRealTimers()
})

it('akses tetap: stream tidak diputus', async () => {
  const s = await open()
  await vi.advanceTimersByTimeAsync(5 * SSE_RECHECK_MS)
  expect([s.closed, listeners.size]).toEqual([false, 1])
  s.abort.abort()
})

it('akun dinonaktifkan: stream tertutup dalam 60 detik dan langganan hub dilepas', async () => {
  const s = await open()
  findAccount.mockResolvedValue({ ...account, isActive: false })
  await vi.advanceTimersByTimeAsync(60_000)
  expect([s.closed, listeners.size, vi.getTimerCount()]).toEqual([true, 0, 0])
})

it('akses site dicabut, site lain tetap: stream tertutup', async () => {
  const s = await open()
  listGrants.mockResolvedValue([{ ...grant('mbma'), isActive: false }, grant('wbn')])
  await vi.advanceTimersByTimeAsync(60_000)
  expect([s.closed, listeners.size]).toEqual([true, 0])
})

it.each([
  ['password direset', { passwordHash: 'baru' }],
  ['wajib ganti password', { mustChangePassword: true }],
])('%s: stream tertutup', async (_name, change) => {
  const s = await open()
  findAccount.mockResolvedValue({ ...account, ...change })
  await vi.advanceTimersByTimeAsync(60_000)
  expect([s.closed, listeners.size]).toEqual([true, 0])
})

it('role dasar berubah: event berikutnya disaring dengan role dasar baru', async () => {
  const s = await open()
  alert(1, 'safety')
  alert(2, 'dispatcher')
  listGrants.mockResolvedValue([grant('mbma', 'safety')])
  await vi.advanceTimersByTimeAsync(SSE_RECHECK_MS)
  alert(3, 'safety')
  alert(4, 'dispatcher')
  await vi.advanceTimersByTimeAsync(0)
  expect(s.text.match(/alert-\d/g)).toEqual(['alert-2', 'alert-3'])
  s.abort.abort()
})

it('role berubah: menu yang disaring ikut role baru', async () => {
  const s = await open()
  const order = () => {
    for (const l of listeners) l({ type: 'order', data: {} } as unknown as UiEvent, 'order-x', null)
  }
  order()
  listGrants.mockResolvedValue([{ ...grant('mbma', 'dispatcher'), roleId: 'maintenance' }])
  await vi.advanceTimersByTimeAsync(SSE_RECHECK_MS)
  order()
  await vi.advanceTimersByTimeAsync(0)
  expect(s.text.match(/order-x/g)).toHaveLength(1)
  s.abort.abort()
})

it('role berubah: browser itu dikabari sekali supaya menu dan tombolnya dimuat ulang', async () => {
  const s = await open()
  const events = () => s.text.match(/"type":"site_changed","data":\{"kind":"access"\}/g)?.length ?? 0
  await vi.advanceTimersByTimeAsync(2 * SSE_RECHECK_MS)
  expect(events()).toBe(0)
  listGrants.mockResolvedValue([{ ...grant('mbma'), roleId: 'maintenance' }])
  await vi.advanceTimersByTimeAsync(3 * SSE_RECHECK_MS)
  expect(events()).toBe(1)
  s.abort.abort()
})

it('core gagal dibaca: dicatat, stream tetap, dicoba lagi di putaran berikutnya', async () => {
  const s = await open()
  findAccount.mockRejectedValueOnce(new Error('db mati'))
  await vi.advanceTimersByTimeAsync(SSE_RECHECK_MS)
  expect([s.closed, warn.mock.calls.length]).toEqual([false, 1])
  findAccount.mockResolvedValue(null)
  await vi.advanceTimersByTimeAsync(SSE_RECHECK_MS)
  expect(s.closed).toBe(true)
})

it('jawaban lama yang lambat tidak menimpa role yang lebih baru', async () => {
  const s = await open()
  let answer = (_: unknown) => {}
  listGrants.mockClear()
  listGrants.mockReturnValueOnce(
    new Promise((resolve) => {
      answer = resolve
    }),
  )
  await vi.advanceTimersByTimeAsync(SSE_RECHECK_MS)
  listGrants.mockResolvedValue([grant('mbma', 'safety')])
  await vi.advanceTimersByTimeAsync(2 * SSE_RECHECK_MS)
  // pengecekan pertama belum dijawab: tidak ada yang baru dimulai
  expect(listGrants).toHaveBeenCalledTimes(1)
  answer([grant('mbma', 'dispatcher')])
  await vi.advanceTimersByTimeAsync(SSE_RECHECK_MS)
  alert(1, 'dispatcher')
  alert(2, 'safety')
  await vi.advanceTimersByTimeAsync(0)
  expect(s.text.match(/alert-\d/g)).toEqual(['alert-2'])
  s.abort.abort()
})

it.each([
  ['gagal', () => Promise.reject(new Error('db mati'))],
  ['tidak dijawab', () => new Promise(() => {})],
])('10 putaran berturut-turut %s: stream ditutup, dicatat sekali', async (_name, answer) => {
  const s = await open()
  findAccount.mockImplementation(answer)
  await vi.advanceTimersByTimeAsync(10 * SSE_RECHECK_MS)
  expect(s.closed).toBe(false)
  await vi.advanceTimersByTimeAsync(SSE_RECHECK_MS)
  expect([s.closed, listeners.size, vi.getTimerCount()]).toEqual([true, 0, 0])
  await vi.advanceTimersByTimeAsync(5 * SSE_RECHECK_MS)
  expect(warn.mock.calls.filter(([, msg]) => /ditutup/.test(msg))).toHaveLength(1)
})

it('satu pengecekan berhasil memulai hitungan dari awal', async () => {
  const s = await open()
  findAccount.mockRejectedValue(new Error('db mati'))
  await vi.advanceTimersByTimeAsync(9 * SSE_RECHECK_MS)
  findAccount.mockResolvedValueOnce(account)
  await vi.advanceTimersByTimeAsync(9 * SSE_RECHECK_MS)
  expect(s.closed).toBe(false)
  s.abort.abort()
})

it('sesi kedaluwarsa: stream ditutup', async () => {
  const s = await open()
  expiresAt = Date.now() + 3_600_000
  await vi.advanceTimersByTimeAsync(3_600_000 - SSE_RECHECK_MS)
  expect(s.closed).toBe(false)
  await vi.advanceTimersByTimeAsync(2 * SSE_RECHECK_MS)
  expect([s.closed, listeners.size]).toEqual([true, 0])
})

it('klien pergi: pengecekan berhenti', async () => {
  const s = await open()
  s.abort.abort()
  expect([listeners.size, vi.getTimerCount()]).toEqual([0, 0])
})
