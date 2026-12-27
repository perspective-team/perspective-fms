'use client'

import { fmtDateTime, fmtNumber, OVERSPEED_LABEL } from '@fms/domain'
import type { AlertLite } from '@fms/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { FeatureCollection } from 'geojson'
import { EyeOff, Gauge, SearchX } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { SEV } from '@/components/alerts/severity'
import { Badge } from '@/components/live/status-badge'
import { PointsMap } from '@/components/map/points-map'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { PeriodRange } from '@/components/shell/period-range'
import { matchesQuery, SearchInput } from '@/components/shell/search-input'
import { SiteLink as Link } from '@/components/site-link'
import { EmptyState, ErrorState, LoadingRows, Skeleton } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { SearchSelect } from '@/components/ui/search-select'
import { ApiError, api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { siteNow } from '@/lib/live/store'
import { defaultShortcuts, type PeriodValue, periodKey } from '@/lib/period-range'
import { useSiteMeta } from '@/lib/queries'
import { failed } from '@/lib/query-client'
import { useReadOnly } from '@/lib/read-only'
import { ALERT_STATUS, ALERT_TONE, FATIGUE_LEVEL, labelOf, OVERSPEED_STATUS } from '@/lib/status'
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
  fatigue: {
    id: number
    unitId: string | null
    operatorName: string | null
    severity: 'warning' | 'critical'
    locationLabel: string | null
    createdAt: string
    status: AlertLite['status']
  }[]
  counts: { minor: number; major: number; critical: number }
}

const SEV_DOT = { minor: 'bg-st-delay', major: 'bg-sev-serious', critical: 'bg-st-breakdown' } as const
const SEVERITIES = ['minor', 'major', 'critical'] as const
// tindak lanjut: new & acknowledged sama-sama belum ditindak (tombol bina/tutup masih tampil)
const FOLLOW_UP = [
  { key: 'open', label: () => tr('Belum ditindak'), statuses: ['new', 'acknowledged'] },
  { key: 'coached', label: () => tr('Sudah dibina'), statuses: ['coached'] },
  { key: 'closed', label: () => tr('Ditutup'), statuses: ['closed'] },
]
const SELECT = 'h-8 w-auto min-w-36 text-dense'

