import 'server-only'
import { siteDate } from '@fms/domain'
import type { AlertLite, BuiltinRole } from '@fms/shared'
import { loadSiteConfig } from '@fms/shared/config'
import { SEV } from '@/components/alerts/severity'
import { tr, trData } from '@/lib/i18n'
import { matchesQuery } from '@/lib/matches-query'
import { ALERT_STATUS, ALERT_TYPE_LABEL } from '@/lib/status'
import { buildWorkbook, FMT } from '../reports/excel'
import { resolvePeriod } from '../reports/period'
import { siteNow } from '../units/units.controller'
import { listAlerts } from './alerts.repository'
import { alertWindow, EXPORT_MAX, type ListAlertsQuery, onlyOpen } from './alerts.schema'

/** Baris Excel alert, disaring kotak cari dengan aturan yang sama dengan layar. */
export const alertRows = (items: AlertLite[], search: string) =>
  items
    .filter((a) =>
      matchesQuery(
        search,
        a.unitId,
        trData(a.title),
        a.locationLabel && trData(a.locationLabel),
        ALERT_TYPE_LABEL[a.type],
      ),
    )
    .map((a) => ({
      at: new Date(a.createdAt),
      severity: SEV[a.severity].label,
      unit: a.unitId,
      type: ALERT_TYPE_LABEL[a.type],
      title: a.title,
      message: a.message,
      location: a.locationLabel,
      status: ALERT_STATUS[a.status],
    }))

/** Excel Fleet Update sesuai filter dan pencarian di layar, terbaru di atas. */
export async function exportAlerts(q: ListAlertsQuery, search: string, baseRole: BuiltinRole) {
  const now = await siteNow()
  const items = await listAlerts({ ...q, limit: EXPORT_MAX + 1 }, baseRole, alertWindow(q, now))
  const file = await buildWorkbook(
    'Fleet Update',
    onlyOpen(q) ? tr('semua yang belum selesai') : resolvePeriod(q, now).label,
    loadSiteConfig().site.name,
    [
      {
        name: 'Alert',
        note:
          items.length > EXPORT_MAX
            ? tr('Hanya {0} alert terbaru (batas export). Persempit periode atau filter.', EXPORT_MAX)
            : undefined,
        columns: [
          { header: tr('Waktu'), key: 'at', numFmt: FMT.dt, width: 18 },
          { header: tr('Tingkat'), key: 'severity', width: 12 },
          { header: 'Unit', key: 'unit', width: 12 },
          { header: tr('Tipe'), key: 'type', width: 22 },
          { header: tr('Kejadian'), key: 'title', width: 40 },
          { header: tr('Keterangan'), key: 'message', width: 50 },
          { header: tr('Lokasi'), key: 'location', width: 26 },
          { header: 'Status', key: 'status', width: 12 },
        ],
        rows: alertRows(items.slice(0, EXPORT_MAX), search),
      },
    ],
  )
  return { file, filename: `alert-${siteDate(now)}.xlsx` }
}
