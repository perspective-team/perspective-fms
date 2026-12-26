'use client'

import { useEffect, useState } from 'react'

/** Lebih lama dari ini = pindah halamannya batal (tombol Stop browser): layar dibuka lagi. */
const GIVE_UP_MS = 20_000

/** Tujuan yang sedang dimuat lewat muat ulang penuh, untuk tanda memuat. Kembali null kalau halaman ini tampil lagi. */
export function useLeaving(): [string | null, (to: string) => void] {
  const [to, setTo] = useState<string | null>(null)
  useEffect(() => {
    if (to === null) return
    const reset = () => setTo(null)
    const timer = setTimeout(reset, GIVE_UP_MS)
    // tombol Back bisa mengembalikan halaman ini persis seperti saat ditinggal
    window.addEventListener('pageshow', reset)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('pageshow', reset)
    }
  }, [to])
  return [to, setTo]
}
