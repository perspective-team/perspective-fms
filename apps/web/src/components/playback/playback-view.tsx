'use client'

import 'maplibre-gl/dist/maplibre-gl.css'
import { fmtNumber, fmtTimeSec } from '@fms/domain'
import { isHauler } from '@fms/shared'
import { useQuery } from '@tanstack/react-query'
import type { Feature, FeatureCollection } from 'geojson'
import { Pause, Play } from 'lucide-react'
import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl'
import { useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Chart } from '@/components/charts/chart'
import { iconId, registerImages, unitIconKind } from '@/components/map/icons'
import { useSiteMapSync } from '@/components/map/site-map-layers'
import { buildStyle } from '@/components/map/style'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { PeriodRange } from '@/components/shell/period-range'
import { EmptyState, ErrorState, Skeleton } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { SearchSelect } from '@/components/ui/search-select'
import { api } from '@/lib/api'
import { localized, tr } from '@/lib/i18n'
import { defaultShortcuts, type PeriodValue, periodKey } from '@/lib/period-range'
import { useSiteMap, useSiteMeta, useUnitsMaster } from '@/lib/queries'
import { failed } from '@/lib/query-client'
import { useTheme } from '@/lib/theme'
import { readThemeColors, type ThemeColors, type TokenName } from '@/lib/theme-colors'
import { cn } from '@/lib/utils'
import {
  type ActivitySpan,
  activityBand,
  activityText,
  BANDS,
  type Band,
  nearestPoint,
  spanAt,
  type TrackPoint,
  trackLines,
} from './track'

type Track = {
  unitId: string
  from: string
  to: string
  points: TrackPoint[]
  events: { ts: string; kind: string; label: string }[]
  activity: ActivitySpan[]
}

/** Warna pita aktivitas per kelompok (token). */
const BAND_COLOR: Record<Band, TokenName> = {
  loading: 'gf-loading',
  queue: 'chart-5',
  dumping: 'gf-dumping',
  travel: 'chart-3',
  delay: 'st-delay',
  other: 'st-standby',
}
const BAND_BG: Record<Band, string> = {
  loading: 'bg-gf-loading',
  queue: 'bg-chart-5',
  dumping: 'bg-gf-dumping',
  travel: 'bg-chart-3',
  delay: 'bg-st-delay',
  other: 'bg-st-standby',
}
const BAND_LABEL: Record<Band, string> = localized({
  loading: 'Loading',
  queue: 'Antre',
  dumping: 'Dumping',
  travel: 'Jalan',
  delay: 'Delay',
  other: 'Lainnya',
})

const escapeHtml = (s: string) =>
  s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch] ?? ch)

const KEEP = new Set([
  'background',
  'basemap',
  'bench-crest',
  'dump-crest',
  'design-line',
  'gf-fill',
  'gf-line',
  'road-casing',
  'road-fill',
  'road-name',
  'km-post',
  'place-label',
])
const MAX_RATE = 100

/** Sama dengan `MAX_TRACK_MS` server: 24 jam jejak 5 detik masih di bawah batas titik query. */
const MAX_TRACK_MS = 24 * 3_600_000
/** Cuma Kemarin (satu hari produksi); 7/30 hari melebihi batas playback. */
const trackShortcuts = (now: Date) => defaultShortcuts(now).filter((s) => s.key === 'yesterday')

