'use client'

import { alongRoute, fmtNumber, limitDrops, sampleRoute, signsOnRoute, signsToAnnounce } from '@fms/domain'
import { booleanPointInPolygon } from '@turf/turf'
import type { Feature, FeatureCollection, LineString, MultiPolygon, Polygon } from 'geojson'
import { useEffect, useMemo, useRef } from 'react'
import { SIGN_LABEL } from '@/components/geofences/labels'
import { tr } from '@/lib/i18n'
import type { SignCollection, SignProps } from '@/lib/queries'
import { play } from '@/lib/sound'
import { useTabletToasts } from './toasts'

/** Lebih dari ini dari garis rute = unit tidak di rutenya (parkir/jalan lain): tidak ada toast rambu. */
const OFF_ROUTE_M = 100

/** Judul toast rambu. Jarak dibulatkan ke 10 m (rambu bisa pertama terlihat di bawah 200 m). */
export function signToastFor(s: SignProps, distM: number): { title: string } {
  const d = fmtNumber(Math.round(distM / 10) * 10)
  if (s.sign_type === 'speed_limit')
    return { title: tr('Batas {0} km/jam dalam {1} m', s.speed_limit_kmh ?? '-', d) }
  const what = s.sign_type === 'text' && s.label ? s.label : SIGN_LABEL[s.sign_type]
  return { title: tr('Rambu {0} m: {1}', d, what) }
}

/** Ruas lebih jauh dari ini dari titik rute bukan ruas yang dilewati. */
const ROAD_MATCH_M = 15
/** Arah ruas harus searah garis rute (atau berlawanan, ruas dua arah) dalam batas ini: ruas silang di simpang dibuang. */
const ROAD_BEARING_DEG = 35

const lineDiff = (a: number, b: number) => {
  const d = Math.abs(a - b) % 180
  return d > 90 ? 180 - d : d
}

/**
 * Titik di rute tempat batas speed otomatis (rambu bulat merah dari batas ruas dan zona speed) turun. Ruas yang punya
 * rambu batas speed dari Site Editor dilewati: rambu itu sudah diumumkan `useSignAlerts`.
 */
