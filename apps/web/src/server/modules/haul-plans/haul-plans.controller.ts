import 'server-only'
import { tr } from '@/lib/i18n'
import { requireAccess } from '../../auth/guard'
import { AppError, Errors, ok, parseJson } from '../../http'
import { haulGroupSchema, importHaulPlansSchema } from './haul-plans.schema'
import * as service from './haul-plans.service'

const MAX_BYTES = 2 * 1024 * 1024

/** Dibaca Pengaturan dan tabel 12 bulan di Performance. */
export async function listController() {
  await requireAccess('settings', 'performance')
  return ok(await service.list())
}

/** Pratinjau import (multipart: `file`, `group`). Tidak menulis apa pun. */
export async function previewController(req: Request) {
  await requireAccess('settings')
  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) throw Errors.badRequest(tr('Pilih file Excel dulu.'))
  if (file.size > MAX_BYTES) throw new AppError(413, 'HAUL_PLAN_TOO_BIG', tr('File lebih dari 2 MB.'))
  const group = haulGroupSchema.parse(form?.get('group'))
  return ok(await service.preview(group, await file.arrayBuffer()))
}

export async function saveController(req: Request) {
  const user = await requireAccess('settings')
  return ok(await service.save(await parseJson(req, importHaulPlansSchema), user.userId))
}
