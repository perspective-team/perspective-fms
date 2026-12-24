import type { AccessMap, UiEvent } from '@fms/shared'
import { getRoleAccess } from '@/server/auth/access'
import { requireUser } from '@/server/auth/session'
import { handle } from '@/server/http'
import { logger } from '@/server/logger'
import { filterForRole, initialSnapshot } from '@/server/modules/units/live.service'
import { hubFor } from '@/server/realtime/hub'
import { sseResponse } from '@/server/realtime/sse'
import { currentSite } from '@/server/site-context'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** SSE control room: snapshot awal lalu event live (posisi, jam, KPI; alert, pesan, dispatch sesuai role). */
export const GET = handle(async (req: Request) => {
  const user = await requireUser()
  // hak akses dibaca sekali saat terhubung, dibaca ulang tiap hak akses diubah
  let access: AccessMap = await getRoleAccess()
  return sseResponse(req, async (send) => {
    const snap = await initialSnapshot().catch((err) => {
      logger.warn({ err }, 'snapshot awal gagal')
      return null
    })
    if (snap && access[user.role]) {
      send(JSON.stringify({ type: 'snapshot', data: { units: snap.units, kpi: snap.kpi } }))
      if (snap.clock) send(JSON.stringify(snap.clock))
    }
    return hubFor(currentSite().id).subscribe((ev: UiEvent, raw, unitId) => {
      // control room cukup kanal umum; kanal per unit untuk tablet
      if (unitId !== null) return
      if (ev.type === 'site_changed' && ev.data.kind === 'access')
        void getRoleAccess()
          .then((m) => {
            access = m
          })
          .catch((err) => logger.warn({ err }, 'hak akses SSE gagal dimuat ulang'))
      if (filterForRole(ev, user, access)) send(raw)
    })
  })
})
