import 'server-only'
import { insertBreakdown } from '@fms/db'
import { KEYS, type UnitLive } from '@fms/shared'
import { tr } from '@/lib/i18n'
import { db } from '../../db'
import { Errors } from '../../http'
import { publishOps, publishUi, sendSim } from '../../ops'
import { redis } from '../../redis'
import { updateAlertStatus } from '../alerts/alerts.repository'
import { siteNow } from '../units/units.controller'
import {
  alertIdForBreakdown,
  appendDescription,
  type BreakdownDto,
  categories,
  categoryExists,
  getBreakdown,
  listBoard,
  openBreakdownForUnit,
  setCategoryCode,
  setHmManual,
  setReadyEta,
  setStatus,
} from './breakdowns.repository'
import type { CreateBreakdownInput, UpdateBreakdownInput } from './breakdowns.schema'

/** Posisi & label lokasi terakhir unit dari snapshot live (worker sudah menghitung labelnya). */
export async function livePosition(
  unitId: string,
): Promise<{ lon: number; lat: number; loc: string | null; hm: number | null } | null> {
  const raw = await redis().get(KEYS.liveUnit(unitId))
  if (!raw) return null
  const u = JSON.parse(raw) as UnitLive
  return { lon: u.lon, lat: u.lat, loc: u.loc ?? null, hm: u.hm ?? null }
}

export async function board() {
  const now = await siteNow()
  const [items, cats] = await Promise.all([listBoard(new Date(now.getTime() - 24 * 3_600_000)), categories()])
  return { items, categories: cats, now: now.toISOString() }
}

/** Laporan yang sama dikirim lagi (balasan pertama hilang): unit, operator, dan kategori sama, jamnya berdekatan. */
const SAME_REPORT_MS = 120_000

/**
 * Dispatcher melapor breakdown atas nama unit (mis. ditelepon operator). `queuedAt` = kiriman tertunda tablet: jam
 * operator melapor. shortcut: posisi dan HM tetap dari saat laporan masuk, ganti ke jejak telemetri kalau perlu persis.
 */
export async function create(
  input: CreateBreakdownInput,
  actor: string,
  source: 'dispatcher' | 'tablet' = 'dispatcher',
  operatorId: string | null = null,
  queuedAt?: Date,
) {
  if (!(await categoryExists(input.categoryCode)))
    throw Errors.badRequest(tr('Kategori breakdown tidak dikenal.'))
  const stillOpen = () =>
    Errors.conflict(
      tr('{0} masih punya breakdown yang belum selesai. Perbarui laporan yang ada.', input.unitId),
    )
  const openId = await openBreakdownForUnit(input.unitId)
  if (openId) {
    const open = queuedAt ? await getBreakdown(openId) : null
    const same =
      open?.operatorId === operatorId &&
      open.categoryCode === input.categoryCode &&
      Math.abs(Date.parse(open.reportedAt) - (queuedAt?.getTime() ?? 0)) < SAME_REPORT_MS
    if (!open || !same) throw stillOpen()
    // baris sudah ada, tapi event-nya bisa gagal terkirim waktu itu: tegaskan lagi (worker membuang yang kembar)
    await announce(open.id, new Date(open.reportedAt), input, actor, open)
    return open
  }
  const pos = await livePosition(input.unitId)
  const at = queuedAt ?? (await siteNow())
  const id = await insertBreakdown(db(), {
    unitId: input.unitId,
    operatorId,
    categoryCode: input.categoryCode,
    description: input.note ?? null,
    source,
    locationLabel: pos?.loc ?? null,
    lon: pos?.lon ?? null,
    lat: pos?.lat ?? null,
    reportedAt: at,
    hm: pos?.hm ?? null,
  })
  // laporan lain untuk unit ini masuk di antara cek dan simpan
  if (id === null) throw stillOpen()
  await announce(id, at, input, actor, pos)
  return (await getBreakdown(id)) as BreakdownDto
}

/** Worker membuat alert dan mengubah status unit; simulator membuat unit berhenti. */
async function announce(
  id: number,
  at: Date,
  input: CreateBreakdownInput,
  actor: string,
  pos: { lon: number | null; lat: number | null } | null,
): Promise<void> {
  await publishOps({
    type: 'breakdown_reported',
    ts: at.toISOString(),
    actor,
    unitId: input.unitId,
    breakdownId: id,
    categoryCode: input.categoryCode,
    note: input.note ?? null,
    lon: pos?.lon ?? null,
    lat: pos?.lat ?? null,
  })
  await sendSim({ cmd: 'breakdown', unitId: input.unitId, categoryCode: input.categoryCode })
}

/**
 * Pastikan unit breakdown dengan keterangan `note`. Belum ada breakdown terbuka: buat baru (sama dengan
 * `create`). Sudah ada: keterangan ditambahkan ke breakdown itu dan status breakdown ditegaskan ulang ke
 * worker & simulator (status unit bisa sempat tertimpa, mis. simulator memulihkan state lama).
 */
