import type { AccessMap, UiEvent } from '@fms/shared'
import { cookies } from 'next/headers'
import { getRoleAccess } from '@/server/auth/access'
import {
  CONTROL_COOKIE,
  openControlCookie,
  requireUser,
  SSE_MAX_MISSED,
  SSE_RECHECK_MS,
  userForSite,
} from '@/server/auth/session'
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
  // dibaca ulang berkala: akses dicabut = stream ditutup, role berubah = event berikutnya ikut role baru
  let user = await requireUser()
  // masih tersegel, supaya masa berlakunya ikut dicek tiap kali dibuka
  const sealed = (await cookies()).get(CONTROL_COOKIE)?.value ?? ''
  const siteId = currentSite().id
  // hak akses dibaca sekali saat terhubung, dibaca ulang tiap hak akses diubah
  let access: AccessMap = await getRoleAccess()
  return sseResponse(req, async (send, _comment, close) => {
    const snap = await initialSnapshot().catch((err) => {
      logger.warn({ err }, 'snapshot awal gagal')
      return null
    })
    if (snap && access[user.role]) {
      send(JSON.stringify({ type: 'snapshot', data: { units: snap.units, kpi: snap.kpi } }))
      if (snap.clock) send(JSON.stringify(snap.clock))
    }
    const unsubscribe = hubFor(siteId).subscribe((ev: UiEvent, raw, unitId) => {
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
    let pending = false
    let missed = 0
    const recheck = setInterval(() => {
      if (missed >= SSE_MAX_MISSED) {
        logger.warn({ siteId, missed }, 'akses SSE terlalu lama tidak bisa dicek, stream ditutup')
        close()
        return
      }
      missed++
      // jawaban lama yang lambat tidak boleh menimpa yang lebih baru
      if (pending) return
      pending = true
      openControlCookie(sealed)
        .then((cookie) => userForSite(cookie, siteId))
        .then((fresh) => {
          missed = 0
          if (!fresh) {
            close()
            return
          }
          const roleChanged = fresh.role !== user.role || fresh.baseRole !== user.baseRole
          user = fresh
          // cuma browser ini: menu dan tombolnya dimuat ulang, sama seperti saat hak akses diubah
          if (roleChanged)
            send(JSON.stringify({ type: 'site_changed', data: { kind: 'access' } } satisfies UiEvent))
        })
        .catch((err) => logger.warn({ err }, 'akses SSE gagal dicek ulang'))
        .finally(() => {
          pending = false
        })
    }, SSE_RECHECK_MS)
    return () => {
      clearInterval(recheck)
      unsubscribe()
    }
  })
})
