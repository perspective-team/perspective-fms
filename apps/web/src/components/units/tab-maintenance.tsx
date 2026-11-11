'use client'

import { fmtDateTime, fmtDuration, fmtNumber, fmtQty } from '@fms/domain'
import { ErrorState, LoadingRows } from '@/components/states/states'
import { tr } from '@/lib/i18n'
import { BREAKDOWN_STATUS } from '@/lib/status'
import type { UnitPeriod } from '@/lib/units'
import { useUnitTab } from '@/lib/units-queries'
import { cn } from '@/lib/utils'
import type { UnitMaintenance } from '@/server/modules/units/unit-tabs.service'
import { Stat, TableSection, TD, TH } from './tab-parts'

const hm = (n: number | null) => (n == null ? '-' : fmtNumber(n, 1))

/** Tab Perawatan: MTBF, MTTR, jumlah breakdown, dan tabel breakdown unit di periode ini. */
export function TabMaintenance({ unitId, period }: { unitId: string; period: UnitPeriod }) {
  const q = useUnitTab<UnitMaintenance>(unitId, 'maintenance', period)
  const d = q.data

  if (q.isPending) return <LoadingRows rows={6} />
  if (q.isError || !d)
    return (
      <ErrorState
        message={q.error?.message ?? tr('Data perawatan gagal dimuat')}
        onRetry={() => void q.refetch()}
      />
    )

  const { count, mtbfH, mttrH } = d.reliability
  // tabel bisa tetap berisi breakdown terbuka dari sebelum periode, jadi kartu menyebut "baru"
  const none = count === 0 ? tr('Belum ada breakdown baru di periode ini') : undefined

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-3">
        <Stat
          label="MTBF"
          value={fmtQty(mtbfH, tr('jam'), 1)}
          sub={none ?? tr('Rata-rata jam kerja antar breakdown')}
        />
        <Stat label="MTTR" value={fmtQty(mttrH, tr('jam'), 1)} sub={none ?? tr('Rata-rata lama perbaikan')} />
        <Stat label={tr('Jumlah breakdown')} value={fmtNumber(count)} />
      </div>

      <TableSection
        title={tr('Breakdown')}
        empty={tr('Belum ada breakdown di periode ini.')}
        isEmpty={d.breakdowns.length === 0}
      >
        <thead className="sticky top-0 bg-surface-1 text-left">
          <tr className="border-b border-line">
            <th className={TH}>{tr('Kategori')}</th>
            <th className={TH}>{tr('Keterangan')}</th>
            <th className={TH}>{tr('Dilaporkan')}</th>
            <th className={TH}>{tr('Selesai')}</th>
            <th className={`${TH} text-right`}>{tr('Lama|durasi')}</th>
            <th className={`${TH} text-right`} title={tr('HM saat breakdown dilaporkan')}>
              HMBD
            </th>
            <th className={`${TH} text-right`}>{tr('HM selesai')}</th>
            <th className={`${TH} text-right`}>{tr('Jam mesin saat perbaikan')}</th>
            <th className={TH}>{tr('Status')}</th>
          </tr>
        </thead>
        <tbody>
          {d.breakdowns.map((b) => (
            <tr key={b.id} className="even:bg-row-alt hover:bg-surface-2">
              <td className={`${TD} text-ink`}>{b.categoryName}</td>
              <td className={`${TD} max-w-72 truncate text-ink-2`} title={b.description ?? undefined}>
                {b.description ?? '-'}
              </td>
              <td className={`${TD} tabular text-ink`}>{fmtDateTime(b.reportedAt)}</td>
              <td className={`${TD} tabular text-ink`}>{b.resolvedAt ? fmtDateTime(b.resolvedAt) : '-'}</td>
              <td className={`${TD} tabular text-right text-ink`}>
                {fmtDuration(b.seconds)}
                {b.resolvedAt ? null : <span className="ml-1 text-label text-ink-3">{tr('berjalan')}</span>}
              </td>
              <td className={`${TD} tabular text-right text-ink-2`}>{hm(b.hmAtReport)}</td>
              <td className={`${TD} tabular text-right text-ink-2`}>{hm(b.hmAtResolve)}</td>
              <td className={`${TD} tabular text-right text-ink-2`}>
                {b.engineSeconds == null ? '-' : fmtDuration(b.engineSeconds)}
              </td>
              <td className={TD}>
                <span
                  className={cn(
                    'rounded-sign border px-1.5 py-0.5 text-label',
                    b.status === 'resolved' ? 'border-line text-ink-2' : 'border-st-breakdown/60 text-ink',
                  )}
                >
                  {BREAKDOWN_STATUS[b.status] ?? b.status}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </TableSection>
    </div>
  )
}
