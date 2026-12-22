'use client'

import type { LogoLite } from '@/lib/brand'
import { cn } from '@/lib/utils'
import { useBrand } from './brand-context'

/**
 * Logo merek aktif (data/brands, bawaan Beyond The Pit) dalam dua versi: `onDark` untuk tema gelap, `onLight`
 * untuk tema terang dan cetak. Ukuran lewat tinggi (`h-*`), lebar ikut rasio file.
 */
function BrandImage({ logo, alt, className }: { logo: LogoLite; alt: string; className: string }) {
  const style = { aspectRatio: logo.ratio }
  const hidden = alt === '' ? true : undefined
  return (
    <>
      <img
        src={logo.onDark}
        alt={alt}
        aria-hidden={hidden}
        className={cn(className, 'light:hidden print:hidden')}
        style={style}
        draggable={false}
      />
      <img
        src={logo.onLight}
        alt={alt}
        aria-hidden={hidden}
        className={cn(className, 'hidden light:inline-block print:inline-block')}
        style={style}
        draggable={false}
      />
    </>
  )
}

/** Logo kecil di samping nama merek (kop laporan, layar penutup demo). `title=""` = dekorasi. */
export function PerspectiveMark({ className, title }: { className?: string; title?: string }) {
  const brand = useBrand()
  return (
    <BrandImage
      logo={brand.mark}
      alt={title ?? brand.name}
      className={cn('h-5 w-auto shrink-0', className)}
    />
  )
}

/** Lockup bar atas dan halaman 404: logo merek setinggi 24 px. */
export function Wordmark({ className }: { className?: string }) {
  const brand = useBrand()
  return (
    <span className={cn('inline-flex items-center', className)}>
      <BrandImage logo={brand.logo} alt={brand.name} className="h-6 w-auto shrink-0" />
    </span>
  )
}

/** Logo besar untuk halaman login dan tablet. */
export function FullLogo({ className }: { className?: string }) {
  const brand = useBrand()
  return (
    <BrandImage
      logo={brand.full}
      alt={brand.name}
      className={cn('h-9 w-auto max-w-full shrink-0 self-start', className)}
    />
  )
}
