import 'server-only'
import { type Db, restoreSeedFleets } from '@fms/db'
import { fmtTime, repairEdgeRefs } from '@fms/domain'
import { isHauler, KEYS, type WeatherCondition } from '@fms/shared'
import { masterFiles, siteFiles } from '@fms/shared/master'
import { tr } from '@/lib/i18n'
import { db, type Tx } from '../../db'
import { AppError, Errors } from '../../http'
import { logger } from '../../logger'
import { publishOps, publishUi, sendSim } from '../../ops'
import { redis } from '../../redis'
import * as chat from '../chat/chat.service'
import * as dispatch from '../dispatch/dispatch.service'
import { buildRoadGraph, resetRoadGraph } from '../routes/road-graph'
import { clearExpectedOperator } from '../tablet/expected-operator'
import { siteNow } from '../units/units.controller'
import { setWeather } from '../weather/weather.service'

/** Skenario yang dijalankan di simulator (kejadian fisik di unit). */
const SIM_SCENARIOS = new Set(['SCN-01', 'SCN-02', 'SCN-03', 'SCN-07', 'SCN-10'])

async function simSpeed(): Promise<number> {
  const s = await redis().hget(KEYS.simClock, 'speed')
  const n = Number(s)
  return Number.isFinite(n) && n > 0 ? n : 1
}

/** Jalankan aksi setelah N detik waktu site (mengikuti kecepatan simulasi). */
async function later(seconds: number, fn: () => Promise<void>) {
  const ms = (seconds * 1000) / (await simSpeed())
  setTimeout(() => {
    fn().catch((err) => logger.error({ err }, 'langkah skenario gagal'))
  }, ms).unref?.()
}

function quick(code: string, vars: Record<string, string> = {}) {
  const all = Object.values(masterFiles.quickMessages()).flat()
  const t = all.find((x) => x.code === code)?.text ?? ''
  return t.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m)
}

type GeoFeature = { properties: Record<string, unknown> }

/** Area muat bawaan peta (material) untuk Demo reset. */
function loadAreas() {
  return (siteFiles.geofences().features as GeoFeature[])
    .filter((f) => f.properties.type === 'loading')
    .map((f) => ({
      id: String(f.properties.id),
      materialCode: (f.properties.material as string | undefined) ?? null,
    }))
}

export function scenarios() {
  return masterFiles.demoScenarios()
}

async function setGeofence(id: string, active: boolean, actor: string) {
  await db()`UPDATE geofence SET is_active = ${active}, updated_at = now() WHERE id = ${id}`
  await publishOps({ type: 'geofence_changed', ts: (await siteNow()).toISOString(), actor, geofenceId: id })
  await publishUi({
    type: 'zone',
    data: { unitId: '', geofenceId: id, kind: active ? 'enter' : 'exit', ts: new Date().toISOString() },
  })
}

