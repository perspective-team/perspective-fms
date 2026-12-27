'use client'

import { fmtNumber, type LoaderCandidate, type ReplacementCandidate } from '@fms/domain'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Info, Settings2 } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { toast } from 'sonner'
import { SearchBox } from '@/components/dispatch/search-box'
import { StatusBadge } from '@/components/live/status-badge'
import { SiteLink as Link } from '@/components/site-link'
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
import { failed } from '@/lib/query-client'
import { cn } from '@/lib/utils'

const REASON_LABEL: Record<string, string> = localized({
  model_incompatible: 'Model tidak bisa dimuat',
  no_payload: 'Payload material belum diisi',
  breakdown: 'Breakdown',
  offline: 'Offline',
  maintenance: 'Maintenance',
})

const LOADER_REASON_LABEL: Record<string, string> = localized({
  model_incompatible: 'Tidak bisa memuat semua model truk fleet ini',
  breakdown: 'Breakdown',
  offline: 'Offline',
  maintenance: 'Maintenance',
})

type TruckView = Extract<ReplacementView, { kind: 'truck' }>
type LoaderView = Extract<ReplacementView, { kind: 'loader' }>

/** Panel Cari pengganti truk/excavator breakdown (dibuka dari papan Breakdown, papan Dispatch, detail alert). */
export function ReplacementSheet({ unitId, onClose }: { unitId: string | null; onClose: () => void }) {
  const qc = useQueryClient()
  const q = useQuery({
    queryKey: ['replacements', unitId],
    queryFn: () =>
      api<ReplacementView>(`/api/dispatch/replacements?unit=${encodeURIComponent(unitId ?? '')}`),
    enabled: !!unitId,
    refetchInterval: 15_000,
  })
  const [pick, setPick] = useState<string | null>(null)
  const v = q.data
  const truckPick = v?.kind === 'truck' ? v.plan.candidates.find((c) => c.unitId === pick) : undefined
  const loaderPick = v?.kind === 'loader' ? v.plan.candidates.find((c) => c.unitId === pick) : undefined

  const assign = useMutation({
    mutationFn: (replacementUnitId: string) =>
      api('/api/dispatch/replace', { method: 'POST', json: { brokenUnitId: unitId, replacementUnitId } }),
    onSuccess: (_d, c) => {
      if (v?.kind === 'truck')
        toast.success(tr('{0} dikeluarkan dari {1}, perintah terkirim ke {2}', v.unitId, v.fleet.name, c))
      if (v?.kind === 'loader') toast.success(tr('{0} sekarang alat muat {1}', c, v.fleet.name))
      setPick(null)
      for (const k of ['replacements', 'breakdowns', 'dispatch', 'fleet-setting', 'fleets'])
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
            {v?.kind === 'truck' || v?.kind === 'loader'
              ? v.fleet.loaderUnitId
                ? tr('{0}, {1}, alat muat {2}', v.fleet.name, v.fleet.materialName, v.fleet.loaderUnitId)
                : `${v.fleet.name}, ${v.fleet.materialName}`
              : tr('Pengganti mengambil alih tempat unit yang rusak di fleet.')}
          </SheetDescription>
        </SheetHeader>
        <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-4 py-4">
          {q.isPending ? (
            <LoadingRows rows={6} />
          ) : failed(q) || !v ? (
            <ErrorState
              message={q.error?.message ?? tr('Kandidat gagal dimuat')}
              onRetry={() => void q.refetch()}
            />
          ) : v.kind === 'loader' ? (
            <LoaderPlan v={v} onPick={setPick} busy={assign.isPending} />
          ) : v.kind === 'not_needed' ? (
            <div className="flex flex-col items-start gap-3 rounded-control border border-dashed border-line p-4 text-ui text-ink-2">
              <p>
                {v.reason === 'unsupported'
                  ? tr(
                      'Cari pengganti hanya untuk hauler (dump truck, ADT) dan alat muat (excavator, wheel loader).',
                    )
                  : v.reason === 'not_in_breakdown'
                    ? tr('{0} tidak sedang breakdown.', v.unitId)
                    : tr('{0} sudah tidak di fleet mana pun, jadi tidak perlu pengganti.', v.unitId)}
              </p>
              <Button size="sm" variant="secondary" onClick={onClose}>
                {tr('Tutup')}
              </Button>
            </div>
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
              {v?.kind === 'truck' && truckPick
                ? tr('Tugaskan {0} ke {1}?', truckPick.unitId, v.fleet.name)
                : v?.kind === 'loader' && loaderPick
                  ? tr('Ganti {0} dengan {1}?', v.unitId, loaderPick.unitId)
                  : ''}
            </DialogTitle>
            <DialogDescription>
              {v?.kind === 'truck' && truckPick
                ? tr(
                    '{0} dikeluarkan dari {1} (Breakdown #{2}). {3} menerima perintah pindah ke {1} di tablet.',
                    v.unitId,
                    v.fleet.name,
                    v.breakdownId,
                    truckPick.unitId,
                  )
                : v?.kind === 'loader' && loaderPick
                  ? [
                      tr(
                        '{0} memuat {1} mulai sekarang; front loading, dumping point, dan truk tetap. Setelah {2} selesai diperbaiki, kembalikan dari papan Breakdown.',
                        loaderPick.unitId,
                        v.fleet.name,
                        v.unitId,
                      ),
                      loaderPick.source
                        ? tr(
                            '{0} dinonaktifkan dan {1} truknya menerima perintah pindah ke tanpa fleet.',
                            loaderPick.source.fleetName,
                            loaderPick.source.trucks,
                          )
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' ')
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

function ContextBox({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <div
      className={cn(
        'flex items-start gap-2 rounded-control border bg-surface-2 px-3 py-2.5 text-ui text-ink',
        ok ? 'border-line' : 'border-sev-serious/60',
      )}
    >
      {ok ? (
        <Info className="mt-0.5 size-4 shrink-0 text-accent-text" aria-hidden />
      ) : (
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-sev-serious" aria-hidden />
      )}
      <span className="tabular">{children}</span>
    </div>
  )
}

/** Kosong: kenapa tidak ada kandidat + jalan keluar (Setting fleet, alasan per unit di bawah). */
function NoCandidate({ title, body, hasReasons }: { title: string; body: string; hasReasons: boolean }) {
  return (
    <div className="flex flex-col items-start gap-2 rounded-control border border-dashed border-line p-4 text-ui text-ink-2">
      <p className="font-semibold text-ink">{title}</p>
      <p>{body}</p>
      {hasReasons ? <p className="text-label">{tr('Alasan tiap unit ada di daftar di bawah.')}</p> : null}
      <Button asChild size="sm" variant="secondary">
        <Link href="/dispatch?tab=setting">
          <Settings2 /> {tr('Buka Setting fleet')}
        </Link>
      </Button>
    </div>
  )
}

function Unavailable({
  list,
  labels,
  open,
}: {
  list: { unitId: string; modelId: string; reason: string }[]
  labels: Record<string, string>
  open?: boolean
}) {
  if (list.length === 0) return null
  return (
    <details open={open} className="text-label text-ink-2">
      <summary className="cursor-pointer">{tr('Tidak bisa dipakai ({0})', list.length)}</summary>
      <ul className="mt-1 flex flex-col gap-0.5 pl-4">
        {list.map((u) => (
          <li key={u.unitId} className="border-l-4 border-l-st-breakdown pl-2">
            <span className="text-ink">{u.unitId}</span> {u.modelId}: {labels[u.reason] ?? u.reason}
          </li>
        ))}
      </ul>
    </details>
  )
}

function TruckPlan({ v, onPick, busy }: { v: TruckView; onPick: (unitId: string) => void; busy: boolean }) {
  const { context, candidates, unavailable } = v.plan
  const [search, setSearch] = useState('')
  const needle = search.trim().toLowerCase()
  const shown = needle
    ? candidates.filter((c) =>
        [c.unitId, c.modelId, c.operatorName, c.location, c.source?.fleetId].some((s) =>
          s?.toLowerCase().includes(needle),
        ),
      )
    : candidates
  const standby = shown.filter((c) => c.group === 'standby')
  const others = shown.filter((c) => c.group === 'other_fleet')
  return (
    <>
      <ContextBox ok={context.enough}>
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
      </ContextBox>

      {candidates.length === 0 ? (
        <NoCandidate
          title={tr('Tidak ada truk yang cocok untuk {0}', v.fleet.name)}
          body={tr('Periksa truk standby di fleet lain, atau isi payload material truk di Master Data.')}
          hasReasons={unavailable.length > 0}
        />
      ) : (
        <>
          <SearchBox
            value={search}
            onChange={setSearch}
            label={tr('Cari truk, model, operator, atau lokasi')}
          />
          {shown.length === 0 ? (
            <div className="flex flex-col items-start gap-2 rounded-control border border-dashed border-line p-4 text-ui text-ink-2">
              <p>{tr('Tidak ada truk yang cocok dengan "{0}".', search.trim())}</p>
              <Button size="sm" variant="secondary" onClick={() => setSearch('')}>
                {tr('Hapus filter')}
              </Button>
            </div>
          ) : (
            <>
              <Group title={tr('Truk standby')}>
                {standby.length === 0 ? (
                  <li className="px-3 py-2 text-label text-ink-3">
                    {tr('Tidak ada truk standby yang cocok.')}
                  </li>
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
        </>
      )}
      <Unavailable list={unavailable} labels={REASON_LABEL} open={candidates.length === 0} />
    </>
  )
}

function LoaderPlan({ v, onPick, busy }: { v: LoaderView; onPick: (unitId: string) => void; busy: boolean }) {
  const { context, candidates, unavailable } = v.plan
  const idle = candidates.filter((c) => c.group === 'idle')
  const others = candidates.filter((c) => c.group === 'other_fleet')
  return (
    <>
      <ContextBox ok={false}>
        {tr(
          '{0} berhenti muat selama {1} breakdown, {2} truk menunggu.',
          v.fleet.name,
          v.unitId,
          context.trucks,
        )}
      </ContextBox>

      {candidates.length === 0 ? (
        <NoCandidate
          title={tr('Tidak ada excavator yang cocok untuk {0}', v.fleet.name)}
          body={tr(
            'Excavator pengganti harus bisa memuat semua model truk di fleet ini dan tidak sedang rusak.',
          )}
          hasReasons={unavailable.length > 0}
        />
      ) : (
        <>
          <Group title={tr('Excavator bebas')}>
            {idle.length === 0 ? (
              <li className="px-3 py-2 text-label text-ink-3">
                {tr('Tidak ada excavator bebas yang cocok.')}
              </li>
            ) : (
              idle.map((c) => <LoaderRow key={c.unitId} c={c} v={v} onPick={onPick} busy={busy} />)
            )}
          </Group>
          {others.length > 0 ? (
            <Group title={tr('Dari fleet lain')}>
              {others.map((c) => (
                <LoaderRow key={c.unitId} c={c} v={v} onPick={onPick} busy={busy} />
              ))}
            </Group>
          ) : null}
        </>
      )}
      <Unavailable list={unavailable} labels={LOADER_REASON_LABEL} open={candidates.length === 0} />
    </>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2" aria-label={title}>
      <h3 className="text-label font-semibold uppercase tracking-wide text-ink-3">{title}</h3>
      <ul className="flex flex-col divide-y divide-line-subtle rounded-control border border-line">
        {children}
      </ul>
    </section>
  )
}

function UnitHead({
  unitId,
  modelId,
  status,
}: {
  unitId: string
  modelId: string
  status: LoaderCandidate['status']
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3">
      <span className="text-ui font-semibold text-ink">{unitId}</span>
      <span className="text-label text-ink-2">{modelId}</span>
      {status ? <StatusBadge status={status} /> : null}
    </div>
  )
}

function PickButton({
  unitId,
  onPick,
  busy,
}: {
  unitId: string
  onPick: (id: string) => void
  busy: boolean
}) {
  return (
    <Button size="sm" onClick={() => onPick(unitId)} disabled={busy} aria-label={tr('Tugaskan {0}', unitId)}>
      {tr('Tugaskan')}
    </Button>
  )
}

function CandidateRow({
  c,
  v,
  onPick,
  busy,
}: {
  c: ReplacementCandidate
  v: TruckView
  onPick: (unitId: string) => void
  busy: boolean
}) {
  return (
    <li
      className={cn(
        'flex items-center gap-3 border-l-4 px-3 py-2.5',
        c.source?.short ? 'border-l-st-delay' : 'border-l-st-operating',
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <UnitHead unitId={c.unitId} modelId={c.modelId} status={c.status} />
        <dl className="tabular grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1 text-label leading-[normal]">
          <Fact label={tr('Posisi sekarang')}>{c.location ?? '-'}</Fact>
          <Fact label={tr('Estimasi tiba')}>{c.etaMin != null ? tr('Sekitar {0} mnt', c.etaMin) : '-'}</Fact>
          <Fact label={tr('Operator')}>{c.operatorName ?? tr('Tanpa operator')}</Fact>
          {c.source ? (
            <Fact label={tr('Fleet asal')}>
              {tr(
                '{0} MF {1} jadi {2}',
                c.source.fleetId,
                fmtNumber(c.source.mfBefore, 2),
                fmtNumber(c.source.mfAfter, 2),
              )}
              {c.source.short ? (
                <span className="inline-flex items-center gap-1 text-sev-serious">
                  <AlertTriangle className="size-3 shrink-0" aria-hidden />
                  {tr('{0} jadi kurang truk', c.source.fleetId)}
                </span>
              ) : null}
            </Fact>
          ) : null}
          <Fact label={tr('MF fleet ini')}>
            {tr('{0} jadi {1}', v.fleet.id, fmtNumber(c.targetMfAfter, 2))}
          </Fact>
        </dl>
      </div>
      <PickButton unitId={c.unitId} onPick={onPick} busy={busy} />
    </li>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-ink-3">{label}</dt>
      <dd className="flex min-w-0 flex-wrap items-center gap-x-2 text-ink-2">{children}</dd>
    </>
  )
}

function LoaderRow({
  c,
  v,
  onPick,
  busy,
}: {
  c: LoaderCandidate
  v: LoaderView
  onPick: (unitId: string) => void
  busy: boolean
}) {
  return (
    <li
      className={cn(
        'flex items-center gap-3 border-l-4 px-3 py-2.5',
        c.source ? 'border-l-st-delay' : 'border-l-st-operating',
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <UnitHead unitId={c.unitId} modelId={c.modelId} status={c.status} />
        <dl className="tabular grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1 text-label leading-[normal]">
          <Fact label={tr('Posisi sekarang')}>{c.location ?? '-'}</Fact>
          <Fact label={tr('Waktu muat')}>
            {tr('{0} mnt (sebelumnya {1})', fmtNumber(c.loadMinAfter, 1), fmtNumber(v.fleet.loadMin, 1))}
          </Fact>
          <Fact label={tr('MF fleet ini')}>
            {tr('{0} jadi {1}', v.fleet.id, fmtNumber(c.targetMfAfter, 2))}
          </Fact>
        </dl>
        {c.source ? (
          <span className="inline-flex items-center gap-1 text-label leading-[normal] text-sev-serious">
            <AlertTriangle className="size-3 shrink-0" aria-hidden />
            {tr('{0} berhenti, {1} truk jadi tanpa fleet', c.source.fleetName, c.source.trucks)}
          </span>
        ) : null}
      </div>
      <PickButton unitId={c.unitId} onPick={onPick} busy={busy} />
    </li>
  )
}
