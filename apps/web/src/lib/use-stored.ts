'use client'

import { useCallback, useEffect, useState } from 'react'

/**
 * State kecil per browser yang diingat di localStorage (JSON). Dibaca sesudah mount supaya
 * render server dan klien sama; storage diblokir (mode privat) = tetap jalan dengan nilai awal.
 */
export function useStored<T>(key: string, initial: T) {
  const [value, setValue] = useState(initial)
  useEffect(() => {
    try {
      const saved = localStorage.getItem(key)
      if (saved != null) setValue(JSON.parse(saved) as T)
    } catch {}
  }, [key])
  const set = useCallback(
    (next: T | ((prev: T) => T)) =>
      setValue((prev) => {
        const v = typeof next === 'function' ? (next as (p: T) => T)(prev) : next
        try {
          localStorage.setItem(key, JSON.stringify(v))
        } catch {}
        return v
      }),
    [key],
  )
  return [value, set] as const
}
