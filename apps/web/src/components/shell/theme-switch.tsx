'use client'

import { Moon, Sun } from 'lucide-react'
import { tr } from '@/lib/i18n'
import { setTheme, useTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'

/** Tombol tema gelap/terang control room di top bar, pilihan diingat per browser. */
export function ThemeSwitch({ className }: { className?: string }) {
  const theme = useTheme()
  const next = theme === 'dark' ? 'light' : 'dark'
  const label = next === 'light' ? tr('Pakai tema terang') : tr('Pakai tema gelap')
  const Icon = theme === 'dark' ? Sun : Moon
  return (
    <button
      type="button"
      onClick={() => setTheme(next)}
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex size-8 items-center justify-center rounded-control border border-line text-ink-2 hover:bg-surface-3 hover:text-ink',
        className,
      )}
    >
      <Icon className="size-4" aria-hidden />
    </button>
  )
}
