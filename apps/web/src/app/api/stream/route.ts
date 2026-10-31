import type { UiEvent } from '@fms/shared'
import { requireUser } from '@/server/auth/session'
import { toErrorResponse } from '@/server/http'
import { logger } from '@/server/logger'
import { filterForRole, initialSnapshot } from '@/server/modules/units/live.service'
import { hub } from '@/server/realtime/hub'
import { sseResponse } from '@/server/realtime/sse'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** SSE control room: snapshot awal lalu event live (posisi, jam, KPI, alert sesuai role). */
export async function GET(req: Request) {
  let user: Awaited<ReturnType<typeof requireUser>>
  try {
    user = await requireUser()
  } catch (err) {
    return toErrorResponse(err)
  }
  return sseResponse(req, async (send) => {
    const snap = await initialSnapshot().catch((err) => {
      logger.warn({ err }, 'snapshot awal gagal')
      return null
    })
    if (snap) {
      send(JSON.stringify({ type: 'snapshot', data: { units: snap.units, kpi: snap.kpi } }))
      if (snap.clock) send(JSON.stringify(snap.clock))
    }
    return hub.subscribe((ev: UiEvent, raw, unitId) => {
      // control room cukup kanal umum; kanal per unit untuk tablet
      if (unitId === null && filterForRole(ev, user.role)) send(raw)
    })
  })
}
