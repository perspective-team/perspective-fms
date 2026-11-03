'use client'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Toaster } from 'sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ApiError } from '@/lib/api'
import { type Locale, setActiveLocale } from '@/lib/i18n'

const CAPTURE_KEY = 'fms.capture'

/**
 * Mode capture (`?capture=1`, fitur C3): animasi, kursor, tooltip hover, dan Demo Panel dimatikan supaya
 * screenshot konsisten. Disimpan per tab supaya tetap aktif saat pindah halaman. `?capture=0` mematikan.
 */
function useCaptureMode() {
  useEffect(() => {
    const flag = new URLSearchParams(window.location.search).get('capture')
    try {
      if (flag === '1') sessionStorage.setItem(CAPTURE_KEY, '1')
      if (flag === '0') sessionStorage.removeItem(CAPTURE_KEY)
      if (sessionStorage.getItem(CAPTURE_KEY) === '1') document.documentElement.dataset.capture = '1'
      else delete document.documentElement.dataset.capture
    } catch {
      if (flag === '1') document.documentElement.dataset.capture = '1'
    }
  }, [])
}

export function Providers({ children, locale }: { children: React.ReactNode; locale: Locale }) {
  // Harus sebelum anak-anak dirender: semua `tr()` dan format angka membaca bahasa aktif ini.
  setActiveLocale(locale)
  useCaptureMode()
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 15_000,
            refetchOnWindowFocus: false,
            retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
          },
        },
      }),
  )
  return (
    <QueryClientProvider client={client}>
      <TooltipProvider delayDuration={300}>
        {children}
        <Toaster
          position="bottom-right"
          // toast berdekatan disusun ke atas (tidak saling menimpa), tiap toast bisa ditutup
          expand
          closeButton
          visibleToasts={8}
          offset={{ top: 108, bottom: 96, right: 16 }}
          toastOptions={{
            classNames: {
              toast: 'border border-line bg-surface-2 text-ink shadow-float rounded-float font-sans',
              description: 'text-ink-2',
            },
          }}
        />
      </TooltipProvider>
    </QueryClientProvider>
  )
}
