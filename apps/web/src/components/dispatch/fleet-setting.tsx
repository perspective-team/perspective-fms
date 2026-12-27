'use client'

import { classifyMatchFactor, fmtNumber, nominalPayload } from '@fms/domain'
import { useQuery } from '@tanstack/react-query'
import { FileSpreadsheet, Pencil, Plus, Power, Search, Truck } from 'lucide-react'
import { useState } from 'react'
import { EmptyState, ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import type { FleetCard, FleetSetting as FleetSettingData } from '@/lib/fleet-setting'
import { tr } from '@/lib/i18n'
import { useLive } from '@/lib/live/store'
import { payloadRowsFrom, useMaterials } from '@/lib/materials'
import { failed } from '@/lib/query-client'
import { useReadOnly } from '@/lib/read-only'
import { cn } from '@/lib/utils'
import { FleetEditor } from './fleet-editor'
import { FleetImport } from './fleet-import'
import { matchesText } from './fleet-search'
import { SearchBox, useSearchQuery } from './search-box'

export const MF_BAND_LABEL = (mf: number) => {
  const band = classifyMatchFactor(mf)
  return band === 'over'
    ? tr('Kelebihan truk')
    : band === 'under'
      ? tr('Kekurangan truk')
      : band === 'balanced'
        ? tr('Seimbang')
        : tr('Tanpa truk')
}

export const MF_BAND_TEXT = (mf: number) => {
  const band = classifyMatchFactor(mf)
  return band === 'balanced'
    ? 'text-st-operating'
    : band === 'over'
      ? 'text-st-delay'
      : band === 'under'
        ? 'text-sev-serious'
        : 'text-ink-3'
}

/** Tab Setting fleet: kartu per fleet (aktif dulu) dan editor panel samping. */
export function FleetSetting() {
  const readOnly = useReadOnly()
  const q = useQuery({
    queryKey: ['fleet-setting'],
    queryFn: () => api<FleetSettingData>('/api/fleets/setting'),
  })
  const [editing, setEditing] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)
  const [search, setSearch] = useSearchQuery()
  // data fleet saja, tanpa kode truk: "02" tidak boleh memunculkan fleet karena DT-102 (keputusan PO)
  const fleets = (q.data?.fleets ?? []).filter((f) =>
    matchesText(search, [f.id, f.name, f.materialName, f.loadName, f.dumpName]),
  )

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-dense text-ink-2">
          {tr('Satu fleet = satu alat muat, satu front loading, satu dumping point, dan truknya.')}
        </p>
        <div className="flex flex-wrap gap-2">
          <SearchBox value={search} onChange={setSearch} label={tr('Cari fleet, unit, atau operator')} />
          {readOnly ? null : (
            <>
              <Button variant="outline" onClick={() => setImporting(true)} disabled={!q.data}>
                <FileSpreadsheet /> {tr('Import Excel')}
              </Button>
              <Button onClick={() => setEditing('new')} disabled={!q.data}>
                <Plus /> {tr('Fleet baru')}
              </Button>
            </>
          )}
        </div>
      </div>
      <FleetImport open={importing} onClose={() => setImporting(false)} />
      {q.isPending ? (
        <LoadingRows rows={6} />
      ) : failed(q) || !q.data ? (
        <ErrorState
          message={q.error?.message ?? tr('Setting fleet gagal dimuat')}
          onRetry={() => void q.refetch()}
        />
      ) : q.data.fleets.length === 0 ? (
        <EmptyState
          icon={Truck}
          title={tr('Belum ada fleet')}
          description={
            readOnly ? undefined : tr('Buat fleet pertama: pilih front loading, dumping point, dan truknya.')
          }
          action={
            readOnly ? undefined : (
              <Button onClick={() => setEditing('new')}>
                <Plus /> {tr('Fleet baru')}
              </Button>
            )
          }
        />
      ) : fleets.length === 0 ? (
        <EmptyState
          icon={Search}
          title={tr('Tidak ada fleet yang cocok')}
          description={tr(
            'Kata cari tidak cocok dengan fleet, alat muat, operator, material, atau lokasi. Cari truk di tab Papan.',
          )}
          action={
            <Button variant="secondary" size="sm" onClick={() => setSearch('')}>
              {tr('Hapus filter')}
            </Button>
          }
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {fleets.map((f) => (
            <FleetCardView key={f.id} f={f} onEdit={() => setEditing(f.id)} />
          ))}
        </div>
      )}
      {q.data ? <FleetEditor fleetId={editing} data={q.data} onClose={() => setEditing(null)} /> : null}
    </div>
  )
}

