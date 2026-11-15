import 'server-only'
import { masterFiles } from '@fms/shared/master'
import bcrypt from 'bcryptjs'
import { tr } from '@/lib/i18n'
import type {
  DelayCodeCreateInput,
  DelayCodeUpdateInput,
  OperatorCreateInput,
  OperatorUpdateInput,
  QuickMessageCreateInput,
  QuickMessageUpdateInput,
  UnitCreateInput,
  UnitUpdateInput,
} from '@/lib/master-records'
import { afterCommit } from '../../after-commit'
import { db, type Tx } from '../../db'
import { AppError, Errors } from '../../http'
import { publishOps } from '../../ops'
import { nikTaken } from '../operators/operators.service'
import { siteNow } from '../units/units.controller'
import * as repo from './master.repository'

/**
 * CRUD Master Data: Unit, Operator, Kode delay, Pesan cepat. Pola sama dengan modul material: transaksi,
 * audit_log, hapus cuma kalau aman. Data bawaan site (data/master/*.json) dipakai simulator, skenario demo,
 * dan worker, jadi tidak bisa dihapus: nonaktifkan saja.
 */

const isFkViolation = (e: unknown) => (e as { code?: string } | null)?.code === '23503'

const builtIn = {
  unit: () => new Set(masterFiles.units().map((u) => u.id)),
  operator: () => {
    const o = masterFiles.operators()
    return new Set([...o.operators, ...o.staff].map((x) => x.id))
  },
  delay: () => new Set(masterFiles.delayCodes().map((c) => c.code)),
  quick: () => new Set(Object.values(masterFiles.quickMessages()).flatMap((l) => l.map((q) => q.code))),
}

const exists = (what: string) =>
  new AppError(409, 'MASTER_EXISTS', tr('Kode {0} sudah dipakai. Pakai kode lain.', what))
const builtInError = (what: string) =>
  new AppError(
    409,
    'MASTER_BUILT_IN',
    tr(
      '{0} data bawaan site, dipakai simulator dan skenario demo. Tidak bisa dihapus, nonaktifkan saja.',
      what,
    ),
  )
const inUse = (what: string) =>
  new AppError(
    409,
    'MASTER_IN_USE',
    tr('{0} tidak bisa dihapus karena sudah punya riwayat. Nonaktifkan saja.', what),
  )

/** Jalankan DELETE dalam transaksi; FK dari riwayat (ritase, status, chat, sesi) jadi 409 yang jelas. */
async function safeDelete(what: string, fn: (tx: Tx) => Promise<boolean>): Promise<void> {
  try {
    await db().begin(async (tx) => {
      if (!(await fn(tx))) throw Errors.notFound(what)
    })
  } catch (e) {
    if (isFkViolation(e)) throw inUse(what)
    throw e
  }
}

/** Kunci baris lalu cek versi: form dibuka sebelum admin lain menyimpan = 409, bukan menimpa diam-diam. */
async function checkVersion(tx: Tx, table: 'unit' | 'operator', id: string, expect: string | undefined) {
  if (!expect) return
  const cur = await repo.lockVersion(tx, table, id)
  if (cur && cur.getTime() !== new Date(expect).getTime())
    throw new AppError(
      409,
      'MASTER_STALE',
      tr('Data {0} baru diubah pengguna lain. Muat ulang lalu ulangi perubahan.', id),
    )
}

// ---------------------------------------------------------------- unit ---
/** Worker memuat ulang daftar unit: unit baru terlacak dari sampel pertama, ganti model langsung berlaku. */
async function announceUnit(unitId: string, actor: string): Promise<void> {
  await afterCommit('kabar unit', async () =>
    publishOps({ type: 'units_changed', ts: (await siteNow()).toISOString(), actor, unitId }),
  )
}

async function unitClass(tx: Tx, modelId: string): Promise<string> {
  const cls = await repo.modelClass(tx, modelId)
  if (!cls)
    throw new AppError(
      400,
      'MASTER_MODEL_UNKNOWN',
      tr('Model {0} tidak dikenal. Muat ulang halaman lalu pilih model dari daftar.', modelId),
    )
  return cls
}

async function checkUnitDeactivate(tx: Tx, id: string): Promise<void> {
  const fleets = await repo.activeFleetsOfLoader(tx, id)
  if (fleets.length > 0)
    throw new AppError(
      409,
      'UNIT_LOADER_ACTIVE',
      tr('{0} masih alat muat {1} yang aktif. Ganti alat muat di Setting fleet dulu.', id, fleets.join(', ')),
    )
  const s = await repo.openSession(tx, 'unit', id)
  if (s)
    throw new AppError(
      409,
      'UNIT_IN_SESSION',
      tr('{0} sedang dipakai operator {1} di tablet. Minta operator Shift selesai dulu.', id, s.operatorId),
    )
}

export async function createUnit(input: UnitCreateInput, actor: string): Promise<{ id: string }> {
  await db().begin(async (tx) => {
    if (await repo.exists(tx, 'unit', input.id)) throw exists(input.id)
    await repo.insertUnit(tx, input, await unitClass(tx, input.modelId))
    await repo.audit(tx, actor, 'unit_create', 'unit', input.id, { ...input })
  })
  await announceUnit(input.id, actor)
  return { id: input.id }
}

export async function updateUnit(id: string, input: UnitUpdateInput, actor: string): Promise<{ id: string }> {
  await db().begin(async (tx) => {
    await checkVersion(tx, 'unit', id, input.expectUpdatedAt)
    if (!input.isActive) await checkUnitDeactivate(tx, id)
    if (!(await repo.updateUnit(tx, id, input, await unitClass(tx, input.modelId))))
      throw Errors.notFound(tr('Unit {0}', id))
    await repo.audit(tx, actor, 'unit_update', 'unit', id, { ...input })
  })
  await announceUnit(id, actor)
  return { id }
}

