// Hub per site: pub/sub Redis dipakai bersama semua site, jadi yang memisahkan cuma nama channel.
import { beforeEach, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('../logger', () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }))
vi.mock('../site-context', () => ({ isListedSite: (id: string) => ['wbn', 'mbma'].includes(id) }))

type Handler = (...a: string[]) => void
class FakeSub {
  channels: string[] = []
  patterns: string[] = []
  handlers = new Map<string, Handler>()
  subscribe = async (c: string) => void this.channels.push(c)
  psubscribe = async (p: string) => void this.patterns.push(p)
  on = (ev: string, fn: Handler) => void this.handlers.set(ev, fn)
}
const subs: FakeSub[] = []
const createRedis = vi.fn((_name: string, _opts: { db: number }) => {
  const s = new FakeSub()
  subs.push(s)
  return s
})
vi.mock('@fms/shared/redis', () => ({ createRedis }))

/** Seperti Redis: satu publish sampai ke semua koneksi yang berlangganan channel itu. */
function publish(ch: string, ev: object) {
  const raw = JSON.stringify(ev)
  for (const s of subs) {
    if (s.channels.includes(ch)) s.handlers.get('message')?.(ch, raw)
    for (const p of s.patterns) if (ch.startsWith(p.slice(0, -1))) s.handlers.get('pmessage')?.(p, ch, raw)
  }
}

const { hubFor } = await import('./hub')

beforeEach(() => {
  ;(globalThis as { __fmsHubs?: Map<string, unknown> }).__fmsHubs?.clear()
  subs.length = 0
  createRedis.mockClear()
})

it('hubFor: subscribe ke channel site-nya, satu koneksi untuk semua listener', () => {
  expect(hubFor('wbn')).toBe(hubFor('wbn'))
  expect(createRedis).not.toHaveBeenCalled()
  hubFor('wbn').subscribe(() => {})
  hubFor('wbn').subscribe(() => {})
  expect(createRedis).toHaveBeenCalledTimes(1)
  expect(createRedis.mock.calls[0]?.[1]).toEqual({ db: 0 })
  expect(subs[0]?.channels).toEqual(['wbn:ui:events'])
  expect(subs[0]?.patterns).toEqual(['wbn:ui:unit:*'])
})

it('hubFor: event WBN tidak sampai ke listener MBMA', () => {
  const wbn = vi.fn()
  const mbma = vi.fn()
  hubFor('wbn').subscribe(wbn)
  hubFor('mbma').subscribe(mbma)
  publish('wbn:ui:events', { type: 'clock' })
  publish('wbn:ui:unit:DT-01', { type: 'order' })
  expect(wbn).toHaveBeenCalledTimes(2)
  expect(mbma).not.toHaveBeenCalled()
})

it('hubFor: unitId dipotong benar', () => {
  const seen: (string | null)[] = []
  hubFor('wbn').subscribe((_ev, _raw, unitId) => seen.push(unitId))
  publish('wbn:ui:unit:DT-01', { type: 'order' })
  publish('wbn:ui:events', { type: 'clock' })
  expect(seen).toEqual(['DT-01', null])
})

it('hubFor: id di luar core.site ditolak, tidak membuka koneksi', () => {
  for (const id of ['', 'zzz', '*']) expect(() => hubFor(id)).toThrow(/core\.site/)
  expect(createRedis).not.toHaveBeenCalled()
})
