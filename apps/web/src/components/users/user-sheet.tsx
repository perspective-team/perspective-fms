'use client'

import type { GlobalRole, RoleId, UserAdminRow, UserDenial, UsersData } from '@fms/shared'
import { useQueryClient } from '@tanstack/react-query'
import { KeyRound, Loader2, Power } from 'lucide-react'
import { useId, useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/live/status-badge'
import { Button } from '@/components/ui/button'
import { confirm } from '@/components/ui/confirm-dialog'
import { SearchSelect } from '@/components/ui/search-select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Switch } from '@/components/ui/switch'
import { roleLabel } from '@/lib/access-text'
import { tr } from '@/lib/i18n'
import { denialText } from '@/lib/user-text'
import { cn } from '@/lib/utils'
import { globalRoleOptions } from './user-create-dialog'

export type SaveUser = (req: {
  path: string
  method: 'POST' | 'PUT'
  json?: unknown
}) => Promise<UserAdminRow>

type Props = { data: UsersData; save: SaveUser; saving: boolean }

/** Panel kanan satu akun. Tiap ubahan langsung satu request, tanpa tombol Simpan. */
export function UserSheet({
  user,
  onClose,
  ...props
}: Props & { user: UserAdminRow | null; onClose: () => void }) {
  const [openedId, setOpenedId] = useState(user?.id)
  if (user && user.id !== openedId) setOpenedId(user.id)
  return (
    <Sheet open={user !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        className="w-full gap-0 overflow-y-auto border-line sm:max-w-lg"
        // panel dibuka tanpa SheetTrigger, jadi fokus dikembalikan sendiri ke tombol Atur baris itu
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          document.getElementById(`user-${openedId}`)?.focus()
        }}
      >
        {user ? <UserPanel key={user.id} user={user} {...props} /> : null}
      </SheetContent>
    </Sheet>
  )
}

