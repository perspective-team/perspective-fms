'use client'

import type { UserAdminRow, UsersData } from '@fms/shared'
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Search, Users } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { SearchInput } from '@/components/shell/search-input'
import { EmptyState, ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { usePagination } from '@/components/ui/pagination'
import { SearchSelect } from '@/components/ui/search-select'
import { SortHeader } from '@/components/ui/sort-header'
import { ApiError, api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { nextSort, type SortState, sortRows } from '@/lib/report-table'
import { useAccountGuard } from '@/lib/use-account-guard'
import { type UserFilter, type UserTableRow, userRows } from '@/lib/user-rows'
import { denialText } from '@/lib/user-text'
import { cn } from '@/lib/utils'
import { type IssuedPassword, TempPasswordDialog } from './temp-password-dialog'
import { CREATE_PATH, UserCreateDialog } from './user-create-dialog'
import { type SaveUser, UserSheet, UserStatus } from './user-sheet'

const NO_FILTER: UserFilter = { q: '', site: '', status: '' }
const CELL = 'h-12 px-4 py-2 border-b border-line-subtle'

export function UsersView() {
  const qc = useQueryClient()
  const [filter, setFilter] = useState(NO_FILTER)
  const [sort, setSort] = useState<SortState>({ key: 'name', dir: 'asc' })
  const [openId, setOpenId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  // password sementara cuma ada di state ini, tidak pernah masuk cache TanStack Query
  const [issued, setIssued] = useState<IssuedPassword | null>(null)

  const query = useQuery({
    queryKey: ['users'],
    queryFn: () => api<UsersData>('/api/users'),
    // tanpa stream di halaman ini: perubahan admin lain dan akun yang dinonaktifkan terlihat lewat muat ulang ini
    refetchInterval: 30_000,
  })
  const failure = query.error instanceof ApiError ? query.error : null
  useAccountGuard(query.error)

  const save = useMutation({
    mutationKey: ['users'],
    mutationFn: async ({ path, ...init }: Parameters<SaveUser>[0]) => {
      const r = await api<{ user: UserAdminRow; temporaryPassword?: string }>(path, init)
      if (r.temporaryPassword) setIssued({ user: r.user, password: r.temporaryPassword })
      return r.user
    },
    onSuccess: (user) => {
      qc.setQueryData<UsersData>(
        ['users'],
        (old) =>
          old && {
            ...old,
            users: old.users.some((u) => u.id === user.id)
              ? old.users.map((u) => (u.id === user.id ? user : u))
              : [...old.users, user],
          },
      )
      void qc.invalidateQueries({ queryKey: ['users'] })
    },
    onError: (e, { path }) => {
      const reload = qc.invalidateQueries({ queryKey: ['users'] })
      // dialog tambah menulis galatnya sendiri dan tidak memakai baris lama
      if (path === CREATE_PATH) return undefined
      toast.error(e instanceof ApiError ? e.message : tr('Perubahan belum tersimpan. Coba lagi.'))
      // jaringan putus: muat ulangnya juga tidak akan sampai, menunggunya cuma mengunci panel
      if (e instanceof ApiError && e.status === 0) return undefined
      // ditunggu: penolakan biasanya karena datanya sudah berubah, ubahan berikutnya harus dari baris yang baru
      return reload
    },
  })
  const saving = useIsMutating({ mutationKey: ['users'] }) > 0

  const d = query.data
  const rows = useMemo(() => (d ? sortRows(userRows(d, filter), sort) : []), [d, filter, sort])
  const { visible, toFirst, bar } = usePagination(rows)
  const patch = (f: Partial<UserFilter>) => {
    setFilter((old) => ({ ...old, ...f }))
    toFirst()
  }
  const opened = d?.users.find((u) => u.id === openId) ?? null
  const filtered = filter.q.trim() !== '' || filter.site !== '' || filter.status !== ''

  return (
    <PageBody className="gap-4">
      <PageHeader
        title={tr('Pengguna|judul')}
        description={tr('Akun control room dan akses tiap site.')}
        actions={
          <Button id="user-create" disabled={!d?.me.canEdit} onClick={() => setCreating(true)}>
            <Plus aria-hidden /> {tr('Tambah pengguna')}
          </Button>
        }
      />
      {query.isPending ? (
        <LoadingRows rows={8} />
      ) : !d || failure?.status === 403 ? (
        <ErrorState
          title={tr('Daftar pengguna belum bisa dimuat')}
          message={query.error?.message ?? ''}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <>
          {d.me.canEdit ? null : <p className="text-ui text-ink-2">{denialText('demo_actor')}</p>}
          <div className="flex flex-wrap items-center gap-3">
            <SearchInput
              value={filter.q}
              onChange={(q) => patch({ q })}
              placeholder={tr('Cari nama atau username')}
            />
            {d.sites.length > 1 ? (
              <SearchSelect
                aria-label={tr('Site')}
                className="h-8 w-64 text-dense"
                value={filter.site}
                onChange={(site) => patch({ site })}
                options={[
                  { value: '', label: tr('Semua site') },
                  ...d.sites.map((s) => ({ value: s.id, label: s.name })),
                ]}
              />
            ) : null}
            <SearchSelect
              aria-label={tr('Status')}
              className="h-8 w-44 text-dense"
              value={filter.status}
              onChange={(status) => patch({ status })}
              options={[
                { value: '', label: tr('Semua status') },
                { value: 'active', label: tr('Aktif') },
                { value: 'inactive', label: tr('Nonaktif') },
              ]}
            />
            {filtered ? (
              <Button variant="ghost" size="sm" onClick={() => patch(NO_FILTER)}>
                {tr('Hapus filter')}
              </Button>
            ) : null}
          </div>
          {query.isError ? (
            <p role="status" className="text-ui text-st-delay">
              {tr('Daftar belum bisa diperbarui. Yang tampil adalah data terakhir.')}
            </p>
          ) : null}
          {rows.length > 0 ? (
            <>
              <UsersTable
                rows={visible}
                sort={sort}
                onSort={(key) => {
                  setSort(nextSort(sort, key))
                  toFirst()
                }}
                onOpen={setOpenId}
              />
              {bar}
            </>
          ) : filtered ? (
            <EmptyState
              className="min-h-96"
              icon={Search}
              title={tr('Tidak ada pengguna yang cocok')}
              description={tr('Ubah kata cari atau filter untuk melihat akun lain.')}
            />
          ) : (
            <EmptyState
              className="min-h-96"
              icon={Users}
              title={tr('Belum ada pengguna')}
              description={tr('Akun yang ditambah akan muncul di sini.')}
            />
          )}
          <UserSheet
            data={d}
            user={opened}
            save={save.mutateAsync}
            saving={saving}
            onClose={() => setOpenId(null)}
          />
          <UserCreateDialog
            data={d}
            open={creating}
            save={save.mutateAsync}
            onClose={() => setCreating(false)}
          />
        </>
      )}
      {/* di luar cabang di atas: daftar yang gagal dimuat tidak boleh menghilangkan password yang baru dibuat */}
      <TempPasswordDialog issued={issued} onClose={() => setIssued(null)} />
    </PageBody>
  )
}

function UsersTable({
  rows,
  sort,
  onSort,
  onOpen,
}: {
  rows: UserTableRow[]
  sort: SortState
  onSort: (key: string) => void
  onOpen: (id: string) => void
}) {
  const cols = [
    { key: 'name', label: tr('Nama') },
    { key: 'status', label: tr('Status') },
    { key: 'access', label: tr('Akses') },
  ]
  return (
    <div className="overflow-x-auto rounded-control border border-line bg-surface-1 lg:overflow-x-clip">
      <table
        aria-label={tr('Daftar pengguna')}
        className="w-full border-separate border-spacing-0 text-left text-ui text-ink"
      >
        <thead className="text-label text-ink-2">
          <tr>
            {cols.map((c) => (
              <SortHeader
                key={c.key}
                label={c.label}
                dir={sort?.key === c.key ? sort.dir : null}
                onSort={() => onSort(c.key)}
              />
            ))}
            <th scope="col" className="sticky top-0 z-10 border-b border-line bg-surface-1 px-4">
              <span className="sr-only">{tr('Aksi')}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ user, access, grants }) => (
            <tr key={user.id} className="even:bg-row-alt hover:bg-surface-2">
              <th scope="row" className={cn(CELL, 'max-w-80 font-normal')}>
                <span className="block truncate font-semibold" title={user.fullName}>
                  {user.fullName}
                </span>
                <span className="block truncate text-dense text-ink-3">{user.id}</span>
              </th>
              <td className={CELL}>
                <UserStatus isActive={user.isActive} />
              </td>
              <td className={cn(CELL, 'min-w-64')}>
                {user.globalRole ? (
                  access
                ) : grants.length === 0 ? (
                  <span className="text-ink-3">{tr('Belum ada akses')}</span>
                ) : (
                  <ul className="flex flex-wrap gap-x-4 gap-y-1">
                    {grants.map((g) => (
                      <li key={g.site} className={g.isActive ? undefined : 'text-ink-3'}>
                        <span className="text-ink-2">{g.site}:</span> {g.role}
                        {g.isActive ? null : ` (${tr('nonaktif')})`}
                      </li>
                    ))}
                  </ul>
                )}
              </td>
              <td className={cn(CELL, 'text-right')}>
                <Button
                  id={`user-${user.id}`}
                  variant="outline"
                  size="sm"
                  aria-label={tr('Atur {0}', user.fullName)}
                  onClick={() => onOpen(user.id)}
                >
                  {tr('Atur|akun')}
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
