'use client'

import { CheckIcon } from 'lucide-react'
import { Checkbox as CheckboxPrimitive } from 'radix-ui'
import type * as React from 'react'
import { cn } from '@/lib/utils'

function Checkbox({ className, ...props }: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        'peer size-4 shrink-0 rounded-[4px] border border-line shadow-xs transition-shadow outline-none focus-visible:border-accent-line focus-visible:ring-[3px] focus-visible:ring-accent-line/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-st-breakdown aria-invalid:ring-st-breakdown/20 data-[state=checked]:border-accent-line data-[state=checked]:bg-accent data-[state=checked]:text-accent-ink',
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="grid place-content-center text-current transition-none"
      >
        <CheckIcon className="size-3.5" />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}

export { Checkbox }
