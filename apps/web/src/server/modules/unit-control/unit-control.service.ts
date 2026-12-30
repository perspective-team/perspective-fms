import 'server-only'
import { type Db, openSessions } from '@fms/db'
import { tr } from '@/lib/i18n'
import { db } from '../../db'
import { Errors } from '../../http'
import { logger } from '../../logger'
import { publishOps, publishUi, sendSim } from '../../ops'
import { openBreakdownForUnit } from '../breakdowns/breakdowns.repository'
import { sendFromDispatcher } from '../chat/chat.service'
import { audit } from '../master/master.repository'
import { clearExpectedOperator, setExpectedOperator } from '../tablet/expected-operator'
import { delayCode, lockLogin, operatorForLogin, p2hInfo, unitHasTablet } from '../tablet/tablet.repository'
import { closeWithSummary } from '../tablet/tablet.service'
import { holdUnit, notifyOperatorChanged } from '../tablet/tablet-hold'
import { liveUnit } from '../units/live.service'
import { siteNow } from '../units/units.controller'
import { unitActive } from '../units/units.repository'
import type { SetHmInput, SetOperatorInput, SetStatusInput } from './unit-control.schema'

async function requireUnit(unitId: string) {
  if (!(await unitActive(unitId))) throw Errors.notFound(tr('Unit {0}', unitId))
}

/** Pemberitahuan ke tablet lewat pesan biasa. Perubahannya sudah berlaku, jadi gagal kirim cuma dicatat. */
async function tellTablet(unitId: string, body: string, actor: string) {
  await sendFromDispatcher(`unit:${unitId}`, { body }, actor).catch((err) =>
    logger.warn({ err, unitId }, 'pesan perubahan dari control room gagal dikirim ke tablet'),
  )
}

/** Status unit diubah dari control room: langsung berlaku, tercatat, dan operator diberi tahu lewat tablet. */
export async function setStatus(unitId: string, input: SetStatusInput, actor: string) {
  await requireUnit(unitId)
  if (await openBreakdownForUnit(unitId)) {
    throw Errors.conflict(tr('Unit masih breakdown. Selesaikan dulu di papan Breakdown.'))
  }
  const now = await liveUnit(unitId)
  const reasonCode = input.status === 'operating' ? null : input.reasonCode
  let label = 'Operasi'
  if (input.status === 'operating') {
    // Operasi dari control room tidak boleh melewati P2H
    const [session] = await openSessions(db(), { unitId, source: 'tablet' })
    const p2h = session ? await p2hInfo(session.id, unitId) : null
    if (p2h && !p2h.done) {
      throw Errors.conflict(tr('Operator belum mengirim P2H. Unit baru bisa Operasi setelah P2H dikirim.'))
    }
    if (p2h?.blocked === 'failed') {
      throw Errors.conflict(tr('P2H operator tidak lolos. Unit tidak boleh Operasi sebelum diperbaiki.'))
    }
    if (p2h?.blocked) {
      throw Errors.conflict(tr('P2H operator belum disetujui. Unit baru bisa Operasi setelah P2H disetujui.'))
    }
    if (!session && !now?.loggedIn && (await unitHasTablet(unitId))) {
      throw Errors.conflict(tr('Belum ada operator yang login di unit ini. Pilih operatornya dulu.'))
    }
  } else {
    const code = await delayCode(input.reasonCode)
    if (code?.category !== input.status) {
      throw Errors.badRequest(tr('Alasan tidak cocok dengan status yang dipilih.'))
    }
    label = `${input.status === 'standby' ? 'Standby' : 'Delay'}, ${code.name}`
  }
  if (now?.st === input.status && (now.rs ?? null) === reasonCode) {
    throw Errors.conflict(tr('Status unit ini sudah sama. Tidak ada yang diubah.'))
  }
  const at = await siteNow()
  await audit(db(), actor, 'unit_status_set', 'unit', unitId, {
    from: { status: now?.st ?? null, reasonCode: now?.rs ?? null },
    to: { status: input.status, reasonCode },
    reason: input.note || null,
  })
  await publishOps({
    type: 'status_set',
    ts: at.toISOString(),
    actor,
    unitId,
    status: input.status,
    reasonCode,
    source: 'dispatcher',
    eventId: crypto.randomUUID(),
  })
  await sendSim({ cmd: 'set_status', unitId, status: input.status, reasonCode })
  await tellTablet(
    unitId,
    `Status unit diubah control room menjadi ${label}.${input.note ? ` Catatan: ${input.note}` : ''}`,
    actor,
  )
  return { status: input.status, reasonCode }
}

