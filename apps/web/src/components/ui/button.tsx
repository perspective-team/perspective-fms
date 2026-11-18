import { cva, type VariantProps } from 'class-variance-authority'
import { Slot } from 'radix-ui'
import type * as React from 'react'

import { cn } from '@/lib/utils'

/**
 * Tombol. Kuning (accent) hanya untuk aksi utama. Sekunder pakai Ridge (surface-3).
 * Target klik control room minimal 32 px, tablet pakai size="touch" (64 px).
 */
const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-control text-ui font-medium whitespace-nowrap transition-colors outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-line disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-st-breakdown [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: 'bg-accent text-accent-ink hover:bg-accent/90 active:bg-accent/80',
        secondary: 'border border-line bg-surface-3 text-ink hover:bg-surface-2',
        outline: 'border border-line bg-transparent text-ink hover:bg-surface-2',
        ghost: 'text-ink-2 hover:bg-surface-2 hover:text-ink',
        destructive: 'bg-st-breakdown text-ink hover:bg-st-breakdown/90',
        /** aksi Ubah di baris tabel: garis biru info */
        edit: 'border border-info/50 bg-transparent text-info hover:bg-info/10',
        /** aksi Hapus di baris tabel: garis merah, versi penuh (destructive) untuk konfirmasi */
        danger: 'border border-st-breakdown/50 bg-transparent text-st-breakdown hover:bg-st-breakdown/10',
        /** hijau Operasi: Mulai kerja di tablet, konfirmasi kondisi aman */
        success: 'bg-st-operating text-accent-ink hover:bg-st-operating/90 active:bg-st-operating/80',
        link: 'text-accent-text underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-9 px-4 has-[>svg]:px-3',
        sm: 'h-8 gap-1.5 px-3 text-dense has-[>svg]:px-2.5',
        lg: 'h-11 px-6 text-section has-[>svg]:px-4',
        touch: 'h-16 gap-3 px-6 text-section [&_svg:not([class*=size-])]:size-6',
        icon: 'size-9',
        'icon-sm': 'size-8',
        'icon-lg': 'size-11',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
)

function Button({
  className,
  variant = 'default',
  size = 'default',
  asChild = false,
  type,
  ...props
}: React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : 'button'

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      type={asChild ? undefined : (type ?? 'button')}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