export async function ensureForUnit(
  input: CreateBreakdownInput & { note: string },
  actor: string,
  source: 'dispatcher' | 'tablet',
  operatorId: string | null,
): Promise<number> {
  const open = await openBreakdownForUnit(input.unitId)
  if (!open) return (await create(input, actor, source, operatorId)).id
  await appendDescription(open, input.note)
  const at = await siteNow()
  await publishOps({
    type: 'status_set',
    ts: at.toISOString(),
    actor,
    unitId: input.unitId,
    status: 'breakdown',
    reasonCode: null,
    source: source === 'dispatcher' ? 'dispatcher' : 'tablet',
  })
  await sendSim({ cmd: 'breakdown', unitId: input.unitId, categoryCode: input.categoryCode })
  return open
}

const STAGE_ORDER: BreakdownDto['status'][] = [
  'reported',
  'acknowledged',
  'mechanic_dispatched',
  'in_repair',
  'resolved',
]

export async function update(id: number, input: UpdateBreakdownInput, actor: string) {
  const b = await getBreakdown(id)
  if (!b) throw Errors.notFound('Breakdown')
  if (input.action === 'set_category') return setCategory(b, input.categoryCode)
  if (input.action === 'set_hm') return setHm(b, input.hmAtReport, input.hmAtResolve, actor)
  if (b.status === 'resolved') throw Errors.conflict(tr('Breakdown ini sudah selesai.'))
  const at = await siteNow()
  if (input.action === 'set_eta') return setEta(b, new Date(input.etaAt), actor, at)
  const next: BreakdownDto['status'] =
    input.action === 'acknowledge'
      ? 'acknowledged'
      : input.action === 'dispatch'
        ? 'mechanic_dispatched'
        : input.action === 'start_repair'
          ? 'in_repair'
          : 'resolved'
  if (input.action === 'dispatch' && b.status === 'in_repair') {
    throw Errors.conflict(
      tr(
        '{0} sudah mulai memperbaiki {1}. Mekanik tidak bisa diganti selama perbaikan berjalan.',
        b.assignedTo ?? tr('Mekanik'),
        b.unitId,
      ),
    )
  }
  if (STAGE_ORDER.indexOf(next) < STAGE_ORDER.indexOf(b.status)) {
    throw Errors.conflict(tr('Tahap ini sudah lewat. Muat ulang papan untuk melihat status terbaru.'))
  }
  // ganti mekanik selagi masih di jalan (sebelum perbaikan mulai)
  const reassignFrom =
    input.action === 'dispatch' && b.status === 'mechanic_dispatched' ? b.assignedTo : undefined
  if (input.action === 'dispatch' && reassignFrom === input.assignee) {
    throw Errors.conflict(tr('{0} sudah ditugaskan ke breakdown ini. Pilih mekanik lain.', input.assignee))
  }

  if (next === 'resolved') {
    // operator bertablet login lagi + P2H setelah perbaikan; harus sebelum event resolved (worker baca status sesi).
    // import dinamis: tablet.service sudah mengimpor modul ini
    const { endSessionsAfterRepair } = await import('../tablet/tablet.service')
    await endSessionsAfterRepair({ unitId: b.unitId, at, actor })
    // worker menutup breakdown + alert dan mengembalikan status unit; simulator unit jalan lagi
    await publishOps({
      type: 'breakdown_updated',
      ts: at.toISOString(),
      actor,
      unitId: b.unitId,
      breakdownId: id,
      status: 'resolved',
    })
    await sendSim({ cmd: 'repair', unitId: b.unitId })
    if (b.assignedTo && /^LV-\d{2}$/.test(b.assignedTo)) {
      await sendSim({ cmd: 'go_to', unitId: b.assignedTo, nodeId: 'WS', onArrive: 'standby' })
    }
  } else {
    const written = await setStatus(
      id,
      next,
      at,
      { assignedTo: input.action === 'dispatch' ? input.assignee : undefined, acknowledgedBy: actor },
      { status: b.status, assignedTo: b.assignedTo },
    )
    // yang pertama menang: yang kalah dapat 409 sebelum ada perintah ke simulator (dua LV jalan, tahap mundur)
    if (!written)
      throw Errors.conflict(
        tr('Breakdown ini baru saja diubah. Muat ulang papan untuk melihat status terbaru.'),
      )
    if (input.action === 'dispatch' && /^LV-\d{2}$/.test(input.assignee) && b.lon != null && b.lat != null) {
      await sendSim({
        cmd: 'go_to',
        unitId: input.assignee,
        lon: b.lon,
        lat: b.lat,
        breakdownId: id,
        onArrive: 'standby',
      })
    }
    // mekanik lama yang diganti kembali ke workshop
    if (reassignFrom && /^LV-\d{2}$/.test(reassignFrom)) {
      await sendSim({ cmd: 'go_to', unitId: reassignFrom, nodeId: 'WS', onArrive: 'standby' })
    }
    await publishUi({ type: 'breakdown_updated', data: { id, unitId: b.unitId, status: next } }, b.unitId)
    // alert breakdown ikut maju: diterima / ditangani
    const alertId = await alertIdForBreakdown(id)
    if (alertId) {
      const note =
        input.action !== 'dispatch'
          ? null
          : reassignFrom
            ? `Mekanik diganti dari ${reassignFrom} ke ${input.assignee}`
            : `Mekanik ${input.assignee} ditugaskan`
      const updated = await updateAlertStatus(
        alertId,
        input.action === 'acknowledge' ? 'acknowledged' : 'in_progress',
        input.action === 'acknowledge' ? 'acknowledged' : 'assigned',
        actor,
        at,
        note,
      )
      if (updated) await publishUi({ type: 'alert_updated', data: updated })
    }
  }
  return { id, status: next }
}