/**
 * Operator dipilih dari control room. Unit bertablet: sesi lama ditutup dan unit ditahan sampai operator pilihan
 * login (PIN + P2H tetap wajib). Unit yang dijalankan operator tiruan simulator: operatornya langsung berganti.
 */
export async function setOperator(unitId: string, input: SetOperatorInput, actor: string) {
  await requireUnit(unitId)
  const op = await operatorForLogin(input.operatorId)
  if (!op?.isActive) throw Errors.badRequest(tr('Operator ini tidak aktif. Pilih operator lain.'))
  const hasTablet = await unitHasTablet(unitId)
  const at = await siteNow()
  const result = await db().begin(async (tx) => {
    const sql = tx as unknown as Db
    await lockLogin(sql, unitId, op.id)
    const open = await openSessions(sql, { unitId })
    if (open.some((s) => s.operatorId === op.id)) {
      throw Errors.conflict(tr('{0} sudah login di unit ini.', op.name))
    }
    const tablet = open.find((s) => s.source === 'tablet')
    const sim = !tablet && open.some((s) => s.source === 'sim')
    if (!sim && !hasTablet) {
      throw Errors.conflict(tr('Unit ini tidak punya tablet. Atur operatornya di Master Data.'))
    }
    // unit yang ditinggalkan operator tiruan tetap jalan tanpa sesi, jadi operator yang sedang bekerja tidak dipindah
    const [elsewhere] = sim ? await openSessions(sql, { operatorId: op.id }) : []
    if (elsewhere) {
      throw Errors.conflict(
        tr('{0} sedang login di unit {1}. Pilih operator lain.', op.name, elsewhere.unitId),
      )
    }
    if (tablet) {
      await closeWithSummary({ session: tablet, at, reason: 'replaced', hm: null, hmSource: null }, sql)
    }
    await audit(tx, actor, 'unit_operator_set', 'unit', unitId, {
      from: open[0]?.operatorId ?? null,
      to: op.id,
      reason: input.reason || null,
    })
    return { sim, closed: !!tablet }
  })
  if (result.sim) {
    await clearExpectedOperator(unitId)
    await publishOps({
      type: 'sim_operator_session',
      ts: at.toISOString(),
      actor,
      unitId,
      operatorId: op.id,
      action: 'login',
    })
    return { waitingLogin: false }
  }
  await setExpectedOperator(unitId, op.id)
  if (result.closed) await holdUnit({ unitId, actor, at })
  else await notifyOperatorChanged({ unitId, at })
  await tellTablet(
    unitId,
    `Control room memilih ${op.name} untuk unit ini. Masuk dengan PIN lalu isi P2H.`,
    actor,
  )
  return { waitingLogin: true }
}

/** HM dibetulkan: selisihnya disimpan di unit dan ditambahkan worker ke setiap HM dari alat. */
export async function setHm(unitId: string, input: SetHmInput, actor: string) {
  await requireUnit(unitId)
  const liveHm = (await liveUnit(unitId))?.hm
  if (liveHm == null) {
    throw Errors.conflict(
      tr('Unit ini belum mengirim HM. Betulkan HM sesi operatornya di halaman Koreksi & tutup shift.'),
    )
  }
  const current = Math.round(liveHm * 10) / 10
  // shortcut: selisih dihitung dari HM live yang digeser worker sesaat kemudian, dua koreksi dalam ~1 detik bisa
  // bertumpuk; simpan HM mentah kalau terjadi
  const delta = Math.round((input.hm - current) * 10) / 10
  if (delta === 0) throw Errors.conflict(tr('HM sudah sama. Tidak ada yang diubah.'))
  const at = await siteNow()
  await db().begin(async (tx) => {
    await tx`
      UPDATE unit SET hm_offset = hm_offset + ${delta}, hm_set = ${input.hm}, hm_set_at = ${at} WHERE id = ${unitId}`
    // HM awal operator yang sedang login ikut turun kalau diambil dari angka yang salah, kalau tidak Shift selesai
    // menolak HM meter yang benar
    await tx`
      UPDATE operator_session SET hm_login = greatest(0, least(hm_login + ${delta}, ${input.hm}))
      WHERE unit_id = ${unitId} AND logout_at IS NULL AND hm_login > ${input.hm}`
    await audit(tx, actor, 'unit_hm_set', 'unit', unitId, {
      from: current,
      to: input.hm,
      reason: input.reason || null,
    })
  })
  await publishOps({ type: 'units_changed', ts: at.toISOString(), actor, unitId })
  await publishUi({ type: 'site_changed', data: { kind: 'cutover' } })
  return { hm: input.hm }
}
