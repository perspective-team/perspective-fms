'use client'

import type { EChartsCoreOption, EChartsType } from 'echarts/core'
import { Table2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { chartTheme } from '@/lib/charts/theme'
import { readThemeColors, type ThemeColors } from '@/lib/theme-colors'
import { cn } from '@/lib/utils'

/** Muat ECharts sekali (modular, hanya komponen yang dipakai). */
let loader: Promise<typeof import('echarts/core')> | null = null
function loadEcharts() {
  loader ??= (async () => {
    const core = await import('echarts/core')
    const [{ BarChart, LineChart, ScatterChart }, comps, { CanvasRenderer }] = await Promise.all([
      import('echarts/charts'),
      import('echarts/components'),
      import('echarts/renderers'),
    ])
    core.use([
      BarChart,
      LineChart,
      ScatterChart,
      comps.GridComponent,
      comps.TooltipComponent,
      comps.LegendComponent,
      comps.MarkLineComponent,
      comps.DatasetComponent,
      CanvasRenderer,
    ])
    return core
  })()
  return loader
}

export type TableView = { columns: string[]; rows: (string | number | null)[][] }

/**
 * Grafik ECharts dengan tema token. `build` menerima warna token supaya seri bisa memakai warna status.
 * Selalu ada versi tabel (aksesibilitas & cek angka).
 */
export function Chart({
  build,
  table,
  height = 260,
  title,
  className,
}: {
  build: (c: ThemeColors) => EChartsCoreOption
  table?: TableView
  height?: number
  title: string
  className?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const chart = useRef<EChartsType | null>(null)
  const [showTable, setShowTable] = useState(false)
  const buildRef = useRef(build)
  buildRef.current = build

  useEffect(() => {
    if (showTable || !ref.current) return
    let disposed = false
    let ro: ResizeObserver | null = null
    void loadEcharts().then((echarts) => {
      if (disposed || !ref.current) return
      const colors = readThemeColors()
      const inst = echarts.init(ref.current, chartTheme(colors), { renderer: 'canvas' })
      chart.current = inst
      inst.setOption(buildRef.current(colors))
      ro = new ResizeObserver(() => inst.resize())
      ro.observe(ref.current)
    })
    return () => {
      disposed = true
      ro?.disconnect()
      chart.current?.dispose()
      chart.current = null
    }
  }, [showTable])

  // data berubah: perbarui opsi tanpa membuat ulang grafik
  useEffect(() => {
    if (chart.current) chart.current.setOption(build(readThemeColors()), { notMerge: true })
  }, [build])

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
            <Table2 className="size-3.5" aria-hidden /> {showTable ? 'Lihat grafik' : 'Lihat tabel'}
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
                    // biome-ignore lint/suspicious/noArrayIndexKey: kolom tetap
                    <td
                      key={i}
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
        <div ref={ref} style={{ height }} role="img" aria-label={title} />
      )}
    </figure>
  )
}
