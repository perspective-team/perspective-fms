'use client'

import { fmtDateTime } from '@fms/domain'
import type { SiteProfileId, SiteProfileJob, SiteProfileStep } from '@fms/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleAlert, CircleCheck, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { confirm } from '@/components/ui/confirm-dialog'
import { ApiError, api } from '@/lib/api'
import { localized, tr } from '@/lib/i18n'

type ProfileOption = {
  id: SiteProfileId
  siteName: string
  region: string
  timezone: string
  tzLabel: string
  commodity: string
}
type Status = { active: SiteProfileId; profiles: ProfileOption[]; job: SiteProfileJob | null }

const STEP_LABEL: Record<SiteProfileStep, string> = localized({
  queued: 'Menunggu worker',
  stopping: 'Menghentikan simulator dan worker',
  master: 'Mengisi master data dan peta',
  history: 'Mengisi histori',
  summary: 'Menyusun ringkasan harian',
})

const busy = (job: SiteProfileJob | null | undefined) => job?.state === 'queued' || job?.state === 'running'

/**
 * Pengaturan > Umum > Profil site (cuma role developer, API juga menolak role lain). Ganti profil = worker seed
 * ulang dengan profil itu, semua data diganti. Status dibaca ulang tiap 2 detik selama proses berjalan.
 */
export function SiteProfileSection() {
  const qc = useQueryClient()
  const q = useQuery({
    queryKey: ['site-profile'],
    queryFn: () => api<Status>('/api/settings/site-profile'),
    // shortcut: polling 2 detik (Redis, bukan DB) hanya saat seed berjalan; ganti ke event SSE kalau sering dipakai
    refetchInterval: (query) => (busy(query.state.data?.job) ? 2000 : false),
  })
  const sw = useMutation({
    mutationFn: (profile: SiteProfileId) =>
      api<Status>('/api/settings/site-profile', { method: 'POST', json: { profile } }),
    onSuccess: (d) => qc.setQueryData(['site-profile'], d),
    onError: (e) => toast.error(e instanceof ApiError ? e.message : tr('Gagal meminta ganti profil site')),
  })

  const d = q.data
  const job = d?.job ?? null
  const nameOf = (id: SiteProfileId) => d?.profiles.find((p) => p.id === id)?.siteName ?? id

  const ask = (p: ProfileOption) =>
    void confirm({
      title: tr('Ganti profil site ke {0}?', p.siteName),
      message: tr(
        'Semua data sekarang (unit, operator, ritase, histori, pengaturan, dan log aktivitas) dihapus lalu diganti data profil ini. Proses butuh beberapa menit dan tidak bisa dibatalkan. Selama proses, peta dan tablet berhenti, lalu worker dan simulator menyala ulang.',
      ),
      confirmLabel: tr('Hapus data dan ganti profil'),
      destructive: true,
      onConfirm: () => sw.mutateAsync(p.id),
    })

  return (
    <section className="rounded-control border border-line bg-surface-1" aria-label={tr('Profil site')}>
      <header className="border-b border-line-subtle px-5 py-3">
        <h2 className="text-section font-semibold text-ink">{tr('Profil site')}</h2>
        <p className="text-dense text-ink-2">
          {tr('Data master, peta, dan zona waktu site yang dipakai demo. Cuma terlihat oleh developer.')}
        </p>
      </header>
      <div className="flex flex-col gap-3 px-5 py-3">
        {q.isPending ? (
          <LoadingRows rows={2} />
        ) : q.isError ? (
          <ErrorState
            message={q.error.message || tr('Profil site gagal dimuat')}
            onRetry={() => void q.refetch()}
          />
        ) : d && d.profiles.length === 0 ? (
          <p className="text-dense text-ink-2">{tr('Belum ada profil site. Cek folder data di server.')}</p>
        ) : d ? (
          <>
            <ul className="divide-y divide-line-subtle rounded-control border border-line">
              {d.profiles.map((p) => {
                const active = p.id === d.active
                return (
                  <li key={p.id} className="flex flex-wrap items-center gap-4 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-ui font-medium text-ink">
                        {p.siteName}
                        {active ? (
                          <span className="ml-2 rounded-control border border-accent-line/60 px-1.5 py-0.5 text-label text-accent-text">
                            {tr('Aktif')}
                          </span>
                        ) : null}
                      </p>
                      <p className="text-dense text-ink-2">
                        {p.commodity}, {p.region}, {p.tzLabel} ({p.timezone})
                      </p>
                    </div>
                    {active ? null : (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busy(job) || sw.isPending}
                        onClick={() => ask(p)}
                      >
                        {tr('Pakai profil ini')}
                      </Button>
                    )}
                  </li>
                )
              })}
            </ul>
            {job ? <JobStatus job={job} name={nameOf(job.profile)} /> : null}
          </>
        ) : null}
      </div>
    </section>
  )
}

function JobStatus({ job, name }: { job: SiteProfileJob; name: string }) {
  if (job.state === 'queued' || job.state === 'running')
    return (
      <p role="status" className="flex items-center gap-2 text-dense text-ink">
        <Loader2 className="size-4 animate-spin text-accent-text" aria-hidden />
        {tr('Sedang seed ulang ke {0}: {1}.', name, STEP_LABEL[job.step])}
      </p>
    )
  if (job.state === 'done')
    return (
      <div role="status" className="flex flex-col gap-1 text-dense">
        <p className="flex items-center gap-2 text-ink">
          <CircleCheck className="size-4 text-st-operating" aria-hidden />
          {tr(
            'Selesai: profil {0} aktif sejak {1}.',
            name,
            job.finishedAt ? fmtDateTime(job.finishedAt) : '-',
          )}
        </p>
        <p className="text-ink-2">
          {tr('Mode make dev: worker dan simulator berhenti sesudah seed, jalankan ulang make dev.')}
        </p>
      </div>
    )
  return (
    <div role="alert" className="flex flex-col gap-1 text-dense">
      <p className="flex items-center gap-2 text-ink">
        <CircleAlert className="size-4 text-st-breakdown" aria-hidden />
        {tr('Gagal ganti ke profil {0}. Cek log worker, perbaiki, lalu coba lagi.', name)}
      </p>
      {job.message ? <p className="font-mono text-label break-all text-ink-2">{job.message}</p> : null}
    </div>
  )
}
