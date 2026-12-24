import 'server-only'
import {
  channelsFor,
  type OpsEvent,
  opsEventSchema,
  type SimCommand,
  STREAM_DATA_FIELD,
  STREAM_MAXLEN,
  STREAMS,
  simCommandSchema,
  type UiEvent,
} from '@fms/shared'
import { coreRedis, redis } from './redis'
import { currentSite, sites } from './site-context'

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
  await redis().publish(channelsFor(currentSite().id).simCommand, JSON.stringify(parsed))
}

/** Event UI langsung dari web (mis. perubahan papan breakdown). */
export async function publishUi(ev: UiEvent, unitId?: string): Promise<void> {
  const raw = JSON.stringify(ev)
  const { uiEvents, uiUnit } = channelsFor(currentSite().id)
  const p = redis().pipeline().publish(uiEvents, raw)
  if (unitId) p.publish(uiUnit(unitId), raw)
  await p.exec()
}

/** Event UI ke semua site aktif, untuk perubahan yang berlaku global (hak akses). */
export async function publishUiAll(ev: UiEvent): Promise<void> {
  const raw = JSON.stringify(ev)
  const p = coreRedis().pipeline()
  for (const s of await sites()) if (s.isActive) p.publish(channelsFor(s.id).uiEvents, raw)
  await p.exec()
}
