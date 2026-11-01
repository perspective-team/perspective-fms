'use client'

import 'maplibre-gl/dist/maplibre-gl.css'
import { fmtNumber, fmtTimeSec } from '@fms/domain'
import { useQuery } from '@tanstack/react-query'
import type { Feature, FeatureCollection } from 'geojson'
import { Pause, Play } from 'lucide-react'
import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl'
import { useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Chart } from '@/components/charts/chart'
import { iconId, registerImages } from '@/components/map/icons'
import { buildStyle } from '@/components/map/style'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { EmptyState, ErrorState, Skeleton } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { useSiteMeta, useUnitsMaster } from '@/lib/queries'
import { readThemeColors, type ThemeColors } from '@/lib/theme-colors'
import { cn } from '@/lib/utils'

type Track = {
  unitId: string
  from: string
  to: string
  points: { t: number; lon: number; lat: number; spd: number; hdg: number | null }[]
  events: { ts: string; kind: string; label: string }[]
}

const KEEP = new Set([
  'background',
  'basemap',
  'bench-crest',
  'dump-crest',
  'gf-fill',
  'gf-line',
  'road-casing',
  'road-fill',
  'road-name',
  'km-post',
  'place-label',
])
const RATES = [1, 10, 30]

/** Skala speed sekuensial (lambat terang, cepat pekat) dalam bucket supaya terbaca. */
function speedBucket(spd: number) {
  return spd < 5 ? 0 : spd < 15 ? 1 : spd < 25 ? 2 : spd < 35 ? 3 : 4
}

/** Lompatan posisi (restart simulator / GPS hilang) tidak digambar sebagai garis lurus. */
function isJump(a: { t: number; lon: number; lat: number }, b: { t: number; lon: number; lat: number }) {
  const dx = (b.lon - a.lon) * 111_320 * Math.cos((a.lat * Math.PI) / 180)
  const dy = (b.lat - a.lat) * 110_540
  const sec = Math.max(1, (b.t - a.t) / 1000)
  return Math.hypot(dx, dy) / sec > 33 // > ~120 km/jam
}

