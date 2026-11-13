'use client'

import { fmtNumber, limitFromText } from '@fms/domain'
import { SIGN_TYPES, type SignType } from '@fms/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { FeatureCollection } from 'geojson'
import { CircleAlert, CircleCheck, FileUp } from 'lucide-react'
import { useMemo, useState } from 'react'
import { EmptyState, ErrorState } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { LabelText } from '@/components/ui/label'
import { ApiError, api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import type { Preview, PreviewRow } from '@/server/modules/roads/dxf-import.service'
import { SIGN_LABEL } from './labels'
import { notify } from './notify'

const EPSG_OPTIONS = [
  { code: 32750, label: 'UTM 50S (EPSG:32750)' },
  { code: 32749, label: 'UTM 49S (EPSG:32749)' },
  { code: 32650, label: 'UTM 50N (EPSG:32650)' },
  { code: 32651, label: 'UTM 51N (EPSG:32651)' },
] as const

type Mapping = SignType | 'skip' | null
type Status = PreviewRow['status']
type Row = PreviewRow & { mapped: Mapping }

const STATUS_LABEL: Record<Status, string> = {
  ok: 'Oke',
  far: 'Lebih dari 30 m dari road',
  unmapped: 'Blok belum dipetakan',
  no_limit: 'Angka batas tidak ditemukan',
}

function errMsg(e: unknown, fallback: string) {
  return e instanceof ApiError ? e.message : fallback
}

/** Status baris setelah pemetaan blok diubah di klien (tanpa request baru). */
function withMapping(r: PreviewRow, map: Record<string, Mapping>): Row {
  if (r.kind === 'sta' || !r.block) return { ...r, mapped: null }
  const mapped = r.block in map ? (map[r.block] ?? null) : r.signType
  if (mapped === 'skip') return { ...r, mapped }
  const speed = mapped === 'speed_limit'
  const limit = speed ? limitFromText(r.text) : null
  const status: Status =
    r.status === 'far' ? 'far' : !mapped ? 'unmapped' : speed && limit === null ? 'no_limit' : 'ok'
  return { ...r, mapped, signType: mapped, speedLimitKmh: limit, label: speed ? null : r.text, status }
}

/** Import DXF: file + sistem koordinat, pratinjau di tabel dan peta, petakan blok, simpan baris oke. */
export function useDxfImport() {
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [epsg, setEpsg] = useState<number>(32750)
  const [map, setMap] = useState<Record<string, Mapping>>({})

  const preview = useMutation({
    mutationFn: () => {
      const form = new FormData()
      if (file) form.set('file', file)
      form.set('epsg', String(epsg))
      return api<Preview>('/api/site/road-signs/import/preview', { method: 'POST', body: form })
    },
    onSuccess: () => setMap({}),
  })

  const rows = useMemo(() => (preview.data?.rows ?? []).map((r) => withMapping(r, map)), [preview.data, map])
  const saveRows = rows.filter((r) => r.status === 'ok' && r.mapped !== 'skip')

  const save = useMutation({
    mutationFn: () =>
      api<{ batch: string; ids: string[] }>('/api/site/road-signs/import', {
        method: 'POST',
        json: {
          items: saveRows.map((r) => ({
            kind: r.kind,
            block: r.block,
            ...(r.kind === 'sign' && r.signType ? { signType: r.signType } : {}),
            ...(r.speedLimitKmh ? { speedLimitKmh: r.speedLimitKmh } : {}),
            ...(r.label ? { label: r.label.slice(0, 40) } : {}),
            lon: r.lon,
            lat: r.lat,
          })),
        },
      }),
    onSuccess: async (r) => {
      const signs = saveRows.filter((x) => x.kind === 'sign').length
      notify.success(
        tr('{0} rambu dan {1} STA diimport (batch {2})', signs, saveRows.length - signs, r.batch),
      )
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['roads'] }),
        qc.invalidateQueries({ queryKey: ['road-points'] }),
      ])
      close()
    },
    onError: (e) => notify.error(errMsg(e, tr('Gagal mengimport DXF'))),
  })

  const close = () => {
    setOpen(false)
    setFile(null)
    setMap({})
    preview.reset()
  }

  /** Titik pratinjau di peta: oke biru, bermasalah merah bercincin. Baris "Lewati" tidak digambar. */
  const geojson = useMemo<FeatureCollection | null>(
    () =>
      open && preview.data
        ? {
            type: 'FeatureCollection',
            features: rows
              .filter((r) => r.mapped !== 'skip')
              .map((r) => ({
                type: 'Feature',
                geometry: { type: 'Point', coordinates: [r.lon, r.lat] },
                properties: { n: r.n, ok: r.status === 'ok' },
              })),
          }
        : null,
    [open, preview.data, rows],
  )

  return {
    open,
    start: () => setOpen(true),
    close,
    file,
    setFile,
    epsg,
    setEpsg,
    map,
    setBlock: (block: string, v: Mapping) => setMap((m) => ({ ...m, [block]: v })),
    preview,
    rows,
    saveRows,
    save,
    geojson,
  }
}

