import { KEYS, type UiEvent, type UnitLite } from '@fms/shared'
import { handle } from '@/server/http'
import { liveSession, requireTablet, touchTablet } from '@/server/modules/tablet/tablet.service'
import { hubFor } from '@/server/realtime/hub'
import { sseResponse } from '@/server/realtime/sse'
import { createTabletUnits } from '@/server/realtime/tablet-units'
import { redis } from '@/server/redis'
import { currentSite, findSite } from '@/server/site-context'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const TABLET_SEEN_EVERY_MS = 60_000
/** Tanda server masih mengirim: komentar ping SSE tidak terlihat oleh kode halaman (tablet: `live-stream.ts`). */
const HEARTBEAT_MS = 5000

/**
 * SSE tablet: event khusus unit (`ui:unit:{id}`: pesan, perintah, breakdown, alert unit) + posisi unit
 * (unit sendiri dan sekitar 500 m tiap detik, semua unit tiap 5 detik; unit lain abu-abu di peta) + jam.
 * Broadcast diteruskan worker/web ke kanal unit sasaran.
 */
export const GET = handle(async (req: Request) => {
  const t = await requireTablet()
  const siteId = currentSite().id
  return sseResponse(req, async (send, _comment, close) => {
    const [snap, clock] = await Promise.all([redis().get(KEYS.liveSnapshot), redis().hgetall(KEYS.simClock)])
    const snapUnits: UnitLite[] = snap ? JSON.parse(snap) : []
    if (snap) send(JSON.stringify({ type: 'snapshot', data: { units: snapUnits, kpi: null } }))
    // tanpa simulator (alat asli) tidak ada event jam: tablet tetap butuh jam server, jam perangkatnya bisa meleset
    send(
      JSON.stringify({
        type: 'clock',
        data: clock?.simTime
          ? { simTime: clock.simTime, speed: Number(clock.speed ?? 1), paused: clock.paused === '1' }
          : { simTime: new Date().toISOString(), speed: 1, paused: false },
      }),
    )
    // tablet yang tetap tersambung dianggap aktif: perbarui tiap menit (requireTablet sudah mencatat saat tersambung).
    // Sesi sudah ditutup (Shift selesai, login lain, timeout), lewat umur maksimal login, atau site dinonaktifkan:
    // stream ditutup, tablet menyambung ulang lalu dapat 401 atau 404.
    const seen = setInterval(() => {
      Promise.all([liveSession(t.sessionId), findSite(siteId)])
        .then(([ok, site]) => (ok && site ? touchTablet(t.sessionId) : close()))
        .catch(() => {})
    }, TABLET_SEEN_EVERY_MS)
    const beat = setInterval(
      () => send(JSON.stringify({ type: 'heartbeat', data: { at: new Date().toISOString() } })),
      HEARTBEAT_MS,
    )
    // posisi: unit sendiri dan unit dalam 500 m tiap detik, unit lain tiap 5 detik (hemat data LTE, #26)
    // posisi awal unit sendiri dari snapshot: unit yang diam tidak muncul di event `units` (cuma yang berubah)
    const pickUnits = createTabletUnits(
      t.unitId,
      snapUnits.find((u) => u.id === t.unitId),
    )
    const unsubscribe = hubFor(siteId).subscribe((ev: UiEvent, raw, unitId) => {
      if (unitId === t.unitId) send(raw)
      else if (unitId === null && ev.type === 'units') {
        const data = pickUnits(ev.data)
        if (data) send(JSON.stringify({ type: 'units', data }))
      } else if (unitId === null && ev.type === 'clock') send(raw)
      // jalan berubah di Site Editor: peta tablet ambil ulang /api/tablet/roads;
      // peta dasar/desain pit berubah: peta tablet ambil ulang /api/tablet/map; ritase dikoreksi di Cutover: ambil state
      else if (
        unitId === null &&
        ev.type === 'site_changed' &&
        ['road', 'basemap', 'overlay', 'cutover'].includes(ev.data.kind)
      )
        send(raw)
    })
    return () => {
      clearInterval(seen)
      clearInterval(beat)
      unsubscribe()
    }
  })
})
