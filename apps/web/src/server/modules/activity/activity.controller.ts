import 'server-only'
import { siteDate } from '@fms/domain'
import { loadSiteConfig } from '@fms/shared/config'
import { NextResponse } from 'next/server'
import {
  type ActivityItem,
  actionLabel,
  activityDetail,
  deviceLabel,
  ipLabel,
  KIND_LABEL,
  roleLabel,
} from '@/lib/activity'
import { tr } from '@/lib/i18n'
import { requireAccess } from '../../auth/guard'
import { ok } from '../../http'
import { buildWorkbook, FMT } from '../reports/excel'
import { activityQuery, MAX_ROWS } from './activity.schema'
import * as service from './activity.service'

const params = (req: Request) => Object.fromEntries(new URL(req.url).searchParams)

const excelRow = (it: ActivityItem) => ({
  at: new Date(it.at),
  kind: KIND_LABEL[it.kind],
  name: it.actor?.name ?? '',
  username: it.actor?.id ?? (typeof it.data.username === 'string' ? it.data.username : ''),
  role: roleLabel(it.actor?.role),
  action: actionLabel(it.action),
  detail: activityDetail(it),
  ip: ipLabel(it.ip),
  device: deviceLabel(it.ua),
})

/** `GET /api/activity`: linimasa log aktivitas (cuma developer). `format=xlsx` = semua baris sesuai filter. */
export async function activityController(req: Request) {
  await requireAccess('activity')
  const raw = params(req)
  const xlsx = raw.format === 'xlsx'
  const q = activityQuery.parse({ ...raw, limit: xlsx ? MAX_ROWS : raw.limit })
  const data = await service.activity(q)
  if (!xlsx) return ok(data)

  const title = tr('Log aktivitas')
  const buf = await buildWorkbook(title, data.periodLabel, loadSiteConfig().site.name, [
    {
      name: title,
      note:
        data.total > data.items.length
          ? tr(
              '{0} dari {1} baris (batas export). Persempit periode atau filter.',
              data.items.length,
              data.total,
            )
          : undefined,
      columns: [
        { header: tr('Waktu'), key: 'at', numFmt: FMT.dt, width: 18 },
        { header: tr('Jenis'), key: 'kind', width: 14 },
        { header: tr('Nama'), key: 'name', width: 22 },
        { header: 'Username', key: 'username', width: 16 },
        { header: 'Role', key: 'role', width: 14 },
        { header: tr('Aksi'), key: 'action', width: 30 },
        { header: tr('Detail'), key: 'detail', width: 36 },
        { header: 'IP', key: 'ip', width: 16 },
        { header: tr('Perangkat'), key: 'device', width: 20 },
      ],
      rows: data.items.map(excelRow),
    },
  ])
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="log-aktivitas-${siteDate(new Date())}.xlsx"`,
      'Cache-Control': 'no-store',
    },
  })
}