export async function run(id: string, actor: string) {
  const s = masterFiles.demoScenarios().find((x) => x.id === id)
  if (!s) throw Errors.notFound(tr('Skenario'))
  const at = await siteNow()
  if (SIM_SCENARIOS.has(id)) {
    await sendSim({ cmd: 'run_scenario', scenarioId: id })
    return { id, started: at.toISOString() }
  }
  switch (id) {
    case 'SCN-04': {
      // hujan: broadcast, semua unit standby S01 (simulator = operator), 3 menit lalu lanjut
      await chat.broadcast({ target: 'all', body: quick('BC01'), quickCode: 'BC01' }, actor)
      await setWeather('hujan_lebat', actor)
      await later(180, async () => {
        await setWeather('cerah', actor)
        await chat.broadcast({ target: 'all', body: quick('BC06'), quickCode: 'BC06' }, actor)
      })
      break
    }
    case 'SCN-05':
      await publishOps({ type: 'suggestion_evaluate', ts: at.toISOString(), actor })
      break
    case 'SCN-06':
      try {
        await dispatch.setFleet('F5', true, actor, ['DT-305', 'DT-306'])
      } catch (err) {
        if (err instanceof AppError && err.status === 409)
          throw Errors.conflict(tr('EX-05 sudah aktif. Reset demo dulu untuk mengulang.'))
        throw err
      }
      break
    case 'SCN-08':
      await sendSim({ cmd: 'offline', unitId: 'DT-302', seconds: 90 })
      break
    case 'SCN-09': {
      // peledakan: zona aktif, broadcast, unit Pit Utara standby S08 selama 240 detik
      const jam = fmtTime(new Date(at.getTime() + 15 * 60_000))
      await setGeofence('GF-RZ-BLAST', true, actor)
      await chat.broadcast({ target: 'all', body: quick('BC03', { jam }), quickCode: 'BC03' }, actor)
      const units = (
        await db()<{ unitId: string }[]>`
          SELECT unit_id FROM fleet_assignment WHERE ended_at IS NULL AND fleet_id IN ('F1', 'F2')
          UNION SELECT unnest(ARRAY['EX-01', 'EX-02'])`
      ).map((r) => r.unitId)
      for (const u of units) {
        await publishOps({
          type: 'status_set',
          ts: at.toISOString(),
          actor,
          unitId: u,
          status: 'standby',
          reasonCode: 'S08',
          source: 'dispatcher',
        })
        await sendSim({ cmd: 'set_status', unitId: u, status: 'standby', reasonCode: 'S08' })
      }
      await later(240, async () => {
        const t2 = await siteNow()
        await setGeofence('GF-RZ-BLAST', false, actor)
        for (const u of units) {
          await publishOps({
            type: 'status_set',
            ts: t2.toISOString(),
            actor,
            unitId: u,
            status: 'operating',
            reasonCode: null,
            source: 'dispatcher',
          })
          await sendSim({ cmd: 'set_status', unitId: u, status: 'operating', reasonCode: null })
        }
        await chat.broadcast({ target: 'all', body: quick('BC06'), quickCode: 'BC06' }, actor)
      })
      break
    }
    default:
      throw Errors.badRequest(tr('Skenario ini belum bisa dijalankan dari panel.'))
  }
  return { id, started: at.toISOString() }
}

export async function speed(input: { speed?: number; paused?: boolean }) {
  if (input.paused === true) await sendSim({ cmd: 'pause' })
  else if (input.paused === false) await sendSim({ cmd: 'resume' })
  if (input.speed) await sendSim({ cmd: 'set_speed', speed: input.speed })
  return input
}

export async function weather(condition: WeatherCondition, actor: string) {
  await setWeather(condition, actor)
  return { condition }
}

/** Batalkan semua perintah terbuka, kembali yang dibatalkan. Dikunci dari yang terbaru, urutan yang sama dengan worker saat perintah diterima. */
const cancelOpenOrders = (q: Db | Tx) => (q as Db)<{ id: number; unitId: string }[]>`
  WITH o AS (
    SELECT id FROM dispatch_order WHERE status IN ('sent', 'acknowledged', 'in_progress')
    ORDER BY id DESC FOR UPDATE)
  UPDATE dispatch_order d SET status = 'cancelled' FROM o WHERE d.id = o.id
  RETURNING d.id, d.unit_id`

/**
 * Reset ke kondisi awal: assignment fleet awal, F5 nonaktif, breakdown selesai, zona peledakan mati,
 * alert & saran & perintah yang masih terbuka ditutup. Posisi unit lanjut dari posisi sekarang.
 */
