'use client'

import { useState } from 'react'
import { tr } from '@/lib/i18n'
import { Button } from './button'

/** Daftar panjang di layar: 50 baris pertama, sisanya lewat "Tampilkan semua (n)" (pola yang sama dengan Laporan). */
export const SCREEN_ROWS = 50

export function useShowAll<T>(rows: readonly T[]) {
  const [all, setAll] = useState(false)
  const visible = all ? rows : rows.slice(0, SCREEN_ROWS)
  const toggle =
    rows.length > SCREEN_ROWS ? (
      <Button variant="ghost" size="sm" className="mt-2 self-start" onClick={() => setAll((a) => !a)}>
        {all ? tr('Tampilkan lebih sedikit') : tr('Tampilkan semua ({0})', rows.length)}
      </Button>
    ) : null
  return { visible, toggle }
}