export function routeLimitDrops(
  route: LineString,
  roads: FeatureCollection | null,
  geofences: FeatureCollection | null,
): { atM: number; limit: number }[] {
  const lines = (roads?.features ?? []).flatMap((f) => {
    const p = f.properties ?? {}
    if (f.geometry.type !== 'LineString' || p.is_active === false || p.has_speed_sign === true) return []
    const limit = Number(p.speed_limit_kmh)
    return Number.isFinite(limit) && limit > 0
      ? [{ coords: f.geometry.coordinates as [number, number][], limit }]
      : []
  })
  const zones = (geofences?.features ?? []).filter(
    (f): f is Feature<Polygon | MultiPolygon> =>
      f.properties?.type === 'speed_zone' &&
      f.properties?.isActive !== false &&
      Number(f.properties?.speedLimitKmh) > 0 &&
      (f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon'),
  )
  if (lines.length === 0 && zones.length === 0) return []
  const samples = sampleRoute(route.coordinates as [number, number][]).map((s) => {
    let best: { off: number; limit: number } | null = null
    for (const l of lines) {
      const a = alongRoute(l.coords, s.lon, s.lat)
      if (!a || a.offM > ROAD_MATCH_M || lineDiff(a.bearingDeg, s.bearingDeg) > ROAD_BEARING_DEG) continue
      if (!best || a.offM < best.off) best = { off: a.offM, limit: l.limit }
    }
    let limit = best?.limit ?? null
    for (const z of zones)
      if (booleanPointInPolygon([s.lon, s.lat], z)) {
        const zl = Number(z.properties?.speedLimitKmh)
        limit = limit == null ? zl : Math.min(limit, zl)
      }
    return { atM: s.atM, limit }
  })
  return limitDrops(samples)
}

/** Judul toast batas speed otomatis: "Batas speed 20 km/jam dalam 200 m" (jarak dibulatkan 10 m). */
export function limitToastTitle(limit: number, distM: number): string {
  return tr('Batas kecepatan {0} km/jam dalam {1} m', limit, fmtNumber(Math.round(distM / 10) * 10))
}

/**
 * Toast + nada ~200 m sebelum batas speed otomatis turun di rute unit (naik tidak diumumkan), sekali per titik per
 * trip; pola dan tampilan sama dengan toast rambu.
 */
export function useLimitAlerts({
  route,
  routeKey,
  me,
  roads,
  geofences,
}: {
  route: LineString | null
  routeKey: string
  me: { lon: number; lat: number } | null
  roads: FeatureCollection | null
  geofences: FeatureCollection | null
}) {
  const push = useTabletToasts((s) => s.push)
  const drops = useMemo(
    () =>
      route
        ? routeLimitDrops(route, roads, geofences).map((d) => ({ id: `lim-${Math.round(d.atM)}`, ...d }))
        : [],
    [route, roads, geofences],
  )
  const announced = useRef(new Set<string>())
  const key = useRef(routeKey)
  if (key.current !== routeKey) {
    key.current = routeKey
    announced.current = new Set()
  }
  const lon = me?.lon
  const lat = me?.lat
  useEffect(() => {
    if (!route || lon == null || lat == null || drops.length === 0) return
    const at = alongRoute(route.coordinates as [number, number][], lon, lat)
    if (!at || at.offM > OFF_ROUTE_M) return
    const due = signsToAnnounce(drops, at.atM, announced.current)
    if (due.length === 0) return
    for (const d of due) {
      announced.current.add(d.id)
      const limit = drops.find((x) => x.id === d.id)?.limit
      if (limit == null) continue
      push({
        id: `${d.id}-${routeKey}`,
        kind: 'sign',
        title: limitToastTitle(limit, d.distM),
        at: Date.now(),
        detail: {
          sign: `${SIGN_LABEL.speed_limit} ${limit}`,
          distance: `${fmtNumber(Math.round(d.distM / 10) * 10)} m`,
        },
      })
    }
    play('sign')
  }, [route, lon, lat, drops, routeKey, push])
}

/**
 * Toast + nada ~200 m sebelum rambu di rute unit (searah perjalanan). Tiap rambu sekali per trip:
 * daftar yang sudah diumumkan dikosongkan saat `routeKey` berganti (muat/kosong, perintah rute).
 */
export function useSignAlerts({
  route,
  routeKey,
  me,
  signs,
}: {
  route: LineString | null
  routeKey: string
  me: { lon: number; lat: number } | null
  signs: SignCollection | null
}) {
  const push = useTabletToasts((s) => s.push)
  const byId = useMemo(
    () => new Map((signs?.features ?? []).map((f) => [f.properties.id, f.properties])),
    [signs],
  )
  const onRoute = useMemo(() => {
    if (!route || !signs) return []
    return signsOnRoute(
      route.coordinates as [number, number][],
      signs.features.map((f) => ({
        id: f.properties.id,
        lon: f.geometry.coordinates[0] as number,
        lat: f.geometry.coordinates[1] as number,
        bearing: f.properties.bearing,
      })),
    )
  }, [route, signs])
  const announced = useRef(new Set<string>())
  const key = useRef(routeKey)
  if (key.current !== routeKey) {
    key.current = routeKey
    announced.current = new Set()
  }
  const lon = me?.lon
  const lat = me?.lat
  useEffect(() => {
    if (!route || lon == null || lat == null || onRoute.length === 0) return
    const at = alongRoute(route.coordinates as [number, number][], lon, lat)
    if (!at || at.offM > OFF_ROUTE_M) return
    const due = signsToAnnounce(onRoute, at.atM, announced.current)
    if (due.length === 0) return
    for (const d of due) {
      announced.current.add(d.id)
      const s = byId.get(d.id)
      if (!s) continue
      push({
        id: `sign-${d.id}-${routeKey}`,
        kind: 'sign',
        ...signToastFor(s, d.distM),
        at: Date.now(),
        detail: {
          sign:
            s.sign_type === 'speed_limit'
              ? `${SIGN_LABEL.speed_limit} ${s.speed_limit_kmh}`
              : SIGN_LABEL[s.sign_type],
          distance: `${fmtNumber(Math.round(d.distM / 10) * 10)} m`,
          road: s.road,
        },
      })
    }
    play('sign')
  }, [route, lon, lat, onRoute, byId, routeKey, push])
}
