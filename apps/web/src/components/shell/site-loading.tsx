'use client'

import { Loader2 } from 'lucide-react'
import { createPortal } from 'react-dom'
import { tr } from '@/lib/i18n'

/** Layar penuh selama halaman site dimuat ulang: tidak ada tombol lain yang bisa dipencet. */
export function SiteLoading({ title }: { title: string }) {
  return createPortal(
    <div
      role="status"
      // fokus pindah ke sini, jadi Enter tidak menekan tombol di baliknya
      tabIndex={-1}
      ref={(el) => el?.focus()}
      className="fixed inset-0 z-[1100] flex flex-col items-center justify-center gap-4 bg-bg px-6 text-center outline-none"
    >
      <Loader2 className="size-8 animate-spin text-accent-text motion-reduce:animate-none" aria-hidden />
      <p className="text-section font-semibold text-ink">{title}</p>
      <p className="text-ui text-ink-2">{tr('Menyiapkan data site ini.')}</p>
    </div>,
    document.body,
  )
}
