'use client'

import { fmtNumber } from '@fms/domain'
import { AlertTriangle, PencilLine, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { areaM2, type Draft, selfIntersects } from './draw'
import { GF_TYPE_LABEL, GF_TYPES, type GfType } from './labels'

export type GfForm = {
  name: string
  type: GfType
  speedLimitKmh: string
  materialCode: string
  loaderUnitId: string
  isActive: boolean
}

type Props = {
  isNew: boolean
  id: string | null
  canDelete: boolean
  form: GfForm
  onChange: (f: GfForm) => void
  draft: Draft | null
  editingShape: boolean
  onEditShape: () => void
  onSave: () => void
  onCancel: () => void
  onDelete: () => void
  saving: boolean
  materials: { code: string; name: string }[]
  loaders: string[]
}

const fieldCls = 'flex flex-col gap-1.5 text-label text-ink-2'
const selectCls =
  'h-9 rounded-control border border-line bg-surface-2 px-2 text-ui text-ink focus-visible:outline-2 focus-visible:outline-accent'

export function formProblem(f: GfForm, draft: Draft | null): string | null {
  if (f.name.trim().length < 3) return 'Isi nama minimal 3 huruf.'
  if (f.type === 'speed_zone' && !f.speedLimitKmh) return 'Zona speed wajib punya batas speed.'
  const lim = Number(f.speedLimitKmh)
  if (f.speedLimitKmh && (!Number.isInteger(lim) || lim < 5 || lim > 80))
    return 'Batas speed 5 sampai 80 km/jam.'
  if (draft && !draft.closed) return 'Bentuk belum tertutup. Klik titik pertama untuk menutup.'
  if (draft && selfIntersects(draft)) return 'Garis bentuk saling silang. Geser titik sampai tidak menyilang.'
  return null
}

export function GeofenceForm(p: Props) {
  const { form: f, onChange } = p
  const set = <K extends keyof GfForm>(k: K, v: GfForm[K]) => onChange({ ...f, [k]: v })
  const problem = formProblem(f, p.draft)
  const area = p.draft?.closed ? areaM2(p.draft) : 0

  return (
    <form
      className="flex h-full flex-col"
      onSubmit={(e) => {
        e.preventDefault()
        if (!problem) p.onSave()
      }}
    >
      <div className="flex flex-col gap-1 border-b border-line-subtle px-4 py-3">
        <h2 className="text-section font-semibold text-ink">{p.isNew ? 'Geofence baru' : f.name || p.id}</h2>
        <p className="text-label text-ink-3">
          {p.isNew ? 'ID dibuat otomatis saat disimpan' : p.id}
          {area > 0 ? `, luas ${fmtNumber(area / 10_000, 2)} ha` : ''}
        </p>
      </div>
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 py-4">
        <label className={fieldCls} htmlFor="gf-name">
          Nama
          <Input
            id="gf-name"
            value={f.name}
            onChange={(e) => set('name', e.target.value)}
            maxLength={80}
            required
          />
        </label>
        <label className={fieldCls}>
          Tipe
          <select
            className={selectCls}
            value={f.type}
            onChange={(e) => set('type', e.target.value as GfType)}
          >
            {GF_TYPES.map((t) => (
              <option key={t} value={t}>
                {GF_TYPE_LABEL[t]}
              </option>
            ))}
          </select>
        </label>
        <label className={fieldCls} htmlFor="gf-limit">
          Batas speed (km/jam){f.type === 'speed_zone' ? '' : ', opsional'}
          <Input
            id="gf-limit"
            inputMode="numeric"
            value={f.speedLimitKmh}
            onChange={(e) => set('speedLimitKmh', e.target.value.replace(/\D/g, '').slice(0, 2))}
            placeholder={f.type === 'speed_zone' ? 'Contoh 20' : 'Ikut batas jalan'}
            className="tabular-nums"
          />
        </label>
        {f.type === 'loading' || f.type === 'dumping' ? (
          <label className={fieldCls}>
            Material
            <select
              className={selectCls}
              value={f.materialCode}
              onChange={(e) => set('materialCode', e.target.value)}
            >
              <option value="">Tidak ditentukan</option>
              {p.materials.map((m) => (
                <option key={m.code} value={m.code}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {f.type === 'loading' ? (
          <label className={fieldCls}>
            Excavator terkait
            <select
              className={selectCls}
              value={f.loaderUnitId}
              onChange={(e) => set('loaderUnitId', e.target.value)}
            >
              <option value="">Tidak ada</option>
              {p.loaders.map((id) => (
                <option key={id}>{id}</option>
              ))}
            </select>
          </label>
        ) : null}
        <div className="flex items-center justify-between gap-3 text-ui text-ink">
          <span>
            Aktif
            <span className="block text-label text-ink-3">Nonaktif = tidak dipakai worker</span>
          </span>
          <Switch checked={f.isActive} onCheckedChange={(v) => set('isActive', v)} aria-label="Aktif" />
        </div>
        {!p.isNew ? (
          <Button type="button" variant="outline" size="sm" onClick={p.onEditShape} disabled={p.editingShape}>
            <PencilLine />
            {p.editingShape ? 'Geser titik di peta' : 'Ubah bentuk'}
          </Button>
        ) : null}
        {p.editingShape || p.isNew ? (
          <p className="text-label text-ink-3">
            Geser titik untuk memindah, klik titik kecil di tengah sisi untuk menambah, klik kanan titik untuk
            menghapus.
          </p>
        ) : null}
      </div>
      <div className="flex flex-col gap-2 border-t border-line-subtle px-4 py-3">
        {problem ? (
          <p className="flex items-start gap-2 text-label text-sev-serious" role="status">
            <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden />
            {problem}
          </p>
        ) : null}
        <div className="flex items-center gap-2">
          <Button type="submit" size="sm" disabled={!!problem || p.saving}>
            {p.saving ? 'Menyimpan' : 'Simpan'}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={p.onCancel}>
            Batal
          </Button>
          {p.canDelete ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className={cn('ml-auto text-st-breakdown hover:text-st-breakdown')}
              onClick={p.onDelete}
            >
              <Trash2 />
              Hapus
            </Button>
          ) : null}
        </div>
      </div>
    </form>
  )
}