export async function reset(actor: string) {
  const at = await siteNow()
  const sql = db()
  const fleets = masterFiles.fleets()
  const initial = new Map<string, string | null>()
  for (const u of masterFiles.units().filter((x) => isHauler(x.class))) initial.set(u.id, u.fleet_id)

  const openBd = await sql<
    { id: number; unitId: string }[]
  >`SELECT id, unit_id FROM breakdown WHERE status <> 'resolved'`
  let reopened: string[] = []
  const cancelled = await sql.begin(async (tx) => {
    const q = tx as unknown as typeof sql
    // perintah dulu, baru penugasan: urutan kunci yang sama dengan worker dan Cari pengganti
    const orders = await cancelOpenOrders(tx)
    const current = await q<
      { unitId: string; fleetId: string | null }[]
    >`SELECT unit_id, fleet_id FROM fleet_assignment WHERE ended_at IS NULL`
    for (const c of current) {
      const want = initial.get(c.unitId) ?? null
      if (c.fleetId === want) continue
      await q`UPDATE fleet_assignment SET ended_at = ${at} WHERE unit_id = ${c.unitId} AND ended_at IS NULL`
      await q`INSERT INTO fleet_assignment (unit_id, fleet_id, started_at, assigned_by, reason) VALUES (${c.unitId}, ${want}, ${at}, ${actor}, 'Reset demo')`
    }
    // titik buang khusus (Assign) kembali ke titik buang fleet
    await q`UPDATE fleet_assignment SET dump_geofence_id = NULL WHERE ended_at IS NULL AND dump_geofence_id IS NOT NULL`
    // F1 sampai F5 kembali persis seed (rute, kalibrasi, material area muat); fleet buatan dispatcher dinonaktifkan
    // jalan site yang dinonaktifkan di Site Editor aktif lagi (rute seed lewat sana), lalu daftar edge rute seed
    // disambung lagi lewat potongan ruas yang dipecah
    const rows = await q<{ id: string }[]>`
      UPDATE road_segment SET is_active = true, updated_at = now() WHERE source = 'site' AND NOT is_active RETURNING id`
    reopened = rows.map((r) => r.id)
    const g = await buildRoadGraph(tx)
    const routes = siteFiles.routes().map((r) => {
      const edges = r.fleet === null ? null : repairEdgeRefs(g, r.edges, r.from_node, r.to_node)
      return edges ? { ...r, edges, nodes: g.nodeSequence(edges, r.from_node) } : r
    })
    await restoreSeedFleets(q as unknown as Db, {
      fleets,
      routes,
      loadAreas: loadAreas(),
      actor: null,
      at,
    })
    await q`UPDATE geofence SET is_active = false, updated_at = now() WHERE id = 'GF-RZ-BLAST'`
    await q`UPDATE dispatch_suggestion SET status = 'expired', decided_at = ${at} WHERE status = 'open'`
    await q`UPDATE alert SET status = 'resolved', resolved_at = ${at}, resolved_by = ${actor}
            WHERE status IN ('open', 'acknowledged', 'in_progress')`
    return orders
  })
  for (const o of cancelled) await dispatch.announceCancelled(o, actor, at)
  for (const b of openBd) {
    await publishOps({
      type: 'breakdown_updated',
      ts: at.toISOString(),
      actor,
      unitId: b.unitId,
      breakdownId: b.id,
      status: 'resolved',
    })
  }
  if (reopened.length > 0) {
    resetRoadGraph()
    await publishOps({ type: 'road_changed', ts: at.toISOString(), actor, segmentIds: reopened })
    await publishUi({ type: 'site_changed', data: { kind: 'road' } })
  }
  await setWeather('cerah', actor)
  // operator pilihan control room yang belum login tidak ikut ke demo berikutnya
  await Promise.all(masterFiles.units().map((u) => clearExpectedOperator(u.id)))
  await sendSim({ cmd: 'reset' })
  // perintah yang dibuat selama reset berjalan dibuang simulator, jadi `sent` selamanya. Sesudah `reset` terkirim (bukan
  // di akhir transaksi) supaya semua yang sempat dibuang pasti sudah tersimpan dan ikut dibatalkan
  for (const o of await cancelOpenOrders(sql)) await dispatch.announceCancelled(o, actor, at)
  await publishOps({ type: 'demo_reset', ts: at.toISOString(), actor })
  await publishUi({ type: 'order_updated', data: { kind: 'reset' } })
  await publishUi({ type: 'site_changed', data: { kind: 'fleets' } })
  await publishUi({ type: 'site_changed', data: { kind: 'geofence' } })
  return { reset: true, breakdowns: openBd.length }
}
