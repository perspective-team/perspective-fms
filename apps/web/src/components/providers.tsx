'use client'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { CircleCheck, Info, OctagonAlert, TriangleAlert, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Toaster, toast, useSonner } from 'sonner'
import { BrandProvider } from '@/components/brand/brand-context'
import { BrandIntro } from '@/components/brand/intro'
import { TooltipProvider } from '@/components/ui/tooltip'
import { shouldRetry } from '@/lib/api'
import type { BrandLite } from '@/lib/brand'
import { type Locale, setActiveLocale, tr } from '@/lib/i18n'
import { useSiteId, useSitePathname } from '@/lib/site-router'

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

/**
 * Penjaga data antar site: cache React Query dan store Zustand milik satu site selama halaman hidup. Pindah site
 * tanpa muat ulang (tautan atau router ke awalan lain) = muat ulang penuh. true = isi halaman jangan dirender.
 */
function useSiteReload(): boolean {
  const site = useSiteId()
  const [first, setFirst] = useState(site)
  if (first === null && site !== null) setFirst(site)
  const moved = first !== null && site !== null && site !== first
  useEffect(() => {
    if (moved) window.location.reload()
  }, [moved])
  return moved
}

/** Tombol tutup semua toast, muncul kalau ada 2 toast atau lebih (alert & kejadian bisa menumpuk saat ramai). */
function DismissAllToasts() {
  const { toasts } = useSonner()
  // tablet punya tata letak & toast sendiri: tombol ini cuma untuk control room
  const tablet = useSitePathname().startsWith('/tablet')
  const open = toasts.filter((t) => !t.delete).length
  if (tablet || open < 2) return null
  return (
    <button
      type="button"
      onClick={() => toast.dismiss()}
      className="fixed top-[68px] right-4 z-[1000] inline-flex h-8 items-center gap-1.5 rounded-control border border-line bg-surface-2 px-3 text-dense text-ink shadow-float hover:bg-surface-3"
    >
      <X className="size-4" aria-hidden />
      {tr('Tutup semua notifikasi ({0})', open)}
    </button>
  )
}

export function Providers({
  children,
  locale,
  brand,
}: {
  children: React.ReactNode
  locale: Locale
  brand: BrandLite
}) {
  // Harus sebelum anak-anak dirender: semua `tr()` dan format angka membaca bahasa aktif ini.
  setActiveLocale(locale)
  useCaptureMode()
  const moved = useSiteReload()
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 15_000,
            refetchOnWindowFocus: false,
            retry: shouldRetry,
          },
        },
      }),
  )
  return (
    <BrandProvider brand={brand}>
      <QueryClientProvider client={client}>
        <TooltipProvider delayDuration={300}>
          {moved ? null : children}
          <BrandIntro />
          <DismissAllToasts />
          <Toaster
            position="bottom-right"
            // toast berdekatan disusun ke atas (tidak saling menimpa), tiap toast bisa ditutup
            expand
            closeButton
            visibleToasts={8}
            offset={{ top: 108, bottom: 96, right: 16 }}
            // level toast: kritis = error, peringatan = warning, info, berhasil = success (ikon + garis warna)
            icons={{
              error: <OctagonAlert className="size-4 text-st-breakdown" />,
              warning: <TriangleAlert className="size-4 text-st-delay" />,
              info: <Info className="size-4 text-info" />,
              success: <CircleCheck className="size-4 text-st-operating" />,
            }}
            // CSS sonner menang atas kelas utilitas: warna dasar lewat variabelnya, garis level pakai `!`
            style={
              {
                '--normal-bg': 'var(--surface-2)',
                '--normal-border': 'var(--line)',
                '--normal-text': 'var(--ink)',
              } as React.CSSProperties
            }
            toastOptions={{
              classNames: {
                toast: 'shadow-float rounded-float font-sans',
                description: '!text-ink-2',
                // hover bawaan sonner pakai abu tema terang: putih di gelap, nyaris tak terlihat di terang
                closeButton:
                  '!bg-surface-2 !border-line !text-ink-2 hover:!bg-surface-3 hover:!border-ink-3 hover:!text-ink',
                error: '!border-l-4 !border-l-st-breakdown',
                warning: '!border-l-4 !border-l-st-delay',
                info: '!border-l-4 !border-l-info',
                success: '!border-l-4 !border-l-st-operating',
              },
            }}
          />
        </TooltipProvider>
      </QueryClientProvider>
    </BrandProvider>
  )
}
