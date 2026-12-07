'use client'

/** Baca token warna dari CSS variables (satu-satunya sumber warna, termasuk untuk peta & canvas). */
export const TOKEN_NAMES = [
  'bg',
  'surface-1',
  'surface-2',
  'surface-3',
  'line',
  'line-subtle',
  'ink',
  'ink-2',
  'ink-3',
  'accent',
  'accent-ink',
  'st-operating',
  'st-delay',
  'st-standby',
  'st-breakdown',
  'st-offline',
  'sev-serious',
  'info',
  'chart-1',
  'chart-2',
  'chart-3',
  'chart-4',
  'chart-5',
  'chart-6',
  'gf-loading',
  'gf-dumping',
  'gf-destination',
  'gf-infra',
  'gf-intersection',
  'gf-waypoint',
  'road-fill',
  'road-casing',
  'sign-face',
  'sign-rim',
  'sign-ink',
  'map-select',
  'map-select-casing',
  'map-design',
  'status-outline',
] as const

export type TokenName = (typeof TOKEN_NAMES)[number]
export type ThemeColors = Record<TokenName, string>

export function readThemeColors(el: Element = document.documentElement): ThemeColors {
  const cs = getComputedStyle(el)
  const out = {} as ThemeColors
  for (const n of TOKEN_NAMES) out[n] = cs.getPropertyValue(`--${n}`).trim() || 'transparent'
  return out
}
