'use client'

import { DEFAULT_LOAD_MIN, fmtNumber, urgentProgressPct } from '@fms/domain'
import { HAUL_TYPES, type HaulType } from '@fms/shared'
import { AlertTriangle, MapPin, PencilLine, RefreshCw, SquareDashed, Trash2 } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { LabelText } from '@/components/ui/label'
import { SearchSelect } from '@/components/ui/search-select'
import { Switch } from '@/components/ui/switch'
import { HAUL_TYPE_LABEL } from '@/lib/haul-plan'
import { tr } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { areaM2, type Draft, selfIntersects } from './draw'
import { GF_TYPE_LABEL, GF_TYPES, type GfType } from './labels'

export type GfForm = {
  name: string
  type: GfType
  speedLimitKmh: string
  materialCode: string
  /** front loading: waktu muat per truk (menit), '' = bawaan */
  loadMin: string
  /** area dumping: jenis hauling, '' = belum terklasifikasi */
  haulType: HaulType | ''
  isActive: boolean
  /** request material: processor darurat di tempat */
  urgent: boolean
  /** target request material: satuan + angka ('' = tanpa target) */
  targetUnit: 'rit' | 'volume'
  targetValue: string
  /** area kerja digeser: titik muat/buang di ujung road masuknya ikut digeser */
  moveRoadEnd: boolean
  /** titik henti truk pilihan admin ('' = otomatis, simpul terdekat) */
  stopNode: string
}

type Props = {
  isNew: boolean
  id: string | null
  canDelete: boolean
  /** geofence tersimpan dengan tipe sama: simpul jalan hasil server (null = belum terhubung) */
  savedNode: { nodeId: string | null; manual: boolean } | null
  /** calon titik henti (simpul road di dalam/dekat area tersimpan); null = pilihan disembunyikan (bentuk sedang diubah) */
  stopOptions: { id: string; name: string; distM: number }[] | null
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
  /** kotak antrian: nama area kerjanya */
  parentName: string | null
  /** area kerja tersimpan: sudah punya kotak antrian? (null = bukan area kerja tersimpan) */
  destination: { exists: boolean } | null
  onRebuildDestination: () => void
  onDrawDestination: () => void
  rebuilding: boolean
  /** request material tersimpan: target, capaian sejak dinyalakan, ditutup worker karena target */
  urgentStatus: {
    target: { unit: 'rit' | 'volume'; value: number } | null
    progress: { rit: number; volume: number }
    closedByTarget: boolean
  } | null
}

/** Angka target dari input ('1.200,5' atau '1200.5'), null kalau kosong, NaN kalau bukan angka. */
export function targetValueOf(v: string): number | null {
  const t = v.trim()
  if (!t) return null
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t)
  return Number.isFinite(n) ? n : Number.NaN
}

