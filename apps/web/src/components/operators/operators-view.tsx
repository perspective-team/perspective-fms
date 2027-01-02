'use client'

import { fmtDateShort } from '@fms/domain'
import { useQuery } from '@tanstack/react-query'
import { FileSpreadsheet, IdCard, Pencil, Search } from 'lucide-react'
import { useSearchParams } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import { roleLabel } from '@/components/master/master-fields'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { SearchInput } from '@/components/shell/search-input'
import { EmptyState, ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { SearchSelect } from '@/components/ui/search-select'
import { useShowAll } from '@/components/ui/show-all'
import { api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import {
  filterSortOperators,
  type OperatorFilter,
  type OperatorSort,
  type PhotoFilter,
} from '@/lib/operator-list'
import { photoUrl } from '@/lib/operator-photo'
import { failed } from '@/lib/query-client'
import { useReadOnly } from '@/lib/read-only'
import { useSitePath } from '@/lib/site-router'
import { cn } from '@/lib/utils'
import { OperatorAvatar } from './operator-avatar'
import { type OperatorCardData, OperatorDialog } from './operator-dialog'

/** Menu Operator: kartu foto, nama, NIK. Ubah foto dan NIK butuh akses Master Data. */
const NO_FILTER: OperatorFilter = { crew: 'all', role: 'all', photo: 'all' }
const toolSelect = 'h-8 w-auto min-w-36 text-dense'

export function OperatorsView({ canEdit: hasMaster }: { canEdit: boolean }) {
  const canEdit = !useReadOnly() && hasMaster
  const path = useSitePath()
  // `?q=` dari Cari cepat mengisi kotak cari (juga saat halaman ini sudah terbuka)
  const urlQ = useSearchParams().get('q') ?? ''
  const [q, setQ] = useState(urlQ)
  useEffect(() => setQ(urlQ), [urlQ])
  const [filter, setFilter] = useState<OperatorFilter>(NO_FILTER)
  const [sort, setSort] = useState<OperatorSort>('name_asc')
  const [editing, setEditing] = useState<OperatorCardData | null>(null)
  const list = useQuery({
    queryKey: ['operators-page'],
    queryFn: () => api<OperatorCardData[]>('/api/operators'),
  })
  const crews = useMemo(() => [...new Set((list.data ?? []).map((o) => o.crew))].sort(), [list.data])
  const roles = useMemo(() => [...new Set((list.data ?? []).map((o) => o.role))].sort(), [list.data])
  const rows = useMemo(
    () => filterSortOperators(list.data ?? [], q, filter, sort),
    [list.data, q, filter, sort],
  )
  const { visible, toggle } = useShowAll(rows)
  const set = <K extends keyof OperatorFilter>(k: K, v: OperatorFilter[K]) =>
    setFilter((f) => ({ ...f, [k]: v }))

  return (
    <PageBody>
      <PageHeader
        title={tr('Operator')}
        description={
          canEdit
            ? tr('Foto, nama, dan NIK setiap operator. Klik kartu untuk ganti foto atau NIK.')
            : tr('Foto, nama, dan NIK setiap operator.')
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SearchInput value={q} onChange={setQ} placeholder={tr('Cari nama, NIK, atau unit')} />
            <SearchSelect
              aria-label={tr('Filter crew')}
              value={filter.crew}
              onChange={(v) => set('crew', v)}
              className={toolSelect}
              options={[
                { value: 'all', label: tr('Semua crew') },
                ...crews.map((c) => ({ value: c, label: tr('Crew {0}', c) })),
              ]}
            />
            <SearchSelect
              aria-label={tr('Filter peran')}
              value={filter.role}
              onChange={(v) => set('role', v)}
              className={toolSelect}
              options={[
                { value: 'all', label: tr('Semua peran') },
                ...roles.map((r) => ({ value: r, label: roleLabel(r) })),
              ]}
            />
            <SearchSelect<PhotoFilter>
              aria-label={tr('Filter foto')}
              value={filter.photo}
              onChange={(v) => set('photo', v)}
              className={toolSelect}
              options={[
                { value: 'all', label: tr('Semua foto') },
                { value: 'with', label: tr('Ada foto') },
                { value: 'without', label: tr('Belum ada foto') },
              ]}
            />
            <SearchSelect<OperatorSort>
              aria-label={tr('Urutkan')}
              value={sort}
              onChange={setSort}
              className={toolSelect}
              options={[
                { value: 'name_asc', label: tr('Nama A-Z') },
                { value: 'name_desc', label: tr('Nama Z-A') },
                { value: 'updated_desc', label: tr('Terakhir diubah') },
              ]}
            />
            {rows.length > 0 ? (
              <Button asChild size="sm">
                <a
                  href={path(
                    `/api/operators?${new URLSearchParams({ q: q.trim(), ...filter, sort, format: 'xlsx' })}`,
                  )}
                  download
                >
                  <FileSpreadsheet /> Export Excel
                </a>
              </Button>
            ) : (
              <Button disabled size="sm">
                <FileSpreadsheet /> Export Excel
              </Button>
            )}
          </div>
        }
      />

      {list.isPending ? (
        <LoadingRows rows={8} />
      ) : failed(list) ? (
        <ErrorState
          title={tr('Daftar operator gagal dimuat')}
          message={list.error.message}
          onRetry={() => void list.refetch()}
        />
      ) : list.data.length === 0 ? (
        <EmptyState
          icon={IdCard}
          title={tr('Belum ada operator')}
          description={tr('Tambah operator di Master Data, tab Operator.')}
        />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={Search}
          title={tr('Tidak ada operator yang cocok')}
          description={tr('Pencarian atau filter tidak cocok dengan operator mana pun.')}
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setQ('')
                setFilter(NO_FILTER)
              }}
            >
              {tr('Hapus pencarian dan filter')}
            </Button>
          }
        />
      ) : (
        <>
          <ul
            className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4"
            aria-label={tr('Daftar operator')}
          >
            {visible.map((o) => (
              <li key={o.id}>
                <Card op={o} onEdit={canEdit ? () => setEditing(o) : undefined} />
              </li>
            ))}
          </ul>
          {toggle}
        </>
      )}

      <OperatorDialog operator={editing} onClose={() => setEditing(null)} />
    </PageBody>
  )
}

