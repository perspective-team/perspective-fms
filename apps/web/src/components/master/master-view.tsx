'use client'

import { fmtDate, fmtNumber, startOfSiteDate } from '@fms/domain'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Pin, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { KIND_LABEL as ROAD_KIND_LABEL } from '@/components/geofences/road-panel'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { matchesQuery, SearchInput } from '@/components/shell/search-input'
import { ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { ApiError, api } from '@/lib/api'
import { localized, tr } from '@/lib/i18n'
import { siteNow } from '@/lib/live/store'
import { failed } from '@/lib/query-client'
import { useReadOnly } from '@/lib/read-only'
import { CLASS_LABEL } from '@/lib/status'
import { cn } from '@/lib/utils'
import {
  categoryLabel,
  type DelayCodeRow,
  delayCodeConfig,
  kindLabel,
  type ModelRow,
  type OperatorRow,
  operatorConfig,
  type QuickMessageRow,
  quickMessageConfig,
  roleLabel,
  type UnitRow,
  unitConfig,
} from './master-fields'
import { MaterialTab } from './material-tab'
import { DeleteDialog, RecordDialog, type RecordDialogState } from './record-dialog'
import { type FieldDef, toBody } from './record-form'

type Master = {
  units: UnitRow[]
  operators: OperatorRow[]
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
  delayCodes: DelayCodeRow[]
  quickMessages: QuickMessageRow[]
  models: ModelRow[]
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
      { key: 'quick', label: 'Pesan cepat' },
    ] as const),
  ),
)
type TabKey = (typeof TABS)[number]['key']
type CrudTab = 'units' | 'operators' | 'codes' | 'quick'

const GF_TYPE: Record<string, string> = localized(
  localized(
    localized({
      loading: 'Front loading',
      dumping: 'Dumping point',
      destination: 'Kotak antrean',
      checkpoint: 'Checkpoint',
      speed_zone: 'Zona batas kecepatan',
      restricted: 'Terlarang',
      facility: 'Fasilitas',
    }),
  ),
)

function Th({ children, right }: { children?: React.ReactNode; right?: boolean }) {
  return <th className={cn('px-4 py-2 font-medium', right ? 'text-right' : 'text-left')}>{children}</th>
}

/** Konfigurasi dialog per tab CRUD: isian, endpoint, judul. */
function crudOf(tab: CrudTab, d: Master, mode: 'create' | 'edit') {
  switch (tab) {
    case 'units':
      return {
        ...unitConfig,
        fields: unitConfig.fields(d.models),
        add: tr('Tambah unit'),
        saved: tr('Unit disimpan'),
      }
    case 'operators':
      return {
        ...operatorConfig,
        fields: operatorConfig.fields(mode),
        add: tr('Tambah operator'),
        saved: tr('Operator disimpan'),
      }
    case 'codes':
      return {
        ...delayCodeConfig,
        fields: delayCodeConfig.fields(),
        add: tr('Tambah kode delay'),
        saved: tr('Kode delay disimpan'),
      }
    case 'quick':
      return {
        ...quickMessageConfig,
        fields: quickMessageConfig.fields(),
        add: tr('Tambah pesan cepat'),
        saved: tr('Pesan cepat disimpan'),
      }
  }
}

const isCrud = (t: TabKey): t is CrudTab =>
  t === 'units' || t === 'operators' || t === 'codes' || t === 'quick'

const SEARCH_HINT: Record<TabKey, string> = localized(
  localized(
    localized({
      units: 'Cari unit, model, atau fleet',
      operators: 'Cari nama, ID, NIK, atau crew',
      materials: 'Cari kode atau nama material',
      geofences: 'Cari geofence',
      roads: 'Cari jalan atau segmen',
      codes: 'Cari kode atau nama',
      quick: 'Cari kode atau isi pesan',
    }),
  ),
)

type Editing = RecordDialogState & { tab: CrudTab; title: string }
type Deleting = {
  tab: CrudTab
  key: string
  label: string
  isActive: boolean
  values: Record<string, string>
}

