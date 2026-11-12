'use client'

import { alongRoute, fmtNumber, signsOnRoute, signsToAnnounce } from '@fms/domain'
import type { LineString } from 'geojson'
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
