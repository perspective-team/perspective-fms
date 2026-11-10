'use client'

import { useEffect, useRef } from 'react'

/**
 * Gabungkan banyak pemicu jadi satu panggilan di akhir jendela `ms` (trailing): ledakan event di pergantian
 * shift (36 logout lalu 36 login) jadi paling banyak satu request per jendela.
 */
export function createDebouncer(fn: () => void, ms: number): { trigger(): void; cancel(): void } {
  let timer: ReturnType<typeof setTimeout> | null = null
  return {
    trigger() {
      if (timer) return
      timer = setTimeout(() => {
        timer = null
        fn()
      }, ms)
    },
    cancel() {
      if (timer) clearTimeout(timer)
      timer = null
    },
  }
}

/** Muat ulang data saat event window `eventName` datang, paling banyak sekali per `ms`. */
export function useEventRefetch(eventName: string, refetch: () => void, ms = 1000): void {
  const ref = useRef(refetch)
  ref.current = refetch
  useEffect(() => {
    const d = createDebouncer(() => ref.current(), ms)
    const on = () => d.trigger()
    window.addEventListener(eventName, on)
    return () => {
      window.removeEventListener(eventName, on)
      d.cancel()
    }
  }, [eventName, ms])
}