function Card({ op, onEdit }: { op: OperatorCardData; onEdit?: () => void }) {
  const body = (
    <>
      <OperatorAvatar name={op.name} src={photoUrl(op.id, op.photoUpdatedAt)} className="size-14 text-ui" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-ui font-semibold text-ink">{op.name}</span>
        <span className="tabular text-dense text-ink-2">
          {tr('NIK')} {op.employeeNo ?? '-'}
        </span>
        <span className="flex flex-wrap gap-x-2 text-label text-ink-3">
          <span className="tabular">{op.id}</span>
          <span>{tr('Crew {0}', op.crew)}</span>
          <span>{roleLabel(op.role)}</span>
          {op.units ? <span className="tabular">{op.units}</span> : null}
          {op.isActive ? null : <span className="text-st-delay">{tr('Nonaktif')}</span>}
        </span>
        {op.updatedAt ? (
          <span className="tabular text-label text-ink-3">
            {tr('Diubah {0}', fmtDateShort(op.updatedAt))}
          </span>
        ) : null}
      </div>
      {onEdit ? <Pencil className="size-4 shrink-0 text-ink-3" aria-hidden /> : null}
    </>
  )
  const cls = cn(
    'flex w-full items-center gap-3 rounded-control border border-line bg-surface-1 p-3 text-left',
    !op.isActive && 'opacity-70',
  )
  return onEdit ? (
    <button
      type="button"
      onClick={onEdit}
      className={cn(cls, 'hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent-line')}
    >
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  )
}
