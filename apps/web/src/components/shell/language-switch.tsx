'use client'

import { Languages } from 'lucide-react'
import { currentLocale, LOCALE_COOKIE, type Locale, tr } from '@/lib/i18n'
import { leavePage } from '@/lib/leave-guard'
import { cn } from '@/lib/utils'

const LABEL: Record<Locale, string> = { id: 'ID', en: 'EN' }

function choose(locale: Locale) {
  // Disimpan satu tahun di cookie supaya server (pesan error, laporan) ikut bahasa yang sama.
  // biome-ignore lint/suspicious/noDocumentCookie: cookie biasa, tanpa library
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=31536000; samesite=lax`
  window.location.reload()
}

/** Tombol ganti bahasa ID/EN. Halaman dimuat ulang supaya semua teks, angka, dan data ikut berganti. */
export function LanguageSwitch({ className, itemClassName }: { className?: string; itemClassName?: string }) {
  const active = currentLocale()
  return (
    <fieldset
      aria-label={tr('Bahasa')}
      className={cn('inline-flex items-center gap-1 rounded-control border border-line p-0.5', className)}
    >
      <Languages className="ml-1 size-4 text-ink-3" aria-hidden />
      {(['id', 'en'] as const).map((l) => (
        <button
          key={l}
          type="button"
          aria-pressed={l === active}
          onClick={() => l !== active && leavePage(() => choose(l))}
          className={cn(
            'min-h-7 min-w-8 rounded-control px-1.5 text-label font-semibold',
            l === active ? 'bg-surface-3 text-ink' : 'text-ink-2 hover:text-ink',
            itemClassName,
          )}
        >
          {LABEL[l]}
        </button>
      ))}
    </fieldset>
  )
}
