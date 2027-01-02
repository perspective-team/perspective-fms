'use client'

import { fmtNumber } from '@fms/domain'
import type { UiEvent, UnitLive } from '@fms/shared'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { localizeData, tr } from '@/lib/i18n'
import { sitePath, splitSite } from '@/lib/site-path'
import { useSiteRouter } from '@/lib/site-router'
import { leaveTo, roleChanged } from './leave'
import { useLive, useUnits } from './store'

type ServerEvent =
  | UiEvent
  | { type: 'snapshot'; data: { units: UnitLive[]; kpi: import('@fms/shared').KpiShift | null } }

/** Akun dan role-nya sekarang. Status kosong = server tidak terjangkau. */
async function readMe() {
  const res = await fetch('/api/auth/me', { credentials: 'same-origin' }).catch(() => null)
  return { status: res?.status, me: await res?.json().catch(() => null) }
}

/**
 * Tersambung ke `/api/stream` (SSE) dan menyalurkan event ke store. Reconnect dengan backoff.
 * `role`: role yang dipakai layout saat ini.
 */
export function LiveConnector({ role }: { role: string }) {
  const qc = useQueryClient()
  const router = useSiteRouter()
  const shownRole = useRef(role)
  shownRole.current = role
  useEffect(() => {
    let es: EventSource | null = null
    let retry = 0
    let timer: ReturnType<typeof setTimeout> | null = null
    let stopped = false
    let opened = false
    const live = useLive.getState()

    const handle = (ev: ServerEvent) => {
      const s = useLive.getState()
      switch (ev.type) {
        case 'snapshot':
          useUnits.getState().applySnapshot(ev.data.units)
          if (ev.data.kpi) s.setKpi(ev.data.kpi)
          return
        case 'units':
          useUnits.getState().applyLite(ev.data)
          return
        case 'clock':
          s.setClock(ev.data)
          return
        case 'kpi':
          s.setKpi(ev.data)
          return
        case 'cycle': {
          const d = ev.data as {
            id: number | null
            unitId: string
            payload: number
            material: string
            status: string
            ts: string
            rit: number
          }
          if (d.status !== 'valid') return
          s.pushFeed({
            id: `cycle-${d.id ?? `${d.unitId}-${d.ts}`}`,
            ts: d.ts,
            kind: 'cycle',
            unitId: d.unitId,
            title: tr('{0} selesai ritase ke-{1}', d.unitId, d.rit),
            detail: `${fmtNumber(d.payload, 1)} ${s.kpi?.production[d.material]?.unit ?? ''}`.trim(),
          })
          return
        }
        case 'zone': {
          const d = ev.data
          if (!d.geofenceId) return
          s.pushFeed({
            id: `zone-${d.unitId}-${d.geofenceId}-${d.ts}-${d.kind}`,
            ts: d.ts,
            kind: 'zone',
            unitId: d.unitId,
            geofenceId: d.geofenceId,
            dir: d.kind === 'enter' ? 'enter' : 'exit',
            title:
              d.kind === 'enter'
                ? tr('{0} masuk {1}', d.unitId, d.geofenceId)
                : tr('{0} keluar {1}', d.unitId, d.geofenceId),
          })
          return
        }
        case 'alert':
        case 'alert_updated':
          s.upsertAlert(ev.data)
          if (ev.type === 'alert') {
            s.setOpenAlerts(s.openAlerts + 1)
            s.pushFeed({
              id: `alert-${ev.data.id}`,
              ts: ev.data.createdAt,
              kind: 'alert',
              unitId: ev.data.unitId,
              title: ev.data.title,
              detail: ev.data.locationLabel,
              severity: ev.data.severity,
            })
          }
          return
        case 'message': {
          const d = ev.data as Record<string, unknown>
          window.dispatchEvent(new CustomEvent('fms:message', { detail: d }))
          if (d.kind !== 'read' && d.senderKind === 'operator') {
            s.pushFeed({
              id: `msg-${d.id}`,
              ts: String(d.createdAt),
              kind: 'message',
              unitId: (d.senderUnitId as string) ?? null,
              title: tr('Pesan dari {0}', d.senderUnitId),
              detail: String(d.body),
            })
          }
          return
        }
        case 'breakdown_updated':
          window.dispatchEvent(new CustomEvent('fms:breakdown', { detail: ev.data }))
          return
        case 'p2h_updated':
          window.dispatchEvent(new CustomEvent('fms:p2h'))
          return
        case 'operator_changed':
          useUnits.getState().setOperator(ev.data)
          window.dispatchEvent(new CustomEvent('fms:operator', { detail: ev.data }))
          return
        case 'shift_ended':
          toast.info(tr('{0} shift selesai, {1}', ev.data.unitId, ev.data.operatorName))
          return
        case 'order':
        case 'order_updated':
        case 'suggestion':
          window.dispatchEvent(new CustomEvent('fms:dispatch', { detail: ev }))
          return
        case 'site_changed': {
          if (ev.data.kind === 'access') {
            void qc.invalidateQueries({ queryKey: ['access'] })
            void qc.invalidateQueries({ queryKey: ['access-history'] })
            // layout (rail, AccessWatcher) dirender ulang dengan hak akses terbaru
            router.refresh()
            return
          }
          const keys = {
            geofence: [['geofences'], ['fleet-setting']],
            route: [['routes']],
            road: [['roads'], ['routes'], ['fleet-setting']],
            fleets: [
              ['fleets'],
              ['fleet-setting'],
              ['fleet-limit'],
              ['dispatch'],
              ['breakdowns'],
              ['replacements'],
            ],
            rules: [['settings']],
            shifts: [['shift-schedule'], ['shifts']],
            basemap: [['site-map'], ['site-basemaps']],
            basemap_status: [['site-basemaps']],
            overlay: [['site-map'], ['site-overlays']],
            cutover: [['cutover'], ['unit-stats'], ['overview'], ['production'], ['fuel']],
            // tanpa ['settings']: isian Pengaturan yang belum disimpan tidak hilang
            materials: [
              ['materials'],
              ['fleets'],
              ['overview'],
              ['production'],
              ['fuel'],
              ['dispatch'],
              ['master'],
              ['fleet-setting'],
            ],
          }
          for (const queryKey of keys[ev.data.kind]) void qc.invalidateQueries({ queryKey })
          return
        }
        default:
          return
      }
    }

    const connect = () => {
      if (stopped) return
      es = new EventSource(sitePath('/api/stream'))
      useLive.getState().setConnection(retry === 0 ? 'connecting' : 'reconnecting')
      es.onopen = () => {
        retry = 0
        useLive.getState().setConnection('live')
        // sambung ulang: server tidak memutar ulang alert/chat/perintah selama putus, ambil ulang data.
        // tanpa ['settings']: isian Pengaturan yang belum disimpan tidak hilang
        if (opened) {
          void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'settings' })
          // role yang berubah selama putus tidak dikabari. Tanpa perubahan jangan refresh: sesudah deploy itu jadi muat
          // ulang penuh dan isian yang belum disimpan hilang
          void readMe().then(({ me }) => {
            if (!stopped && roleChanged(me, splitSite(window.location.pathname).site, shownRole.current))
              router.refresh()
          })
        }
        opened = true
      }
      es.onmessage = (m) => {
        try {
          handle(localizeData(JSON.parse(m.data) as ServerEvent))
        } catch {
          // pesan rusak dilewati
        }
      }
      es.onerror = async () => {
        if (es?.readyState === EventSource.CLOSED) {
          es.close()
          // bisa ditutup server karena aksesnya dicabut: cek dulu sebelum sambung ulang
          const { status, me } = await readMe()
          const to = leaveTo(status, me, splitSite(window.location.pathname).site)
          if (to) {
            // perubahan belum disimpan: pengguna bisa memilih tetap di halaman ini, yang sudah tidak live
            useLive.getState().setConnection('offline')
            window.location.href = to
            return
          }
          retry++
          useLive.getState().setConnection(retry > 3 ? 'offline' : 'reconnecting')
          timer = setTimeout(connect, Math.min(30_000, 1000 * 2 ** Math.min(retry, 5)))
        } else {
          useLive.getState().setConnection('reconnecting')
        }
      }
    }
    connect()
    live.setConnection('connecting')
    return () => {
      stopped = true
      if (timer) clearTimeout(timer)
      es?.close()
    }
  }, [qc, router])
  return null
}
