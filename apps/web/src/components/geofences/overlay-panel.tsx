'use client'

import { fmtNumber } from '@fms/domain'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CircleAlert, Eye, FileUp, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { EmptyState, ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { confirm } from '@/components/ui/confirm-dialog'
import { LabelText } from '@/components/ui/label'
import { SearchSelect } from '@/components/ui/search-select'
import { Switch } from '@/components/ui/switch'
import { ApiError, api } from '@/lib/api'
import { localized, tr } from '@/lib/i18n'
import { useOverlays } from '@/lib/queries'
import { failed } from '@/lib/query-client'
import type { OverlayPreview } from '@/server/modules/site-map/overlay.service'
import { notify } from './notify'

type Bounds = [number, number, number, number]

/** Zona UTM yang didukung server (`OVERLAY_EPSG`), urut barat ke timur, dengan contoh wilayah. */
const ZONE_REGION: Record<number, string> = localized({
  32750: 'Kaltim selatan, Kalsel, Kalteng timur',
  32650: 'Kaltim utara (Berau), Kaltara',
  32751: 'Sulawesi selatan dan tenggara, NTT',
  32651: 'Sulawesi utara dan tengah',
  32752: 'Maluku, Halmahera selatan',
  32652: 'Halmahera utara dan tengah, Morotai',
  32753: 'Papua Barat selatan',
  32653: 'Papua Barat utara',
})
const ZONES = [32750, 32650, 32751, 32651, 32752, 32652, 32753, 32653].map((code) => ({
  code,
  name: `UTM ${code % 100}${code > 32700 ? 'S' : 'N'}`,
}))

/** Zona UTM dari titik tengah site (bujur 6 derajat per zona, S di selatan khatulistiwa); di luar daftar = 52S. */
export function zoneForSite(center: [number, number] | undefined): number {
  if (!center) return 32752
  const [lon, lat] = center
  const code = (lat < 0 ? 32700 : 32600) + Math.floor((lon + 180) / 6) + 1
  return ZONES.some((z) => z.code === code) ? code : 32752
}

const ZONE_TOAST = 'dxf-zone'

function errMsg(e: unknown, fallback: string) {
  return e instanceof ApiError ? e.message : fallback
}

/** Import DXF desain pit: file + zona UTM, pratinjau (digambar di peta editor), simpan jadi overlay. */
export function useOverlayImport(siteCenter?: [number, number]) {
  const qc = useQueryClient()
  const [file, setFile] = useState<File | null>(null)
  // null = belum dipilih user, pakai zona lokasi site
  const [picked, setEpsg] = useState<number | null>(null)
  const epsg = picked ?? zoneForSite(siteCenter)

  const preview = useMutation({
    // `z` dipakai tombol saran zona (state `epsg` belum berganti saat mutate dipanggil)
    mutationFn: (z?: number) => {
      const form = new FormData()
      if (file) form.set('file', file)
      form.set('epsg', String(z ?? epsg))
      return api<OverlayPreview>('/api/site/overlays/preview', { method: 'POST', body: form })
    },
    // satu toast zona saja: hasil baru menggantikan yang lama, zona benar menutupnya
    onSuccess: (p) => {
      if (p.outsideSite)
        notify.warningOnce(ZONE_TOAST, tr('Desain jatuh di luar area site. Zona UTM kemungkinan salah.'))
      else notify.dismiss(ZONE_TOAST)
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'OUT_OF_REGION')
        notify.warningOnce(ZONE_TOAST, tr('Desain jatuh di luar Indonesia. Zona UTM kemungkinan salah.'))
      else notify.dismiss(ZONE_TOAST)
    },
  })
  const err = preview.error
  const suggested =
    preview.data?.suggestedEpsg ??
    (err instanceof ApiError && typeof err.extra.suggestedEpsg === 'number' ? err.extra.suggestedEpsg : null)
  const applySuggested = () => {
    if (suggested === null) return
    setEpsg(suggested)
    preview.mutate(suggested)
  }

  const reset = () => {
    setFile(null)
    preview.reset()
  }

  const save = useMutation({
    mutationFn: (p: OverlayPreview) =>
      api('/api/site/overlays', {
        method: 'POST',
        json: { name: p.name, epsg: p.epsg, fileName: file?.name ?? p.name, data: p.data },
      }),
    onSuccess: async () => {
      notify.success(tr('Desain pit disimpan'))
      reset()
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['site-overlays'] }),
        qc.invalidateQueries({ queryKey: ['site-map'] }),
      ])
    },
    onError: (e) => notify.error(errMsg(e, tr('Gagal menyimpan desain pit'))),
  })

  return { file, setFile, epsg, setEpsg, preview, save, reset, suggested, applySuggested }
}

