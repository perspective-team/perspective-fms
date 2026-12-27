'use client'

import { USERNAME_RE } from '@fms/domain'
import { GLOBAL_ROLES, type GlobalRole, type RoleId, type UsersData } from '@fms/shared'
import { CircleAlert } from 'lucide-react'
import { useId, useState } from 'react'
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
import { Label, LabelText } from '@/components/ui/label'
import { SearchSelect } from '@/components/ui/search-select'
import { roleLabel } from '@/lib/access-text'
import { ApiError } from '@/lib/api'
import { tr } from '@/lib/i18n'
import type { SaveUser } from './user-sheet'

export const CREATE_PATH = '/api/users'

type Props = { data: UsersData; save: SaveUser; onClose: () => void }

export function UserCreateDialog({ open, ...props }: Props & { open: boolean }) {
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && props.onClose()}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto border-line bg-surface-2 sm:max-w-xl"
        showCloseButton={false}
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          document.getElementById('user-create')?.focus()
        }}
      >
        {open ? <CreateForm {...props} busy={busy} setBusy={setBusy} /> : null}
      </DialogContent>
    </Dialog>
  )
}

function CreateForm({
  data,
  save,
  onClose,
  busy,
  setBusy,
}: Props & { busy: boolean; setBusy: (b: boolean) => void }) {
  const uid = useId()
  const [username, setUsername] = useState('')
  const [fullName, setFullName] = useState('')
  const [title, setTitle] = useState('')
  const [globalRole, setGlobalRole] = useState<GlobalRole | ''>('')
  const [grants, setGrants] = useState<Record<string, RoleId | ''>>({})
  const [error, setError] = useState<string | null>(null)

  const chosen = data.sites.flatMap((s) => {
    const roleId = grants[s.id]
    return roleId ? [{ siteId: s.id, roleId }] : []
  })

  function problem(): string | null {
    if (!fullName.trim()) return tr('Nama wajib diisi')
    if (!USERNAME_RE.test(username.trim().toLowerCase()))
      return tr('Username harus 3 sampai 32 huruf kecil, angka, titik, garis bawah, atau strip')
    if (!globalRole && chosen.length === 0)
      return data.me.globalRole === 'developer'
        ? tr('Pilih minimal satu site, atau role semua site')
        : tr('Pilih role di minimal satu site')
    return null
  }

  async function submit() {
    const found = problem()
    setError(found)
    if (found) return
    setBusy(true)
    try {
      await save({
        path: CREATE_PATH,
        method: 'POST',
        json: { username, fullName, title, globalRole: globalRole || null, grants: globalRole ? [] : chosen },
      })
      onClose()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : tr('Akun belum tersimpan. Coba lagi.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        if (!busy) void submit()
      }}
    >
      <DialogHeader>
        <DialogTitle className="text-section font-semibold text-ink">{tr('Tambah pengguna')}</DialogTitle>
        <DialogDescription className="text-ui text-ink-2">
          {tr('Password sementara dibuat otomatis dan tampil sekali sesudah akun dibuat.')}
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${uid}-name`} required>
            {tr('Nama')}
          </Label>
          <Input
            id={`${uid}-name`}
            placeholder={tr('Contoh: Budi Santoso')}
            aria-required
            value={fullName}
            maxLength={80}
            autoComplete="off"
            onChange={(e) => setFullName(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${uid}-title`}>{tr('Jabatan (opsional)')}</Label>
          <Input
            id={`${uid}-title`}
            placeholder={tr('Contoh: Kepala teknik tambang')}
            value={title}
            maxLength={80}
            autoComplete="off"
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <Label htmlFor={`${uid}-username`} required>
            Username
          </Label>
          <Input
            id={`${uid}-username`}
            placeholder={tr('Contoh: budi.santoso')}
            aria-required
            aria-describedby={`${uid}-username-hint`}
            value={username}
            maxLength={32}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            onChange={(e) => setUsername(e.target.value)}
          />
          <p id={`${uid}-username-hint`} className="text-dense text-ink-3">
            {tr(
              '3 sampai 32 karakter: huruf kecil, angka, titik, garis bawah, atau strip. Tidak bisa diganti.',
            )}
          </p>
        </div>
      </div>

      {data.me.globalRole === 'developer' ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${uid}-global`}>{tr('Role semua site')}</Label>
          <SearchSelect
            id={`${uid}-global`}
            className="px-3"
            value={globalRole}
            onChange={setGlobalRole}
            options={globalRoleOptions()}
          />
        </div>
      ) : null}

      {globalRole ? null : (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 text-dense font-medium text-ink-2">
            <LabelText required>{tr('Akses per site')}</LabelText>
          </legend>
          {data.sites.map((s) => (
            <div key={s.id} className="grid items-center gap-x-3 gap-y-1 sm:grid-cols-2">
              <label htmlFor={`${uid}-s-${s.id}`} className="min-w-0 text-ui wrap-anywhere text-ink">
                {s.name}
              </label>
              <SearchSelect
                id={`${uid}-s-${s.id}`}
                className="px-3"
                value={grants[s.id] ?? ''}
                onChange={(roleId) => setGrants({ ...grants, [s.id]: roleId })}
                options={[
                  { value: '', label: tr('Tanpa akses') },
                  ...data.roles.map((r) => ({ value: r.id, label: roleLabel(r.id, r.name) })),
                ]}
              />
            </div>
          ))}
        </fieldset>
      )}

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-control border border-st-breakdown/40 bg-st-breakdown/5 p-3 text-ui text-ink"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-st-breakdown" aria-hidden />
          {error}
        </div>
      ) : null}

      <DialogFooter>
        <Button variant="ghost" disabled={busy} onClick={onClose}>
          {tr('Batal')}
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? tr('Menyimpan') : tr('Buat akun')}
        </Button>
      </DialogFooter>
    </form>
  )
}

export function globalRoleOptions(): { value: GlobalRole | ''; label: string }[] {
  return [
    { value: '', label: tr('Tidak ada') },
    ...GLOBAL_ROLES.map((r) => ({ value: r, label: roleLabel(r) })),
  ]
}