function UserPanel({ data, user, save, saving }: Props & { user: UserAdminRow }) {
  const uid = useId()
  const qc = useQueryClient()
  const { denied } = user
  const url = `/api/users/${encodeURIComponent(user.id)}`
  const isDeveloper = data.me.globalRole === 'developer'
  // alasan yang sama untuk semua aksi ditulis sekali di atas
  const shared = denied.grant && denied.grant === denied.status && denied.grant === denied.reset
  const reason = (code: UserDenial | undefined, id: string) =>
    code && !shared ? (
      <p id={`${uid}-${id}`} className="text-dense text-ink-2">
        {denialText(code)}
      </p>
    ) : null
  const reasonId = (code: UserDenial | undefined, id: string) =>
    code ? `${uid}-${shared ? 'all' : id}` : undefined

  /** Dibaca langsung, bukan dari `saving`: ketukan kedua bisa datang sebelum layar dirender ulang. */
  const locked = () => qc.isMutating({ mutationKey: ['users'] }) > 0

  /** Melempar kalau gagal, supaya dialog konfirmasi tetap terbuka. Pesan gagalnya dari `users-view`. */
  async function send(path: string, method: 'POST' | 'PUT', json: unknown, done?: string) {
    await save({ path: url + path, method, json })
    if (done) toast.success(done)
  }

  /** Cuma mengirim yang diubah: sisanya diisi server dari baris yang berlaku. */
  async function saveGrant(
    site: UsersData['sites'][number],
    change: { roleId: RoleId } | { isActive: boolean },
  ) {
    if (locked()) return
    await send(
      `/sites/${encodeURIComponent(site.id)}`,
      'PUT',
      change,
      tr('Akses {0} di {1} disimpan', user.fullName, site.name),
    )
  }

  /** Password masih sementara dan ada site lain: akses yang dimatikan ditolak saat dinyalakan (`password_pending`). */
  const stuckOff = user.mustChangePassword && (user.otherSites || user.grants.length > 1)

  function toggleGrant(site: UsersData['sites'][number], isActive: boolean) {
    // gagal sudah diberitahu lewat toast
    if (isActive) return void saveGrant(site, { isActive }).catch(() => {})
    void confirm({
      title: tr('Cabut akses {0} di {1}?', user.fullName, site.name),
      message: stuckOff
        ? tr(
            'Akun ini tidak bisa membuka site itu lagi. Password-nya masih sementara, jadi aksesnya baru bisa diaktifkan lagi setelah orangnya mengganti password.',
          )
        : tr('Akun ini tidak bisa membuka site itu lagi. Role-nya disimpan, jadi bisa diaktifkan lagi.'),
      confirmLabel: tr('Cabut akses'),
      destructive: true,
      onConfirm: () => saveGrant(site, { isActive }),
    })
  }

  function changeGlobalRole(value: GlobalRole | '') {
    if (locked() || value === (user.globalRole ?? '')) return
    void confirm({
      title: value
        ? tr('Jadikan {0} {1}?', user.fullName, roleLabel(value))
        : tr('Cabut role semua site dari {0}?', user.fullName),
      message: value
        ? tr('Akun ini akan membuka semua site dengan role itu. Akses per site tidak dipakai lagi.')
        : user.mustChangePassword
          ? tr(
              'Akses akun ini di semua site ikut nonaktif. Password-nya masih sementara, jadi aksesnya baru bisa diaktifkan lagi setelah orangnya mengganti password.',
            )
          : tr('Akses akun ini di semua site ikut nonaktif. Aktifkan lagi satu per satu di site yang perlu.'),
      confirmLabel: value ? tr('Beri role') : tr('Cabut role'),
      destructive: true,
      onConfirm: () =>
        send(
          '/global-role',
          'PUT',
          { globalRole: value || null },
          tr('Role semua site {0} disimpan', user.fullName),
        ),
    })
  }

  function changeStatus() {
    const next = !user.isActive
    void confirm({
      title: next ? tr('Aktifkan akun {0}?', user.fullName) : tr('Nonaktifkan akun {0}?', user.fullName),
      message: next
        ? tr(
            'Akun ini bisa masuk lagi dengan password dan akses yang lama. Kalau dulu dimatikan karena sesinya dicuri, reset juga password-nya: sesi lama bisa hidup lagi.',
          )
        : tr('Akun ini keluar dari semua site dan tidak bisa masuk sampai diaktifkan lagi.'),
      confirmLabel: next ? tr('Aktifkan akun') : tr('Nonaktifkan akun'),
      destructive: !next,
      onConfirm: () =>
        send(
          '/status',
          'PUT',
          { isActive: next },
          next ? tr('Akun {0} diaktifkan', user.fullName) : tr('Akun {0} dinonaktifkan', user.fullName),
        ),
    })
  }

  function resetPassword() {
    void confirm({
      title: tr('Reset password {0}?', user.fullName),
      message: tr(
        'Password lama langsung tidak berlaku dan semua sesi akun ini keluar. Password sementara tampil sekali.',
      ),
      confirmLabel: tr('Reset password'),
      destructive: true,
      onConfirm: () => send('/password', 'POST', undefined),
    })
  }

  return (
    <>
      <SheetHeader className="flex-row items-start gap-3 border-b border-line-subtle">
        <div className="min-w-0 flex-1">
          <SheetTitle className="text-section wrap-anywhere">{user.fullName}</SheetTitle>
          <SheetDescription className="text-dense wrap-anywhere">{user.id}</SheetDescription>
          {user.title ? <p className="text-dense wrap-anywhere text-ink-2">{user.title}</p> : null}
        </div>
        <span role="status">
          {saving ? (
            <>
              <Loader2 className="size-5 animate-spin text-ink-2" aria-hidden />
              <span className="sr-only">{tr('Menyimpan')}</span>
            </>
          ) : null}
        </span>
        <UserStatus isActive={user.isActive} />
      </SheetHeader>
      {/* klik ditahan, bukan `disabled`: tombol berfokus yang dimatikan melempar fokus ke body. Enter di kolom cari
          dropdown bukan klik, jadi `saveGrant` dan `changeGlobalRole` mengecek sendiri */}
      <div
        aria-busy={saving}
        className={cn('flex flex-col gap-6 p-4', saving && 'opacity-60')}
        onClickCapture={(e) => {
          if (locked()) e.stopPropagation()
        }}
      >
        {shared && denied.grant ? (
          <p
            id={`${uid}-all`}
            className="rounded-control border border-line bg-surface-2 p-3 text-ui text-ink-2"
          >
            {denialText(denied.grant)}
          </p>
        ) : null}

        <section className="flex flex-col gap-3" aria-labelledby={`${uid}-sites`}>
          <h2 id={`${uid}-sites`} className="text-ui font-semibold text-ink">
            {tr('Akses per site')}
          </h2>
          {user.globalRole ? (
            <p className="text-ui text-ink-2">
              {tr('{0} membuka semua site, tidak diatur per site.', roleLabel(user.globalRole))}
            </p>
          ) : (
            <>
              {reason(denied.grant, 'grant')}
              {data.sites.map((s) => {
                const g = user.grants.find((x) => x.siteId === s.id)
                const off = denied.grant !== undefined
                return (
                  <div key={s.id} className="flex flex-col gap-1.5">
                    <span className="text-dense wrap-anywhere text-ink-2">{s.name}</span>
                    <div className="flex items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <SearchSelect
                          aria-label={tr('Role di {0}', s.name)}
                          aria-describedby={reasonId(denied.grant, 'grant')}
                          disabled={off}
                          placeholder={tr('Beri akses')}
                          value={g?.roleId ?? ''}
                          onChange={(roleId) => {
                            if (roleId !== g?.roleId) void saveGrant(s, { roleId }).catch(() => {})
                          }}
                          options={data.roles.map((r) => ({ value: r.id, label: roleLabel(r.id, r.name) }))}
                        />
                      </div>
                      {/* lebar tetap walau belum ada akses, supaya semua pilihan sejajar */}
                      <span className="flex w-24 shrink-0 items-center gap-2 text-dense text-ink-2">
                        {g ? (
                          <>
                            <Switch
                              aria-label={tr('Akses di {0}', s.name)}
                              aria-describedby={reasonId(denied.grant, 'grant')}
                              disabled={off}
                              checked={g.isActive}
                              onCheckedChange={(on) => toggleGrant(s, on)}
                            />
                            {g.isActive ? tr('aktif') : tr('nonaktif')}
                          </>
                        ) : null}
                      </span>
                    </div>
                  </div>
                )
              })}
            </>
          )}
        </section>

        {isDeveloper ? (
          <section className="flex flex-col gap-1.5">
            <label htmlFor={`${uid}-global`} className="text-ui font-semibold text-ink">
              {tr('Role semua site')}
            </label>
            <SearchSelect
              id={`${uid}-global`}
              aria-describedby={reasonId(denied.global_role, 'global')}
              disabled={denied.global_role !== undefined}
              value={user.globalRole ?? ''}
              onChange={changeGlobalRole}
              options={globalRoleOptions()}
            />
            {reason(denied.global_role, 'global')}
          </section>
        ) : null}

        <section className="flex flex-col gap-3 border-t border-line-subtle pt-4" aria-label={tr('Akun')}>
          <div className="flex flex-wrap gap-2">
            <Button
              id="user-reset-password"
              variant="secondary"
              disabled={denied.reset !== undefined}
              aria-describedby={reasonId(denied.reset, 'reset')}
              onClick={resetPassword}
            >
              <KeyRound aria-hidden /> {tr('Reset password')}
            </Button>
            <Button
              variant={user.isActive ? 'danger' : 'secondary'}
              disabled={denied.status !== undefined}
              aria-describedby={reasonId(denied.status, denied.status === denied.reset ? 'reset' : 'status')}
              onClick={changeStatus}
            >
              <Power aria-hidden /> {user.isActive ? tr('Nonaktifkan akun') : tr('Aktifkan akun')}
            </Button>
          </div>
          {reason(denied.reset, 'reset')}
          {denied.status === denied.reset ? null : reason(denied.status, 'status')}
        </section>
      </div>
    </>
  )
}

export function UserStatus({ isActive }: { isActive: boolean }) {
  return <Badge tone={isActive ? 'operating' : 'offline'}>{isActive ? tr('Aktif') : tr('Nonaktif')}</Badge>
}
