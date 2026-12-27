import 'server-only'
import { NextResponse } from 'next/server'
import { requireAccess } from '../../auth/guard'
import * as service from './preview.service'

/** `GET /<site>/api/site/preview`: bentuk peta untuk kartu Semua site. Cache 5 menit. */
export async function previewController() {
  await requireAccess()
  return NextResponse.json(
    { data: await service.preview() },
    { headers: { 'cache-control': 'private, max-age=300' } },
  )
}
