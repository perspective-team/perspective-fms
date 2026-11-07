'use client'

import { fmtNumber, type ReplacementCandidate } from '@fms/domain'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Info } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { toast } from 'sonner'
import { ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { ApiError, api } from '@/lib/api'
import type { ReplacementView } from '@/lib/fleet-setting'
import { localized, tr } from '@/lib/i18n'
import { STATUS_DOT, STATUS_LABEL } from '@/lib/status'
import { cn } from '@/lib/utils'

const REASON_LABEL: Record<string, string> = localized({
  model_incompatible: 'Model tidak bisa dimuat',
  no_payload: 'Payload material belum diisi',
  breakdown: 'Breakdown',
  offline: 'Offline',
  maintenance: 'Maintenance',
})

/** Panel Cari pengganti untuk truk breakdown (dibuka dari papan Breakdown, papan Dispatch, detail alert). */
export function ReplacementSheet({ unitId, onClose }: { unitId: string | null; onClose: () => void }) {
  const qc = useQueryClient()
  const q = useQuery({
    queryKey: ['replacements', unitId],
    queryFn: () =>
      api<ReplacementView>(`/api/dispatch/replacements?unitId=${encodeURIComponent(unitId ?? '')}`),
    enabled: !!unitId,
    refetchInterval: 15_000,
  })
  const [pick, setPick] = useState<ReplacementCandidate | null>(null)
  const v = q.data

  const assign = useMutation({
    mutationFn: (c: ReplacementCandidate) =>
      api('/api/dispatch/replace', {
        method: 'POST',
        json: { brokenUnitId: unitId, replacementUnitId: c.unitId },
      }),
    onSuccess: (_d, c) => {
      if (v?.kind === 'truck')
        toast.success(
          tr('{0} dikeluarkan dari {1}, perintah terkirim ke {2}', v.unitId, v.fleet.name, c.unitId),
        )
      setPick(null)
      for (const k of ['replacements', 'breakdowns', 'dispatch', 'fleet-setting'])
        void qc.invalidateQueries({ queryKey: [k] })
    },
    onError: (e) => {
      toast.error(e instanceof ApiError ? e.message : tr('Pengganti belum ditugaskan. Coba lagi.'))
      setPick(null)
      void q.refetch()
    },
  })

  return (
    <Sheet open={!!unitId} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full gap-0 sm:max-w-[560px]">
        <SheetHeader className="border-b border-line-subtle">
          <SheetTitle className="text-section">{tr('Cari pengganti {0}', unitId ?? '')}</SheetTitle>
          <SheetDescription>
            {v?.kind === 'truck'
              ? tr('{0}, {1}, alat muat {2}', v.fleet.name, v.fleet.materialName, v.fleet.loaderUnitId)
              : tr('Truk pengganti mengambil alih tempat truk yang rusak di fleet.')}
          </SheetDescription>
        </SheetHeader>
        <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-4 py-4">
          {q.isPending ? (
            <LoadingRows rows={6} />
          ) : q.isError || !v ? (
            <ErrorState
              message={q.error?.message ?? tr('Kandidat gagal dimuat')}
              onRetry={() => void q.refetch()}
            />
          ) : v.kind === 'loader' ? (
            <div className="flex flex-col gap-3 text-ui text-ink">
              <p>
                {tr(
                  'Mengganti alat muat berarti mengubah fleet. Aktifkan fleet lain atau pindahkan truk ke fleet aktif.',
                )}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button asChild variant="outline" size="sm">
                  <Link href="/dispatch?tab=setting" onClick={onClose}>
                    {tr('Buka Setting fleet')}
                  </Link>
                </Button>
                <Button asChild variant="ghost" size="sm">
                  {/* dibuka dari papan Dispatch: link ke halaman yang sama tidak berbuat apa-apa, jadi tutup lembarnya */}
                  <Link href="/dispatch" onClick={onClose}>
                    {tr('Buka papan Dispatch')}
                  </Link>
                </Button>
              </div>
            </div>
          ) : v.kind === 'not_needed' ? (
            <p className="text-ui text-ink-2">
              {v.reason === 'unsupported'
                ? tr('Cari pengganti cuma untuk dump truck.')
                : v.reason === 'not_in_breakdown'
                  ? tr('{0} tidak sedang breakdown.', v.unitId)
                  : tr('{0} sudah tidak di fleet mana pun, jadi tidak perlu pengganti.', v.unitId)}
            </p>
          ) : v.kind === 'replaced' ? (
            <p className="flex items-start gap-2 text-ui text-ink">
              <Info className="mt-0.5 size-4 shrink-0 text-accent-text" aria-hidden />
              {tr(
                '{0} sudah diganti {1} (Breakdown #{2}). Setelah perbaikan selesai, kembalikan dari papan Breakdown.',
                v.unitId,
                v.replacementUnitId,
                v.breakdownId,
              )}
            </p>
          ) : (
            <TruckPlan v={v} onPick={setPick} busy={assign.isPending} />
          )}
        </div>
      </SheetContent>

      <Dialog open={!!pick} onOpenChange={(o) => !o && setPick(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {v?.kind === 'truck' && pick ? tr('Tugaskan {0} ke {1}?', pick.unitId, v.fleet.name) : ''}
            </DialogTitle>
            <DialogDescription>
              {v?.kind === 'truck' && pick
                ? tr(
                    '{0} dikeluarkan dari {1} (Breakdown #{2}). {3} menerima perintah pindah ke {1} di tablet.',
                    v.unitId,
                    v.fleet.name,
                    v.breakdownId,
                    pick.unitId,
                  )
                : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPick(null)}>
              {tr('Batal')}
            </Button>
            <Button onClick={() => pick && assign.mutate(pick)} disabled={assign.isPending}>
              {assign.isPending ? tr('Menugaskan') : tr('Tugaskan')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Sheet>
  )
}

function TruckPlan({
  v,
  onPick,
  busy,
}: {
  v: Extract<ReplacementView, { kind: 'truck' }>
  onPick: (c: ReplacementCandidate) => void
  busy: boolean
}) {
  const { context, candidates, unavailable } = v.plan
  const standby = candidates.filter((c) => c.group === 'standby')
  const others = candidates.filter((c) => c.group === 'other_fleet')
  return (
    <>
      <div
        className={cn(
          'flex items-start gap-2 rounded-control border px-3 py-2.5 text-ui',
          context.enough
            ? 'border-line bg-surface-2 text-ink'
            : 'border-sev-serious/60 bg-surface-2 text-ink',
        )}
      >
        {context.enough ? (
          <Info className="mt-0.5 size-4 shrink-0 text-accent-text" aria-hidden />
        ) : (
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-sev-serious" aria-hidden />
        )}
        <span className="tabular">
          {context.enough
            ? tr(
                '{0} masih cukup truk tanpa {1}, MF {2}. Pengganti tidak wajib.',
                v.fleet.name,
                v.unitId,
                fmtNumber(context.mfWithout, 2),
              )
            : tr(
                '{0} kekurangan truk tanpa {1}, MF {2}.',
                v.fleet.name,
                v.unitId,
                fmtNumber(context.mfWithout, 2),
              )}
        </span>
      </div>

      {candidates.length === 0 ? (
        <div className="flex flex-col gap-1 text-ui text-ink-2">
          <p className="font-semibold text-ink">
            {tr('Tidak ada truk yang cocok untuk {0}', v.fleet.loaderUnitId)}
          </p>
          <p>
            {tr(
              'Periksa truk standby di fleet lain, atau buka Setting fleet untuk melihat model yang bisa dimuat.',
            )}
          </p>
        </div>
      ) : (
        <>
          <Group title={tr('Truk standby')}>
            {standby.length === 0 ? (
              <li className="px-3 py-2 text-label text-ink-3">{tr('Tidak ada truk standby yang cocok.')}</li>
            ) : (
              standby.map((c) => <CandidateRow key={c.unitId} c={c} v={v} onPick={onPick} busy={busy} />)
            )}
          </Group>
          {others.length > 0 ? (
            <Group title={tr('Dari fleet lain')}>
              {others.map((c) => (
                <CandidateRow key={c.unitId} c={c} v={v} onPick={onPick} busy={busy} />
              ))}
            </Group>
          ) : null}
        </>
      )}

      {unavailable.length > 0 ? (
        <details className="text-label text-ink-2">
          <summary className="cursor-pointer">{tr('Tidak bisa dipakai ({0})', unavailable.length)}</summary>
          <ul className="mt-1 flex flex-col gap-0.5 pl-4">
            {unavailable.map((u) => (
              <li key={u.unitId}>
                <span className="text-ink">{u.unitId}</span> {u.modelId}: {REASON_LABEL[u.reason] ?? u.reason}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </>
  )
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2" aria-label={title}>
      <h3 className="text-label font-semibold uppercase tracking-wide text-ink-3">{title}</h3>
      <ul className="flex flex-col divide-y divide-line-subtle rounded-control border border-line">
        {children}
      </ul>
    </section>
  )
}

function CandidateRow({
  c,
  v,
  onPick,
  busy,
}: {
  c: ReplacementCandidate
  v: Extract<ReplacementView, { kind: 'truck' }>
  onPick: (c: ReplacementCandidate) => void
  busy: boolean
}) {
  return (
    <li className="flex items-start gap-3 px-3 py-2.5">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <span className="text-ui font-semibold text-ink">{c.unitId}</span>
          <span className="text-label text-ink-2">{c.modelId}</span>
          {c.status ? (
            <span className="inline-flex items-center gap-1 text-label text-ink-2">
              <span aria-hidden className={cn('size-1.5 rounded-full', STATUS_DOT[c.status])} />
              {STATUS_LABEL[c.status]}
            </span>
          ) : null}
        </div>
        <span className="tabular text-label text-ink-2">
          {[
            c.location,
            c.etaMin != null ? tr('Tiba sekitar {0} mnt', c.etaMin) : null,
            c.operatorName ?? tr('Tanpa operator'),
          ]
            .filter(Boolean)
            .join(', ')}
        </span>
        {c.source ? (
          <span className="tabular text-label text-ink-2">
            {tr(
              '{0} MF {1} jadi {2}',
              c.source.fleetId,
              fmtNumber(c.source.mfBefore, 2),
              fmtNumber(c.source.mfAfter, 2),
            )}
            {c.source.short ? (
              <span className="ml-2 inline-flex items-center gap-1 text-sev-serious">
                <AlertTriangle className="size-3 shrink-0" aria-hidden />
                {tr('{0} jadi kurang truk', c.source.fleetId)}
              </span>
            ) : null}
          </span>
        ) : null}
        <span className="tabular text-label text-ink-3">
          {tr('MF {0} jadi {1}', v.fleet.id, fmtNumber(c.targetMfAfter, 2))}
        </span>
      </div>
      <Button size="sm" onClick={() => onPick(c)} disabled={busy} aria-label={tr('Tugaskan {0}', c.unitId)}>
        {tr('Tugaskan')}
      </Button>
    </li>
  )
}
