'use client'

import { fmtDate, fmtNumber } from '@fms/domain'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { ErrorState, LoadingRows } from '@/components/states/states'
import { Switch } from '@/components/ui/switch'
import { ApiError, api } from '@/lib/api'
import { localized, tr } from '@/lib/i18n'
import { siteNow } from '@/lib/live/store'
import { CLASS_LABEL } from '@/lib/status'
import { cn } from '@/lib/utils'
import { MaterialTab } from './material-tab'

type Master = {
  units: {
    id: string
    cls: string
    modelId: string
    year: number | null
    hmStart: number
    devices: Record<string, string | null>
    fleetId: string | null
  }[]
  operators: {
    id: string
    name: string
    employeeNo: string | null
    crew: string
    role: string
    simper: { number: string; permits: string[]; expiry: string } | null
  }[]
  roads: {
    id: string
    roadCode: string
    roadName: string
    kind: string
    lengthM: number
    speedLimitKmh: number
    widthM: number | null
    gradePct: number | null
  }[]
  geofences: {
    id: string
    name: string
    type: string
    speedLimitKmh: number | null
    materialCode: string | null
    isActive: boolean
  }[]
  delayCodes: { code: string; category: string; name: string }[]
}

const TABS = localized(
  localized(
    localized([
      { key: 'units', label: 'Unit' },
      { key: 'operators', label: 'Operator' },
      { key: 'materials', label: 'Material' },
      { key: 'geofences', label: 'Geofence' },
      { key: 'roads', label: 'Jaringan jalan' },
      { key: 'codes', label: 'Kode delay' },
    ] as const),
  ),
)

const GF_TYPE: Record<string, string> = localized(
  localized(
    localized({
      loading: 'Area muat',
      dumping: 'Area buang',
      checkpoint: 'Checkpoint',
      speed_zone: 'Zona speed',
      restricted: 'Terlarang',
      facility: 'Fasilitas',
    }),
  ),
)
const ROLE: Record<string, string> = localized(
  localized(
    localized({
      operator: 'Operator',
      operator_spare: 'Cadangan',
      supervisor: 'Pengawas',
      mechanic: 'Mekanik',
    }),
  ),
)

function Th({ children, right }: { children: React.ReactNode; right?: boolean }) {
  return <th className={cn('px-4 py-2 font-medium', right ? 'text-right' : 'text-left')}>{children}</th>
}