export function MasterView() {
  const readOnly = useReadOnly()
  const qc = useQueryClient()
  const [tab, setTab] = useState<TabKey>('units')
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<Editing | null>(null)
  const [deleting, setDeleting] = useState<Deleting | null>(null)
  const query = useQuery({ queryKey: ['master'], queryFn: () => api<Master>('/api/master/overview') })
  const gf = useMutation({
    mutationFn: (v: { id: string; body: Record<string, unknown> }) =>
      api(`/api/site/geofences/${v.id}`, { method: 'PATCH', json: v.body }),
    onSuccess: () => {
      toast.success(tr('Geofence diperbarui dan langsung berlaku'))
      void qc.invalidateQueries({ queryKey: ['master'] })
      void qc.invalidateQueries({ queryKey: ['geofences'] })
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : tr('Gagal menyimpan geofence')),
  })
  const now = siteNow().getTime()
  const d = query.data

  const openNew = (t: CrudTab) => {
    if (!d) return
    const c = crudOf(t, d, 'create')
    setEditing({ tab: t, key: null, values: { ...c.empty }, isActive: true, title: c.add })
  }
  const openEdit = (t: CrudTab, key: string, values: Record<string, string>, isActive: boolean) =>
    setEditing({ tab: t, key, values, isActive, title: tr('Ubah {0}', key) })

  const actions = (
    t: CrudTab,
    key: string,
    label: string,
    values: Record<string, string>,
    isActive: boolean,
  ) => (
    <td className="px-4 py-1.5">
      {readOnly ? null : (
        <div className="flex items-center justify-end gap-1">
          <Button variant="edit" size="sm" onClick={() => openEdit(t, key, values, isActive)}>
            <Pencil aria-hidden />
            {tr('Ubah')}
          </Button>
          <Button
            variant="danger"
            size="sm"
            onClick={() => setDeleting({ tab: t, key, label, isActive, values })}
          >
            <Trash2 aria-hidden />
            {tr('Hapus')}
          </Button>
        </div>
      )}
    </td>
  )
  const status = (active: boolean) => (
    <td className={cn('px-4 py-1.5', active ? 'text-ink-2' : 'text-ink-3')}>
      {active ? tr('Aktif') : tr('Nonaktif')}
    </td>
  )
  const rowCls = (active: boolean) => cn(!active && 'opacity-60')

  const units = d?.units.filter((u) => matchesQuery(q, u.id, u.modelId, CLASS_LABEL[u.cls], u.fleetId)) ?? []
  const operators =
    d?.operators.filter((o) =>
      matchesQuery(q, o.id, o.name, o.employeeNo, `crew ${o.crew}`, roleLabel(o.role), o.simper?.number),
    ) ?? []
  const geofences =
    d?.geofences.filter((g) => matchesQuery(q, g.id, g.name, GF_TYPE[g.type], g.materialCode)) ?? []
  const roads = d?.roads.filter((r) => matchesQuery(q, r.id, r.roadCode, r.roadName, r.kind)) ?? []
  const codes = d?.delayCodes.filter((c) => matchesQuery(q, c.code, c.name, categoryLabel(c.category))) ?? []
  const quick = d?.quickMessages.filter((m) => matchesQuery(q, m.code, m.text, kindLabel(m.kind))) ?? []
  const shownCount = { units, operators, geofences, roads, codes, quick, materials: [] }[tab].length

  const dlgCfg = editing && d ? crudOf(editing.tab, d, editing.key ? 'edit' : 'create') : null
  const delCfg = deleting && d ? crudOf(deleting.tab, d, 'edit') : null

  return (
    <PageBody>
      <PageHeader
        title="Master Data"
        description={tr(
          'Unit, operator, material, geofence, jalan, kode delay, dan pesan cepat. Data profil simulator operator tidak pernah ditampilkan.',
        )}
      />
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label={tr('Jenis master data')} className="flex flex-wrap gap-1">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => {
                setTab(t.key)
                setQ('')
              }}
              className={cn(
                'h-8 rounded-control border px-3 text-dense',
                tab === t.key
                  ? 'border-accent-line/60 bg-surface-3 text-ink'
                  : 'border-line text-ink-2 hover:bg-surface-2',
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
        <SearchInput value={q} onChange={setQ} placeholder={SEARCH_HINT[tab]} className="ml-auto" />
        {isCrud(tab) && !readOnly ? (
          <Button onClick={() => openNew(tab)} disabled={!d}>
            <Plus aria-hidden />
            {d ? crudOf(tab, d, 'create').add : tr('Tambah')}
          </Button>
        ) : null}
      </div>
      {tab === 'materials' ? (
        <MaterialTab search={q} />
      ) : query.isPending ? (
        <LoadingRows rows={10} />
      ) : failed(query) || !d ? (
        <ErrorState
          message={query.error?.message ?? tr('Master data gagal dimuat')}
          onRetry={() => void query.refetch()}
        />
      ) : q.trim() && shownCount === 0 ? (
        <p className="rounded-control border border-line px-4 py-6 text-ui text-ink-2">
          {tr('Tidak ada yang cocok dengan "{0}". Coba kata lain atau hapus pencarian.', q.trim())}
        </p>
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
                    <Th>Status</Th>
                    <Th>
                      <span className="sr-only">{tr('Aksi')}</span>
                    </Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {units.map((u) => (
                    <tr key={u.id} className={rowCls(u.isActive)}>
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
                      {status(u.isActive)}
                      {actions('units', u.id, u.id, unitConfig.values(u), u.isActive)}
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
                    <Th>Status</Th>
                    <Th>
                      <span className="sr-only">{tr('Aksi')}</span>
                    </Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {operators.map((o) => {
                    const exp = o.simper ? startOfSiteDate(o.simper.expiry).getTime() : null
                    const soon = exp != null && exp - now < 30 * 86_400_000
                    return (
                      <tr key={o.id} className={rowCls(o.isActive)}>
                        <td className="tabular px-4 py-1.5 text-ink-2">{o.id}</td>
                        <td className="px-4 py-1.5 text-ink">{o.name}</td>
                        <td className="px-4 py-1.5 text-ink-2">{o.crew}</td>
                        <td className="px-4 py-1.5 text-ink-2">{roleLabel(o.role)}</td>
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
                        {status(o.isActive)}
                        {actions('operators', o.id, o.name, operatorConfig.values(o), o.isActive)}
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
                    <Th right>{tr('Batas kecepatan (km/jam)')}</Th>
                    <Th>{tr('Aktif')}</Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {geofences.map((g) => (
                    <tr key={g.id}>
                      <td className="tabular px-4 py-1.5 text-ink-2">{g.id}</td>
                      <td className="px-4 py-1.5 text-ink">{g.name}</td>
                      <td className="px-4 py-1.5 text-ink-2">{GF_TYPE[g.type] ?? g.type}</td>
                      <td className="px-4 py-1.5 text-ink-2">{g.materialCode ?? '-'}</td>
                      <td className="px-4 py-1.5 text-right">
                        {g.speedLimitKmh != null ? (
                          <input
                            type="number"
                            disabled={readOnly}
                            min={5}
                            max={80}
                            defaultValue={g.speedLimitKmh}
                            aria-label={tr('Batas kecepatan {0}', g.name)}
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
                          disabled={readOnly}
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
                    <Th right>{tr('Batas kecepatan')}</Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {roads.map((r) => (
                    <tr key={r.id}>
                      <td className="tabular px-4 py-1.5 text-ink-2">{r.id}</td>
                      <td className="px-4 py-1.5 font-semibold text-ink">{r.roadCode}</td>
                      <td className="px-4 py-1.5 text-ink-2">{r.roadName}</td>
                      <td className="px-4 py-1.5 text-ink-2">
                        {ROAD_KIND_LABEL[r.kind as keyof typeof ROAD_KIND_LABEL] ?? r.kind}
                      </td>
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
            ) : tab === 'codes' ? (
              <>
                <thead className="bg-surface-1 text-label text-ink-2">
                  <tr className="border-b border-line">
                    <Th>{tr('Kode')}</Th>
                    <Th>{tr('Kategori')}</Th>
                    <Th>{tr('Nama')}</Th>
                    <Th>Status</Th>
                    <Th>
                      <span className="sr-only">{tr('Aksi')}</span>
                    </Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {codes.map((c) => (
                    <tr key={c.code} className={rowCls(c.isActive)}>
                      <td className="tabular px-4 py-1.5 font-semibold text-ink">{c.code}</td>
                      <td className="px-4 py-1.5 text-ink-2">{categoryLabel(c.category)}</td>
                      <td className="px-4 py-1.5 text-ink">
                        <span className="flex items-center gap-2">
                          {c.name}
                          {c.pinned ? (
                            <span className="inline-flex items-center gap-1 rounded-sign bg-accent/15 px-1.5 text-label text-accent-text">
                              <Pin className="size-3" aria-hidden />
                              {tr('Paling atas')}
                            </span>
                          ) : null}
                        </span>
                      </td>
                      {status(c.isActive)}
                      {actions('codes', c.code, c.code, delayCodeConfig.values(c), c.isActive)}
                    </tr>
                  ))}
                </tbody>
              </>
            ) : (
              <>
                <thead className="bg-surface-1 text-label text-ink-2">
                  <tr className="border-b border-line">
                    <Th>{tr('Kode')}</Th>
                    <Th>{tr('Arah')}</Th>
                    <Th>{tr('Isi pesan')}</Th>
                    <Th right>{tr('Urutan')}</Th>
                    <Th>Status</Th>
                    <Th>
                      <span className="sr-only">{tr('Aksi')}</span>
                    </Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {quick.map((m) => (
                    <tr key={m.code} className={rowCls(m.isActive)}>
                      <td className="tabular px-4 py-1.5 font-semibold text-ink">{m.code}</td>
                      <td className="px-4 py-1.5 text-ink-2">{kindLabel(m.kind)}</td>
                      <td className="px-4 py-1.5 text-ink">{m.text}</td>
                      <td className="tabular px-4 py-1.5 text-right text-ink-2">{m.sort}</td>
                      {status(m.isActive)}
                      {actions('quick', m.code, m.code, quickMessageConfig.values(m), m.isActive)}
                    </tr>
                  ))}
                </tbody>
              </>
            )}
          </table>
        </div>
      )}

      {dlgCfg ? (
        <RecordDialog
          state={editing}
          onClose={() => setEditing(null)}
          title={editing?.title ?? ''}
          fields={dlgCfg.fields}
          createSchema={dlgCfg.createSchema}
          updateSchema={dlgCfg.updateSchema}
          endpoint={dlgCfg.endpoint}
          savedText={dlgCfg.saved}
        />
      ) : null}
      <DeleteDialog
        target={deleting}
        onClose={() => setDeleting(null)}
        endpoint={delCfg?.endpoint ?? ''}
        onDeactivate={() => {
          if (!deleting || !delCfg) return Promise.resolve()
          const fields: FieldDef[] = delCfg.fields
          return api(`${delCfg.endpoint}/${encodeURIComponent(deleting.key)}`, {
            method: 'PATCH',
            json: delCfg.updateSchema.parse(toBody(fields, deleting.values, false, 'edit')),
          })
        }}
      />
    </PageBody>
  )
}