function FleetCardView({ f, onEdit }: { f: FleetCard; onEdit: () => void }) {
  const readOnly = useReadOnly()
  // produksi shift berjalan dari KPI live worker (SSE): ritase x payload truk per material
  const measured = useLive((s) => s.kpi?.fleets?.find((k) => k.id === f.id))
  const materials = useMaterials()
  const payload = materials.data
    ? nominalPayload(payloadRowsFrom(materials.data.materials), f.calibration.truck_model, f.materialCode)
        .payload
    : null
  return (
    <article
      aria-label={f.name}
      className={cn(
        'flex flex-col gap-3 rounded-control border bg-surface-1 p-4',
        f.isActive ? 'border-line' : 'border-line-subtle',
      )}
    >
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <h2 className="truncate text-section font-semibold text-ink">{f.name}</h2>
          <span className="text-label text-ink-3">{f.id}</span>
        </div>
        <span
          className={cn(
            'inline-flex shrink-0 items-center gap-1 text-label',
            f.isActive ? 'text-st-operating' : 'text-ink-3',
          )}
        >
          <Power className="size-3.5" aria-hidden />
          {f.isActive ? tr('Aktif') : tr('Nonaktif')}
        </span>
      </header>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-dense">
        <dt className="text-ink-3">{tr('Front loading')}</dt>
        <dd className="text-ink">{f.loadName}</dd>
        <dt className="text-ink-3">{tr('Waktu muat')}</dt>
        <dd className="text-ink tabular">{tr('{0} mnt per truk', fmtNumber(f.calibration.load_min, 1))}</dd>
        <dt className="text-ink-3">{tr('Dumping point')}</dt>
        <dd className="text-ink">{f.dumpName ?? '-'}</dd>
        <dt className="text-ink-3">Material</dt>
        <dd className="text-ink">{f.materialName}</dd>
        <dt className="text-ink-3">{tr('Jarak angkut')}</dt>
        <dd className="tabular text-ink">{f.haulKm != null ? `${fmtNumber(f.haulKm, 2)} km` : '-'}</dd>
        <dt className="text-ink-3">{tr('Hauler')}</dt>
        <dd className="tabular text-ink">
          {payload != null
            ? tr('{0} truk, muatan {1} {2}/rit', f.truckIds.length, fmtNumber(payload), f.materialUnit)
            : tr('{0} truk', f.truckIds.length)}
        </dd>
        <dt className="text-ink-3">{tr('Produksi shift')}</dt>
        <dd className="tabular text-ink">
          {f.isActive
            ? tr('{0} {1}, {2} rit', fmtNumber(measured?.volume ?? 0), f.materialUnit, measured?.ritase ?? 0)
            : '-'}
        </dd>
      </dl>
      <div className="flex items-end justify-between gap-3 border-t border-line-subtle pt-3">
        <div className="flex flex-col">
          <span className="text-label text-ink-3">{tr('MF rencana')}</span>
          <span className={cn('tabular text-section font-semibold', MF_BAND_TEXT(f.mfPlan))}>
            {f.isActive ? fmtNumber(f.mfPlan, 2) : '-'}
          </span>
          <span className="text-label text-ink-2">
            {f.isActive ? MF_BAND_LABEL(f.mfPlan) : tr('Fleet nonaktif')}
          </span>
        </div>
        {readOnly ? null : (
          <Button variant="outline" size="sm" onClick={onEdit} aria-label={tr('Ubah {0}', f.name)}>
            <Pencil /> {tr('Ubah')}
          </Button>
        )}
      </div>
    </article>
  )
}
