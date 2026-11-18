'use client'

import { useState } from 'react'
import { initials } from '@/lib/operator-photo'
import { cn } from '@/lib/utils'

/** Foto operator bulat, inisial kalau belum ada foto atau gambar gagal dimuat. `src` boleh blob URL pratinjau. */
export function OperatorAvatar({
  name,
  src,
  className,
}: {
  name: string
  src: string | null
  /** ukuran lewat kelas, contoh `size-12 text-ui` */
  className?: string
}) {
  const [broken, setBroken] = useState<string | null>(null)
  const show = src && broken !== src
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-line bg-surface-3 font-semibold text-ink-2',
        className,
      )}
    >
      {show ? (
        <img src={src} alt="" className="size-full object-cover" onError={() => setBroken(src)} />
      ) : (
        <span aria-hidden>{initials(name)}</span>
      )}
    </span>
  )
}
