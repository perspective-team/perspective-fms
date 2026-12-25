'use client'

import { fmtNumber } from '@fms/domain'
import { HAUL_TYPES, type HaulType } from '@fms/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  CircleAlert,
  CircleCheck,
  FileSpreadsheet,
  FileUp,
  type LucideIcon,
  MinusCircle,
  RefreshCw,
  TriangleAlert,
} from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { EmptyState, ErrorState } from '@/components/states/states'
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
import { ApiError, api } from '@/lib/api'
import {
  HAUL_TYPE_LABEL,
  type HaulPlanImportRow,
  type HaulPlanPreview,
  type HaulPlanSaveResult,
  haulTypeFromName,
  monthLabel,
} from '@/lib/haul-plan'
import { localized, tr } from '@/lib/i18n'
import { useReadOnly } from '@/lib/read-only'
import { cn } from '@/lib/utils'

const errMsg = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback)

const STATUS: Record<HaulPlanImportRow['status'], { label: string; className: string }> = localized({
  new: { label: 'Baru', className: 'text-st-operating' },
  changed: { label: 'Berubah', className: 'text-info' },
  same: { label: 'Sama', className: 'text-ink-3' },
  skip: { label: 'Dilewati', className: 'text-ink-3' },
  error: { label: 'Salah', className: 'text-st-breakdown' },
})
const STATUS_ICON: Record<HaulPlanImportRow['status'], LucideIcon> = {
  new: CircleCheck,
  changed: RefreshCw,
  same: MinusCircle,
  skip: MinusCircle,
  error: CircleAlert,
}

function StatusCell({ r }: { r: HaulPlanImportRow }) {
  const Icon = STATUS_ICON[r.status]
  return (
    <span className="flex flex-col gap-0.5">
      <span className={cn('flex items-center gap-1', STATUS[r.status].className)}>
        <Icon className="size-3.5 shrink-0" aria-hidden />
        {STATUS[r.status].label}
      </span>
      {r.errors.map((e) => (
        <span key={e} className="text-st-breakdown">
          {e}
        </span>
      ))}
      {r.warnings.map((w) => (
        <span key={w} className="text-ink-2">
          {w}
        </span>
      ))}
    </span>
  )
}

/** Angka baru, dan angka lama di bawahnya kalau berubah. */
function TonCell({ value, old }: { value: number | null; old: number | null }) {
  // Actual Prod yang kosong di Excel tidak menghapus aktual yang sudah tersimpan
  const shown = value ?? old
  return (
    <td className="tabular py-1.5 pr-2 text-right text-ink">
      {fmtNumber(shown)}
      {old !== null && old !== shown ? (
        <span className="block text-label text-ink-3">{tr('lama {0}', fmtNumber(old))}</span>
      ) : null}
    </td>
  )
}

function Warning({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2 text-dense text-ink">
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-st-delay" aria-hidden />
      {children}
    </p>
  )
}

