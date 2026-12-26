'use client'

import { fmtDateTime, fmtNumber } from '@fms/domain'
import { HAUL_GROUPS, type HaulGroup } from '@fms/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleAlert, FileUp, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { EmptyState, ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { LabelText } from '@/components/ui/label'
import { SearchSelect } from '@/components/ui/search-select'
import { ApiError, api } from '@/lib/api'
import {
  guessHaulGroup,
  HAUL_LABEL,
  type HaulPlanDto,
  type HaulPlanImportRow,
  type HaulPlanPreview,
} from '@/lib/haul-plan'
import { tr } from '@/lib/i18n'
import { failed } from '@/lib/query-client'
import { useReadOnly } from '@/lib/read-only'
import { cn } from '@/lib/utils'

const errMsg = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback)

const STATUS_TEXT = (s: HaulPlanImportRow['status']) =>
  ({ new: tr('Baru'), replace: tr('Menimpa'), same: tr('Tidak berubah'), error: tr('Salah') })[s]

/** Import plan satu kelompok: pilih file, pratinjau per bulan, simpan. */
function ImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const [file, setFile] = useState<File | null>(null)
  const [group, setGroup] = useState<HaulGroup | ''>('')
  const preview = useMutation({
    mutationFn: () => {
      const form = new FormData()
      if (file) form.set('file', file)
      form.set('group', group)
      return api<HaulPlanPreview>('/api/haul-plans/preview', { method: 'POST', body: form })
    },
  })
  const p = preview.data
  const ready = p?.rows.filter((r) => r.plan && r.status !== 'same') ?? []
  const wrong = p?.rows.filter((r) => r.status === 'error').length ?? 0
  const close = () => {
    setFile(null)
    setGroup('')
    preview.reset()
    onClose()
  }
  const save = useMutation({
    mutationFn: () =>
      api<{ saved: number }>('/api/haul-plans', {
        method: 'POST',
        json: { group: p?.group, plans: ready.map((r) => r.plan) },
      }),
    onSuccess: (r) => {
      toast.success(tr('Plan {0} bulan disimpan', r.saved))
      for (const k of ['haul-plans', 'overview', 'production', 'fuel', 'report'])
        void qc.invalidateQueries({ queryKey: [k] })
      close()
    },
    onError: (e) => toast.error(errMsg(e, tr('Plan belum tersimpan. Coba lagi.'))),
  })

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="flex max-h-[92vh] w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(960px,calc(100%-4rem))]">
        <DialogHeader className="border-b border-line-subtle px-5 py-4">
          <DialogTitle className="text-section">{tr('Import plan bulanan')}</DialogTitle>
          <DialogDescription>
            {tr(
              'Satu file untuk satu kelompok, satu baris per bulan. Yang dibaca kolom Plan dan Actual Prod. Baris Q1 sampai Q4 dan YTD dilewati.',
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex min-w-[260px] flex-1 flex-col gap-1.5 text-label text-ink-2">
              <LabelText required>{tr('File Excel (.xlsx, maks 2 MB)')}</LabelText>
              <span className="flex items-center gap-3">
                <span className="inline-flex h-9 shrink-0 cursor-pointer items-center rounded-control border border-line bg-surface-2 px-3 text-ui text-ink hover:bg-surface-3">
                  {tr('Pilih file')}
                </span>
                <span className="min-w-0 truncate text-dense text-ink-2">
                  {file?.name ?? tr('Belum ada file')}
                </span>
              </span>
              <input
                type="file"
                accept=".xlsx"
                className="sr-only"
                onChange={(ev) => {
                  const f = ev.target.files?.[0] ?? null
                  setFile(f)
                  setGroup((f && guessHaulGroup(f.name)) || '')
                  preview.reset()
                }}
              />
            </label>
            <div className="flex w-56 flex-col gap-1.5 text-label text-ink-2">
              <LabelText required>{tr('Kelompok hauling')}</LabelText>
              <SearchSelect
                aria-label={tr('Kelompok hauling')}
                aria-required
                value={group}
                onChange={(v) => {
                  setGroup(v as HaulGroup | '')
                  preview.reset()
                }}
                placeholder={tr('Pilih kelompok')}
                options={HAUL_GROUPS.map((g) => ({ value: g as HaulGroup | '', label: HAUL_LABEL[g] }))}
              />
            </div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={!file || !group || preview.isPending}
              onClick={() => preview.mutate()}
            >
              <FileUp />
              {preview.isPending ? tr('Membaca file') : tr('Pratinjau')}
            </Button>
          </div>
          {preview.isError ? (
            <ErrorState message={errMsg(preview.error, tr('File Excel gagal dibaca. Coba lagi.'))} />
          ) : !p ? (
            <EmptyState
              title={tr('Belum ada pratinjau')}
              description={tr('Pilih file dan kelompoknya, lalu tekan Pratinjau.')}
            />
          ) : (
            <>
              <p className="tabular text-dense text-ink-2">
                {tr('{0} bulan akan disimpan ke {1}.', ready.length, HAUL_LABEL[p.group])}
                {wrong > 0 ? ` ${tr('{0} baris salah tidak ikut disimpan.', wrong)}` : ''}
                {p.skipped.length > 0 ? ` ${tr('Dilewati: {0}.', p.skipped.join(', '))}` : ''}
              </p>
              <table className="w-full text-dense">
                <thead>
                  <tr className="text-left text-label text-ink-3">
                    <th className="py-1 pr-2 font-normal">{tr('Bulan')}</th>
                    <PlanHeads />
                    <th className="py-1 pl-4 font-normal">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {p.rows.map((r) => (
                    <tr
                      key={r.n}
                      className={cn(
                        'border-t border-line-subtle align-top',
                        r.status === 'same' && 'text-ink-3',
                      )}
                    >
                      <td className="py-1.5 pr-2 text-ink">{r.label}</td>
                      <PlanCells p={r.plan} />
                      <td className="max-w-[280px] py-1.5 pl-4">
                        <span className={r.status === 'error' ? 'text-st-breakdown' : undefined}>
                          {STATUS_TEXT(r.status)}
                        </span>
                        {[...r.errors, ...r.warnings].map((m) => (
                          <span key={m} className="flex items-start gap-1 text-label text-sev-serious">
                            {r.errors.length ? (
                              <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                            ) : (
                              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                            )}
                            {m}
                          </span>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
        <DialogFooter className="border-t border-line-subtle px-5 py-3">
          <Button type="button" variant="ghost" size="sm" onClick={close}>
            {tr('Batal')}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={ready.length === 0 || save.isPending}
            onClick={() => save.mutate()}
          >
            {save.isPending ? tr('Menyimpan') : tr('Simpan {0} bulan', ready.length)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

type PlanNumbers = Pick<
  HaulPlanDto,
  'productionTon' | 'reportedTon' | 'distanceM' | 'uaUnits' | 'ewhH' | 'fuelRatio' | 'fuelL'
>

function PlanHeads() {
  return [
    tr('Plan (ton)'),
    tr('Aktual dari Excel (ton)'),
    tr('Jarak (km)'),
    tr('Unit'),
    tr('EWH (jam)'),
    'Fuel ratio (L/ton km)',
    'Fuel (L)',
  ].map((h) => (
    <th key={h} className="px-2 py-1 text-right font-normal">
      {h}
    </th>
  ))
}

function PlanCells({ p }: { p: PlanNumbers | null }) {
  const cells: [string, string][] = [
    ['ton', fmtNumber(p?.productionTon)],
    ['reported', fmtNumber(p?.reportedTon)],
    ['km', fmtNumber(p?.distanceM == null ? null : p.distanceM / 1000, 1)],
    ['unit', fmtNumber(p?.uaUnits, 1)],
    ['ewh', fmtNumber(p?.ewhH)],
    ['fr', fmtNumber(p?.fuelRatio, 3)],
    ['fuel', fmtNumber(p?.fuelL)],
  ]
  return cells.map(([k, v]) => (
    <td key={k} className="tabular px-2 py-1.5 text-right">
      {v}
    </td>
  ))
}

/** Pengaturan > Plan bulanan: plan tersimpan per kelompok + import Excel. */
export function HaulPlanSection() {
  const q = useQuery({ queryKey: ['haul-plans'], queryFn: () => api<HaulPlanDto[]>('/api/haul-plans') })
  const [open, setOpen] = useState(false)
  const readOnly = useReadOnly()
  if (q.isPending) return <LoadingRows rows={6} />
  if (failed(q) || !q.data)
    return (
      <ErrorState
        message={q.error?.message ?? tr('Plan bulanan gagal dimuat')}
        onRetry={() => void q.refetch()}
      />
    )
  return (
    <>
      <section className="rounded-control border border-line bg-surface-1" aria-label={tr('Plan bulanan')}>
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line-subtle px-5 py-3">
          <div>
            <h2 className="text-section font-semibold text-ink">{tr('Plan bulanan')}</h2>
            <p className="text-dense text-ink-2">
              {tr(
                'Plan hauling internal dan eksternal untuk Performance dan laporan. Import ulang menimpa bulan yang sama.',
              )}
            </p>
          </div>
          {readOnly ? null : (
            <Button size="sm" onClick={() => setOpen(true)}>
              <FileUp />
              {tr('Import Excel')}
            </Button>
          )}
        </header>
        {q.data.length === 0 ? (
          <div className="p-5">
            <EmptyState
              title={tr('Belum ada plan')}
              description={tr('Import Excel plan internal dan eksternal, satu file per kelompok.')}
            />
          </div>
        ) : (
          HAUL_GROUPS.map((g) => {
            const rows = q.data.filter((p) => p.group === g)
            if (rows.length === 0) return null
            return (
              <div key={g} className="overflow-x-auto border-b border-line-subtle px-5 py-3 last:border-b-0">
                <h3 className="pb-1 text-ui font-semibold text-ink">{HAUL_LABEL[g]}</h3>
                <table className="w-full text-dense">
                  <thead>
                    <tr className="text-left text-label text-ink-3">
                      <th className="py-1 pr-2 font-normal">{tr('Bulan')}</th>
                      <PlanHeads />
                      <th className="py-1 pl-4 font-normal">{tr('Diubah')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((p) => (
                      <tr key={p.month} className="border-t border-line-subtle text-ink-2">
                        <td className="tabular py-1.5 pr-2 text-ink">{p.month}</td>
                        <PlanCells p={p} />
                        <td className="py-1.5 pl-4 whitespace-nowrap">
                          {p.updatedBy ? `${p.updatedBy}, ${fmtDateTime(p.updatedAt)}` : tr('Data awal site')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          })
        )}
      </section>
      <ImportDialog open={open} onClose={() => setOpen(false)} />
    </>
  )
}
