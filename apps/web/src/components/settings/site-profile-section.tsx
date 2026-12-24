'use client'

import type { SiteProfileId, SiteProfileJob } from '@fms/shared'
import { useQuery } from '@tanstack/react-query'
import { ErrorState, LoadingRows } from '@/components/states/states'
import { api } from '@/lib/api'
import { tr } from '@/lib/i18n'

type ProfileOption = {
  id: SiteProfileId
  siteName: string
  region: string
  timezone: string
  tzLabel: string
  commodity: string
}
type Status = { active: SiteProfileId; profiles: ProfileOption[]; job: SiteProfileJob | null }

/**
 * Pengaturan > Umum > Profil site (cuma role developer, API juga menolak role lain). Baca saja sejak 21 Des: data
 * tiap site terpisah (satu schema per site) dan pindah site lewat `make site-prod SITE=..` di server (data site lain tetap),
 * bukan seed ulang dari sini yang dulu menghapus semua data.
 */
export function SiteProfileSection() {
  const q = useQuery({
    queryKey: ['site-profile'],
    queryFn: () => api<Status>('/api/settings/site-profile'),
  })
  const d = q.data

  return (
    <section className="rounded-control border border-line bg-surface-1" aria-label={tr('Profil site')}>
      <header className="border-b border-line-subtle px-5 py-3">
        <h2 className="text-section font-semibold text-ink">{tr('Profil site')}</h2>
        <p className="text-dense text-ink-2">
          {tr(
            'Data tiap site terpisah. Pindah site lewat perintah di server, data site lain tidak hilang. Cuma terlihat oleh developer.',
          )}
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
                    <code className="rounded-control bg-surface-2 px-2 py-1 font-mono text-label text-ink-2">
                      {`make site-prod SITE=${p.id}`}
                    </code>
                  )}
                </li>
              )
            })}
          </ul>
        ) : null}
      </div>
    </section>
  )
}
