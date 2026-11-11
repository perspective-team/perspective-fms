'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CircleAlert, Lock } from 'lucide-react'
import { useId, useState } from 'react'
import { toast } from 'sonner'
import type { z } from 'zod'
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
import { Switch } from '@/components/ui/switch'
import { ApiError, api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { type FieldDef, type FormValues, toBody, validate } from './record-form'

const labelCls = 'text-label font-medium text-ink-2'
const selectCls =
  'h-9 rounded-control border border-line bg-surface-2 px-3 text-ui text-ink outline-none focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent aria-invalid:border-st-breakdown'

export type RecordDialogState = {
  /** null = tambah */
  key: string | null
  values: FormValues
  isActive: boolean
}

/** Dialog tambah/ubah satu baris Master Data (Unit, Operator, Kode delay, Pesan cepat). */
export function RecordDialog({
  state,
  onClose,
  title,
  fields,
  createSchema,
  updateSchema,
  endpoint,
  savedText,
}: {
  state: RecordDialogState | null
  onClose: () => void
  title: string
  fields: FieldDef[]
  createSchema: z.ZodType
  updateSchema: z.ZodType
  /** contoh `/api/master/units` */
  endpoint: string
  savedText: string
}) {
  const [pending, setPending] = useState(false)
  return (
    <Dialog open={!!state} onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto border-line bg-surface-2 sm:max-w-2xl">
        {state ? (
          <Body
            key={state.key ?? 'new'}
            state={state}
            title={title}
            fields={fields}
            schema={state.key ? updateSchema : createSchema}
            endpoint={endpoint}
            savedText={savedText}
            onPending={setPending}
            onDone={onClose}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function Body({
  state,
  title,
  fields,
  schema,
  endpoint,
  savedText,
  onPending,
  onDone,
}: {
  state: RecordDialogState
  title: string
  fields: FieldDef[]
  schema: z.ZodType
  endpoint: string
  savedText: string
  onPending: (p: boolean) => void
  onDone: () => void
}) {
  const qc = useQueryClient()
  const uid = useId()
  const mode = state.key ? 'edit' : 'create'
  const [values, setValues] = useState<FormValues>(state.values)
  const [isActive, setIsActive] = useState(state.isActive)
  const [submitted, setSubmitted] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  const { input, errors } = validate(schema, toBody(fields, values, isActive, mode))

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      state.key
        ? api(`${endpoint}/${encodeURIComponent(state.key)}`, { method: 'PATCH', json: body })
        : api(endpoint, { method: 'POST', json: body }),
    onMutate: () => {
      onPending(true)
      setServerError(null)
    },
    onSettled: () => onPending(false),
    onSuccess: () => {
      toast.success(savedText)
      void qc.invalidateQueries({ queryKey: ['master'] })
      onDone()
    },
    onError: (e) => setServerError(e instanceof ApiError ? e.message : tr('Gagal menyimpan. Coba lagi.')),
  })

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitted(true)
    if (input && !save.isPending) save.mutate(input)
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle className="text-section font-semibold text-ink">{title}</DialogTitle>
        <DialogDescription className="text-ui text-ink-2">
          {tr('Isian bertanda * wajib diisi.')}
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
        {fields.map((f) => {
          const id = `${uid}-${f.key}`
          const err = submitted ? errors[f.key] : undefined
          const locked = f.isKey && mode === 'edit'
          const value = values[f.key] ?? ''
          const set = (v: string) => setValues((s) => ({ ...s, [f.key]: v }))
          const common = {
            id,
            'aria-invalid': !!err,
            'aria-required': f.required,
            'aria-describedby': `${id}-hint ${id}-err`,
          }
          return (
            <div key={f.key} className="flex flex-col gap-1.5">
              <label htmlFor={id} className={labelCls}>
                {f.label}
                {f.required && !locked ? (
                  <span className="ml-0.5 text-st-breakdown" aria-hidden>
                    *
                  </span>
                ) : null}
              </label>
              {f.type === 'select' || f.type === 'boolean' ? (
                <select {...common} value={value} onChange={(e) => set(e.target.value)} className={selectCls}>
                  <option value="">{tr('Pilih')}</option>
                  {f.options?.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : (
                <Input
                  {...common}
                  value={value}
                  disabled={locked}
                  autoComplete="off"
                  maxLength={f.maxLength}
                  placeholder={f.placeholder}
                  type={f.type === 'date' ? 'date' : f.type === 'pin' ? 'password' : 'text'}
                  inputMode={f.type === 'number' ? 'decimal' : f.type === 'pin' ? 'numeric' : undefined}
                  onChange={(e) => set(f.upper ? e.target.value.toUpperCase() : e.target.value)}
                  className={f.type === 'number' || f.isKey ? 'tabular' : undefined}
                />
              )}
              {locked ? (
                <p id={`${id}-hint`} className="flex items-center gap-1 text-dense text-ink-3">
                  <Lock className="size-3.5 shrink-0" aria-hidden />
                  {tr('Tidak bisa diubah')}
                </p>
              ) : f.hint ? (
                <p id={`${id}-hint`} className="text-dense text-ink-3">
                  {f.hint}
                </p>
              ) : null}
              {err ? (
                <p id={`${id}-err`} className="flex items-start gap-1 text-dense text-st-breakdown">
                  <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                  {tr(err)}
                </p>
              ) : null}
            </div>
          )
        })}
        <div className="flex items-center gap-2 sm:col-span-2">
          <Switch id={`${uid}-active`} checked={isActive} onCheckedChange={setIsActive} />
          <label htmlFor={`${uid}-active`} className="text-ui text-ink">
            {tr('Aktif')}
          </label>
          <span className="text-dense text-ink-3">
            {tr('Data nonaktif tetap tersimpan di riwayat tapi tidak bisa dipilih lagi.')}
          </span>
        </div>
      </div>

      <DialogFooter>
        <Button variant="ghost" disabled={save.isPending} onClick={onDone}>
          {tr('Batal')}
        </Button>
        <Button
          type="submit"
          disabled={save.isPending || (submitted && !input)}
          onMouseDown={(e) => e.preventDefault()}
        >
          {save.isPending ? tr('Menyimpan') : tr('Simpan')}
        </Button>
      </DialogFooter>
    </form>
  )
}

/**
 * Konfirmasi hapus. Server menolak data bawaan atau yang punya riwayat (409): pesannya tampil di sini
 * dan tombol Nonaktifkan menggantikan Hapus.
 */
export function DeleteDialog({
  target,
  onClose,
  endpoint,
  onDeactivate,
}: {
  target: { key: string; label: string; isActive: boolean } | null
  onClose: () => void
  endpoint: string
  /** PATCH isActive=false dengan record utuh */
  onDeactivate: () => Promise<unknown>
}) {
  const qc = useQueryClient()
  const [refused, setRefused] = useState<string | null>(null)
  const done = (text: string) => {
    toast.success(text)
    void qc.invalidateQueries({ queryKey: ['master'] })
    setRefused(null)
    onClose()
  }
  const remove = useMutation({
    mutationFn: (key: string) => api(`${endpoint}/${encodeURIComponent(key)}`, { method: 'DELETE' }),
    onSuccess: (_d, key) => done(tr('{0} dihapus', key)),
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409) setRefused(e.message)
      else toast.error(e instanceof ApiError ? e.message : tr('Gagal menghapus. Coba lagi.'))
    },
  })
  const deactivate = useMutation({
    mutationFn: onDeactivate,
    onSuccess: () => done(tr('{0} dinonaktifkan', target?.key ?? '')),
    onError: (e) => setRefused(e instanceof ApiError ? e.message : tr('Gagal menyimpan. Coba lagi.')),
  })
  const busy = remove.isPending || deactivate.isPending
  const close = () => {
    if (busy) return
    setRefused(null)
    onClose()
  }
  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && close()}>
      <DialogContent className="border-line bg-surface-2" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle className="text-section font-semibold text-ink">
            {tr('Hapus {0}?', target?.label ?? '')}
          </DialogTitle>
          <DialogDescription className="text-ui text-ink-2">
            {tr('Data yang belum pernah dipakai bisa dihapus. Tindakan ini tidak bisa dibatalkan.')}
          </DialogDescription>
        </DialogHeader>
        {refused ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-control border border-st-delay/40 bg-st-delay/5 p-3 text-ui text-ink"
          >
            <Lock className="mt-0.5 size-4 shrink-0 text-st-delay" aria-hidden />
            {refused}
          </div>
        ) : null}
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={close}>
            {tr('Batal')}
          </Button>
          {refused ? (
            target?.isActive ? (
              <Button disabled={busy} onClick={() => deactivate.mutate()}>
                {deactivate.isPending ? tr('Menyimpan') : tr('Nonaktifkan')}
              </Button>
            ) : null
          ) : (
            <Button variant="destructive" disabled={busy} onClick={() => target && remove.mutate(target.key)}>
              {remove.isPending ? tr('Menghapus') : tr('Hapus')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
