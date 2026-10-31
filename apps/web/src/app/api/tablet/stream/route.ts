import { KEYS, type UiEvent } from '@fms/shared'
import { toErrorResponse } from '@/server/http'
import { requireTablet } from '@/server/modules/tablet/tablet.service'
import { hub } from '@/server/realtime/hub'
import { sseResponse } from '@/server/realtime/sse'
import { redis } from '@/server/redis'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/**
 * SSE tablet: event khusus unit (`ui:unit:{id}`: pesan, perintah, breakdown, alert unit) + posisi semua unit
 * (unit lain abu-abu di peta) + jam. Broadcast diteruskan worker/web ke kanal unit sasaran.
 */
export async function GET(req: Request) {
  let t: Awaited<ReturnType<typeof requireTablet>>
  try {
    t = await requireTablet()
  } catch (err) {
    return toErrorResponse(err)
  }
  return sseResponse(req, async (send) => {
    const [snap, clock] = await Promise.all([redis().get(KEYS.liveSnapshot), redis().hgetall(KEYS.simClock)])
    if (snap) send(JSON.stringify({ type: 'snapshot', data: { units: JSON.parse(snap), kpi: null } }))
    if (clock?.simTime) {
      send(
        JSON.stringify({
          type: 'clock',
          data: { simTime: clock.simTime, speed: Number(clock.speed ?? 1), paused: clock.paused === '1' },
        }),
      )
    }
    return hub.subscribe((ev: UiEvent, raw, unitId) => {
      if (unitId === t.unitId) send(raw)
      else if (unitId === null && (ev.type === 'units' || ev.type === 'clock')) send(raw)
    })
  })
}
