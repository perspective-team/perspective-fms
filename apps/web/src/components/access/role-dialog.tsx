'use client'

import { nextHomeKey } from '@fms/domain'
import {
  ACCESS_GROUPS,
  type AccessCatalogItem,
  type AccessData,
  type AccessKey,
  type AccessRoleData,
  CUSTOM_BASE_ROLES,
  type CustomBaseRole,
} from '@fms/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CircleAlert } from 'lucide-react'
import { useId, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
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
import { SearchSelect } from '@/components/ui/search-select'
import { keyLabel, roleLabel } from '@/lib/access-text'
import { ApiError, api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { GROUP_LABEL, PAGE_KEYS } from '@/lib/nav'

const labelCls = 'text-label font-medium text-ink-2'

/** Dialog tambah atau ubah role buatan sendiri. Mengubah cuma nama dan role dasar: menu diubah di tabel. */
export function RoleDialog({
  target,
  version,
  catalog,
  onClose,
  onSaved,
}: {
  target: AccessRoleData | 'new' | null
  /** versi hak akses yang sedang tampil */
  version: number
  catalog: AccessCatalogItem[]
  onClose: () => void
  onSaved: (next: AccessData) => void
}) {
  const [pending, setPending] = useState(false)
  return (
    <Dialog open={target !== null} onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto border-line bg-surface-2 sm:max-w-2xl"
        showCloseButton={false}
      >
        {target ? (
          <RoleForm
            role={target === 'new' ? null : target}
            version={version}
            catalog={catalog}
            onPending={setPending}
            onClose={onClose}
            onSaved={onSaved}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function RoleForm({
  role,
  version,
  catalog,
  onPending,
  onClose,
  onSaved,
}: {
  role: AccessRoleData | null
  version: number
  catalog: AccessCatalogItem[]
  onPending: (p: boolean) => void
  onClose: () => void
  onSaved: (next: AccessData) => void
}) {
  const uid = useId()
  const qc = useQueryClient()
  // versi saat dialog dibuka: isiannya dari data itu, walau tabel dimuat ulang di belakangnya
  const [baseVersion] = useState(version)
  const [name, setName] = useState(role?.name ?? '')
  // role buatan sendiri selalu berdasar salah satu CUSTOM_BASE_ROLES (CHECK di database)
  const [baseRole, setBaseRole] = useState((role?.baseRole ?? '') as CustomBaseRole | '')
  const [keys, setKeys] = useState<AccessKey[]>([])
  const [homeKey, setHomeKey] = useState<AccessKey | null>(null)

  const save = useMutation({
    mutationFn: () =>
      role
        ? api<AccessData>(`/api/access/roles/${role.id}`, {
            method: 'PATCH',
            json: { version: baseVersion, name, baseRole },
          })
        : api<AccessData>('/api/access/roles', { method: 'POST', json: { name, baseRole, keys, homeKey } }),
    onMutate: () => onPending(true),
    onSettled: () => onPending(false),
    onSuccess: (next) => {
      onSaved(next)
      toast.success(role ? tr('Role {0} disimpan', name.trim()) : tr('Role {0} dibuat', name.trim()))
      onClose()
    },
    onError: (e) => {
      // tanpa ini dialog yang dibuka lagi mengirim versi lama yang sama
      if (e instanceof ApiError && e.code === 'ACCESS_STALE')
        void qc.invalidateQueries({ queryKey: ['access'] })
    },
  })
  const error = save.error
    ? save.error instanceof ApiError
      ? save.error.message
      : tr('Role belum tersimpan. Coba lagi.')
    : null

  const toggle = (key: AccessKey) => {
    const next = keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]
    setKeys(next)
    setHomeKey(nextHomeKey(next, homeKey ?? key, PAGE_KEYS))
  }
  const ready = name.trim() !== '' && baseRole !== '' && (role !== null || homeKey !== null)

  return (
    <form
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        if (ready && !save.isPending) save.mutate()
      }}
    >
      <DialogHeader>
        <DialogTitle className="text-section font-semibold text-ink">
          {role ? tr('Ubah role {0}', role.name) : tr('Tambah role')}
        </DialogTitle>
        <DialogDescription className="text-ui text-ink-2">
          {role
            ? tr('Berlaku di semua site. Menu dan halaman awal diubah di tabel.')
            : tr('Berlaku di semua site.')}
        </DialogDescription>
      </DialogHeader>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-control border border-st-breakdown/40 bg-st-breakdown/5 p-3 text-ui text-ink"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-st-breakdown" aria-hidden />
          {error}
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${uid}-name`} className={labelCls}>
            <LabelText required>{tr('Nama role')}</LabelText>
          </label>
          <Input
            id={`${uid}-name`}
            placeholder={tr('Contoh: Pengawas lapangan')}
            aria-required
            value={name}
            maxLength={40}
            autoComplete="off"
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${uid}-base`} className={labelCls}>
            <LabelText required>{tr('Role dasar')}</LabelText>
          </label>
          <SearchSelect
            id={`${uid}-base`}
            aria-required
            aria-describedby={`${uid}-base-hint`}
            className="px-3"
            placeholder={tr('Pilih role dasar')}
            value={baseRole}
            onChange={setBaseRole}
            options={CUSTOM_BASE_ROLES.map((r) => ({ value: r, label: roleLabel(r) }))}
          />
          <p id={`${uid}-base-hint`} className="text-dense text-ink-3">
            {baseRole
              ? tr('Menentukan alert yang diterima: sama dengan {0}.', roleLabel(baseRole))
              : tr('Menentukan alert yang diterima.')}
          </p>
        </div>
      </div>

      {role ? null : (
        <>
          <fieldset className="flex flex-col gap-3">
            <legend className={`${labelCls} mb-1.5`}>
              <LabelText required>{tr('Menu')}</LabelText>
            </legend>
            {ACCESS_GROUPS.map((g) => (
              // biome-ignore lint/a11y/useSemanticElements: fieldset bersarang mengacaukan susunan kisi
              <div
                key={g}
                role="group"
                aria-labelledby={`${uid}-${g}`}
                className="grid gap-x-3 gap-y-1 sm:grid-cols-[96px_1fr]"
              >
                <span id={`${uid}-${g}`} className="py-1.5 text-dense text-ink-3">
                  {GROUP_LABEL[g]}
                </span>
                <div className="grid grid-cols-2 gap-x-3 sm:grid-cols-3">
                  {catalog
                    .filter((c) => c.group === g)
                    .map((c) => {
                      const id = `${uid}-k-${c.key}`
                      return (
                        <label
                          key={c.key}
                          htmlFor={id}
                          className="flex min-h-8 items-center gap-2 text-ui text-ink has-[:disabled]:text-ink-3"
                        >
                          <Checkbox
                            id={id}
                            className="border-ink-3"
                            checked={keys.includes(c.key)}
                            disabled={c.lockedTo !== null}
                            onCheckedChange={() => toggle(c.key)}
                          />
                          <span>{c.lockedTo ? tr('{0} (terkunci)', keyLabel(c.key)) : keyLabel(c.key)}</span>
                        </label>
                      )
                    })}
                </div>
              </div>
            ))}
          </fieldset>
          <div className="flex flex-col gap-1.5 sm:max-w-[50%] sm:pr-2">
            <label htmlFor={`${uid}-home`} className={labelCls}>
              <LabelText required>{tr('Halaman awal')}</LabelText>
            </label>
            <SearchSelect
              id={`${uid}-home`}
              aria-required
              className="px-3"
              disabled={homeKey === null}
              placeholder={tr('Centang menu dulu')}
              value={homeKey ?? ''}
              onChange={(v) => v && setHomeKey(v)}
              options={PAGE_KEYS.filter((k) => keys.includes(k)).map((k) => ({
                value: k as AccessKey | '',
                label: keyLabel(k),
              }))}
            />
          </div>
        </>
      )}

      <DialogFooter>
        <Button type="button" variant="ghost" disabled={save.isPending} onClick={onClose}>
          {tr('Batal')}
        </Button>
        <Button type="submit" disabled={!ready || save.isPending}>
          {save.isPending ? tr('Menyimpan') : role ? tr('Simpan') : tr('Buat role')}
        </Button>
      </DialogFooter>
    </form>
  )
}
