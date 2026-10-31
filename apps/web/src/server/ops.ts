import 'server-only'
import {
  CHANNELS,
  type OpsEvent,
  opsEventSchema,
  type SimCommand,
  STREAM_DATA_FIELD,
  STREAM_MAXLEN,
  STREAMS,
  simCommandSchema,
  type UiEvent,
} from '@fms/shared'
import { redis } from './redis'

/** Kirim event operasional ke worker (stream `evt:ops`). Divalidasi dulu supaya worker tidak menerima sampah. */
export async function publishOps(ev: OpsEvent): Promise<void> {
  const parsed = opsEventSchema.parse(ev)
  await redis().xadd(
    STREAMS.ops,
    'MAXLEN',
    '~',
    STREAM_MAXLEN.ops,
    '*',
    STREAM_DATA_FIELD,
    JSON.stringify(parsed),
  )
}

/** Perintah ke simulator (`cmd:sim`). Di produksi tanpa simulator, perintah ini tidak berdampak. */
export async function sendSim(cmd: SimCommand): Promise<void> {
  const parsed = simCommandSchema.parse(cmd)
  await redis().publish(CHANNELS.simCommand, JSON.stringify(parsed))
}

/** Event UI langsung dari web (mis. perubahan papan breakdown). */
export async function publishUi(ev: UiEvent, unitId?: string): Promise<void> {
  const raw = JSON.stringify(ev)
  const p = redis().pipeline().publish(CHANNELS.uiEvents, raw)
  if (unitId) p.publish(CHANNELS.uiUnit(unitId), raw)
  await p.exec()
}