/** Estimasi ready paling jauh dari sekarang (perbaikan lebih lama biasanya jadi Maintenance terjadwal). */
const ETA_MAX_MS = 7 * 86_400_000

/**
 * Dispatcher mengisi estimasi unit ready setelah info mekanik. Status breakdown tidak berubah. Papan Breakdown di
 * control room lain ikut diperbarui lewat event breakdown_updated (tanpa `status`, jadi tablet tidak memunculkan
 * kabar tahap).
 */
export async function setEta(b: BreakdownDto, eta: Date, actor: string, at: Date) {
  if (eta.getTime() <= at.getTime()) {
    throw Errors.badRequest(tr('Estimasi ready harus setelah jam sekarang. Pilih jam lain.'))
  }
  if (eta.getTime() - at.getTime() > ETA_MAX_MS) {
    throw Errors.badRequest(tr('Estimasi ready paling lama 7 hari dari sekarang.'))
  }
  await setReadyEta(b.id, eta, actor, at)
  await publishUi({ type: 'breakdown_updated', data: { id: b.id, unitId: b.unitId, kind: 'eta' } }, b.unitId)
  return { id: b.id, status: b.status, readyEtaAt: eta.toISOString() }
}

/**
 * Kategori breakdown dipilih belakangan oleh dispatcher/mekanik (laporan tablet tanpa kategori masuk sebagai B09),
 * boleh dikoreksi setelah selesai supaya pareto per kategori benar. Event tanpa `status`: tablet tidak memunculkan kabar.
 */
export async function setCategory(b: BreakdownDto, categoryCode: string) {
  if (!(await categoryExists(categoryCode))) throw Errors.badRequest(tr('Kategori breakdown tidak dikenal.'))
  await setCategoryCode(b.id, categoryCode)
  await publishUi(
    { type: 'breakdown_updated', data: { id: b.id, unitId: b.unitId, kind: 'category' } },
    b.unitId,
  )
  return { id: b.id, status: b.status, categoryCode }
}

/**
 * HM lapor/selesai diisi atau dikoreksi manual (unit yang HM-nya belum otomatis). Boleh setelah selesai; HM selesai
 * cuma bisa diisi kalau breakdown sudah selesai (sebelum itu worker yang mengisi dari telemetri).
 */
export async function setHm(
  b: BreakdownDto,
  report: number | null,
  resolve: number | null | undefined,
  actor: string,
) {
  if (resolve != null && b.status !== 'resolved') {
    throw Errors.badRequest(tr('HM selesai bisa diisi setelah breakdown diselesaikan.'))
  }
  const end = resolve === undefined ? b.hmAtResolve : resolve
  if (report != null && end != null && end < report) {
    throw Errors.badRequest(tr('HM selesai tidak boleh lebih kecil dari HM lapor. Periksa lagi angkanya.'))
  }
  await setHmManual(b.id, { report, resolve }, actor, await siteNow())
  await publishUi({ type: 'breakdown_updated', data: { id: b.id, unitId: b.unitId, kind: 'hm' } }, b.unitId)
  return { id: b.id, status: b.status, hmAtReport: report, hmAtResolve: end, hmSource: 'manual' as const }
}

/** Saran otomatis penugasan mekanik: LV mekanik terdekat (dipakai papan & SCN-01). */
export async function mechanicSuggestion(id: number) {
  const b = await getBreakdown(id)
  if (!b || b.lon == null || b.lat == null) return null
  const lv = await livePosition('LV-02')
  if (!lv) return { assignee: 'LV-02', distanceM: null }
  const d = Math.hypot((lv.lon - b.lon) * 111_320, (lv.lat - b.lat) * 110_574)
  return { assignee: 'LV-02', distanceM: Math.round(d) }
}
