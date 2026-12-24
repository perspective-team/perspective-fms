import 'server-only'
import { AsyncLocalStorage } from 'node:async_hooks'
import { CHANNELS, type UiEvent } from '@fms/shared'
import { createRedis, type Redis } from '@fms/shared/redis'
import { logger } from '../logger'

/** `unitId` terisi kalau event datang dari kanal khusus unit `ui:unit:{id}`. */
type Listener = (ev: UiEvent, raw: string, unitId: string | null) => void

/**
 * Satu subscriber Redis `ui:events` per proses web, disebar ke semua koneksi SSE.
 * Disimpan di globalThis supaya aman dengan hot reload.
 */
class Hub {
  private sub: Redis | null = null
  private readonly listeners = new Set<Listener>()

  private ensure() {
    if (this.sub) return
    const sub = createRedis('web-sub', { db: 0 })
    sub.subscribe(CHANNELS.uiEvents).catch((err) => logger.error({ err }, 'gagal subscribe ui:events'))
    sub.psubscribe(CHANNELS.uiUnit('*')).catch((err) => logger.error({ err }, 'gagal subscribe ui:unit:*'))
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
    sub.on('pmessage', (_pattern, ch, raw) => dispatch(raw, ch.slice(CHANNELS.uiUnit('').length)))
    sub.on('error', (err) => logger.warn({ err: err.message }, 'subscriber redis error'))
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

const g = globalThis as unknown as { __fmsHub?: Hub }
export const hub: Hub = g.__fmsHub ?? new Hub()
g.__fmsHub = hub
