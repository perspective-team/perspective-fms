'use client'

import { materialLocks, unitLabel } from '@fms/domain'
import {
  MATERIAL_COLORS,
  type MaterialCreateInput,
  type MaterialDto,
  type MaterialKind,
  type MaterialPatchInput,
  type TruckModelLite,
  UNITS_BY_KIND,
} from '@fms/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, CircleAlert, Lock } from 'lucide-react'
import { useId, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { LabelText } from '@/components/ui/label'
import { ApiError, api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { lockReason } from '@/lib/material-text'
import { MATERIAL_BG, MATERIAL_COLOR_NAME } from '@/lib/materials'
import { cn } from '@/lib/utils'
import { emptyForm, formFrom, type MaterialForm, validateMaterialForm } from './material-form'

const KIND_OPTIONS: { kind: MaterialKind; label: string; hint: string }[] = [
  { kind: 'waste', label: 'Waste', hint: 'Tanah penutup, contoh OB. Satuan BCM atau ton.' },
  { kind: 'product', label: 'Product', hint: 'Hasil tambang, contoh batubara. Satuan ton atau WMT.' },
]

/** Dialog tambah/ubah material. `material` null = tambah. */
export function MaterialDialog({
  open,
  material,
  materials,
  truckModels,
  onOpenChange,
}: {
  open: boolean
  material: MaterialDto | null
  materials: MaterialDto[]
  truckModels: TruckModelLite[]
  onOpenChange: (open: boolean) => void
}) {
  const [pending, setPending] = useState(false)
  return (
    <Dialog open={open} onOpenChange={(o) => !pending && onOpenChange(o)}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto border-line bg-surface-2 sm:max-w-2xl">
        {open ? (
          <MaterialFormBody
            key={material?.code ?? 'new'}
            material={material}
            materials={materials}
            truckModels={truckModels}
            onPending={setPending}
            onDone={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function FieldError({ id, text }: { id: string; text: string | undefined }) {
  if (!text) return null
  return (
    <p id={id} className="flex items-start gap-1 text-dense text-st-breakdown">
      <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      {tr(text)}
    </p>
  )
}

function LockNote({ id, text }: { id: string; text: string }) {
  return (
    <p id={id} className="flex items-center gap-1 text-dense text-ink-3">
      <Lock className="size-3.5 shrink-0" aria-hidden />
      {text}
    </p>
  )
}

const labelCls = 'text-label font-medium text-ink-2'

function MaterialFormBody({
  material,
  materials,
  truckModels,
  onPending,
  onDone,
}: {
  material: MaterialDto | null
  materials: MaterialDto[]
  truckModels: TruckModelLite[]
  onPending: (p: boolean) => void
  onDone: () => void
}) {
  const qc = useQueryClient()
  const uid = useId()
  const mode = material ? 'edit' : 'create'
  const usedColors = useMemo(
    () => new Map(materials.filter((m) => m.code !== material?.code).map((m) => [m.color, m.name] as const)),
    [materials, material],
  )
  const [form, setForm] = useState<MaterialForm>(() => {
    if (material) return formFrom(material)
    const nextSort = Math.max(0, ...materials.map((m) => m.sort)) + 1
    const color = MATERIAL_COLORS.find((c) => !usedColors.has(c)) ?? 'chart-1'
    return emptyForm(nextSort, color)
  })
  const [touched, setTouched] = useState<Record<string, boolean>>({})
  const [submitted, setSubmitted] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)

  const locked = material ? materialLocks(material.usage).unitKindLocked : false
  const reason = material ? lockReason(material.usage) : null
  const { input, errors } = validateMaterialForm(form, {
    mode,
    existingCodes: materials.map((m) => m.code),
    truckModelIds: truckModels.map((t) => t.id),
  })
  const show = (key: string) => (submitted || touched[key] ? errors[key] : undefined)
  const blur = (key: string) => () => setTouched((t) => ({ ...t, [key]: true }))
  const set = <K extends keyof MaterialForm>(k: K, v: MaterialForm[K]) => setForm((f) => ({ ...f, [k]: v }))

  const save = useMutation({
    mutationFn: (body: MaterialCreateInput | MaterialPatchInput) =>
      material
        ? api(`/api/materials/${material.code}`, { method: 'PATCH', json: body })
        : api('/api/materials', { method: 'POST', json: body }),
    onMutate: () => {
      onPending(true)
      setServerError(null)
    },
    onSettled: () => onPending(false),
    onSuccess: () => {
      toast.success(tr('Material disimpan, langsung dipakai'))
      void qc.invalidateQueries({ queryKey: ['materials'] })
      onDone()
    },
    onError: (e) =>
      setServerError(e instanceof ApiError ? e.message : tr('Material gagal disimpan. Coba lagi.')),
  })

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitted(true)
    if (input && !save.isPending) save.mutate(input)
  }

  const ids = {
    code: `${uid}-code`,
    name: `${uid}-name`,
    unit: `${uid}-unit`,
    density: `${uid}-density`,
    sort: `${uid}-sort`,
    lock: `${uid}-lock`,
  }
  const unitText = unitLabel(form.unit)
  // Simpan pertama memunculkan semua error, sesudah itu terkunci sampai semua beres. Tidak dikunci saat
  // blur saja: blur field terjadi tepat sebelum klik Simpan, dan tombol yang mendadak disabled menelan kliknya.
  const saveLocked = save.isPending || (submitted && !input)

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle className="text-section font-semibold text-ink">
          {material ? tr('Ubah {0}', material.name) : tr('Tambah material')}
        </DialogTitle>
        <DialogDescription className="text-ui text-ink-2">
          {tr('Perubahan langsung dipakai worker, laporan, dan layar lain.')}
        </DialogDescription>
      </DialogHeader>

      {serverError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-control border border-st-breakdown/40 bg-st-breakdown/5 p-3 text-ui text-ink"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-st-breakdown" aria-hidden />
          {serverError}
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={ids.code} className={labelCls}>
            <LabelText required={mode === 'create'}>{tr('Kode')}</LabelText>
          </label>
          <Input
            id={ids.code}
            aria-required={mode === 'create'}
            value={form.code}
            maxLength={10}
            autoComplete="off"
            disabled={mode === 'edit'}
            onChange={(e) => set('code', e.target.value.toUpperCase())}
            onBlur={blur('code')}
            aria-invalid={!!show('code')}
            aria-describedby={`${ids.code}-hint ${ids.code}-err`}
            className="tabular uppercase"
          />
          {mode === 'edit' ? (
            <LockNote id={`${ids.code}-hint`} text={tr('Kode tidak bisa diubah')} />
          ) : (
            <p id={`${ids.code}-hint`} className="text-dense text-ink-3">
              {tr('2 sampai 10 karakter, diawali huruf. Tidak bisa diubah setelah disimpan.')}
            </p>
          )}
          <FieldError id={`${ids.code}-err`} text={show('code')} />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor={ids.name} className={labelCls}>
            <LabelText required>{tr('Nama')}</LabelText>
          </label>
          <Input
            id={ids.name}
            aria-required
            value={form.name}
            maxLength={60}
            onChange={(e) => set('name', e.target.value)}
            onBlur={blur('name')}
            aria-invalid={!!show('name')}
            aria-describedby={`${ids.name}-err`}
          />
          <FieldError id={`${ids.name}-err`} text={show('name')} />
        </div>

        <fieldset
          className="flex flex-col gap-1.5 sm:col-span-2"
          aria-describedby={locked ? ids.lock : undefined}
        >
          <legend className={cn(labelCls, 'mb-1.5')}>
            <LabelText required>{tr('Jenis')}</LabelText>
          </legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {KIND_OPTIONS.map((o) => {
              const checked = form.kind === o.kind
              return (
                <label
                  key={o.kind}
                  className={cn(
                    'flex cursor-pointer items-start gap-3 rounded-control border p-3 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent-line',
                    checked
                      ? 'border-accent-line/60 bg-surface-3'
                      : 'border-line bg-surface-1 hover:bg-surface-3',
                    locked && 'cursor-not-allowed opacity-60',
                  )}
                >
                  <input
                    type="radio"
                    name={`${uid}-kind`}
                    value={o.kind}
                    checked={checked}
                    disabled={locked}
                    onChange={() =>
                      setForm((f) => ({ ...f, kind: o.kind, unit: UNITS_BY_KIND[o.kind][0] ?? f.unit }))
                    }
                    className="mt-1 accent-accent"
                  />
                  <span className="flex flex-col gap-0.5">
                    <span className="text-ui font-medium text-ink">{o.label}</span>
                    <span className="text-dense text-ink-2">{tr(o.hint)}</span>
                  </span>
                </label>
              )
            })}
          </div>
        </fieldset>

        <div className="flex flex-col gap-1.5">
          <label htmlFor={ids.unit} className={labelCls}>
            <LabelText required>{tr('Satuan')}</LabelText>
          </label>
          <select
            id={ids.unit}
            aria-required
            value={form.unit}
            disabled={locked}
            onChange={(e) => set('unit', e.target.value as MaterialForm['unit'])}
            aria-invalid={!!show('unit')}
            aria-describedby={`${locked ? ids.lock : ''} ${ids.unit}-err`.trim()}
            className="h-9 rounded-control border border-line bg-surface-2 px-3 text-ui text-ink outline-none focus-visible:border-accent-line focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-line disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-st-breakdown"
          >
            {UNITS_BY_KIND[form.kind].map((u) => (
              <option key={u} value={u}>
                {unitLabel(u)}
              </option>
            ))}
          </select>
          <FieldError id={`${ids.unit}-err`} text={show('unit')} />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor={ids.density} className={labelCls}>
            {tr('Densitas t/BCM (opsional)')}
          </label>
          <Input
            id={ids.density}
            value={form.density}
            inputMode="decimal"
            placeholder={tr('contoh 2,25')}
            onChange={(e) => set('density', e.target.value)}
            onBlur={blur('density')}
            aria-invalid={!!show('density')}
            aria-describedby={`${ids.density}-err`}
            className="tabular"
          />
          <FieldError id={`${ids.density}-err`} text={show('density')} />
        </div>

        {locked && reason ? (
          <div className="sm:col-span-2">
            <LockNote id={ids.lock} text={tr('Jenis dan satuan terkunci. {0}.', reason)} />
          </div>
        ) : null}

        <fieldset className="flex flex-col gap-1.5 sm:col-span-2">
          <legend className={cn(labelCls, 'mb-1.5')}>
            <LabelText required>{tr('Warna grafik')}</LabelText>
          </legend>
          <div
            role="radiogroup"
            aria-label={tr('Warna grafik')}
            className="grid grid-cols-2 gap-2 sm:grid-cols-3"
          >
            {MATERIAL_COLORS.map((c) => {
              const checked = form.color === c
              const usedBy = usedColors.get(c)
              return (
                // biome-ignore lint/a11y/useSemanticElements: radiogroup swatch kustom dengan label panjang
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  onClick={() => set('color', c)}
                  className={cn(
                    'flex h-9 items-center gap-2 rounded-control border px-2.5 text-left text-dense outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-line',
                    checked
                      ? 'border-accent-line/60 bg-surface-3 text-ink'
                      : 'border-line bg-surface-1 text-ink-2 hover:bg-surface-3',
                  )}
                >
                  <span className={cn('size-3 shrink-0 rounded-sm', MATERIAL_BG[c])} aria-hidden />
                  <span className="min-w-0 truncate">
                    {MATERIAL_COLOR_NAME[c]}
                    {usedBy ? <span className="text-ink-3"> {tr('(dipakai {0})', usedBy)}</span> : null}
                  </span>
                  {checked ? <Check className="ml-auto size-3.5 shrink-0 text-ink" aria-hidden /> : null}
                </button>
              )
            })}
          </div>
        </fieldset>

        <div className="flex flex-col gap-1.5">
          <label htmlFor={ids.sort} className={labelCls}>
            <LabelText required>{tr('Urutan')}</LabelText>
          </label>
          <Input
            id={ids.sort}
            aria-required
            value={form.sort}
            inputMode="numeric"
            onChange={(e) => set('sort', e.target.value)}
            onBlur={blur('sort')}
            aria-invalid={!!show('sort')}
            aria-describedby={`${ids.sort}-hint ${ids.sort}-err`}
            className="tabular w-28"
          />
          <p id={`${ids.sort}-hint`} className="text-dense text-ink-3">
            {tr('Urutan tampil di KPI strip, laporan, dan pilihan.')}
          </p>
          <FieldError id={`${ids.sort}-err`} text={show('sort')} />
        </div>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className={cn(labelCls, 'mb-1')}>{tr('Payload per model dump truck')}</legend>
        <div className="divide-y divide-line-subtle rounded-control border border-line bg-surface-1">
          {truckModels.map((t) => {
            const key = `payload.${t.id}`
            const id = `${uid}-p-${t.id}`
            const value = form.payloads[t.id] ?? ''
            const err = show(key)
            return (
              <div key={t.id} className="flex flex-col gap-1 px-3 py-2">
                <div className="flex items-center gap-3">
                  <label htmlFor={id} className="min-w-0 flex-1 text-ui text-ink">
                    {t.brand} {t.model}
                  </label>
                  {value.trim() === '' ? (
                    <span className="text-dense text-ink-3">{tr('Belum diisi')}</span>
                  ) : null}
                  <Input
                    id={id}
                    value={value}
                    inputMode="decimal"
                    onChange={(e) => set('payloads', { ...form.payloads, [t.id]: e.target.value })}
                    onBlur={blur(key)}
                    aria-invalid={!!err}
                    aria-describedby={err ? `${id}-err` : undefined}
                    className="tabular h-8 w-24 text-right"
                  />
                  <span className="w-10 text-dense text-ink-2">{unitText}</span>
                </div>
                <FieldError id={`${id}-err`} text={err} />
              </div>
            )
          })}
        </div>
        <p className="text-dense text-ink-3">
          {tr('Model tanpa payload belum bisa dipakai fleet untuk material ini.')}
        </p>
      </fieldset>

      <DialogFooter>
        <Button variant="ghost" disabled={save.isPending} onClick={onDone}>
          {tr('Batal')}
        </Button>
        <Button
          type="submit"
          disabled={saveLocked}
          // jangan blur field dulu: pesan error yang muncul saat blur menggeser tombol dan klik meleset
          onMouseDown={(e) => e.preventDefault()}
        >
          {save.isPending ? tr('Menyimpan') : tr('Simpan')}
        </Button>
      </DialogFooter>
    </form>
  )
}
