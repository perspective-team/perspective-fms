import 'server-only'
import { AsyncLocalStorage } from 'node:async_hooks'
import { channelsFor, type UiEvent } from '@fms/shared'
import { createRedis, type Redis } from '@fms/shared/redis'
import { logger } from '../logger'
import { isListedSite } from '../site-context'

/** `unitId` terisi kalau event datang dari kanal khusus unit `ui:unit:{id}`. */
type Listener = (ev: UiEvent, raw: string, unitId: string | null) => void

/**
 * Satu subscriber Redis per site per proses web, disebar ke semua koneksi SSE site itu. Tersambung saat pertama
 * dipakai. Pub/sub mengabaikan nomor database, jadi koneksinya nomor 0 dan yang memisahkan site nama channel.
 */
class Hub {
  private sub: Redis | null = null
  private readonly listeners = new Set<Listener>()

  constructor(private readonly siteId: string) {}

  private ensure() {
    if (this.sub) return
    const site = this.siteId
    const { uiEvents, uiUnit } = channelsFor(site)
    const sub = createRedis('web-sub', { db: 0 })
    sub.subscribe(uiEvents).catch((err) => logger.error({ err, site }, 'gagal subscribe ui:events'))
    sub.psubscribe(uiUnit('*')).catch((err) => logger.error({ err, site }, 'gagal subscribe ui:unit:*'))
    const dispatch = (raw: string, unitId: string | null) => {
      let ev: UiEvent
      try {
        ev = JSON.parse(raw) as UiEvent
      } catch {
        return
      }
      for (const l of this.listeners) {
        try {
          l(ev, raw, unitId)
        } catch (err) {
          logger.warn({ err }, 'listener SSE gagal')
        }
      }
    }
    sub.on('message', (_ch, raw) => dispatch(raw, null))
    sub.on('pmessage', (_pattern, ch, raw) => dispatch(raw, ch.slice(uiUnit('').length)))
    sub.on('error', (err) => logger.warn({ err: err.message, site }, 'subscriber redis error'))
    this.sub = sub
  }

  subscribe(l: Listener): () => void {
    this.ensure()
    // event datang dari koneksi Redis, di luar request: listener tetap memakai site dan bahasa saat subscribe
    const bound = AsyncLocalStorage.bind(l)
    this.listeners.add(bound)
    return () => {
      this.listeners.delete(bound)
    }
  }

  get size() {
    return this.listeners.size
  }
}

// globalThis: aman dengan hot reload
const g = globalThis as unknown as { __fmsHubs?: Map<string, Hub> }
g.__fmsHubs ??= new Map()
const hubs = g.__fmsHubs

/** Hub satu site. Cuma id dari `core.site`: tiap hub memegang satu koneksi Redis yang tidak ditutup. */
export function hubFor(siteId: string): Hub {
  let hub = hubs.get(siteId)
  if (!hub) {
    if (!isListedSite(siteId)) throw new Error(`Site "${siteId}" tidak terdaftar di core.site.`)
    hub = new Hub(siteId)
    hubs.set(siteId, hub)
  }
  return hub
}