export function PlaybackView() {
  const params = useSearchParams()
  const meta = useSiteMeta()
  const units = useUnitsMaster()
  const [picked, setPicked] = useState(params.get('unit'))
  // tanpa `?unit=`: truk pertama site ini
  const unitId = picked ?? (units.data?.find((u) => isHauler(u.cls)) ?? units.data?.[0])?.id ?? ''
  const [period, setPeriod] = useState<PeriodValue>({ preset: 'shift' })
  const [idx, setIdx] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [rate, setRate] = useState(10)
  const key = periodKey(period)
  const q = useQuery({
    queryKey: ['track', unitId, key],
    queryFn: () => api<Track>(`/api/units/${unitId}/track?${key}`),
    enabled: unitId !== '',
  })
  const pts = useMemo(() => q.data?.points ?? [], [q.data])
  const ref = useRef<HTMLDivElement>(null)
  const map = useRef<MlMap | null>(null)
  const [ready, setReady] = useState(false)
  const theme = useTheme()
  const site = useSiteMap()
  const siteRef = useSiteMapSync(map, ready, site.data, theme, meta.data)

  // peta
  // biome-ignore lint/correctness/useExhaustiveDependencies: siteRef dibaca saat dibuat, perubahan lewat useSiteMapSync
  useEffect(() => {
    if (!ref.current || !meta.data) return
    let disposed = false
    void import('maplibre-gl').then(({ Map: Ctor }) => {
      if (disposed || !ref.current || !meta.data) return
      const c = readThemeColors()
      const style = buildStyle(meta.data, c, theme, false, 15, siteRef.current) // unit bergerak: teliti di zoom dekat, sama dengan peta live
      style.layers = style.layers.filter((l) => KEEP.has(l.id))
      style.sources.track = { type: 'geojson', data: { type: 'FeatureCollection', features: [] } }
      style.sources.cursor = { type: 'geojson', data: { type: 'FeatureCollection', features: [] } }
      style.layers.push(
        {
          id: 'track',
          type: 'line',
          source: 'track',
          filter: ['==', ['geometry-type'], 'LineString'],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-width': 4,
            'line-color': c['chart-1'],
            'line-opacity': ['match', ['get', 'b'], 0, 0.3, 1, 0.48, 2, 0.66, 3, 0.84, 1],
          },
        },
        {
          id: 'track-events',
          type: 'circle',
          source: 'track',
          filter: ['==', ['geometry-type'], 'Point'],
          paint: {
            'circle-radius': 6,
            'circle-color': [
              'match',
              ['get', 'kind'],
              'overspeed',
              c['sev-serious'],
              'breakdown',
              c['st-breakdown'],
              c['st-operating'],
            ],
            'circle-stroke-color': c.bg,
            'circle-stroke-width': 1.5,
          },
        },
        {
          id: 'cursor',
          type: 'symbol',
          source: 'cursor',
          layout: {
            'icon-image': ['get', 'icon'],
            'icon-size': 0.85,
            'icon-rotate': ['get', 'hdg'],
            'icon-rotation-alignment': 'map',
            'icon-allow-overlap': true,
          },
        },
      )
      const m = new Ctor({
        container: ref.current,
        style,
        attributionControl: false,
        bounds: meta.data.bounds as [number, number, number, number],
        fitBoundsOptions: { padding: 20 },
      })
      m.once('style.load', () => registerImages(m, c))
      m.on('load', () => setReady(true))
      map.current = m
    })
    return () => {
      disposed = true
      map.current?.remove()
      map.current = null
      setReady(false)
    }
  }, [meta.data, theme])

  // jejak & kejadian
  const pbUnit = units.data?.find((u) => u.id === unitId)
  const iconKind = unitIconKind(pbUnit?.icon, pbUnit?.cls ?? 'dump_truck')
  useEffect(() => {
    if (!ready || !map.current) return
    const features: Feature[] = trackLines(pts)
    for (const e of q.data?.events ?? []) {
      const p = nearestPoint(pts, new Date(e.ts).getTime())
      if (p)
        features.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
          properties: { kind: e.kind },
        })
    }
    ;(map.current.getSource('track') as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features,
    } as FeatureCollection)
    setIdx(0)
    const first = pts[0]
    if (first) {
      const lons = pts.map((p) => p.lon)
      const lats = pts.map((p) => p.lat)
      map.current.fitBounds([Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)], {
        padding: 60,
        maxZoom: 16,
        duration: 0,
      })
    }
  }, [ready, pts, q.data?.events])

  // posisi kursor
  const cur = pts[Math.min(idx, pts.length - 1)]
  useEffect(() => {
    if (!ready || !map.current) return
    ;(map.current.getSource('cursor') as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: cur
        ? [
            {
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [cur.lon, cur.lat] },
              properties: { icon: iconId(iconKind, 'operating', true), hdg: cur.hdg ?? 0 },
            },
          ]
        : [],
    })
  }, [ready, cur, iconKind])

  // putar: maju sesuai kecepatan (jejak tersimpan tiap ~5 detik). idx dan kecepatan dibaca lewat ref: loop tidak restart
  // tiap frame atau saat slider kecepatan digeser.
  const idxRef = useRef(idx)
  idxRef.current = idx
  const rateRef = useRef(rate)
  rateRef.current = rate
  useEffect(() => {
    if (!playing || pts.length === 0) return
    let last = performance.now()
    let i = idxRef.current
    let acc = pts[i]?.t ?? 0
    let raf = 0
    const loop = (now: number) => {
      acc += (now - last) * rateRef.current
      last = now
      while (i < pts.length - 1 && (pts[i + 1]?.t ?? 0) <= acc) i++
      setIdx(i)
      if (i >= pts.length - 1) setPlaying(false)
      else raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [playing, pts])

  // aktivitas per titik jejak: menjelaskan kenapa speed turun ke 0 (muat, antri, buang, delay)
  const spans = useMemo(() => q.data?.activity ?? [], [q.data])
  const bands = useMemo(
    () =>
      pts.map((p) => {
        const s = spanAt(spans, p.t)
        return s ? activityBand(s.st, s.act) : null
      }),
    [pts, spans],
  )

  // grafik dibangun sekali per jejak; saat diputar cuma marker garis waktu yang digeser.
  // Dua grid berbagi sumbu waktu: atas garis speed, bawah pita aktivitas tipis (batang per titik, warna per kelompok).
  const buildSpeed = useCallback(
    (c: ThemeColors) => {
      const labels = pts.map((p) => fmtTimeSec(p.t))
      const interval = Math.max(1, Math.floor(pts.length / 8))
      return {
        tooltip: {
          trigger: 'axis',
          formatter: (ps: { dataIndex: number }[]) => {
            const p = pts[ps[0]?.dataIndex ?? -1]
            if (!p) return ''
            const s = spanAt(spans, p.t)
            return [
              fmtTimeSec(p.t),
              tr('{0} km/jam', fmtNumber(p.spd)),
              s ? activityText(s) : tr('Aktivitas belum tercatat'),
            ]
              .map(escapeHtml)
              .join('<br/>')
          },
        },
        axisPointer: { link: [{ xAxisIndex: 'all' }] },
        grid: [
          { left: 44, right: 16, top: 32, bottom: 44 },
          { left: 44, right: 16, bottom: 24, height: 10 },
        ],
        xAxis: [
          { type: 'category', data: labels, axisLabel: { show: false }, axisTick: { show: false } },
          {
            type: 'category',
            gridIndex: 1,
            data: labels,
            axisLabel: { interval },
            axisLine: { show: false },
            axisTick: { show: false },
          },
        ],
        yAxis: [
          { type: 'value', name: tr('km/jam') },
          { type: 'value', gridIndex: 1, max: 1, show: false },
        ],
        series: [
          {
            name: 'Kecepatan',
            type: 'line',
            data: pts.map((p) => Math.round(p.spd)),
            areaStyle: { opacity: 0.08 },
          },
          {
            name: tr('Aktivitas'),
            type: 'bar',
            xAxisIndex: 1,
            yAxisIndex: 1,
            barWidth: '100%',
            barCategoryGap: 0,
            data: bands.map((b) => (b ? { value: 1, itemStyle: { color: c[BAND_COLOR[b]] } } : 0)),
          },
        ],
      }
    },
    [pts, spans, bands],
  )
  const curIdx = cur ? Math.min(idx, pts.length - 1) : -1
  const curSpan = cur ? spanAt(spans, cur.t) : undefined

  const trucks = useMemo(() => (units.data ?? []).map((u) => u.id), [units.data])

  return (
    <PageBody>
      <PageHeader
        title="Playback"
        description={tr(
          'Putar ulang pergerakan unit. Warna jejak makin pekat makin cepat. Titik: oranye overspeed, merah breakdown, hijau ritase selesai.',
        )}
      />
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 text-dense text-ink-2">
          Unit
          <SearchSelect
            aria-label="Unit"
            value={unitId}
            onChange={setPicked}
            className="h-8 w-auto min-w-28 text-dense"
            options={trucks.map((id) => ({ value: id, label: id }))}
          />
        </div>
        <PeriodRange value={period} onChange={setPeriod} maxMs={MAX_TRACK_MS} shortcuts={trackShortcuts} />
      </div>
      <div className="relative h-[460px] overflow-hidden rounded-control border border-line">
        {meta.data ? (
          <div ref={ref} className="h-full w-full" role="img" aria-label={tr('Peta playback')} />
        ) : (
          <Skeleton className="h-full" />
        )}
        {failed(q) ? (
          <div className="absolute inset-4">
            <ErrorState message={q.error.message} />
          </div>
        ) : q.data && pts.length === 0 ? (
          <div className="absolute inset-x-4 top-4">
            <EmptyState
              title={tr('Belum ada jejak di rentang ini')}
              description={tr(
                'Jejak GPS disimpan tiap 5 detik. Pilih rentang lain atau unit lain, maksimal 24 jam.',
              )}
            />
          </div>
        ) : null}
      </div>
      <section className="flex flex-col gap-3 rounded-control border border-line bg-surface-1 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <Button
            size="icon"
            variant="secondary"
            aria-label={playing ? tr('Jeda') : tr('Putar')}
            onClick={() => setPlaying(!playing)}
            disabled={pts.length === 0}
          >
            {playing ? <Pause /> : <Play />}
          </Button>
          <label className="flex items-center gap-2 text-dense text-ink-2">
            {tr('Kecepatan')}
            <input
              type="range"
              min={1}
              max={MAX_RATE}
              value={rate}
              onChange={(e) => setRate(Number(e.target.value))}
              aria-valuetext={`${rate}x`}
              className="w-48 accent-[var(--accent)]"
            />
            <output className="tabular w-10 text-ui font-semibold text-ink">{rate}x</output>
          </label>
          <span data-activity className="ml-auto text-ui text-ink-2">
            {curSpan ? activityText(curSpan) : ''}
          </span>
          <span className="tabular text-section font-semibold text-ink">{cur ? fmtTimeSec(cur.t) : '-'}</span>
          <span className="tabular w-28 text-right text-section text-ink-2">
            {cur ? tr('{0} km/jam', fmtNumber(cur.spd)) : ''}
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={Math.max(0, pts.length - 1)}
          value={Math.min(idx, Math.max(0, pts.length - 1))}
          onChange={(e) => {
            setPlaying(false)
            setIdx(Number(e.target.value))
          }}
          aria-label={tr('Posisi waktu playback')}
          className="w-full accent-[var(--accent)]"
          disabled={pts.length === 0}
        />
        {pts.length > 0 ? (
          <>
            <Chart title="Kecepatan" build={buildSpeed} marker={curIdx} height={210} />
            <ul aria-label={tr('Legenda pita aktivitas')} className="flex flex-wrap gap-x-4 gap-y-1.5">
              {BANDS.map((b) => (
                <li key={b} className="flex items-center gap-1.5 text-label text-ink-2">
                  <span aria-hidden className={cn('h-2.5 w-4 rounded-sign', BAND_BG[b])} />
                  {BAND_LABEL[b]}
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </section>
    </PageBody>
  )
}
