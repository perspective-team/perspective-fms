import 'server-only'
import { tr } from '@/lib/i18n'
import { type OperatorProfileInput, photoProblem } from '@/lib/master-records'
import { db } from '../../db'
import { AppError, Errors } from '../../http'
import * as repo from './operators.repository'

/**
 * Menu Operator: daftar dengan foto, ubah nama + NIK, unggah/hapus foto. Foto sudah dikecilkan di browser,
 * server cuma cek jenis dan ukuran (tanpa library gambar).
 */

/** NIK bentrok dengan index unik `operator_employee_no_key` jadi 409 yang jelas. Dipakai juga Master Data. */
export function nikTaken(e: unknown, nik: string | null): AppError | null {
  const err = e as { code?: string; constraint_name?: string } | null
  if (err?.code !== '23505' || err.constraint_name !== 'operator_employee_no_key') return null
  return new AppError(
    409,
    'NIK_TAKEN',
    tr('NIK {0} sudah dipakai operator lain. Cek lagi NIK-nya.', nik ?? ''),
  )
}

export async function list() {
  const rows = await repo.list()
  return rows.map(({ photoUpdatedAt, updatedAt, ...r }) => ({
    ...r,
    photoUpdatedAt: photoUpdatedAt?.toISOString() ?? null,
    updatedAt: updatedAt?.toISOString() ?? null,
  }))
}

export async function photo(id: string) {
  const p = await repo.photo(id)
  if (!p) throw Errors.notFound(tr('Foto operator {0}', id))
  return p
}

export async function updateProfile(id: string, input: OperatorProfileInput, actor: string) {
  try {
    await db().begin(async (tx) => {
      if (!(await repo.updateProfile(tx, id, input))) throw Errors.notFound(tr('Operator {0}', id))
      await repo.audit(tx, actor, 'operator_profile_update', id, input)
    })
  } catch (e) {
    throw nikTaken(e, input.employeeNo) ?? e
  }
  return { id }
}

export async function setPhoto(id: string, bytes: Buffer, mime: string, actor: string) {
  const problem = photoProblem(mime, bytes.length)
  if (problem) throw Errors.badRequest(tr(problem))
  return savePhoto(id, bytes, mime, actor)
}

export async function removePhoto(id: string, actor: string) {
  return savePhoto(id, null, null, actor)
}

async function savePhoto(id: string, bytes: Buffer | null, mime: string | null, actor: string) {
  const r = await db().begin(async (tx) => {
    const res = await repo.setPhoto(tx, id, bytes, mime)
    if (!res) throw Errors.notFound(tr('Operator {0}', id))
    await repo.audit(tx, actor, bytes ? 'operator_photo_update' : 'operator_photo_delete', id, {
      bytes: bytes?.length ?? 0,
      mime,
    })
    return res
  })
  return { id, photoUpdatedAt: r.photoUpdatedAt?.toISOString() ?? null }
}