export function MasterView() {
  const qc = useQueryClient()
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('units')
  const q = useQuery({ queryKey: ['master'], queryFn: () => api<Master>('/api/master/overview') })
  const gf = useMutation({
    mutationFn: (v: { id: string; body: Record<string, unknown> }) =>
      api(`/api/site/geofences/${v.id}`, { method: 'PATCH', json: v.body }),
    onSuccess: () => {
      toast.success(tr('Geofence diperbarui, langsung dipakai worker'))
      void qc.invalidateQueries({ queryKey: ['master'] })
      void qc.invalidateQueries({ queryKey: ['geofences'] })
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : tr('Gagal menyimpan geofence')),
  })
  const now = siteNow().getTime()
  const d = q.data

  return (
    <PageBody>
      <PageHeader
        title="Master Data"
        description={tr(
          'Unit, operator, material, geofence, jalan, dan kode delay. Data profil simulator operator tidak pernah ditampilkan.',
        )}
      />
      <div role="tablist" aria-label={tr('Jenis master data')} className="flex gap-1">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={cn(
              'h-8 rounded-control border px-3 text-dense',
              tab === t.key
                ? 'border-accent/60 bg-surface-3 text-ink'
                : 'border-line text-ink-2 hover:bg-surface-2',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'materials' ? (
        <MaterialTab />
      ) : q.isPending ? (
        <LoadingRows rows={10} />
      ) : q.isError || !d ? (
        <ErrorState
          message={q.error?.message ?? tr('Master data gagal dimuat')}
          onRetry={() => void q.refetch()}
        />
      ) : (
        <div className="overflow-auto rounded-control border border-line">
          <table className="w-full text-dense">
            {tab === 'units' ? (
              <>
                <thead className="bg-surface-1 text-label text-ink-2">
                  <tr className="border-b border-line">
                    <Th>Unit</Th>
                    <Th>{tr('Kelas')}</Th>
                    <Th>Model</Th>
                    <Th right>{tr('Tahun')}</Th>
                    <Th>Fleet</Th>
                    <Th>GPS</Th>
                    <Th>Flow meter</Th>
                    <Th>Dashcam</Th>
                    <Th>Tablet</Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {d.units.map((u) => (
                    <tr key={u.id}>
                      <td className="px-4 py-1.5 font-semibold text-ink">{u.id}</td>
                      <td className="px-4 py-1.5 text-ink-2">{CLASS_LABEL[u.cls] ?? u.cls}</td>
                      <td className="px-4 py-1.5 text-ink-2">{u.modelId}</td>
                      <td className="tabular px-4 py-1.5 text-right text-ink-2">{u.year ?? '-'}</td>
                      <td className="px-4 py-1.5 text-ink-2">{u.fleetId ?? '-'}</td>
                      {(['gps_imei', 'fuel_flow_meter', 'dashcam', 'tablet'] as const).map((k) => (
                        <td key={k} className="px-4 py-1.5 text-ink-2">
                          {u.devices[k] ? (
                            <span className="tabular">{u.devices[k]}</span>
                          ) : (
                            <span className="text-ink-3">{tr('Tidak ada')}</span>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </>
            ) : tab === 'operators' ? (
              <>
                <thead className="bg-surface-1 text-label text-ink-2">
                  <tr className="border-b border-line">
                    <Th>ID</Th>
                    <Th>{tr('Nama')}</Th>
                    <Th>Crew</Th>
                    <Th>{tr('Peran')}</Th>
                    <Th>SIMPER</Th>
                    <Th>{tr('Izin alat')}</Th>
                    <Th>{tr('Berlaku sampai')}</Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {d.operators.map((o) => {
                    const exp = o.simper ? new Date(`${o.simper.expiry}T00:00:00+08:00`).getTime() : null
                    const soon = exp != null && exp - now < 30 * 86_400_000
                    return (
                      <tr key={o.id}>
                        <td className="tabular px-4 py-1.5 text-ink-2">{o.id}</td>
                        <td className="px-4 py-1.5 text-ink">{o.name}</td>
                        <td className="px-4 py-1.5 text-ink-2">{o.crew}</td>
                        <td className="px-4 py-1.5 text-ink-2">{ROLE[o.role] ?? o.role}</td>
                        <td className="tabular px-4 py-1.5 text-ink-2">{o.simper?.number ?? '-'}</td>
                        <td className="px-4 py-1.5 text-ink-2">{o.simper?.permits.join(', ') ?? '-'}</td>
                        <td
                          className={cn(
                            'tabular px-4 py-1.5',
                            soon ? 'font-medium text-sev-serious' : 'text-ink-2',
                          )}
                        >
                          {exp ? fmtDate(exp) : '-'}
                          {soon ? tr(' (segera habis)') : ''}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </>
            ) : tab === 'geofences' ? (
              <>
                <thead className="bg-surface-1 text-label text-ink-2">
                  <tr className="border-b border-line">
                    <Th>ID</Th>
                    <Th>{tr('Nama')}</Th>
                    <Th>{tr('Tipe')}</Th>
                    <Th>Material</Th>
                    <Th right>{tr('Batas speed (km/jam)')}</Th>
                    <Th>{tr('Aktif')}</Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {d.geofences.map((g) => (
                    <tr key={g.id}>
                      <td className="tabular px-4 py-1.5 text-ink-2">{g.id}</td>
                      <td className="px-4 py-1.5 text-ink">{g.name}</td>
                      <td className="px-4 py-1.5 text-ink-2">{GF_TYPE[g.type] ?? g.type}</td>
                      <td className="px-4 py-1.5 text-ink-2">{g.materialCode ?? '-'}</td>
                      <td className="px-4 py-1.5 text-right">
                        {g.speedLimitKmh != null ? (
                          <input
                            type="number"
                            min={5}
                            max={80}
                            defaultValue={g.speedLimitKmh}
                            aria-label={tr('Batas speed {0}', g.name)}
                            onBlur={(e) => {
                              const v = Number(e.target.value)
                              if (v && v !== g.speedLimitKmh)
                                gf.mutate({ id: g.id, body: { speedLimitKmh: v } })
                            }}
                            className="tabular h-7 w-20 rounded-control border border-line bg-surface-2 px-2 text-right text-dense text-ink"
                          />
                        ) : (
                          <span className="text-ink-3">-</span>
                        )}
                      </td>
                      <td className="px-4 py-1.5">
                        <Switch
                          checked={g.isActive}
                          aria-label={tr('Aktifkan {0}', g.name)}
                          onCheckedChange={(v) => gf.mutate({ id: g.id, body: { isActive: v } })}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </>
            ) : tab === 'roads' ? (
              <>
                <thead className="bg-surface-1 text-label text-ink-2">
                  <tr className="border-b border-line">
                    <Th>{tr('Segmen')}</Th>
                    <Th>{tr('Nama jalan')}</Th>
                    <Th>{tr('Nama')}</Th>
                    <Th>{tr('Jenis')}</Th>
                    <Th right>{tr('Panjang')}</Th>
                    <Th right>{tr('Lebar')}</Th>
                    <Th right>Grade</Th>
                    <Th right>{tr('Batas speed')}</Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {d.roads.map((r) => (
                    <tr key={r.id}>
                      <td className="tabular px-4 py-1.5 text-ink-2">{r.id}</td>
                      <td className="px-4 py-1.5 font-semibold text-ink">{r.roadCode}</td>
                      <td className="px-4 py-1.5 text-ink-2">{r.roadName}</td>
                      <td className="px-4 py-1.5 text-ink-2">{r.kind}</td>
                      <td className="tabular px-4 py-1.5 text-right text-ink-2">{fmtNumber(r.lengthM)} m</td>
                      <td className="tabular px-4 py-1.5 text-right text-ink-2">{r.widthM ?? '-'} m</td>
                      <td className="tabular px-4 py-1.5 text-right text-ink-2">
                        {fmtNumber(r.gradePct, 1)}%
                      </td>
                      <td className="tabular px-4 py-1.5 text-right text-ink">
                        {tr('{0} km/jam', r.speedLimitKmh)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </>
            ) : (
              <>
                <thead className="bg-surface-1 text-label text-ink-2">
                  <tr className="border-b border-line">
                    <Th>{tr('Kode')}</Th>
                    <Th>{tr('Kategori')}</Th>
                    <Th>{tr('Nama')}</Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {d.delayCodes.map((c) => (
                    <tr key={c.code}>
                      <td className="tabular px-4 py-1.5 font-semibold text-ink">{c.code}</td>
                      <td className="px-4 py-1.5 text-ink-2">
                        {c.category === 'standby'
                          ? 'Standby'
                          : c.category === 'delay'
                            ? 'Delay'
                            : 'Maintenance'}
                      </td>
                      <td className="px-4 py-1.5 text-ink">{c.name}</td>
                    </tr>
                  ))}
                </tbody>
              </>
            )}
          </table>
        </div>
      )}
    </PageBody>
  )
}