const fieldCls = 'flex flex-col gap-1.5 text-label text-ink-2'
/** Isian waktu muat ('3,5' atau '3.5') jadi angka; kosong = null (bawaan). */
export function loadMinOf(v: string): number | null {
  const t = v.trim().replace(',', '.')
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

export function formProblem(f: GfForm, draft: Draft | null): string | null {
  if (f.name.trim().length < 3) return tr('Isi nama minimal 3 huruf.')
  if (f.type === 'speed_zone' && !f.speedLimitKmh) return tr('Zona speed wajib punya batas speed.')
  if (f.urgent && !f.materialCode) return tr('Request material wajib punya material.')
  const target = targetValueOf(f.targetValue)
  if (f.urgent && target !== null && !(target > 0))
    return tr('Target request material harus angka lebih dari 0, atau kosongkan.')
  if (f.urgent && f.targetUnit === 'rit' && target !== null && !Number.isInteger(target))
    return tr('Target ritase harus bilangan bulat.')
  const lm = loadMinOf(f.loadMin)
  if (f.type === 'loading' && f.loadMin.trim() !== '' && (lm === null || lm < 0.5 || lm > 30))
    return tr('Waktu muat 0,5 sampai 30 menit per truk, atau kosongkan.')
  const lim = Number(f.speedLimitKmh)
  if (f.speedLimitKmh && (!Number.isInteger(lim) || lim < 5 || lim > 80))
    return tr('Batas speed 5 sampai 80 km/jam.')
  if (draft && !draft.closed) return tr('Bentuk belum tertutup. Klik titik pertama untuk menutup.')
  if (draft && selfIntersects(draft))
    return tr('Garis bentuk saling silang. Geser titik sampai tidak menyilang.')
  return null
}

export function GeofenceForm(p: Props) {
  const { form: f, onChange } = p
  const set = <K extends keyof GfForm>(k: K, v: GfForm[K]) => onChange({ ...f, [k]: v })
  const problem = formProblem(f, p.draft)
  // bentuk baru selesai digambar: kursor langsung di kolom Nama, jadi nama diminta tanpa dialog
  const nameRef = useRef<HTMLInputElement>(null)
  const justDrawn = p.isNew && p.draft?.closed === true
  useEffect(() => {
    if (justDrawn) nameRef.current?.focus()
  }, [justDrawn])
  const area = p.draft?.closed ? areaM2(p.draft) : 0
  // kotak antrian: tipe, area kerja, material, excavator, dan batas speed terkunci
  const isDest = f.type === 'destination'

  return (
    <form
      className="flex h-full flex-col"
      onSubmit={(e) => {
        e.preventDefault()
        if (!problem) p.onSave()
      }}
    >
      <div className="flex flex-col gap-1 border-b border-line-subtle px-4 py-3">
        <h2 className="text-section font-semibold text-ink">
          {p.isNew ? (isDest ? tr('Kotak antrian baru') : tr('Geofence baru')) : f.name || p.id}
        </h2>
        <p className="text-label text-ink-3">
          {p.isNew ? tr('Kode dibuat otomatis saat disimpan') : p.id}
          {area > 0 ? tr(', luas {0} ha', fmtNumber(area / 10_000, 2)) : ''}
        </p>
      </div>
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 py-4">
        <label className={fieldCls} htmlFor="gf-name">
          <LabelText required>{tr('Nama')}</LabelText>
          <Input
            id="gf-name"
            ref={nameRef}
            aria-required
            value={f.name}
            onChange={(e) => set('name', e.target.value)}
            maxLength={80}
            required
          />
        </label>
        <div className={fieldCls}>
          <LabelText required>{tr('Tipe')}</LabelText>
          <SearchSelect<GfType>
            aria-label={tr('Tipe')}
            aria-required
            className="disabled:opacity-60"
            value={f.type}
            disabled={isDest}
            onChange={(v) => set('type', v)}
            options={GF_TYPES.filter((t) => t !== 'destination' || isDest).map((t) => ({
              value: t,
              label: GF_TYPE_LABEL[t],
            }))}
          />
        </div>
        {isDest ? (
          <p className="flex items-start gap-2 text-label text-ink-2">
            <MapPin className="mt-px size-3.5 shrink-0" aria-hidden />
            {tr('Area kerja: {0}', p.parentName ?? '-')}
          </p>
        ) : (
          <label className={fieldCls} htmlFor="gf-limit">
            <LabelText required={f.type === 'speed_zone'}>
              {tr('Batas speed (km/jam){0}', f.type === 'speed_zone' ? '' : tr(', opsional'))}
            </LabelText>
            <Input
              id="gf-limit"
              aria-required={f.type === 'speed_zone'}
              inputMode="numeric"
              value={f.speedLimitKmh}
              onChange={(e) => set('speedLimitKmh', e.target.value.replace(/\D/g, '').slice(0, 2))}
              placeholder={f.type === 'speed_zone' ? tr('Contoh 20') : tr('Ikut batas road')}
              className="tabular-nums"
            />
          </label>
        )}
        {f.type === 'loading' || f.type === 'dumping' ? (
          <div className={fieldCls}>
            Material
            <SearchSelect
              aria-label="Material"
              value={f.materialCode}
              onChange={(v) => set('materialCode', v)}
              options={[
                { value: '', label: tr('Tidak ditentukan') },
                ...p.materials.map((m) => ({ value: m.code, label: m.name })),
              ]}
            />
          </div>
        ) : null}
        {(f.type === 'loading' || f.type === 'dumping') && p.savedNode ? (
          p.stopOptions && (p.savedNode.nodeId || p.stopOptions.length > 0) ? (
            <div className={fieldCls}>
              {tr('Titik henti truk')}
              <SearchSelect
                aria-label={tr('Titik henti truk')}
                value={f.stopNode}
                onChange={(v) => set('stopNode', v)}
                options={[
                  {
                    value: '',
                    label:
                      p.savedNode.nodeId && !p.savedNode.manual
                        ? tr('Otomatis ({0})', p.savedNode.nodeId)
                        : tr('Otomatis (titik road terdekat)'),
                  },
                  ...p.stopOptions.map((o) => ({
                    value: o.id,
                    label:
                      o.distM === 0
                        ? tr('{0} {1}, di dalam area', o.id, o.name)
                        : tr('{0} {1}, {2} m dari area', o.id, o.name, o.distM),
                  })),
                ]}
              />
              <span className="text-ink-3">
                {tr(
                  'Truk berhenti di sini untuk muat atau buang. Rute fleet aktif ikut dihitung ulang saat disimpan.',
                )}
              </span>
            </div>
          ) : p.savedNode.nodeId ? (
            <p className="flex items-start gap-2 text-label text-ink-3">
              <MapPin className="mt-px size-3.5 shrink-0" aria-hidden />
              {tr('Terhubung ke road di {0}', p.savedNode.nodeId)}
            </p>
          ) : (
            <p className="flex items-start gap-2 text-label text-sev-serious" role="status">
              <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden />
              {tr('Belum terhubung ke road. Perluas area sampai menutupi titik road tempat truk berhenti.')}
            </p>
          )
        ) : null}
        {f.type === 'loading' ? (
          <label className={fieldCls} htmlFor="gf-load-min">
            {tr('Waktu muat per truk (menit)')}
            <Input
              id="gf-load-min"
              inputMode="decimal"
              value={f.loadMin}
              onChange={(e) => set('loadMin', e.target.value.replace(/[^\d.,]/g, '').slice(0, 4))}
              placeholder={tr('Bawaan {0}', fmtNumber(DEFAULT_LOAD_MIN, 1))}
              className="tabular-nums"
            />
            <span className="text-label text-ink-3">
              {tr('Dipakai Setting fleet untuk cycle time dan match factor front ini.')}
            </span>
          </label>
        ) : null}
        {f.type === 'dumping' ? (
          <div className={fieldCls}>
            {tr('Jenis hauling')}
            <SearchSelect<GfForm['haulType']>
              aria-label={tr('Jenis hauling')}
              value={f.haulType}
              onChange={(v) => set('haulType', v)}
              options={[
                { value: '', label: tr('Belum terklasifikasi') },
                ...HAUL_TYPES.map((h) => ({ value: h, label: HAUL_TYPE_LABEL[h] })),
              ]}
            />
            <span className="text-ink-3">
              {tr('Semua ritase yang buang di sini, termasuk yang lama, masuk tab ini di Ringkasan.')}
            </span>
          </div>
        ) : null}
        {p.destination ? (
          <div className="flex flex-col gap-2 rounded-control border border-line-subtle p-3">
            <p className="flex items-center gap-2 text-label text-ink-2">
              <span className="size-2 rounded-full bg-gf-destination" aria-hidden />
              {p.destination.exists
                ? tr('Punya kotak antrian (antri) di road masuk')
                : tr('Belum punya kotak antrian')}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={p.rebuilding}
              onClick={p.onRebuildDestination}
            >
              <RefreshCw />
              {tr('Buat ulang dari road masuk')}
            </Button>
            {p.destination.exists ? null : (
              <Button type="button" variant="ghost" size="sm" onClick={p.onDrawDestination}>
                <SquareDashed />
                {tr('Gambar kotak antrian')}
              </Button>
            )}
          </div>
        ) : null}
        {f.type === 'dumping' ? (
          <div className="flex items-center justify-between gap-3 text-ui text-ink">
            <span>
              {tr('Request material')}
              <span className="block text-label text-ink-3">
                {tr('Area muat darurat, tanpa kotak antrian')}
              </span>
            </span>
            <Switch
              checked={f.urgent}
              onCheckedChange={(v) => set('urgent', v)}
              aria-label={tr('Request material')}
            />
          </div>
        ) : null}
        {f.type === 'dumping' && f.urgent ? (
          <UrgentTargetFields form={f} set={set} status={p.urgentStatus} />
        ) : null}
        <div className="flex items-center justify-between gap-3 text-ui text-ink">
          <span>
            {tr('Aktif')}
            <span className="block text-label text-ink-3">
              {tr('Kalau nonaktif, area ini tidak dihitung')}
            </span>
          </span>
          <Switch checked={f.isActive} onCheckedChange={(v) => set('isActive', v)} aria-label={tr('Aktif')} />
        </div>
        {!p.isNew ? (
          <Button type="button" variant="outline" size="sm" onClick={p.onEditShape} disabled={p.editingShape}>
            <PencilLine />
            {p.editingShape ? tr('Geser titik di peta') : tr('Ubah bentuk')}
          </Button>
        ) : null}
        {p.isNew && (f.type === 'loading' || f.type === 'dumping') && !f.urgent ? (
          <p className="flex items-start gap-2 text-label text-ink-3">
            <SquareDashed className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            {tr('Kotak antrian dibuat otomatis di road yang masuk ke area ini saat disimpan.')}
          </p>
        ) : null}
        {p.editingShape && !p.isNew && (f.type === 'loading' || f.type === 'dumping') ? (
          <div className="flex items-center justify-between gap-3 text-ui text-ink">
            <span>
              {tr('Ujung road ikut digeser')}
              <span className="block text-label text-ink-3">
                {tr(
                  'Titik muat/buang di dalam area pindah bersama area. Matikan kalau cuma mau memindah area.',
                )}
              </span>
            </span>
            <Switch
              checked={f.moveRoadEnd}
              onCheckedChange={(v) => set('moveRoadEnd', v)}
              aria-label={tr('Ujung road ikut digeser')}
            />
          </div>
        ) : null}
        {p.editingShape || p.isNew ? (
          <p className="text-label text-ink-3">
            {tr(
              'Geser titik untuk memindah, seret bagian dalam untuk menggeser seluruh area, seret sudut kotak putus-putus untuk mengubah ukuran, seret bulatan kuning di atas kotak untuk memutar (tahan Shift: per 15 derajat), klik titik kecil di tengah sisi untuk menambah, klik kanan titik untuk menghapus.',
            )}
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
            {p.saving ? tr('Menyimpan') : tr('Simpan')}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={p.onCancel}>
            {tr('Batal')}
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
              {tr('Hapus')}
            </Button>
          ) : null}
        </div>
      </div>
    </form>
  )
}

/** Target request material + capaian. Tercapai = worker menonaktifkan area ini sendiri. */
function UrgentTargetFields({
  form: f,
  set,
  status,
}: {
  form: GfForm
  set: <K extends keyof GfForm>(k: K, v: GfForm[K]) => void
  status: Props['urgentStatus']
}) {
  const t = status?.target
  const got = t ? (t.unit === 'rit' ? status.progress.rit : status.progress.volume) : 0
  return (
    <div className="flex flex-col gap-2 rounded-control border border-line-subtle bg-surface-2 p-3">
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2">
        <div className={fieldCls}>
          {tr('Satuan target')}
          <SearchSelect<GfForm['targetUnit']>
            aria-label={tr('Satuan target')}
            value={f.targetUnit}
            onChange={(v) => set('targetUnit', v)}
            options={[
              { value: 'rit', label: tr('Ritase') },
              { value: 'volume', label: tr('Volume material') },
            ]}
          />
        </div>
        <label className={fieldCls} htmlFor="gf-urgent-target">
          {tr('Target')}
          <Input
            id="gf-urgent-target"
            inputMode="decimal"
            value={f.targetValue}
            placeholder={tr('Tanpa target')}
            onChange={(e) => set('targetValue', e.target.value)}
          />
        </label>
      </div>
      <p className="text-label text-ink-3">
        {tr('Tercapai = area ini nonaktif sendiri. Kosongkan untuk ditutup manual saja.')}
      </p>
      {t ? (
        <p className="text-label text-ink-2 tabular-nums" role="status">
          {status.closedByTarget
            ? tr('Ditutup otomatis: target {0} tercapai.', fmtNumber(t.value, t.unit === 'rit' ? 0 : 1))
            : tr(
                'Capaian {0} dari {1} ({2}%)',
                fmtNumber(got, t.unit === 'rit' ? 0 : 1),
                fmtNumber(t.value, t.unit === 'rit' ? 0 : 1),
                urgentProgressPct(t, status.progress),
              )}
        </p>
      ) : null}
    </div>
  )
}