export async function removeUnit(id: string, actor: string): Promise<{ id: string }> {
  if (builtIn.unit().has(id)) throw builtInError(id)
  await safeDelete(id, async (tx) => {
    const ok = await repo.deleteUnit(tx, id)
    if (ok) await repo.audit(tx, actor, 'unit_delete', 'unit', id, {})
    return ok
  })
  await announceUnit(id, actor)
  return { id }
}

// ------------------------------------------------------------ operator ---
export async function createOperator(input: OperatorCreateInput, actor: string): Promise<{ id: string }> {
  const pinHash = await bcrypt.hash(input.pin, 10)
  await db()
    .begin(async (tx) => {
      if (await repo.exists(tx, 'operator', input.id)) throw exists(input.id)
      await repo.insertOperator(tx, input, pinHash)
      const { pin: _pin, ...logged } = input
      await repo.audit(tx, actor, 'operator_create', 'operator', input.id, logged)
    })
    .catch((e) => {
      throw nikTaken(e, input.employeeNo) ?? e
    })
  return { id: input.id }
}

export async function updateOperator(
  id: string,
  input: OperatorUpdateInput,
  actor: string,
): Promise<{ id: string }> {
  const pinHash = input.pin ? await bcrypt.hash(input.pin, 10) : null
  await db()
    .begin(async (tx) => {
      await checkVersion(tx, 'operator', id, input.expectUpdatedAt)
      if (!input.isActive) {
        const s = await repo.openSession(tx, 'operator', id)
        if (s)
          throw new AppError(
            409,
            'OPERATOR_IN_SESSION',
            tr('{0} masih login di tablet {1}. Minta operator Shift selesai dulu.', id, s.unitId),
          )
      }
      if (!(await repo.updateOperator(tx, id, input, pinHash))) throw Errors.notFound(tr('Operator {0}', id))
      const { pin, ...logged } = input
      await repo.audit(tx, actor, 'operator_update', 'operator', id, { ...logged, pinChanged: !!pin })
    })
    .catch((e) => {
      throw nikTaken(e, input.employeeNo) ?? e
    })
  return { id }
}

export async function removeOperator(id: string, actor: string): Promise<{ id: string }> {
  if (builtIn.operator().has(id)) throw builtInError(id)
  await safeDelete(id, async (tx) => {
    const ok = await repo.deleteOperator(tx, id)
    if (ok) await repo.audit(tx, actor, 'operator_delete', 'operator', id, {})
    return ok
  })
  return { id }
}

// ---------------------------------------------------------- kode delay ---
export async function createDelayCode(input: DelayCodeCreateInput, actor: string): Promise<{ code: string }> {
  await db().begin(async (tx) => {
    if (await repo.exists(tx, 'delay_code', input.code)) throw exists(input.code)
    await repo.insertDelayCode(tx, input)
    await repo.audit(tx, actor, 'delay_code_create', 'delay_code', input.code, { ...input })
  })
  return { code: input.code }
}

export async function updateDelayCode(
  code: string,
  input: DelayCodeUpdateInput,
  actor: string,
): Promise<{ code: string }> {
  await db().begin(async (tx) => {
    if (!(await repo.updateDelayCode(tx, code, input))) throw Errors.notFound(tr('Kode delay {0}', code))
    await repo.audit(tx, actor, 'delay_code_update', 'delay_code', code, { ...input })
  })
  return { code }
}

export async function removeDelayCode(code: string, actor: string): Promise<{ code: string }> {
  if (builtIn.delay().has(code)) throw builtInError(code)
  await safeDelete(code, async (tx) => {
    const ok = await repo.deleteDelayCode(tx, code)
    if (ok) await repo.audit(tx, actor, 'delay_code_delete', 'delay_code', code, {})
    return ok
  })
  return { code }
}

// --------------------------------------------------------- pesan cepat ---
export async function createQuickMessage(
  input: QuickMessageCreateInput,
  actor: string,
): Promise<{ code: string }> {
  await db().begin(async (tx) => {
    if (await repo.exists(tx, 'quick_message', input.code)) throw exists(input.code)
    await repo.insertQuickMessage(tx, input)
    await repo.audit(tx, actor, 'quick_message_create', 'quick_message', input.code, { ...input })
  })
  return { code: input.code }
}

export async function updateQuickMessage(
  code: string,
  input: QuickMessageUpdateInput,
  actor: string,
): Promise<{ code: string }> {
  await db().begin(async (tx) => {
    if (!(await repo.updateQuickMessage(tx, code, input))) throw Errors.notFound(tr('Pesan cepat {0}', code))
    await repo.audit(tx, actor, 'quick_message_update', 'quick_message', code, { ...input })
  })
  return { code }
}

export async function removeQuickMessage(code: string, actor: string): Promise<{ code: string }> {
  if (builtIn.quick().has(code)) throw builtInError(code)
  await safeDelete(code, async (tx) => {
    const ok = await repo.deleteQuickMessage(tx, code)
    if (ok) await repo.audit(tx, actor, 'quick_message_delete', 'quick_message', code, {})
    return ok
  })
  return { code }
}

/** Pesan cepat aktif per arah (bentuk lama quick-messages.json: { operator_to_dispatcher: [...] }). */
export async function quickMessagesByKind(): Promise<Record<string, { code: string; text: string }[]>> {
  const out: Record<string, { code: string; text: string }[]> = {}
  for (const q of await repo.quickMessages(db(), true)) {
    out[q.kind] ??= []
    out[q.kind]?.push({ code: q.code, text: q.text })
  }
  return out
}
