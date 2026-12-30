import 'server-only'
import { NextResponse } from 'next/server'
import { tr } from '@/lib/i18n'
import { masterKeyParam, operatorProfileSchema, PHOTO_MAX_BYTES, photoProblem } from '@/lib/master-records'
import { requireAccess } from '../../auth/guard'
import { Errors, ok, parseJson } from '../../http'
import { xlsxResponse } from '../reports/excel'
import * as service from './operators.service'
import { exportOperators, operatorExportQuery } from './operators-export'

const key = (raw: string) => masterKeyParam.parse(raw).toUpperCase()

/** GET /api/operators: daftar menu Operator. `format=xlsx` = Excel sesuai pencarian, filter, dan urutan di layar. */
export async function listController(req: Request) {
  await requireAccess('operators', 'master')
  const raw = Object.fromEntries(new URL(req.url).searchParams)
  if (raw.format === 'xlsx') {
    const { file, filename } = await exportOperators(operatorExportQuery.parse(raw))
    return xlsxResponse(file, filename)
  }
  return ok(await service.list())
}

/** PATCH /api/operators/:id { name, employeeNo }. Ubah data = hak Master Data, sama dengan form Operator di sana. */
export async function updateController(req: Request, raw: string) {
  const user = await requireAccess('master')
  return ok(await service.updateProfile(key(raw), await parseJson(req, operatorProfileSchema), user.userId))
}

/** GET /api/operators/:id/photo: gambar. URL memakai `?v=<photoUpdatedAt>`, jadi aman di-cache lama. */
export async function photoController(raw: string) {
  await requireAccess()
  return photoResponse(await service.photo(key(raw)))
}

/** Respon gambar foto operator, dipakai juga GET /api/tablet/photo. */
export function photoResponse(p: Awaited<ReturnType<typeof service.photo>>) {
  return new NextResponse(new Uint8Array(p.photo), {
    headers: {
      'Content-Type': p.photoMime,
      'Cache-Control': 'private, max-age=86400',
      'Last-Modified': p.photoUpdatedAt.toUTCString(),
    },
  })
}

/** PUT /api/operators/:id/photo, body = file gambar mentah, Content-Type = jenisnya. */
export async function putPhotoController(req: Request, raw: string) {
  const user = await requireAccess('master')
  const id = key(raw)
  const mime = (req.headers.get('content-type') ?? '').split(';')[0]?.trim() ?? ''
  const declared = Number(req.headers.get('content-length') ?? 0)
  // tolak sebelum membaca body kalau jelas kebesaran
  const early = photoProblem(mime, declared > PHOTO_MAX_BYTES ? declared : 1)
  if (early) throw Errors.badRequest(tr(early))
  const bytes = Buffer.from(await req.arrayBuffer())
  return ok(await service.setPhoto(id, bytes, mime, user.userId))
}

/** DELETE /api/operators/:id/photo: kembali ke inisial. */
export async function deletePhotoController(raw: string) {
  const user = await requireAccess('master')
  return ok(await service.removePhoto(key(raw), user.userId))
}
