'use client'

import { fmtDateTime, fmtNumber, OVERSPEED_LABEL } from '@fms/domain'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { FeatureCollection } from 'geojson'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { PointsMap } from '@/components/map/points-map'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { PeriodFilter, type PeriodPreset } from '@/components/shell/period-filter'
import { ErrorState, LoadingRows, Skeleton } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { ApiError, api } from '@/lib/api'
import { localized, tr } from '@/lib/i18n'
import { useSiteMeta } from '@/lib/queries'
import { cn } from '@/lib/utils'

type Ev = {
  id: number
  unitId: string
  operatorName: string | null
  startedAt: string
  durationS: number | null
  maxSpeedKmh: number
  speedLimitKmh: number
  severity: 'minor' | 'major' | 'critical'
  locationLabel: string | null
  lon: number
  lat: number
  status: string
  notes: string | null
}
type Safety = {
  period: { label: string }
  events: Ev[]
  operators: {
    operatorId: string
    name: string
    crew: string
    minor: number
    major: number
    critical: number
    workH: number
    score: number | null
    per100h: number
  }[]
  violations: {
    id: number
    unitId: string | null
    title: string
    locationLabel: string | null
    createdAt: string
    status: string
  }[]
  counts: { minor: number; major: number; critical: number }
}

const STATUS: Record<string, string> = localized(
  localized(
    localized({
      new: 'Baru',
      acknowledged: 'Diterima',
      coached: 'Sudah dibina',
      closed: 'Ditutup',
    }),
  ),
)
const SEV_DOT = { minor: 'bg-st-delay', major: 'bg-sev-serious', critical: 'bg-st-breakdown' } as const

