import 'server-only'
import { CHANNELS, type UiEvent } from '@fms/shared'
import { createRedis, type Redis } from '@fms/shared/redis'
import { logger } from '../logger'

type Listener = (ev: UiEvent, raw: string) => void

/**
 * Satu subscriber Redis `ui:events` per proses web, disebar ke semua koneksi SSE.
 * Disimpan di globalThis supaya aman dengan hot reload.
 */
class Hub {
  private sub: Redis | null = null
  private readonly listeners = new Set<Listener>()

  private ensure() {
    if (this.sub) return
    const sub = createRedis('web-sub')
    sub.subscribe(CHANNELS.uiEvents).catch((err) => logger.error({ err }, 'gagal subscribe ui:events'))
    sub.on('message', (_ch, raw) => {
      let ev: UiEvent
      try {
        ev = JSON.parse(raw) as UiEvent
      } catch {
        return
      }
      for (const l of this.listeners) {
        try {
          l(ev, raw)
        } catch (err) {
          logger.warn({ err }, 'listener SSE gagal')
        }
      }
    })
    sub.on('error', (err) => logger.warn({ err: err.message }, 'subscriber redis error'))
    this.sub = sub
  }

  subscribe(l: Listener): () => void {
    this.ensure()
    this.listeners.add(l)
    return () => {
      this.listeners.delete(l)
    }
  }

  get size() {
    return this.listeners.size
  }
}

const g = globalThis as unknown as { __fmsHub?: Hub }
export const hub: Hub = g.__fmsHub ?? new Hub()
g.__fmsHub = hub
