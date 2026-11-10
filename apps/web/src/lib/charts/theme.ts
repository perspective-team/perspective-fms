'use client'

/**
 * Tema ECharts dari token (06-design-system bagian 2.4): satu seri biru, warna material chart-1 sampai chart-6,
 * gridline hairline, label sumbu ink-3 12 px, tooltip & legenda konsisten. Tidak ada dual axis.
 */
import { fmtNumber } from '@fms/domain'
import { readThemeColors, type ThemeColors } from '@/lib/theme-colors'

export function chartTheme(c: ThemeColors = readThemeColors()) {
  const axis = {
    axisLine: { lineStyle: { color: c.line } },
    axisTick: { show: false },
    axisLabel: { color: c['ink-3'], fontSize: 12, fontFamily: 'inherit' },
    splitLine: { lineStyle: { color: c['line-subtle'], width: 1 } },
    nameTextStyle: { color: c['ink-3'], fontSize: 12 },
  }
  return {
    color: [c['chart-1'], c['chart-2'], c['chart-3'], c['chart-4'], c['chart-5'], c['chart-6']],
    backgroundColor: 'transparent',
    textStyle: { fontFamily: 'var(--font-archivo), system-ui, sans-serif', color: c['ink-2'] },
    grid: { left: 8, right: 16, top: 32, bottom: 8, containLabel: true },
    categoryAxis: { ...axis, splitLine: { show: false } },
    // angka sumbu format id-ID (ribuan titik, desimal koma)
    valueAxis: {
      ...axis,
      axisLine: { show: false },
      axisLabel: { ...axis.axisLabel, formatter: (v: number) => fmtNumber(v, Number.isInteger(v) ? 0 : 1) },
    },
    timeAxis: axis,
    legend: {
      textStyle: { color: c['ink-2'], fontSize: 12 },
      itemWidth: 12,
      itemHeight: 8,
      icon: 'roundRect',
      top: 0,
      right: 0,
    },
    tooltip: {
      backgroundColor: c['surface-2'],
      borderColor: c.line,
      borderWidth: 1,
      textStyle: { color: c.ink, fontSize: 12 },
      extraCssText: 'box-shadow: var(--shadow-float); border-radius: 6px;',
      axisPointer: {
        lineStyle: { color: c['ink-3'] },
        crossStyle: { color: c['ink-3'] },
        shadowStyle: { color: 'rgba(127,127,127,0.08)' },
      },
    },
    bar: { itemStyle: { borderRadius: [4, 4, 0, 0] } },
    line: { lineStyle: { width: 2 }, symbol: 'none' },
  }
}

export type { ThemeColors }