export function SafetyView() {
  const qc = useQueryClient()
  const [period, setPeriod] = useState<PeriodPreset>('7d')
  const [note, setNote] = useState<Record<number, string>>({})
  const meta = useSiteMeta()
  const q = useQuery({
    queryKey: ['safety', period],
    queryFn: () => api<Safety>(`/api/safety?period=${period}`),
  })
  const d = q.data
  const act = useMutation({
    mutationFn: (v: { id: number; status: string; notes?: string }) =>
      api(`/api/safety/overspeed/${v.id}`, { method: 'PATCH', json: { status: v.status, notes: v.notes } }),
    onSuccess: (_r, v) => {
      toast.success(
        v.status === 'coached'
          ? tr('Ditandai sudah dibina')
          : v.status === 'closed'
            ? tr('Event ditutup')
            : tr('Event diterima'),
      )
      void qc.invalidateQueries({ queryKey: ['safety'] })
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : tr('Gagal menyimpan')),
  })
  const points = useMemo<FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: (d?.events ?? []).map((e) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [e.lon, e.lat] },
        properties: { severity: e.severity },
      })),
    }),
    [d],
  )

  return (
    <PageBody>
      <PageHeader
        title="Safety"
        description={tr(
          'Overspeed dari GPS dan dashcam, pelanggaran area terlarang, dan skor safety operator.',
        )}
        actions={<PeriodFilter value={period} onChange={setPeriod} />}
      />
      {q.isPending ? (
        <LoadingRows rows={10} />
      ) : q.isError || !d ? (
        <ErrorState
          message={q.error?.message ?? tr('Data safety gagal dimuat')}
          onRetry={() => void q.refetch()}
        />
      ) : (
        <>
          <div className="grid gap-4 xl:grid-cols-[1fr_1fr]">
            <section className="flex flex-col gap-3 rounded-control border border-line bg-surface-1 p-4">
              <div className="flex items-baseline justify-between">
                <h2 className="text-section font-semibold text-ink">{tr('Titik rawan overspeed')}</h2>
                <div className="flex gap-3 text-label text-ink-2">
                  {(['minor', 'major', 'critical'] as const).map((s) => (
                    <span key={s} className="inline-flex items-center gap-1.5">
                      <span aria-hidden className={cn('size-2.5 rounded-full', SEV_DOT[s])} />
                      {OVERSPEED_LABEL[s]} {d.counts[s]}
                    </span>
                  ))}
                </div>
              </div>
              {meta.data ? (
                <PointsMap
                  meta={meta.data}
                  points={points}
                  className="h-[340px] overflow-hidden rounded-control"
                />
              ) : (
                <Skeleton className="h-[340px]" />
              )}
            </section>
            <section className="rounded-control border border-line bg-surface-1">
              <header className="border-b border-line px-4 py-3">
                <h2 className="text-section font-semibold text-ink">{tr('Skor safety operator')}</h2>
                <p className="text-label text-ink-2">
                  {tr(
                    '100 dikurangi (3 ringan + 8 sedang + 20 berat) per 100 jam kerja. Indikator, bukan penilaian resmi.',
                  )}
                </p>
              </header>
              <div className="max-h-[340px] overflow-auto">
                <table className="w-full text-dense">
                  <thead className="sticky top-0 bg-surface-1 text-label text-ink-2">
                    <tr className="border-b border-line">
                      <th className="px-4 py-2 text-left font-medium">Operator</th>
                      <th className="px-4 py-2 text-right font-medium">{tr('Ringan')}</th>
                      <th className="px-4 py-2 text-right font-medium">{tr('Sedang')}</th>
                      <th className="px-4 py-2 text-right font-medium">{tr('Berat')}</th>
                      <th className="px-4 py-2 text-right font-medium">{tr('Per 100 jam')}</th>
                      <th className="px-4 py-2 text-right font-medium">{tr('Skor')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-subtle">
                    {d.operators.slice(0, 30).map((o) => (
                      <tr key={o.operatorId}>
                        <td className="px-4 py-1.5 text-ink">
                          {o.name} <span className="text-ink-3">Crew {o.crew}</span>
                        </td>
                        <td className="tabular px-4 py-1.5 text-right text-ink-2">{o.minor}</td>
                        <td className="tabular px-4 py-1.5 text-right text-ink-2">{o.major}</td>
                        <td className="tabular px-4 py-1.5 text-right text-ink-2">{o.critical}</td>
                        <td className="tabular px-4 py-1.5 text-right text-ink-2">
                          {fmtNumber(o.per100h, 1)}
                        </td>
                        <td
                          className={cn(
                            'tabular px-4 py-1.5 text-right font-semibold',
                            (o.score ?? 100) < 70 ? 'text-sev-serious' : 'text-ink',
                          )}
                        >
                          {fmtNumber(o.score)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          <section className="rounded-control border border-line bg-surface-1">
            <header className="flex items-baseline justify-between border-b border-line px-4 py-3">
              <h2 className="text-section font-semibold text-ink">{tr('Event overspeed')}</h2>
              <span className="text-label text-ink-2">
                {tr('{0} event, {1}', d.events.length, d.period.label)}
              </span>
            </header>
            <div className="max-h-[560px] overflow-auto">
              <table className="w-full text-dense">
                <thead className="sticky top-0 bg-surface-1 text-label text-ink-2">
                  <tr className="border-b border-line">
                    <th className="px-4 py-2 text-left font-medium">{tr('Waktu')}</th>
                    <th className="px-4 py-2 text-left font-medium">Unit</th>
                    <th className="px-4 py-2 text-left font-medium">Operator</th>
                    <th className="px-4 py-2 text-left font-medium">{tr('Lokasi')}</th>
                    <th className="px-4 py-2 text-right font-medium">{tr('Speed / batas')}</th>
                    <th className="px-4 py-2 text-right font-medium">{tr('Durasi')}</th>
                    <th className="px-4 py-2 text-left font-medium">{tr('Tingkat')}</th>
                    <th className="px-4 py-2 text-left font-medium">{tr('Tindak lanjut')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {d.events.map((e) => (
                    <tr key={e.id} className="align-top">
                      <td className="tabular px-4 py-2 text-ink-2">{fmtDateTime(e.startedAt)}</td>
                      <td className="px-4 py-2 font-semibold text-ink">{e.unitId}</td>
                      <td className="px-4 py-2 text-ink-2">{e.operatorName ?? '-'}</td>
                      <td className="max-w-[240px] px-4 py-2 text-ink-2">{e.locationLabel}</td>
                      <td className="tabular px-4 py-2 text-right">
                        <span className="font-semibold text-sev-serious">{fmtNumber(e.maxSpeedKmh)}</span>
                        <span className="text-ink-3"> {tr('/ {0} km/jam', e.speedLimitKmh)}</span>
                      </td>
                      <td className="tabular px-4 py-2 text-right text-ink-2">
                        {tr('{0} dtk', e.durationS ?? '-')}
                      </td>
                      <td className="px-4 py-2">
                        <span className="inline-flex items-center gap-1.5 text-ink">
                          <span aria-hidden className={cn('size-2 rounded-full', SEV_DOT[e.severity])} />
                          {OVERSPEED_LABEL[e.severity]}
                        </span>
                      </td>
                      <td className="px-4 py-2">
                        {e.status === 'new' || e.status === 'acknowledged' ? (
                          <div className="flex flex-col gap-1.5">
                            <input
                              value={note[e.id] ?? ''}
                              onChange={(x) => setNote((n) => ({ ...n, [e.id]: x.target.value }))}
                              placeholder={tr('Catatan pembinaan')}
                              aria-label={tr('Catatan untuk {0}', e.unitId)}
                              className="h-7 w-48 rounded-control border border-line bg-surface-2 px-2 text-label text-ink"
                            />
                            <div className="flex gap-1">
                              <Button
                                size="sm"
                                disabled={act.isPending}
                                onClick={() => act.mutate({ id: e.id, status: 'coached', notes: note[e.id] })}
                              >
                                {tr('Sudah dibina')}
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={act.isPending}
                                onClick={() => act.mutate({ id: e.id, status: 'closed', notes: note[e.id] })}
                              >
                                {tr('Tutup')}
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <span className="text-ink-2">
                            {STATUS[e.status]}
                            {e.notes ? <span className="block text-label text-ink-3">{e.notes}</span> : null}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-control border border-line bg-surface-1">
            <header className="border-b border-line px-4 py-3">
              <h2 className="text-section font-semibold text-ink">{tr('Masuk area terlarang')}</h2>
            </header>
            {d.violations.length === 0 ? (
              <p className="px-4 py-3 text-dense text-ink-2">
                {tr('Tidak ada unit yang masuk area terlarang di periode ini.')}
              </p>
            ) : (
              <ul className="divide-y divide-line-subtle">
                {d.violations.map((v) => (
                  <li key={v.id} className="flex items-center gap-4 px-4 py-2 text-dense">
                    <span className="tabular text-ink-2">{fmtDateTime(v.createdAt)}</span>
                    <span className="flex-1 text-ink">{v.title}</span>
                    <span className="text-ink-3">
                      {v.status === 'resolved' ? tr('Selesai') : tr('Terbuka')}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </PageBody>
  )
}
