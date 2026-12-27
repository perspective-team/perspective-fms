'use client'

import { fmtNumber } from '@fms/domain'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { SearchSelect } from '@/components/ui/search-select'
import { tr } from '@/lib/i18n'

const SIZES = ['10', '25', '50', '100'] as const

/** Halaman untuk daftar yang datang utuh. Panggil `toFirst` saat saringan atau urutan berubah. */
export function usePagination<T>(rows: readonly T[]) {
  const [size, setSize] = useState<(typeof SIZES)[number]>('25')
  const [wanted, setPage] = useState(1)
  const pages = Math.max(1, Math.ceil(rows.length / Number(size)))
  // daftar bisa memendek saat halaman terakhir terbuka
  const page = Math.min(wanted, pages)
  const start = (page - 1) * Number(size)
  const visible = rows.slice(start, start + Number(size))
  const toFirst = () => setPage(1)

  const bar =
    rows.length > 0 ? (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="tabular text-dense text-ink-2" aria-live="polite">
          {tr(
            '{0} sampai {1} dari {2}',
            fmtNumber(start + 1),
            fmtNumber(start + visible.length),
            fmtNumber(rows.length),
          )}
        </p>
        <div className="flex items-center gap-2">
          <span className="text-dense text-ink-2">{tr('Baris per halaman')}</span>
          <SearchSelect
            aria-label={tr('Baris per halaman')}
            className="h-8 w-20 text-dense"
            value={size}
            onChange={(v) => {
              setSize(v)
              toFirst()
            }}
            options={SIZES.map((v) => ({ value: v, label: v }))}
          />
          <Button
            variant="outline"
            size="icon-sm"
            aria-label={tr('Halaman sebelumnya')}
            disabled={page === 1}
            onClick={() => setPage(page - 1)}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label={tr('Halaman berikutnya')}
            disabled={page === pages}
            onClick={() => setPage(page + 1)}
          >
            <ChevronRight aria-hidden />
          </Button>
        </div>
      </div>
    ) : null
  return { visible, toFirst, bar }
}
