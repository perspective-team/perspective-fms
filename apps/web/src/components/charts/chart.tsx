'use client'

import type { EChartsCoreOption, EChartsType } from 'echarts/core'
import { Table2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { chartTheme } from '@/lib/charts/theme'
import { tr } from '@/lib/i18n'
import { useTheme } from '@/lib/theme'
import { readThemeColors, type ThemeColors } from '@/lib/theme-colors'
import { cn } from '@/lib/utils'

/** Muat ECharts sekali (modular, hanya komponen yang dipakai). */
let loader: Promise<typeof import('echarts/core')> | null = null
function loadEcharts() {
  loader ??= import('@/lib/charts/echarts-setup').then((m) => m.core)
  return loader
}

export type TableView = { columns: string[]; rows: (string | number | null)[][] }

/**
 * Grafik ECharts dengan tema token. `build` menerima warna token supaya seri bisa memakai warna status.
 * `marker` (opsional): garis vertikal di indeks kategori sumbu X (mis. posisi waktu playback). Digambar sebagai
 * elemen di atas canvas, jadi menggeser marker tidak membuat ECharts memproses & menggambar ulang data.
 * Selalu ada versi tabel (aksesibilitas & cek angka).
 */
export function Chart({
  build,
  marker,
  table,
  height = 260,
  title,
  className,
}: {
  build: (c: ThemeColors) => EChartsCoreOption
  marker?: number
  table?: TableView
  height?: number
  title: string
  className?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const markerEl = useRef<HTMLDivElement>(null)
  const chart = useRef<EChartsType | null>(null)
  const gridTop = useRef(0)
  const [showTable, setShowTable] = useState(false)
  const theme = useTheme()
  const buildRef = useRef(build)
  buildRef.current = build
  const markerRef = useRef(marker)
  markerRef.current = marker

  const placeMarker = useCallback(() => {
    const el = markerEl.current
    const inst = chart.current
    if (!el) return
    const i = markerRef.current
    if (!inst || i == null || i < 0) {
      el.style.display = 'none'
      return
    }
    const x = inst.convertToPixel({ xAxisIndex: 0 }, i)
    const bottom = inst.convertToPixel({ yAxisIndex: 0 }, 0)
    if (typeof x !== 'number' || typeof bottom !== 'number') return
    el.style.display = 'block'
    el.style.transform = `translateX(${x - 1}px)`
    el.style.top = `${gridTop.current}px`
    el.style.height = `${Math.max(0, bottom - gridTop.current)}px`
  }, [])

  const apply = useCallback(
    (inst: EChartsType, opt: EChartsCoreOption, notMerge: boolean) => {
      // marker ikut grid pertama (sumbu X indeks 0) kalau grafik punya beberapa grid
      const grid = Array.isArray(opt.grid) ? opt.grid[0] : opt.grid
      const top = (grid as { top?: unknown } | undefined)?.top
      gridTop.current = typeof top === 'number' ? top : 0
      inst.setOption(opt, { notMerge })
      placeMarker()
    },
    [placeMarker],
  )

  // biome-ignore lint/correctness/useExhaustiveDependencies: theme cuma pemicu, warna dibaca ulang dari CSS
  useEffect(() => {
    if (showTable || !ref.current) return
    let disposed = false
    let ro: ResizeObserver | null = null
    void loadEcharts().then((echarts) => {
      if (disposed || !ref.current) return
      const colors = readThemeColors()
      const inst = echarts.init(ref.current, chartTheme(colors), { renderer: 'canvas' })
      chart.current = inst
      apply(inst, buildRef.current(colors), false)
      ro = new ResizeObserver(() => {
        inst.resize()
        placeMarker()
      })
      ro.observe(ref.current)
    })
    return () => {
      disposed = true
      ro?.disconnect()
      chart.current?.dispose()
      chart.current = null
    }
  }, [showTable, apply, placeMarker, theme])

  // data berubah: perbarui opsi tanpa membuat ulang grafik
  useEffect(() => {
    if (chart.current) apply(chart.current, build(readThemeColors()), true)
  }, [build, apply])

  // biome-ignore lint/correctness/useExhaustiveDependencies: marker dibaca lewat ref, effect cuma dipicu perubahannya
  useEffect(() => placeMarker(), [marker, placeMarker])

  return (
    <figure className={cn('flex flex-col gap-2', className)}>
      <figcaption className="flex items-center justify-between gap-2">
        <span className="text-section font-semibold text-ink">{title}</span>
        {table ? (
          <button
            type="button"
            aria-pressed={showTable}
            onClick={() => setShowTable(!showTable)}
            className="flex h-7 items-center gap-1.5 rounded-control px-2 text-label text-ink-2 hover:bg-surface-2 hover:text-ink"
          >
            <Table2 className="size-3.5" aria-hidden /> {showTable ? tr('Lihat grafik') : tr('Lihat tabel')}
          </button>
        ) : null}
      </figcaption>
      {showTable && table ? (
        <div className="max-h-[360px] overflow-auto rounded-control border border-line">
          <table className="w-full text-dense">
            <thead className="sticky top-0 bg-surface-1 text-label text-ink-2">
              <tr>
                {table.columns.map((c, i) => (
                  <th key={c} className={cn('px-3 py-1.5 font-medium', i === 0 ? 'text-left' : 'text-right')}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line-subtle">
              {table.rows.map((r, ri) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: tabel statis dari data grafik
                <tr key={ri}>
                  {r.map((v, i) => (
                    <td
                      key={table.columns[i] ?? String(i)}
                      className={cn(
                        'tabular px-3 py-1.5',
                        i === 0 ? 'text-left text-ink' : 'text-right text-ink-2',
                      )}
                    >
                      {v ?? '-'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="relative">
          <div ref={ref} style={{ height }} role="img" aria-label={title} />
          {marker != null ? (
            <div
              ref={markerEl}
              aria-hidden
              className="pointer-events-none absolute left-0 hidden w-0.5 bg-accent"
            />
          ) : null}
        </div>
      )}
    </figure>
  )
}