export type OverlayImport = ReturnType<typeof useOverlayImport>

const fieldCls = 'flex flex-col gap-1.5 text-label text-ink-2'

/** Zona salah: tombol pindah ke zona yang menaruh desain di dalam site, atau saran cek manual kalau tidak ketemu. */
function ZoneFix({ editor: e }: { editor: OverlayImport }) {
  const z = ZONES.find((x) => x.code === e.suggested)
  if (!z)
    return (
      <p className="text-label text-ink-3">
        {tr('Tidak ada zona lain yang cocok dengan site. Tanyakan zona ke surveyor.')}
      </p>
    )
  return (
    <span className="flex flex-col gap-1.5">
      <span className="text-label text-ink-3">
        {tr('Kemungkinan zona yang benar: {0}', `${z.name}: ${ZONE_REGION[z.code]}`)}
      </span>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={e.preview.isPending}
        onClick={e.applySuggested}
      >
        {tr('Pakai {0}', z.name)}
      </Button>
    </span>
  )
}

/** Site Editor > Peta, kolom kanan: import DXF desain pit dan daftar overlay tersimpan. */
export function OverlayPanel({ editor: e, onView }: { editor: OverlayImport; onView: (b: Bounds) => void }) {
  const qc = useQueryClient()
  const list = useOverlays()
  const p = e.preview.data
  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['site-overlays'] }),
      qc.invalidateQueries({ queryKey: ['site-map'] }),
    ])
  const toggle = useMutation({
    mutationFn: (v: { id: string; isVisible: boolean }) =>
      api(`/api/site/overlays/${v.id}`, { method: 'PATCH', json: { isVisible: v.isVisible } }),
    onSuccess: () => void refresh(),
    onError: (err) => notify.error(errMsg(err, tr('Gagal mengubah tampilan desain pit'))),
  })
  const remove = useMutation({
    mutationFn: (id: string) => api(`/api/site/overlays/${id}`, { method: 'DELETE' }),
    onSuccess: () => void refresh(),
    onError: (err) => notify.error(errMsg(err, tr('Gagal menghapus desain pit'))),
  })

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-line-subtle px-4 py-3">
        <h2 className="text-section font-semibold text-ink">{tr('Desain pit (DXF)')}</h2>
        <p className="text-label text-ink-3">
          {tr('Garis dan titik tinggi dari gambar CAD, tampil di semua peta sebagai lapisan Desain pit.')}
        </p>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4">
        <label className={fieldCls}>
          <LabelText required>{tr('Upload DXF')}</LabelText>
          <span className="flex items-center gap-3">
            <span className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-control border border-line bg-surface-2 px-3 text-ui text-ink hover:bg-surface-3">
              <FileUp className="size-4" aria-hidden />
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
            onChange={(ev) => {
              e.setFile(ev.target.files?.[0] ?? null)
              e.preview.reset()
              // file disimpan di state: input dikosongkan supaya file yang sama bisa dipilih lagi sesudah Simpan/Batal
              ev.target.value = ''
            }}
          />
        </label>
        <div className={fieldCls}>
          <LabelText required>{tr('Zona UTM')}</LabelText>
          <SearchSelect
            aria-label={tr('Zona UTM')}
            aria-required
            value={String(e.epsg)}
            onChange={(v) => {
              const z = Number(v)
              // pilih zona yang sama: tidak ada perubahan, seperti <select> bawaan
              if (z === e.epsg) return
              e.setEpsg(z)
              // file sudah dipilih: pratinjau langsung dengan zona baru, peta ikut terbang ke desain
              if (e.file) e.preview.mutate(z)
              else e.preview.reset()
            }}
            options={ZONES.map((z) => ({
              value: String(z.code),
              label: `${z.name}: ${ZONE_REGION[z.code]} (EPSG:${z.code})`,
            }))}
          />
          <span className="text-label text-ink-3">
            {tr(
              'Otomatis ikut lokasi site. Kalau surveyor memakai zona lain, ganti di sini lalu cek pratinjau.',
            )}
          </span>
        </div>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={!e.file || e.preview.isPending}
          onClick={() => e.preview.mutate()}
        >
          {e.preview.isPending ? tr('Membaca file') : tr('Pratinjau')}
        </Button>

        {e.preview.isError ? (
          <>
            <ErrorState message={errMsg(e.preview.error, tr('Gagal membaca DXF'))} />
            {e.preview.error instanceof ApiError && e.preview.error.code === 'OUT_OF_REGION' ? (
              <ZoneFix editor={e} />
            ) : null}
          </>
        ) : p ? (
          <section aria-label={tr('Hasil pratinjau')} className="flex flex-col gap-2">
            <p className="text-dense text-ink tabular-nums">
              {p.elevMin !== null && p.elevMax !== null
                ? tr(
                    '{0} garis, {1} titik, elevasi {2} sampai {3} m',
                    p.lineCount,
                    p.pointCount,
                    fmtNumber(p.elevMin, 1),
                    fmtNumber(p.elevMax, 1),
                  )
                : tr('{0} garis, {1} titik', p.lineCount, p.pointCount)}
            </p>
            {p.outsideSite ? (
              <>
                <p className="flex gap-2 rounded-control border border-st-breakdown px-3 py-2 text-dense text-ink">
                  <CircleAlert className="size-4 shrink-0 text-st-breakdown" aria-hidden />
                  {tr('Desain ini di luar area site, posisinya ditandai kotak merah di peta.')}
                </p>
                <ZoneFix editor={e} />
              </>
            ) : null}
            <span className="flex gap-2">
              <Button type="button" size="sm" disabled={e.save.isPending} onClick={() => e.save.mutate(p)}>
                {e.save.isPending ? tr('Menyimpan') : tr('Simpan')}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={e.reset}>
                {tr('Batal')}
              </Button>
            </span>
          </section>
        ) : null}

        <section aria-label={tr('Desain pit tersimpan')} className="flex flex-col">
          <h3 className="pb-1 text-label font-medium text-ink-2">{tr('Desain pit tersimpan')}</h3>
          {list.isPending ? (
            <LoadingRows rows={3} />
          ) : failed(list) ? (
            <ErrorState message={list.error.message} onRetry={() => list.refetch()} />
          ) : list.data.length === 0 ? (
            <EmptyState
              title={tr('Belum ada desain pit')}
              description={tr('Upload DXF desain, pratinjau, lalu simpan.')}
            />
          ) : (
            <ul>
              {list.data.map((o) => (
                <li key={o.id} className="flex flex-col gap-1 border-t border-line-subtle py-2">
                  <span className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-dense text-ink">{o.name}</span>
                    <Switch
                      size="sm"
                      checked={o.isVisible}
                      disabled={toggle.isPending}
                      onCheckedChange={(v) => toggle.mutate({ id: o.id, isVisible: v })}
                      aria-label={tr('Tampilkan {0}', o.name)}
                    />
                  </span>
                  <span className="text-label text-ink-3 tabular-nums">
                    {tr('{0} garis, {1} titik', o.lineCount, o.pointCount)}
                    {o.isVisible ? '' : tr(', disembunyikan')}
                  </span>
                  <span className="flex gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={tr('Lihat {0}', o.name)}
                      onClick={() => onView(o.bounds)}
                    >
                      <Eye />
                      {tr('Lihat')}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="danger"
                      aria-label={tr('Hapus {0}', o.name)}
                      onClick={() =>
                        void confirm({
                          title: tr('Hapus desain pit {0}?', o.name),
                          message: tr(
                            'Desain pit ini hilang dari semua peta. Tindakan ini tidak bisa dibatalkan.',
                          ),
                          confirmLabel: tr('Hapus desain pit'),
                          destructive: true,
                          onConfirm: () => remove.mutateAsync(o.id),
                        })
                      }
                    >
                      <Trash2 />
                      {tr('Hapus')}
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
