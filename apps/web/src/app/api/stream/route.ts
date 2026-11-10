import type { AccessMap, UiEvent } from '@fms/shared'
import { getRoleAccess } from '@/server/auth/access'
import { requireUser } from '@/server/auth/session'
import { toErrorResponse } from '@/server/http'
import { logger } from '@/server/logger'
import { filterForRole, initialSnapshot } from '@/server/modules/units/live.service'
import { hub } from '@/server/realtime/hub'
import { sseResponse } from '@/server/realtime/sse'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** SSE control room: snapshot awal lalu event live (posisi, jam, KPI; alert, pesan, dispatch sesuai role). */
export async function GET(req: Request) {
  let user: Awaited<ReturnType<typeof requireUser>>
  // hak akses dibaca sekali saat terhubung, dibaca ulang tiap hak akses diubah
  let access: AccessMap
  try {
    user = await requireUser()
    access = await getRoleAccess()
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
      if (unitId !== null) return
      if (ev.type === 'site_changed' && ev.data.kind === 'access')
        void getRoleAccess()
          .then((m) => {
            access = m
          })
          .catch((err) => logger.warn({ err }, 'hak akses SSE gagal dimuat ulang'))
      if (filterForRole(ev, user.role, access)) send(raw)
    })
  })
}
