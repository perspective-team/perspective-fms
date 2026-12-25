'use client'

import { effectiveWorkingHours, fmtDuration, fmtNumber, fmtTime, isRain, tzLabel } from '@fms/domain'
import type { WeatherCondition } from '@fms/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, Cloud, CloudFog, CloudRain, CloudSun } from 'lucide-react'
import { toast } from 'sonner'
import { Skeleton } from '@/components/states/states'
import { confirm } from '@/components/ui/confirm-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ApiError, api } from '@/lib/api'
import { localized, tr } from '@/lib/i18n'
import { siteNow, useLive } from '@/lib/live/store'
import { failed } from '@/lib/query-client'

const WEATHER: Record<WeatherCondition, { label: string; Icon: typeof Cloud }> = localized(
  localized(
    localized({
      cerah: { label: 'Cerah', Icon: CloudSun },
      berawan: { label: 'Berawan', Icon: Cloud },
      hujan_ringan: { label: 'Hujan ringan', Icon: CloudRain },
      hujan_lebat: { label: 'Hujan lebat', Icon: CloudRain },
      kabut: { label: 'Kabut', Icon: CloudFog },
    }),
  ),
)

type WeatherState = {
  condition: WeatherCondition
  since: string | null
  shiftStart: string
  now: string
  rainS: number
  rains: { condition: WeatherCondition; startedAt: string; endedAt: string | null }[]
}

/**
 * Menu cuaca topbar: kondisi + "sejak", jam hujan dan jam kerja tanpa hujan shift ini, daftar hujan.
 * Role berhak Dispatch mencatat Hujan/Cerah lewat POST /api/weather, dengan konfirmasi apa yang berubah.
 */
export function WeatherControl({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient()
  const live = useLive((s) => s.weather)
  const setLive = useLive((s) => s.setWeather)
  // cuaca berubah dari tempat lain (Demo Panel, skenario): kunci query ikut berubah, catatan dimuat ulang
  const q = useQuery({
    queryKey: ['weather', live],
    queryFn: () => api<WeatherState>('/api/weather'),
    refetchInterval: 60_000,
  })
  const set = useMutation({
    mutationFn: (condition: WeatherCondition) =>
      api<{ condition: WeatherCondition }>('/api/weather', { method: 'POST', json: { condition } }),
    onSuccess: (r) => {
      setLive(r.condition)
      toast.success(isRain(r.condition) ? tr('Hujan mulai dicatat') : tr('Hujan selesai dicatat'))
      // worker menulis weather_log sesaat setelah event ops
      setTimeout(() => void qc.invalidateQueries({ queryKey: ['weather'] }), 1500)
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : tr('Cuaca gagal disimpan, coba lagi')),
  })

  const W = WEATHER[live]
  const d = q.data
  const rain = isRain(live)
  const since = d && d.condition === live ? d.since : null
  const workH = d
    ? effectiveWorkingHours((Date.parse(d.now) - Date.parse(d.shiftStart)) / 1000, d.rainS)
    : null

  function choose(next: string) {
    const toRain = next === 'hujan'
    if (toRain === rain) return
    const now = siteNow()
    const at = `${fmtTime(now)} ${tzLabel()}`
    void confirm({
      title: toRain ? tr('Catat hujan mulai sekarang?') : tr('Catat hujan selesai?'),
      message: toRain
        ? tr(
            'Jam hujan dihitung mulai {0} sampai dicatat Cerah. Selama hujan, standby unit produksi tidak menurunkan UA, dan produktivitas per jam memakai jam kerja tanpa hujan.',
            at,
          )
        : since
          ? tr(
              'Hujan sejak {0} ditutup {1} ({2}). Jam sesudahnya dihitung sebagai jam kerja biasa.',
              fmtTime(since),
              at,
              fmtDuration((now.getTime() - Date.parse(since)) / 1000),
            )
          : tr('Hujan ditutup {0}. Jam sesudahnya dihitung sebagai jam kerja biasa.', at),
      confirmLabel: toRain ? tr('Catat hujan') : tr('Catat cerah'),
      // sama dengan Demo Panel: Hujan = hujan_lebat
      onConfirm: () => set.mutateAsync(toRain ? 'hujan_lebat' : 'cerah'),
    })
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={tr('Cuaca site: {0}', W.label)}
        className="flex h-9 items-center gap-1.5 rounded-control px-2 text-ui whitespace-nowrap text-ink-2 hover:bg-surface-2 hover:text-ink data-[state=open]:bg-surface-2"
      >
        <W.Icon className="size-4" aria-hidden />
        {W.label}
        {since ? (
          <span className="tabular hidden text-label text-ink-3 2xl:inline">
            {tr('sejak {0}', fmtTime(since))}
          </span>
        ) : null}
        <ChevronDown className="size-4 text-ink-3" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel className="flex items-baseline justify-between gap-2 text-ui text-ink">
          {tr('Cuaca site')}
          {since ? (
            <span className="tabular text-label font-normal text-ink-3">
              {W.label} {tr('sejak {0}', fmtTime(since))}
            </span>
          ) : null}
        </DropdownMenuLabel>
        {canEdit ? (
          <DropdownMenuRadioGroup value={rain ? 'hujan' : 'cerah'} onValueChange={choose}>
            <DropdownMenuRadioItem value="hujan" disabled={set.isPending}>
              <CloudRain className="size-4" aria-hidden /> {tr('Hujan')}
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="cerah" disabled={set.isPending}>
              <CloudSun className="size-4" aria-hidden /> {tr('Cerah')}
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        ) : (
          <p className="px-2 pb-1.5 text-label text-ink-3">
            {tr('Hujan/Cerah dicatat role yang punya akses Dispatch.')}
          </p>
        )}
        <DropdownMenuSeparator />
        <div className="flex flex-col gap-1.5 px-2 py-1.5 text-dense">
          {q.isPending ? (
            <Skeleton className="h-12" />
          ) : failed(q) || !d ? (
            <p className="text-ink-2">
              {tr('Catatan cuaca gagal dimuat. Buka lagi menu ini untuk mencoba.')}
            </p>
          ) : (
            <>
              <p className="tabular flex justify-between gap-2 text-ink-2">
                {tr('Jam hujan shift ini')}
                <span className="font-semibold text-ink">{tr('{0} jam', fmtNumber(d.rainS / 3600, 1))}</span>
              </p>
              <p className="tabular flex justify-between gap-2 text-ink-2">
                {tr('Jam kerja tanpa hujan')}
                <span className="font-semibold text-ink">{tr('{0} jam', fmtNumber(workH, 1))}</span>
              </p>
              {d.rains.length === 0 ? (
                <p className="text-ink-3">{tr('Belum ada hujan tercatat di shift ini.')}</p>
              ) : (
                <ul className="flex flex-col gap-0.5">
                  {d.rains.map((r) => (
                    <li key={r.startedAt} className="tabular flex items-center gap-1.5 text-ink-2">
                      <CloudRain className="size-3.5 shrink-0" aria-hidden />
                      {r.endedAt
                        ? tr('{0} sampai {1} {2}', fmtTime(r.startedAt), fmtTime(r.endedAt), tzLabel())
                        : tr('{0} sampai sekarang', fmtTime(r.startedAt))}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
