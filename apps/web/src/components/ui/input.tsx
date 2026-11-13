import type * as React from 'react'
import { cn } from '@/lib/utils'

function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'h-9 w-full min-w-0 rounded-control border border-line bg-surface-2 px-3 py-1 text-ui text-ink transition-[color,box-shadow] outline-none selection:bg-accent selection:text-accent-ink file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-ink placeholder:text-ink-3 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50',
        'focus-visible:border-accent-line focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-line',
        'aria-invalid:border-st-breakdown aria-invalid:ring-st-breakdown/20',
        className,
      )}
      {...props}
    />
  )
}

export { Input }
