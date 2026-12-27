'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CircleAlert, ImageUp, Trash2 } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { validate } from '@/components/master/record-form'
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
import { RequiredMark } from '@/components/ui/label'
import { ApiError, api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { operatorProfileSchema, PHOTO_MIMES, photoProblem } from '@/lib/master-records'
import { downscalePhoto, photoUrl } from '@/lib/operator-photo'
import { OperatorAvatar } from './operator-avatar'

export type OperatorCardData = {
  id: string
  name: string
  employeeNo: string | null
  crew: string
  role: string
  title: string | null
  isActive: boolean
  units: string | null
  photoUpdatedAt: string | null
  /** perubahan terakhir foto atau data, null kalau belum pernah diubah */
  updatedAt: string | null
}

const labelCls = 'text-label font-medium text-ink-2'

/** Ubah foto, nama, dan NIK satu operator. Foto dikecilkan di browser sebelum dikirim. */
export function OperatorDialog({
  operator,
  onClose,
}: {
  operator: OperatorCardData | null
  onClose: () => void
}) {
  const [pending, setPending] = useState(false)
  return (
    <Dialog open={!!operator} onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="border-line bg-surface-2 sm:max-w-lg">
        {operator ? <Body key={operator.id} op={operator} onPending={setPending} onDone={onClose} /> : null}
      </DialogContent>
    </Dialog>
  )
}

/** Foto baru (blob siap kirim) atau 'remove'; undefined = foto tidak diubah. */
type PhotoChange = { blob: Blob; preview: string } | 'remove' | undefined

function Body({
  op,
  onPending,
  onDone,
}: {
  op: OperatorCardData
  onPending: (p: boolean) => void
  onDone: () => void
}) {
  const qc = useQueryClient()
  const uid = useId()
  const fileRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(op.name)
  const [nik, setNik] = useState(op.employeeNo ?? '')
  const [photo, setPhoto] = useState<PhotoChange>(undefined)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const [submitted, setSubmitted] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  const { input, errors } = validate(operatorProfileSchema, { name, employeeNo: nik.trim() || null })

  const preview = typeof photo === 'object' ? photo.preview : null
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview])
  const shown = photo === 'remove' ? null : (preview ?? photoUrl(op.id, op.photoUpdatedAt))

  const pick = async (file: File | undefined) => {
    setPhotoError(null)
    if (!file) return
    if (!(PHOTO_MIMES as readonly string[]).includes(file.type)) {
      setPhotoError(tr('Foto harus JPG, PNG, atau WebP.'))
      return
    }
    try {
      const blob = await downscalePhoto(file)
      const problem = photoProblem(blob.type, blob.size)
      if (problem) setPhotoError(tr(problem))
      else setPhoto({ blob, preview: URL.createObjectURL(blob) })
    } catch {
      setPhotoError(tr('Foto tidak bisa dibaca. Pilih foto lain.'))
    }
  }

  const save = useMutation({
    mutationFn: async (body: Record<string, unknown>) => {
      const url = `/api/operators/${encodeURIComponent(op.id)}`
      if (typeof photo === 'object')
        await api(`${url}/photo`, {
          method: 'PUT',
          body: photo.blob,
          headers: { 'Content-Type': photo.blob.type },
        })
      else if (photo === 'remove') await api(`${url}/photo`, { method: 'DELETE' })
      if (body.name !== op.name || body.employeeNo !== op.employeeNo)
        await api(url, { method: 'PATCH', json: body })
    },
    onMutate: () => {
      onPending(true)
      setServerError(null)
    },
    onSettled: () => {
      onPending(false)
      // foto bisa sudah tersimpan walau NIK ditolak, jadi selalu muat ulang
      void qc.invalidateQueries({ queryKey: ['operators-page'] })
      void qc.invalidateQueries({ queryKey: ['operators'] })
      void qc.invalidateQueries({ queryKey: ['master'] })
    },
    onSuccess: () => {
      toast.success(tr('Data {0} disimpan', op.name))
      onDone()
    },
    onError: (e) => setServerError(e instanceof ApiError ? e.message : tr('Gagal menyimpan. Coba lagi.')),
  })

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitted(true)
    if (input && !save.isPending) save.mutate(input)
  }

  const field = (key: 'name' | 'employeeNo') => {
    const err = submitted ? errors[key] : undefined
    return {
      id: `${uid}-${key}`,
      'aria-invalid': !!err,
      'aria-describedby': `${uid}-${key}-err`,
      err,
    }
  }
  const nameF = field('name')
  const nikF = field('employeeNo')

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle className="text-section font-semibold text-ink">
          {tr('Ubah operator {0}', op.id)}
        </DialogTitle>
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

      <div className="flex items-center gap-4">
        <OperatorAvatar name={name || op.name} src={shown} className="size-24 text-title" />
        <div className="flex flex-col gap-2">
          <input
            ref={fileRef}
            type="file"
            accept={PHOTO_MIMES.join(',')}
            className="sr-only"
            aria-label={tr('Pilih foto')}
            onChange={(e) => {
              void pick(e.target.files?.[0])
              e.target.value = ''
            }}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => fileRef.current?.click()}>
              <ImageUp /> {shown ? tr('Ganti foto') : tr('Pilih foto')}
            </Button>
            {shown ? (
              <Button type="button" variant="ghost" size="sm" onClick={() => setPhoto('remove')}>
                <Trash2 /> {tr('Hapus foto')}
              </Button>
            ) : null}
          </div>
          <p className="text-dense text-ink-3">
            {tr('JPG, PNG, atau WebP. Foto dipotong persegi dan dikecilkan otomatis.')}
          </p>
          {photoError ? (
            <p role="alert" className="flex items-start gap-1 text-dense text-st-breakdown">
              <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              {photoError}
            </p>
          ) : null}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={nameF.id} className={labelCls}>
            {tr('Nama')}
            <RequiredMark />
          </label>
          <Input
            id={nameF.id}
            placeholder={tr('Contoh: Budi Santoso')}
            aria-invalid={nameF['aria-invalid']}
            aria-describedby={nameF['aria-describedby']}
            aria-required
            value={name}
            maxLength={80}
            autoComplete="off"
            onChange={(e) => setName(e.target.value)}
          />
          <FieldError id={nameF['aria-describedby']} err={nameF.err} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={nikF.id} className={labelCls}>
            {tr('NIK')}
          </label>
          <Input
            id={nikF.id}
            aria-invalid={nikF['aria-invalid']}
            aria-describedby={nikF['aria-describedby']}
            value={nik}
            maxLength={30}
            autoComplete="off"
            placeholder="BKA-192803"
            className="tabular"
            onChange={(e) => setNik(e.target.value.toUpperCase())}
          />
          <FieldError id={nikF['aria-describedby']} err={nikF.err} />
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

function FieldError({ id, err }: { id: string; err?: string }) {
  return err ? (
    <p id={id} className="flex items-start gap-1 text-dense text-st-breakdown">
      <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      {tr(err)}
    </p>
  ) : null
}
