'use client'

import { useQuery } from '@tanstack/react-query'
import { IdCard, Pencil, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { roleLabel } from '@/components/master/master-fields'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { matchesQuery, SearchInput } from '@/components/shell/search-input'
import { EmptyState, ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { photoUrl } from '@/lib/operator-photo'
import { cn } from '@/lib/utils'
import { OperatorAvatar } from './operator-avatar'
import { type OperatorCardData, OperatorDialog } from './operator-dialog'

/** Menu Operator: kartu foto, nama, NIK. Ubah foto dan NIK butuh akses Master Data. */
export function OperatorsView({ canEdit }: { canEdit: boolean }) {
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<OperatorCardData | null>(null)
  const list = useQuery({
    queryKey: ['operators-page'],
    queryFn: () => api<OperatorCardData[]>('/api/operators'),
  })
  const rows = useMemo(
    () =>
      (list.data ?? []).filter((o) =>
        matchesQuery(q, o.id, o.name, o.employeeNo, `crew ${o.crew}`, roleLabel(o.role), o.units),
      ),
    [list.data, q],
  )

  return (
    <PageBody>
      <PageHeader
        title={tr('Operator')}
        description={
          canEdit
            ? tr('Foto, nama, dan NIK setiap operator. Klik kartu untuk ganti foto atau NIK.')
            : tr('Foto, nama, dan NIK setiap operator.')
        }
        actions={<SearchInput value={q} onChange={setQ} placeholder={tr('Cari nama, NIK, atau unit')} />}
      />

      {list.isPending ? (
        <LoadingRows rows={8} />
      ) : list.isError ? (
        <ErrorState
          title={tr('Daftar operator belum bisa dimuat')}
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
          description={tr('Kata cari tidak cocok dengan nama, NIK, atau unit operator mana pun.')}
          action={
            <Button variant="secondary" size="sm" onClick={() => setQ('')}>
              {tr('Hapus pencarian')}
            </Button>
          }
        />
      ) : (
        <ul
          className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4"
          aria-label={tr('Daftar operator')}
        >
          {rows.map((o) => (
            <li key={o.id}>
              <Card op={o} onEdit={canEdit ? () => setEditing(o) : undefined} />
            </li>
          ))}
        </ul>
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
      className={cn(cls, 'hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent')}
    >
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  )
}
