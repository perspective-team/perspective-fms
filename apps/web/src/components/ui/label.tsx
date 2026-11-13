'use client'

import { Label as LabelPrimitive } from 'radix-ui'
import type * as React from 'react'
import { cn } from '@/lib/utils'

/**
 * Tanda wajib isi: bintang merah setelah teks label. `aria-hidden`, pembaca layar memakai `aria-required` di
 * input-nya (pemanggil wajib memasang). Tanda ini harus sama dengan validasi (skema Zod / tombol simpan mati).
 * `srLabel`: teks tersembunyi untuk judul bagian tanpa satu input (mis. kelompok P2H), dibacakan "wajib".
 */
function RequiredMark({ srLabel }: { srLabel?: string }) {
  return (
    <span className="ml-0.5 text-st-breakdown">
      <span aria-hidden="true">*</span>
      {srLabel ? <span className="sr-only"> {srLabel}</span> : null}
    </span>
  )
}

/** Teks label + tanda wajib isi. Untuk `<label>` yang membungkus input (teks jadi satu elemen di grid/flex). */
function LabelText({ required, children }: { required?: boolean; children: React.ReactNode }) {
  return (
    <span>
      {children}
      {required ? <RequiredMark /> : null}
    </span>
  )
}

function Label({
  className,
  required,
  children,
  ...props
}: React.ComponentProps<typeof LabelPrimitive.Root> & { required?: boolean }) {
  return (
    <LabelPrimitive.Root
      data-slot="label"
      className={cn(
        'flex items-center gap-2 text-dense leading-none font-medium text-ink-2 select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50',
        className,
      )}
      {...props}
    >
      {required ? <LabelText required>{children}</LabelText> : children}
    </LabelPrimitive.Root>
  )
}

export { Label, LabelText, RequiredMark }
