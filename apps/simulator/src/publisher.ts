/** Kirim keluaran simulator ke Redis: telemetri & event ops (stream), jam simulasi (hash + pub/sub). */
import type { OpsEvent, SiteChannels, TelemetryV1, UiEvent, WeatherCondition } from '@fms/shared'
import { CONSUMER_GROUPS, KEYS, STREAM_DATA_FIELD, STREAM_MAXLEN, STREAMS } from '@fms/shared'
import type { Redis } from '@fms/shared/redis'

const BATCH = 1000

export class Publisher {
  private tlm: string[] = []
  private ops: string[] = []

  constructor(
    private readonly redis: Redis,
    private readonly channels: SiteChannels,
  ) {}

  telemetry(m: TelemetryV1) {
    this.tlm.push(JSON.stringify(m))
  }

  op(e: OpsEvent) {
    this.ops.push(JSON.stringify(e))
  }

  get pending() {
    return this.tlm.length + this.ops.length
  }

  /** Pastikan consumer group worker ada sebelum data pertama ditulis (supaya tidak ada data terlewat). */
  async ensureGroups() {
    for (const stream of [STREAMS.telemetryRaw, STREAMS.ops]) {
      try {
        await this.redis.xgroup('CREATE', stream, CONSUMER_GROUPS.worker, '$', 'MKSTREAM')
      } catch (err) {
        if (!String(err).includes('BUSYGROUP')) throw err
      }
    }
  }

  async flush() {
    // event ops dulu supaya status operator sudah ada sebelum telemetri waktu yang sama diproses
    await this.write(STREAMS.ops, STREAM_MAXLEN.ops, this.ops)
    await this.write(STREAMS.telemetryRaw, STREAM_MAXLEN.telemetryRaw, this.tlm)
    this.ops = []
    this.tlm = []
  }

  private async write(stream: string, maxlen: number, items: string[]) {
    for (let i = 0; i < items.length; i += BATCH) {
      const p = this.redis.pipeline()
      for (const d of items.slice(i, i + BATCH))
        p.xadd(stream, 'MAXLEN', '~', maxlen, '*', STREAM_DATA_FIELD, d)
      await p.exec()
    }
  }

  /** Jumlah pesan telemetri yang belum dibaca worker (Redis 7 XINFO GROUPS > lag). */
  async lag(): Promise<number> {
    const groups = (await this.redis.xinfo('GROUPS', STREAMS.telemetryRaw)) as unknown[][]
    for (const g of groups) {
      const rec: Record<string, unknown> = {}
      for (let i = 0; i < g.length; i += 2) rec[String(g[i])] = g[i + 1]
      if (rec.name === CONSUMER_GROUPS.worker) {
        const lag = Number(rec.lag)
        return Number.isFinite(lag) ? lag : 0
      }
    }
    return 0
  }

  async clock(simTime: number, speed: number, paused: boolean, weather: WeatherCondition = 'cerah') {
    const data = { simTime: new Date(simTime).toISOString(), speed, paused, weather }
    const ev: UiEvent = { type: 'clock', data }
    await this.redis
      .multi()
      .hset(KEYS.simClock, {
        simTime: data.simTime,
        speed: String(speed),
        paused: paused ? '1' : '0',
        weather,
      })
      .publish(this.channels.uiEvents, JSON.stringify(ev))
      .exec()
  }
}
