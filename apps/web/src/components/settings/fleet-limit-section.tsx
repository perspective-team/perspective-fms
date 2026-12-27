'use client'

import { DEFAULT_FLEET_TRUCKS, FLEET_TRUCKS_CEILING, type FleetLimit } from '@fms/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { LabelText } from '@/components/ui/label'
import { api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { failed } from '@/lib/query-client'
import { cn } from '@/lib/utils'

export const useFleetLimit = (enabled = true) =>
  useQuery({
    queryKey: ['fleet-limit'],
    queryFn: () => api<FleetLimit>('/api/settings/fleet-limit'),
    enabled,
  })

/**
 * Pengaturan > Umum > Batas hauler per fleet (cuma developer, API juga menolak role lain). Per site.
 * `text` null = belum disentuh, isian mengikuti nilai tersimpan; disimpan di halaman supaya ikut penjaga perubahan belum disimpan.
 */
export function FleetLimitSection({
  text,
  setText,
}: {
  text: string | null
  setText: (v: string | null) => void
}) {
  const qc = useQueryClient()
  const q = useFleetLimit()
  const save = useMutation({
    mutationFn: (maxTrucks: number) =>
      api<FleetLimit>('/api/settings/fleet-limit', { method: 'PUT', json: { maxTrucks } }),
    onSuccess: (d) => {
      qc.setQueryData(['fleet-limit'], d)
      setText(null)
      toast.success(tr('Batas hauler disimpan dan langsung berlaku'))
    },
    onError: (e) => toast.error(e.message),
  })
  const value = text ?? String(q.data?.maxTrucks ?? '')
  const n = Number(value)
  const invalid = value === '' || n < 1 || n > FLEET_TRUCKS_CEILING

  return (
    <section
      className="rounded-control border border-line bg-surface-1"
      aria-label={tr('Batas hauler per fleet')}
    >
      <header className="border-b border-line-subtle px-5 py-3">
        <h2 className="text-section font-semibold text-ink">{tr('Batas hauler per fleet')}</h2>
        <p className="text-dense text-ink-2">
          {tr(
            'Berlaku saat fleet dibuat, diubah, diimport, atau diaktifkan, sedangkan memindahkan satu truk selalu boleh. Fleet yang sudah melebihi batas tidak berubah. Hanya terlihat oleh developer.',
          )}
        </p>
      </header>
      <div className="px-5 py-3">
        {q.isPending ? (
          <LoadingRows rows={1} />
        ) : failed(q) ? (
          <ErrorState
            message={q.error.message || tr('Batas hauler gagal dimuat')}
            onRetry={() => void q.refetch()}
          />
        ) : (
          <form
            noValidate
            className="flex flex-wrap items-center gap-x-4 gap-y-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (!invalid && n !== q.data.maxTrucks) save.mutate(n)
            }}
          >
            <label htmlFor="fleet-limit" className="text-ui font-medium text-ink">
              <LabelText required>{tr('Hauler maksimal')}</LabelText>
            </label>
            <Input
              id="fleet-limit"
              placeholder={tr('Contoh: 60')}
              inputMode="numeric"
              maxLength={3}
              aria-required
              aria-invalid={invalid}
              aria-describedby="fleet-limit-hint"
              value={value}
              onChange={(e) => setText(e.target.value.replace(/\D/g, ''))}
              className="w-20 text-right tabular-nums"
            />
            <Button type="submit" size="sm" disabled={invalid || n === q.data.maxTrucks || save.isPending}>
              {save.isPending ? tr('Menyimpan') : tr('Simpan')}
            </Button>
            <span
              id="fleet-limit-hint"
              className={cn('basis-full text-label', invalid ? 'text-st-breakdown' : 'text-ink-3')}
            >
              {invalid
                ? tr('Isi angka {0} sampai {1}', 1, FLEET_TRUCKS_CEILING)
                : tr('Bawaan {0}', DEFAULT_FLEET_TRUCKS)}
            </span>
          </form>
        )}
      </div>
    </section>
  )
}
