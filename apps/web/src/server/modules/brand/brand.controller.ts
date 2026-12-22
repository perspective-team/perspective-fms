import 'server-only'
import { NextResponse } from 'next/server'
import { tr } from '@/lib/i18n'
import { Errors } from '../../http'
import * as service from './brand.service'

/**
 * `GET /api/brand/<file>`: logo, favicon, dan ikon merek aktif (data/brands). Tanpa login (halaman login dan
 * tablet sebelum masuk juga menampilkan logo). Cache 1 jam; URL membawa `?v=<merek>` jadi ganti merek langsung
 * memakai file baru.
 */
export async function brandFileController(file: string) {
  const found = service.brandFile(file)
  if (!found) throw Errors.notFound(tr('File logo'))
  return new NextResponse(new Uint8Array(found.body), {
    headers: { 'content-type': found.type, 'cache-control': 'public, max-age=3600' },
  })
}