export function SafetyView() {
  const readOnly = useReadOnly()
  const qc = useQueryClient()
  // bawaan 7 hari: skor safety operator butuh beberapa shift supaya bermakna
  const [period, setPeriod] = useState<PeriodValue>(() => {
    const s = defaultShortcuts(siteNow()).find((x) => x.key === '7d')
    return s ? { preset: 'custom', from: s.from, to: s.to } : { preset: 'today' }
  })
  const [note, setNote] = useState<Record<number, string>>({})
  const [search, setSearch] = useState('')
  const [sev, setSev] = useState<Ev['severity'] | 'all'>('all')
  const [follow, setFollow] = useState<string>('all')
  const [unit, setUnit] = useState('all')
  const meta = useSiteMeta()
  const key = periodKey(period)
  const q = useQuery({
    queryKey: ['safety', key],
    queryFn: () => api<Safety>(`/api/safety?${key}`),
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
            ? tr('Kejadian ditutup')
            : tr('Kejadian diterima'),
      )
      void qc.invalidateQueries({ queryKey: ['safety'] })
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : tr('Gagal menyimpan')),
  })
  const units = useMemo(() => [...new Set((d?.events ?? []).map((e) => e.unitId))].sort(), [d])
  const followStatuses = FOLLOW_UP.find((f) => f.key === follow)?.statuses
  const events = useMemo(
    () =>
      (d?.events ?? []).filter(
        (e) =>
          (sev === 'all' || e.severity === sev) &&
          (!followStatuses || followStatuses.includes(e.status)) &&
          (unit === 'all' || e.unitId === unit) &&
          matchesQuery(search, e.operatorName, e.unitId, e.locationLabel),
      ),
    [d, sev, followStatuses, unit, search],
  )
  // skor operator ikut kotak cari: cocok lewat nama/crew, atau lewat unit/lokasi event miliknya
  const operators = useMemo(() => {
    const hay = new Map<string, string>()
    for (const e of d?.events ?? []) {
      if (e.operatorName)
        hay.set(e.operatorName, `${hay.get(e.operatorName) ?? ''} ${e.unitId} ${e.locationLabel ?? ''}`)
    }
    return (d?.operators ?? []).filter((o) => matchesQuery(search, o.name, `Crew ${o.crew}`, hay.get(o.name)))
  }, [d, search])
  const filtered = search.trim() !== '' || sev !== 'all' || follow !== 'all' || unit !== 'all'
  const clearFilters = () => {
    setSearch('')
    setSev('all')
    setFollow('all')
    setUnit('all')
  }
  const points = useMemo<FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: events.map((e) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [e.lon, e.lat] },
        properties: { severity: e.severity },
      })),
    }),
    [events],
  )

  return (
    <PageBody>
      <PageHeader
        title="Safety"
        description={tr(
          'Overspeed dari GPS dan dashcam, fatigue operator, pelanggaran area terlarang, dan skor safety operator.',
        )}
        actions={<PeriodRange value={period} onChange={setPeriod} />}
      />
      {q.isPending ? (
        <LoadingRows rows={10} />
      ) : failed(q) || !d ? (
        <ErrorState
          message={q.error?.message ?? tr('Data safety gagal dimuat')}
          onRetry={() => void q.refetch()}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <fieldset className="flex flex-wrap gap-1">
              <legend className="sr-only">{tr('Tingkat')}</legend>
              {(['all', ...SEVERITIES] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={sev === s}
                  onClick={() => setSev(s)}
                  className={cn(
                    'inline-flex h-8 items-center gap-1.5 rounded-control border px-3 text-dense',
                    sev === s
                      ? 'border-accent-line/60 bg-surface-3 text-ink'
                      : 'border-line text-ink-2 hover:bg-surface-2',
                  )}
                >
                  {s === 'all' ? (
                    tr('Semua tingkat')
                  ) : (
                    <>
                      <span aria-hidden className={cn('size-2 rounded-full', SEV_DOT[s])} />
                      {OVERSPEED_LABEL[s]}
                    </>
                  )}
                </button>
              ))}
            </fieldset>
            <div className="flex items-center gap-2 text-dense text-ink-2">
              {tr('Tindak lanjut')}
              <SearchSelect
                aria-label={tr('Tindak lanjut')}
                value={follow}
                onChange={setFollow}
                className={SELECT}
                options={[
                  { value: 'all', label: tr('Semua') },
                  ...FOLLOW_UP.map((f) => ({ value: f.key, label: f.label() })),
                ]}
              />
            </div>
            <div className="flex items-center gap-2 text-dense text-ink-2">
              Unit
              <SearchSelect
                aria-label="Unit"
                value={unit}
                onChange={setUnit}
                className={SELECT}
                options={[
                  { value: 'all', label: tr('Semua unit') },
                  ...units.map((u) => ({ value: u, label: u })),
                ]}
              />
            </div>
            {filtered ? (
              <Button size="sm" variant="ghost" onClick={clearFilters}>
                {tr('Hapus filter')}
              </Button>
            ) : null}
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder={tr('Cari operator, unit, atau lokasi')}
              className="ml-auto"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_1fr]">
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
                    {operators.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-3 text-ink-2">
                          {tr('Tidak ada operator yang cocok')}
                        </td>
                      </tr>
                    ) : null}
                    {operators.slice(0, 30).map((o) => (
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
              <h2 className="text-section font-semibold text-ink">{tr('Kejadian overspeed')}</h2>
              <span className="text-label text-ink-2">
                {filtered
                  ? tr('{0} dari {1} kejadian, {2}', events.length, d.events.length, d.period.label)
                  : tr('{0} kejadian, {1}', d.events.length, d.period.label)}
              </span>
            </header>
            {d.events.length === 0 ? (
              <EmptyState
                icon={Gauge}
                className="m-4"
                title={tr('Belum ada overspeed di periode ini')}
                description={tr(
                  'Kejadian overspeed dari GPS dan dashcam akan muncul di sini begitu terjadi.',
                )}
              />
            ) : events.length === 0 ? (
              <EmptyState
                icon={SearchX}
                className="m-4"
                title={tr('Tidak ada kejadian yang cocok dengan filter')}
                description={tr('Ubah kata kunci atau hapus filter untuk melihat kejadian lain.')}
                action={
                  <Button size="sm" variant="secondary" onClick={clearFilters}>
                    {tr('Hapus filter')}
                  </Button>
                }
              />
            ) : (
              <div className="max-h-[560px] overflow-auto">
                <table className="w-full text-dense">
                  <thead className="sticky top-0 bg-surface-1 text-label text-ink-2">
                    <tr className="border-b border-line">
                      <th className="px-4 py-2 text-left font-medium">{tr('Waktu')}</th>
                      <th className="px-4 py-2 text-left font-medium">Unit</th>
                      <th className="px-4 py-2 text-left font-medium">Operator</th>
                      <th className="px-4 py-2 text-left font-medium">{tr('Lokasi')}</th>
                      <th className="px-4 py-2 text-right font-medium">{tr('Kecepatan / batas')}</th>
                      <th className="px-4 py-2 text-right font-medium">{tr('Durasi')}</th>
                      <th className="px-4 py-2 text-left font-medium">{tr('Tingkat')}</th>
                      <th className="px-4 py-2 text-left font-medium">{tr('Tindak lanjut')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-subtle">
                    {events.map((e) => (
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
                          {!readOnly && (e.status === 'new' || e.status === 'acknowledged') ? (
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
                                  onClick={() =>
                                    act.mutate({ id: e.id, status: 'coached', notes: note[e.id] })
                                  }
                                >
                                  {tr('Sudah dibina')}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  disabled={act.isPending}
                                  onClick={() =>
                                    act.mutate({ id: e.id, status: 'closed', notes: note[e.id] })
                                  }
                                >
                                  {tr('Tutup')}
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <span className="text-ink-2">
                              {labelOf(OVERSPEED_STATUS, e.status)}
                              {e.notes ? (
                                <span className="block text-label text-ink-3">{e.notes}</span>
                              ) : null}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="rounded-control border border-line bg-surface-1">
            <header className="flex items-baseline justify-between border-b border-line px-4 py-3">
              <h2 className="inline-flex items-center gap-2 text-section font-semibold text-ink">
                <EyeOff className="size-4 text-ink-2" aria-hidden />
                {tr('Fatigue operator')}
              </h2>
              <span className="text-label text-ink-2">
                {tr('Deteksi dashcam, {0} kejadian', d.fatigue.length)}
              </span>
            </header>
            {d.fatigue.length === 0 ? (
              <p className="px-4 py-3 text-dense text-ink-2">
                {tr('Tidak ada operator yang terdeteksi lelah di periode ini.')}
              </p>
            ) : (
              <div className="max-h-[360px] overflow-auto">
                <table className="w-full text-dense">
                  <thead className="sticky top-0 bg-surface-1 text-label text-ink-2">
                    <tr className="border-b border-line">
                      <th className="px-4 py-2 text-left font-medium">{tr('Waktu')}</th>
                      <th className="px-4 py-2 text-left font-medium">Unit</th>
                      <th className="px-4 py-2 text-left font-medium">Operator</th>
                      <th className="px-4 py-2 text-left font-medium">{tr('Lokasi')}</th>
                      <th className="px-4 py-2 text-left font-medium">{tr('Tingkat')}</th>
                      <th className="px-4 py-2 text-left font-medium">{tr('Tindak lanjut')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-subtle">
                    {d.fatigue.map((f) => (
                      <tr key={f.id}>
                        <td className="tabular px-4 py-2 text-ink-2">{fmtDateTime(f.createdAt)}</td>
                        <td className="px-4 py-2 font-semibold text-ink">{f.unitId ?? '-'}</td>
                        <td className="px-4 py-2 text-ink-2">{f.operatorName ?? '-'}</td>
                        <td className="max-w-[240px] px-4 py-2 text-ink-2">{f.locationLabel ?? '-'}</td>
                        <td className="px-4 py-2">
                          <span className="inline-flex items-center gap-1.5 text-ink">
                            <span aria-hidden className={cn('size-2 rounded-full', SEV[f.severity].dot)} />
                            {FATIGUE_LEVEL[f.severity]}
                          </span>
                        </td>
                        <td className="px-4 py-2">
                          <Link href={`/alerts?id=${f.id}`} className="underline-offset-2 hover:underline">
                            <Badge tone={ALERT_TONE[f.status]}>{ALERT_STATUS[f.status]}</Badge>
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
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
