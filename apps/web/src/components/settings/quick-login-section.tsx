'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { ErrorState, LoadingRows } from '@/components/states/states'
import { confirm } from '@/components/ui/confirm-dialog'
import { Switch } from '@/components/ui/switch'
import { api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { failed } from '@/lib/query-client'

type QuickLogin = { enabled: boolean; updatedBy: string | null; updatedAt: string | null }

/** Pengaturan > Umum > Masuk cepat (cuma developer, API juga menolak role lain). Berlaku di semua site. */
export function QuickLoginSection() {
  const qc = useQueryClient()
  const q = useQuery({
    queryKey: ['quick-login'],
    queryFn: () => api<QuickLogin>('/api/settings/quick-login'),
  })
  const save = useMutation({
    mutationFn: (enabled: boolean) =>
      api<QuickLogin>('/api/settings/quick-login', { method: 'PUT', json: { enabled } }),
    onSuccess: (d) => qc.setQueryData(['quick-login'], d),
    onError: (e) => toast.error(e.message),
  })

  function change(enabled: boolean) {
    if (enabled) return save.mutate(true)
    void confirm({
      title: tr('Matikan masuk cepat?'),
      message: tr('Akun demo yang sedang masuk akan keluar.'),
      confirmLabel: tr('Matikan'),
      onConfirm: () => save.mutateAsync(false),
    })
  }

  return (
    <section className="rounded-control border border-line bg-surface-1" aria-label={tr('Masuk cepat')}>
      <header className="border-b border-line-subtle px-5 py-3">
        <h2 className="text-section font-semibold text-ink">{tr('Masuk cepat')}</h2>
        <p className="text-dense text-ink-2">
          {tr(
            'Tombol akun demo di halaman masuk, untuk semua site. Mati = akun demo tidak bisa masuk. Hanya terlihat oleh developer.',
          )}
        </p>
      </header>
      <div className="flex flex-col gap-3 px-5 py-3">
        {q.isPending ? (
          <LoadingRows rows={1} />
        ) : failed(q) ? (
          <ErrorState
            message={q.error.message || tr('Setelan masuk cepat gagal dimuat')}
            onRetry={() => void q.refetch()}
          />
        ) : (
          <>
            <div className="flex items-center gap-3">
              <Switch
                id="quick-login"
                checked={q.data.enabled}
                disabled={save.isPending}
                onCheckedChange={change}
              />
              <label htmlFor="quick-login" className="text-ui text-ink">
                {q.data.enabled ? tr('Masuk cepat menyala') : tr('Masuk cepat mati')}
              </label>
            </div>
            {q.data.enabled ? (
              <p className="flex items-start gap-2 rounded-control border border-st-delay bg-st-delay/10 px-3 py-2 text-dense text-ink">
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-st-delay" aria-hidden />
                {tr('Masuk cepat menyala. Siapa pun yang tahu alamat ini bisa masuk memakai akun demo.')}
              </p>
            ) : null}
          </>
        )}
      </div>
    </section>
  )
}
