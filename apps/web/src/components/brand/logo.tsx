import { cn } from '@/lib/utils'

/** Mark Perspective: jalan hauling menyempit ke titik hilang. Ikut warna teks (currentColor). */
export function PerspectiveMark({
  className,
  title = 'Perspective',
}: {
  className?: string
  title?: string
}) {
  return (
    <svg viewBox="0 0 64 64" role="img" aria-label={title} className={cn('size-5', className)}>
      <path d="M7 17.5h50" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" fill="none" />
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M29.6 21.5 11 57h42L34.4 21.5z M31.55 25.5h0.9l0.25 4.2h-1.4z M31.25 33.2h1.5l0.35 6.6h-2.2z M30.85 44h2.3l0.55 9.6h-3.4z"
      />
    </svg>
  )
}

/** Lockup bar atas: mark 20 px + wordmark lebar 112. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2 text-ink', className)}>
      <PerspectiveMark className="size-5 text-accent" title="" />
      <span className="stretch-wide text-section font-semibold tracking-tight">Perspective</span>
    </span>
  )
}
