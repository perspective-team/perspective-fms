import { cn } from '@/lib/utils'

/** Rasio lebar/tinggi logo BTP (viewBox 655 x 342). */
const RATIO = 655 / 342

/**
 * Logo Beyond The Pit (BTP) dari aset `public/brand/` (sumber `assets/brand/`), warna asli merek.
 * Dua versi: kuning untuk tema gelap, gelap (huruf hitam, lubang pit kuning) untuk tema terang dan cetak.
 * Ukuran lewat tinggi (`h-*`), lebar ikut rasio.
 */
export function PerspectiveMark({
  className,
  title = 'Beyond The Pit',
}: {
  className?: string
  title?: string
}) {
  const cls = cn('h-5 w-auto shrink-0', className)
  const style = { aspectRatio: RATIO }
  return (
    <>
      <img
        src="/brand/btp-logo.svg"
        alt={title}
        aria-hidden={title === '' ? true : undefined}
        className={cn(cls, 'light:hidden print:hidden')}
        style={style}
        draggable={false}
      />
      <img
        src="/brand/btp-logo-dark.svg"
        alt={title}
        aria-hidden={title === '' ? true : undefined}
        className={cn(cls, 'hidden light:inline-block print:inline-block')}
        style={style}
        draggable={false}
      />
    </>
  )
}

/** Lockup bar atas, login, dan tablet: logo BTP setinggi 24 px. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center', className)}>
      <PerspectiveMark className="h-6" />
    </span>
  )
}

/** Rasio logo lengkap "Beyond The Pit" (viewBox 643 x 75). */
const FULL_RATIO = 643 / 75

/**
 * Logo lengkap "Beyond The Pit" (lubang pit jadi huruf o) untuk halaman login. Tema gelap: huruf terang,
 * lubang pit kuning (`btp-logo-full.svg`); tema terang dan cetak: versi asli huruf gelap (`btp-logo-full-dark.svg`).
 */
export function FullLogo({ className }: { className?: string }) {
  const cls = cn('h-9 w-auto max-w-full shrink-0 self-start', className)
  const style = { aspectRatio: FULL_RATIO }
  return (
    <>
      <img
        src="/brand/btp-logo-full.svg"
        alt="Beyond The Pit"
        className={cn(cls, 'light:hidden print:hidden')}
        style={style}
        draggable={false}
      />
      <img
        src="/brand/btp-logo-full-dark.svg"
        alt="Beyond The Pit"
        className={cn(cls, 'hidden light:inline-block print:inline-block')}
        style={style}
        draggable={false}
      />
    </>
  )
}
