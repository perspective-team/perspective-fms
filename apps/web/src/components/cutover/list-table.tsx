'use client'

import { ArrowDown, ArrowUp, ArrowUpDown, type LucideIcon, Search } from 'lucide-react'
import { type ReactNode, useMemo, useState } from 'react'
import { matchesQuery, SearchInput } from '@/components/shell/search-input'
import { EmptyState } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { usePagination } from '@/components/ui/pagination'
import { SearchSelect } from '@/components/ui/search-select'
import { tr } from '@/lib/i18n'
import { nextSort, type SortState, sortRows } from '@/lib/report-table'
import { cn } from '@/lib/utils'

export type Column<T> = {
  /** kolom baris yang dipakai untuk urut */
  key: keyof T & string
  label: string
  numeric?: boolean
  cell: (row: T) => ReactNode
}
export type Filter<T> = {
  key: string
  label: string
  /** pilihan pertama: semua baris */
  all: string
  options: { value: string; label: string }[]
  match: (row: T, value: string) => boolean
  /** saringan awal */
  initial?: string
}

/** Daftar koreksi: cari, saring, urut, dan halaman, semuanya atas seluruh baris. */
export function ListTable<T extends Record<string, unknown>>({
  label,
  rows,
  columns,
  rowKey,
  search,
  searchLabel,
  filters = [],
  initialSort = null,
  actions,
  toolbar,
  empty,
}: {
  label: string
  rows: readonly T[]
  columns: Column<T>[]
  rowKey: (row: T) => string | number
  /** teks yang dicari di satu baris */
  search: (row: T) => (string | number | null | undefined)[]
  searchLabel: string
  filters?: Filter<T>[]
  initialSort?: SortState
  actions?: (row: T) => ReactNode
  toolbar?: ReactNode
  empty: { icon: LucideIcon; title: string; description: string }
}) {
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState<Record<string, string>>(() =>
    Object.fromEntries(filters.map((f) => [f.key, f.initial ?? ''])),
  )
  const [sort, setSort] = useState<SortState>(initialSort)
  const shown = useMemo(
    () =>
      sortRows(
        rows.filter(
          (r) =>
            matchesQuery(q, ...search(r)) &&
            filters.every((f) => !picked[f.key] || f.match(r, picked[f.key] ?? '')),
        ),
        sort,
      ),
    [rows, q, search, filters, picked, sort],
  )
  const { visible, toFirst, bar } = usePagination(shown)
  const filtered = q.trim() !== '' || Object.values(picked).some(Boolean)

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <SearchInput
          value={q}
          onChange={(v) => {
            setQ(v)
            toFirst()
          }}
          placeholder={searchLabel}
        />
        {filters.map((f) => (
          <SearchSelect
            key={f.key}
            aria-label={f.label}
            className="h-8 w-48 text-dense"
            value={picked[f.key] ?? ''}
            onChange={(v) => {
              setPicked((old) => ({ ...old, [f.key]: v }))
              toFirst()
            }}
            options={[{ value: '', label: f.all }, ...f.options]}
          />
        ))}
        {filtered ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setQ('')
              setPicked({})
              toFirst()
            }}
          >
            {tr('Hapus filter')}
          </Button>
        ) : null}
        {toolbar ? <div className="ml-auto flex items-center gap-2">{toolbar}</div> : null}
      </div>
      {shown.length === 0 ? (
        filtered ? (
          <EmptyState
            className="min-h-64"
            icon={Search}
            title={tr('Tidak ada yang cocok')}
            description={tr('Ubah kata cari atau filter.')}
          />
        ) : (
          <EmptyState className="min-h-64" {...empty} />
        )
      ) : (
        <>
          <div className="relative overflow-x-auto rounded-control border border-line bg-surface-1">
            <table
              aria-label={label}
              className="w-full border-separate border-spacing-0 text-left text-dense text-ink"
            >
              <thead className="text-label text-ink-2">
                <tr>
                  {columns.map((c) => {
                    const dir = sort?.key === c.key ? sort.dir : null
                    const Icon = dir === 'asc' ? ArrowUp : dir === 'desc' ? ArrowDown : ArrowUpDown
                    return (
                      <th
                        key={c.key}
                        scope="col"
                        aria-sort={dir ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}
                        className={cn(
                          'h-10 border-b border-line px-3 font-medium whitespace-nowrap',
                          c.numeric && 'text-right',
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSort(nextSort(sort, c.key))
                            toFirst()
                          }}
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-sign hover:text-ink focus-visible:outline-2 focus-visible:outline-accent-line',
                            dir && 'text-ink',
                          )}
                        >
                          {c.label}
                          <Icon
                            className={cn('size-3.5', dir ? 'text-accent-text' : 'text-ink-3')}
                            aria-hidden
                          />
                        </button>
                      </th>
                    )
                  })}
                  {actions ? (
                    <th scope="col" className="border-b border-line px-3">
                      <span className="sr-only">{tr('Aksi')}</span>
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => (
                  <tr key={rowKey(r)} className="even:bg-row-alt hover:bg-surface-2">
                    {columns.map((c) => (
                      <td
                        key={c.key}
                        className={cn(
                          'border-b border-line-subtle px-3 py-2',
                          // kode unit (DT-101) tidak dipatah di tanda hubung
                          c.key === 'unitId' && 'whitespace-nowrap',
                          c.numeric && 'tabular text-right whitespace-nowrap',
                        )}
                      >
                        {c.cell(r)}
                      </td>
                    ))}
                    {actions ? (
                      <td className="border-b border-line-subtle px-3 py-1.5 text-right whitespace-nowrap">
                        {actions(r)}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {bar}
        </>
      )}
    </div>
  )
}