export function PlaybackView() {
  const params = useSearchParams()
  const meta = useSiteMeta()
  const units = useUnitsMaster()
  const [unitId, setUnitId] = useState(params.get('unit') ?? 'DT-204')
  const [hours, setHours] = useState(1)
  const [idx, setIdx] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [rate, setRate] = useState(10)
  const q = useQuery({
    queryKey: ['track', unitId, hours],
    queryFn: () => api<Track>(`/api/units/${unitId}/track?hours=${hours}`),
  })
  const pts = useMemo(() => q.data?.points ?? [], [q.data])
  const ref = useRef<HTMLDivElement>(null)
  const map = useRef<MlMap | null>(null)
  const [ready, setReady] = useState(false)

  // peta
  useEffect(() => {
    if (!ref.current || !meta.data) return
    let disposed = false
    void import('maplibre-gl').then(({ Map: Ctor }) => {
      if (disposed || !ref.current || !meta.data) return
      const c = readThemeColors()
      const style = buildStyle(meta.data, c, 'dark', false)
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
  }, [meta.data])

  // jejak & kejadian
  const iconKind = units.data?.find((u) => u.id === unitId)?.icon ?? 'dump_truck_mid'
  useEffect(() => {
    if (!ready || !map.current) return
    const features: Feature[] = []
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]
      const b = pts[i]
      if (!a || !b || b.t - a.t > 60_000 || isJump(a, b)) continue
      features.push({
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: [
            [a.lon, a.lat],
            [b.lon, b.lat],
          ],
        },
        properties: { b: speedBucket(b.spd) },
      })
    }
    for (const e of q.data?.events ?? []) {
      const t = new Date(e.ts).getTime()
      const p = pts.reduce<(typeof pts)[number] | undefined>(
        (best, x) => (!best || Math.abs(x.t - t) < Math.abs(best.t - t) ? x : best),
        undefined,
      )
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

  // putar: maju sesuai kecepatan (jejak tersimpan tiap ~5 detik). idx dibaca lewat ref supaya loop tidak restart tiap frame.
  const idxRef = useRef(idx)
  idxRef.current = idx
  useEffect(() => {
    if (!playing || pts.length === 0) return
    let last = performance.now()
    let i = idxRef.current
    let acc = pts[i]?.t ?? 0
    let raf = 0
    const loop = (now: number) => {
      acc += (now - last) * rate
      last = now
      while (i < pts.length - 1 && (pts[i + 1]?.t ?? 0) <= acc) i++
      setIdx(i)
      if (i >= pts.length - 1) setPlaying(false)
      else raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [playing, rate, pts])

  const curT = cur?.t
  const buildSpeed = useCallback(
    (c: ThemeColors) => ({
      tooltip: { trigger: 'axis', valueFormatter: (v: number) => tr('{0} km/jam', fmtNumber(v)) },
      grid: { left: 8, right: 16, top: 32, bottom: 8, containLabel: true },
      xAxis: {
        type: 'category',
        data: pts.map((p) => fmtTimeSec(p.t)),
        axisLabel: { interval: Math.max(1, Math.floor(pts.length / 8)) },
      },
      yAxis: { type: 'value', name: tr('km/jam') },
      series: [
        {
          name: 'Speed',
          type: 'line',
          data: pts.map((p) => Math.round(p.spd)),
          areaStyle: { opacity: 0.08 },
          markLine: curT
            ? {
                symbol: 'none',
                animation: false,
                lineStyle: { color: c.accent, width: 2, type: 'solid' },
                label: { show: false },
                data: [{ xAxis: fmtTimeSec(curT) }],
              }
            : undefined,
        },
      ],
    }),
    [pts, curT],
  )

  const trucks = useMemo(() => (units.data ?? []).map((u) => u.id), [units.data])

  return (
    <PageBody className="max-w-none">
      <PageHeader
        title="Playback"
        description={tr(
          'Putar ulang pergerakan unit. Warna jejak makin pekat makin cepat. Titik: oranye overspeed, merah breakdown, hijau ritase selesai.',
        )}
      />
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-dense text-ink-2">
          Unit
          <select
            value={unitId}
            onChange={(e) => setUnitId(e.target.value)}
            className="h-8 rounded-control border border-line bg-surface-2 px-2 text-dense text-ink"
          >
            {trucks.map((id) => (
              <option key={id}>{id}</option>
            ))}
          </select>
        </label>
        <fieldset className="flex gap-1">
          <legend className="sr-only">{tr('Rentang waktu')}</legend>
          {[0.5, 1, 3, 6, 12].map((h) => (
            <button
              key={h}
              type="button"
              aria-pressed={hours === h}
              onClick={() => setHours(h)}
              className={cn(
                'h-8 rounded-control border px-3 text-dense',
                hours === h
                  ? 'border-accent/60 bg-surface-3 text-ink'
                  : 'border-line text-ink-2 hover:bg-surface-2',
              )}
            >
              {h < 1 ? tr('30 mnt') : tr('{0} jam', h)}
            </button>
          ))}
        </fieldset>
      </div>
      <div className="relative h-[460px] overflow-hidden rounded-control border border-line">
        {meta.data ? (
          <div ref={ref} className="h-full w-full" role="img" aria-label={tr('Peta playback')} />
        ) : (
          <Skeleton className="h-full" />
        )}
        {q.isError ? (
          <div className="absolute inset-4">
            <ErrorState message={q.error.message} />
          </div>
        ) : q.data && pts.length === 0 ? (
          <div className="absolute inset-x-4 top-4">
            <EmptyState
              title={tr('Belum ada jejak di rentang ini')}
              description={tr(
                'Jejak GPS disimpan tiap 5 detik untuk shift berjalan. Pilih rentang lain atau unit lain.',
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
          {RATES.map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={rate === r}
              onClick={() => setRate(r)}
              className={cn(
                'h-8 min-w-10 rounded-control border px-2 text-dense',
                rate === r ? 'border-accent bg-surface-3 text-ink' : 'border-line text-ink-2',
              )}
            >
              x{r}
            </button>
          ))}
          <span className="tabular ml-auto text-section font-semibold text-ink">
            {cur ? fmtTimeSec(cur.t) : '-'}
          </span>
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
        {pts.length > 0 ? <Chart title="Speed" build={buildSpeed} height={180} /> : null}
      </section>
    </PageBody>
  )
}
