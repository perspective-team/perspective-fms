/**
 * Semua nama stream, channel pub/sub, dan key Redis. Jangan tulis nama ini di tempat lain.
 * Lihat docs/04-architecture.md bagian 5.
 */
export const STREAMS = {
  telemetryRaw: 'tlm:raw',
  ops: 'evt:ops',
} as const

export const STREAM_MAXLEN = {
  telemetryRaw: 200_000,
  ops: 50_000,
} as const

export const CONSUMER_GROUPS = {
  worker: 'worker',
} as const

export const CHANNELS = {
  simCommand: 'cmd:sim',
  uiEvents: 'ui:events',
  uiUnit: (unitId: string) => `ui:unit:${unitId}`,
} as const

export const KEYS = {
  liveUnit: (unitId: string) => `live:unit:${unitId}`,
  liveSnapshot: 'live:snapshot',
  liveKpiShift: 'live:kpi:shift',
  simClock: 'sim:clock',
  /** snapshot state simulator supaya restart melanjutkan, bukan mulai ulang */
  simState: 'sim:state',
  /** posisi terakhir per unit yang diproses worker (dedupe & restart) */
  workerState: 'worker:state',
  /** epoch ms jam dinding terakhir tablet sesi ini aktif (TTL 86400 detik), dipakai worker menutup sesi timeout */
  tabletSeen: (sessionId: number) => `tablet:seen:${sessionId}`,
} as const
