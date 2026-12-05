import { KEYS, type UiEvent, type UnitLite } from '@fms/shared'
import { toErrorResponse } from '@/server/http'
import { sessionActive } from '@/server/modules/tablet/tablet.repository'
import { requireTablet, touchTablet } from '@/server/modules/tablet/tablet.service'
import { hub } from '@/server/realtime/hub'
import { sseResponse } from '@/server/realtime/sse'
import { createTabletUnits } from '@/server/realtime/tablet-units'
import { redis } from '@/server/redis'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const TABLET_SEEN_EVERY_MS = 60_000

/**
 * SSE tablet: event khusus unit (`ui:unit:{id}`: pesan, perintah, breakdown, alert unit) + posisi unit
 * (unit sendiri dan sekitar 500 m tiap detik, semua unit tiap 5 detik; unit lain abu-abu di peta) + jam.
 * Broadcast diteruskan worker/web ke kanal unit sasaran.
 */
export async function GET(req: Request) {
  let t: Awaited<ReturnType<typeof requireTablet>>
  try {
    t = await requireTablet()
  } catch (err) {
    return toErrorResponse(err)
  }
  return sseResponse(req, async (send, _comment, close) => {
    const [snap, clock] = await Promise.all([redis().get(KEYS.liveSnapshot), redis().hgetall(KEYS.simClock)])
    const snapUnits: UnitLite[] = snap ? JSON.parse(snap) : []
    if (snap) send(JSON.stringify({ type: 'snapshot', data: { units: snapUnits, kpi: null } }))
    if (clock?.simTime) {
      send(
        JSON.stringify({
          type: 'clock',
          data: { simTime: clock.simTime, speed: Number(clock.speed ?? 1), paused: clock.paused === '1' },
        }),
      )
    }
    // tablet yang tetap tersambung dianggap aktif: perbarui tiap menit (requireTablet sudah mencatat saat tersambung).
    // Sesi sudah ditutup (Shift selesai, login lain, timeout): stream ditutup, tablet menyambung ulang lalu dapat 401.
    const seen = setInterval(() => {
      sessionActive(t.sessionId)
        .then((ok) => (ok ? touchTablet(t.sessionId) : close()))
        .catch(() => {})
    }, TABLET_SEEN_EVERY_MS)
    // posisi: unit sendiri dan unit dalam 500 m tiap detik, unit lain tiap 5 detik (hemat data LTE, #26)
    // posisi awal unit sendiri dari snapshot: unit yang diam tidak muncul di event `units` (cuma yang berubah)
    const pickUnits = createTabletUnits(
      t.unitId,
      snapUnits.find((u) => u.id === t.unitId),
    )
    const unsubscribe = hub.subscribe((ev: UiEvent, raw, unitId) => {
      if (unitId === t.unitId) send(raw)
      else if (unitId === null && ev.type === 'units') {
        const data = pickUnits(ev.data)
        if (data) send(JSON.stringify({ type: 'units', data }))
      } else if (unitId === null && ev.type === 'clock') send(raw)
      // jalan berubah di Site Editor: peta tablet ambil ulang /api/tablet/roads; zona waktu: jam dirender ulang;
      // peta dasar/desain pit berubah: peta tablet ambil ulang /api/tablet/map
      else if (
        unitId === null &&
        ev.type === 'site_changed' &&
        (ev.data.kind === 'road' ||
          ev.data.kind === 'timezone' ||
          ev.data.kind === 'basemap' ||
          ev.data.kind === 'overlay')
      )
        send(raw)
    })
    return () => {
      clearInterval(seen)
      unsubscribe()
    }
  })
}