/** Import plan hauling bulanan dari Excel klien: pilih file dan jenisnya, pratinjau, simpan semua atau tidak sama sekali. */
function HaulPlanImport({ haulType, onClose }: { haulType?: HaulType; onClose: () => void }) {
  const qc = useQueryClient()
  const [file, setFile] = useState<File | null>(null)
  const [type, setType] = useState<HaulType | null>(haulType ?? null)
  const fromName = file ? haulTypeFromName(file.name) : null

  const preview = useMutation({
    mutationFn: (input: { file: File; type: HaulType }) => {
      const form = new FormData()
      form.set('file', input.file)
      form.set('type', input.type)
      return api<HaulPlanPreview>('/api/haul-plan/preview', { method: 'POST', body: form })
    },
  })
  const p = preview.data
  const todo =
    p?.summary.error === 0 ? p.rows.filter((r) => r.status === 'new' || r.status === 'changed') : []

  const save = useMutation({
    mutationFn: () =>
      api<HaulPlanSaveResult>('/api/haul-plan', {
        method: 'POST',
        json: {
          haulType: type,
          items: todo.map(({ month, planTon, reportedTon }) => ({ month, planTon, reportedTon })),
        },
      }),
    onSuccess: (r) => {
      toast.success(
        tr(
          'Plan {0} disimpan: {1} bulan baru, {2} berubah',
          type && HAUL_TYPE_LABEL[type],
          r.created,
          r.updated,
        ),
      )
      void qc.invalidateQueries({ queryKey: ['haul-plan'] })
      // plan jadi target di tab Ringkasan
      void qc.invalidateQueries({ queryKey: ['overview'] })
      onClose()
    },
    onError: (e) => toast.error(errMsg(e, tr('Plan gagal disimpan. Coba lagi.'))),
  })
  const pick = (t: HaulType) => {
    setType(t)
    preview.reset()
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="flex max-h-[92vh] w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(860px,calc(100%-4rem))]">
        <DialogHeader className="border-b border-line-subtle px-5 py-4">
          <DialogTitle className="text-section">{tr('Import plan bulanan dari Excel')}</DialogTitle>
          <DialogDescription>
            {tr(
              'Yang dibaca cuma kolom Month, Plan Prod, dan Actual Prod, dalam ton. Belum ada yang disimpan sampai Simpan ditekan.',
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex min-w-[240px] flex-1 flex-col gap-1.5 text-label text-ink-2">
              <LabelText required>{tr('File Excel (.xlsx, maks 2 MB)')}</LabelText>
              <input
                type="file"
                accept=".xlsx"
                required
                disabled={save.isPending}
                className="peer sr-only"
                // file yang sama sesudah diperbaiki di Excel harus bisa dipilih lagi
                onClick={(ev) => {
                  ev.currentTarget.value = ''
                }}
                onChange={(ev) => {
                  const f = ev.target.files?.[0] ?? null
                  setFile(f)
                  const named = f ? haulTypeFromName(f.name) : null
                  if (named) setType(named)
                  preview.reset()
                }}
              />
              <span className="flex items-center gap-3 rounded-control peer-focus-visible:outline-2 peer-focus-visible:outline-accent-line">
                <span className="inline-flex h-9 shrink-0 cursor-pointer items-center rounded-control border border-line bg-surface-2 px-3 text-ui text-ink hover:bg-surface-3">
                  {tr('Pilih file')}
                </span>
                <span className="min-w-0 truncate text-dense text-ink-2">
                  {file?.name ?? tr('Belum ada file')}
                </span>
              </span>
            </label>
            <fieldset className="flex flex-col gap-1.5" disabled={save.isPending}>
              <legend className="mb-1.5 text-label text-ink-2">
                <LabelText required>{tr('Jenis hauling')}</LabelText>
              </legend>
              <div className="flex gap-1">
                {HAUL_TYPES.map((t) => (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={type === t}
                    onClick={() => pick(t)}
                    className={cn(
                      'h-9 rounded-control border px-3 text-ui',
                      type === t
                        ? 'border-accent-line/60 bg-surface-3 text-ink'
                        : 'border-line text-ink-2 hover:bg-surface-2',
                    )}
                  >
                    {HAUL_TYPE_LABEL[t]}
                  </button>
                ))}
              </div>
            </fieldset>
            <Button
              variant="secondary"
              disabled={!file || !type || preview.isPending || save.isPending}
              onClick={() => file && type && preview.mutate({ file, type })}
            >
              <FileUp />
              {preview.isPending ? tr('Membaca file') : tr('Pratinjau')}
            </Button>
          </div>

          {fromName && type && fromName !== type ? (
            <Warning>
              {tr(
                'Nama file menyebut {0}, tapi yang dipilih {1}. Pastikan jenisnya benar sebelum menyimpan.',
                HAUL_TYPE_LABEL[fromName],
                HAUL_TYPE_LABEL[type],
              )}
            </Warning>
          ) : null}

          {preview.isError ? (
            <ErrorState message={errMsg(preview.error, tr('File Excel gagal dibaca. Coba lagi.'))} />
          ) : !p ? (
            <EmptyState
              title={tr('Belum ada pratinjau')}
              description={tr('Pilih file dan jenis hauling, lalu tekan Pratinjau.')}
            />
          ) : (
            <>
              <p className="text-dense text-ink-2 tabular-nums" role="status">
                {tr(
                  '{0} baru, {1} berubah, {2} sama, {3} dilewati, {4} salah',
                  p.summary.new,
                  p.summary.changed,
                  p.summary.same,
                  p.summary.skip,
                  p.summary.error,
                )}
                {p.summary.error > 0
                  ? tr('. Belum bisa disimpan: perbaiki baris yang salah di Excel lalu pilih filenya lagi.')
                  : todo.length === 0
                    ? tr('. Tidak ada yang perlu disimpan.')
                    : ''}
              </p>
              {p.warnings.map((w) => (
                <Warning key={w}>{w}</Warning>
              ))}
              <div className="overflow-x-auto">
                <table className="w-full text-dense">
                  <thead>
                    <tr className="text-left text-label text-ink-3">
                      <th className="py-1 pr-2 font-normal">{tr('Baris')}</th>
                      <th className="py-1 pr-2 font-normal">{tr('Bulan')}</th>
                      <th className="py-1 pr-2 text-right font-normal">{tr('Plan (ton)')}</th>
                      <th className="py-1 pr-4 text-right font-normal">
                        {tr('Aktual dari Excel klien (ton)')}
                      </th>
                      <th className="py-1 font-normal">{tr('Status')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {p.rows.map((r) => (
                      <tr key={r.n} className="border-t border-line-subtle align-top">
                        <td className="py-1.5 pr-2 text-ink-2 tabular-nums">{r.n}</td>
                        <td className="py-1.5 pr-2 whitespace-nowrap text-ink">
                          {r.month ? monthLabel(r.month) : r.label || '-'}
                        </td>
                        <TonCell value={r.planTon} old={r.old?.planTon ?? null} />
                        <TonCell value={r.reportedTon} old={r.old?.reportedTon ?? null} />
                        <td className="max-w-[320px] py-1.5 pl-2">
                          <StatusCell r={r} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
        <DialogFooter className="border-t border-line-subtle px-5 py-3">
          <Button variant="ghost" size="sm" disabled={save.isPending} onClick={onClose}>
            {tr('Batal')}
          </Button>
          <Button size="sm" disabled={todo.length === 0 || save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? tr('Menyimpan') : tr('Simpan {0} bulan', todo.length)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Tombol "Import plan" + dialognya. Pemanggil memastikan orangnya punya akses Pengaturan; owner tidak melihatnya. */
export function HaulPlanImportButton({ haulType }: { haulType?: HaulType }) {
  const readOnly = useReadOnly()
  const [open, setOpen] = useState(false)
  if (readOnly) return null
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <FileSpreadsheet /> {tr('Import plan')}
      </Button>
      {open ? <HaulPlanImport haulType={haulType} onClose={() => setOpen(false)} /> : null}
    </>
  )
}