export type DxfImport = ReturnType<typeof useDxfImport>

const fieldCls = 'flex flex-col gap-1.5 text-label text-ink-2'
const selectCls =
  'h-9 rounded-control border border-line bg-surface-2 px-2 text-ui text-ink focus-visible:outline-2 focus-visible:outline-accent-line'

export function DxfImportPanel({ editor: e }: { editor: DxfImport }) {
  const p = e.preview.data
  const blocks = p?.blocks ?? []
  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-line-subtle px-4 py-3">
        <h2 className="text-section font-semibold text-ink">{tr('Import DXF')}</h2>
        <p className="text-label text-ink-3">
          {tr('Blok rambu (INSERT) dan titik STA (POINT) dari gambar CAD. Garis road tidak diimport.')}
        </p>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4">
        <label className={fieldCls}>
          <LabelText required>{tr('File DXF (maks 5 MB)')}</LabelText>
          <span className="flex items-center gap-3">
            <span className="inline-flex h-9 shrink-0 cursor-pointer items-center rounded-control border border-line bg-surface-2 px-3 text-ui text-ink hover:bg-surface-3">
              {tr('Pilih file')}
            </span>
            <span className="min-w-0 truncate text-dense text-ink-2">
              {e.file?.name ?? tr('Belum ada file')}
            </span>
          </span>
          <input
            type="file"
            accept=".dxf"
            required
            className="sr-only"
            onChange={(ev) => e.setFile(ev.target.files?.[0] ?? null)}
          />
        </label>
        <label className={fieldCls}>
          <LabelText required>{tr('Sistem koordinat')}</LabelText>
          <select
            aria-required
            className={selectCls}
            value={e.epsg}
            onChange={(ev) => e.setEpsg(Number(ev.target.value))}
          >
            {EPSG_OPTIONS.map((o) => (
              <option key={o.code} value={o.code}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={!e.file || e.preview.isPending}
          onClick={() => e.preview.mutate()}
        >
          <FileUp />
          {e.preview.isPending ? tr('Membaca file') : tr('Pratinjau')}
        </Button>

        {e.preview.isError ? (
          <ErrorState message={errMsg(e.preview.error, tr('Gagal membaca DXF'))} />
        ) : !p ? (
          <EmptyState
            title={tr('Belum ada pratinjau')}
            description={tr(
              'Pilih file lalu tekan Pratinjau. Belum ada yang disimpan sampai Simpan ditekan.',
            )}
          />
        ) : (
          <>
            {p.outside ? (
              <p className="flex gap-2 rounded-control border border-st-breakdown px-3 py-2 text-dense text-ink">
                <CircleAlert className="size-4 shrink-0 text-st-breakdown" aria-hidden />
                {tr('Koordinat file jauh dari site. Cek sistem koordinat (EPSG) lalu pratinjau ulang.')}
              </p>
            ) : null}
            <p className="text-label text-ink-3 tabular-nums">
              {tr('{0} baris, {1} entitas lain dilewati', p.rows.length, p.skipped)}
            </p>
            {blocks.length > 0 ? (
              <section aria-label={tr('Pemetaan blok')}>
                <h3 className="pb-1 text-label font-medium text-ink-2">{tr('Pemetaan blok')}</h3>
                <ul>
                  {blocks.map((b) => {
                    const v = b.block in e.map ? e.map[b.block] : b.signType
                    return (
                      <li key={b.block} className="flex flex-col gap-1 border-t border-line-subtle py-2">
                        <span className="flex items-baseline justify-between gap-2 text-dense">
                          <span className="break-all text-ink">{b.block}</span>
                          <span className="shrink-0 text-label text-ink-3 tabular-nums">
                            {tr('{0} buah', b.count)}
                          </span>
                        </span>
                        <select
                          aria-label={tr('Jenis rambu untuk {0}', b.block)}
                          className={cn(selectCls, 'h-8 w-full', !v && 'border-st-breakdown')}
                          value={v ?? ''}
                          onChange={(ev) => e.setBlock(b.block, (ev.target.value || null) as Mapping)}
                        >
                          <option value="">{tr('Belum dipetakan')}</option>
                          <option value="skip">{tr('Lewati')}</option>
                          {SIGN_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {SIGN_LABEL[t]}
                            </option>
                          ))}
                        </select>
                      </li>
                    )
                  })}
                </ul>
              </section>
            ) : null}
            <table className="w-full text-dense">
              <caption className="pb-1 text-left text-label font-medium text-ink-2">{tr('Baris')}</caption>
              <thead>
                <tr className="text-left text-label text-ink-3">
                  <th className="py-1 font-normal">No</th>
                  <th className="py-1 font-normal">{tr('Jenis')}</th>
                  <th className="py-1 font-normal">{tr('Lokasi road')}</th>
                  <th className="py-1 text-right font-normal">{tr('Jarak')}</th>
                </tr>
              </thead>
              <tbody>
                {e.rows.map((r) => (
                  <tr
                    key={r.n}
                    className={cn(
                      'border-t border-line-subtle align-top',
                      r.mapped === 'skip' && 'text-ink-3',
                    )}
                  >
                    <td className="py-1 text-ink-2 tabular-nums">{r.n}</td>
                    <td className="py-1">
                      <span className="block text-ink">
                        {r.kind === 'sta'
                          ? (r.label ?? 'STA')
                          : r.mapped === 'skip'
                            ? tr('Dilewati')
                            : r.signType
                              ? `${SIGN_LABEL[r.signType]}${r.speedLimitKmh ? ` ${r.speedLimitKmh}` : ''}`
                              : (r.block ?? '-')}
                      </span>
                      {r.mapped === 'skip' ? null : (
                        <span
                          className={cn(
                            'flex items-center gap-1 text-label',
                            r.status === 'ok' ? 'text-ink-3' : 'text-st-breakdown',
                          )}
                        >
                          {r.status === 'ok' ? (
                            <CircleCheck className="size-3.5" aria-hidden />
                          ) : (
                            <CircleAlert className="size-3.5" aria-hidden />
                          )}
                          {tr(STATUS_LABEL[r.status])}
                        </span>
                      )}
                    </td>
                    <td className="py-1 text-ink-2">{r.road ?? '-'}</td>
                    <td className="py-1 text-right text-ink-2 tabular-nums">
                      {r.distM === null ? '-' : `${fmtNumber(r.distM, 1)} m`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>
      <div className="flex items-center gap-2 border-t border-line-subtle px-4 py-3">
        <Button
          type="button"
          size="sm"
          disabled={e.saveRows.length === 0 || e.save.isPending}
          onClick={() => e.save.mutate()}
        >
          {e.save.isPending ? tr('Menyimpan') : tr('Simpan {0} baris', e.saveRows.length)}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={e.close}>
          {tr('Batal')}
        </Button>
      </div>
    </div>
  )
}
